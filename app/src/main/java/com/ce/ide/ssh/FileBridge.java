package com.ce.ide.ssh;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.SystemClock;
import android.provider.OpenableColumns;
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
            case "copy":case "rename":case "download":case "upload":break;
            default:throw new SecurityException();
        }
        JSONObject req=new JSONObject();
        for(String field:new String[]{"op","host","identity","path"})req.put(field,input.getString(field));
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
                }else reply.accept(Ssh.call(host,req).toString());
            }catch(Exception e){reply.accept(error(e));}
        });
    }
    private void pick(Task task){
        if(pending!=null||host.isFinishing()||!host.hasWindowFocus()){
            task.reply.accept(error(new IOException("请先完成当前文件选择")));return;
        }
        pending=task;
        Intent i=new Intent(task.upload?Intent.ACTION_OPEN_DOCUMENT:Intent.ACTION_CREATE_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE).setType(task.upload?"*/*":"application/octet-stream");
        if(!task.upload)i.putExtra(Intent.EXTRA_TITLE,new File(task.req.optString("path")).getName());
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
        volatile Ssh.Stream link;
        volatile boolean cancelled;
        Uri uri;
        android.app.AlertDialog dialog;
        long last;
        String title;
        Task(JSONObject r,Consumer<String> cb){req=r;reply=cb;upload="upload".equals(r.optString("op"));}
        void begin(){
            dialog=AppDialogs.builder(host).setTitle(upload?"上传文件":"下载文件")
                .setMessage("准备传输…").setCancelable(false)
                .setNegativeButton("取消",(d,w)->{
                    cancelled=true;
                    Ssh.Stream s=link;
                    if(s!=null)new Thread(s::close,"StopTransfer").start();
                }).show();
            io.execute(()->{
                String result;
                try {
                    long size=-1;
                    String label="本机文件";
                    try(android.database.Cursor cur=host.getContentResolver().query(uri,
                            new String[]{OpenableColumns.DISPLAY_NAME,OpenableColumns.SIZE},null,null,null)){
                        if(cur!=null&&cur.moveToFirst()){
                            if(!cur.isNull(0))label=cur.getString(0);
                            if(!cur.isNull(1))size=cur.getLong(1);
                        }
                    }
                    if(upload){
                        if(label.isEmpty()||label.contains("/")||label.equals(".")||label.equals(".."))throw new IOException("文件名不可用");
                        req.put("path",req.getString("path").replaceFirst("/$","")+"/"+label);
                    }
                    String remote="SSH";
                    JSONArray targets=Ssh.hosts(host,null);
                    for(int n=0;n<targets.length();n++){
                        JSONObject h=targets.getJSONObject(n);
                        if(req.getString("identity").equals(h.getString("identity")))remote=h.getString("name");
                    }
                    remote+=" · "+req.getString("path");
                    title=upload?label+"\n→ "+remote:remote+"\n→ "+label;
                    progress(0,size);
                    transfer(size);
                    result="{}";
                }catch(Exception e){result=cancelled?"{\"error\":\"传输已取消，请核对目标文件\"}":error(e);}
                finally{link=null;host.runOnUiThread(()->{if(!host.isDestroyed()&&dialog.isShowing())dialog.dismiss();});}
                reply.accept(result);
            });
        }
        void progress(long bytes,long size){
            long now=SystemClock.elapsedRealtime();
            if(bytes!=0&&now-last<180&&bytes!=size)return;
            last=now;
            String value=android.text.format.Formatter.formatShortFileSize(host,bytes);
            String message=title+"\n\n"+value+(size>0?"  ·  "+Math.round(100d*bytes/size)+"%":"");
            host.runOnUiThread(()->{if(dialog.isShowing())dialog.setMessage(message);});
        }
        void transfer(long size)throws Exception{
            if(cancelled)throw new IOException();
            try(Ssh.Stream stream=Ssh.Stream.open(host,req)){
                link=stream;
                if(cancelled||stream.next()!=6)throw new IOException();
                long done=0;
                if(upload){
                    try(InputStream source=host.getContentResolver().openInputStream(uri)){
                        if(source==null)throw new IOException();
                        byte[] block=new byte[32768];
                        for(int n;(n=source.read(block))!=-1;){
                            if(n==0)continue;
                            if(cancelled)throw new IOException();
                            stream.out.writeInt(n);stream.out.write(block,0,n);done+=n;progress(done,size);
                        }
                        if(cancelled||size>=0&&size!=done)throw new IOException("源文件大小已变化，未上传");
                        stream.out.writeInt(0);stream.out.flush();
                        if(stream.next()!=4)throw new IOException();
                    }
                }else{
                    size=Long.parseLong(stream.value());
                    try(OutputStream dest=host.getContentResolver().openOutputStream(uri,"wt")){
                        if(dest==null)throw new IOException();
                        while(!cancelled&&stream.next()==1){
                            dest.write(stream.data);done+=stream.data.length;progress(done,size);
                        }
                        if(cancelled||stream.kind!=4||size!=done)throw new IOException("下载不完整，请检查本机文件");
                    }
                }
            }
        }
    }
}
