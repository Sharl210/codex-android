package com.ce.ide.ui.webview;

import android.content.Context;
import android.os.Build;
import android.view.View;
import android.webkit.WebView;

import com.ce.ide.bridge.AndroidBridge;
import com.ce.ide.runtime.RuntimeConfig;
import com.ce.ide.theme.ThemeManager;

/** Creates and hardware-configures the host WebView. */
public final class WebViewFactory {

    private WebViewFactory() {
    }

    public static WebView create(Context context, AndroidBridge bridge, ThemeManager theme) {
        WebView view = new SelectionWebView(context);
        view.setBackgroundColor(theme.getBackgroundColor());
        view.setFocusable(true);
        view.setFocusableInTouchMode(true);
        // Do not request focus during construction.  Android WebView otherwise
        // promotes the first HTML button into a visible focus ring before the
        // page has finished its first layout.  Touch and keyboard interaction
        // still request focus when the user enters an editable surface.
        view.clearFocus();
        com.ce.ide.core.BackgroundProtection.applyLayer(view);
        view.addJavascriptInterface(bridge, bridge.getRawInterfaceName());

        WebSettingsFactory.configure(view);

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.KITKAT) {
            WebView.setWebContentsDebuggingEnabled(RuntimeConfig.DEBUG);
        }
        return view;
    }
}
