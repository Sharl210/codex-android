package com.ce.ssh;

import com.jcraft.jsch.*;
import org.json.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.ByteBuffer;
import java.util.*;
import java.security.MessageDigest;

final class RemoteFiles {
    static String absolute(String path) throws IOException {
        if(!path.startsWith("/")||path.matches("(?s).*[\\x00-\\x1f].*")||path.contains("*")||
            path.contains("?")||path.contains("\\")||path.contains("//")||
            Arrays.asList(path.split("/")).contains("..")||Arrays.asList(path.split("/")).contains("."))
            throw new IOException("文件路径不可用");
        return path;
    }
    private static String parent(String path){return path.substring(0,path.lastIndexOf('/')+1);}
    private static String hash(byte[] data)throws Exception{
        return Base64.getEncoder().encodeToString(MessageDigest.getInstance("SHA-256").digest(data));
    }
    private static final int PREVIEW=50*1024*1024;
    static byte[] content(ChannelSftp c,String path)throws Exception {
        try(InputStream stream=c.get(path);ByteArrayOutputStream buffer=new ByteArrayOutputStream()){
            byte[] block=new byte[16384];
            int n;
            while((n=stream.read(block))>0){
                if(buffer.size()+n>PREVIEW)throw new IOException("文件已变化或过大，请下载查看");
                buffer.write(block,0,n);
            }
            return buffer.toByteArray();
        }
    }
    static SftpATTRS attrs(ChannelSftp c,String file)throws Exception{
        try{return c.lstat(file);}
        catch(SftpException e){if(e.id==ChannelSftp.SSH_FX_NO_SUCH_FILE)return null;throw e;}
    }
    static void check(ChannelSftp c,String path,String revision)throws Exception{
        SftpATTRS attr=attrs(c,path);
        if(revision.isEmpty()&&attr==null)return;
        if(revision.isEmpty()||attr==null||!attr.isReg()||attr.getSize()>PREVIEW||!hash(content(c,path)).equals(revision))
            throw new IOException("文件版本冲突");
    }
    static void validate(ChannelSftp c,String file)throws Exception{
        if(file.equals("/"))return;
        if(file.endsWith("/"))throw new IOException("文件路径不可用");
        String prefix="";
        for(String part:absolute(file).substring(1).split("/")){
            prefix+="/"+part;
            SftpATTRS a=attrs(c,prefix);
            if(a==null&&prefix.equals(file))return;
            if(a==null||a.isLink()||(!a.isDir()&&(!prefix.equals(file)||!a.isReg())))throw new IOException("不支持链接或特殊文件");
        }
    }
    static JSONObject call(ChannelSftp c,JSONObject p,JSONObject req,DataInputStream in,DataOutputStream out)throws Exception {
        String op=req.getString("op"),file=absolute(req.optString("path","/"));
        JSONObject result=new JSONObject();
        if(op.equals("home")){
            String home=p.optString("dir");
            String target=c.realpath(home.isEmpty()?c.pwd():home);
            if(!c.stat(target).isDir())throw new IOException("无法打开默认目录");
            return result.put("path",absolute(target));
        }
        validate(c,file);
        if(req.has("dest"))validate(c,req.getString("dest"));
        if(op.equals("stat")){
            SftpATTRS attr=attrs(c,file);
            if(attr==null)throw new IOException("文件或目录不存在");
            if(!attr.isDir()&&!attr.isReg())throw new IOException("不支持链接或特殊文件");
            return result.put("path",file.substring(1)).put("type",attr.isDir()?"directory":"file");
        }
        if(op.equals("files")){
            String base=file.equals("/")?"":file.substring(1)+"/";
            JSONArray entries=new JSONArray();
            ArrayList<ChannelSftp.LsEntry> rows=new ArrayList<>();
            for(ChannelSftp.LsEntry entry:c.ls(file)){
                String name=entry.getFilename();
                if(name.isEmpty()||name.equals(".")||name.equals("..")||name.contains("/"))continue;
                rows.add(entry);
            }
            rows.sort(Comparator.comparing((ChannelSftp.LsEntry e)->!e.getAttrs().isDir())
                    .thenComparing(ChannelSftp.LsEntry::getFilename,String.CASE_INSENSITIVE_ORDER));
            for(ChannelSftp.LsEntry entry:rows){
                String name=entry.getFilename();
                entries.put(new JSONObject().put("name",name).put("path",base+name)
                    .put("special",!entry.getAttrs().isDir()&&!entry.getAttrs().isReg()).put("type",entry.getAttrs().isDir()?"directory":"file")
                    .put("size",entry.getAttrs().getSize()).put("mtimeMs",Integer.toUnsignedLong(entry.getAttrs().getMTime())*1000L));
            }
            return result.put("entries",entries);
        }
        if(file.equals("/"))throw new IOException("请选择文件");
        if(op.equals("file")){
            SftpATTRS attr=c.lstat(file);
            if(!attr.isReg())return result.put("binary",true);
            if(attr.getSize()>PREVIEW)return result.put("tooLarge","text").put("size",attr.getSize());
            byte[] data=content(c,file);
            String text;
            try{text=StandardCharsets.UTF_8.newDecoder().decode(ByteBuffer.wrap(data)).toString();}
            catch(Exception e){return result.put("binary",true);}
            if(text.indexOf(0)>=0)return result.put("binary",true);
            return result.put("revision",hash(data)).put("text",text).put("path",file.substring(1));
        }
        if(op.equals("mkdir")){check(c,file,"");c.mkdir(file);
            try{c.chmod(0700,file);}catch(Exception e){c.rmdir(file);throw e;}
            return result;}
        if(op.equals("remove")){
            if(req.getBoolean("folder"))c.rmdir(file);else c.rm(file);
            return result;
        }
        if(op.equals("rename")){
            String dest=absolute(req.getString("dest"));
            check(c,dest,"");c.rename(file,dest);
            return result;
        }
        if(op.equals("download")){
            SftpATTRS attr=c.lstat(file);
            if(!attr.isReg())throw new IOException("只能下载普通文件");
            Broker.packet(out,6,String.valueOf(attr.getSize()));
            try(InputStream stream=c.get(file)){
                byte[] buf=new byte[32768];
                for(int n;(n=stream.read(buf))>0;)Broker.packet(out,1,buf,0,n);
            }
            return result;
        }
        boolean save=op.equals("save"),upload=op.equals("upload"),copy=op.equals("copy");
        if(!save&&!upload&&!copy&&!op.equals("create"))throw new SecurityException();
        String dest=copy?absolute(req.getString("dest")):file;
        String revision=save?req.getString("revision"):"";
        check(c,dest,revision);
        String tmp=parent(dest)+".ce-"+UUID.randomUUID();
        String encoding=req.optString("encoding","utf-8");
        boolean le="utf-16le".equals(encoding),be="utf-16be".equals(encoding);
        byte[] data=((le||be||"utf-8-bom".equals(encoding)?"\ufeff":"")+req.optString("text"))
            .getBytes(le?StandardCharsets.UTF_16LE:be?StandardCharsets.UTF_16BE:StandardCharsets.UTF_8);
        if((save||op.equals("create"))&&data.length>PREVIEW)throw new IOException("文本超过 50 MB，无法保存");
        if(copy&&!c.lstat(file).isReg())throw new IOException("只能复制普通文件");
        boolean committed=false;
        try {
            if(copy) {
                // A second channel avoids interleaving reads and writes on one SFTP stream.
                ChannelSftp reader=(ChannelSftp)c.getSession().openChannel("sftp");
                try{
                    reader.connect(10000);
                    try(InputStream stream=reader.get(file)){c.put(stream,tmp);}
                }finally{reader.disconnect();}
            }else if(upload){
                Broker.packet(out,6,"ready");
                try(OutputStream output=c.put(tmp)){
                    byte[] block=new byte[32768];
                    for(;;){
                        int n=in.readInt();
                        if(n==0)break;
                        if(n<0||n>block.length)throw new IOException();
                        in.readFully(block,0,n);
                        output.write(block,0,n);
                    }
                }
            }else c.put(new ByteArrayInputStream(data),tmp);
            check(c,dest,revision);
            if(save)c.chmod(c.lstat(dest).getPermissions()&0777,tmp);
            else c.chmod(0600,tmp);
            c.rename(tmp,dest);
            committed=true;
            if(!copy&&!upload)result.put("revision",hash(data));
            return result;
        }finally{if(!committed)try{c.rm(tmp);}catch(Exception ignored){}}
    }
    static void handle(Session ssh,JSONObject p,JSONObject req,DataInputStream in,DataOutputStream out)throws Exception {
        ChannelSftp c=(ChannelSftp)ssh.openChannel("sftp");
        try{
            try{c.connect(12000);}catch(Exception e){throw new IOException("此主机的 SFTP 不可用，可单独尝试终端");}
            if(!"tree".equals(req.optString("op"))){
                Broker.packet(out,4,call(c,p,req,in,out).toString());
                return;
            }
            Broker.packet(out,4,"{}");
            for(;;){
                int length=in.readInt();
                if(length==0)return;
                if(length<0||length>1024*1024)throw new IOException();
                byte[] block=new byte[length];in.readFully(block);
                JSONObject next=new JSONObject(new String(block,StandardCharsets.UTF_8));
                Broker.packet(out,4,call(c,p,next,in,out).toString());
            }
        }finally{c.disconnect();}
    }
}
