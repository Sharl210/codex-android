package com.ce.ide.core;

import com.ce.ide.runtime.RuntimeManager;

import java.io.File;
import java.io.IOException;

/** Installs (phase 1 + phase 2) then launches the native Bionic Codex process. */
public final class CoreLauncher {

    private CoreLauncher() {
    }

    public static Process launch(RuntimeManager runtime, File filesDir) throws IOException {
        RootProtection.resetSwitch(runtime.appContext());
        long phase=android.os.SystemClock.elapsedRealtime();
        runtime.installCore();
        android.util.Log.i("CoreLauncher","Runtime checks ms="+(android.os.SystemClock.elapsedRealtime()-phase));
        phase=android.os.SystemClock.elapsedRealtime();
        runtime.installEnvInBackground();
        android.util.Log.i("CoreLauncher","Environment scheduling ms="+(android.os.SystemClock.elapsedRealtime()-phase));
        File launchDir = runtime.getDefaultWorkspaceDir();
        if (launchDir == null || !launchDir.isDirectory()) {
            launchDir = filesDir;
        }
        ProcessBuilder pb = new ProcessBuilder(runtime.coreCommand());
        pb.directory(launchDir);
        pb.redirectErrorStream(true);
        runtime.applyEnvironment(pb);
        CoreRuntimeState.configToken=java.util.UUID.randomUUID().toString();
        pb.environment().put("CE_LINUX_HOME",new File(runtime.appContext().getNoBackupFilesDir(),"linux").getAbsolutePath());
        pb.environment().put("CE_CONFIG_CAP",CoreRuntimeState.configToken);
        pb.environment().put("CE_CHROMIUM_SOCKET",com.ce.ide.ui.ChromiumPanel.SOCKET);
        pb.environment().put("CE_SURFACE_CACHE",runtime.appContext().getCacheDir().getAbsolutePath());
        phase=android.os.SystemClock.elapsedRealtime();
        Process process=pb.start();
        android.util.Log.i("CoreLauncher","ProcessBuilder start ms="+(android.os.SystemClock.elapsedRealtime()-phase));
        return process;
    }
}
