package com.ce.ide.core;

import android.content.Context;
import java.io.*;
import java.nio.ByteBuffer;
import java.nio.CharBuffer;
import java.nio.channels.SeekableByteChannel;
import java.nio.charset.*;
import java.nio.file.*;
import java.nio.file.attribute.BasicFileAttributes;
import java.util.Base64;
import java.util.concurrent.*;
import java.util.regex.Pattern;
import org.json.*;

/** One foreground file-browser request per process. Paths travel over stdin only. */
public final class DeviceReader {
    private static final int PREVIEW=128*1024;
    private static final int IMAGE=4*1024*1024;
    private static final Pattern PRIVATE=Pattern.compile(
        "(?i)\\.git|\\.codex|\\.ssh|\\.gnupg|\\.netrc|\\.npmrc|\\.pypirc|\\.env(?:\\..*)?|auth\\.json|credentials(?:\\.json)?|secrets\\.json|automations\\.json|adbkey(?:\\.pub)?");
    private static final Pattern INVALID=Pattern.compile("[/\\\\:\\x00-\\x1f\\x7f]");
    private static final Pattern VIRTUAL=Pattern.compile("^/(?:proc|sys|dev)(?:/.*)?$");

    private static boolean name(String s) {
        return !s.isEmpty()&&!s.equals(".")&&!s.equals("..")&&!INVALID.matcher(s).find()&&!PRIVATE.matcher(s).matches();
    }
    public static JSONObject validate(JSONObject input) throws Exception {
        String op=input.getString("action"), path=input.getString("path"), include=input.optString("include","");
        if(!("files".equals(op)||"file".equals(op)||"stat".equals(op)) ||
                !path.startsWith("/") || path.length()>4096 || VIRTUAL.matcher(path).matches() ||
                (!include.isEmpty() && !name(include)))throw new IOException("此位置不支持预览");
        if(!path.equals("/"))for(String part:path.substring(1).split("/",-1))
            if(!name(part))throw new IOException("此位置不支持预览");
        return new JSONObject().put("op","deviceRead").put("action",op).put("path",path).put("include",include);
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

    static String exchange(ProcessBuilder builder, JSONObject request) throws Exception {
        Process child=builder.start();
        FutureTask<String> result=new FutureTask<>(()->{
            try(OutputStream out=child.getOutputStream()){
                out.write((request.toString()+"\n").getBytes(StandardCharsets.UTF_8));
            }
            try(BufferedReader in=new BufferedReader(new InputStreamReader(child.getInputStream(),StandardCharsets.UTF_8))){
                String line=in.readLine();
                if(line==null||child.waitFor()!=0)throw new IOException("请检查文件访问权限和 Root 授权");
                return new JSONObject(line).toString();
            }
        });
        Thread drain=new Thread(result,"DeviceFileRead");
        drain.start();
        try {
            return result.get(60,TimeUnit.SECONDS);
        } catch(TimeoutException timeout) {
            throw new IOException("读取超时，请检查 Root 授权");
        } catch(ExecutionException failed) {
            throw new IOException("请检查文件访问权限和 Root 授权");
        } finally {
            if(child.isAlive())child.destroyForcibly();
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
    private static JSONObject list(Path dir,String include) throws Exception {
        JSONArray entries=new JSONArray();
        boolean truncated=false,found=false;
        int scanned=0;
        try(DirectoryStream<Path> stream=Files.newDirectoryStream(dir)){
            for(Path entry:stream){
                if(++scanned>2000||entries.length()>=500){truncated=true;break;}
                String base=entry.getFileName().toString();
                if(!name(base)||VIRTUAL.matcher(entry.toString()).matches())continue;
                try{
                    entries.put(row(entry));
                    if(base.equals(include))found=true;
                }catch(IOException ignored){}
            }
        }
        if(truncated&&!found&&!include.isEmpty()&&!VIRTUAL.matcher(dir.resolve(include).toString()).matches()){
            try{entries.put(row(dir.resolve(include)));}catch(IOException ignored){}
        }
        return new JSONObject().put("entries",entries).put("truncated",truncated);
    }

    private static String image(ByteBuffer data) {
        if(data.position()<12)return null;
        if(data.getLong(0)==0x89504e470d0a1a0aL)return "image/png";
        if((data.getInt(0)>>>8)==0xffd8ff)return "image/jpeg";
        if(data.getInt(0)==0x52494646&&data.getInt(8)==0x57454250)return "image/webp";
        if(data.getInt(0)==0x47494638)return "image/gif";
        if(data.getShort(0)==0x424d&&data.getInt(6)==0)return "image/bmp";
        return null;
    }

    private static JSONObject preview(Path file) throws Exception {
        JSONObject result=row(file);
        if(!"file".equals(result.getString("type")))throw new IOException("请选择文件");
        try(SeekableByteChannel input=Files.newByteChannel(file,StandardOpenOption.READ,LinkOption.NOFOLLOW_LINKS)){
            if(!file.toRealPath().equals(file))throw new IOException("不支持通过符号链接预览");
            long size=input.size();
            result.put("size",size);
            ByteBuffer data=ByteBuffer.allocate(PREVIEW+1);
            while(data.hasRemaining()&&input.read(data)>0){}
            String mime=image(data);
            if(mime!=null){
                if(size>IMAGE)throw new IOException("图片过大，无法通过 Root 预览");
                ByteBuffer full=ByteBuffer.allocate((int)size);
                input.position(0);
                while(full.hasRemaining()&&input.read(full)>0){}
                if(full.hasRemaining())throw new IOException("文件已发生变化，请重试");
                return result.put("image",mime).put("binary",true)
                    .put("imageData","data:"+mime+";base64,"+Base64.getEncoder().encodeToString(full.array()));
            }
            boolean truncated=data.position()>PREVIEW;
            data.flip();
            if(truncated)data.limit(PREVIEW);
            CharBuffer text=CharBuffer.allocate(data.remaining());
            CoderResult decoded=StandardCharsets.UTF_8.newDecoder().decode(data,text,!truncated);
            text.flip();
            boolean binary=decoded.isError()||Pattern.compile("[\\x00-\\x08\\x0b\\x0e-\\x1f]").matcher(text).find();
            return result.put("binary",binary).put("truncated",truncated).put("text",binary?"":text.toString());
        }
    }

    static JSONObject execute(JSONObject request) throws Exception {
        JSONObject input=validate(request);
        Path file=Paths.get(input.getString("path"));
        if(!file.toRealPath().equals(file))throw new IOException("不支持通过符号链接预览");
        switch(input.getString("action")){
            case "stat":return row(file);
            case "files":return list(file,input.getString("include"));
            case "file":return preview(file);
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
        System.out.println(response.toString());
    }
}
