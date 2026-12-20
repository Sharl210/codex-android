package com.ce.ide.ui.terminal;

import org.json.*;
import java.util.*;

final class Access {
    final Transcript log=new Transcript();
    static final class Grant {
        final String account,project,thread,key,title,nonce=UUID.randomUUID().toString();
        final long from;
        final boolean everyone;
        boolean recent;
        long last;
        Grant(JSONObject target,boolean group,long start)throws Exception{
            account=target.getString("owner");thread=target.getString("thread");
            project=target.has("project")?target.getString("project"):target.getString("cwd");
            if(account.isEmpty()||thread.isEmpty()||project.isEmpty())throw new SecurityException();
            everyone=target.optBoolean("everyone");
            key=account+"@"+(everyone?"all":group?"project:"+project:thread);
            title=group?project:target.optString("title",thread);
            from=start;
        }
        boolean family(JSONObject request){
            if(thread.equals(request.optString("thread")))return true;
            JSONArray parents=request.optJSONArray("parents");
            for(int i=0;parents!=null&&i<parents.length();i++)if(thread.equals(parents.optString(i)))return true;
            return false;
        }
        boolean match(JSONObject request){
            if(!account.equals(request.optString("owner")))return false;
            return everyone||project.equals(request.optString("cwd"))&&
                (key.equals(account+"@project:"+project)||family(request));
        }
    }
    final Map<String,Grant> grants=new LinkedHashMap<>();
    private Grant writer,paused;
    private long revision;
    private long privacyFloor;
    static final class Ticket {
        final Grant grant;
        final long rev;
        final String reader,actor;
        Ticket(Grant grant,long rev,String thread){
            this.grant=grant;this.rev=rev;this.actor=thread;this.reader=grant.nonce+"/"+thread;
        }
    }
    synchronized void grant(JSONObject target,boolean group,boolean control,boolean include)throws Exception{
        Grant g=new Grant(target,group,include?Math.max(privacyFloor,log.end()-8192):log.end());
        g.recent=include;
        Grant prior=grants.put(g.key,g);
        if(control||paused==prior)paused=null;
        if(prior!=null)log.revoke(prior.nonce+"/");
        if(control)writer=g;
        else if(writer==prior||writer!=null&&writer.account.equals(g.account)&&
            (writer.thread.equals(g.thread)||group&&writer.project.equals(g.project)))writer=null;
        revision++;log.signal();
    }
    synchronized void take(){if(writer!=null){paused=writer;writer=null;revision++;log.signal();}}
    synchronized boolean paused(){return paused!=null;}
    synchronized boolean controls(Grant g){return g==writer||g==paused;}
    synchronized boolean resume(){
        if(writer!=null||paused==null||grants.get(paused.key)!=paused)return false;
        writer=paused;paused=null;revision++;log.signal();return true;
    }
    synchronized void remove(String key){
        if(key==null){grants.clear();writer=paused=null;log.clear();privacyFloor=log.end();}
        else {
            Grant prior=grants.remove(key);
            if(prior==writer)writer=null;
            if(prior==paused)paused=null;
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
        if(g==null)for(Grant candidate:grants.values())if(candidate.match(request)){g=candidate;break;}
        if(write)g=writer;
        if(g==null||!g.match(request)||write&&!g.everyone&&!g.family(request))return null;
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
