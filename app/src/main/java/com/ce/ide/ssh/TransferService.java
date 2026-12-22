package com.ce.ide.ssh;

import android.app.*;
import android.content.*;
import android.os.*;
import android.view.*;
import android.widget.*;
import com.ce.ide.theme.AppDialogs;
import com.ce.ide.ui.MainActivity;
import org.json.*;
import java.util.*;
import java.util.concurrent.Executors;
import java.util.concurrent.ExecutorService;
import java.io.IOException;

/** One process-wide FIFO. No Activity, picker callback or WebView is owned by a running job. */
public final class TransferService extends Service {
    private static final String CHANNEL="ce-transfers", OPEN="com.ce.ide.TRANSFER_PROGRESS";
    private static final int NOTICE=4715;
    private static final Handler main=new Handler(Looper.getMainLooper());
    private static final ExecutorService worker=Executors.newSingleThreadExecutor();
    private static final Deque<JSONObject> jobs=new ArrayDeque<>();
    private static TransferQueue journal;
    private static TransferJob active;
    private static TransferService instance;
    private static volatile boolean recovery,discarding;
    private static MainActivity screen;
    private static AlertDialog dialog,question;
    private static TextView message;
    private static ProgressBar bar;
    private static boolean visible,list,deferred;
    private static String shownId="";
    private static synchronized void load(Context context)throws JSONException{
        if(journal!=null)return;
        TransferQueue db=new TransferQueue(context.getApplicationContext());
        jobs.addAll(db.remaining());
        recovery=!jobs.isEmpty();
        journal=db;
    }
    private static boolean resetting;
    public static synchronized void beginReset(Context context)throws Exception{
        load(context);
        for(JSONObject job:jobs)if("linux".equals(job.optString("host")))
            throw new IOException("请先完成或取消沙盒传输");
        if(resetting)throw new IOException("正在重置沙盒");
        resetting=true;
    }
    public static synchronized void endReset(){resetting=false;}
    static synchronized JSONObject enqueue(Context c,JSONObject req)throws Exception{
        if(resetting&&"linux".equals(req.optString("host")))throw new IOException("正在重置沙盒");
        Context app=c.getApplicationContext();
        load(app);
        if(recovery||discarding)throw new IOException("请先处理上次未完成的传输");
        String id=UUID.randomUUID().toString();
        req.put("id",id);
        journal.append(req);
        jobs.addLast(req);
        main.post(()->{
            if(!req.optBoolean("silent")&&current()==req){visible=true;list=false;}
            if(instance==null)start(app);
            else{instance.advance();render();}
        });
        return new JSONObject().put("queued",true).put("id",id);
    }
    static synchronized JSONObject status(Context c,String id,String scope)throws Exception{
        load(c);
        JSONObject result=journal.status(id,scope);
        if(active!=null&&id.equals(active.id))result.put("bytes",active.bytes).put("progress",active.value);
        if(recovery&&Arrays.asList("running","queued").contains(result.optString("state")))result.put("state","awaiting_user");
        return result;
    }
    private static synchronized JSONObject current(){return jobs.peekFirst();}
    private static synchronized List<JSONObject> snapshot(){return new ArrayList<>(jobs);}
    private static void start(Context app){
        try{app.startForegroundService(new Intent(app,TransferService.class));}
        catch(RuntimeException error){
            android.util.Log.w("CeTransfers","Could not start transfer service",error);
            synchronized(TransferService.class){recovery=true;}
            render();
        }
    }
    public static void attach(MainActivity host,Intent intent){
        if(screen!=null&&screen!=host)detach(screen);
        screen=host;
        if(intent!=null&&OPEN.equals(intent.getAction())){
            intent.setAction(null);deferred=false;visible=true;list=false;
        }
        try{load(host);}
        catch(Exception e){Ssh.toast(host,"无法读取传输队列，未更改任务");return;}
        if(recovery&&autoClean(current())&&active==null&&instance==null)start(host.getApplicationContext());
        render();
    }
    public static void detach(MainActivity host){
        if(screen!=host)return;
        dismiss();
        if(question!=null)question.dismiss();
        question=null;screen=null;
    }
    public static void showList(){
        if(current()==null){if(screen!=null)Ssh.toast(screen,"没有进行中的传输");return;}
        deferred=false;visible=true;list=true;dismiss();render();
    }
    private static void dismiss(){
        if(dialog!=null)dialog.dismiss();
        dialog=null;message=null;bar=null;shownId="";
    }
    private static void decide(boolean resume){
        question=null;
        synchronized(TransferService.class){
            if(!resume)journal.discard();
            for(JSONObject r:jobs){
                r.remove("retryCleanup");
                if(!resume&&!r.has("cleanupOnly"))putCleanup(r,"discarding");
            }
            recovery=false;
        }
        visible=!resume||current()!=null&&!current().optBoolean("silent");
        if(instance!=null)instance.advance();else start(screen.getApplicationContext());
    }
    private static void putCleanup(JSONObject req,String state){
        try{req.put("cleanupOnly",state);}catch(JSONException e){throw new IllegalStateException(e);}
    }
    private static synchronized void stopJob(String id,boolean all){
        if(active==null||!active.id.equals(id)||!active.stop(all))return;
        if(all){
            discarding=true;
            for(JSONObject r:jobs)if(r!=current())putCleanup(r,"interrupting");
        }
        progress(active);
    }
    private static boolean autoClean(JSONObject r){
        return r!=null&&r.has("cleanupOnly")&&!r.optBoolean("retryCleanup");
    }
    private static void confirmStop(MainActivity a,String id){
        if(active==null||!active.id.equals(id)||!active.canStop()||question!=null)return;
        question=AppDialogs.builder(a).setTitle("中断全部传输？")
            .setMessage("停止当前任务并移除后续 "+(snapshot().size()-1)+" 个任务。已完成的文件和源文件会保留。")
            .setNegativeButton("返回",null)
            .setPositiveButton("中断任务",(d,w)->stopJob(id,true)).create();
        question.setOnDismissListener(d->{if(question==d)question=null;});
        question.show();
    }
    private static String label(JSONObject job){
        return job.optString("origin","文件浏览器")+" · "+("upload".equals(job.optString("op"))?"导入":"导出");
    }
    private static String file(JSONObject job){
        return job.optString("device",job.optString("path"));
    }
    private static Button action(Context context,String name,Runnable click){
        Button b=new Button(context,null,android.R.attr.borderlessButtonStyle);
        b.setText(name);b.setTextColor(0xff3184ee);b.setTextSize(14);
        b.setMinimumWidth(0);b.setMinWidth(0);b.setOnClickListener(v->click.run());return b;
    }
    private static void background(){visible=false;list=false;dismiss();}
    private static void render(){
        JSONObject r=current();
        if(r==null){background();return;}
        MainActivity a=screen;
        if(a==null||a.isFinishing()||a.isDestroyed())return;
        if(recovery&&!autoClean(r)){
            if(deferred)return;
            if(question==null){
                if(r.optBoolean("retryCleanup")){
                    dismiss();
                    question=AppDialogs.builder(a).setTitle("临时文件尚未清理")
                        .setMessage(file(r)+"\n请检查连接与目录权限。重试只会清理临时文件。")
                        .setCancelable(false).setNegativeButton("稍后处理",(d,w)->{question=null;deferred=true;background();})
                        .setPositiveButton("重试清理",(d,w)->{
                            question=null;r.remove("retryCleanup");start(a.getApplicationContext());
                        }).show();
                    return;
                }
                dismiss();
                question=AppDialogs.builder(a).setTitle("继续上次的传输？")
                    .setMessage("还有 "+snapshot().size()+" 个任务。未完成的任务将从头传输，已完成的文件会保留。")
                    .setCancelable(false).setNegativeButton("丢弃",(d,w)->decide(false))
                    .setPositiveButton("继续",(d,w)->decide(true)).show();
            }
            return;
        }
        if(!visible){dismiss();return;}
        String id=r.optString("id");
        if(!id.equals(shownId))dismiss();
        if(dialog==null){
            shownId=id;
            AlertDialog.Builder builder=AppDialogs.builder(a).setCancelable(false);
            Context ctx=builder.getContext();
            int dp=Math.round(ctx.getResources().getDisplayMetrics().density*16);
            LinearLayout layout=new LinearLayout(ctx);layout.setOrientation(LinearLayout.VERTICAL);
            layout.setPadding(dp,dp/2,dp,dp/2);
            LinearLayout top=new LinearLayout(ctx);top.setGravity(Gravity.CENTER_VERTICAL);
            TextView title=new TextView(ctx);title.setText(list?"传输列表":"文件传输");title.setTextSize(17);
            top.addView(title,new LinearLayout.LayoutParams(0,-2,1));
            top.addView(action(ctx,list?"进度":"传输列表",()->{list=!list;dismiss();render();}));
            top.addView(action(ctx,"后台",TransferService::background));
            layout.addView(top);
            ScrollView scroll=new ScrollView(ctx);
            message=new TextView(ctx);message.setTextSize(14);message.setPadding(0,dp/2,0,dp);
            scroll.setFillViewport(false);
            scroll.addView(message);layout.addView(scroll,new LinearLayout.LayoutParams(-1,-2,1));
            bar=new ProgressBar(ctx,null,android.R.attr.progressBarStyleHorizontal);
            bar.setMax(1000);layout.addView(bar);
            dialog=builder.setView(layout).setNegativeButton("取消任务",null).setPositiveButton("中断任务",null).create();
            dialog.setCanceledOnTouchOutside(false);
            dialog.show();
            dialog.getButton(AlertDialog.BUTTON_NEGATIVE).setOnClickListener(v->stopJob(id,false));
            dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(v->confirmStop(a,id));
        }
        TransferJob task=active;
        boolean canStop=task!=null&&task.id.equals(id)&&task.canStop();
        dialog.getButton(AlertDialog.BUTTON_NEGATIVE).setEnabled(canStop);
        dialog.getButton(AlertDialog.BUTTON_POSITIVE).setEnabled(canStop);
        StringBuilder text=new StringBuilder();
        if(list){
            int index=0;
            for(JSONObject item:snapshot()){
                text.append(++index).append("  ").append(label(item)).append(item.has("cleanupOnly")?" · 清理中":index==1?" · 进行中":" · 等待中")
                    .append("\n").append(file(item)).append("\n\n");
            }
        }else text.append(label(r)).append("\n").append(file(r)).append("\n");
        int value=-1;
        if(task!=null&&task.id.equals(id)){text.append(task.line);value=task.value;}
        message.setText(text.toString());
        bar.setIndeterminate(value<0);if(value>=0)bar.setProgress(value);
    }
    public IBinder onBind(Intent intent){return null;}
    private Notification notification(){
        Intent open=new Intent(this,MainActivity.class).setAction(OPEN)
            .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP|Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent tap=PendingIntent.getActivity(this,NOTICE,open,PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT);
        TransferJob task=active;
        int value=task==null?-1:task.value;
        JSONObject req=current();
        Notification.Builder builder=new Notification.Builder(this,CHANNEL).setSmallIcon(android.R.drawable.stat_sys_download)
            .setContentTitle(req==null?"文件传输":label(req)+" · 剩余 "+snapshot().size()+" 项")
            .setContentText(task==null?"正在准备":task.line).setOnlyAlertOnce(true).setOngoing(true)
            .setShowWhen(false).setContentIntent(tap).setProgress(1000,Math.max(0,value),value<0)
            ;
        if(Build.VERSION.SDK_INT>=31)builder.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE);
        return builder.build();
    }
    public void onCreate(){
        super.onCreate();instance=this;
        NotificationChannel channel=new NotificationChannel(CHANNEL,"文件传输",NotificationManager.IMPORTANCE_LOW);
        channel.setSound(null,null);channel.enableVibration(false);channel.setShowBadge(false);
        getSystemService(NotificationManager.class).createNotificationChannel(channel);
    }
    public int onStartCommand(Intent intent,int flags,int startId){
        instance=this;startForeground(NOTICE,notification());
        try{load(this);advance();}
        catch(Exception e){stopSelf(startId);android.util.Log.e("CeTransfers","Cannot start",e);}
        return START_NOT_STICKY;
    }
    public void onDestroy(){if(instance==this)instance=null;super.onDestroy();}
    private void advance(){
        if(active!=null)return;
        JSONObject req=current();
        if(req==null||recovery&&!autoClean(req)){
            stopForeground(STOP_FOREGROUND_REMOVE);instance=null;stopSelf();render();return;
        }
        TransferJob job=new TransferJob(getApplicationContext(),req,journal);
        job.stopping=req.optString("cleanupOnly","");
        synchronized(TransferService.class){active=job;}
        render();
        progress(job);
        worker.execute(()->{
            try{process(job,req);}
            catch(Exception e){
                android.util.Log.e("CeTransfers","Transfer journal unavailable",e);
                main.post(()->{
                    synchronized(TransferService.class){active=null;recovery=true;discarding=false;}
                    dismiss();stopForeground(STOP_FOREGROUND_REMOVE);stopSelf();
                    if(screen!=null)Ssh.toast(screen,"传输记录无法保存，请检查存储空间并重新打开应用");
                });
            }
        });
    }
    private void process(TransferJob job,JSONObject req)throws Exception{
        String state="completed",reason="";
        if(job.stopping.isEmpty()){
            try{
                journal.running(job.id);
                job.execute();
            }catch(Exception e){
                state="failed";reason=TransferJob.reason(e);
                if(!job.cancelled)android.util.Log.w("CeTransfers",reason,e);
                synchronized(job){if(job.stopping.isEmpty())job.stopping="cleaning";}
            }
        }
        boolean retry=false;
        if(!job.stopping.isEmpty()){
            switch(job.stopping){
                case "cancelling":state="cancelled";reason="已取消当前任务";break;
                case "interrupting":state="interrupted";reason="已中断传输";break;
                case "discarding":state="discarded";reason="已丢弃任务";break;
                default:state="failed";if(reason.isEmpty())reason="传输未完成";
            }
            try{job.finishCleanup();}
            catch(Exception e){
                android.util.Log.w("CeTransfers","Cleanup pending",e);
                retry=true;state="cleanup_failed";
                reason="清理未完成 · "+TransferJob.reason(e);
                req.put("retryCleanup",true);
            }
        }
        journal.update(req,state,reason,job.bytes,!retry);
        String result=reason;boolean pending=retry;
        main.post(()->finish(job,result,pending));
    }
    private void finish(TransferJob job,String error,boolean pending){
        synchronized(TransferService.class){
            if(active!=job)return;
            if(!pending)jobs.removeFirst();
            else {recovery=true;deferred=job.silent&&!visible;}
            if(jobs.isEmpty()){discarding=false;recovery=false;}
            active=null;
        }
        if(question!=null){question.dismiss();question=null;}
        if(!pending)job.releaseIfUnused(snapshot());
        else dismiss();
        if(!error.isEmpty()&&(visible||!job.silent)&&screen!=null&&!discarding)Ssh.toast(screen,error);
        if(screen!=null&&screen.getWebView()!=null&&error.isEmpty())
            screen.getWebView().evaluateJavascript("window.dispatchEvent(new Event('ce:transfer-complete'))",null);
        JSONObject next=current();
        if(next==null||next.optBoolean("silent")&&!discarding&&!pending)background();
        else if(job.silent&&!discarding&&!pending)visible=true;
        if(instance!=null)instance.advance();else if(next!=null)start(getApplicationContext());
    }
    static void progress(TransferJob task){
        main.post(()->{
            if(task!=active||instance==null)return;
            instance.getSystemService(NotificationManager.class).notify(NOTICE,instance.notification());
            render();
        });
    }
}
