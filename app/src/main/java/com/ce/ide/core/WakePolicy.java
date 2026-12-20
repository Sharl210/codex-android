package com.ce.ide.core;

final class WakePolicy {
    boolean manual,paused,auto,onlySsh,task,rootProtect;
    int remote;
    boolean ssh(){return !paused&&remote>0&&(auto||rootProtect);}
    boolean global(){return !paused&&(manual||auto&&!onlySsh);}
    boolean required(){return task||global()||ssh();}
    boolean exemption(){return rootProtect&&(task||remote>0&&!paused);}
    String action(boolean held){return paused?"resume":held&&(global()||ssh())?"pause":required()&&!held?"retry":"once";}
    String label(boolean held){
        switch(action(held)){
            case "resume":return "恢复保护";
            case "pause":return "暂停保护";
            case "retry":return "重试";
            default:return "本次开启";
        }
    }
    void apply(String action){
        switch(action){
            case "once":manual=true;paused=false;break;
            case "pause":manual=false;paused=true;break;
            case "resume":paused=false;break;
            case "retry":break;
        }
    }
    String describe(boolean held,long elapsed){
        if(required()&&!held)return "未持有唤醒锁 · 申请失败或已失效";
        if(paused)return held?"已暂停 · 任务仍在使用唤醒锁":"已暂停本次唤醒保护";
        if(!held)return (auto||rootProtect)?"唤醒锁待命":"唤醒锁未开启";
        String labels=(task?" · 任务":"")+(ssh()?" · SSH "+remote+" 个通道":"");
        if(global())labels+=manual?" · 手动":" · 核心";
        return "唤醒锁已持有"+labels+" · "+(elapsed/60000)+" 分钟";
    }
}
