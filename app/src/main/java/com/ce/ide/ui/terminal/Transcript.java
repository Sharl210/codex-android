package com.ce.ide.ui.terminal;

import org.json.JSONObject;
import java.nio.charset.StandardCharsets;
import java.util.*;

final class Transcript {
    static final int MAX=512*1024;
    static final int OUTPUT_LIMIT=80*1024;
    static final int HALF=OUTPUT_LIMIT/2;
    static final String OMISSION="\n…【终端输出合计超过返回上限 81920 字节（80 KB），已省略中间部分，首尾各保留 40960 字节（40 KB），按完整字符截取。无需重跑命令。】…\n";
    private byte[] opening;
    private byte[] ring;
    private final int capacity;
    private long end;
    private int count;
    private long generation;
    private final Map<String,Reader> readers=new HashMap<>();
    static final class Reader {
        final String key=UUID.randomUUID().toString();
        final long start;
        long next;
        Reader(long start){next=this.start=start;}
    }
    Transcript(){this(MAX);}
    Transcript(int size){capacity=size;ring=new byte[Math.min(size,1024)];}
    private void grow(int length){
        if(length<=ring.length||ring.length==capacity)return;
        int size=Math.min(capacity,Math.max(ring.length*2,length));
        byte[] next=new byte[size];
        for(long i=end-count;i<end;i++)next[(int)(i%size)]=at(i);
        ring=next;
    }
    synchronized byte[] recent(int size){
        long start=move(end-Math.min(size,count));
        return slice(start,end).getBytes(StandardCharsets.UTF_8);
    }
    synchronized long end(){return end;}
    synchronized void clear(){
        readers.clear();generation++;count=0;
        if(opening!=null){Arrays.fill(opening,(byte)0);opening=null;}
        Arrays.fill(ring,(byte)0);
        if(ring.length>1024)ring=new byte[1024];
        notifyAll();
    }
    // Only job logs need the original prefix after ring rollover.
    synchronized void appendJob(byte[] data){
        if(opening==null&&end+data.length>capacity){
            opening=new byte[HALF+1];
            int saved=(int)Math.min(opening.length,end);
            System.arraycopy(ring,0,opening,0,saved);
            if(saved<opening.length)System.arraycopy(data,0,opening,saved,opening.length-saved);
        }
        append(data);
    }
    synchronized void append(byte[] data){
        grow(count+data.length);
        long first=end;end+=data.length;
        int length=Math.min(ring.length,data.length);
        int pos=(int)((end-length)%ring.length);
        int a=Math.min(length,ring.length-pos);
        System.arraycopy(data,data.length-length,ring,pos,a);
        System.arraycopy(data,data.length-length+a,ring,0,length-a);
        count=(int)Math.min(ring.length,count+end-first);notifyAll();
    }
    synchronized void signal(){generation++;notifyAll();}
    synchronized void revoke(String prefix){readers.keySet().removeIf(k->k.startsWith(prefix));signal();}
    private byte at(long offset){return ring[(int)(offset%ring.length)];}
    private long move(long position){
        while(position<end&&(at(position)&0xc0)==0x80)position++;
        return position;
    }
    private String slice(long from,long to){
        int pos=(int)(from%ring.length),len=(int)(to-from);
        byte[] data=new byte[len];
        int a=Math.min(len,ring.length-pos);
        System.arraycopy(ring,pos,data,0,a);System.arraycopy(ring,0,data,a,len-a);
        return new String(data,StandardCharsets.UTF_8);
    }
    private long completeEnd(long begin,long finish){
        if(finish<end){
            while(finish>begin&&(at(finish)&0xc0)==0x80)finish--;
        }else if(finish>begin){
            long lead=end-1;
            while(lead>begin&&(at(lead)&0xc0)==0x80)lead--;
            int b=at(lead)&255;
            if(end-lead<(b>=240?4:b>=224?3:b>=192?2:1))finish=lead;
        }
        return finish;
    }
    synchronized JSONObject snapshot(String id,int first,int last)throws Exception{
        Reader reader=readers.computeIfAbsent(id,k->new Reader(0));
        JSONObject result=new JSONObject().put("offset",0).put("end",end).put("more",false);
        long finish=completeEnd(Math.max(0,end-count),end);
        String text;
        if(end<=first+last)text=slice(0,finish);
        else{
            while(first>0&&((opening!=null?opening[first]:at(first))&0xc0)==0x80)first--;
            long tail=Math.min(finish,move(end-last));
            String head=opening==null?slice(0,first):new String(opening,0,first,StandardCharsets.UTF_8);
            text=head+OMISSION+slice(tail,finish);
            result.put("omittedFrom",first).put("omittedTo",tail);
        }
        return result.put("text",text).put("cursor",reader.key+":"+finish);
    }
    synchronized JSONObject read(String id,long start,JSONObject args,int budget,int seconds)throws Exception {
        if(start<0||start>end)throw new SecurityException();
        Reader r=readers.get(id);
        if(r==null||r.start!=start){r=new Reader(start);readers.put(id,r);}
        long from=r.next;
        if(args.has("cursor")){
            String[] v=args.getString("cursor").split(":",-1);
            if(v.length!=2||!v[0].equals(r.key))throw new SecurityException();
            from=Long.parseLong(v[1]);
        }else if(args.has("offset"))from=args.getLong("offset");
        if(from<start||from>end)throw new SecurityException();
        if(budget<4)return new JSONObject().put("text","").put("offset",from).put("cursor",r.key+":"+from)
            .put("remainingBytes",end-from).put("more",from<end).put("end",end).put("budgetExhausted",true);
        long deadline=System.nanoTime()+seconds*1000000000L,stamp=generation;
        while(from==end&&generation==stamp&&deadline>System.nanoTime()){
            wait(Math.max(1,(deadline-System.nanoTime())/1000000));
        }
        if(readers.get(id)!=r)throw new SecurityException();
        long head=Math.max(start,end-count);
        long begin=move(Math.max(head,from));
        String keyword=args.optString("keyword");
        JSONObject result=new JSONObject();
        if(from<head)result.put("expiredBytes",head-from);
        if(!keyword.isEmpty()){
            long scan=args.has("cursor")||args.has("offset")?begin:move(head);
            String all=slice(scan,end);
            int n=all.indexOf(keyword);
            result.put("found",n>=0);
            begin=n<0?end:move(scan+all.substring(0,Math.max(0,n-120)).getBytes(StandardCharsets.UTF_8).length);
        }else if(!args.has("cursor")&&!args.has("offset")&&budget>=8&&end-begin>budget){
            long headEnd=completeEnd(begin,begin+budget/2);
            long tail=move(end-budget/2);
            long finish=completeEnd(tail,end);
            r.next=finish;
            return result.put("text",slice(begin,headEnd)+(budget==OUTPUT_LIMIT?OMISSION:"\n…\n")+slice(tail,finish))
                .put("omittedFrom",headEnd).put("omittedTo",tail).put("offset",begin)
                .put("cursor",r.key+":"+finish).put("more",finish<end).put("end",end);
        }
        long finish=completeEnd(begin,Math.min(end,begin+budget));
        if(keyword.isEmpty()&&!args.has("offset"))r.next=Math.max(r.next,finish);
        return result.put("text",slice(begin,finish)).put("offset",begin).put("cursor",r.key+":"+finish)
                .put("more",finish<end).put("end",end);
    }
}
