package com.ce.ssh;

import com.jcraft.jsch.*;
import org.json.JSONObject;
import java.io.*;
import java.util.*;
import java.security.MessageDigest;
import java.nio.charset.StandardCharsets;

final class Connection implements AutoCloseable {
    private volatile Session session;
    private volatile boolean cancelled;
    interface Events {
        void status(String text);
        boolean confirm(String fingerprint);
    }
    private static final class Trust implements HostKeyRepository {
        final Events events;
        String expected;
        String problem;
        Trust(String expected,Events events){this.expected=expected;this.events=events;}
        @Override public int check(String host,byte[] key) {
            try{
                String shown=new HostKey(host,key).getType()+" SHA256:"+
                    Base64.getEncoder().withoutPadding().encodeToString(MessageDigest.getInstance("SHA-256").digest(key));
                if(expected.isEmpty()){
                    if(events==null||!events.confirm(shown)) {problem="请先在 SSH 管理中核对主机指纹";return NOT_INCLUDED;}
                    expected=shown;
                }
                if(!expected.equals(shown)){problem="服务器指纹已变化，已阻止登录\n原指纹 "+expected+"\n当前 "+shown;return CHANGED;}
                if(events!=null)events.status("主机指纹已核对，正在认证");
                return OK;
            }catch(Exception e){problem="无法核对服务器身份";return NOT_INCLUDED;}
        }
        @Override public void add(HostKey host,UserInfo info){}
        @Override public void remove(String host,String type){}
        @Override public void remove(String host,String type,byte[] key){}
        @Override public HostKey[] getHostKey(){return new HostKey[0];}
        @Override public HostKey[] getHostKey(String host,String type){return new HostKey[0];}
        @Override public String getKnownHostsRepositoryID(){return "Codex SSH";}
    }

    Session connect(JSONObject profile, Events events) throws Exception {
        JSch jsch=new JSch();
        boolean password=!profile.getBoolean("key");
        String secret=profile.getString("secret");
        if(secret.isEmpty())throw new IOException("请先配置登录方式");
        if(!password) {
            byte[] privateKey=secret.getBytes(StandardCharsets.UTF_8);
            byte[] pass=profile.optString("pass").getBytes(StandardCharsets.UTF_8);
            try{jsch.addIdentity("imported",privateKey,null,pass.length==0?null:pass);}
            catch(Exception e){throw new IOException("无法读取私钥，请检查格式和口令");}
            finally{Arrays.fill(privateKey,(byte)0);Arrays.fill(pass,(byte)0);}
        }
        Session next=jsch.getSession(profile.getString("user"),profile.getString("address"),profile.getInt("port"));
        session=next;
        Trust trust=new Trust(profile.optString("fingerprint"),events);
        next.setHostKeyRepository(trust);
        next.setConfig("StrictHostKeyChecking","yes");
        next.setConfig("PreferredAuthentications",password?"password":"publickey");
        next.setConfig("MaxAuthTries","1");
        next.setConfig("ForwardAgent","no");
        if(password)next.setPassword(secret.getBytes(StandardCharsets.UTF_8));
        next.setServerAliveInterval(20000);
        next.setServerAliveCountMax(3);
        if(events!=null)events.status("正在连接 "+profile.getString("address")+" · "+profile.getInt("port"));
        if(cancelled)throw new IOException("测试已取消");
        try {
            next.connect(15000);
            if(cancelled){next.disconnect();throw new IOException("测试已取消");}
            if(events!=null){
                profile.put("fingerprint",trust.expected);
                events.status("账号认证成功");
            }
            return next;
        }catch(JSchException e){
            next.disconnect();
            if(trust.problem!=null)throw new IOException(trust.problem);
            String message=String.valueOf(e.getMessage());
            throw new IOException(message.contains("Auth fail")||message.contains("USERAUTH")?"账号认证失败，请核对登录方式":
                message.contains("Algorithm negotiation")?"服务器与客户端支持的 SSH 算法不兼容":"网络连接或 SSH 协商失败，请检查地址、端口与网络");
        }
    }

    static String quote(String s) {return "'"+s.replace("'","'\"'\"'")+"'";}
    static String directory(String cwd)throws IOException{
        if(cwd.isEmpty())return "";
        if(!cwd.startsWith("/")||cwd.indexOf(0)>=0||cwd.contains("\n")||cwd.contains("\r"))throw new IOException("目录必须是绝对路径");
        return "cd "+quote(cwd)+" || exit 125\n";
    }
    static Channel terminal(Session s,String cwd,String command,int cols,int rows)throws Exception{
        if(command==null&&cwd.isEmpty()){
            ChannelShell c=(ChannelShell)s.openChannel("shell");
            c.setPtyType("xterm-256color",cols,rows,0,0);
            return c;
        }
        ChannelExec c=(ChannelExec)s.openChannel("exec");
        if(command==null){
            c.setPty(true);c.setPtyType("xterm-256color",cols,rows,0,0);
            c.setCommand(directory(cwd)+"if [ -n \"$SHELL\" ] && [ -x \"$SHELL\" ]; then exec \"$SHELL\" -i; fi; exec /bin/sh -i");
        }else{
            c.setPty(false);c.setCommand(directory(cwd)+command);
        }
        return c;
    }
    static void probe(Session session,Events events)throws Exception {
        for(String type:new String[]{"shell","exec","sftp"}){
            String label=type.equals("shell")?"交互终端":type.equals("exec")?"一次性命令":"SFTP 文件服务";
            if(!session.isConnected())throw new IOException("连接中断");
            Channel channel=null;
            try{
                channel=session.openChannel(type);
                if(channel instanceof ChannelExec)((ChannelExec)channel).setCommand("true");
                if(channel instanceof ChannelShell)((ChannelShell)channel).setPty(true);
                channel.connect(8000);
                if(channel instanceof ChannelExec){
                    long until=System.nanoTime()+8000000000L;
                    while(!channel.isClosed()&&System.nanoTime()<until) Thread.sleep(40);
                    if(channel.getExitStatus()!=0)throw new IOException();
                }
                if(channel instanceof ChannelSftp)((ChannelSftp)channel).pwd();
                events.status(label+"可用");
            }catch(Exception e){events.status(label+"不可用");}
            finally {if(channel!=null)channel.disconnect();}
        }
    }
    public void close(){cancelled=true;Session s=session;if(s!=null)s.disconnect();}
}
