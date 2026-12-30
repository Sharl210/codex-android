package com.ce.ide.ui.splash;

import android.animation.ObjectAnimator;
import android.app.Activity;
import android.content.Context;
import android.graphics.Color;
import android.os.Build;
import android.view.Gravity;
import android.view.View;
import android.webkit.WebView;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.ProgressBar;
import android.widget.TextView;

import com.ce.ide.R;
import com.ce.ide.theme.ThemeManager;

/** Native startup surface. The diagnostics page is constructed only on failure. */
public final class SplashController {
    public static final int MODE_LOADING = 0;
    public static final int MODE_TRANSIENT = 1;
    public static final int MODE_ERROR = 2;

    private final FrameLayout view;
    private final ImageView mark;
    private final ProgressBar progress;
    private final TextView status;
    private final ObjectAnimator pulse;
    private final ThemeManager theme;
    private WebView diagnostics;
    private SplashRetryListener retryListener;
    private boolean dismissed;
    private int mode = MODE_LOADING;

    public SplashController(Context context, ThemeManager theme) {
        this.theme = theme;
        view = new FrameLayout(context);
        view.setClickable(true);
        mark = new ImageView(context);
        mark.setImageResource(R.drawable.splash_logo);
        // API 31+ already renders the logo in the system starting window.
        // Keeping a second logo in the post-splash overlay caused the launch
        // screen to flash twice. Older Android versions retain the native
        // fallback logo because they have no system splash API.
        mark.setVisibility(Build.VERSION.SDK_INT >= Build.VERSION_CODES.S ? View.GONE : View.VISIBLE);
        int size = Math.round(62 * context.getResources().getDisplayMetrics().density);
        view.addView(mark, new FrameLayout.LayoutParams(size, size, Gravity.CENTER));
        progress = new ProgressBar(context);
        int spinner = Math.round(26 * context.getResources().getDisplayMetrics().density);
        FrameLayout.LayoutParams progressParams = new FrameLayout.LayoutParams(spinner, spinner,
                Gravity.CENTER);
        progressParams.topMargin = Math.round((Build.VERSION.SDK_INT >= 31 ? -18 : 58) * context.getResources().getDisplayMetrics().density);
        view.addView(progress, progressParams);
        status = new TextView(context);
        status.setText("zh".equals(java.util.Locale.getDefault().getLanguage()) ? "正在启动…" : "Starting…");
        status.setTextSize(13);
        status.setGravity(Gravity.CENTER);
        FrameLayout.LayoutParams statusParams = new FrameLayout.LayoutParams(-1,
                Math.round(32 * context.getResources().getDisplayMetrics().density), Gravity.CENTER);
        statusParams.topMargin = Math.round((Build.VERSION.SDK_INT >= 31 ? 24 : 100) * context.getResources().getDisplayMetrics().density);
        view.addView(status, statusParams);
        pulse = ObjectAnimator.ofFloat(mark, View.ALPHA, .72f, 1f);
        pulse.setDuration(1100);
        pulse.setRepeatCount(ObjectAnimator.INFINITE);
        pulse.setRepeatMode(ObjectAnimator.REVERSE);
        refresh();
    }

    public View view() { return view; }
    public int mode() { return mode; }
    public boolean isFatalShown() { return mode == MODE_ERROR; }
    public boolean isDismissed() { return dismissed; }
    public void setRetryListener(SplashRetryListener listener) { retryListener = listener; }

    public void loadInitial() { showLoading(); }

    public void showLoading() {
        setVisible();
        mode = MODE_LOADING;
        if (diagnostics != null) diagnostics.setVisibility(View.GONE);
        progress.setVisibility(View.VISIBLE);
        status.setVisibility(View.VISIBLE);
        mark.setVisibility(Build.VERSION.SDK_INT >= Build.VERSION_CODES.S ? View.GONE : View.VISIBLE);
        if (mark.getVisibility() == View.VISIBLE && !pulse.isStarted()
                && android.animation.ValueAnimator.areAnimatorsEnabled()) pulse.start();
    }

    public void showTransient(String message) {
        if (mode == MODE_LOADING) showProblem(MODE_TRANSIENT, "Restarting Codex", message);
    }

    public void showFatalError(String message) {
        if (!isFatalShown()) showProblem(MODE_ERROR, "Codex failed to start", message);
    }

    private void showProblem(int next, String title, String message) {
        mode = next;
        setVisible();
        pulse.cancel();
        mark.setVisibility(View.GONE);
        progress.setVisibility(View.GONE);
        status.setVisibility(View.GONE);
        if (diagnostics == null) {
            diagnostics = new WebView(view.getContext());
            diagnostics.getSettings().setJavaScriptEnabled(true);
            SplashRetryBridge.bind(diagnostics, view.getContext(), retryListener);
            view.addView(diagnostics, new FrameLayout.LayoutParams(-1, -1));
        }
        diagnostics.setVisibility(View.VISIBLE);
        SplashOverlayHtml.show(diagnostics, title, message, theme.getForegroundHex(),
                theme.getBackgroundHex(), next == MODE_ERROR && retryListener != null);
    }

    public void clearFatal() {
        if (isFatalShown()) showLoading();
    }

    private void setVisible() {
        dismissed = false;
        view.setClickable(true);
        view.animate().cancel();
        view.setAlpha(1f);
        view.setVisibility(View.VISIBLE);
        view.bringToFront();
    }

    public void dismiss() {
        if (dismissed || isFatalShown()) return;
        dismissed = true;
        view.setClickable(false);
        pulse.cancel();
        progress.setVisibility(View.GONE);
        status.setVisibility(View.GONE);
        view.animate().cancel();
        view.animate().alpha(0f).setDuration(100).withEndAction(() -> {
            if (dismissed) view.setVisibility(View.GONE);
        }).start();
    }

    public void refresh() {
        view.setBackgroundColor(theme.getBackgroundColor());
        mark.setColorFilter(Color.parseColor(theme.getForegroundHex()));
        progress.getIndeterminateDrawable().setTint(Color.parseColor(theme.getForegroundHex()));
        status.setTextColor(Color.parseColor(theme.getForegroundHex()));
    }

    public void destroy() {
        pulse.cancel();
        view.animate().cancel();
        if (diagnostics != null) {
            view.removeView(diagnostics);
            diagnostics.destroy();
            diagnostics = null;
        }
    }

    public void installExitAnimation(Activity activity) {
        SplashExitInstaller.install(activity, view);
    }
}
