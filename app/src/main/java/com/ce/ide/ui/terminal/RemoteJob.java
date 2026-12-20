package com.ce.ide.ui.terminal;

import android.content.Context;
import com.ce.ide.ssh.Ssh;
import org.json.*;
import java.util.*;
import java.util.concurrent.*;

final class RemoteJob {
    private static final ConcurrentMap<String,RemoteJob> jobs=new ConcurrentHashMap<>();
    private final Transcript stdout=new Transcript(),stderr=new Transcript();
    private final String user,thread,project,host,job=UUID.randomUUID().toString();
    private volatile String state="connecting";
    private volatile int exit=-1;
    private volatile boolean revoked;
    private long revision;
    private RemoteJob(JSONObject source,JSONObject args)throws Exception {
        host=args.getString("host");
        user=source.getString("owner");
        thread=source.getString("thread");
        project=source.getString("cwd");
    }
    static RemoteJob register(JSONObject source,JSONObject args)throws Exception{
        RemoteJob j=new RemoteJob(source,args);
        jobs.put(j.job,j);
        return j;
    }
    String id(){return job;}
    public static void revoke(String host){
        for(RemoteJob j:jobs.values())if(host==null||j.host.equals(host))j.discard();
    }
    private synchronized void discard(){
        revoked=true;
        jobs.remove(job,this);
        stdout.clear();
        stderr.clear();
        signal();
    }
    synchronized void output(int event,byte[] data){
        if(revoked)return;
        if(event==1)stdout.append(data);
        if(event==2)stderr.append(data);
        signal();
    }
    synchronized void signal(){revision++;notifyAll();}
    private void run(Context context,JSONObject request){
        if(revoked)return;
        try(Ssh.Stream s=Ssh.Stream.open(context,request)){
            for(;;){
                int event=s.next();
                if(event==4)state="running";
                if(event==1||event==2){output(event,s.data);continue;}
                if(event==3){
                    exit=Integer.parseInt(s.value());
                    state=exit<0?"unknown":"exited";break;
                }
                signal();
            }
        }catch(Exception e){state="unknown";}
        finally{
            signal();
            if(!revoked)expireLater(job);
        }
    }
    // Retain only a job ID in the Android message queue, never output buffers.
    private static void expireLater(String id){
        new android.os.Handler(android.os.Looper.getMainLooper()).postDelayed(()->{
            RemoteJob j=jobs.get(id);
            if(j!=null)j.discard();
        },3600000);
    }
    static JSONObject invoke(Context ctx,JSONObject req,JSONObject args)throws Exception{
        if("exec".equals(req.getString("verb"))){
            String command=args.getString("command");
            if(command.isEmpty()||command.indexOf('\0')>=0)throw new IllegalArgumentException();
            JSONObject request=Ssh.asAgent(new JSONObject().put("op","exec").put("command",command)
                .put("host",args.getString("host")).put("cwd",args.optString("cwd")),req);
            RemoteJob j=register(req,args);
            new Thread(()->j.run(ctx,request),"CeRemoteExec").start();
            return new JSONObject().put("job",j.job).put("state","submitted").put("host",j.host);
        }
        RemoteJob j=jobs.get(args.getString("job"));
        if(j==null||j.revoked||!j.user.equals(req.optString("owner"))||!j.thread.equals(req.optString("thread"))
            ||!j.project.equals(req.optString("cwd")))throw new SecurityException();
        int budget=Math.max(0,Math.min(4096,req.optInt("budget",2048)/2));
        JSONObject result=j.read(args,budget);
        if(j.revoked)throw new SecurityException();
        return result;
    }
    private JSONObject read(JSONObject args,int budget)throws Exception{
        String[] cursors=args.optString("cursor").split("\\|",-1);
        JSONObject a=new JSONObject(),b=new JSONObject();
        if(args.has("cursor")){
            if(cursors.length!=2)throw new SecurityException();
            a.put("cursor",cursors[0]);b.put("cursor",cursors[1]);
        }
        if(args.has("keyword")){a.put("keyword",args.getString("keyword"));b.put("keyword",args.getString("keyword"));}
        JSONObject one,two;
        long until=System.nanoTime()+Math.min(25,args.optInt("seconds"))*1000000000L;
        synchronized(this){
            if(revoked)throw new SecurityException();
            long before=revision;
            one=stdout.read("o",0,a,budget,0);
            two=stderr.read("e",0,b,budget,0);
            if(!revoked&&one.optString("text").isEmpty()&&two.optString("text").isEmpty()&&
                ("running".equals(state)||"connecting".equals(state))&&until>System.nanoTime()){
                while(revision==before&&until>System.nanoTime())wait(Math.max(1,(until-System.nanoTime())/1000000));
                if(revoked)throw new SecurityException();
                one=stdout.read("o",0,a,budget,0);two=stderr.read("e",0,b,budget,0);
            }
        }
        JSONObject result=new JSONObject().put("job",job).put("host",host).put("state",state)
            .put("cursor",one.remove("cursor")+"|"+two.remove("cursor"))
            .put("stdout",one.remove("text")).put("stderr",two.remove("text"))
            .put("outRange",one).put("errRange",two);
        if(exit>=0)result.put("exitCode",exit);
        if("unknown".equals(state))result.put("message",
            "无法确认一次性命令的结果。请检查连接和主机的命令服务，或在持久终端核对状态。不要自动重试。");
        return result;
    }
}
