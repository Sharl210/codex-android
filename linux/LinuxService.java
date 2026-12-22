package com.ce.ide.linux;

import android.app.Service;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Binder;
import android.os.IBinder;
import android.os.Parcel;
import android.os.ParcelFileDescriptor;
import android.os.RemoteException;
import com.ce.ide.ssh.TransferTar;
import org.json.*;
import java.io.*;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.security.MessageDigest;
import java.util.*;
import static java.nio.file.LinkOption.NOFOLLOW_LINKS;

/** Only this package owns the distribution. PRoot translates Linux paths;
 * Android's separate UID and SELinux enforce the data boundary. */
public final class LinuxService extends Service {
    private static final String MAIN="com.ce.ide";
    private final Binder bridge=new Binder(){
        @Override protected boolean onTransact(int code,Parcel data,Parcel reply,int flags)throws RemoteException{
            if(code!=1)return super.onTransact(code,data,reply,flags);
            data.enforceInterface("com.ce.ssh.v1");
            int uid=Binder.getCallingUid();
            PackageManager pm=getPackageManager();
            if(!MAIN.equals(pm.getNameForUid(uid))||pm.checkSignatures(MAIN,getPackageName())!=PackageManager.SIGNATURE_MATCH)
                throw new SecurityException();
            ParcelFileDescriptor fd=ParcelFileDescriptor.CREATOR.createFromParcel(data);
            new Thread(()->serve(fd),"LinuxChannel").start();
            reply.writeNoException();return true;
        }
    };
    public IBinder onBind(Intent i){return bridge;}
    private Path root,tools;
    private synchronized void prepare()throws Exception{
        if(root!=null)return;
        Path home=getFilesDir().toPath();
        tools=home.resolve("tools-v2");
        if(!Files.exists(tools)){
            Path stage=home.resolve("tools-part");
            TransferTar.clean(stage);Files.createDirectory(stage);
            for(String file:new String[]{"script","proot","loader","libandroid-shmem.so","libtalloc.so.2"}){
                Path target=stage.resolve(file);
                try(InputStream src=getAssets().open(file)){Files.copy(src,target);}
                android.system.Os.chmod(target.toString(),0700);
            }
            Files.move(stage,tools);
        }
        Path system=home.resolve("debian-13");
        if(!Files.exists(system,NOFOLLOW_LINKS)){
            Path stage=home.resolve("install-part");
            TransferTar.clean(stage);Files.createDirectory(stage);
            Process untar=new ProcessBuilder("/system/bin/tar","--exclude=usr/bin/perl5.40.1","-xof","-","-C",stage.toString())
                .redirectErrorStream(true).redirectOutput(new File("/dev/null")).start();
            try{
                try(InputStream raw=getAssets().open("debian.tar.gz");
                    InputStream src=new java.util.zip.GZIPInputStream(raw,65536);OutputStream out=untar.getOutputStream()){
                    pipe(src,out);
                }
                if(untar.waitFor()!=0||!Files.isExecutable(stage.resolve("usr/bin/bash")))
                    throw new IOException("无法初始化 Debian 目录");
            }finally{untar.destroy();}
            // Android disallows the single hard link in the pinned Debian archive.
            Files.createSymbolicLink(stage.resolve("usr/bin/perl5.40.1"),Paths.get("perl"));
            Files.createDirectories(stage.resolve("etc/ssl/certs"));
            try(InputStream input=getAssets().open("ca-certificates.crt")){
                Files.copy(input,stage.resolve("etc/ssl/certs/ca-certificates.crt"),StandardCopyOption.REPLACE_EXISTING);
            }
            Files.createDirectories(stage.resolve("usr/lib/ssl"));
            Files.createSymbolicLink(stage.resolve("usr/lib/ssl/cert.pem"),Paths.get("../../../etc/ssl/certs/ca-certificates.crt"));
            Files.write(stage.resolve("etc/apt/apt.conf.d/90ce-ca"),
                "Acquire::https::CaInfo \"/etc/ssl/certs/ca-certificates.crt\";\n".getBytes(StandardCharsets.UTF_8));
            Path sources=stage.resolve("etc/apt/sources.list.d/debian.sources");
            String mirror=new String(Files.readAllBytes(sources),StandardCharsets.UTF_8);
            Files.write(sources,mirror.replace("URIs: http://deb.debian.org/","URIs: https://deb.debian.org/").getBytes(StandardCharsets.UTF_8));
            Files.createDirectories(stage.resolve("work"));
            Files.createDirectories(stage.resolve("tmp"));
            android.system.Os.chmod(stage.resolve("tmp").toString(),01777);
            Files.move(stage,system);
        }
        // Adopt the previous workspace only. Never merge system files across distributions.
        Path legacy=home.resolve("alpine"),previous=legacy.resolve("work"),work=system.resolve("work");
        Path migrated=home.resolve("workspace-v2");
        if(!Files.exists(migrated,NOFOLLOW_LINKS)){
            if(Files.isDirectory(legacy,NOFOLLOW_LINKS)&&Files.isDirectory(previous,NOFOLLOW_LINKS)){
                if(Files.isDirectory(work,NOFOLLOW_LINKS)){
                    try(DirectoryStream<Path> dir=Files.newDirectoryStream(work)){
                        if(dir.iterator().hasNext())throw new IOException("工作目录已存在，请先备份");
                    }
                    Files.delete(work);
                }
                Files.move(previous,work);
            }
            Files.createFile(migrated);
        }
        root=system;
    }
    private synchronized void updateDns()throws IOException{
        android.net.ConnectivityManager cm=getSystemService(android.net.ConnectivityManager.class);
        android.net.LinkProperties link=cm==null?null:cm.getLinkProperties(cm.getActiveNetwork());
        if(link==null)return;
        StringBuilder config=new StringBuilder();
        for(java.net.InetAddress ip:link.getDnsServers())
            config.append("nameserver ").append(ip.getHostAddress()).append('\n');
        if(config.length()==0)return;
        Path file=path("/etc/resolv.conf");
        Path tmp=Files.createTempFile(file.getParent(),".dns-",null);
        try{
            Files.write(tmp,config.toString().getBytes(StandardCharsets.UTF_8));
            Files.move(tmp,file,StandardCopyOption.REPLACE_EXISTING);
        }finally{Files.deleteIfExists(tmp);}
    }
    private Path path(String name)throws IOException{
        if(name.equals("/"))return root;
        if(!name.startsWith("/"))throw new IOException("请使用 Linux 绝对路径");
        return TransferTar.resolve(root,name.substring(1));
    }
    private static void pipe(InputStream src,OutputStream out)throws IOException{
        byte[] b=new byte[65536];for(int n;(n=src.read(b))!=-1;)out.write(b,0,n);
    }
    private static void packet(DataOutputStream out,int kind,byte[] data,int n)throws IOException{
        synchronized(out){out.writeByte(kind);out.writeInt(n);out.write(data,0,n);out.flush();}
    }
    private static void packet(DataOutputStream out,int kind,Object value)throws IOException{
        byte[] text=value.toString().getBytes(StandardCharsets.UTF_8);packet(out,kind,text,text.length);
    }
    private static JSONObject request(DataInputStream in)throws Exception{
        int n=in.readInt();
        if(n<0||n>8*1024*1024)throw new IOException();
        byte[] b=new byte[n];in.readFully(b);return new JSONObject(new String(b,StandardCharsets.UTF_8));
    }
    private void serve(ParcelFileDescriptor fd){
        try(ParcelFileDescriptor f=fd;DataInputStream in=new DataInputStream(new BufferedInputStream(
            new ParcelFileDescriptor.AutoCloseInputStream(fd),65536));
            DataOutputStream out=new DataOutputStream(new BufferedOutputStream(new ParcelFileDescriptor.AutoCloseOutputStream(fd),65536))){
            try{
                JSONObject req=request(in);String op=req.getString("op");
                prepare();
                if(op.equals("pty")||op.equals("exec")){run(req,in,out);return;}
                if(op.equals("tree")){
                    packet(out,4,"{}");
                    for(;;)packet(out,4,file(request(in),in,out));
                }
                packet(out,4,file(req,in,out));
            }catch(EOFException ignored){}
            catch(Exception e){
                android.util.Log.w("CodexLinux","Operation failed",e);
                packet(out,5,e instanceof FileAlreadyExistsException?"目标已存在，请换一个名称":
                    e instanceof NoSuchFileException?"文件不存在":e.getMessage()!=null&&e.getMessage().startsWith("文件版本")?
                    "文件版本冲突":"Linux 操作未完成，请检查路径和权限");
            }
        }catch(Exception ignored){}
    }
    private String revision(Path p)throws Exception{
        return Base64.getEncoder().encodeToString(MessageDigest.getInstance("SHA-256").digest(content(p)));
    }
    private byte[] content(Path p)throws IOException{
        if(!Files.isRegularFile(p,NOFOLLOW_LINKS)||Files.size(p)>524288)throw new IOException();
        try(InputStream in=Files.newInputStream(p,NOFOLLOW_LINKS);ByteArrayOutputStream data=new ByteArrayOutputStream()){
            long size=Files.size(p);if(size>524288)throw new IOException();
            TransferTar.copy(in,data,size,n->{});return data.toByteArray();
        }
    }
    private JSONObject file(JSONObject req,DataInputStream in,DataOutputStream out)throws Exception{
        JSONObject result=new JSONObject();
        String op=req.getString("op"),name=req.optString("path","/");
        if(op.equals("home"))return result.put("path","/work");
        Path p=path(name);
        if(op.equals("files")){
            JSONArray rows=new JSONArray();
            try(DirectoryStream<Path> ds=Files.newDirectoryStream(p)){
                ArrayList<Path> list=new ArrayList<>();for(Path f:ds)list.add(f);
                list.sort(Comparator.comparing((Path f)->!Files.isDirectory(f,NOFOLLOW_LINKS)).thenComparing(Path::toString));
                for(Path f:list){
                    boolean dir=Files.isDirectory(f,NOFOLLOW_LINKS),regular=Files.isRegularFile(f,NOFOLLOW_LINKS);
                    rows.put(new JSONObject().put("name",f.getFileName().toString()).put("path",root.relativize(f).toString())
                        .put("type",dir?"directory":"file").put("special",!dir&&!regular).put("size",regular?Files.size(f):0));
                }
            }
            return result.put("entries",rows);
        }
        if(p.equals(root))throw new IOException();
        if(op.equals("receive")||op.equals("send")){
            packet(out,4,"{}");
            if(op.equals("receive"))TransferTar.receive(in,p,req.getString("id"),n->{});
            else TransferTar.send(p,out,n->{});
        }else if(op.equals("cleanup"))TransferTar.clean(TransferTar.temporary(p,req.getString("id")));
        else if(op.equals("file")){
            if(!Files.isRegularFile(p,NOFOLLOW_LINKS)||Files.size(p)>524288)return result.put("binary",true);
            byte[] data=content(p);
            try{
                String text=StandardCharsets.UTF_8.newDecoder().decode(ByteBuffer.wrap(data)).toString();
                if(text.indexOf(0)>=0)return result.put("binary",true);
                return result.put("text",text).put("path",name.substring(1)).put("revision",
                    Base64.getEncoder().encodeToString(MessageDigest.getInstance("SHA-256").digest(data)));
            }catch(java.nio.charset.CharacterCodingException invalid){return result.put("binary",true);}
        }else if(op.equals("mkdir"))Files.createDirectory(p);
        else if(op.equals("remove"))Files.delete(p);
        else if(op.equals("rename"))Files.move(p,path(req.getString("dest")));
        else if(op.equals("copy")){
            if(!Files.isRegularFile(p,NOFOLLOW_LINKS))throw new IOException();
            try(InputStream source=Files.newInputStream(p,NOFOLLOW_LINKS)){Files.copy(source,path(req.getString("dest")));}
        }else if(op.equals("download")){
            if(!Files.isRegularFile(p,NOFOLLOW_LINKS))throw new IOException();
            packet(out,6,Files.size(p));
            try(InputStream source=Files.newInputStream(p,NOFOLLOW_LINKS)){
                byte[] b=new byte[65536];for(int n;(n=source.read(b))!=-1;)packet(out,1,b,n);
            }
        }else if(op.equals("upload")||op.equals("create")||op.equals("save")){
            boolean save=op.equals("save");
            Path tmp=Files.createTempFile(p.getParent(),".ce-write-",null);
            try{
                try(OutputStream dest=Files.newOutputStream(tmp)){
                    if(op.equals("upload")){
                        packet(out,6,"");
                        for(int n;(n=in.readInt())!=0;){
                            if(n<0||n>65536)throw new IOException();
                            TransferTar.copy(in,dest,n,k->{});
                        }
                    }else dest.write(req.optString("text").getBytes(StandardCharsets.UTF_8));
                }
                if(save){
                    if(!revision(p).equals(req.getString("revision")))throw new IOException("文件版本冲突");
                    Files.move(tmp,p,StandardCopyOption.REPLACE_EXISTING);
                }else Files.move(tmp,p);
                if(!op.equals("upload"))result.put("revision",revision(p));
            }finally{Files.deleteIfExists(tmp);}
        }else throw new IOException();
        return result;
    }
    private Thread pump(Process child,InputStream src,DataOutputStream out,int type){
        Thread t=new Thread(()->{
            try{
                byte[] b=new byte[16384];for(int n;(n=src.read(b))!=-1;)packet(out,type,b,n);
            }catch(IOException e){child.destroy();}
        },"LinuxOutput");t.start();return t;
    }
    private void run(JSONObject req,DataInputStream in,DataOutputStream out)throws Exception{
        updateDns();
        boolean pty=req.getString("op").equals("pty");
        String cwd=req.optString("cwd");if(cwd.isEmpty())cwd="/work";
        if(!Files.isDirectory(path(cwd),NOFOLLOW_LINKS))throw new IOException();
        List<String> args=new ArrayList<>();
        Path marker=Files.createTempFile(getCacheDir().toPath(),"tty-",null);
        if(pty)Collections.addAll(args,tools.resolve("script").toString(),"-q","-f","-e","-c",
            "/system/bin/stty rows $ROWS cols $COLS; /system/bin/tty > \"$MARKER\"; exec \"$TOOLS/proot\" -0 --link2symlink -r \"$DIST\" -b /dev -b /proc -w \"$WORK\" /usr/bin/env -i HOME=/root TERM=xterm-256color LANG=C.UTF-8 PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin SHELL=/bin/bash TMPDIR=/tmp /bin/bash -i","/dev/null");
        else Collections.addAll(args,tools.resolve("proot").toString(),"-0","--link2symlink","-r",root.toString(),"-b","/dev","-b","/proc","-w",cwd,
            "/usr/bin/env","-i","HOME=/root","TERM=xterm-256color","LANG=C.UTF-8",
            "PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin","SHELL=/bin/bash","TMPDIR=/tmp","/bin/bash","-c",req.getString("command"));
        ProcessBuilder builder=new ProcessBuilder(args).directory(root.toFile()).redirectErrorStream(pty);
        Map<String,String> env=builder.environment();env.clear();
        env.put("LD_LIBRARY_PATH",tools.toString());env.put("PROOT_LOADER",tools.resolve("loader").toString());
        env.put("PROOT_TMP_DIR",getCacheDir().getPath());env.put("TMPDIR",getCacheDir().getPath());
        env.put("PATH","/system/bin");env.put("SHELL","/system/bin/sh");env.put("TERM","xterm-256color");
        env.put("TOOLS",tools.toString());env.put("DIST",root.toString());env.put("WORK",cwd);
        env.put("ROWS",String.valueOf(req.optInt("rows",24)));env.put("COLS",String.valueOf(req.optInt("cols",80)));
        env.put("MARKER",marker.toString());
        Process child=builder.start();
        try{
            packet(out,4,new JSONObject().put("identity","debian-13").put("name","Linux 沙盒").put("account","Debian 13").put("cwd",cwd));
            Thread stdout=pump(child,child.getInputStream(),out,1);
            Thread stderr=pty?null:pump(child,child.getErrorStream(),out,2);
            if(pty)new Thread(()->{
                try(OutputStream keys=child.getOutputStream()){
                    while(child.isAlive()){
                        int event=in.readUnsignedByte(),n=in.readInt();
                        if(n<0||n>1048576)break;
                        byte[] b=new byte[n];in.readFully(b);
                        if(event==1){keys.write(b);keys.flush();}
                        if(event==2&&n==8&&Files.size(marker)<128){
                            String device=new String(Files.readAllBytes(marker),StandardCharsets.UTF_8).trim();
                            ByteBuffer size=ByteBuffer.wrap(b);
                            if(device.matches("/dev/pts/[0-9]+"))new ProcessBuilder("/system/bin/stty","-F",device,"cols",
                                String.valueOf(size.getInt()),"rows",String.valueOf(size.getInt())).start().waitFor();
                        }
                    }
                }catch(Exception ignored){}finally{child.destroy();}
            },"LinuxInput").start();
            else child.getOutputStream().close();
            int exit=child.waitFor();stdout.join();if(stderr!=null)stderr.join();
            packet(out,3,exit);
        }finally{child.destroy();Files.deleteIfExists(marker);}
    }
}
