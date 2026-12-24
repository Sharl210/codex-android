package com.ce.ssh;
import java.io.*;
import java.nio.file.Files;
import java.util.UUID;
import org.json.JSONObject;
public final class SessionTest {
    static int run(String script,File dir)throws Exception{
        String socket=dir.getAbsolutePath()+"/ce-socket";
        String isolated=script.replace("exec tmux ","exec tmux -S "+socket+" -f /dev/null ");
        if(isolated.startsWith("tmux "))isolated="tmux -S "+socket+" "+isolated.substring(5);
        if(isolated.contains("display-message"))isolated=isolated.replace("exec tmux -S "+socket+" -f /dev/null capture-pane","exec tmux -S "+socket+" capture-pane");
        ProcessBuilder process=new ProcessBuilder("/bin/sh","-c",isolated).directory(dir);
        process.environment().put("TMUX_TMPDIR",dir.getAbsolutePath());
        process.environment().remove("TMUX");
        process.environment().put("HOME",dir.getAbsolutePath());
        return process.start().waitFor();
    }
    public static void main(String[] args)throws Exception{
        File dir=Files.createTempDirectory("ce-tmux-").toFile();
        String id="ce-"+UUID.randomUUID().toString().replace("-","");
        JSONObject a=new JSONObject().put("id","host").put("identity","account").put("thread","A");
        String stamp=Sessions.binding(a);
        if(stamp.equals(Sessions.binding(a.put("thread","B"))))throw new AssertionError();
        try{
            if(run(Sessions.prepare(id,false,dir.getAbsolutePath()),dir)!=0)throw new AssertionError("create");
            if(run(Sessions.prepare(id,true,""),dir)!=0)throw new AssertionError("reconnect");
            if(run(Sessions.inspect(id,0),dir)!=0)throw new AssertionError("read pane");
            String attach=PaneOutput.attach(id).replace("exec tmux ","tmux -S "+dir+"/ce-socket ");
            Process proc=new ProcessBuilder("/bin/sh","-c",attach).start();
            try{
                proc.onExit().completeOnTimeout(proc,6,java.util.concurrent.TimeUnit.SECONDS).thenRun(()->{if(proc.isAlive())proc.destroyForcibly();});
                BufferedReader input=proc.inputReader(java.nio.charset.StandardCharsets.ISO_8859_1);
                StringBuilder bytes=new StringBuilder();
                String pane=null;
                byte[] unrelated="%output %23 OTHER".getBytes(java.nio.charset.StandardCharsets.US_ASCII);
                if(PaneOutput.decode(unrelated,unrelated.length,"%2")!=null)throw new AssertionError("wrong pane");
                for(String line;(line=input.readLine())!=null;){
                    if(line.startsWith("ce-pane %"))pane=line.substring(8);
                    if(line.startsWith("%session-changed ")){
                        if(run("tmux send-keys -t '="+id+":' \"printf '\\033]777;token:start\\007HELLO\\033]777;token:17\\007'\" C-m",dir)!=0)throw new AssertionError();
                    }
                    byte[] row=line.getBytes(java.nio.charset.StandardCharsets.ISO_8859_1);
                    byte[] raw=PaneOutput.decode(row,row.length,pane);
                    if(raw!=null)bytes.append(new String(raw,java.nio.charset.StandardCharsets.ISO_8859_1));
                    if(bytes.indexOf("\033]777;token:17\007")>=0)break;
                }
                if(bytes.indexOf("\033]777;token:start\007HELLO\033]777;token:17\007")<0)throw new AssertionError("tmux marker "+bytes);
                System.out.println("PASS tmux original pane output and command boundaries");
            }finally{proc.destroyForcibly();}
            if(run("tmux rename-session -t '="+id+"' "+id+"x",dir)!=0)throw new AssertionError("rename");
            if(run(Sessions.prepare(id,true,""),dir)==0)throw new AssertionError("prefix accepted");
            try{Sessions.prepare("unknown",true,"");throw new AssertionError();}catch(SecurityException expected){}
            System.out.println("PASS tmux create, existing session, rejected prefix and changed thread");
        }finally{
            run("tmux kill-server",dir);
            new File(dir,"ce-socket").delete();
            dir.delete();
        }
    }
}
