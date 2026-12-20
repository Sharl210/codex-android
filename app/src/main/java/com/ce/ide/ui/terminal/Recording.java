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
import org.json.JSONObject;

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
    static void list(Activity a,List<Recording> live){
        for(Recording r:live)r.flush();
        io.execute(()->{
            Map<File,JSONObject> data=collect(a);
            String[] names=new String[data.size()];
            int i=0;
            for(JSONObject item:data.values())names[i++]=item.optString("name","记录不可读");
            a.runOnUiThread(()->{
                if(a.isFinishing()||a.isDestroyed())return;
                if(names.length==0){Toast.makeText(a,"暂无终端历史记录",Toast.LENGTH_SHORT).show();return;}
                AppDialogs.builder(a).setTitle("终端历史记录").setItems(names,(d,index)->{
                    File folder=new ArrayList<>(data.keySet()).get(index);
                    show(a,folder,data.get(folder).optInt("page"),data.get(folder).optInt("page"),live);
                }).show();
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
                TextView page=new TextView(a);page.setTextIsSelectable(true);page.setTextSize(13);
                page.setTypeface(android.graphics.Typeface.MONOSPACE);page.setPadding(30,8,30,8);page.setText(text);
                ScrollView view=new ScrollView(a);view.addView(page);
                android.app.AlertDialog.Builder b=AppDialogs.builder(a).setTitle("历史记录 · "+n+"/"+total).setView(view);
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
