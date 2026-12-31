package com.ce.ide.ssh;

import android.content.Context;
import org.json.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.*;
import java.util.zip.*;

final class FileStore implements AutoCloseable {
    interface Progress { void update(long bytes)throws IOException; }
    private final Path root;
    private final Ssh.Stream link;
    private final byte[] buffer=new byte[32768];
    private final Progress progress;

    static FileStore open(Context ctx,JSONObject req,Progress progress)throws Exception{
        if(req.has("workspace")){
            String root=req.getString("workspace");
            JSONArray items=null;
            for(int i=0;i<60;i++){
                progress.update(0);
                try{items=Ssh.nativeRows("file-roots",null);}
                catch(java.net.ConnectException e){if(i==59)throw e;}
                if(items!=null&&items.length()>0)break;
                Thread.sleep(250);
            }
            if(items==null)throw new IOException("项目列表尚未就绪");
            for(int i=0;i<items.length();i++){
                JSONObject row=items.getJSONObject(i);
                if(root.equals(row.getString("path"))&&!row.optBoolean("unavailable")&&!row.optBoolean("readOnly"))
                    return new FileStore(Paths.get(root),null,progress);
            }
            throw new IOException("项目不可用，请重新选择");
        }
        JSONObject session=new JSONObject().put("op","tree").put("host",req.getString("host")).put("identity",req.getString("identity"));
        Ssh.Stream s=Ssh.Stream.open(ctx,session);
        try{
            if(s.next()!=4)throw new IOException();
            return new FileStore(null,s,progress);
        }catch(Exception e){s.close();throw e;}
    }
    FileStore(Path root,Ssh.Stream s,Progress progress){
        this.root=root;link=s;this.progress=progress;
    }
    public void close(){if(link!=null)link.close();}
    static String name(String value)throws IOException{
        if(value.isEmpty()||value.equals(".")||value.equals("..")||value.matches("(?s).*[\\\\/\\x00-\\x1f\\x7f].*"))
            throw new IOException("名称不可用");
        return value;
    }
    static String child(String dir,String label)throws IOException{
        return (dir.equals("/")?"":dir)+"/"+name(label);
    }
    static void projectName(String part)throws IOException{
        name(part);
        if(part.matches("(?i)\\.git|\\.codex|\\.ce-browser.*|\\.ssh|\\.gnupg|\\.netrc|\\.npmrc|\\.pypirc|\\.env(?:\\..*)?|auth\\.json|credentials(?:\\.json)?|.*:.*"))
            throw new IOException("目录中包含受保护的文件");
    }
    boolean contains(String parent,String name)throws Exception{
        send("files",parent,true,4);
        JSONArray entries=new JSONObject(link.value()).getJSONArray("entries");
        for(int i=0;i<entries.length();i++)if(name.equals(entries.getJSONObject(i).getString("name")))return true;
        return false;
    }
    Path resolve(String path)throws Exception{
        if(!path.startsWith("/")||path.equals("/")||path.endsWith("/"))throw new IOException("请选择项目内的文件或文件夹");
        Path p=root;
        if(p!=null&&(!p.isAbsolute()||p.getParent()==null||!p.toRealPath().equals(p)))throw new IOException("项目路径已变化");
        for(String part:path.substring(1).split("/",-1)){
            name(part);
            if(root==null)continue;
            projectName(part);
            p=p.resolve(part);
            if(Files.isSymbolicLink(p)||Files.exists(p,LinkOption.NOFOLLOW_LINKS)&&
                !Files.isRegularFile(p,LinkOption.NOFOLLOW_LINKS)&&!Files.isDirectory(p,LinkOption.NOFOLLOW_LINKS))
                throw new IOException("不支持链接或特殊文件");
        }
        return p;
    }
    private void send(String op,String path,boolean directory,int type)throws Exception{
        byte[] data=new JSONObject().put("op",op).put("path",path).put("folder",directory).toString().getBytes(StandardCharsets.UTF_8);
        link.out.writeInt(data.length);link.out.write(data);link.out.flush();
        if(link.next()!=type)throw new IOException();
    }
    void commit(String from,String to)throws Exception{
        Path stage=resolve(from),dest=resolve(to);
        if(stage!=null){Files.move(stage,dest);return;}
        byte[] data=new JSONObject().put("op","rename").put("path",from).put("dest",to).toString().getBytes(StandardCharsets.UTF_8);
        link.out.writeInt(data.length);link.out.write(data);link.out.flush();
        if(link.next()!=4)throw new IOException();
    }
    void rename(String from,String to,boolean folder)throws Exception{
        Path source=resolve(from),target=resolve(to);
        if(source==null||!source.getParent().equals(target.getParent()))throw new IOException("只能在原目录内重命名");
        if(!Files.exists(source,LinkOption.NOFOLLOW_LINKS))throw new IOException("原文件或文件夹已不存在");
        if(folder!=Files.isDirectory(source,LinkOption.NOFOLLOW_LINKS))throw new IOException("目标类型已变化");
        if(source.equals(target))return;
        try{Files.move(source,target);}
        catch(FileAlreadyExistsException e){throw new IOException("已存在同名文件或文件夹",e);}
    }
    void create(String path,boolean folder)throws Exception{
        Path p=resolve(path);
        if(p==null)send(folder?"mkdir":"create",path,folder,4);
        else if(folder)Files.createDirectory(p);
        else Files.createFile(p);
    }
    void remove(String path,boolean folder)throws Exception{
        Path p=resolve(path);
        if(p==null)send("remove",path,folder,4);
        else{
            if(folder!=Files.isDirectory(p,LinkOption.NOFOLLOW_LINKS))throw new IOException("目标类型已变化");
            Files.delete(p);
        }
    }
    static final class Entry {
        final String path;
        final boolean folder;
        Entry(String path,boolean folder){this.path=path;this.folder=folder;}
    }
    List<Entry> scan(String path,boolean folder)throws Exception{
        ArrayList<Entry> entries=new ArrayList<>();
        entries.add(new Entry(path,folder));
        for(int i=0;i<entries.size();i++){
            progress.update(0);
            Entry e=entries.get(i);
            Path p=resolve(e.path);
            if(!e.folder)continue;
            if(p==null){
                send("files",e.path,true,4);
                JSONArray rows=new JSONObject(link.value()).getJSONArray("entries");
                for(int n=0;n<rows.length();n++){
                    JSONObject row=rows.getJSONObject(n);
                    if(row.optBoolean("special"))throw new IOException("目录包含链接或特殊文件");
                    entries.add(new Entry(child(e.path,row.getString("name")),row.getString("type").equals("directory")));
                }
            }else try(DirectoryStream<Path> list=Files.newDirectoryStream(p)){
                for(Path sub:list)entries.add(new Entry(child(e.path,sub.getFileName().toString()),Files.isDirectory(sub,LinkOption.NOFOLLOW_LINKS)));
            }
        }
        return entries;
    }
    void put(String path,InputStream input,long size)throws Exception{
        Path p=resolve(path);
        long count=0;
        boolean created=false,done=false;
        try{
            if(p==null)send("upload",path,false,6);
            try(OutputStream local=p==null?null:Files.newOutputStream(p,StandardOpenOption.CREATE_NEW,StandardOpenOption.WRITE)){
                created=p!=null;
                for(int n;(n=input.read(buffer))!=-1;){
                    if(n==0)continue;
                    progress.update(n);
                    count+=n;
                    if(local==null){link.out.writeInt(n);link.out.write(buffer,0,n);}
                    else local.write(buffer,0,n);
                }
                progress.update(0);
                if(size>=0&&count!=size)throw new IOException("源文件大小已变化");
                if(local==null){link.out.writeInt(0);link.out.flush();if(link.next()!=4)throw new IOException();}
            }
            done=true;
        }finally{if(created&&!done)Files.deleteIfExists(resolve(path));}
    }
    void get(String path,OutputStream dest)throws Exception{get(path,dest,null);}
    void get(String path,OutputStream dest,Progress length)throws Exception{
        Path p=resolve(path);
        if(p==null){
            send("download",path,false,6);
            long left=Long.parseLong(link.value());
            if(length!=null)length.update(left);
            while(link.next()==1){
                progress.update(link.data.length);
                dest.write(link.data);left-=link.data.length;
            }
            if(link.kind!=4||left!=0)throw new IOException("文件传输不完整");
        }else try(InputStream input=Files.newInputStream(p,LinkOption.NOFOLLOW_LINKS)){
            if(length!=null)length.update(Files.size(p));
            for(int n;(n=input.read(buffer))!=-1;){
                progress.update(n);dest.write(buffer,0,n);
            }
        }
    }
    void zip(List<Entry> entries,ZipOutputStream zip,Progress step)throws Exception{
        int prefix=entries.get(0).path.lastIndexOf('/')+1;
        for(Entry e:entries){
            progress.update(0);
            zip.putNextEntry(new ZipEntry(e.path.substring(prefix)+(e.folder?"/":"")));
            if(!e.folder)get(e.path,zip);
            zip.closeEntry();step.update(1);
        }
    }
}
