package com.ce.ide.ui.terminal;

import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.UUID;
import java.util.function.Consumer;

final class PtyCommand {
    private final String token="ce"+UUID.randomUUID().toString().replace("-","");
    private final byte[] prefix;
    private final boolean multiplexed;
    private byte[] pending=new byte[0];
    final RemoteJob job;
    boolean capturing;
    volatile boolean done;
    PtyCommand(RemoteJob job){this(job,false);}
    PtyCommand(RemoteJob job,boolean multiplexed){
        this.job=job;
        this.multiplexed=multiplexed;
        prefix=((multiplexed?"\033]777;":"\036")+token+":").getBytes(StandardCharsets.US_ASCII);
    }

    String line(String command){
        String format=multiplexed?"printf '\\033]777;"+token+":%s\\007' ":"printf '\\036"+token+":%s\\037' ";
        return " "+format+"start; eval '"+command.replace("'","'\\''")+"'; "+format+"\"$?\"\r";
    }
    private void emit(byte[] data,int start,int end,Consumer<byte[]> display){
        if(start>=end)return;
        byte[] part=Arrays.copyOfRange(data,start,end);
        if(capturing&&!done)job.output(1,part);
        display.accept(part);
    }
    // PTY reads can split both the marker and the decimal exit code.
    synchronized void accept(byte[] chunk,Consumer<byte[]> display){
        byte[] data=chunk;
        if(pending.length!=0){
            data=Arrays.copyOf(pending,pending.length+chunk.length);
            System.arraycopy(chunk,0,data,pending.length,chunk.length);
            pending=new byte[0];
        }
        int start=0;
        for(int i=0;i<data.length&&!done;i++){
            if(data[i]!=prefix[0])continue;
            int n=1;
            while(n<prefix.length&&i+n<data.length&&data[i+n]==prefix[n])n++;
            if(n<prefix.length&&i+n<data.length)continue;
            int end=i+n;
            while(end<data.length&&data[end]!=(multiplexed?7:31)&&end-i<=prefix.length+5)end++;
            if(end-i>prefix.length+5)continue;
            if(end==data.length){
                emit(data,start,i,display);
                pending=Arrays.copyOfRange(data,i,end);
                return;
            }
            String status=new String(data,i+n,end-i-n,StandardCharsets.US_ASCII);
            if(!capturing&&status.equals("start")){
                emit(data,start,i,display);
                job.markStart();
                capturing=true;
            }else if(capturing&&status.matches("[0-9]{1,3}")){
                emit(data,start,i,display);
                done=true;job.finish(Integer.parseInt(status));
            }else continue;
            start=end+1;i=end;
        }
        emit(data,start,data.length,display);
    }
    synchronized void ended(int code){
        if(!done){done=true;job.finish(capturing?code:-1);}
    }
}
