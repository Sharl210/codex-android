package com.ce.ide.core;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.Service;
import android.content.pm.ServiceInfo;
import android.os.Build;

/** Builds the low-importance ongoing notification and enters the foreground. */
public final class ForegroundNotification {

    public static final String OPEN_CONVERSATION = "com.ce.ide.action.OPEN_PROTECTED_CONVERSATION";
    public static final int NOTIFICATION_ID = 1001;
    public static final String CHANNEL_ID = "core_channel";

    private ForegroundNotification() {
    }

    public static void start(Service service, int types) {
        Notification notification=build(service,types);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            service.startForeground(NOTIFICATION_ID, notification,ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC | types);
        } else service.startForeground(NOTIFICATION_ID,notification);
    }
    static void refresh(Service service,int types){
        NotificationManager manager=service.getSystemService(NotificationManager.class);
        if(manager!=null&&manager.areNotificationsEnabled()){
            try{manager.notify(NOTIFICATION_ID,build(service,types));}
            catch(SecurityException denied){android.util.Log.w("Codex","Notifications unavailable");}
        }
    }
    private static Notification build(Service service,int types) {
        NotificationManager manager =
                (NotificationManager) service.getSystemService(Service.NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && manager != null) {
            NotificationChannel channel = new NotificationChannel(
                    CHANNEL_ID, "Core", NotificationManager.IMPORTANCE_LOW);
            manager.createNotificationChannel(channel);
        }
        Notification.Builder builder = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? new Notification.Builder(service, CHANNEL_ID)
                : new Notification.Builder(service);
        if (Build.VERSION.SDK_INT >= 31) builder.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE);
        String action=WakeProtection.action();
        android.content.Intent request=new android.content.Intent(service,CoreServerService.class).setAction("ce.wake."+action);
        android.app.PendingIntent control=android.app.PendingIntent.getService(service,4001,request,
                android.app.PendingIntent.FLAG_UPDATE_CURRENT|android.app.PendingIntent.FLAG_IMMUTABLE);
        String mode="Codex 运行中"+((types & ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK) != 0 ? " · 静音播放" : "")
                + ((types & ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION) != 0 ? " · 粗略定位" : "");
        String status=WakeProtection.status();
        String more=WakeProtection.exempt()?(TaskProtection.exempt()?" · 临时豁免已确认":" · 豁免未确认"):"";
        android.content.Intent launch=service.getPackageManager().getLaunchIntentForPackage(service.getPackageName());
        if (launch == null) launch=new android.content.Intent(service,com.ce.ide.ui.MainActivity.class);
        launch.setAction(OPEN_CONVERSATION)
                .addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK
                        | android.content.Intent.FLAG_ACTIVITY_SINGLE_TOP
                        | android.content.Intent.FLAG_ACTIVITY_CLEAR_TOP);
        android.app.PendingIntent open=android.app.PendingIntent.getActivity(service,4002,launch,
                android.app.PendingIntent.FLAG_UPDATE_CURRENT|android.app.PendingIntent.FLAG_IMMUTABLE);
        return com.ce.ide.theme.AppIcons.notification(service, builder).setContentTitle(mode).setContentText(status)
                .setStyle(new Notification.BigTextStyle().bigText(status+more))
                .setOnlyAlertOnce(true).setVisibility(Notification.VISIBILITY_PRIVATE)
                .setContentIntent(open).setAutoCancel(false)
                .addAction(new Notification.Action.Builder(android.R.drawable.ic_lock_idle_charging,WakeProtection.label(),control).build())
                .setOngoing(true)
                .build();
    }
}
