package com.ce.ide.ui.terminal;

import android.content.Context;
import com.ce.ide.ssh.Ssh;
import com.ce.ide.install.EnvInstaller;
import com.ce.ide.runtime.RuntimePaths;
import com.ce.ide.core.RootProtection;
import org.json.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicLong;
import java.io.*;

final class RemoteJob {
    private static final ConcurrentMap<String,RemoteJob> jobs=new ConcurrentHashMap<>();
    private final Transcript stdout=new Transcript(),stderr=new Transcript();
    private final String user,thread,project,host,command,environment,job=UUID.randomUUID().toString();
    private final boolean requestedRoot;
    private final long sequence;
    private final int tab;
    private final String instance,target;
    interface Interrupt { boolean send(); }
    private volatile Interrupt interrupt;
    private boolean stopping;
    private static final ScheduledExecutorService expiry=Executors.newSingleThreadScheduledExecutor(r->{
        Thread t=new Thread(r,"CeJobExpiry");t.setDaemon(true);return t;
    });
    private volatile String state="connecting";
    private volatile int exit=-1;
    private volatile boolean revoked;
    private volatile Process localProcess;
    private volatile Ssh.Stream sshStream;
    private long revision,startedAt,lastWaitRevision;
    // Keep the shared byte budget in arrival order across the two pipes.
    private final BitSet errorTail=new BitSet();
    private int firstErrors;
    private static final AtomicLong commandSequence=new AtomicLong();
    private RemoteJob(JSONObject source,JSONObject args)throws Exception {
        host=args.getString("host");
        command=args.optString("command","");
        requestedRoot=args.optBoolean("requestedRoot",false);
        environment="linux".equals(host)?"linux-sandbox":requestedRoot?"device-root":"device".equals(host)?"device":"ssh";
        tab=args.optInt("tab");
        instance=args.optString("instance");
        target=args.optString("target");
        sequence=tab>0?args.getLong("commandSequence"):command.isEmpty()?0:commandSequence.incrementAndGet();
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
    static boolean deviceBusy(){
        for(RemoteJob j:jobs.values())if(j.tab==0&&j.host.equals("device")&&j.live())return true;
        return false;
    }
    private boolean live(){return "connecting".equals(state)||"running".equals(state)||"stopping".equals(state);}
    private void discard(){
        synchronized(this){
            revoked=true;
            jobs.remove(job,this);
            stdout.clear();stderr.clear();signal();
        }
        if(live()&&tab==0)new Thread(()->{try{stop();}catch(IOException|JSONException ignored){}},"CeJobCleanup").start();
    }
    synchronized void markStart(){
        if(startedAt==0)startedAt=System.currentTimeMillis();
    }
    synchronized void started(Interrupt action){
        if(tab==0)markStart();
        interrupt=action;
        state="running";signal();
    }
    synchronized void finish(int code){
        if(!live())return;
        interrupt=null;
        exit=code;
        state=code<0?"unknown":stopping&&code!=0?"cancelled":"exited";
        signal();
        if(!revoked)expireLater(job);
    }
    private synchronized JSONObject stop()throws IOException,JSONException{
        if(!live()||stopping)return summary();
        if(tab>0){
            if(interrupt==null||!interrupt.send())throw new IOException("Tab unavailable");
        }else if(localProcess!=null){
            terminate(localProcess);
        }else if(sshStream!=null)sshStream.send(7,new byte[0]);
        stopping=true;state="stopping";signal();
        return summary();
    }
    private static void terminate(Process child){
        child.destroy();
        expiry.schedule(()->{if(child.isAlive())child.destroyForcibly();},2,TimeUnit.SECONDS);
    }
    synchronized void output(int event,byte[] data){
        if(revoked||!live())return;
        if(event!=1&&event!=2)return;
        long total=stdout.end()+stderr.end();
        int half=Transcript.HALF;
        if(event==2&&total<half)firstErrors+=Math.min(data.length,half-(int)total);
        if(data.length>=half)errorTail.set(0,half,event==2);
        else{
            int pos=(int)(total%half),size=Math.min(data.length,half-pos);
            errorTail.set(pos,pos+size,event==2);
            errorTail.set(0,data.length-size,event==2);
        }
        (event==1?stdout:stderr).appendJob(data);
        signal();
    }
    synchronized void signal(){revision++;notifyAll();}
    private void run(Context context,JSONObject request){
        synchronized(this){if(revoked||stopping){finish(130);return;}}
        if("device".equals(host)){runLocal(context);return;}
        int code=-1;
        try(Ssh.Stream s=Ssh.Stream.open(context,request)){
            synchronized(this){
                sshStream=s;
                if(stopping||revoked)s.send(7,new byte[0]);
            }
            for(;;){
                int event=s.next();
                if(event==4)synchronized(this){if(!stopping)started(null);}
                if(event==1||event==2)output(event,s.data);
                if(event==3){code=Integer.parseInt(s.value());break;}
            }
        }catch(Exception e){code=-1;}
        finally{finish(code);sshStream=null;}
    }
    private void runLocal(Context context){
        if(revoked)return;
        Process process=null;
        try{
            File prefix=EnvInstaller.prefix(context);
            File bash=new File(prefix,"bin/bash");
            boolean root=requestedRoot;
            if(root!=RootProtection.terminalEnabled(context)||RootProtection.busy())throw new SecurityException();
            java.util.List<String> argv=new java.util.ArrayList<>();
            if(root){
                File launcher=new File(new RuntimePaths(context).getBinDir(),"ce-root-shell");
                argv.add(launcher.getPath());argv.add("-c");argv.add(command);
            }else{
                argv.add(bash.getPath());argv.add("--noprofile");argv.add("--norc");argv.add("-c");argv.add(command);
            }
            ProcessBuilder builder=new ProcessBuilder(argv).directory(new File(project));
            java.util.Map<String,String> env=builder.environment();env.clear();
            env.put("TMPDIR",new File(prefix,"tmp").getPath());
            env.put("SSL_CERT_FILE",new RuntimePaths(context).getCertFile().getPath());
            env.put("ANDROID_ROOT","/system");env.put("ANDROID_DATA","/data");
            env.put("SHELL",bash.getPath());env.put("HOME",context.getFilesDir().getPath());
            env.put("PREFIX",prefix.getPath());env.put("PATH",new RuntimePaths(context).getBinDir()+":"+new File(prefix,"bin")+":/system/bin");
            env.put("LD_LIBRARY_PATH",new File(prefix,"lib").getPath());env.put("LANG","C.UTF-8");env.put("TERM","xterm-256color");
            synchronized(this){
                if(stopping||revoked){finish(130);return;}
                localProcess=process=builder.start();
                started(null);
            }
            process.getOutputStream().close();
            final Process child=process;
            Thread out=new Thread(()->readPipe(child.getInputStream(),1),"CeDeviceStdout");
            Thread err=new Thread(()->readPipe(child.getErrorStream(),2),"CeDeviceStderr");
            out.start();err.start();
            int code=process.waitFor();out.join(2000);err.join(2000);
            finish(code);
        }catch(Exception e){if(process!=null&&process.isAlive())terminate(process);finish(-1);}
        finally{localProcess=null;}
    }
    private void readPipe(InputStream input,int event){
        try(InputStream in=input){byte[] block=new byte[8192];int count;while(!revoked&&(count=in.read(block))!=-1)output(event,java.util.Arrays.copyOf(block,count));}
        catch(IOException ignored){}
    }
    // Retain only a job ID in the Android message queue, never output buffers.
    private static void expireLater(String id){
        expiry.schedule(()->{
            RemoteJob j=jobs.get(id);
            if(j!=null)j.discard();
        },1,TimeUnit.HOURS);
    }
    static JSONObject invoke(Context ctx,JSONObject req,JSONObject args)throws Exception{
        if("exec".equals(req.getString("verb"))){
            String command=args.getString("command");
            if(command.isEmpty()||command.indexOf('\0')>=0)throw new IllegalArgumentException();
            String host=args.getString("host");
            JSONObject request="device".equals(host)?req:Ssh.asAgent(new JSONObject().put("op","exec").put("command",command)
                .put("host",host).put("cwd",args.optString("cwd")),req);
            RemoteJob j=register(req,args);
            new Thread(()->j.run(ctx,request),"CeRemoteExec").start();
            return j.summary();
        }
        RemoteJob j=jobs.get(args.getString("job"));
        if(j==null||j.revoked||!j.user.equals(req.optString("owner"))||!j.thread.equals(req.optString("thread"))
            ||!j.project.equals(req.optString("cwd")))throw new SecurityException();
        if("cancel".equals(req.getString("verb")))return j.stop();
        if("status".equals(req.getString("verb"))){
            long until=System.nanoTime()+Math.min(5,args.optInt("seconds"))*1000000000L;
            synchronized(j){
                while(j.live()&&!j.revoked&&System.nanoTime()<until)
                    j.wait(Math.max(1,(until-System.nanoTime())/1000000));
                if(j.revoked)throw new SecurityException();
                return j.summary();
            }
        }
        JSONObject result=j.read(args,Transcript.OUTPUT_LIMIT);
        if(j.revoked)throw new SecurityException();
        return result;
    }
    synchronized JSONObject summary()throws JSONException{
        String commandState="exited".equals(state)?"completed":"connecting".equals(state)?"submitted":state;
        JSONObject result=new JSONObject().put("job",job).put("state",state).put("host",host)
            .put("environment",environment).put("mode",tab>0?"persistent":"one-shot").put("command",command)
            .put("commandSequence",sequence).put("commandState",commandState);
        if(startedAt>0)result.put("startedAt",startedAt);
        if(tab>0)result.put("tab",tab).put("instance",instance).put("target",target);
        if(exit>=0)result.put("exitCode",exit);
        return result;
    }
    private JSONObject read(JSONObject args,int budget)throws Exception{
        synchronized(this){
            boolean monitor=args.optBoolean("monitor");
            if(monitor||(!args.has("cursor")&&args.optString("keyword").isEmpty())){
                if(revoked)throw new SecurityException();
                long until=System.nanoTime()+Math.min(25,args.optInt("seconds"))*1000000000L;
                while(!monitor&&live()&&!revoked&&revision==lastWaitRevision&&until>System.nanoTime())
                    wait(Math.max(1,(until-System.nanoTime())/1000000));
                if(revoked)throw new SecurityException();
                if(!monitor)lastWaitRevision=revision;
                String stamp=Long.toString(revision);
                if(monitor&&stamp.equals(args.optString("cursor")))
                    return summary().put("unchanged",true).put("cursor",stamp);
                int lastErrors=errorTail.cardinality();
                JSONObject one=stdout.snapshot("o",Transcript.HALF-firstErrors,Transcript.HALF-lastErrors);
                JSONObject two=stderr.snapshot("e",firstErrors,lastErrors);
                JSONObject result=combine(summary(),one,two).put("snapshot",true);
                if(monitor)result.put("cursor",stamp);
                return result;
            }
        }
        String[] cursors=args.optString("cursor").split("\\|",-1);
        JSONObject a=new JSONObject(),b=new JSONObject();
        if(args.has("cursor")){
            if(cursors.length!=2)throw new SecurityException();
            a.put("cursor",cursors[0]);b.put("cursor",cursors[1]);
        }
        if(args.has("keyword")){a.put("keyword",args.getString("keyword"));b.put("keyword",args.getString("keyword"));}
        JSONObject one,two,status;
        long until=System.nanoTime()+Math.min(25,args.optInt("seconds"))*1000000000L;
        synchronized(this){
            if(revoked)throw new SecurityException();
            long before=revision;
            one=stdout.read("o",0,a,budget,0);
            two=stderr.read("e",0,b,budget-one.getString("text").getBytes(java.nio.charset.StandardCharsets.UTF_8).length,0);
            if(!revoked&&one.optString("text").isEmpty()&&two.optString("text").isEmpty()&&
                ("running".equals(state)||"connecting".equals(state))&&until>System.nanoTime()){
                while(revision==before&&until>System.nanoTime())wait(Math.max(1,(until-System.nanoTime())/1000000));
                if(revoked)throw new SecurityException();
                one=stdout.read("o",0,a,budget,0);two=stderr.read("e",0,b,budget-one.getString("text").getBytes(java.nio.charset.StandardCharsets.UTF_8).length,0);
            }
            status=summary();
        }
        return combine(status,one,two);
    }
    private JSONObject combine(JSONObject status,JSONObject one,JSONObject two)throws JSONException{
        JSONObject result=status
            .put("cursor",one.remove("cursor")+"|"+two.remove("cursor"))
            .put("stdout",one.remove("text")).put("stderr",two.remove("text"))
            .put("outRange",one).put("errRange",two);
        if("unknown".equals(result.optString("state")))result.put("message",
            "无法确认命令的结果。请检查连接和主机的命令服务，或在持久终端核对状态。不要自动重试。");
        return result;
    }
}
