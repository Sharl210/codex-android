package com.ce.ide.ui.webview;

import android.graphics.Rect;
import android.os.Build;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewConfiguration;
import android.webkit.WebView;

import java.util.ArrayList;
import java.util.function.Consumer;

/** Observe motion before Chromium hands the stream to its compositor. */
public final class DrawerGesture implements View.OnTouchListener {
    private final WebView view;
    private final Consumer<Boolean> open;
    private final float density;
    private final int slop;
    private final boolean both;
    private boolean enabled, tracking, claimed, left;
    private float x, y;

    public DrawerGesture(WebView view, boolean both, Consumer<Boolean> open) {
        this.view = view;
        this.open = open;
        this.both = both;
        density = view.getResources().getDisplayMetrics().density;
        slop = ViewConfiguration.get(view.getContext()).getScaledTouchSlop();
        view.setOnTouchListener(this);
        view.addOnLayoutChangeListener((v,l,t,r,b,ol,ot,or,ob) -> exclusions());
    }

    public void enable(boolean enabled) {
        this.enabled = enabled;
        if (!enabled) tracking = false;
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
                if (both) edges.add(new Rect(w-width, mid-half, w, mid+half));
            }
        }
        view.setSystemGestureExclusionRects(edges);
    }

    @Override public boolean onTouch(View v, MotionEvent event) {
        int action = event.getActionMasked();
        if (action == MotionEvent.ACTION_DOWN) {
            v.requestFocus(View.FOCUS_DOWN);
            claimed = false;
            x = event.getX();
            y = event.getY();
            // The main WebView owns continuous drag and nested scrolling.
            if (open == null) return false;
            float edge = Math.min(88*density, v.getWidth() * .24f);
            left = x <= edge;
            tracking = enabled && (left || (both && x >= v.getWidth()-edge))
                    && y >= 8*density && y < v.getHeight()-20*density;
            return false;
        }
        if (claimed) return true;
        if (action != MotionEvent.ACTION_MOVE || event.getPointerCount() != 1) {
            tracking = false;
            return false;
        }
        if (!tracking) return false;
        float dx = (event.getX()-x)*(left ? 1 : -1);
        float dy = Math.abs(event.getY()-y);
        if (Math.max(Math.abs(dx),dy) < slop) return false;
        if (dx < -2*slop || (dy > Math.max(24*density, 2*slop) && dy > dx*1.6f)) {
            tracking = false;
            return false;
        }
        if (dx < Math.max(22*density, 2*slop) || dy > dx*1.15f) return false;
        tracking = false;
        claimed = true;
        MotionEvent cancel = MotionEvent.obtain(event);
        cancel.setAction(MotionEvent.ACTION_CANCEL);
        view.onTouchEvent(cancel);
        cancel.recycle();
        open.accept(left);
        return true;
    }
}
