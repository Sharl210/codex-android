package com.ce.ide.core;
public class WakePolicyTest {
    static void ok(boolean b){if(!b)throw new AssertionError();}
    public static void main(String[] args){
        WakePolicy p=new WakePolicy();
        ok(!p.required());p.remote=1;ok(!p.required());
        p.auto=p.onlySsh=true;
        for(p.remote=4;p.remote>0;--p.remote)ok(p.required());
        ok(!p.required());p.remote=1;
        p.rootProtect=true;ok(p.exemption());p.apply("pause");
        ok(!p.required()&&!p.exemption());p.remote=2;
        ok(!p.required());p.task=true;ok(p.required()&&p.exemption());
        ok(p.describe(true,0).contains("任务仍在"));
        p.task=false;ok(!p.required());p.apply("resume");ok(p.required());
        p.remote=0;ok(!p.required());p.onlySsh=false;ok(p.required());
        ok("retry".equals(p.action(false)));p.apply("pause");ok(!p.required());
        p.auto=false;p.apply("once");ok(p.required()&&!p.exemption());
        p.apply("pause");p.apply("resume");ok(!p.required());
        System.out.println("PASS SSH-only, global, task overlap, manual, pause/resume and failure states");
    }
}
