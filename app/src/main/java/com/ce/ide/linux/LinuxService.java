package com.ce.ide.linux;

import android.app.Service;
import android.content.Intent;
import com.ce.ide.ssh.Linux;
import java.util.concurrent.locks.*;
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
import java.nio.file.attribute.BasicFileAttributes;
import java.security.MessageDigest;
import java.util.*;
import static java.nio.file.LinkOption.NOFOLLOW_LINKS;

/** A private service and a separate file tree. PRoot is not a separate Android UID. */
public final class LinuxService extends Service {
    private static final ReentrantReadWriteLock gate=new ReentrantReadWriteLock();
    private static final Object init=new Object();
    private static final LinuxStats stats=new LinuxStats();
    private final Binder bridge=new Binder(){
        @Override protected boolean onTransact(int code,Parcel data,Parcel reply,int flags)throws RemoteException{
            if(code!=1)return super.onTransact(code,data,reply,flags);
            data.enforceInterface("com.ce.ssh.v1");
            if(Binder.getCallingUid()!=android.os.Process.myUid())throw new SecurityException();
            ParcelFileDescriptor fd=ParcelFileDescriptor.CREATOR.createFromParcel(data);
            new Thread(()->serve(fd),"LinuxChannel").start();
            reply.writeNoException();return true;
        }
    };
    public IBinder onBind(Intent i){return bridge;}
    private Path root,tools,scratch;
    private Path base(){return getNoBackupFilesDir().toPath().resolve("linux");}

    private static void discard(Path tree)throws Exception{
        if(Files.notExists(tree,NOFOLLOW_LINKS))return;
        // Retired Debian trees may contain directories with mode 000.
        if(Files.isDirectory(tree,NOFOLLOW_LINKS)){
            android.system.Os.chmod(tree.toString(),0700);
            try(DirectoryStream<Path> items=Files.newDirectoryStream(tree)){
                for(Path item:items)discard(item);
            }
        }
        Files.delete(tree);
    }
    private void prepare(boolean reset)throws Exception{
        synchronized(init){
            Path base=base(),live=base.resolve("active"),old=base.resolve("previous"),stage=base.resolve("fresh");
            Files.createDirectories(base);
            if(Files.isSymbolicLink(base))throw new IOException();
            if(!Files.exists(live,NOFOLLOW_LINKS)&&Files.isDirectory(old,NOFOLLOW_LINKS))Files.move(old,live);
            if(Files.exists(old,NOFOLLOW_LINKS))discard(old);
            if(reset||!Files.isDirectory(live,NOFOLLOW_LINKS)){
                discard(stage);
                try{
                    Files.createDirectory(stage);
                    install(stage);
                    if(!reset&&Linux.legacy(this)){
                        Path dest=stage.resolve("debian-13/work");
                        Files.delete(dest);
                        try{
                            Linux.copyWorkspace(this,dest);
                            Files.createFile(stage.resolve("copied"));
                        }catch(Exception e){
                            Files.createDirectories(dest);
                            Files.createFile(stage.resolve("copy-failed"));
                        }
                    }
                    if(Files.exists(live,NOFOLLOW_LINKS))Files.move(live,old);
                    try{Files.move(stage,live);}
                    catch(IOException e){
                        if(Files.exists(old,NOFOLLOW_LINKS))Files.move(old,live);
                        throw e;
                    }
                    stats.clear();
                    discard(old);
                }finally{discard(stage);}
            }
            if(!Files.isDirectory(live,NOFOLLOW_LINKS))throw new IOException();
            root=TransferTar.resolve(live,"debian-13");
            tools=TransferTar.resolve(live,"tools-v2");
            scratch=TransferTar.resolve(live,"scratch");
        }
    }
    private void install(Path home)throws Exception{
        Files.createDirectory(home.resolve("scratch"));
        Path tools=home.resolve("tools-v2");
        if(!Files.exists(tools)){
            Path stage=home.resolve("tools-part");
            discard(stage);Files.createDirectory(stage);
            for(String file:new String[]{"script","proot","loader","libandroid-shmem.so","libtalloc.so.2"}){
                Path target=stage.resolve(file);
                try(InputStream src=getAssets().open("linux/"+file)){Files.copy(src,target);}
                android.system.Os.chmod(target.toString(),0700);
            }
            Files.move(stage,tools);
        }
        Path system=home.resolve("debian-13");
        if(!Files.exists(system,NOFOLLOW_LINKS)){
            Path stage=home.resolve("install-part");
            discard(stage);Files.createDirectory(stage);
            Process untar=new ProcessBuilder("/system/bin/tar","--exclude=usr/bin/perl5.40.1","-xof","-","-C",stage.toString())
                .redirectErrorStream(true).redirectOutput(new File("/dev/null")).start();
            try{
                try(InputStream raw=getAssets().open("linux/debian.tar.gz");
                    InputStream src=new java.util.zip.GZIPInputStream(raw,65536);OutputStream out=untar.getOutputStream()){
                    pipe(src,out);
                }
                if(untar.waitFor()!=0||!Files.isExecutable(stage.resolve("usr/bin/bash")))
                    throw new IOException("无法初始化 Debian 目录");
            }finally{untar.destroy();}
            // Android disallows the single hard link in the pinned Debian archive.
            Files.createSymbolicLink(stage.resolve("usr/bin/perl5.40.1"),Paths.get("perl"));
            Files.createDirectories(stage.resolve("etc/ssl/certs"));
            try(InputStream input=getAssets().open("runtime/certs/ca-certificates.crt")){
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
            Files.createDirectories(stage.resolve("dev/pts"));
            Files.createDirectories(stage.resolve("run/ce-shells"));
            try(InputStream script=getAssets().open("linux/session.bash")){
                Files.copy(script,stage.resolve("etc/ce-session.bash"));
            }
            Files.write(stage.resolve("etc/environment"),LinuxStats.DEFAULTS.getBytes(StandardCharsets.UTF_8));
            Files.move(stage,system);
        }
    }

    private String initialDirectory()throws IOException{
        Path config=root.getParent().resolve("cwd");
        if(Files.isRegularFile(config,NOFOLLOW_LINKS)){
            String value=new String(Files.readAllBytes(config),StandardCharsets.UTF_8);
            try{if(Files.isDirectory(path(value),NOFOLLOW_LINKS))return value;}catch(IOException ignored){}
        }
        return "/work";
    }

    private synchronized JSONObject settings(JSONObject req)throws Exception{
        Path home=root.getParent();
        switch(req.getString("op")){
            case "directory":
                String value=req.getString("path");
                if(!Files.isDirectory(path(value),NOFOLLOW_LINKS))throw new IOException("请选择已有的沙盒目录");
                LinuxStats.replace(home.resolve("cwd"),value);
                break;
            case "environment":
                LinuxStats.changeEnvironment(path("/etc/environment"),req);
                break;
            case "recover":
                if(!Files.isRegularFile(home.resolve("copy-failed"),NOFOLLOW_LINKS))throw new IOException();
                Linux.copyWorkspace(this,path("/work/legacy"));
                Files.move(home.resolve("copy-failed"),home.resolve("recovered"));
                break;
        }
        return stats.report(home,root,req).put("cwd",initialDirectory())
            .put("migration",Files.exists(home.resolve("copy-failed"))?"failed":
                Files.exists(home.resolve("copied"))?"copied":Files.exists(home.resolve("recovered"))?"recovered":"");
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
        if(n<0||n>102*1024*1024)throw new IOException();
        byte[] b=new byte[n];in.readFully(b);return new JSONObject(new String(b,StandardCharsets.UTF_8));
    }
    private void serve(ParcelFileDescriptor fd){
        try(ParcelFileDescriptor f=fd;DataInputStream in=new DataInputStream(new BufferedInputStream(
            new ParcelFileDescriptor.AutoCloseInputStream(fd),65536));
            DataOutputStream out=new DataOutputStream(new BufferedOutputStream(new ParcelFileDescriptor.AutoCloseOutputStream(fd),65536))){
            try{
                JSONObject req=request(in);String op=req.getString("op");
                boolean exclusive=op.equals("reset")||op.equals("recover");
                Lock lock=exclusive?gate.writeLock():gate.readLock();
                if(!lock.tryLock())throw new IOException("请先关闭沙盒终端并等待文件操作完成");
                try{
                    prepare(op.equals("reset"));
                    if(Arrays.asList("reset","recover","settings","environment","directory").contains(op)){
                        packet(out,4,settings(req));return;
                    }
                    if(op.equals("pty")||op.equals("exec")){run(req,in,out);return;}
                    if(op.equals("tree")){
                        packet(out,4,"{}");
                        for(;;)packet(out,4,file(request(in),in,out));
                    }
                    packet(out,4,file(req,in,out));
                }finally{lock.unlock();}
            }catch(EOFException ignored){}
            catch(Exception e){
                android.util.Log.w("CodexLinux","Operation failed",e);
                packet(out,5,e instanceof FileAlreadyExistsException?"目标已存在，请换一个名称":
                    e instanceof NoSuchFileException?"文件不存在":e.getMessage()!=null&&e.getMessage().startsWith("文件版本")?
                    "文件版本冲突":e instanceof IOException&&e.getMessage()!=null&&e.getMessage().matches("^[一-龥].*")?e.getMessage():"Linux 操作未完成，请检查路径、空间和权限");
            }
        }catch(Exception ignored){}
    }
    private String revision(Path p)throws Exception{
        return Base64.getEncoder().encodeToString(MessageDigest.getInstance("SHA-256").digest(content(p)));
    }
    private byte[] content(Path p)throws IOException{
        if(!Files.isRegularFile(p,NOFOLLOW_LINKS)||Files.size(p)>com.ce.ide.core.DeviceReader.PREVIEW)throw new IOException();
        try(InputStream in=Files.newInputStream(p,NOFOLLOW_LINKS);ByteArrayOutputStream data=new ByteArrayOutputStream()){
            long size=Files.size(p);if(size>com.ce.ide.core.DeviceReader.PREVIEW)throw new IOException();
            TransferTar.copy(in,data,size,n->{});return data.toByteArray();
        }
    }
    private JSONObject file(JSONObject req,DataInputStream in,DataOutputStream out)throws Exception{
        JSONObject result=new JSONObject();
        String op=req.getString("op"),name=req.optString("path","/");
        if(op.equals("home"))return result.put("path",initialDirectory());
        Path p=path(name);
        if(op.equals("stat")){
            BasicFileAttributes attr=Files.readAttributes(p,BasicFileAttributes.class,NOFOLLOW_LINKS);
            if(!attr.isDirectory()&&!attr.isRegularFile())throw new IOException("不支持链接或特殊文件");
            return result.put("path",root.relativize(p).toString()).put("type",attr.isDirectory()?"directory":"file");
        }
        if(op.equals("files")){
            JSONArray rows=new JSONArray();
            try(DirectoryStream<Path> ds=Files.newDirectoryStream(p)){
                for(Path f:ds){
                    BasicFileAttributes attr;
                    try{attr=Files.readAttributes(f,BasicFileAttributes.class,NOFOLLOW_LINKS);}
                    catch(NoSuchFileException removed){continue;}
                    catch(AccessDeniedException denied){continue;}
                    boolean dir=attr.isDirectory(),regular=attr.isRegularFile();
                    rows.put(new JSONObject().put("name",f.getFileName().toString()).put("path",root.relativize(f).toString())
                        .put("type",dir?"directory":"file").put("special",!dir&&!regular)
                        .put("size",regular?attr.size():0).put("mtimeMs",attr.lastModifiedTime().toMillis()));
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
            if(!Files.isRegularFile(p,NOFOLLOW_LINKS))return result.put("binary",true);
            if(Files.size(p)>com.ce.ide.core.DeviceReader.PREVIEW)return result.put("tooLarge","text").put("size",Files.size(p));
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
                    }else{
                        String encoding=req.optString("encoding","utf-8");
                        boolean le="utf-16le".equals(encoding),be="utf-16be".equals(encoding);
                        byte[] data=((le||be||"utf-8-bom".equals(encoding)?"\ufeff":"")+req.optString("text"))
                            .getBytes(le?StandardCharsets.UTF_16LE:be?StandardCharsets.UTF_16BE:StandardCharsets.UTF_8);
                        if(data.length>com.ce.ide.core.DeviceReader.PREVIEW)throw new IOException("文本超过 50 MB，无法保存");
                        dest.write(data);
                    }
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
        String cwd=req.optString("cwd");if(cwd.isEmpty())cwd=initialDirectory();
        if(!Files.isDirectory(path(cwd),NOFOLLOW_LINKS))throw new IOException();
        List<String> args=new ArrayList<>();
        Path marker=Files.createTempFile(scratch,"tty-",null);
        // Bind the device nodes and proc entries needed by Debian, never the host trees.
        List<String> mounts=new ArrayList<>();
        for(String item:new String[]{"/dev/null","/dev/zero","/dev/random","/dev/urandom","/dev/tty","/dev/pts",
                "/proc/self/fd","/proc/self/exe","/proc/self/status","/proc/self/maps","/proc/self/cmdline","/proc/self/stat",
                "/proc/cpuinfo","/proc/meminfo","/proc/sys/kernel/random/uuid"}){
            if(new File(item).canRead()||item.equals("/dev/pts"))Collections.addAll(mounts,"-b",item);
        }
        if(pty)Collections.addAll(args,tools.resolve("script").toString(),"-q","-f","-e","-c",
            "/system/bin/stty rows $ROWS cols $COLS; /system/bin/tty > \"$MARKER\"; exec \"$TOOLS/proot\" -0 --link2symlink -r \"$DIST\" "+
            String.join(" ",mounts)+" -w \"$WORK\" /usr/bin/env -i HOME=/root TERM=xterm-256color LANG=C.UTF-8 PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin SHELL=/bin/bash TMPDIR=/tmp /bin/bash --rcfile /etc/ce-session.bash -i","/dev/null");
        else{
            Collections.addAll(args,tools.resolve("proot").toString(),"-0","--link2symlink","-r",root.toString());
            args.addAll(mounts);
            Collections.addAll(args,"-w",cwd,"/usr/bin/env","-i","HOME=/root","TERM=xterm-256color","LANG=C.UTF-8",
                "PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin","SHELL=/bin/bash","TMPDIR=/tmp",
                "/bin/bash","/etc/ce-session.bash",req.getString("command"));
        }
        ProcessBuilder builder=new ProcessBuilder(args).directory(root.toFile()).redirectErrorStream(pty);
        Map<String,String> env=builder.environment();env.clear();
        env.put("LD_LIBRARY_PATH",tools.toString());env.put("PROOT_LOADER",tools.resolve("loader").toString());
        env.put("PROOT_TMP_DIR",scratch.toString());env.put("TMPDIR",scratch.toString());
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
            else{
                child.getOutputStream().close();
                new Thread(()->{
                    try{
                        if(in.readUnsignedByte()==7&&in.readInt()==0){
                            child.destroy();
                            if(!child.waitFor(2,java.util.concurrent.TimeUnit.SECONDS))child.destroyForcibly();
                        }
                    }catch(IOException e){if(child.isAlive())child.destroy();}
                    catch(InterruptedException e){Thread.currentThread().interrupt();}
                },"LinuxStop").start();
            }
            int exit=child.waitFor();stdout.join();if(stderr!=null)stderr.join();
            packet(out,3,exit);
        }finally{child.destroy();Files.deleteIfExists(marker);}
    }
}
