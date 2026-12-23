package com.ce.ide.core;

import android.app.Service;
import android.content.Intent;
import android.os.IBinder;
import android.util.Log;

import com.ce.ide.runtime.RuntimeManager;

/**
 * Foreground host for the native Bionic Codex server. Holds a wake lock,
 * streams stdout/stderr to files/logs/core.log, and publishes serverUrl + sessionToken once ready.
 */
public final class CoreServerService extends Service {

    private static final String TAG = "CoreServer";
    private static volatile CoreProcessSupervisor activeSupervisor;

    private RuntimeManager runtime;
    private BackgroundProtection protection;
    private OpenUrlWatcher openUrlWatcher;
    private CoreProcessSupervisor supervisor;

    @Override
    public void onCreate() {
        super.onCreate();
        runtime = new RuntimeManager(this);
        Log.i(TAG, "state paths: HOME=" + getFilesDir().getAbsolutePath()
                + " ocConfig=" + runtime.getOcConfigDir().getAbsolutePath()
                + " ocData=" + runtime.getOcDataDir().getAbsolutePath()
                + " runtime=" + runtime.getRuntimeDir().getAbsolutePath());
        CoreRuntimeState.httpsPort = runtime.getHttpsPort();
        CoreRuntimeState.csrfToken = runtime.getCsrfToken();
        CoreRuntimeState.sessionToken = null;
        CoreRuntimeState.restarting = false;
        CoreRuntimeState.lastError = null;
        CoreRuntimeState.serverUrl = null;

        protection = new BackgroundProtection(this);

        openUrlWatcher = new OpenUrlWatcher(this);
        openUrlWatcher.start();

        AutomationAlarm.observe(this);
        supervisor = new CoreProcessSupervisor(this, runtime, openUrlWatcher);
        activeSupervisor = supervisor;
        supervisor.start();
    }

    @Override public void onConfigurationChanged(android.content.res.Configuration config) {
        super.onConfigurationChanged(config);
        com.ce.ide.theme.AppIcons.sync(this);
    }

    @Override
    public void onDestroy() {
        activeSupervisor = null;
        AutomationAlarm.stopObserving();
        if (supervisor != null) {
            supervisor.stop();
        }
        if (openUrlWatcher != null) {
            openUrlWatcher.stop();
        }
        if (protection != null) {
            protection.close();
        }
        CoreRuntimeState.serverUrl = null;
        CoreRuntimeState.sessionToken = null;
        CoreRuntimeState.lastError = null;
        CoreRuntimeState.restarting = false;
        super.onDestroy();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action=intent==null?null:intent.getAction();
        if(action!=null&&action.startsWith("ce.wake."))WakeProtection.action(action.substring(8));
        BackgroundProtection.refresh();
        return START_STICKY;
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
