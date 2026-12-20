package com.ce.ssh;

import android.content.Context;
import android.content.SharedPreferences;
import com.jcraft.jsch.*;
import java.io.*;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import org.json.*;

final class Sessions {
    private static final Set<String> live=ConcurrentHashMap.newKeySet();
    private static final String PREFS="ce-ssh-resume-v1";
    private static SharedPreferences prefs(Context c){return c.getSharedPreferences(PREFS,0);}
    static String binding(JSONObject p){
        return new JSONArray().put(p.optString("id")).put(p.optString("identity")).put(p.optString("scope"))
            .put(p.optString("owner")).put(p.optString("thread")).put(p.optString("project")).toString();
    }
    static JSONArray available(Context c,JSONObject p)throws Exception{
        JSONArray rows=new JSONArray();
        if(!p.optBoolean("tmux"))return rows;
        for(Map.Entry<String,?> record:prefs(c).getAll().entrySet()){
            String name=record.getKey();
            if(live.contains(name))continue;
            JSONObject item=new JSONObject(String.valueOf(record.getValue()));
            if(binding(p).equals(item.optString("binding")))rows.put(new JSONObject()
                .put("session",name).put("time",item.optLong("time")).put("cwd",item.optString("cwd")));
        }
        return rows;
    }
    static void invalidate(Context c,String host){
        SharedPreferences.Editor change=prefs(c).edit();
        for(Map.Entry<String,?> e:prefs(c).getAll().entrySet()){
            try{
                if(host.equals(new JSONObject(String.valueOf(e.getValue())).getString("host")))change.remove(e.getKey());
            }catch(JSONException ignored){}
        }
        change.apply();
    }
    static String prepare(String session,boolean resume,String cwd)throws Exception{
        if(!session.matches("ce-[0-9a-f]{32}"))throw new SecurityException();
        String cmd="command -v tmux >/dev/null 2>&1 || exit 127\n";
        if(!resume)return Connection.directory(cwd)+cmd+"exec tmux new-session -d -s "+session;
        return cmd+"exec tmux has-session -t '="+session+"'";
    }
    static void start(Context context,Session ssh,JSONObject p,JSONObject req,String cwd,String session)throws Exception{
        boolean resume=req.optBoolean("resume");
        String script=prepare(session,resume,cwd);
        SharedPreferences saved=prefs(context);
        if(!p.optBoolean("tmux")||req.optBoolean("ai")&&resume)throw new SecurityException();
        if(resume){
            String record=saved.getString(session,null);
            if(record==null||!binding(p).equals(new JSONObject(record).optString("binding")))throw new SecurityException();
        }else if(saved.contains(session))throw new SecurityException();
        if(!live.add(session))throw new IOException("此会话已打开");
        try {
            ChannelExec op=(ChannelExec)ssh.openChannel("exec");
            try{
                op.setCommand(script);
                op.connect(10000);
                op.getOutputStream().close();
                long until=System.nanoTime()+12000000000L;
                while(!op.isClosed()&&System.nanoTime()<until)Thread.sleep(40);
                int status=op.getExitStatus();
                if(status==127)throw new IOException("服务器未提供 tmux，可在 SSH 管理关闭会话保持");
                if(status==125)throw new IOException("远程目录不可用");
                if(status!=0)throw new IOException(resume?"原 tmux 会话不可用，请核对远程任务":"无法创建远程 tmux 会话");
            }finally{op.disconnect();}
            JSONObject receipt=new JSONObject().put("host",p.getString("id")).put("binding",binding(p))
                .put("time",System.currentTimeMillis()).put("cwd",cwd);
            if(!saved.edit().putString(session,receipt.toString()).commit())throw new IOException("无法登记恢复信息");
        }catch(Exception e){live.remove(session);throw e;}
    }
    static void release(String session){live.remove(session);}
    static Channel attach(Session ssh,String session,int cols,int rows)throws Exception{
        ChannelExec link=(ChannelExec)ssh.openChannel("exec");
        link.setPty(true);link.setPtyType("xterm-256color",cols,rows,0,0);
        link.setCommand("exec tmux attach-session -t '="+session+"'");
        return link;
    }
}
