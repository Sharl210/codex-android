package com.ce.ide.ssh;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import java.util.*;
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
            case "deviceRead":
                if(input.has("workspace")||input.has("host")||input.has("identity"))throw new SecurityException();
                return com.ce.ide.core.DeviceReader.validate(input);
            case "linuxSettings":
                String action=input.getString("action");
                if(!Arrays.asList("settings","directory","environment","reset","recover").contains(action))throw new SecurityException();
                JSONObject data=new JSONObject().put("op",action).put("host","linux");
                for(String key:new String[]{"refresh","stamp","path","key","value","previous","remove"})
                    if(input.has(key))data.put(key,input.get(key));
                return new JSONObject().put("op",op).put("data",data);
            case "transfers":case "hosts": return new JSONObject().put("op",op);
            case "home":case "files":case "stat":case "file":case "save":case "create":case "mkdir":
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
    private void confirmReset(int step,JSONObject request,Consumer<String> reply){
        if(host.isFinishing()||host.isDestroyed()){reply.accept("{\"cancelled\":true}");return;}
        String[] questions={
            "沙盒会恢复为全新的 Debian 13。已安装的软件、配置、环境变量和缓存都会移除。",
            "包括 /work 和 /root 中的全部文件。请先导出要保留的数据。真机项目和已导出的文件不受影响。",
            "重置无法撤销。旧版工作区也不会再次自动导入。确定立即重建沙盒？"};
        Runnable cancel=()->reply.accept("{\"cancelled\":true}");
        android.app.AlertDialog dialog=AppDialogs.builder(host).setTitle("重置沙盒 · "+(step+1)+"/3")
            .setMessage(questions[step]).setNegativeButton("取消",(d,w)->cancel.run())
            .setOnCancelListener(d->cancel.run())
            .setPositiveButton(step==2?"确认重置":"继续",(d,w)->{
                if(step<2)host.getWindow().getDecorView().post(()->confirmReset(step+1,request,reply));
                else io.execute(()->{
                    try{
                        TransferService.beginReset(host);
                        try{reply.accept(Ssh.call(host,request).toString());}
                        finally{TransferService.endReset();}
                    }catch(Exception e){reply.accept(error(e));}
                });
            }).show();
        dialog.getButton(android.app.AlertDialog.BUTTON_POSITIVE).setTextColor(0xffdc3838);
    }
    public void request(String json,Consumer<String> reply){
        io.execute(()->{
            try{
                JSONObject req=parse(json);
                String op=req.getString("op");
                if("deviceRead".equals(op)){
                    if(host!=MainActivity.activeActivity||!host.isForeground())throw new SecurityException();
                    String result=com.ce.ide.core.DeviceReader.read(host,req);
                    if(host!=MainActivity.activeActivity||!host.isForeground())throw new SecurityException();
                    reply.accept(result);
                }else if("linuxSettings".equals(op)){
                    JSONObject data=req.getJSONObject("data");
                    if("reset".equals(data.getString("op")))host.runOnUiThread(()->{
                        if(host.hasWindowFocus())confirmReset(0,data,reply);
                        else reply.accept("{\"cancelled\":true}");
                    });
                    else reply.accept(Ssh.call(host,data).toString());
                }else if("hosts".equals(op)){
                    reply.accept(new JSONObject().put("hosts",Ssh.hosts(host,null)).toString());
                 }else if("transfers".equals(op)){
                    host.runOnUiThread(()->{
                        if(!host.isFinishing()&&host.hasWindowFocus()){
                            TransferService.showList();
                        }
                        reply.accept("{}");
                    });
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
        if(!task.upload||task.folder)i=new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
        else{
            i=new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*");
        }
        i.addFlags(Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION|
            (task.upload?Intent.FLAG_GRANT_READ_URI_PERMISSION:Intent.FLAG_GRANT_READ_URI_PERMISSION|Intent.FLAG_GRANT_WRITE_URI_PERMISSION));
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
        io.execute(()->{
            try{
                int grant=t.upload?Intent.FLAG_GRANT_READ_URI_PERMISSION:Intent.FLAG_GRANT_READ_URI_PERMISSION|Intent.FLAG_GRANT_WRITE_URI_PERMISSION;
                host.getContentResolver().takePersistableUriPermission(uri,grant);
                t.req.put("uri",uri.toString()).put("grant",grant).put("exportTree",!t.upload);
                t.reply.accept(TransferService.enqueue(host,t.req).toString());
            }catch(Exception e){t.reply.accept(error(e));}
        });
    }
    private static final class Task {
        final JSONObject req;
        final boolean upload,folder;
        final Consumer<String> reply;
        Task(JSONObject r,Consumer<String> cb){
            req=r;reply=cb;upload="upload".equals(r.optString("op"));folder=r.optBoolean("folder");
        }
    }
}
