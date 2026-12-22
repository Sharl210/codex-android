package com.ce.ide.ssh;

import java.io.*;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.nio.file.attribute.BasicFileAttributes;
import java.util.*;
import static java.nio.file.LinkOption.NOFOLLOW_LINKS;

/** Streaming, uncompressed tar for directories. Single files use a length and raw bytes.
 * No uid, ownership, executable bits, links or security labels cross the boundary. */
public final class TransferTar {
    private TransferTar(){}
    public interface Tick { void update(long n)throws IOException; }
    public interface Sink {
        void entry(String name,boolean directory,long length,InputStream source)throws IOException;
    }
    private static final byte[] ZERO=new byte[1024];
    public static void check(String name)throws IOException {
        if(name.isEmpty()||name.indexOf('\\')>=0||name.indexOf('\0')>=0)throw new IOException("无效的相对路径");
        for(String part:name.split("/",-1)){
            if(part.isEmpty()||part.equals(".")||part.equals("..")||part.indexOf('\n')>=0||part.indexOf('\r')>=0)
                throw new IOException("不支持此路径");
        }
    }
    public static Path resolve(Path base,String name)throws IOException {
        check(name);
        Path p=base;
        for(String part:name.split("/")){
            p=p.resolve(part);
            if(Files.isSymbolicLink(p))throw new IOException("不支持符号链接");
        }
        return p;
    }
    public static void copy(InputStream in,OutputStream out,long size,Tick tick)throws IOException{
        if(size<0)throw new IOException("无效的文件大小");
        byte[] buf=new byte[(int)Math.max(1,Math.min(65536,size))];
        for(long left=size;left>0;){
            int n=in.read(buf,0,(int)Math.min(left,buf.length));
            if(n<0)throw new EOFException("传输未完成");
            out.write(buf,0,n);tick.update(n);left-=n;
        }
    }
    private static void number(byte[] header,int at,int n,long v)throws IOException{
        String digits=Long.toOctalString(v);
        if(digits.length()>=n)throw new IOException("文件过大");
        Arrays.fill(header,at,at+n-1,(byte)'0');
        System.arraycopy(digits.getBytes(StandardCharsets.US_ASCII),0,header,at+n-1-digits.length(),digits.length());
        header[at+n-1]=0;
    }
    private static long value(byte[] h,int at,int n)throws IOException{
        long v=0;
        for(int i=at;i<at+n;i++){
            int c=h[i]&255;
            if(c==0||c==32)continue;
            if(c<'0'||c>'7')throw new IOException("目录数据损坏");
            v=v*8+c-'0';
        }
        return v;
    }
    private static int checksum(byte[] h){
        int sum=0;
        for(int i=0;i<512;i++)sum+=(i>=148&&i<156)?32:h[i]&255;
        return sum;
    }
    private static void header(OutputStream out,byte[] name,int type,long size)throws IOException{
        byte[] h=new byte[512];
        System.arraycopy(name,0,h,0,Math.min(name.length,100));
        number(h,100,8,type=='5'?0700:0600);number(h,108,8,0);number(h,116,8,0);
        if(size>077777777777L){
            h[124]=(byte)128;ByteBuffer.wrap(h).putLong(128,size);
        }else number(h,124,12,size);
        number(h,136,12,0);h[156]=(byte)type;
        System.arraycopy("ustar\00000".getBytes(StandardCharsets.US_ASCII),0,h,257,8);
        number(h,148,7,checksum(h));h[155]=32;
        out.write(h);
    }
    public static void add(OutputStream out,String name,boolean dir,long size,InputStream in,Tick tick)throws IOException{
        check(name);tick.update(0);
        if(size<0)throw new IOException("无法确定文件大小");
        byte[] bytes=name.getBytes(StandardCharsets.UTF_8);
        if(bytes.length>100){
            header(out,"././@LongLink".getBytes(StandardCharsets.US_ASCII),'L',bytes.length+1);
            out.write(bytes);out.write(0);out.write(ZERO,0,(-bytes.length-1)&511);
        }
        header(out,bytes,dir?'5':'0',size);
        if(!dir){
            copy(in,out,size,tick);
            if(in.read()!=-1)throw new IOException("源文件大小已变化");
            out.write(ZERO,0,(int)(-size&511));
        }
    }
    public static void end(OutputStream out)throws IOException{out.write(ZERO);out.flush();}
    public interface Check { void verify(String relative)throws IOException; }
    public interface Commit { void begin()throws IOException; }
    public static void send(Path file,DataOutputStream out,Tick tick)throws IOException{
        send(file,out,tick,path->{},()->{});
    }
    public static void send(Path file,DataOutputStream out,Tick tick,Check check,Commit commit)throws IOException{
        if(Files.isDirectory(file,NOFOLLOW_LINKS)){
            out.writeBoolean(true);
            Files.walkFileTree(file,new SimpleFileVisitor<Path>(){
                public FileVisitResult preVisitDirectory(Path p,BasicFileAttributes a)throws IOException{
                    if(!file.equals(p)){
                        String name=relative(file,p);check.verify(name);
                        add(out,name,true,0,null,tick);
                    }
                    return FileVisitResult.CONTINUE;
                }
                public FileVisitResult visitFile(Path p,BasicFileAttributes a)throws IOException{
                    if(!a.isRegularFile())throw new IOException("目录内有链接或特殊文件");
                    String name=relative(file,p);check.verify(name);
                    try(InputStream in=Files.newInputStream(p,NOFOLLOW_LINKS)){
                        add(out,name,false,a.size(),in,tick);
                    }
                    return FileVisitResult.CONTINUE;
                }
            });
            end(out);
        }else{
            if(!Files.isRegularFile(file,NOFOLLOW_LINKS))throw new IOException("请选择普通文件或目录");
            long size=Files.size(file);
            out.writeBoolean(false);out.writeLong(size);
            try(InputStream in=Files.newInputStream(file,NOFOLLOW_LINKS)){
                copy(in,out,size,tick);
                if(in.read()!=-1)throw new IOException("源文件大小已变化");
            }
        }
        commit.begin();
        out.writeInt(0x43454f4b);out.flush();
    }
    private static String relative(Path root,Path item){
        return root.relativize(item).toString().replace(File.separatorChar,'/');
    }
    private static String decode(byte[] b)throws IOException{
        int n=0;while(n<b.length&&b[n]!=0)n++;
        return StandardCharsets.UTF_8.newDecoder().decode(ByteBuffer.wrap(b,0,n)).toString();
    }
    public static void read(DataInputStream in,Sink sink)throws IOException{
        byte[] h=new byte[512];String longName=null;
        while(true){
            in.readFully(h);
            if(h[0]==0){
                if(longName!=null||checksum(h)!=256)throw new IOException("目录数据中断");
                in.readFully(h);
                if(checksum(h)!=256)throw new IOException("目录数据中断");
                return;
            }
            if(checksum(h)!=value(h,148,8))throw new IOException("目录校验失败");
            long size=h[124]==(byte)128?ByteBuffer.wrap(h).getLong(128):value(h,124,12);
            if(size<0)throw new IOException();
            if(h[156]=='L'){
                if(longName!=null||size<=0||size>65536)throw new IOException("路径过长");
                byte[] b=new byte[(int)size];in.readFully(b);longName=decode(b);
            }else{
                boolean dir=h[156]=='5';
                if(dir?size!=0:h[156]!='0')throw new IOException("拒绝链接或特殊文件");
                String path=longName!=null?longName:decode(Arrays.copyOf(h,100));longName=null;
                check(path);
                sink.entry(path,dir,size,in);
            }
            in.readFully(h,0,(int)(-size&511));
        }
    }
    public static void clean(Path p)throws IOException{clean(p,n->{});}
    public static void clean(Path p,Tick tick)throws IOException{
        if(Files.notExists(p,NOFOLLOW_LINKS))return;
        Files.walkFileTree(p,new SimpleFileVisitor<Path>(){
            public FileVisitResult visitFile(Path f,BasicFileAttributes a)throws IOException{
                Files.delete(f);tick.update(1);return FileVisitResult.CONTINUE;
            }
            public FileVisitResult postVisitDirectory(Path d,IOException error)throws IOException{
                if(error!=null)throw error;
                Files.delete(d);tick.update(1);return FileVisitResult.CONTINUE;
            }
        });
    }
    static void write(Path p,InputStream in,long n,Tick tick)throws IOException{
        if(n<0)throw new IOException();
        try(OutputStream dest=Files.newOutputStream(p,StandardOpenOption.CREATE_NEW,StandardOpenOption.WRITE)){
            copy(in,dest,n,tick);
        }
    }
    public static Path temporary(Path dest,String id)throws IOException{
        if(!id.matches("[a-f0-9-]{36}"))throw new IOException("任务编号无效");
        return dest.resolveSibling(".ce-part-"+id);
    }
    public static void receive(DataInputStream in,Path dest,String id,Tick tick)throws IOException{
        receive(in,dest,id,tick,path->{},()->{});
    }
    public static void receive(DataInputStream in,Path dest,String id,Tick tick,Check check,Commit commit)throws IOException{
        if(Files.exists(dest,NOFOLLOW_LINKS))throw new FileAlreadyExistsException(dest.toString());
        Path tmp=temporary(dest,id);
        clean(tmp);
        boolean dir=in.readBoolean();
        try{
            if(dir){
                Files.createDirectory(tmp);
                read(in,(name,folder,size,input)->{
                    tick.update(0);
                    check.verify(name);
                    Path p=resolve(tmp,name);
                    if(folder)Files.createDirectory(p);else write(p,input,size,tick);
                });
            }else write(tmp,in,in.readLong(),tick);
            if(in.readInt()!=0x43454f4b)throw new IOException("传输未完成");
            tick.update(0);
            commit.begin();
            Files.move(tmp,dest);
        }finally{clean(tmp);}
    }
}
