package com.ce.ide.core;

import android.app.Activity;
import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.FileObserver;
import android.os.PowerManager;
import android.provider.Settings;
import android.util.Log;
import android.widget.Toast;

import com.ce.ide.runtime.RuntimePaths;
import com.ce.ide.util.AtomicFileWriter;
import com.ce.ide.util.IoUtil;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.util.TimeZone;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Node owns task state. A single system alarm mirrors its earliest enabled deadline. */
public final class AutomationAlarm extends BroadcastReceiver {
    private static final String TAG = "AutomationAlarm";
    private static final String DUE = "com.ce.ide.AUTOMATION_DUE";
    private static final String START = "start";
    private static final String FILE = "automations.json";
    private static final ExecutorService QUEUE = Executors.newSingleThreadExecutor();
    private static FileObserver observer;
    private static PowerManager.WakeLock handoff;
    private static volatile boolean alarmError;
    private static volatile boolean delayed;

    private static File storage(Context context) {
        return new File(new RuntimePaths(context).getCodexDir(), "android-host");
    }

    private static boolean exact(AlarmManager alarms) {
        return Build.VERSION.SDK_INT < 31 || alarms.canScheduleExactAlarms();
    }

    public static String status(Context context) {
        AlarmManager alarms = context.getSystemService(AlarmManager.class);
        if (alarms == null || alarmError) return "unavailable";
        return exact(alarms) && !delayed ? "exact" : "approximate";
    }

    public static void request(Activity activity) {
        if (activity.isFinishing() || activity.isDestroyed() || Build.VERSION.SDK_INT < 31) return;
        if ("exact".equals(status(activity))) return;
        try {
            activity.startActivity(new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM,
                    Uri.parse("package:" + activity.getPackageName())));
        } catch (RuntimeException e) {
            Log.w(TAG, "Exact alarm settings unavailable", e);
            Toast.makeText(activity, "请在系统设置中检查闹钟和提醒权限", Toast.LENGTH_LONG).show();
        }
    }

    static void observe(Context context) {
        Context app = context.getApplicationContext();
        QUEUE.execute(() -> {
            File dir = storage(app);
            if (!dir.isDirectory() && !dir.mkdirs() && !dir.isDirectory()) {
                alarmError = true;
                Log.e(TAG, "Task directory unavailable");
                return;
            }
            if (observer != null) observer.stopWatching();
            observer = new FileObserver(dir.getAbsolutePath(),
                    FileObserver.MOVED_TO | FileObserver.CLOSE_WRITE | FileObserver.DELETE) {
                @Override public void onEvent(int event, String name) {
                    if ("active-task".equals(name)) TaskProtection.refresh(app);
                    if (FILE.equals(name)) QUEUE.execute(() -> update(app, null));
                }
            };
            observer.startWatching();
            update(app, START);
        });
    }

    static void stopObserving() {
        QUEUE.execute(() -> {
            if (observer != null) observer.stopWatching();
            observer = null;
            releaseHandoff();
        });
    }

    @Override public void onReceive(Context context, Intent intent) {
        String action = intent.getAction();
        if (action == null || START.equals(action)) return;
        Context app = context.getApplicationContext();
        PendingResult pending = goAsync();
        QUEUE.execute(() -> {
            try { update(app, action); }
            finally { pending.finish(); }
        });
    }

    private static void update(Context app, String action) {
        try {
            File dir = storage(app);
            File data = new File(dir, FILE);
            long next = Long.MAX_VALUE;
            boolean calendar = false;
            boolean running = false;
            if (data.isFile()) {
                try (FileInputStream input = new FileInputStream(data)) {
                    JSONArray tasks = new JSONArray(IoUtil.readAll(input, "UTF-8"));
                    for (int i = 0; i < tasks.length(); i++) {
                        JSONObject task = tasks.getJSONObject(i);
                        if ("running".equals(task.optString("state"))) running = true;
                        long time = task.optLong("next");
                        if (!task.optBoolean("enabled") || time <= 0) continue;
                        next = Math.min(next, time);
                        JSONArray days = task.optJSONArray("days");
                        if (days != null && days.length() > 0) calendar = true;
                    }
                }
            }
            long now = System.currentTimeMillis();
            boolean due = next <= now;
            boolean clockChanged = Intent.ACTION_TIME_CHANGED.equals(action);
            boolean zoneChanged = Intent.ACTION_TIMEZONE_CHANGED.equals(action);
            if (action != null && (zoneChanged || START.equals(action)
                    || Intent.ACTION_BOOT_COMPLETED.equals(action) || Intent.ACTION_MY_PACKAGE_REPLACED.equals(action))) {
                String zone = TimeZone.getDefault().getID();
                File marker = new File(dir, "android-timezone");
                String old = "";
                if (marker.isFile()) {
                    try (FileInputStream input = new FileInputStream(marker)) {
                        old = IoUtil.readAll(input, "UTF-8").trim();
                    }
                }
                if (!zone.equals(old)) {
                    zoneChanged = true;
                    AtomicFileWriter.writeText(marker, zone);
                }
            }
            if (!due && !running) releaseHandoff();
            boolean wake = action != null && !START.equals(action) && (due || (zoneChanged && calendar));
            // Keep a recovery alarm armed until the host commits a new deadline.
            if (due) next = now + CoreReadyProbe.READY_TIMEOUT_MS;
            schedule(app, next);
            if (wake) {
                if (handoff == null) {
                    handoff = app.getSystemService(PowerManager.class).newWakeLock(
                            PowerManager.PARTIAL_WAKE_LOCK, "codex:automation-start");
                    handoff.setReferenceCounted(false);
                }
                handoff.acquire(CoreReadyProbe.READY_TIMEOUT_MS);
            }
            if (wake || (observer != null && (clockChanged || zoneChanged))) {
                AtomicFileWriter.writeText(new File(dir, "wake-automation"), String.valueOf(now));
            }
            if (wake) CoreServiceLauncher.start(app);
        } catch (Exception e) {
            alarmError = true;
            Log.e(TAG, "Cannot deliver or update automation alarm", e);
        }
    }

    private static void releaseHandoff() {
        if (handoff != null && handoff.isHeld()) handoff.release();
        handoff = null;
    }

    private static void schedule(Context app, long time) {
        AlarmManager alarms = app.getSystemService(AlarmManager.class);
        Intent intent = new Intent(app, AutomationAlarm.class).setAction(DUE);
        PendingIntent trigger = PendingIntent.getBroadcast(app, 0, intent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        if (time == Long.MAX_VALUE) {
            alarms.cancel(trigger);
            delayed = false;
        } else {
            delayed = !exact(alarms);
            if (!delayed) {
                try {
                    alarms.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, time, trigger);
                } catch (SecurityException denied) {
                    delayed = true;
                    Log.w(TAG, "Exact alarm denied", denied);
                }
            }
            if (delayed) alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, time, trigger);
        }
        alarmError = false;
    }
}
