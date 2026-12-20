package com.ce.ide.ui.terminal;

import org.json.*;
import java.util.*;

final class Access {
    final Transcript log=new Transcript();
    static final class Grant {
        final String account,project,thread,key,title,nonce=UUID.randomUUID().toString();
        final long from;
        long last;
        Grant(JSONObject target,boolean group,long start)throws Exception{
            account=target.getString("owner");thread=target.getString("thread");
            project=target.has("project")?target.getString("project"):target.getString("cwd");
            if(account.isEmpty()||thread.isEmpty()||project.isEmpty())throw new SecurityException();
            key=account+"@"+(group?"project:"+project:thread);
            title=group?project:target.optString("title",thread);
            from=start;
        }
        boolean match(JSONObject request){
            return account.equals(request.optString("owner"))&&project.equals(request.optString("cwd"))
                &&(key.equals(account+"@project:"+project)||thread.equals(request.optString("thread")));
        }
    }
    final Map<String,Grant> grants=new LinkedHashMap<>();
    private Grant writer;
    private long revision;
    private long privacyFloor;
    static final class Ticket {
        final Grant grant;
        final long rev;
        final String reader;
        Ticket(Grant grant,long rev,String thread){
            this.grant=grant;this.rev=rev;this.reader=grant.nonce+"/"+thread;
        }
    }
    synchronized void grant(JSONObject target,boolean group,boolean control,boolean include)throws Exception{
        Grant g=new Grant(target,group,include?Math.max(privacyFloor,log.end()-8192):log.end());
        Grant prior=grants.put(g.key,g);
        if(prior!=null)log.revoke(prior.nonce+"/");
        if(control)writer=g;
        else if(writer==prior||writer!=null&&writer.account.equals(g.account)&&
            (writer.thread.equals(g.thread)||group&&writer.project.equals(g.project)))writer=null;
        revision++;log.signal();
    }
    synchronized void take(){if(writer!=null){writer=null;revision++;log.signal();}}
    synchronized void remove(String key){
        if(key==null){grants.clear();writer=null;log.clear();privacyFloor=log.end();}
        else {
            Grant prior=grants.remove(key);
            if(prior==writer)writer=null;
            if(prior!=null)log.revoke(prior.nonce+"/");
        }
        revision++;log.signal();
    }
    synchronized List<Grant> snapshot(){return new ArrayList<>(grants.values());}
    synchronized boolean shared(){return !grants.isEmpty();}
    synchronized String writer(){return writer==null?"":writer.thread;}
    synchronized Ticket ticket(JSONObject request,boolean write){
        String thread=request.optString("thread"),owner=request.optString("owner");
        Grant g=grants.get(owner+"@"+thread);
        if(g==null)g=grants.get(owner+"@project:"+request.optString("cwd"));
        if(write)g=writer;
        if(g==null||!g.match(request)||write&&!thread.equals(g.thread))return null;
        g.last=System.currentTimeMillis();
        return new Ticket(g,revision,thread);
    }
    synchronized boolean valid(Ticket t,boolean write){
        return t!=null&&t.rev==revision&&grants.get(t.grant.key)==t.grant&&(!write||t.grant==writer);
    }
    JSONObject read(Ticket t,JSONObject args,int budget,int seconds)throws Exception{
        if(!valid(t,false))throw new SecurityException();
        JSONObject result=log.read(t.reader,t.grant.from,args,budget,seconds);
        if(!valid(t,false))throw new SecurityException();
        return result;
    }
}
