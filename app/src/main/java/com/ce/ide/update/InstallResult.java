package com.ce.ide.update;

import android.app.*;
import android.content.*;
import android.content.pm.PackageInstaller;
import android.os.Build;
import android.widget.Toast;
import java.io.*;
import java.util.Locale;
import java.util.concurrent.atomic.AtomicBoolean;

/** Explicit session callbacks, independent of the OEM's APK intent filters. */
public final class InstallResult extends BroadcastReceiver {
    private static final AtomicBoolean running=new AtomicBoolean();
    private static final String ACTION="com.ce.ide.INSTALL_RESULT";
    public static void install(Context context,String pkg,InputStream input,long size) throws IOException {
        try(InputStream source=input){
            if(!running.compareAndSet(false,true))return;
            PackageInstaller manager=context.getPackageManager().getPackageInstaller();
            int id=-1;
            boolean submitted=false;
            try {
                PackageInstaller.SessionParams params=new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
                params.setAppPackageName(pkg);
                params.setSize(size);
                if(Build.VERSION.SDK_INT>=31)params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_REQUIRED);
                id=manager.createSession(params);
                try(PackageInstaller.Session session=manager.openSession(id)){
                    try(OutputStream dest=session.openWrite("base.apk",0,size)){
                        byte[] buffer=new byte[131072];
                        long count=0;
                        for(int n;(n=source.read(buffer))!=-1;){
                            dest.write(buffer,0,n);
                            count+=n;
                        }
                        if(count!=size)throw new EOFException();
                        session.fsync(dest);
                    }
                    Intent callback=new Intent(context,InstallResult.class).setAction(ACTION).putExtra("session",id);
                    int flags=PendingIntent.FLAG_UPDATE_CURRENT|(Build.VERSION.SDK_INT>=31?PendingIntent.FLAG_MUTABLE:0);
                    session.commit(PendingIntent.getBroadcast(context,id,callback,flags).getIntentSender());
                    submitted=true;
                }
            }finally{
                if(!submitted){
                    running.set(false);
                    if(id>=0)try{manager.abandonSession(id);}catch(RuntimeException ignored){}
                }
            }
        }
    }
    @Override public void onReceive(Context c,Intent result){
        int id=result.getIntExtra("session",-1);
        if(!ACTION.equals(result.getAction())||id<0||id!=result.getIntExtra(PackageInstaller.EXTRA_SESSION_ID,-2))return;
        int status=result.getIntExtra(PackageInstaller.EXTRA_STATUS,PackageInstaller.STATUS_FAILURE);
        if(status==PackageInstaller.STATUS_PENDING_USER_ACTION){
            Intent confirmation=result.getParcelableExtra(Intent.EXTRA_INTENT);
            try{
                if(confirmation!=null){
                    c.startActivity(confirmation.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
                    return;
                }
            }catch(RuntimeException denied){android.util.Log.w("CeInstall","Cannot show installer",denied);}
            try{c.getPackageManager().getPackageInstaller().abandonSession(id);}catch(RuntimeException ignored){}
        }
        running.set(false);
        if(status==PackageInstaller.STATUS_SUCCESS||status==PackageInstaller.STATUS_FAILURE_ABORTED)return;
        boolean zh=Locale.getDefault().getLanguage().equals("zh");
        String message=status==PackageInstaller.STATUS_FAILURE_STORAGE?
            (zh?"安装空间不足，请清理后重试":"Free up storage and try again"):
            (zh?"系统未能完成安装，请检查安装权限后重试":"Check app installation permissions and try again");
        Toast.makeText(c,message,Toast.LENGTH_LONG).show();
    }
}
