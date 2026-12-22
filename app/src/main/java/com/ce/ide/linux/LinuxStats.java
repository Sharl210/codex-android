package com.ce.ide.linux;

import com.ce.ide.ssh.TransferTar;
import android.os.SystemClock;
import org.json.*;
import java.io.*;
import java.nio.file.*;
import java.util.*;
import static java.nio.charset.StandardCharsets.UTF_8;
import static java.nio.file.LinkOption.NOFOLLOW_LINKS;

final class LinuxStats {
    static final String DEFAULTS="HOME=/root\nLANG=C.UTF-8\nPATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin\nSHELL=/bin/bash\nTERM=xterm-256color\nTMPDIR=/tmp\n";
    private long measured;
    private Usage storage;
    private String stamp="";
    private JSONArray packages;

    synchronized void clear(){measured=0;storage=null;stamp="";packages=null;}

    static void replace(Path dest,String text)throws IOException{
        Path tmp=Files.createTempFile(dest.getParent(),".ce-",null);
        try{
            Files.write(tmp,text.getBytes(UTF_8));
            Files.move(tmp,dest,StandardCopyOption.ATOMIC_MOVE,StandardCopyOption.REPLACE_EXISTING);
        }finally{Files.deleteIfExists(tmp);}
    }

    private static String text(Path file)throws IOException{
        if(Files.notExists(file,NOFOLLOW_LINKS))return "";
        if(!Files.isRegularFile(file,NOFOLLOW_LINKS)||Files.size(file)>8388608)
            throw new IOException("环境文件异常，请在终端检查");
        try(InputStream src=Files.newInputStream(file,NOFOLLOW_LINKS);ByteArrayOutputStream bytes=new ByteArrayOutputStream()){
            TransferTar.copy(src,bytes,Files.size(file),n->{});
            return new String(bytes.toByteArray(),UTF_8);
        }
    }

    private static JSONObject variables(String raw,boolean persistent)throws JSONException{
        JSONObject vars=new JSONObject();
        for(String line:raw.split(persistent?"\n":"\0")){
            int eq=line.indexOf('=');
            if(eq<=0||!line.substring(0,eq).matches("[A-Za-z_][A-Za-z0-9_]*"))continue;
            String value=line.substring(eq+1);
            if(persistent&&value.length()>=2&&(value.startsWith("\"")||value.startsWith("'"))&&value.charAt(0)==value.charAt(value.length()-1))
                value=value.substring(1,value.length()-1);
            vars.put(line.substring(0,eq),value);
        }
        return vars;
    }

    static void changeEnvironment(Path file,JSONObject req)throws Exception{
        String key=req.getString("key"),value=req.optString("value");
        if(!key.matches("[A-Za-z_][A-Za-z0-9_]*")||key.startsWith("__ce_"))throw new IOException("请使用有效的环境变量名");
        if(value.indexOf('\n')>=0||value.indexOf('\r')>=0||value.indexOf(0)>=0)throw new IOException("变量值需要是单行文本");
        String raw=text(file);
        JSONObject vars=variables(raw,true);
        if(req.isNull("previous")?vars.has(key):!req.getString("previous").equals(vars.optString(key,null)))
            throw new IOException("变量已变更，请刷新后重新编辑");
        StringBuilder out=new StringBuilder();
        for(String line:raw.split("\n"))if(!line.startsWith(key+"="))out.append(line).append('\n');
        if(!req.optBoolean("remove"))out.append(key).append("=\"").append(value).append("\"\n");
        if(!raw.equals(text(file)))throw new IOException("环境文件已变更，请重试");
        replace(file,out.toString());
    }

    private static JSONArray installed(Path status)throws Exception{
        JSONArray result=new JSONArray();
        try(BufferedReader reader=new BufferedReader(new InputStreamReader(Files.newInputStream(status,NOFOLLOW_LINKS),UTF_8))){
            String name="",version="",arch="",size="";
            boolean installed=false;
            for(;;){
                String line=reader.readLine();
                if(line==null||line.isEmpty()){
                    if(installed&&!name.isEmpty())result.put(new JSONArray().put(name).put(version).put(arch).put(size));
                    if(line==null)break;
                    name=version=arch=size="";installed=false;
                }else if(line.startsWith("Package: "))name=line.substring(9);
                else if(line.startsWith("Version: "))version=line.substring(9);
                else if(line.startsWith("Architecture: "))arch=line.substring(14);
                else if(line.startsWith("Installed-Size: "))size=line.substring(16);
                else if(line.startsWith("Status: "))installed=line.endsWith(" ok installed");
            }
        }
        return result;
    }

    static final class Usage {
        long bytes;
        boolean partial;

        static Usage fromDu(String row,int code){
            if(row==null)return null;
            try{
                long kib=Long.parseLong(row.trim().split("\\s+",2)[0]);
                if(kib<=0||kib>Long.MAX_VALUE/1024)return null;
                Usage result=new Usage();
                result.bytes=kib*1024;
                result.partial=code!=0;
                return result;
            }catch(NumberFormatException e){return null;}
        }

        // st_blocks uses 512-byte units, even on devices with 4 or 16 KiB pages.
        static Usage scan(Path home){
            Usage result=new Usage();
            Set<String> links=new HashSet<>();
            Deque<Path> dirs=new ArrayDeque<>();
            dirs.push(home);
            while(!dirs.isEmpty()){
                Path dir=dirs.pop();
                try{
                    android.system.StructStat root=android.system.Os.lstat(dir.toString());
                    if(!android.system.OsConstants.S_ISDIR(root.st_mode)){result.partial=true;continue;}
                    result.bytes+=root.st_blocks*512L;
                    try(DirectoryStream<Path> files=Files.newDirectoryStream(dir)){
                        for(Path file:files){
                            try{
                                android.system.StructStat st=android.system.Os.lstat(file.toString());
                                if(android.system.OsConstants.S_ISDIR(st.st_mode))dirs.push(file);
                                else if(st.st_nlink<=1||links.add(st.st_dev+":"+st.st_ino))result.bytes+=st.st_blocks*512L;
                            }catch(android.system.ErrnoException e){result.partial=true;}
                        }
                    }
                }catch(IOException|DirectoryIteratorException|android.system.ErrnoException e){result.partial=true;}
            }
            return result;
        }
    }

    private static Usage usage(Path home)throws InterruptedException{
        try{
            Process child=new ProcessBuilder("/system/bin/du","-sk",home.toString()).redirectError(new File("/dev/null")).start();
            try(BufferedReader in=new BufferedReader(new InputStreamReader(child.getInputStream()))){
                Usage result=Usage.fromDu(in.readLine(),child.waitFor());
                if(result!=null)return result;
            }finally{child.destroy();}
        }catch(IOException|SecurityException e){
            android.util.Log.w("CodexLinux","System du unavailable",e);
        }
        return Usage.scan(home);
    }

    // Count only the dedicated service process and its descendants, not the whole app UID.
    private static Set<Integer> descendants(){
        Set<Integer> ids=new HashSet<>();
        ids.add(android.os.Process.myPid());
        Map<Integer,Integer> parents=new HashMap<>();
        File[] procs=new File("/proc").listFiles();
        if(procs!=null)for(File dir:procs){
            if(!dir.getName().matches("[0-9]+"))continue;
            try(BufferedReader r=new BufferedReader(new FileReader(new File(dir,"stat")))){
                String row=r.readLine();
                if(row!=null)parents.put(Integer.parseInt(dir.getName()),Integer.parseInt(row.substring(row.lastIndexOf(')')+2).split(" ",3)[1]));
            }catch(IOException|RuntimeException ignored){}
        }
        boolean again;
        do{
            again=false;
            for(Map.Entry<Integer,Integer> e:parents.entrySet())
                if(ids.contains(e.getValue()))again|=ids.add(e.getKey());
        }while(again);
        return ids;
    }

    private static long pss(int pid){
        try(BufferedReader in=new BufferedReader(new FileReader("/proc/"+pid+"/smaps_rollup"))){
            for(String line;(line=in.readLine())!=null;)
                if(line.startsWith("Pss:"))return Long.parseLong(line.split("\\s+")[1])*1024;
        }catch(IOException|NumberFormatException ignored){}
        return pid==android.os.Process.myPid()?android.os.Debug.getPss()*1024:-1;
    }

    synchronized JSONObject report(Path home,Path root,JSONObject req)throws Exception{
        JSONObject data=new JSONObject();
        boolean force=req.optBoolean("refresh");
        if(force||storage==null||SystemClock.elapsedRealtime()-measured>=10000){
            storage=usage(home);
            measured=SystemClock.elapsedRealtime();
        }
        data.put("storage",storage.bytes).put("storagePartial",storage.partial);
        Set<Integer> ids=descendants();
        long memory=0;int sampled=0;
        for(int pid:ids){
            long n=pss(pid);
            if(n>=0){memory+=n;sampled++;}
        }
        data.put("pss",sampled>0?memory:-1).put("processes",ids.size()).put("sampled",sampled);
        Path status=TransferTar.resolve(root,"var/lib/dpkg/status");
        if(Files.isRegularFile(status,NOFOLLOW_LINKS)){
            android.system.StructStat st=android.system.Os.lstat(status.toString());
            String key=st.st_ino+"."+st.st_mtime+"."+st.st_size;
            if(packages==null||force||!stamp.equals(key)){
                packages=installed(status);stamp=key;
            }
            data.put("stamp",stamp).put("count",packages.length());
            if(force||!stamp.equals(req.optString("stamp")))data.put("packages",packages);
        }
        JSONObject sessions=new JSONObject();
        Path live=TransferTar.resolve(root,"run/ce-shells");
        if(Files.isDirectory(live,NOFOLLOW_LINKS))try(DirectoryStream<Path> files=Files.newDirectoryStream(live,"*.env")){
            for(Path f:files){
                String pid=f.getFileName().toString().split("\\.")[0];
                if(!pid.matches("[0-9]{1,8}")||!ids.contains(Integer.parseInt(pid)))continue;
                try{sessions.put(pid,variables(text(f),false));}catch(IOException ignored){}
            }
        }
        return data.put("sessions",sessions).put("env",variables(text(TransferTar.resolve(root,"etc/environment")),true));
    }
}
