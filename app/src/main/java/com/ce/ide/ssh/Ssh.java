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
import com.ce.ide.update.UpdateApkProvider;
import com.ce.ide.util.IoUtil;
import org.json.*;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.*;
import java.util.function.Consumer;

public final class Ssh {
    public static final int MANAGE=4711, INSTALL=4712;
    private static String pkg(Context ctx){return ctx.getPackageName()+".ssh";}
    // The broker and manager share the same v1 contract in this release range.
    static boolean compatible(long app,long helper) {
        return helper>=app || (app>=265121512L && app<=265121514L && helper>=265121512L);
    }
    public static boolean installed(Context ctx){
        PackageManager pm=ctx.getPackageManager();
        try{
            String id=pkg(ctx);
            return pm.checkSignatures(ctx.getPackageName(),id)==PackageManager.SIGNATURE_MATCH&&
                compatible(pm.getPackageInfo(ctx.getPackageName(),0).getLongVersionCode(),pm.getPackageInfo(id,0).getLongVersionCode());
        }catch(PackageManager.NameNotFoundException e){return false;}
    }
    public static void install(Activity host){
        AppDialogs.builder(host).setTitle("安装 Codex SSH")
            .setMessage("登录资料由独立组件保管。安装包已随 Codex 提供，Android 将提示确认安装或更新。")
            .setOnCancelListener(d->host.finish()).setNegativeButton(android.R.string.cancel,(d,w)->host.finish())
            .setPositiveButton("继续",(d,w)->new Thread(()->{
                try{
                    File file=File.createTempFile("codex-ssh-", ".apk",host.getCacheDir());
                    try(InputStream input=host.getAssets().open("codex-ssh.apk");FileOutputStream output=new FileOutputStream(file)){
                        byte[] data=new byte[32768];
                        for(int n;(n=input.read(data))>0;)output.write(data,0,n);
                    }
                    Uri uri=UpdateApkProvider.preview(host,file);
                    file.delete();
                    host.runOnUiThread(()->{
                        try{
                            host.startActivityForResult(new Intent(Intent.ACTION_VIEW).setDataAndType(uri,"application/vnd.android.package-archive")
                                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION).putExtra(Intent.EXTRA_RETURN_RESULT,true),INSTALL);
                        }catch(Exception e){toast(host,"无法打开安装程序");host.finish();}
                    });
                }catch(Exception e){host.runOnUiThread(()->{toast(host,"无法读取随附的安装包");host.finish();});}
            },"SshInstall").start()).show();
    }
    static void toast(Activity a,String text){Toast.makeText(a,text,Toast.LENGTH_LONG).show();}
    public static JSONArray recipients(String current)throws Exception{
        if(CoreRuntimeState.configToken==null)return new JSONArray();
        HttpURLConnection http=(HttpURLConnection)new URL("http://127.0.0.1:"+CoreRuntimeState.httpsPort+"/api/native/recipients").openConnection();
        http.setInstanceFollowRedirects(false);
        http.setConnectTimeout(2000);http.setReadTimeout(10000);
        http.setRequestProperty("X-CE-Config",CoreRuntimeState.configToken);
        http.setRequestProperty("X-CE-Token",CoreRuntimeState.csrfToken);
        try(InputStream stream=http.getInputStream()){
            JSONArray rows=new JSONObject(IoUtil.readAll(stream,"UTF-8")).getJSONArray("items");
            for(int i=1;i<rows.length();i++)if(rows.getJSONObject(i).getString("thread").equals(current)){
                JSONObject first=rows.getJSONObject(0);rows.put(0,rows.get(i));rows.put(i,first);break;
            }
            return rows;
        }finally{http.disconnect();}
    }
    public static void manage(Activity host,boolean dark,String current,String busy){
        if(!installed(host)){install(host);return;}
        new Thread(()->{
            JSONArray rows=new JSONArray();
            try{rows=recipients(current);}catch(Exception ignored){}
            startManager(host,dark,rows,busy);
        },"SSHRecipients").start();
    }
    public static void startManager(Activity host,boolean dark,JSONArray rows,String busy){
        if(!installed(host)){host.runOnUiThread(()->install(host));return;}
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
                catch(Exception e){toast(host,"无法启动 SSH 管理，请检查组件是否已安装");host.finish();}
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
            Stream stream=new Stream(c);
            try{stream.start(request);return stream;}
            catch(Exception e){stream.close();throw e;}
        }
        private void start(JSONObject request)throws Exception{
            if(!installed(ctx))throw new IOException("请先打开 SSH 管理安装连接组件");
            if(!"hosts".equals(request.getString("op"))){WakeProtection.remote(1);held=true;}
            bound=ctx.bindService(new Intent().setClassName(pkg(ctx),"com.ce.ssh.Broker"),link,Context.BIND_AUTO_CREATE);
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
        if(!installed(ctx))return new JSONArray();
        JSONObject req=new JSONObject().put("op","hosts");
        if(id!=null)asAgent(req,id);else req.put("recovery",true);
        return call(ctx,req).getJSONArray("hosts");
    }
    public static JSONObject asAgent(JSONObject req,JSONObject id)throws Exception{
        return req.put("ai",true).put("thread",id.getString("thread")).put("owner",id.getString("owner")).put("project",id.getString("cwd"));
    }
}
