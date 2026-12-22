package com.ce.ide.ssh;

import android.content.Context;
import android.net.LocalServerSocket;
import android.net.LocalSocket;
import com.ce.ide.core.RootProtection;
import org.json.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.*;

public final class TerminalTransfers {
    private static boolean listening;
    private static final String CLI="device-terminal";
    public static synchronized void start(Context app){
        if(listening)return;
        listening=true;
        new Thread(()->{
            int uid=android.os.Process.myUid();
            try(LocalServerSocket listener=new LocalServerSocket("ce-transfers-"+uid)){
                for(;;){
                    try(LocalSocket peer=listener.accept()){
                        int from=peer.getPeerCredentials().getUid();
                        if(from!=uid&&!(from==0&&RootProtection.terminalEnabled(app)))continue;
                        peer.setSoTimeout(4000);
                        JSONObject result;
                        try{
                            DataInputStream in=new DataInputStream(peer.getInputStream());
                            int n=in.readInt();if(n<=0||n>65536)continue;
                            byte[] data=new byte[n];in.readFully(data);
                            JSONObject args=new JSONObject(new String(data,StandardCharsets.UTF_8));
                            result=args.has("id")?TransferService.status(app,args.getString("id"),CLI):
                                submit(app,args,null,CLI);
                        }catch(Exception e){result=new JSONObject().put("error",TransferJob.reason(e));}
                        peer.getOutputStream().write(result.toString().getBytes(StandardCharsets.UTF_8));
                    }catch(Exception e){android.util.Log.w("CeTransfers","Terminal disconnected");}
                }
            }catch(IOException e){
                synchronized(TerminalTransfers.class){listening=false;}
                android.util.Log.w("CeTransfers","Cannot start terminal transfers",e);
            }
        },"TerminalTransfers").start();
    }
    public static JSONObject agent(Context c,JSONObject req,JSONObject args,File project)throws Exception{
        String scope=new JSONArray().put(req.getString("owner")).put(req.getString("thread")).put(project.getPath()).toString();
        if("transfer_status".equals(req.getString("verb")))return TransferService.status(c,args.getString("id"),scope);
        return submit(c,args,project,scope);
    }
    static Path device(JSONObject request)throws Exception{
        Path device=Paths.get(request.getString("device"));
        if(!device.isAbsolute()||device.getParent()==null||!device.equals(device.normalize()))throw new IOException("请使用完整文件路径");
        Path base=Paths.get(request.optString("project","/"));
        if(!device.startsWith(base)||device.equals(base)||!base.toRealPath().equals(base))throw new SecurityException();
        String relative=base.relativize(device).toString();
        TransferTar.check(relative);
        if(request.has("project")){
            try(FileStore store=new FileStore(base,null,n->{})){return store.resolve("/"+relative);}
        }
        return TransferTar.resolve(base,relative);
    }
    private static JSONObject submit(Context c,JSONObject args,File project,String scope)throws Exception{
        if(!Linux.ready(c))throw new IOException("请先在新建终端中安装 Linux 沙盒");
        String dir=args.getString("direction"),linux=args.getString("linux");
        if(!dir.equals("import")&&!dir.equals("export"))throw new IOException("未知传输方向");
        if(!linux.startsWith("/"))throw new IOException("请指定 Linux 绝对路径");
        TransferTar.check(linux.substring(1));
        Path path=Paths.get(args.getString("device"));
        JSONObject r=new JSONObject().put("host","linux").put("identity","debian-13").put("silent",true)
            .put("origin",project==null?"真机终端":"AI").put("scope",scope).put("path",linux)
            .put("op",dir.equals("import")?"upload":"download");
        if(project!=null){
            r.put("project",project.getPath());
            path=project.toPath().resolve(path);
        }
        r.put("device",path.toString());
        device(r);
        return TransferService.enqueue(c,r);
    }
}
