package com.ce.ide.core;

import android.app.ActivityManager;
import android.app.ApplicationExitInfo;
import android.content.Context;
import android.content.SharedPreferences;
import android.os.Build;
import android.os.SystemClock;

import com.ce.ide.runtime.RuntimePaths;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.File;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.TimeUnit;

public final class TaskProtection {
    private static final ScheduledExecutorService queue = Executors.newSingleThreadScheduledExecutor();
    private static ScheduledFuture<?> timer;
    private static volatile boolean active, hasTask;
    private static volatile boolean exempt;
    private static volatile boolean enabled;
    private static long renew;

    private TaskProtection() {}

    static void refresh(Context context) {
        Context app = context.getApplicationContext();
        enabled = BackgroundProtection.available() && BackgroundProtection.prefs(app).getBoolean("rootTasks", false);
        queue.execute(() -> check(app));
    }

    static void stop() {
        enabled = false;
        queue.execute(() -> check(null));
    }

    private static void check(Context app) {
        if (timer != null) timer.cancel(false);
        long last = !enabled || app == null ? 0 :
                new File(new RuntimePaths(app).getCodexDir(), "android-host/active-task").lastModified();
        long age = System.currentTimeMillis() - last;
        boolean task=last!=0&&age>=0&&age<75000&&CoreRuntimeState.serverUrl!=null;
        active=WakeProtection.demandTask(task);
        hasTask=task||WakeProtection.exempt();
        if(!enabled||app==null||!WakeProtection.exempt()){
            exempt=false;
            renew=0;
            return;
        }
        active=WakeProtection.held();
        if (SystemClock.elapsedRealtime() >= renew) {
            renew = SystemClock.elapsedRealtime() + 60000;
            try {
                exempt = RootProtection.exemptTask(app);
            } catch (Exception e) {
                exempt = false;
            }
        }
        BackgroundProtection.changed();
        timer = queue.schedule(() -> check(app), 15, TimeUnit.SECONDS);
    }

    static boolean exempt(){return exempt;}
    static void recordExit(Context app, int code) {
        BackgroundProtection.prefs(app).edit().putInt("coreExitCode",code)
                .putLong("coreExitAt",System.currentTimeMillis()).apply();
        queue.execute(() -> check(null));
    }

    public static void describe(Context app, JSONObject data) throws JSONException {
        SharedPreferences prefs = BackgroundProtection.prefs(app);
        data.put("taskActive",hasTask);
        data.put("taskWake",active);
        data.put("taskExempt",exempt);
        data.put("coreReady",CoreRuntimeState.serverUrl != null);
        data.put("coreExitAt",prefs.getLong("coreExitAt",0));
        data.put("coreExitCode",prefs.getInt("coreExitCode",0));
        if (Build.VERSION.SDK_INT >= 30) {
            try {
                ActivityManager manager = app.getSystemService(ActivityManager.class);
                for (ApplicationExitInfo exit : manager.getHistoricalProcessExitReasons(app.getPackageName(),0,10)) {
                    if (!app.getPackageName().equals(exit.getProcessName())) continue;
                    data.put("appExitAt",exit.getTimestamp());
                    data.put("appExitReason",exit.getReason());
                    break;
                }
            } catch (RuntimeException ignored) { /* OEM history unavailable. */ }
        }
    }
}
