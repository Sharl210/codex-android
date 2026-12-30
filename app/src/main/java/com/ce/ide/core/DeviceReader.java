package com.ce.ide.core;

import android.content.Context;
import java.io.*;
import java.nio.ByteBuffer;
import java.nio.channels.SeekableByteChannel;
import java.nio.charset.*;
import java.nio.file.*;
import java.nio.file.attribute.BasicFileAttributes;
import java.util.concurrent.*;
import java.util.regex.Pattern;
import org.json.*;

/** One foreground file-browser request per process. Paths travel over stdin only. */
public final class DeviceReader {
    public static final int PREVIEW=50*1024*1024;
    public static final int IMAGE_LIMIT=100*1024*1024;
    private static final Pattern PRIVATE=Pattern.compile(
        "(?i)\\.git|\\.codex|\\.ssh|\\.gnupg|\\.netrc|\\.npmrc|\\.pypirc|\\.env(?:\\..*)?|auth\\.json|credentials(?:\\.json)?|secrets\\.json|automations\\.json|adbkey(?:\\.pub)?");
    private static final Pattern INVALID=Pattern.compile("[/\\\\:\\x00-\\x1f\\x7f]");
    private static final Pattern VIRTUAL=Pattern.compile("^/(?:proc|sys|dev)(?:/.*)?$");

    private static boolean name(String s) {
        return !s.isEmpty()&&!s.equals(".")&&!s.equals("..")&&!INVALID.matcher(s).find()&&!PRIVATE.matcher(s).matches();
    }
    public static JSONObject validate(JSONObject input) throws Exception {
        String op=input.getString("action"), path=input.getString("path");
        if(!("files".equals(op)||"file".equals(op)||"stat".equals(op)) ||
                !path.startsWith("/") || path.length()>4096 || VIRTUAL.matcher(path).matches())throw new IOException("此位置不支持预览");
        if(!path.equals("/"))for(String part:path.substring(1).split("/",-1))
            if(!name(part))throw new IOException("此位置不支持预览");
        return new JSONObject().put("op","deviceRead").put("action",op).put("path",path);
    }

    public static String read(Context context,JSONObject request) throws Exception {
        String su=RootProtection.su();
        if(su==null)throw new IOException("当前权限无法读取此位置");
        String apk=context.getPackageCodePath();
        if(!apk.matches("/[a-zA-Z0-9_./=+~-]+\\.apk"))throw new IOException("无法启动文件预览");
        String command="export CLASSPATH='"+apk+"'; exec /system/bin/app_process /system/bin com.ce.ide.core.DeviceReader";
        ProcessBuilder builder=new ProcessBuilder(su,"-c",command);
        builder.environment().remove("LD_PRELOAD");
        builder.environment().remove("LD_LIBRARY_PATH");
        builder.redirectError(new File("/dev/null"));
        return exchange(builder,validate(request));
    }

    public static final String PREFIX="/__ce_preview/";
    private static final ConcurrentHashMap<String,Preview> pending=new ConcurrentHashMap<>();
    private static final ScheduledExecutorService expiry=Executors.newSingleThreadScheduledExecutor(r->{
        Thread thread=new Thread(r,"PreviewExpiry");
        thread.setDaemon(true);
        return thread;
    });
    public static final class Preview extends FilterInputStream {
        public final String mime;
        public final long length;
        private final Process child;
        private Preview(InputStream input,String type,long bytes,Process process) {
            super(input);
            mime=type;
            length=bytes;
            child=process;
        }
        @Override public void close()throws IOException{
            if(child!=null&&child.isAlive())child.destroyForcibly();
            super.close();
        }
    }
    public static Preview take(String url){return pending.remove(url);}
    public static String publish(InputStream input,String type,long bytes,Process child){
        String url=PREFIX+java.util.UUID.randomUUID();
        pending.put(url,new Preview(input,type,bytes,child));
        expiry.schedule(()->{
            Preview orphan=take(url);
            if(orphan!=null)try{orphan.close();}catch(IOException ignored){}
        },30,TimeUnit.SECONDS);
        return url;
    }
    static String exchange(ProcessBuilder builder, JSONObject request) throws Exception {
        Process child=builder.start();
        BufferedInputStream input=new BufferedInputStream(child.getInputStream(),65536);
        FutureTask<JSONObject> result=new FutureTask<>(()->{
            try(OutputStream out=child.getOutputStream()){
                out.write((request.toString()+"\n").getBytes(StandardCharsets.UTF_8));
            }
            ByteArrayOutputStream header=new ByteArrayOutputStream();
            for(int ch;(ch=input.read())!=-1;){
                if(ch=='\n')return new JSONObject(header.toString("UTF-8"));
                header.write(ch);
            }
            throw new EOFException();
        });
        boolean transferred=false;
        new Thread(result,"DeviceFileRead").start();
        try {
            JSONObject meta=result.get(60,TimeUnit.SECONDS);
            if(meta.has("bytes")){
                String url=publish(input,meta.optString("image","text/plain"),meta.getLong("bytes"),child);
                transferred=true;
                meta.put("stream",url);
            }
            return meta.toString();
        } catch(TimeoutException timeout) {
            throw new IOException("读取超时，请检查 Root 授权");
        } catch(ExecutionException failed) {
            throw new IOException("请检查文件访问权限和 Root 授权");
        } finally {
            if(!transferred){
                if(child.isAlive())child.destroyForcibly();
                input.close();
            }
            result.cancel(true);
        }
    }

    private static BasicFileAttributes attributes(Path path) throws IOException {
        return Files.readAttributes(path,BasicFileAttributes.class,LinkOption.NOFOLLOW_LINKS);
    }
    private static JSONObject row(Path path) throws Exception {
        BasicFileAttributes info=attributes(path);
        if(!info.isDirectory()&&!info.isRegularFile())throw new IOException("无法预览此文件类型");
        return new JSONObject().put("name",path.getFileName()==null?"/":path.getFileName().toString())
            .put("type",info.isDirectory()?"directory":"file").put("path",path.toString().substring(1))
            .put("mtimeMs",info.lastModifiedTime().toMillis());
    }
    private static JSONObject list(Path dir) throws Exception {
        JSONArray entries=new JSONArray();
        try(DirectoryStream<Path> stream=Files.newDirectoryStream(dir)){
            for(Path entry:stream){
                String base=entry.getFileName().toString();
                if(!name(base)||VIRTUAL.matcher(entry.toString()).matches())continue;
                try{
                    entries.put(row(entry));
                }catch(IOException ignored){}
            }
        }
        return new JSONObject().put("entries",entries).put("truncated",false);
    }

    public static String image(ByteBuffer data) {
        if(data.position()<12)return null;
        if(data.getLong(0)==0x89504e470d0a1a0aL)return "image/png";
        if((data.getInt(0)>>>8)==0xffd8ff)return "image/jpeg";
        if(data.getInt(0)==0x52494646&&data.getInt(8)==0x57454250)return "image/webp";
        if(data.getInt(0)==0x47494638)return "image/gif";
        if(data.getShort(0)==0x424d&&data.getInt(6)==0)return "image/bmp";
        return null;
    }

    public static boolean exceedsLimit(JSONObject result,long size,String mime,ByteBuffer header)throws Exception{
        if(size<=(mime==null?PREVIEW:IMAGE_LIMIT))return false;
        result.put("size",size);
        if(mime==null&&header.position()>=2&&header.getShort(0)!=(short)0xfffe&&header.getShort(0)!=(short)0xfeff){
            for(int n=0;n<Math.min(12,header.position());n++)if(header.get(n)==0){
                result.put("binary",true);
                return true;
            }
        }
        result.put("tooLarge",mime==null?"text":"image");
        return true;
    }

    private static void preview(Path file) throws Exception {
        JSONObject result=row(file);
        if(!"file".equals(result.getString("type")))throw new IOException("请选择文件");
        try(SeekableByteChannel input=Files.newByteChannel(file,StandardOpenOption.READ,LinkOption.NOFOLLOW_LINKS)){
            if(!file.toRealPath().equals(file))throw new IOException("不支持通过符号链接预览");
            long size=input.size();
            ByteBuffer data=ByteBuffer.allocate(65536);
            while(data.position()<12&&input.read(data)>0){}
            String mime=image(data);
            if(exceedsLimit(result,size,mime,data)){
                System.out.println(result.toString());
                return;
            }
            long remaining=size;
            result.put("size",size).put("bytes",remaining).put("truncated",remaining<size);
            if(mime!=null)result.put("image",mime).put("binary",true);
            input.position(0);
            System.out.println(result.toString());
            while(remaining>0&&!System.out.checkError()){
                data.clear();
                data.limit((int)Math.min(data.capacity(),remaining));
                int count=input.read(data);
                if(count<=0)break;
                System.out.write(data.array(),0,count);
                remaining-=count;
            }
            System.out.flush();
        }
    }

    static JSONObject execute(JSONObject request) throws Exception {
        JSONObject input=validate(request);
        Path file=Paths.get(input.getString("path"));
        if(!file.toRealPath().equals(file))throw new IOException("不支持通过符号链接预览");
        switch(input.getString("action")){
            case "stat":return row(file);
            case "files":return list(file);
            case "file":preview(file);return null;
            default:throw new IOException("不支持的文件操作");
        }
    }

    public static void main(String[] args) throws Exception {
        JSONObject response;
        try(BufferedReader in=new BufferedReader(new InputStreamReader(System.in,StandardCharsets.UTF_8))){
            response=execute(new JSONObject(in.readLine()));
        }catch(NoSuchFileException missing){
            response=new JSONObject().put("error","找不到文件或文件夹");
        }catch(Exception e){
            String message=e.getMessage();
            response=new JSONObject().put("error",message!=null&&message.matches("^[一-龥].*")?
                message:"当前权限无法读取此位置");
        }
        if(response!=null)System.out.println(response.toString());
    }
}
