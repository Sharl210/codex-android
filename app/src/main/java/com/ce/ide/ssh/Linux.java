package com.ce.ide.ssh;

import android.app.Activity;
import android.content.*;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.provider.Settings;
import com.ce.ide.theme.AppDialogs;
import com.ce.ide.update.InstallResult;
import java.io.*;
import java.util.zip.ZipFile;
import org.json.*;

public final class Linux {
    private static final String PACKAGE="com.ce.ide.linux";
    public static final int SETUP=4716;
    public static boolean ready(Context c){
        PackageManager pm=c.getPackageManager();
        try{
            return pm.checkSignatures(c.getPackageName(),PACKAGE)==PackageManager.SIGNATURE_MATCH&&
                pm.getPackageInfo(PACKAGE,0).getLongVersionCode()>=2;
        }catch(PackageManager.NameNotFoundException e){return false;}
    }
    static Intent target(Context c)throws IOException{
        if(!ready(c))throw new IOException("请先在新建终端中安装 Linux 沙盒");
        return new Intent().setClassName(PACKAGE,PACKAGE+".LinuxService");
    }
    static JSONObject entry(boolean installed)throws Exception{
        return new JSONObject().put("id","linux").put("name","Linux 沙盒").put("identity","debian-13")
            .put("dir","/work").put("sandbox",true).put("installed",installed);
    }
    public static void prompt(Activity a){
        if(a.isFinishing()||!a.hasWindowFocus())return;
        AppDialogs.builder(a).setTitle("安装 Linux 沙盒")
            .setMessage("Debian 13 在手机上运行，使用独立的应用存储。请确认安装随应用提供的 Codex Linux 组件，安装后重新选择 Linux 沙盒。")
            .setNegativeButton("取消",null).setPositiveButton("继续",(d,w)->{
                if(a.getPackageManager().canRequestPackageInstalls())install(a);
                else try{
                    a.startActivityForResult(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:"+a.getPackageName())),SETUP);
                }catch(Exception e){Ssh.toast(a,"请在系统设置中允许安装应用");}
            }).show();
    }
    public static void install(Activity a){
        if(!a.getPackageManager().canRequestPackageInstalls())return;
        Context c=a.getApplicationContext();
        new Thread(()->{
            try(ZipFile zip=new ZipFile(c.getApplicationInfo().sourceDir)){
                java.util.zip.ZipEntry entry=zip.getEntry("assets/codex-linux.apk");
                if(entry==null)throw new IOException();
                InstallResult.install(c,PACKAGE,zip.getInputStream(entry),entry.getSize());
            }catch(Exception e){a.runOnUiThread(()->Ssh.toast(a,"无法安装 Linux 沙盒，请检查空间和安装权限"));}
        },"LinuxSetup").start();
    }
}
