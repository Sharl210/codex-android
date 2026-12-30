package com.ce.ssh;
import com.jcraft.jsch.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import org.json.*;

public class ConnectionTest {
    static void ok(boolean b){if(!b)throw new AssertionError();}
    static JSONObject op(ChannelSftp c,String action,String path,String...values)throws Exception{
        JSONObject req=new JSONObject().put("op",action).put("path",path);
        for(int i=0;i<values.length;i+=2)req.put(values[i],values[i+1]);
        return RemoteFiles.call(c,new JSONObject(),req,null,null);
    }
    public static void main(String[] args)throws Exception{
        final BufferedReader input=new BufferedReader(new InputStreamReader(System.in));
        JSONObject profile=new JSONObject(input.readLine());
        JSONObject req=new JSONObject().put("ai",true).put("owner","owner").put("thread","A");
        profile.put("scope","thread").put("owner","owner").put("thread","A").put("enabled",true);
        ok(!Hosts.allowed(profile,req));
        ArrayList<String> stages=new ArrayList<>();
        Connection.Events events=new Connection.Events(){
            public void status(String s){stages.add(s);}
            public boolean confirm(String f){return f.equals(profile.optString("expected"));}
        };
        try(Connection conn=new Connection()){
            Session ssh=conn.connect(profile,events);
            ok(Hosts.allowed(profile,req));ok(!Hosts.allowed(profile,req.put("thread","B")));
            ok(!Hosts.allowed(profile,req.put("thread","A").put("owner","other")));
            Connection.probe(ssh,events);
            ok(stages.contains("交互终端可用"));ok(stages.contains("一次性命令可用"));ok(stages.contains("SFTP 文件服务可用"));
            ChannelExec job=(ChannelExec)Connection.terminal(ssh,"","test-output",80,24);
            ByteArrayOutputStream stdout=new ByteArrayOutputStream(),stderr=new ByteArrayOutputStream();
            job.setOutputStream(stdout);job.setErrStream(stderr);
            job.connect(5000);
            for(int n=0;!job.isClosed()&&n<100;n++)Thread.sleep(30);
            ok(job.getExitStatus()==17&&"ordinary".equals(stdout.toString())&&"diagnostic".equals(stderr.toString()));
            job.disconnect();
            ChannelSftp c=(ChannelSftp)ssh.openChannel("sftp");
            c.connect(5000);
            JSONObject stat=op(c,"stat","/same.txt");
            ok("file".equals(stat.getString("type"))&&"same.txt".equals(stat.getString("path")));
            ok("directory".equals(op(c,"stat","/").getString("type")));
            JSONObject file=op(c,"file","/same.txt");
            ok(file.getString("text").equals(profile.getString("fixture")));
            op(c,"mkdir","/example");
            op(c,"create","/example/demo","text","a\nb");
            op(c,"copy","/example/demo","dest","/example/second");
            op(c,"rename","/example/second","dest","/example/moved");
            JSONObject listing=op(c,"files","/example");
            ok(listing.getJSONArray("entries").length()==2);
            ok(listing.getJSONArray("entries").getJSONObject(0).has("mtimeMs"));
            ok((c.lstat("/example").getPermissions()&0777)==0700);
            for(ChannelSftp.LsEntry entry:c.ls("/example"))if(!entry.getFilename().startsWith("."))
                RemoteFiles.call(c,new JSONObject(),new JSONObject().put("op","remove").put("path","/example/"+entry.getFilename()).put("folder",false),null,null);
            RemoteFiles.call(c,new JSONObject(),new JSONObject().put("op","remove").put("path","/example").put("folder",true),null,null);
            op(c,"save","/same.txt","text","changed","revision",file.getString("revision"));
            try{op(c,"save","/same.txt","text","bad","revision",file.getString("revision"));throw new AssertionError();}
            catch(IOException expected){ok(expected.getMessage().equals("文件版本冲突"));}
            ok(op(c,"file","/same.txt").getString("text").equals("changed"));
            c.disconnect();
        }
        try(Connection conn=new Connection()){
            conn.connect(profile,null);
        }
        profile.put("fingerprint","different");
        try(Connection conn=new Connection()){
            conn.connect(profile,null);throw new AssertionError();
        }catch(IOException expected){ok(expected.getMessage().contains("指纹已变化"));}
        System.out.println("PASS host trust, scope, PTY, exec stdout/stderr/17, SFTP, stale save & changed key");
    }
}
