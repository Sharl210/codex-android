package com.ce.ssh;

import com.jcraft.jsch.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.*;

// A tmux display is a redraw stream. Only control mode carries the original PTY bytes.
final class PaneOutput implements AutoCloseable {
    private final ChannelExec control;
    private final CountDownLatch ready=new CountDownLatch(1);
    private volatile boolean closed;
    static String attach(String id)throws IOException{
        if(!id.matches("ce-[0-9a-f]{32}"))throw new IOException();
        return "exec tmux -C attach-session -f ignore-size,read-only -t '="+id+"' \\; "+
            "display-message -p -t '="+id+":' 'ce-pane #{pane_id}'";
    }
    static byte[] decode(byte[] line,int size,String pane){
        if(pane==null||!pane.matches("%[0-9]+"))return null;
        if(size<11||!new String(line,0,9,StandardCharsets.US_ASCII).equals("%output %"))return null;
        int i=9;
        while(i<size&&line[i]>='0'&&line[i]<='9')i++;
        if(i==9||i>=size||!pane.equals(new String(line,8,i-8,StandardCharsets.US_ASCII))||line[i++]!=' ')return null;
        int n=0;
        while(i<size){
            byte b=line[i++];
            if(b=='\\'&&i+2<size){
                int value=0;
                for(int j=0;j<3;j++){
                    int digit=line[i++]-'0';
                    if(digit<0||digit>7)return null;
                    value=(value<<3)+digit;
                }
                b=(byte)value;
            }
            line[n++]=b;
        }
        return java.util.Arrays.copyOf(line,n);
    }
    PaneOutput(Session ssh,String id,DataOutputStream out,ExecutorService pool,byte[] request)throws Exception{
        control=(ChannelExec)ssh.openChannel("exec");
        try{
            control.setCommand(attach(id));
            InputStream input=control.getInputStream();
            control.connect(8000);
            pool.execute(()->pump(input,out,request));
            if(!ready.await(8,TimeUnit.SECONDS)||closed)throw new IOException("tmux control unavailable");
        }catch(Exception e){close();throw e;}
    }
    private void pump(InputStream input,DataOutputStream out,byte[] request){
        String pane=null;
        boolean attached=false;
        try{
            ByteArrayOutputStream line=new ByteArrayOutputStream();
            byte[] block=new byte[8192];
            for(int count;!closed&&(count=input.read(block))!=-1;){
                for(int i=0;i<count;i++){
                    if(block[i]!='\n'){
                        if(line.size()>=4*1024*1024)throw new IOException("tmux control record too large");
                        line.write(block[i]);continue;
                    }
                    byte[] row=line.toByteArray();line.reset();
                    if(ready.getCount()>0){
                        String event=new String(row,StandardCharsets.US_ASCII);
                        if(event.startsWith("%session-changed "))attached=true;
                        if(event.matches("ce-pane %[0-9]+"))pane=event.substring(8);
                        if(attached&&pane!=null)ready.countDown();
                        continue;
                    }
                    byte[] bytes=decode(row,row.length,pane);
                    if(bytes!=null&&!closed)Broker.packet(out,8,bytes,0,bytes.length);
                }
            }
        }catch(IOException ignored){
            // The client reports an unconfirmed result if the monitor is lost.
        }finally{
            boolean lost=!closed;
            close();ready.countDown();
            if(lost)try{Broker.packet(out,9,request,0,request.length);}catch(IOException ignored){}
        }
    }
    public void close(){closed=true;control.disconnect();}
}
