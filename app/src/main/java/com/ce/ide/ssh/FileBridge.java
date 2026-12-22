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
            case "installLinux":case "transfers":case "hosts": return new JSONObject().put("op",op);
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
                 }else if("installLinux".equals(op)||"transfers".equals(op)){
                    host.runOnUiThread(()->{
                        if(!host.isFinishing()&&host.hasWindowFocus()){
                            if("installLinux".equals(op))Linux.prompt(host);
                            else TransferService.showList();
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
