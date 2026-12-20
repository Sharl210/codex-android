package com.ce.ide.ui.terminal;

import android.app.Activity;
import android.content.Context;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.widget.*;
import com.ce.ide.theme.AppDialogs;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.security.KeyStore;
import java.util.*;
import java.util.concurrent.*;
import javax.crypto.*;
import javax.crypto.spec.GCMParameterSpec;
import org.json.*;
import com.ce.ide.ssh.Ssh;

final class Recording {
    private static final ScheduledExecutorService io=Executors.newSingleThreadScheduledExecutor();
    private static final String ALIAS="ce-terminal-record-v1";
    private static final int SIZE=32768;
    private static final long DAY=86400000L;
    private final Context context;
    private final String id=UUID.randomUUID().toString();
    private final ByteArrayOutputStream buffer=new ByteArrayOutputStream();
    private final Runnable flushLater=()->flush();
    private ScheduledFuture<?> timer;
    private volatile boolean enabled,missing;
    private int page;
    private long until;
    private String display;
    private static SecretKey key()throws Exception{
        KeyStore store=KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        if(store.containsAlias(ALIAS))return (SecretKey)store.getKey(ALIAS,null);
        KeyGenerator gen=KeyGenerator.getInstance("AES","AndroidKeyStore");
        gen.init(new KeyGenParameterSpec.Builder(ALIAS,KeyProperties.PURPOSE_ENCRYPT|KeyProperties.PURPOSE_DECRYPT)
            .setKeySize(256).setBlockModes("GCM").setEncryptionPaddings("NoPadding").build());
        return gen.generateKey();
    }
    private static File root(Context ctx){return new File(ctx.getNoBackupFilesDir(),"terminal-records");}
    private File folder(){return new File(root(context),id);}
    Recording(Context ctx){context=ctx.getApplicationContext();}
    static void put(SecretKey key,File dir,String part,byte[] data)throws Exception{
        if(Files.isSymbolicLink(dir.toPath())||!dir.isDirectory()&&!dir.mkdirs())throw new IOException();
        Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE,key);
        cipher.updateAAD((dir.getName()+"/"+part).getBytes(StandardCharsets.UTF_8));
        File tmp=new File(dir,UUID.randomUUID()+".tmp");
        try(OutputStream f=Files.newOutputStream(tmp.toPath(),StandardOpenOption.CREATE_NEW,StandardOpenOption.WRITE)){
            f.write(cipher.getIV());f.write(cipher.doFinal(data));
        }
        Files.move(tmp.toPath(),new File(dir,part).toPath(),StandardCopyOption.ATOMIC_MOVE,StandardCopyOption.REPLACE_EXISTING);
    }
    static String read(SecretKey key,File dir,String part)throws Exception{
        File f=new File(dir,part);
        if(f.length()>SIZE*2L+1024||f.length()<28)throw new IOException();
        byte[] b=Files.readAllBytes(f.toPath());
        Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.DECRYPT_MODE,key,new GCMParameterSpec(128,b,0,12));
        cipher.updateAAD((dir.getName()+"/"+part).getBytes(StandardCharsets.UTF_8));
        return new String(cipher.doFinal(b,12,b.length-12),StandardCharsets.UTF_8);
    }
    private static void erase(File dir){
        File[] files=dir.listFiles();
        if(files!=null)for(File f:files)if(f.isFile())f.delete();
        dir.delete();
    }
    boolean active(){return enabled;}
    synchronized void start(String name,int days){
        until=System.currentTimeMillis()+days*DAY;
        display=name+" · "+java.text.DateFormat.getDateTimeInstance().format(new Date());
        enabled=true;
        append(("\n["+display+"]\n").getBytes(StandardCharsets.UTF_8));
        flush();
    }
    synchronized void stop(){flush();enabled=false;}
    private final Semaphore pending=new Semaphore(8);
    synchronized void append(byte[] data){
        if(!enabled)return;
        if(System.currentTimeMillis()>=until){enabled=false;return;}
        if(buffer.size()+data.length>SIZE)flush();
        if(missing){byte[] gap="\n[输出过快，部分记录缺失]\n".getBytes(StandardCharsets.UTF_8);buffer.write(gap,0,gap.length);missing=false;}
        buffer.write(data,0,data.length);
        if(timer==null)timer=io.schedule(flushLater,1,TimeUnit.SECONDS);
    }
    private synchronized void flush(){
        if(timer!=null)timer.cancel(false);
        timer=null;
        if(buffer.size()==0)return;
        if(!pending.tryAcquire()){missing=true;buffer.reset();return;}
        int n=++page;
        long expiry=until;
        String title=display;
        byte[] value=buffer.toByteArray();buffer.reset();
        io.execute(()->{
            try{
                File dir=folder();
                if(context.getNoBackupFilesDir().getUsableSpace()<64L*1024*1024)throw new IOException();
                SecretKey key=key();
                put(key,dir,String.valueOf(n),value);
                JSONObject meta=new JSONObject().put("until",expiry).put("page",n).put("name",title);
                put(key,dir,"meta",meta.toString().getBytes(StandardCharsets.UTF_8));
            }catch(Exception e){
                enabled=false;
                new android.os.Handler(android.os.Looper.getMainLooper()).post(()->Toast.makeText(context,
                    "无法保存终端记录，已停止记录",Toast.LENGTH_LONG).show());
            }finally{Arrays.fill(value,(byte)0);pending.release();}
        });
    }
    static void clean(Context ctx){io.execute(()->collect(ctx));}
    private static Map<File,JSONObject> collect(Context ctx){
        Map<File,JSONObject> result=new LinkedHashMap<>();
        File[] dirs=root(ctx).listFiles();
        if(dirs==null)return result;
        Arrays.sort(dirs,Comparator.comparingLong(File::lastModified).reversed());
        for(File d:dirs){
            if(!d.getName().matches("[a-f0-9-]{36}")||Files.isSymbolicLink(d.toPath()))continue;
            try{
                JSONObject meta=new JSONObject(read(key(),d,"meta"));
                if(meta.getLong("until")<=System.currentTimeMillis()){erase(d);continue;}
                result.put(d,meta);
            }catch(Exception e){result.put(d,new JSONObject());}
        }
        return result;
    }
    static void list(Activity a,List<Recording> live,JSONArray hosts,java.util.function.Consumer<JSONObject> attach){
        for(Recording r:live)r.flush();
        io.execute(()->{
            Map<File,JSONObject> data=collect(a);
            Map<JSONObject,String> sessions=new LinkedHashMap<>();
            for(int i=0;hosts!=null&&i<hosts.length();i++){
                JSONObject dest=hosts.optJSONObject(i);
                JSONArray saved=dest.optJSONArray("recover");
                for(int j=0;saved!=null&&j<saved.length();j++){
                    try{
                        JSONObject row=saved.getJSONObject(j);
                        String id=row.getString("session");
                        JSONObject target=new JSONObject(dest.toString()).put("recoverSession",id).put("cwd",row.optString("cwd"));
                        sessions.put(target,dest.optString("name")+" · "+id.substring(3,9)+"\n"+
                            java.text.DateFormat.getDateTimeInstance().format(new Date(row.getLong("time")))+" · 待接回");
                    }catch(JSONException ignored){}
                }
            }
            a.runOnUiThread(()->{
                if(a.isFinishing()||a.isDestroyed())return;
                android.app.AlertDialog.Builder b=AppDialogs.builder(a).setTitle("终端历史记录");
                Context ctx=b.getContext();
                LinearLayout panel=new LinearLayout(ctx);panel.setOrientation(LinearLayout.VERTICAL);
                EditText search=new EditText(ctx);search.setHint("搜索主机、终端或日期");search.setSingleLine();
                panel.addView(search);
                ScrollView scroll=new ScrollView(ctx);
                LinearLayout items=new LinearLayout(ctx);items.setOrientation(LinearLayout.VERTICAL);
                scroll.addView(items);panel.addView(scroll,new LinearLayout.LayoutParams(-1,0,1));
                android.app.AlertDialog view=b.setView(panel).setNegativeButton("关闭",null).create();
                class Menu {
                    void add(String label,Runnable action){
                        TextView row=new TextView(ctx);row.setText(label);row.setTextSize(action==null?14:16);
                        int pad=(int)(16*ctx.getResources().getDisplayMetrics().density);
                        row.setPadding(pad,pad/2,pad,pad/2);
                        if(action!=null){
                            row.setMinHeight(3*pad);row.setGravity(android.view.Gravity.CENTER_VERTICAL);
                            row.setOnClickListener(v->action.run());
                        }else row.setAlpha(.72f);
                        items.addView(row);
                    }
                    void clear(List<JSONObject> remote,List<File> files){
                        AppDialogs.builder(a).setTitle("清除所选记录？").setMessage("仅移除本机记录，远程程序继续运行。所选输出将停止记录。")
                            .setNegativeButton("取消",null).setPositiveButton("清除",(d,i)->{
                                for(Recording r:live)if(files.contains(r.folder())){r.stop();r.page=0;}
                                io.execute(()->{
                                    List<JSONObject> forgotten=new ArrayList<>();
                                    for(JSONObject entry:remote)try{
                                        Ssh.call(a,new JSONObject().put("op","forget").put("host",entry.getString("id"))
                                            .put("identity",entry.getString("identity")).put("session",entry.getString("recoverSession")));
                                        forgotten.add(entry);
                                    }catch(Exception ignored){}
                                    for(File f:files)erase(f);
                                    a.runOnUiThread(()->{
                                        if(forgotten.size()!=remote.size())Toast.makeText(a,"部分会话已变化，请刷新",Toast.LENGTH_SHORT).show();
                                        sessions.keySet().removeAll(forgotten);data.keySet().removeAll(files);refresh();
                                    });
                                });
                            }).show();
                    }
                    void refresh(){
                        String q=search.getText().toString().trim().toLowerCase(Locale.ROOT);
                        items.removeAllViews();
                        add("可接回会话"+(hosts==null?" · 无法读取主机":sessions.isEmpty()?" · 暂无":""),null);
                        for(JSONObject s:sessions.keySet()){
                            String label=sessions.get(s);
                            if(label.toLowerCase(Locale.ROOT).contains(q))add(label,()->AppDialogs.builder(a).setTitle(s.optString("name"))
                                .setItems(new String[]{"接回 tmux","移除记录"},(d,i)->{
                                    if(i==0){view.dismiss();attach.accept(s);}
                                    else clear(Collections.singletonList(s),Collections.emptyList());
                                }).show());
                        }
                        if(!sessions.isEmpty())add("清空接回记录",()->clear(new ArrayList<>(sessions.keySet()),Collections.emptyList()));
                        add("已保存输出"+(data.isEmpty()?" · 暂无":""),null);
                        for(File f:data.keySet()){
                            JSONObject meta=data.get(f);
                            String title=meta.optString("name","记录不可读");
                            int n=meta.optInt("page");
                            if(title.toLowerCase(Locale.ROOT).contains(q))add(title,()->{view.dismiss();show(a,f,n,n,live);});
                        }
                        if(!data.isEmpty())add("清空保存的输出",()->clear(Collections.emptyList(),new ArrayList<>(data.keySet())));
                        if(!sessions.isEmpty()&&!data.isEmpty())add("全部清空",()->clear(new ArrayList<>(sessions.keySet()),new ArrayList<>(data.keySet())));
                    }
                }
                Menu menu=new Menu();
                search.addTextChangedListener(new android.text.TextWatcher(){
                    public void beforeTextChanged(CharSequence s,int start,int count,int after){}
                    public void onTextChanged(CharSequence s,int start,int before,int count){}
                    public void afterTextChanged(android.text.Editable s){menu.refresh();}
                });
                menu.refresh();view.show();
            });
        });
    }
    private static void show(Activity a,File dir,int n,int total,List<Recording> live){
        io.execute(()->{
            String body;
            try{body=read(key(),dir,String.valueOf(n)).replaceAll("\033\\[[0-?]*[ -/]*[@-~]","");}
            catch(Exception e){body="[此段记录缺失或不可读]";}
            final String text=body;
            a.runOnUiThread(()->{
                if(a.isFinishing()||a.isDestroyed())return;
                android.app.AlertDialog.Builder b=AppDialogs.builder(a).setTitle("历史记录 · "+n+"/"+total);
                TextView page=new TextView(b.getContext());page.setTextIsSelectable(true);page.setTextSize(13);
                page.setTypeface(android.graphics.Typeface.MONOSPACE);page.setPadding(30,8,30,8);page.setText(text);
                ScrollView view=new ScrollView(b.getContext());view.addView(page);
                b.setView(view);
                if(n>1)b.setNegativeButton("上一段",(d,w)->show(a,dir,n-1,total,live));
                if(n<total)b.setPositiveButton("下一段",(d,w)->show(a,dir,n+1,total,live));
                b.setNeutralButton("清除记录",(d,w)->AppDialogs.builder(a).setMessage("停止此标签的记录并删除已保存的内容？")
                    .setPositiveButton("清除",(dlg,k)->{
                        for(Recording r:live)if(r.folder().equals(dir)){r.stop();r.page=0;}
                        io.execute(()->erase(dir));
                    }).setNegativeButton(android.R.string.cancel,null).show()).show();
            });
        });
    }
}
