package com.ce.ssh;

import android.app.Service;
import android.content.*;
import android.os.*;
import com.jcraft.jsch.*;
import org.json.*;
import java.io.*;
import java.util.*;
import java.util.concurrent.*;
import java.nio.charset.StandardCharsets;

public final class Broker extends Service {
    static final String API="com.ce.ssh.v1";
    private final ExecutorService pool=Executors.newCachedThreadPool();
    private volatile IBinder partner;
    private final Map<String,Group> groups=new HashMap<>();
    private final CountDownLatch paired=new CountDownLatch(1);
    private volatile int pid;
    private int uid;
    private boolean bound;
    private static volatile Broker running;
    private static final class Group {
        final Connection transport=new Connection();
        final String id;
        int uses;
        Session session;
        Group(String id){this.id=id;}
        synchronized Session session(JSONObject p)throws Exception {
            if(session==null)session=transport.connect(p,null);
            if(!session.isConnected())throw new IOException("连接中断，请重新连接");
            return session;
        }
    }

    private final ServiceConnection reverse=new ServiceConnection(){
        public void onServiceConnected(ComponentName name,IBinder binder){
            Parcel in=Parcel.obtain(),out=Parcel.obtain();
            try{
                in.writeInterfaceToken(API);
                if(binder.transact(1,in,out,0)){
                    out.readException();
                    pid=out.readInt();
                    partner=binder;
                }
            }catch(Exception e){pid=0;}
            finally{in.recycle();out.recycle();paired.countDown();}
        }
        public void onServiceDisconnected(ComponentName name){pid=0;partner=null;closeGroups();}
    };
    @Override public void onCreate(){
        super.onCreate();
        String host=getPackageName();
        try{
            uid=getPackageManager().getPackageUid(host,0);
            if(getPackageManager().checkSignatures(host,getPackageName())!=0)throw new SecurityException();
            bound=bindService(new Intent().setClassName(host,"com.ce.ide.ssh.Pairing"),reverse,BIND_AUTO_CREATE);
            running=this;
        }catch(Exception e){uid=-1;}
    }
    private synchronized void closeGroups(){
        for(Group g:groups.values())pool.execute(g.transport::close);
        groups.clear();
    }
    @Override public void onDestroy(){
        running=null;
        closeGroups();
        if(bound)unbindService(reverse);
        pool.shutdown();
        super.onDestroy();
    }
    static int count(String id) {
        Broker b=running;
        if(b==null)return 0;
        synchronized(b){
            int n=0;
            for(Group g:b.groups.values())if(g.id.equals(id))n+=g.uses;
            return n;
        }
    }
    static void revoke(String id) {
        Broker b=running;
        if(b==null)return;
        b.pool.execute(()->{
            IBinder peer=b.partner;
            if(peer==null)return;
            Parcel in=Parcel.obtain(),out=Parcel.obtain();
            try{
                in.writeInterfaceToken(API);
                in.writeString(id);
                peer.transact(2,in,out,0);
                out.readException();
            }catch(Exception ignored){}
            finally{in.recycle();out.recycle();}
        });
    }
    private final Binder binder=new Binder(){
        @Override protected boolean onTransact(int code,Parcel data,Parcel reply,int flags)throws RemoteException {
            if(code!=1)return super.onTransact(code,data,reply,flags);
            data.enforceInterface(API);
            if(Binder.getCallingUid()!=uid||!bound)throw new SecurityException();
            try{paired.await(5,TimeUnit.SECONDS);}catch(InterruptedException e){Thread.currentThread().interrupt();}
            if(pid<=0||pid!=Binder.getCallingPid()||partner==null||!partner.isBinderAlive())throw new SecurityException();
            ParcelFileDescriptor fd=ParcelFileDescriptor.CREATOR.createFromParcel(data);
            pool.execute(()->handle(fd));
            reply.writeNoException();
            return true;
        }
    };
    @Override public IBinder onBind(Intent i){return binder;}
    private synchronized Group acquire(String id, String key){
        Group item=groups.get(key);
        if(item==null){item=new Group(id);groups.put(key,item);}
        item.uses++;return item;
    }
    private synchronized void release(String key,Group g){
        if(--g.uses==0){
            groups.remove(key,g);
            g.transport.close();
        }
    }
    static void packet(DataOutputStream out,int type,byte[] data,int off,int len)throws IOException{
        synchronized(out){out.writeByte(type);out.writeInt(len);out.write(data,off,len);out.flush();}
    }
    static void packet(DataOutputStream out,int type,String text)throws IOException{
        byte[] data=text.getBytes(StandardCharsets.UTF_8);
        packet(out,type,data,0,data.length);
    }
    private static byte[] read(DataInputStream in,int max)throws IOException{
        int length=in.readInt();
        if(length<0||length>max)throw new IOException();
        byte[] bytes=new byte[length];
        in.readFully(bytes);return bytes;
    }
    private void handle(ParcelFileDescriptor socket) {
        try(ParcelFileDescriptor fd=socket;
            DataInputStream in=new DataInputStream(new ParcelFileDescriptor.AutoCloseInputStream(fd));
            DataOutputStream out=new DataOutputStream(new ParcelFileDescriptor.AutoCloseOutputStream(fd))) {
            try {
                JSONObject req=new JSONObject(new String(read(in,102*1024*1024),StandardCharsets.UTF_8));
                Hosts store=new Hosts(this);
                String op=req.getString("op");
                if(op.equals("hosts")){
                    JSONArray hosts=store.list(req);
                    if(!req.optBoolean("ai")&&req.optBoolean("recovery")){
                        for(int i=0;i<hosts.length();i++){
                            JSONObject item=hosts.getJSONObject(i);
                            item.put("recover",Sessions.available(this,store.read(item.getString("id"))));
                        }
                    }
                    packet(out,4,new JSONObject().put("hosts",hosts).toString());
                    return;
                }
                String id=req.getString("host");
                JSONObject host=store.read(id);
                boolean ai=req.optBoolean("ai");
                boolean terminal=op.equals("pty")||op.equals("exec");
                if(!Hosts.allowed(host,req)||!terminal&&ai||!ai&&!req.optString("identity").equals(host.optString("identity")))
                    throw new SecurityException();
                if(op.equals("forget")){
                    Sessions.forget(this,host,req.getString("session"));
                    packet(out,4,"{}");return;
                }
                String key=host.getString("identity")+"/"+(ai?req.getString("owner")+"/"+req.getString("thread"):"manual");
                Group group=acquire(id,key);
                try {
                    Session ssh=group.session(host);
                    JSONObject now=store.read(id);
                    if(!Hosts.allowed(now,req)||!now.getString("identity").equals(host.getString("identity")))
                        throw new SecurityException();
                    if(terminal)stream(ssh,host,req,in,out);
                    else RemoteFiles.handle(ssh,host,req,in,out);
                }finally{release(key,group);}
            }catch(Exception failure){
                String text=failure instanceof SecurityException?"主机身份或授权已变化，请重新选择":
                    failure instanceof SftpException?"远程文件操作失败，请确认权限与路径":
                    failure instanceof IOException&&failure.getMessage()!=null&&failure.getMessage().matches("^[\\u4e00-\\u9fff].*")?
                        failure.getMessage():"连接或通道中断，操作结果待确认";
                packet(out,5,text);
            }
        }catch(IOException ignored){}
    }

    private OutputStream sink(DataOutputStream out,int type){
        return new OutputStream(){
            public void write(int b)throws IOException{write(new byte[]{(byte)b},0,1);}
            public void write(byte[] data,int offset,int len)throws IOException {
                while(len>0){
                    int count=Math.min(16384,len);
                    packet(out,type,data,offset,count);len-=count;offset+=count;
                }
            }
        };
    }
    private void stream(Session ssh,JSONObject p,JSONObject req,DataInputStream in,DataOutputStream out)throws Exception {
        boolean exec="exec".equals(req.getString("op"));
        String cwd=req.optString("cwd",p.optString("dir"));
        if(cwd.isEmpty())cwd=p.optString("dir");
        String command=exec?req.getString("command"):null;
        int initialCols=req.optInt("cols",80),initialRows=req.optInt("rows",24);
        String id=!exec&&p.optBoolean("tmux")?req.getString("session"):null;
        if(req.optBoolean("resume")&&id==null)throw new IOException("会话保持已关闭，未连接");
        if(id!=null)Sessions.start(this,ssh,p,req,cwd,id);
        try{
        Channel channel=id==null?Connection.terminal(ssh,cwd,command,initialCols,initialRows):Sessions.attach(ssh,id,initialCols,initialRows);
        try{
            OutputStream keys=exec?null:channel.getOutputStream();
            channel.setOutputStream(sink(out,1),true);
            channel.setExtOutputStream(sink(out,2),true);
            channel.connect(12000);
            packet(out,4,new JSONObject().put("name",p.getString("name")).put("identity",p.getString("identity")).put("cwd",cwd).put("account",p.getString("user")+"@"+p.getString("address")+" · "+p.getInt("port")).put("session",id).toString());
            if(exec)channel.getOutputStream().close();
            pool.execute(()->{
                PaneOutput pane=null;
                try {
                    while(!channel.isClosed()){
                        int type=in.readUnsignedByte();
                        byte[] data=read(in,65536);
                        if(exec){
                            if(type!=7||data.length!=0)break;
                            channel.sendSignal("TERM");
                            continue;
                        }
                        if(type==8&&id!=null&&data.length==36){
                            if(pane!=null)pane.close();
                            pane=null;
                            try{
                                pane=new PaneOutput(ssh,id,out,pool,data);
                                packet(out,10,"ready:"+new String(data,StandardCharsets.US_ASCII));
                            }catch(Exception unavailable){packet(out,10,"unavailable:"+new String(data,StandardCharsets.US_ASCII));}
                        }else if(type==9&&id!=null&&data.length==0){
                            if(pane!=null)pane.close();
                            pane=null;
                        }else if(type==1){keys.write(data);keys.flush();}
                        else if(type==2){
                            java.nio.ByteBuffer size=java.nio.ByteBuffer.wrap(data);
                            int cols=size.getInt(),rows=size.getInt();
                            if(channel instanceof ChannelShell)((ChannelShell)channel).setPtySize(cols,rows,0,0);
                            if(channel instanceof ChannelExec)((ChannelExec)channel).setPtySize(cols,rows,0,0);
                        }else if(type==6&&id!=null&&data.length==4){
                            int offset=java.nio.ByteBuffer.wrap(data).getInt();
                            pool.execute(()->{
                                String result;
                                try{result=Sessions.history(ssh,id,offset);}
                                catch(Exception e){result="{\"error\":true}";}
                                try{packet(out,6,result);}catch(IOException ignored){}
                            });
                        }else break;
                    }
                }catch(Exception ignored){}
                finally{if(pane!=null)pane.close();channel.disconnect();}
            });
            while(!channel.isClosed()&&channel.isConnected()&&ssh.isConnected())Thread.sleep(100);
            packet(out,3,String.valueOf(channel.getExitStatus()));
        }finally{channel.disconnect();}
        }finally{if(id!=null)Sessions.release(id);}
    }
}
