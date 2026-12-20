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
