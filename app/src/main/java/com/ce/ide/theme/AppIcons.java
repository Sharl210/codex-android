package com.ce.ide.theme;

import android.app.Notification;
import android.app.NotificationManager;
import android.content.Context;
import android.content.Intent;
import android.graphics.drawable.Icon;
import android.service.notification.StatusBarNotification;

import com.ce.ide.R;

/** SystemUI tints the status-bar mask. The notification card uses the launcher artwork. */
public final class AppIcons {
    private static final String APPEARANCE = "com.ce.ide.icon.dark";
    private static Boolean lastDark;

    private AppIcons() {}

    static boolean dark(Context context) {
        return ThemeResolver.isDark(ThemePrefs.load(context), context);
    }

    public static Intent launch(Context context) {
        // Resolve the enabled launcher when tapped, even after a theme change.
        return new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
                .setPackage(context.getPackageName()).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
    }

    public static Notification.Builder notification(Context context, Notification.Builder builder) {
        return notification(context, builder, dark(context));
    }

    private static Notification.Builder notification(Context context, Notification.Builder builder, boolean dark) {
        builder.getExtras().putBoolean(APPEARANCE, dark);
        return builder.setSmallIcon(R.drawable.ic_notification)
                .setColor(dark ? ThemeColors.COLOR_LIGHT : ThemeColors.COLOR_DARK)
                .setLargeIcon(Icon.createWithResource(context,
                        dark ? R.mipmap.ic_launcher_dark : R.mipmap.ic_launcher_light));
    }

    public static void sync(Context context) {
        boolean dark = dark(context);
        if (lastDark != null && lastDark == dark) return;
        lastDark = dark;
        com.ce.ide.ui.MainActivity host = com.ce.ide.ui.MainActivity.activeActivity;
        if (host != null && host.isForeground()) LauncherIconSwitcher.scheduleSwitch(dark);
        else LauncherIconSwitcher.apply(context, dark);
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (manager == null || !manager.areNotificationsEnabled()) return;
        try {
            for (StatusBarNotification item : manager.getActiveNotifications()) {
                Notification old = item.getNotification();
                if (!old.extras.containsKey(APPEARANCE) || old.extras.getBoolean(APPEARANCE) == dark) continue;
                Notification.Builder builder = Notification.Builder.recoverBuilder(context, old);
                manager.notify(item.getTag(), item.getId(), notification(context, builder, dark)
                        .setOnlyAlertOnce(true).build());
            }
        } catch (RuntimeException error) {
            android.util.Log.w("AppIcons", "Cannot update active icons", error);
        }
    }
}
