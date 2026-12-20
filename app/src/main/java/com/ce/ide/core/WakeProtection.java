package com.ce.ide.core;

import android.app.Service;
import android.content.SharedPreferences;
import android.os.*;
import org.json.*;

public final class WakeProtection {
    private static final WakePolicy policy=new WakePolicy();
    private static final WakeLockHolder lock=new WakeLockHolder();
    private static final Handler main=new Handler(Looper.getMainLooper());
    private static Service service;
    private static long since,renew,total;
    private static String last="";
    private static final Runnable tick=WakeProtection::sync;

    static synchronized void begin(Service s) {
        service=s;total=0;last="";
        policy.manual=policy.task=policy.paused=false;
        sync();
    }
    static synchronized void stop() {
        main.removeCallbacks(tick);
        lock.release();service=null;since=renew=0;
        policy.manual=policy.task=policy.paused=false;
    }
    public static synchronized void remote(int delta) {
        policy.remote=Math.max(0,policy.remote+delta);
        sync();
        if(service!=null)TaskProtection.refresh(service);
    }
    static synchronized boolean demandTask(boolean active) {
        if(policy.task!=active){policy.task=active;sync();}
        return active&&lock.held();
    }
    static synchronized boolean held(){return lock.held();}
    static synchronized boolean exempt(){return service!=null&&policy.exemption();}
    public static synchronized void action(String action){
        if(service==null||action==null)return;
        policy.apply(action);
        sync();TaskProtection.refresh(service);
    }
    public static synchronized String label(){return policy.label(lock.held());}
    static synchronized String action(){return policy.action(lock.held());}
    static synchronized String status(){
        return policy.describe(lock.held(),since==0?0:SystemClock.elapsedRealtime()-since);
    }
    public static synchronized void describe(JSONObject data)throws JSONException{
        data.put("wakeStatus",status()).put("wakeLabel",label()).put("wakeAction",action())
            .put("wakeLast",last).put("wakeMinutes",(total+(since==0?0:SystemClock.elapsedRealtime()-since))/60000)
            .put("remoteChannels",policy.remote).put("wakeHeld",lock.held()).put("wakePaused",policy.paused);
    }
    static synchronized void sync(){
        if(service==null)return;
        main.removeCallbacks(tick);
        SharedPreferences prefs=BackgroundProtection.prefs(service);
        policy.auto=prefs.getBoolean("wake",false);
        policy.onlySsh=prefs.getBoolean("wakeSsh",false);
        policy.rootProtect=prefs.getBoolean("rootTasks",false);
        long now=SystemClock.elapsedRealtime();
        if(policy.required()){
            if(!lock.held()||now>=renew){
                if(!lock.held()&&since!=0){total+=now-since;since=0;last="系统已释放，正在重新申请";}
                lock.acquire(service);
                if(lock.held()){
                    if(since==0)since=now;
                    renew=now+5*60*60*1000L;
                }else last="系统未授予唤醒锁";
            }
            main.postDelayed(tick,60000);
        }else if(since!=0||lock.held()){
            lock.release();
            total+=since==0?0:now-since;
            since=renew=0;last=policy.paused?"本次保护已暂停":"相关任务或保护已结束";
        }
        BackgroundProtection.changed();
    }
}
