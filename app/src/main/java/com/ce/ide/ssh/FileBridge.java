package com.ce.ide.ssh;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.SystemClock;
import android.provider.OpenableColumns;
import android.provider.DocumentsContract;
import android.database.Cursor;
import java.util.*;
import java.util.zip.ZipOutputStream;
import android.widget.*;
import com.ce.ide.theme.AppDialogs;
import com.ce.ide.ui.MainActivity;
import org.json.*;
import java.io.*;
import java.util.concurrent.*;
import java.util.function.Consumer;

/** Only interactive file operations cross the workbench's WebView boundary. */
public final class FileBridge {
    public static final int PICK=4713;
    private static final ExecutorService io=Executors.newFixedThreadPool(4);
    private final MainActivity host;
    private Task pending;
    public FileBridge(MainActivity a){host=a;}

    static JSONObject parse(String json)throws Exception{
        JSONObject input=new JSONObject(json);
        String op=input.getString("op");
        switch(op){
            case "hosts": return new JSONObject().put("op",op);
            case "home":case "files":case "file":case "save":case "create":case "mkdir":
            case "delete":case "copy":case "rename":case "download":case "upload":break;
            default:throw new SecurityException();
        }
        JSONObject req=new JSONObject();
        req.put("op",op).put("path",input.getString("path")).put("folder",input.optBoolean("folder"));
        if(input.has("workspace")){
            if(!Arrays.asList("create","mkdir","delete","upload","download").contains(op)||input.has("host"))throw new SecurityException();
            return req.put("workspace",input.getString("workspace"));
        }
        for(String field:new String[]{"host","identity"})req.put(field,input.getString(field));
        if(req.getString("host").isEmpty()||req.getString("identity").isEmpty())throw new SecurityException();
        if(op.equals("save"))req.put("revision",input.getString("revision"));
        if(op.equals("save")||op.equals("create"))req.put("text",input.optString("text"));
        if(op.equals("rename")||op.equals("copy"))req.put("dest",input.getString("dest"));
        return req;
    }
    static String error(Exception e){
        String reason=e.getMessage();
        if(!(e instanceof IOException)||reason==null||!reason.matches("^[\\u4e00-\\u9fff].*"))
            reason="文件操作未完成，请检查连接与访问权限";
        return "{\"error\":"+JSONObject.quote(reason)+"}";
    }
    public void request(String json,Consumer<String> reply){
        io.execute(()->{
            try{
                JSONObject req=parse(json);
                String op=req.getString("op");
                if("hosts".equals(op)){
                    reply.accept(new JSONObject().put("hosts",Ssh.hosts(host,null)).toString());
                }else if("download".equals(op)||"upload".equals(op)){
                    host.runOnUiThread(()->pick(new Task(req,reply)));
                }else if("delete".equals(op)){
                    host.runOnUiThread(()->{
                        if(host.isFinishing()||!host.hasWindowFocus()){reply.accept(error(new IOException("无法确认删除")));return;}
                        String location=req.optString("workspace","SSH · "+req.optString("host"))+req.optString("path");
                        AppDialogs.builder(host).setTitle(req.optBoolean("folder")?"删除文件夹及全部内容？":"删除文件？")
                            .setMessage(location+"\n删除后无法撤销。").setCancelable(false)
                            .setNegativeButton("取消",(d,w)->reply.accept(error(new IOException("已取消"))))
                            .setPositiveButton("删除",(d,w)->io.execute(()->{
                                try(FileStore store=FileStore.open(host,req,n->{})){
                                    List<FileStore.Entry> entries=store.scan(req.getString("path"),req.getBoolean("folder"));
                                    Collections.reverse(entries);
                                    for(FileStore.Entry e:entries)store.remove(e.path,e.folder);
                                    reply.accept("{}");
                                }catch(Exception e){reply.accept(error(e));}
                            })).show();
                    });
                }else if(req.has("workspace")){
                    try(FileStore store=FileStore.open(host,req,n->{})){store.create(req.getString("path"),"mkdir".equals(op));}
                    reply.accept("{}");
                }else reply.accept(Ssh.call(host,req).toString());
            }catch(Exception e){reply.accept(error(e));}
        });
    }
    private void pick(Task task){
        if(pending!=null||host.isFinishing()||!host.hasWindowFocus()){
            task.reply.accept(error(new IOException("请先完成当前文件选择")));return;
        }
        pending=task;
        Intent i;
        if(task.folder&&task.upload)i=new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
        else{
            i=new Intent(task.upload?Intent.ACTION_OPEN_DOCUMENT:Intent.ACTION_CREATE_DOCUMENT)
                .addCategory(Intent.CATEGORY_OPENABLE).setType(task.upload?"*/*":task.folder?"application/zip":"application/octet-stream");
            if(!task.upload)i.putExtra(Intent.EXTRA_TITLE,new File(task.req.optString("path")).getName()+(task.folder?".zip":""));
        }
        try{host.startActivityForResult(i,PICK);}
        catch(Exception e){pending=null;task.reply.accept(error(e));}
    }
    public void picked(int result,Intent data){
        Task t=pending;pending=null;
        if(t==null)return;
        Uri uri=data==null?null:data.getData();
        if(result!=Activity.RESULT_OK||uri==null||!"content".equals(uri.getScheme())){
            t.reply.accept("{\"error\":\"已取消\"}");return;
        }
        t.uri=uri;
        t.begin();
    }

    private final class Task {
        final JSONObject req;
        final boolean upload;
        final Consumer<String> reply;
        final boolean folder;
        volatile FileStore store;
        volatile boolean cancelled;
        Uri uri;
        ProgressBar bar;
        android.app.AlertDialog dialog;
        long last,bytes,total,done;
        String phase="准备传输";
        Task(JSONObject r,Consumer<String> cb){
            req=r;reply=cb;upload="upload".equals(r.optString("op"));folder=r.optBoolean("folder");
        }
        void begin(){
            bar=new ProgressBar(host,null,android.R.attr.progressBarStyleHorizontal);
            bar.setIndeterminate(true);bar.setMax(1000);
            int gap=(int)(24*host.getResources().getDisplayMetrics().density);
            bar.setPadding(gap,0,gap,0);
            dialog=AppDialogs.builder(host).setTitle(upload?"导入":folder?"导出 ZIP":"导出文件")
                .setMessage("准备传输…").setView(bar).setCancelable(false)
                .setNegativeButton("取消",(d,w)->{
                    cancelled=true;
                    FileStore s=store;
                    if(s!=null)new Thread(s::close,"StopTransfer").start();
                }).show();
            io.execute(()->{
                String result;
                try(FileStore s=FileStore.open(host,req,this::progress)){
                    store=s;
                    progress(0);
                    if(upload)importTree(s);
                    else export(s);
                    result="{}";
                }catch(Exception e){
                    result=cancelled?error(new IOException("已取消，请检查目标目录")):error(e);
                }finally{
                    store=null;
                    host.runOnUiThread(()->{if(!host.isDestroyed()&&dialog.isShowing())dialog.dismiss();});
                }
                reply.accept(result);
            });
        }
        void progress(long increment)throws IOException{
            if(cancelled||host.isDestroyed())throw new InterruptedIOException();
            bytes+=increment;
            if(!upload&&!folder)done=bytes;
            long now=SystemClock.elapsedRealtime();
            if(now-last<100&&(total==0||done<total))return;
            last=now;
            String message=phase+"\n"+req.optString("path")+"\n"+android.text.format.Formatter.formatShortFileSize(host,bytes);
            int value=total>0?(int)Math.min(1000,1000d*done/total):-1;
            String line=message+(value>=0?"  ·  "+(value/10)+"%":"");
            host.runOnUiThread(()->{if(dialog.isShowing()){
                dialog.setMessage(line);bar.setIndeterminate(value<0);if(value>=0)bar.setProgress(value);
            }});
        }
        void export(FileStore s)throws Exception{
            String path=req.getString("path");
            File tmp=null;
            try{
                if(folder){
                    phase="正在读取目录";
                    List<FileStore.Entry> items=s.scan(path,true);
                    phase="正在打包";total=items.size();last=0;progress(0);
                    tmp=File.createTempFile("ce-folder-",".zip",host.getCacheDir());
                    try(ZipOutputStream zip=new ZipOutputStream(new BufferedOutputStream(new FileOutputStream(tmp)))){
                        s.zip(items,zip,n->{done+=n;progress(0);});
                    }
                    phase="正在保存 ZIP";last=bytes=done=0;total=tmp.length();
                }else phase="正在导出文件";
                progress(0);
                try(OutputStream output=host.getContentResolver().openOutputStream(uri,"wt")){
                    if(output==null)throw new IOException();
                    if(tmp==null)s.get(path,output,n->{total=n;last=0;progress(0);});
                    else try(InputStream input=new FileInputStream(tmp)){
                        byte[] block=new byte[32768];
                        for(int n;(n=input.read(block))!=-1;){
                            done+=n;progress(n);output.write(block,0,n);
                        }
                    }
                }
            }finally{if(tmp!=null)java.nio.file.Files.deleteIfExists(tmp.toPath());}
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
        void importTree(FileStore s)throws Exception{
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
            ArrayList<Source> created=new ArrayList<>();
            try{
                for(Source src:items){
                    progress(0);
                    if(src.directory)s.create(src.path,true);
                    else try(InputStream input=host.getContentResolver().openInputStream(src.item)){
                        if(input==null)throw new IOException();
                        s.put(src.path,input,src.size);
                    }
                    created.add(src);done++;progress(0);
                }
            }catch(Exception failure){
                Collections.reverse(created);
                try(FileStore rollback=FileStore.open(host,req,n->{})){
                    for(Source src:created)rollback.remove(src.path,src.directory);
                }catch(Exception cleanup){throw new IOException("导入中断，请检查未完成的文件",failure);}
                throw failure;
            }
        }
    }
}
