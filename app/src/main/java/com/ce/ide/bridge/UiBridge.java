package com.ce.ide.bridge;

import android.content.Intent;
import android.util.Log;

import com.ce.ide.ui.MainActivity;

/**
 * Routes UI-ready/error callbacks from JS to the host activity. addJavascriptInterface
 * callbacks land on a WebView thread, so hop to the main thread first.
 */
public final class UiBridge {

    private static final String TAG = "AndroidBridge";

    private volatile MainActivity activity;

    public void setActivity(MainActivity activity) {
        this.activity = activity;
    }

    public boolean chooseViewer(String path) {
        MainActivity host = activity;
        if (host == null) return false;
        try {
            java.io.File file = new java.io.File(path).getCanonicalFile();
            String root = new java.io.File(host.getFilesDir(), "workspace").getCanonicalPath();
            if (!(file.getPath().startsWith(root + "/") || file.getPath().startsWith("/storage/"))
                    || !file.isFile() || !file.canRead()) return false;
            android.net.Uri uri = com.ce.ide.update.UpdateApkProvider.preview(host, file);
            host.runOnUiThread(() -> {
                if (host != activity || !host.hasWindowFocus()) return;
                Intent view = new Intent(Intent.ACTION_VIEW).setDataAndType(uri, host.getContentResolver().getType(uri))
                        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                host.startActivity(Intent.createChooser(view, null));
            });
            return true;
        } catch (java.io.IOException | RuntimeException error) {
            return false;
        }
    }

    public boolean positionTerminal(String path, int x, int y, int width, int height, String thread, String target) {
        final MainActivity host = activity;
        if (host == null) return false;
        host.runOnUiThread(() -> {
            if (host != activity || host.isFinishing() || host.isDestroyed()) return;
            host.positionTerminal(path, x, y, width, height, thread, target);
        });
        return true;
    }

    public void onHomeReady() {
        final MainActivity host = activity;
        if (host != null) host.runOnUiThread(() -> {
            if (host == activity && !host.isDestroyed() && !host.isFinishing()) host.onHomeReady();
        });
    }

    public void onComposerReady() {
        final MainActivity host = activity;
        if (host != null) host.runOnUiThread(() -> {
            if (host == activity && !host.isDestroyed() && !host.isFinishing()) host.onComposerReady();
        });
    }

    public void onUiReady() {
        Log.i(TAG, "onUiReady() received from JavaScript; posting dismissSplash");
        final MainActivity host = this.activity;
        if (host == null) {
            return;
        }
        host.runOnUiThread(new Runnable() {
            @Override
            public void run() {
                host.dismissSplash();
            }
        });
    }

    public void onUiError(final String errorMessage) {
        Log.e(TAG, "onUiError() received from JavaScript: " + errorMessage);
        final MainActivity host = this.activity;
        if (host == null) {
            return;
        }
        host.runOnUiThread(new Runnable() {
            @Override
            public void run() {
                host.showFatalError(errorMessage);
            }
        });
    }

    public boolean isDesktopMode() {
        final MainActivity host = this.activity;
        return host != null ? host.isDesktopMode() : false;
    }

    public void setDesktopMode(final boolean enabled) {
        final MainActivity host = this.activity;
        if (host == null) {
            return;
        }
        host.runOnUiThread(new Runnable() {
            @Override
            public void run() {
                host.setDesktopMode(enabled);
            }
        });
    }
}
