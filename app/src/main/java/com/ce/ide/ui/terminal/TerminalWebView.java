package com.ce.ide.ui.terminal;

import android.content.Context;
import android.view.ActionMode;
import android.webkit.WebView;

/** The terminal implements its own cell-based selection, including scrollback. */
public final class TerminalWebView extends WebView {
    public TerminalWebView(Context context) {
        super(context);
        // Consume WebView's long click without consuming the touch stream that
        // drives native scroll, xterm input and the terminal's selection handles.
        setOnLongClickListener(view -> true);
    }

    @Override public ActionMode startActionMode(ActionMode.Callback callback) {
        return null;
    }

    @Override public ActionMode startActionMode(ActionMode.Callback callback, int type) {
        return null;
    }
}
