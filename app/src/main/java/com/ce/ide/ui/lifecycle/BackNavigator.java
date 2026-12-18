package com.ce.ide.ui.lifecycle;

import android.app.Activity;
import android.os.SystemClock;
import android.webkit.WebView;
import android.widget.Toast;

import java.util.Locale;

public final class BackNavigator {
    private long armedUntil;
    private Toast toast;

    public void reset() {
        armedUntil = 0;
        if (toast != null) toast.cancel();
        toast = null;
    }

    public void handle(Activity host, WebView web) {
        if (web == null) return;
        web.evaluateJavascript("window.__ceSystemBack?.() === 'home'", result -> {
            if (host.isFinishing() || host.isDestroyed()) return;
            if (!"true".equals(result)) {
                reset();
                return;
            }
            long now = SystemClock.elapsedRealtime();
            if (now < armedUntil) {
                reset();
                host.finishAfterTransition();
                return;
            }
            armedUntil = now + 2000;
            String lang = Locale.getDefault().getLanguage();
            toast = Toast.makeText(host, "zh".equals(lang) ? "再按一次返回键退出"
                    : "ar".equals(lang) ? "اضغط مرة أخرى للخروج" : "Press back again to exit", Toast.LENGTH_SHORT);
            toast.show();
        });
    }
}
