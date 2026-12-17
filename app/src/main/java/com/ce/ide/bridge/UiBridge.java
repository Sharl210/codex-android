package com.ce.ide.bridge;

import android.content.Intent;
import android.util.Log;

import com.ce.ide.ui.MainActivity;
import com.ce.ide.ui.terminal.TerminalActivity;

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

    public boolean openNativeTerminal(String workspacePath) {
        final MainActivity host = activity;
        if (host == null) return false;
        host.runOnUiThread(() -> {
            if (host != activity || host.isFinishing() || host.isDestroyed() || !host.hasWindowFocus()) return;
            Intent intent = new Intent(host, TerminalActivity.class);
            intent.putExtra(TerminalActivity.EXTRA_WORKSPACE, workspacePath);
            host.startActivity(intent);
        });
        return true;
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
