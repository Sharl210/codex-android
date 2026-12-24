package com.ce.ide.ui.terminal;
import org.json.*;
import java.util.*;
import java.util.concurrent.*;
import static java.nio.charset.StandardCharsets.UTF_8;
public final class TerminalTest {
    static void ok(boolean b){if(!b)throw new AssertionError();}
    static JSONObject who(String thread)throws Exception{
        return new JSONObject().put("thread",thread).put("owner","test").put("cwd","/app");
    }
    static byte[] bytes(String text){return text.getBytes(UTF_8);}
    public static void main(String[] args)throws Exception{
        JSONObject a=who("A"),b=who("B"),empty=new JSONObject();
        Access control=new Access();
        control.grant(a,false,true,false);
        Access.Ticket watch=control.ticket(a,false),edit=control.ticket(a,true);
        long initial=control.handoff();
        ok(control.state().equals("manual")&&control.manualWritable(initial));
        control.claim(edit);
        ok(control.state().equals("ai")&&!control.manualWritable(initial)&&!control.manualWritable(control.handoff()));
        control.take();
        ok(control.heldFor(a)&&control.valid(watch,false)&&!control.valid(edit,true));
        ok(!control.heldFor(b)&&control.heldFor(who("C").put("parents",new JSONArray().put("A"))));
        ok(control.manualWritable(control.handoff())&&control.state().equals("user"));
        control.grant(a,false,true,true);
        Access restored=new Access();
        control.transferTo(restored);
        ok(!control.shared()&&restored.heldFor(a)&&restored.resume()&&restored.state().equals("ai"));
        ok(!restored.valid(edit,true)&&restored.ticket(b,true)==null);
        Access inherited=new Access();
        inherited.grant(a,false,true,false);
        ok(inherited.ticket(who("C").put("parents",new JSONArray().put("B").put("A")),true)!=null);
        ok(inherited.ticket(b,true)==null);
        inherited.grant(who("all").put("everyone",true),false,true,false);
        ok(inherited.ticket(who("D").put("cwd","/other"),true)!=null);
        ok(inherited.ticket(who("D").put("owner","other"),true)==null);
        Access.Ticket old=inherited.ticket(b,true);
        inherited.take();ok(inherited.ticket(b,true)==null);
        ok(inherited.resume()&&!inherited.valid(old,true)&&inherited.ticket(b,true)!=null);
        inherited.take();inherited.remove(null);ok(!inherited.resume());
        Access access=new Access();
        access.log.append(bytes("before"));
        access.grant(a,true,true,false);
        ok(access.ticket(a,true)!=null&&access.ticket(b,true)==null);
        ok(access.ticket(who("A").put("owner","other"),false)==null);
        ok(access.ticket(who("A").put("cwd","/other"),false)==null);
        Access.Ticket previous=access.ticket(a,true);
        access.grant(b,true,false,false);
        ok(!access.valid(previous,true)&&access.ticket(a,true)==null);
        access.grant(a,false,true,false);
        access.log.append(bytes("hello"));
        Access.Ticket a1=access.ticket(a,false),b1=access.ticket(b,false);
        ok(access.read(a1,empty,64,0).getString("text").equals("hello"));
        ok(access.read(a1,empty,64,0).getString("text").isEmpty());
        JSONObject prior=access.read(b1,empty,64,0);
        ok(prior.getString("text").equals("hello"));
        try{access.read(b1,new JSONObject().put("offset",0),64,0);throw new AssertionError();}
        catch(SecurityException expected){}
        CompletableFuture<Boolean> waiting=CompletableFuture.supplyAsync(()->{
            try{access.read(b1,empty,64,25);return false;}catch(Exception e){return e instanceof SecurityException;}
        });
        Thread.sleep(30);
        access.remove(b1.grant.key);
        ok(waiting.get(2,TimeUnit.SECONDS));
        access.grant(b,false,false,false);
        try{access.read(access.ticket(b,false),new JSONObject().put("cursor",prior.get("cursor")),64,0);throw new AssertionError();}
        catch(SecurityException expected){}
        access.take();ok(access.ticket(a,true)==null&&access.ticket(a,false)!=null);
        access.remove(null);ok(!access.shared()&&access.log.recent(8192).length==0);
        JSONObject resultQuery=who("A").put("verb","result");
        RemoteJob firstHost=RemoteJob.register(a,new JSONObject().put("host","alpha"));
        RemoteJob secondHost=RemoteJob.register(a,new JSONObject().put("host","beta"));
        JSONObject alpha=new JSONObject().put("job",firstHost.id()).put("seconds",10);
        JSONObject beta=new JSONObject().put("job",secondHost.id());
        firstHost.output(1,bytes("start"));
        secondHost.output(2,bytes("notice"));
        ok(RemoteJob.invoke(null,resultQuery,alpha).getString("stdout").equals("start"));
        try{RemoteJob.invoke(null,who("B").put("verb","result"),alpha);throw new AssertionError();}
        catch(SecurityException expected){}
        FutureTask<Boolean> pending=new FutureTask<>(()->{
            try{RemoteJob.invoke(null,resultQuery,alpha);return false;}
            catch(SecurityException expected){return true;}
        });
        Thread reader=new Thread(pending);
        reader.start();
        long deadline=System.nanoTime()+TimeUnit.SECONDS.toNanos(2);
        while(reader.getState()!=Thread.State.TIMED_WAITING&&System.nanoTime()<deadline)Thread.sleep(5);
        ok(reader.getState()==Thread.State.TIMED_WAITING);
        RemoteJob.revoke("alpha");
        ok(pending.get(2,TimeUnit.SECONDS));
        firstHost.output(1,bytes("late"));
        try{RemoteJob.invoke(null,resultQuery,alpha);throw new AssertionError();}
        catch(SecurityException expected){}
        ok(RemoteJob.invoke(null,resultQuery,beta).getString("stderr").equals("notice"));
        RemoteJob.revoke(null);
        try{RemoteJob.invoke(null,resultQuery,beta);throw new AssertionError();}
        catch(SecurityException expected){}
        System.out.println("PASS one-shot result isolation and revoke during wait");
        JSONObject params=new JSONObject().put("host","linux").put("tab",3).put("instance","tab-3")
            .put("commandSequence",1).put("command","x='hello'; cd /tmp; echo \"$x\"; false");
        RemoteJob tracked=RemoteJob.register(a,params);
        PtyCommand trackedCommand=new PtyCommand(tracked);
        RemoteJob follow=RemoteJob.register(a,params.put("commandSequence",2).put("command","echo \"$PWD:$x\""));
        PtyCommand second=new PtyCommand(follow);
        Process bash=new ProcessBuilder("/bin/bash","--noprofile","--norc").start();
        try(java.io.OutputStream in=bash.getOutputStream()){
            in.write(bytes((trackedCommand.line("x='hello'; cd /tmp; echo \"$x\"; false")+second.line("echo \"$PWD:$x\"")).replace('\r','\n')));
        }
        java.io.ByteArrayOutputStream screen=new java.io.ByteArrayOutputStream();
        for(byte ch:bash.getInputStream().readAllBytes()){
            (trackedCommand.done?second:trackedCommand).accept(new byte[]{ch},data->screen.write(data,0,data.length));
        }
        ok(bash.waitFor()==0&&trackedCommand.done&&second.done);
        ok(screen.toString("UTF-8").equals("hello\n/tmp:hello\n"));
        long start=tracked.summary().getLong("startedAt");
        ok(start>0&&follow.summary().getLong("startedAt")>=start);
        tracked.markStart();
        ok(tracked.summary().getLong("startedAt")==start);
        JSONObject trackedArgs=new JSONObject().put("job",tracked.id()).put("monitor",true);
        ok(RemoteJob.invoke(null,resultQuery,trackedArgs).getString("stdout").equals("hello\n"));
        trackedArgs.remove("monitor");
        JSONObject readResult=RemoteJob.invoke(null,resultQuery,trackedArgs);
        ok(readResult.getInt("exitCode")==1&&readResult.getString("stdout").equals("hello\n"));
        ok(follow.summary().getInt("commandSequence")==2&&follow.summary().getInt("exitCode")==0);
        System.out.println("PASS persistent shell state, split markers, exit codes and independent readers");
        Transcript longLog=new Transcript();
        for(int i=0;i<100000;i++)longLog.append(bytes(i==50000?"error: build\n":"ok\n"));
        JSONObject first=longLog.read("A",0,empty,2048,0);
        ok(first.getString("errorPreview").contains("error: build"));
        ok(first.getString("text").length()<2048&&first.getLong("omittedTo")>0);
        for(int i=0;i<3;i++)ok(longLog.read("A",0,empty,2048,0).getString("text").isEmpty());
        ok(longLog.read("A",0,new JSONObject().put("keyword","build"),1024,0).getBoolean("found"));
        longLog.append(new byte[600000]);
        ok(longLog.read("A",0,empty,1024,0).getInt("expiredBytes")>0);
        longLog.clear();
        ok(longLog.recent(8192).length==0);
        longLog.append(bytes("after"));
        ok(longLog.read("A",0,empty,32,0).getString("text").equals("after"));
        Transcript utf=new Transcript(11);
        byte[] code=bytes("🙂测");
        utf.append(Arrays.copyOfRange(code,0,3));
        ok(utf.read("A",0,empty,16,0).getString("text").isEmpty());
        utf.append(Arrays.copyOfRange(code,3,code.length));
        ok(utf.read("A",0,empty,0,0).getBoolean("budgetExhausted"));
        ok(utf.read("A",0,empty,5,0).getString("text").equals("🙂"));
        ok(utf.read("A",0,empty,4,0).getString("text").equals("测"));
        PrivatePrompt p=new PrivatePrompt();
        ok(!p.matches(bytes("build 123\nPass")));ok(p.matches(bytes("word: ")));
        ok(p.matches(bytes("\033[32m请输入验证码：\033[0m ")));
        ok(!p.matches(bytes("build successful\n$ ")));
        java.io.File dir=java.nio.file.Files.createTempDirectory("ce-history-").toFile();
        javax.crypto.KeyGenerator factory=javax.crypto.KeyGenerator.getInstance("AES");
        factory.init(256);
        javax.crypto.SecretKey key=factory.generateKey();
        Recording.put(key,dir,"1",bytes("ordinary output"));
        ok("ordinary output".equals(Recording.read(key,dir,"1")));
        java.nio.file.Files.delete(new java.io.File(dir,"1").toPath());
        java.nio.file.Files.delete(dir.toPath());
        System.out.println("PASS grants, takeover, waiting revocation, cursors, UTF-8, private prompts and 100000 lines");
    }
}
