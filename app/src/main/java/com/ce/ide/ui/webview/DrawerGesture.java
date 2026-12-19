package com.ce.ide.ui.webview;

import android.graphics.Rect;
import android.os.Build;
import android.webkit.WebView;

import java.util.ArrayList;

/** System back exclusions for the workbench. Chromium owns gesture recognition. */
public final class DrawerGesture {
    private final WebView view;
    private final float density;
    private boolean enabled;

    public DrawerGesture(WebView view) {
        this.view = view;
        density = view.getResources().getDisplayMetrics().density;
        view.addOnLayoutChangeListener((v,l,t,r,b,ol,ot,or,ob) -> exclusions());
    }

    public void enable(boolean enabled) {
        this.enabled = enabled;
        exclusions();
    }

    private void exclusions() {
        if (Build.VERSION.SDK_INT < 29) return;
        ArrayList<Rect> edges = new ArrayList<>();
        if (enabled) {
            int w = view.getWidth(), mid = view.getHeight()/2;
            int half = Math.min(mid/2, Math.round(96*density)), width = Math.round(32*density);
            if (w > width && half > 0) {
                edges.add(new Rect(0, mid-half, width, mid+half));
                edges.add(new Rect(w-width, mid-half, w, mid+half));
            }
        }
        view.setSystemGestureExclusionRects(edges);
    }
}
