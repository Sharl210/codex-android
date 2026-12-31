package com.ce.ide.ssh;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import java.util.*;
import com.ce.ide.theme.AppDialogs;
import com.ce.ide.core.DeviceReader;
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
            if(!Arrays.asList("create","mkdir","delete","rename","upload","download").contains(op)||input.has("host")||input.has("identity"))throw new SecurityException();
            if(op.equals("rename"))req.put("dest",input.getString("dest"));
            return req.put("workspace",input.getString("workspace"));
        }
        for(String field:new String[]{"host","identity"})req.put(field,input.getString(field));
        if(req.getString("host").isEmpty()||req.getString("identity").isEmpty())throw new SecurityException();
        if(op.equals("save"))req.put("revision",input.getString("revision")).put("encoding",input.optString("encoding","utf-8"));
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
    private JSONObject preview(JSONObject req)throws Exception{
        Ssh.Stream link=Ssh.Stream.open(host,new JSONObject(req.toString()).put("op","download"));
        boolean handedOff=false;
        try{
            if(link.next()!=6)throw new IOException("未收到文件大小");
            long size=Long.parseLong(link.value());
            if(size<0)throw new IOException("文件大小无效");
            BufferedInputStream in=new BufferedInputStream(new InputStream(){
                int pos=link.data.length;
                long left=size;
                public int read()throws IOException{
                    byte[] one=new byte[1];
                    return read(one,0,1)<0?-1:one[0]&255;
                }
                public int read(byte[] b,int offset,int n)throws IOException{
                    if(n==0)return 0;
                    if(left==0)return -1;
                    if(pos==link.data.length){
                        if(link.next()!=1||link.data.length==0||link.data.length>left)throw new IOException("文件传输不完整");
                        pos=0;
                    }
                    int count=Math.min(n,link.data.length-pos);
                    System.arraycopy(link.data,pos,b,offset,count);
                    left-=count;
                    pos+=count;
                    return count;
                }
                public void close(){link.close();}
            },65536);
            byte[] header=new byte[12];
            in.mark(header.length);
            int count=0;
            while(count<header.length){
                int n=in.read(header,count,header.length-count);
                if(n<0)break;
                count+=n;
            }
            in.reset();
            java.nio.ByteBuffer probe=java.nio.ByteBuffer.wrap(header);
            probe.position(count);
            String mime=DeviceReader.image(probe);
            JSONObject rejected=new JSONObject();
            if(DeviceReader.exceedsLimit(rejected,size,mime))return rejected;
            long bytes=size;
            JSONObject info=new JSONObject().put("size",size).put("bytes",bytes).put("truncated",bytes<size);
            if(mime!=null){
                info.put("image",mime).put("stream",DeviceReader.publish(in,mime,bytes,null));
                handedOff=true;
            }else{
                byte[] data=new byte[(int)bytes];
                new DataInputStream(in).readFully(data);
                if(bytes==size){
                    if(link.next()!=4)throw new IOException("文件已发生变化");
                    info.put("revision",Base64.getEncoder().encodeToString(
                        java.security.MessageDigest.getInstance("SHA-256").digest(data)));
                }
                info.put("stream",DeviceReader.publish(new ByteArrayInputStream(data),"text/plain",bytes,null));
            }
            return info;
        }finally{if(!handedOff)link.close();}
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
                }else if("file".equals(op)){
                    reply.accept(preview(req).toString());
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
                    try(FileStore store=FileStore.open(host,req,n->{})){
                        String path=req.getString("path");
                        if("rename".equals(op))store.rename(path,req.getString("dest"),req.getBoolean("folder"));
                        else store.create(path,"mkdir".equals(op));
                    }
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
