package com.ce.ide.ui;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.net.Uri;
import android.os.Bundle;
import android.view.View;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import com.ce.ide.ui.webview.SelectionWebView;
import android.webkit.WebViewClient;
import android.widget.LinearLayout;
import android.widget.Toast;

import com.ce.ide.theme.ActivityPainter;
import com.ce.ide.theme.ThemeResolver;

/** Runs in :pages, with its own WebView storage and no JavaScript bridge. */
public final class ShortcutActivity extends Activity {
    private static boolean configured;
    private WebView web;
    private ShortcutDrawer navigation;
    private boolean zh;
    private boolean dark;
    private int mode;
    private enum Action { CHATS, REFRESH, BROWSER }

    public static boolean allowed(String address) {
        if (address == null || address.indexOf('\\') >= 0) return false;
        Uri url = Uri.parse(address);
        String scheme = url.getScheme();
        return ("https".equals(scheme) || "http".equals(scheme))
                && url.getUserInfo() == null && url.getHost() != null && !url.getHost().isEmpty();
    }

    @Override protected void onCreate(Bundle state) {
        mode = getIntent().getIntExtra("mode",0);
        dark = ThemeResolver.isDark(mode,this);
        setTheme(dark ? android.R.style.Theme_Material_NoActionBar : android.R.style.Theme_Material_Light_NoActionBar);
        super.onCreate(state);
        ActivityPainter.apply(this,dark);
        String address = getIntent().getStringExtra("address");
        if (!allowed(address)) { finish(); return; }
        if (!configured) {
            WebView.setDataDirectorySuffix("pages");
            configured = true;
        }
        zh = "zh".equals(java.util.Locale.getDefault().getLanguage());

        int bg = dark ? 0xff0d0d0d : 0xffffffff;
        int fg = dark ? 0xffeeeeee : 0xff252525;
        LinearLayout layout = new LinearLayout(this);
        layout.setOrientation(LinearLayout.VERTICAL);
        layout.setBackgroundColor(bg);
        LinearLayout bar = new LinearLayout(this);
        bar.setLayoutDirection(View.LAYOUT_DIRECTION_LTR);
        int size = Math.round(48*getResources().getDisplayMetrics().density);
        bar.addView(control(Action.CHATS, fg), size, size);
        bar.addView(new View(this), new LinearLayout.LayoutParams(0, size, 1));
        bar.addView(control(Action.REFRESH, fg), size, size);
        bar.addView(control(Action.BROWSER, fg), size, size);
        layout.addView(bar, -1, size);
        web = new SelectionWebView(this);
        web.setBackgroundColor(bg);
        WebSettings settings = web.getSettings();
        if (android.os.Build.VERSION.SDK_INT >= 29) {
            settings.setForceDark(dark ? WebSettings.FORCE_DARK_ON : WebSettings.FORCE_DARK_OFF);
        }
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        web.setWebViewClient(new WebViewClient() {
            @Override public void onPageStarted(WebView view, String url, android.graphics.Bitmap icon) {
                ((SelectionWebView)view).pageStarting();
            }
            @Override public void onPageFinished(WebView view, String url) {
                if (allowed(url)) ((SelectionWebView)view).installCopyBar(zh);
            }
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return !allowed(request.getUrl().toString());
            }
        });
        layout.addView(web, new LinearLayout.LayoutParams(-1, 0, 1));
        navigation = new ShortcutDrawer(this,layout,web,dark,zh);
        setContentView(navigation);
        setResult(RESULT_OK);
        web.loadUrl(address);
    }

    @Override protected void onActivityResult(int code,int result,android.content.Intent data){
        super.onActivityResult(code,result,data);
        if(code==com.ce.ide.ssh.Ssh.MANAGE&&result==RESULT_OK&&data!=null){setResult(RESULT_OK,data);finish();}
    }

    @Override public void onConfigurationChanged(android.content.res.Configuration config) {
        super.onConfigurationChanged(config);
        if (dark != ThemeResolver.isDark(mode,this)) recreate();
    }

    private View control(Action action, int fg) {
        boolean sidebar = action == Action.CHATS;
        View button = new View(this) {
            final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
            @Override protected void onDraw(Canvas canvas) {
                canvas.scale(getWidth()/48f, getHeight()/48f);
                canvas.scale(.72f,.72f,24,24);
                paint.setStrokeCap(Paint.Cap.ROUND);
                paint.setStrokeWidth(1.65f);
                paint.setStyle(Paint.Style.STROKE);
                paint.setColor(fg);
                if (sidebar) {
                    canvas.drawRoundRect(14,15,34,33,1,1,paint);
                    paint.setStyle(Paint.Style.FILL);
                    canvas.drawRect(14,15,21,33,paint);
                } else if (action == Action.REFRESH) {
                    canvas.drawArc(15,15,33,33,0,315,false,paint);
                    canvas.drawLines(new float[]{31,12,31,18, 31,18,25,18},paint);
                } else {
                    canvas.drawLines(new float[]{19,22,16,22, 16,22,16,34,
                            16,34,32,34, 32,34,32,22, 32,22,29,22, 24,27,24,13,
                            24,13,19,18, 24,13,29,18}, paint);
                }
            }
        };
        button.setContentDescription(sidebar ? (zh ? "会话" : "Chats") : action == Action.REFRESH
                ? (zh ? "刷新" : "Refresh") : (zh ? "在浏览器中打开" : "Open in browser"));
        button.setBackgroundResource(android.R.drawable.list_selector_background);
        button.setOnClickListener(v -> { if (sidebar) drawer(); else if (action == Action.REFRESH) web.reload(); else external(); });
        return button;
    }

    private void drawer() {
        navigation.settle(true);
    }

    private void external() {
        String address = web.getUrl();
        if (!allowed(address)) return;
        com.ce.ide.theme.AppDialogs.builder(this)
                .setTitle(zh ? "在浏览器中打开？" : "Open in browser?")
                .setMessage(address)
                .setNegativeButton(android.R.string.cancel, null)
                .setPositiveButton(zh ? "打开" : "Open", (d, which) -> {
                    try {
                        startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(address))
                                .addCategory(Intent.CATEGORY_BROWSABLE));
                    } catch (RuntimeException error) {
                        Toast.makeText(this, zh ? "未找到可用的浏览器" : "No browser available", Toast.LENGTH_SHORT).show();
                    }
                }).show();
    }

    @Override public void onBackPressed() {
        if (navigation != null && navigation.close()) return;
        if (web != null && web.canGoBack()) web.goBack();
        else finish();
    }

    @Override protected void onDestroy() {
        if (web != null) {
            ((android.view.ViewGroup) web.getParent()).removeView(web);
            web.destroy();
        }
        super.onDestroy();
    }
}
