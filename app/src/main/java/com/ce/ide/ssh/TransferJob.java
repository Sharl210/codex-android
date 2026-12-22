package com.ce.ide.ssh;

import android.content.*;
import android.net.Uri;
import android.os.SystemClock;
import android.provider.OpenableColumns;
import android.provider.DocumentsContract;
import android.database.Cursor;
import org.json.*;
import java.io.*;
import java.util.*;
import java.util.zip.*;
import java.nio.file.*;

final class TransferJob {
    private final Context host;
    private final JSONObject req;
    private final TransferQueue journal;
    final String id;
    private final boolean upload,folder,linux;
    final boolean silent;
    private final Uri uri;
    private volatile AutoCloseable connection;
    volatile boolean cancelled;
    volatile long bytes;
    volatile String line="准备传输";
    volatile int value=-1;
    private long last,total,done;
    private String phase="准备传输";
    private final File spool;
    TransferJob(Context c,JSONObject request,TransferQueue db){
        host=c;req=request;journal=db;id=req.optString("id");
        upload="upload".equals(req.optString("op"));folder=req.optBoolean("folder");
        silent=req.optBoolean("silent");linux="linux".equals(req.optString("host"));
        uri=req.has("uri")?Uri.parse(req.optString("uri")):null;
        spool=new File(host.getCacheDir(),"ce-source-"+id);
    }
    static String reason(Exception e){
        if(e instanceof FileAlreadyExistsException)return "目标已存在，请换一个名称";
        if(e instanceof SecurityException)return "无法访问文件，请重新选择";
        String text=e.getMessage();
        return e instanceof IOException&&text!=null&&text.matches("^[\\u4e00-\\u9fff].*")?text:"传输未完成，请检查连接与权限";
    }
    void releaseIfUnused(List<JSONObject> remaining){
        if(uri==null)return;
        int release=req.optInt("grant");
        for(JSONObject other:remaining)
            if(uri.toString().equals(other.optString("uri")))release&=~other.optInt("grant");
        if(release==0)return;
        try{host.getContentResolver().releasePersistableUriPermission(uri,release);}
        catch(RuntimeException ignored){}
    }
    volatile String stopping="";
    private volatile boolean committing;
    private long cleaned;
    private long began;
    boolean canStop(){return !committing&&stopping.isEmpty();}
    synchronized boolean stop(boolean all){
        if(!canStop()||!journal.stop(id,all))return false;
        stopping=all?"interrupting":"cancelling";
        cancelled=true;
        line=all?"正在中断任务":"正在取消任务";
        value=-1;
        AutoCloseable open=connection;
        if(open!=null)new Thread(()->{try{open.close();}catch(Exception ignored){}},"StopTransfer").start();
        return true;
    }
    private synchronized void commit()throws IOException{
        if(cancelled)throw new InterruptedIOException();
        committing=true;
        line="正在保存";TransferService.progress(this);
    }
    void finishCleanup()throws Exception{
        if(stopping.isEmpty())stopping="cleaning";
        req.put("cleanupOnly",stopping);
        journal.update(req,stopping,"",bytes,false);
        last=0;cleaned=0;value=-1;
        cleanupTick(0);
        cleanStage();
        value=1000;line="清理完成";TransferService.progress(this);
    }
    private void cleanupTick(long n){
        cleaned+=n;
        long now=SystemClock.elapsedRealtime();
        if(now-last<150&&last!=0)return;
        last=now;
        line=("cancelling".equals(stopping)?"正在撤销修改":"正在清理临时文件")+
            (cleaned==0?"":" · 已清理 "+cleaned+" 项");
        TransferService.progress(this);
    }
    private void checkEntry(String name)throws IOException{
        if(req.has("project"))for(String part:name.split("/"))FileStore.projectName(part);
    }
    private void progress(long increment)throws IOException{
        if(cancelled)throw new InterruptedIOException();
        bytes+=increment;
        if(began==0)began=SystemClock.elapsedRealtime();
        long now=SystemClock.elapsedRealtime();
        if(now-last<300)return;
        last=now;
        long count=uri!=null&&(upload||folder)?done:bytes;
        value=total>0?(int)Math.min(1000,1000d*count/total):-1;
        long elapsed=now-began;
        long rate=elapsed>0?(long)(bytes*1000d/elapsed):0;
        line=phase+" · "+android.text.format.Formatter.formatShortFileSize(host,bytes)+(value>=0?" · "+(value/10)+"%":"");
        if(rate>0&&elapsed>=1000){
            line+=" · "+android.text.format.Formatter.formatShortFileSize(host,rate)+"/秒";
            if(count>0&&total>count)line+=" · 约 "+(long)Math.ceil((total-count)*(elapsed/1000d)/count)+" 秒";
        }
        TransferService.progress(this);
    }
    private JSONObject channel(String op,String path)throws JSONException{
        return new JSONObject().put("op",op).put("host","linux").put("identity","debian-13").put("path",path).put("id",id);
    }
    private void cleanStage()throws Exception{
        Files.deleteIfExists(spool.toPath());
        if(!req.has("staging"))return;
        if(uri!=null&&!upload){
            if(!req.optBoolean("exportTree")||!partialName().equals(req.optString("staging")))throw new IOException();
            Uri partial=findPartial(null);
            if(partial!=null&&!DocumentsContract.deleteDocument(host.getContentResolver(),partial))
                throw new IOException("未能清理导出的临时文件");
            req.remove("partialUri");
        }else if(linux){
            if(upload)Ssh.call(host,channel("cleanup",req.getString("staging")));
            else TransferTar.clean(TransferTar.temporary(TerminalTransfers.device(req),id),this::cleanupTick);
        }else try(FileStore store=FileStore.open(host,req,n->{})){
            String path=req.getString("staging");
            if(!path.endsWith("/.ce-part-"+id))throw new IOException();
            Path local=store.resolve(path);
            if(local!=null)TransferTar.clean(local,this::cleanupTick);
            else{
                if(!store.contains(req.getString("path"),".ce-part-"+id))return;
                List<FileStore.Entry> items=store.scan(path,folder);
                Collections.reverse(items);
                for(FileStore.Entry item:items){store.remove(item.path,item.folder);cleanupTick(1);}
            }
        }
    }
    private void mark(String target)throws Exception{
        req.put("staging",target);
        journal.update(req,"running","",bytes,false);
    }
    void execute()throws Exception{
        progress(0);
        try{
            if(req.has("staging"))cleanStage();
            progress(0);
            if(uri==null)device();
            else if(upload){
                ArrayList<Source> items=sources();
                if(linux)linuxImport(items);
                else importFiles(items);
            }else export();
        }finally{
            connection=null;
            Files.deleteIfExists(spool.toPath());
        }
    }
    private Ssh.Stream open(String op,String path)throws Exception{
        Ssh.Stream s=Ssh.Stream.open(host,channel(op,path));
        connection=s;
        try{progress(0);ack(s);return s;}
        catch(Exception e){s.close();throw e;}
    }
    private void ack(Ssh.Stream s)throws IOException{if(s.next()!=4)throw new IOException();}
    private void device()throws Exception{
        Path local=TerminalTransfers.device(req);
        String path=req.getString("path");
        if(upload&&Files.isRegularFile(local,LinkOption.NOFOLLOW_LINKS))total=Files.size(local);
        phase=upload?"正在导入 Linux":"正在导出到真机";
        mark(path);
        try(Ssh.Stream s=open(upload?"receive":"send",path)){
            if(upload){
                TransferTar.send(local,new DataOutputStream(new BufferedOutputStream(s.out,65536)),this::progress,this::checkEntry,this::commit);
                ack(s);
            }else{
                DataInputStream in=new DataInputStream(new BufferedInputStream(s.in,65536));
                TransferTar.receive(in,local,id,this::progress,this::checkEntry,()->{ackEnd(in);commit();});
            }
        }
    }
    private void importFiles(ArrayList<Source> items)throws Exception{
        String dest=items.get(0).path;
        String stage=FileStore.child(req.getString("path"),".ce-part-"+id);
        mark(stage);
        try(FileStore store=FileStore.open(host,req,this::progress)){
            connection=store;
            store.resolve(dest);
            for(Source src:items){
                progress(0);
                String path=stage+src.path.substring(dest.length());
                if(src.directory)store.create(path,true);
                else try(InputStream in=input(src)){store.put(path,in,src.size);}
                done++;
            }
            progress(0);
            commit();
            store.commit(stage,dest);
        }
    }
    private InputStream input(Source src)throws IOException{
        InputStream in=host.getContentResolver().openInputStream(src.item);
        if(in==null)throw new IOException();
        return in;
    }
    private void linuxImport(ArrayList<Source> items)throws Exception{
        String dest=items.get(0).path;
        mark(dest);
        try(Ssh.Stream s=open("receive",dest)){
            DataOutputStream out=new DataOutputStream(new BufferedOutputStream(s.out,65536));
            out.writeBoolean(folder);
            for(Source src:items){
                progress(0);
                String relative=folder&&src.path.length()>dest.length()?src.path.substring(dest.length()+1):"";
                if(src.directory){
                    if(!relative.isEmpty())TransferTar.add(out,relative,true,0,null,this::progress);
                }else{
                    // A provider may not report length. Spool only that entry, never the directory.
                    long size=src.size;
                    if(size<0){
                        try(InputStream in=input(src);OutputStream tmp=new FileOutputStream(spool)){
                            byte[] buf=new byte[65536];
                            for(int n;(n=in.read(buf))!=-1;){progress(0);tmp.write(buf,0,n);}
                        }
                        size=spool.length();
                    }
                    try(InputStream in=src.size<0?new FileInputStream(spool):input(src)){
                        if(folder)TransferTar.add(out,relative,false,size,in,this::progress);
                        else{
                            out.writeLong(size);TransferTar.copy(in,out,size,this::progress);
                            if(in.read()!=-1)throw new IOException("源文件大小已变化");
                        }
                    }finally{if(src.size<0)Files.deleteIfExists(spool.toPath());}
                }
                done++;
            }
            progress(0);
            if(folder)TransferTar.end(out);
            commit();
            out.writeInt(0x43454f4b);out.flush();ack(s);
        }
    }
    private String partialName(){return "ce-part-"+id+".tmp";}
    private Uri findPartial(String target)throws Exception{
        Uri children=DocumentsContract.buildChildDocumentsUriUsingTree(uri,DocumentsContract.getTreeDocumentId(uri));
        Uri partial=null;
        String[] columns={DocumentsContract.Document.COLUMN_DOCUMENT_ID,OpenableColumns.DISPLAY_NAME};
        try(Cursor c=host.getContentResolver().query(children,columns,null,null,null)){
            if(c==null)throw new IOException("无法列出导出目录");
            while(c.moveToNext()){
                String name=c.getString(1);
                if(target!=null&&target.equals(name))throw new FileAlreadyExistsException(target);
                if(partialName().equals(name)){
                    Uri item=DocumentsContract.buildDocumentUriUsingTree(uri,c.getString(0));
                    if(partial!=null||req.has("partialUri")&&!req.optString("partialUri").equals(item.toString()))
                        throw new IOException("临时文件已变化，请检查导出目录");
                    partial=item;
                }
            }
        }
        return partial;
    }
    private Uri createPartial(String target)throws Exception{
        if(!req.optBoolean("exportTree"))throw new IOException("请重新选择导出目录");
        if(findPartial(target)!=null)throw new IOException("临时文件已存在");
        Uri parent=DocumentsContract.buildDocumentUriUsingTree(uri,DocumentsContract.getTreeDocumentId(uri));
        mark(partialName());
        Uri item=DocumentsContract.createDocument(host.getContentResolver(),parent,"application/octet-stream",partialName());
        if(item==null)throw new IOException("无法创建临时文件");
        req.put("partialUri",item.toString());
        journal.update(req,"running","",bytes,false);
        try(Cursor c=host.getContentResolver().query(item,new String[]{OpenableColumns.DISPLAY_NAME,
                DocumentsContract.Document.COLUMN_FLAGS},null,null,null)){
            if(c!=null&&c.moveToFirst()&&partialName().equals(c.getString(0))&&
                (c.getInt(1)&DocumentsContract.Document.FLAG_SUPPORTS_RENAME)!=0)return item;
        }
        if(!DocumentsContract.deleteDocument(host.getContentResolver(),item))throw new IOException("无法删除临时文件");
        throw new IOException("此目录不支持安全改名，请选择其他目录");
    }
    private void export()throws Exception{
        String path=req.getString("path");
        phase=folder?"正在导出 ZIP":"正在导出文件";
        String target=FileStore.name(new File(path).getName())+(folder?".zip":"");
        Uri part=createPartial(target);
        try(OutputStream raw=host.getContentResolver().openOutputStream(part,"wt")){
            if(raw==null)throw new IOException();
            try(BufferedOutputStream dest=new BufferedOutputStream(raw,65536)){
                if(linux){
                    try(Ssh.Stream s=open("send",path)){
                        DataInputStream in=new DataInputStream(new BufferedInputStream(s.in,65536));
                        if(in.readBoolean()!=folder)throw new IOException("目标类型已变化");
                        if(folder){
                            String root=new File(path).getName()+"/";
                            try(ZipOutputStream zip=new ZipOutputStream(dest)){
                                zip.setLevel(0);
                                zip.putNextEntry(new ZipEntry(root));zip.closeEntry();
                                TransferTar.read(in,(name,dir,n,stream)->{
                                    progress(0);zip.putNextEntry(new ZipEntry(root+name+(dir?"/":"")));
                                    TransferTar.copy(stream,zip,n,this::progress);zip.closeEntry();
                                });
                                checkEnd(in);
                            }
                        }else{
                            total=in.readLong();if(total<0)throw new IOException();
                            TransferTar.copy(in,dest,total,this::progress);checkEnd(in);
                        }
                    }
                }else try(FileStore store=FileStore.open(host,req,this::progress)){
                    connection=store;
                    if(folder){
                        List<FileStore.Entry> items=store.scan(path,true);
                        total=items.size();
                        try(ZipOutputStream zip=new ZipOutputStream(dest)){
                            zip.setLevel(0);store.zip(items,zip,n->{done+=n;progress(0);});
                        }
                    }else store.get(path,dest,n->{total=n;last=0;progress(0);});
                }
            }
        }
        progress(0);
        if(!part.equals(findPartial(target)))throw new IOException("目标文件已变化");
        commit();
        if(DocumentsContract.renameDocument(host.getContentResolver(),part,target)==null)
            throw new IOException("无法保存文件，请检查导出目录");
    }
    private void checkEnd(DataInputStream in)throws IOException{
        if(in.readInt()!=0x43454f4b)throw new IOException("传输未完成");
        ackEnd(in);
    }
    private void ackEnd(DataInputStream in)throws IOException{
        if(in.readUnsignedByte()!=4)throw new IOException("传输未完成");
        int n=in.readInt();
        if(n!=2||in.readUnsignedByte()!='{'||in.readUnsignedByte()!='}')throw new IOException("传输未完成");
    }
    final class Source {
        final String path,id;final Uri item;final boolean directory;final long size;
        Source(Cursor c,String parent,boolean tree)throws Exception{
            path=FileStore.child(parent,c.getString(0));
            size=c.isNull(1)?-1:c.getLong(1);
            id=tree?c.getString(2):null;
            item=tree?DocumentsContract.buildDocumentUriUsingTree(uri,id):uri;
            directory=tree&&DocumentsContract.Document.MIME_TYPE_DIR.equals(c.getString(3));
        }
    }
    ArrayList<Source> sources()throws Exception{
        phase="正在读取导入内容";
        String[] cols={OpenableColumns.DISPLAY_NAME,OpenableColumns.SIZE,DocumentsContract.Document.COLUMN_DOCUMENT_ID,
            DocumentsContract.Document.COLUMN_MIME_TYPE};
        Uri start=folder?DocumentsContract.buildDocumentUriUsingTree(uri,DocumentsContract.getTreeDocumentId(uri)):uri;
        ArrayList<Source> items=new ArrayList<>();
        Set<String> seen=new HashSet<>();
        try(Cursor c=host.getContentResolver().query(start,folder?cols:Arrays.copyOf(cols,2),null,null,null)){
            if(c==null||!c.moveToFirst())throw new IOException();
            items.add(new Source(c,req.getString("path"),folder));
        }
        for(int i=0;i<items.size();i++){
            progress(0);
            Source src=items.get(i);
            if(!src.directory)continue;
            if(!seen.add(src.id))throw new IOException("所选目录存在循环引用");
            Uri children=DocumentsContract.buildChildDocumentsUriUsingTree(uri,src.id);
            try(Cursor c=host.getContentResolver().query(children,cols,null,null,null)){
                if(c==null)throw new IOException();
                while(c.moveToNext()){progress(0);items.add(new Source(c,src.path,true));}
            }
        }
        total=items.size();phase="正在导入";last=0;
        return items;
    }
}
