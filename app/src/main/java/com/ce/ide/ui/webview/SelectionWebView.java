package com.ce.ide.ui.webview;

import android.content.Context;
import android.graphics.Rect;
import android.view.ActionMode;
import android.view.Menu;
import android.view.MenuItem;
import android.view.View;
import android.webkit.WebView;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;

public final class SelectionWebView extends WebView {
    private boolean barReady;

    public SelectionWebView(Context context) {
        super(context);
    }

    public void pageStarting() {
        barReady = false;
    }

    public void checkSelectionBar() {
        evaluateJavascript("!!document.getElementById('ce-selection-bar')", result -> barReady = "true".equals(result));
    }

    public void installCopyBar(boolean chinese) {
        try (InputStream input = getContext().getAssets().open("web/__ce_selection.js");
             ByteArrayOutputStream data = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[4096];
            for (int n; (n = input.read(buffer)) >= 0;) data.write(buffer, 0, n);
            String script = data.toString("UTF-8").replace("document.currentScript?.lang || document.documentElement.lang",
                    chinese ? "'zh'" : "'en'");
            evaluateJavascript(script, ignored -> checkSelectionBar());
        } catch (java.io.IOException ignored) {
            barReady = false;
        }
    }

    @Override public ActionMode startActionMode(ActionMode.Callback callback, int type) {
        if (type != ActionMode.TYPE_FLOATING || !barReady || onCheckIsTextEditor()
                || getHitTestResult().getType() == HitTestResult.EDIT_TEXT_TYPE) {
            return super.startActionMode(callback, type);
        }
        // Chromium keeps selection handles alive only while the action mode is active.
        return super.startActionMode(new ActionMode.Callback2() {
            private void hide(Menu menu) {
                for (int i = 0; i < menu.size(); i++) menu.getItem(i).setVisible(false);
            }
            @Override public boolean onCreateActionMode(ActionMode mode, Menu menu) {
                boolean created = callback.onCreateActionMode(mode, menu);
                hide(menu);
                return created;
            }
            @Override public boolean onPrepareActionMode(ActionMode mode, Menu menu) {
                callback.onPrepareActionMode(mode, menu);
                hide(menu);
                return true;
            }
            @Override public boolean onActionItemClicked(ActionMode mode, MenuItem item) {
                return callback.onActionItemClicked(mode, item);
            }
            @Override public void onDestroyActionMode(ActionMode mode) {
                callback.onDestroyActionMode(mode);
            }
            @Override public void onGetContentRect(ActionMode mode, View view, Rect rect) {
                if (callback instanceof ActionMode.Callback2) {
                    ((ActionMode.Callback2) callback).onGetContentRect(mode, view, rect);
                } else super.onGetContentRect(mode, view, rect);
            }
        }, type);
    }
}
