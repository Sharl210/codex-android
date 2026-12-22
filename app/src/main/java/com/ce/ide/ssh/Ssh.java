package com.ce.ide.ssh;

import android.app.Activity;
import android.content.*;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.*;
import android.widget.Toast;
import com.ce.ide.core.CoreRuntimeState;
import com.ce.ide.core.WakeProtection;
import com.ce.ide.theme.AppDialogs;
import com.ce.ide.util.IoUtil;
import org.json.*;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.*;
import java.util.function.Consumer;

public final class Ssh {
    public static final int MANAGE=4711;
    private static String pkg(Context ctx){return ctx.getPackageName();}
    static void toast(Activity a,String text){Toast.makeText(a,text,Toast.LENGTH_LONG).show();}
    public static JSONArray terminalRecipients(String current)throws Exception{
        return nativeRows(current.isEmpty()?"recipients?home=1":"recipients",current);
    }
    public static JSONArray recipients(String current)throws Exception{
        return nativeRows("recipients",current);
    }
    static JSONArray nativeRows(String endpoint,String current)throws Exception{
        if(CoreRuntimeState.configToken==null)return new JSONArray();
        HttpURLConnection http=(HttpURLConnection)new URL("http://127.0.0.1:"+CoreRuntimeState.httpsPort+"/api/native/"+endpoint).openConnection();
        http.setInstanceFollowRedirects(false);
        http.setConnectTimeout(2000);http.setReadTimeout(10000);
        http.setRequestProperty("X-CE-Config",CoreRuntimeState.configToken);
        http.setRequestProperty("X-CE-Token",CoreRuntimeState.csrfToken);
        try(InputStream stream=http.getInputStream()){
            JSONArray rows=new JSONObject(IoUtil.readAll(stream,"UTF-8")).getJSONArray("items");
            if(current!=null)for(int i=1;i<rows.length();i++)if(rows.getJSONObject(i).getString("thread").equals(current)){
                JSONObject first=rows.getJSONObject(0);rows.put(0,rows.get(i));rows.put(i,first);break;
            }
            return rows;
        }finally{http.disconnect();}
    }
    public static void manage(Activity host,boolean dark,String current,String busy){
        new Thread(()->{
            JSONArray rows=new JSONArray();
            try{rows=recipients(current);}catch(Exception ignored){}
            startManager(host,dark,rows,busy);
        },"SSHRecipients").start();
    }
    public static void startManager(Activity host,boolean dark,JSONArray rows,String busy){
        // Avoid sending the entire conversation list in an activity transaction.
        try {
            Intent intent=new Intent().setClassName(pkg(host),"com.ce.ssh.Manager")
                .putExtra("dark",dark).putExtra("busy",busy);
            Bundle channel=new Bundle();
            channel.putBinder("targets",new Binder(){
                @Override protected boolean onTransact(int code,Parcel data,Parcel reply,int flags)throws RemoteException{
                    if(!pkg(host).equals(host.getPackageManager().getNameForUid(getCallingUid())))return false;
                    if(code==2){
                        com.ce.ide.ui.terminal.TerminalPanel.revokeHost(data.readString());
                        reply.writeNoException();return true;
                    }
                    if(code!=1)return false;
                    final int index=data.readInt();
                    if(index<0||index>=rows.length()){reply.writeString("");return true;}
                    reply.writeString(rows.optJSONObject(index).toString());return true;
                }
            });
            intent.putExtras(channel);
            host.runOnUiThread(()->{
                if(host.isFinishing()||host.isDestroyed())return;
                try{host.startActivityForResult(intent,MANAGE);}
                catch(Exception e){toast(host,"无法启动 SSH 管理");host.finish();}
            });
        }catch(Exception e){host.runOnUiThread(()->toast(host,"无法启动 SSH 管理"));}
    }

    public static final class Stream implements Closeable {
        private final Context ctx;
        private final CountDownLatch ready=new CountDownLatch(1);
        private volatile IBinder remote;
        private volatile boolean bound,held,closed;
        private final Object writes=new Object();
        private ParcelFileDescriptor local;
        public DataInputStream in;
        public DataOutputStream out;
        private final ServiceConnection link=new ServiceConnection(){
            public void onServiceConnected(ComponentName c,IBinder b){remote=b;ready.countDown();}
            public void onServiceDisconnected(ComponentName c){remote=null;close();}
            public void onNullBinding(ComponentName c){onServiceDisconnected(c);}
            public void onBindingDied(ComponentName c){onServiceDisconnected(c);}
        };
        private Stream(Context context){ctx=context.getApplicationContext();}
        public static Stream open(Context c,JSONObject request)throws Exception{
            Context ctx=c.getApplicationContext();
            Intent target="linux".equals(request.optString("host"))?Linux.target(ctx):new Intent().setClassName(pkg(ctx),"com.ce.ssh.Broker");
            return connect(c,request,target);
        }
        static Stream connect(Context c,JSONObject request,Intent target)throws Exception{
            Stream stream=new Stream(c);
            try{stream.start(request,target);return stream;}
            catch(Exception e){stream.close();throw e;}
        }
        private void start(JSONObject request,Intent target)throws Exception{
            if(!"hosts".equals(request.getString("op"))&&!"settings".equals(request.getString("op"))){WakeProtection.remote(1);held=true;}
            bound=ctx.bindService(target,link,Context.BIND_AUTO_CREATE);
            if(!bound||!ready.await(8,TimeUnit.SECONDS)||remote==null)throw new IOException("无法启动连接服务");
            ParcelFileDescriptor[] pair=ParcelFileDescriptor.createSocketPair();
            synchronized(this){
                if(closed){pair[0].close();pair[1].close();throw new IOException();}
                local=pair[0];
            }
            in=new DataInputStream(new ParcelFileDescriptor.AutoCloseInputStream(local));
            out=new DataOutputStream(new ParcelFileDescriptor.AutoCloseOutputStream(local));
            Parcel send=Parcel.obtain(),recv=Parcel.obtain();
            try {
                send.writeInterfaceToken(Pairing.API);
                pair[1].writeToParcel(send,0);
                if(!remote.transact(1,send,recv,0))throw new IOException();
                recv.readException();
            }finally{pair[1].close();send.recycle();recv.recycle();}
            byte[] data=request.toString().getBytes(StandardCharsets.UTF_8);
            out.writeInt(data.length);out.write(data);out.flush();
        }
        public void send(int kind,byte[] data)throws IOException{
            synchronized(writes){
                if(closed)throw new IOException();
                out.writeByte(kind);out.writeInt(data.length);out.write(data);out.flush();
            }
        }
        public int kind;
        public byte[] data;
        public String value(){return new String(data,StandardCharsets.UTF_8);}
        public int next()throws IOException{
            kind=in.readUnsignedByte();
            int size=in.readInt();
            if(size<0||size>32*1024*1024)throw new IOException("远程响应过大");
            data=new byte[size];in.readFully(data);
            if(kind==5)throw new IOException(value());
            return kind;
        }
        public synchronized void close(){
            if(closed)return;
            closed=true;
            if(local!=null)try{local.close();}catch(IOException ignored){}
            if(bound)try{ctx.unbindService(link);}catch(IllegalArgumentException ignored){}
            if(held)WakeProtection.remote(-1);
            ready.countDown();
        }
    }
    public static JSONObject call(Context ctx,JSONObject req)throws Exception{
        try(Stream stream=Stream.open(ctx,req)){
            if(stream.next()!=4)throw new IOException("连接服务未返回结果");
            return new JSONObject(stream.value());
        }
    }
    public static JSONArray hosts(Context ctx,JSONObject id)throws Exception{
        JSONObject req=new JSONObject().put("op","hosts");
        if(id!=null)asAgent(req,id);else req.put("recovery",true);
        try{return withSandbox(call(ctx,req).getJSONArray("hosts"));}
        catch(IOException|JSONException|SecurityException failure){
            android.util.Log.w("CeTerminal","SSH list unavailable",failure);
            return withSandbox(new JSONArray());
        }
    }
    static JSONArray withSandbox(JSONArray ssh)throws Exception{
        JSONArray rows=new JSONArray().put(Linux.entry());
        for(int i=0;i<ssh.length();i++)rows.put(ssh.getJSONObject(i));
        return rows;
    }
    public static JSONObject asAgent(JSONObject req,JSONObject id)throws Exception{
        return req.put("ai",true).put("thread",id.getString("thread")).put("owner",id.getString("owner")).put("project",id.getString("cwd"));
    }
}
