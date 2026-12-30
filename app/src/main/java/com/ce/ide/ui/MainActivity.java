package com.ce.ide.ui;

import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.content.ActivityNotFoundException;
import android.provider.MediaStore;
import android.content.ClipData;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebView;
import android.widget.FrameLayout;

import java.util.ArrayList;
import java.util.List;

import com.ce.ide.bridge.AndroidBridge;
import com.ce.ide.core.CoreRuntimeState;
import com.ce.ide.core.CoreServiceLauncher;
import com.ce.ide.oauth.OAuthManager;
import com.ce.ide.runtime.RuntimeManager;
import com.ce.ide.core.BackgroundProtection;
import com.ce.ide.core.RootProtection;
import com.ce.ide.shell.ShizukuBridge;
import com.ce.ide.theme.ThemeManager;
import com.ce.ide.ui.lifecycle.AppLifecycle;
import com.ce.ide.ui.lifecycle.BackNavigator;
import com.ce.ide.ui.terminal.TerminalPanel;
import com.ce.ide.ui.lifecycle.ThemeRefresher;
import com.ce.ide.ui.splash.SplashController;
import com.ce.ide.ui.webview.AgyWebChromeClient;
import com.ce.ide.ui.webview.DesktopModePrefs;
import com.ce.ide.ui.webview.WebViewHost;
import com.ce.ide.util.ViewParams;

/**
 * Activity host: builds the WebView, starts CoreServerService, shows the
 * native splash until the core UI has rendered, and wires theming/OAuth.
 * All logic lives in the helper classes; this only wires them and polls.
 */
public class MainActivity extends Activity
        implements WebViewHost.Listener, AgyWebChromeClient.FileChooserCallback {

    private static final String TAG = "MainActivity";
    public static final String EXTRA_APPLY_OTA_UPDATE = "com.ce.ide.extra.APPLY_OTA_UPDATE";
    private static final int REQUEST_STORAGE = 100;
    private static final int REQUEST_FILE_CHOOSER = 1002;
    private static final int REQUEST_PHOTOS = 1005;
    private static final int REQUEST_AUDIO_PERMISSION = 1003;
    private static final int REQUEST_DIRECTORY_PICKER = 1004;
    private static final long SPLASH_TIMEOUT_MS = 45000;
    private static final long POLL_BOOT_MS = 60;
    private static final long POLL_STEADY_MS = 1000;

    public static volatile MainActivity activeActivity;

    private ValueCallback<Uri[]> filePathCallback;
    private int activeFileRequest;
    private android.webkit.PermissionRequest pendingWebPermissionRequest;
    private String pendingMicJsCallbackId;
    private String pendingDirectoryJsCallbackId;
    private String pendingOption;
    private static final int OPTION_PERMISSION = 8140;
    private static final int OPTION_SETTINGS = 8141;

    private ThemeManager themeManager;
    private OAuthManager oauthManager;
    private RuntimeManager runtimeManager;
    private ShizukuBridge shizukuBridge;
    private AndroidBridge androidBridge;
    private WebViewHost webViewHost;
    private SplashController splash;
    private RecentHome recentHome;
    private static final int REQUEST_SHORTCUT = 8142;
    private FrameLayout rootLayout;

    private String currentThread="";
    public void manageSsh(String thread,String busy) {
        if(!hasWindowFocus())return;
        currentThread=thread;
        com.ce.ide.ssh.Navigation.open(this,themeManager.isDark(),thread,busy);
    }

    public void openShortcut(String address, String rows,String thread,String busy) {
        if (!hasWindowFocus()) return;
        Bundle navigation = new Bundle();
        navigation.putString("thread",thread);
        navigation.putString("busy",busy);
        navigation.putBinder("rows", new ShortcutDrawer.Labels(rows));
        startActivityForResult(new Intent(this, ShortcutActivity.class).putExtras(navigation)
                .putExtra("address", address).putExtra("mode", themeManager.mode()), REQUEST_SHORTCUT);
    }

    public void openRemote(String tool,String host,String identity,String path) {
        WebView web=getWebView();
        if(web==null)return;
        org.json.JSONArray args=new org.json.JSONArray().put(tool).put(host).put(identity).put(path);
        web.post(()->web.evaluateJavascript("window.__ceRemote?.(..."+args+")",null));
    }
    public void shareChat(String title, String text) {
        if (!hasWindowFocus()) return;
        Intent send = new Intent(Intent.ACTION_SEND).setType("text/plain")
                .putExtra(Intent.EXTRA_SUBJECT, title).putExtra(Intent.EXTRA_TEXT, text);
        try {
            startActivity(Intent.createChooser(send, title));
        } catch (RuntimeException error) {
            android.widget.Toast.makeText(this, "无法分享，请尝试复制对话", android.widget.Toast.LENGTH_LONG).show();
        }
    }
    public final com.ce.ide.ssh.FileBridge fileBridge=new com.ce.ide.ssh.FileBridge(this);
    private TerminalPanel terminalPanel;
    private ChromiumPanel browser;
    public volatile String browserStatus="cold";
    public void startBrowser(){
        if(browser!=null||isFinishing()||isDestroyed())return;
        browserStatus="starting";
        browser=new ChromiumPanel(this, value->{
            if(value.startsWith("pick:")){
                android.webkit.WebView page=webViewHost.getWebView();
                if(page!=null)page.evaluateJavascript("window.__ceNativePick?.("+org.json.JSONObject.quote(value)+")",null);
            }else browserStatus=value;
        });
        rootLayout.addView(browser,new FrameLayout.LayoutParams(-1,-1));
    }
    public void positionBrowser(String id,boolean locked,boolean pick,int x,int y,int width,int height){
        if(browser==null)return;
        android.webkit.WebView view=webViewHost==null?null:webViewHost.getWebView();
        if(view==null||id.isEmpty()){browser.place("",false,false,null);return;}
        FrameLayout.LayoutParams bounds=new FrameLayout.LayoutParams(
            Math.round(width*view.getWidth()/10000f),Math.round(height*view.getHeight()/10000f));
        bounds.gravity=android.view.Gravity.TOP|android.view.Gravity.LEFT;
        bounds.leftMargin=view.getLeft()+Math.round(x*view.getWidth()/10000f);
        bounds.topMargin=view.getTop()+Math.round(y*view.getHeight()/10000f);
        browser.place(id,locked,pick,bounds);
        DisplayRate.request(browser,getWindow().getAttributes().preferredRefreshRate);
    }
    private final BackNavigator backNavigator = new BackNavigator();

    public void positionTerminal(String path, int x, int y, int width, int height, String thread, String target) {
        android.webkit.WebView view = webViewHost == null ? null : webViewHost.getWebView();
        if (path.isEmpty() || view == null) {
            if (terminalPanel != null) terminalPanel.hide();
            return;
        }
        if (terminalPanel != null && !terminalPanel.matches(path)) clearTerminal();
        if (terminalPanel == null) {
            terminalPanel = new TerminalPanel(this, rootLayout, path, () -> {
                clearTerminal();
                view.evaluateJavascript("window.dispatchEvent(new Event('ce:terminal-close'))", null);
            });
        }
        FrameLayout.LayoutParams bounds = new FrameLayout.LayoutParams(
                Math.round(width * view.getWidth() / 10000f), Math.round(height * view.getHeight() / 10000f));
        bounds.gravity = android.view.Gravity.TOP | android.view.Gravity.LEFT;
        bounds.leftMargin = view.getLeft() + Math.round(x * view.getWidth() / 10000f);
        bounds.topMargin = view.getTop() + Math.round(y * view.getHeight() / 10000f);
        terminalPanel.target(thread, target);
        terminalPanel.place(bounds);
    }

    private void clearTerminal() {
        if (terminalPanel != null) terminalPanel.dispose();
        terminalPanel = null;
    }

    private boolean appLoaded = false;
    private int loadedGeneration = -1;
    private final long startup = android.os.SystemClock.elapsedRealtime();
    private long splashDeadline;
    private boolean composerReported;

    private final Handler handler = new Handler(Looper.getMainLooper());

    /**
     * Runs for the whole activity life: it drives the splash, loads the app on
     * ready, and keeps watching for a post-ready core death.
     */
    private final Runnable pollServer = new Runnable() {
        @Override
        public void run() {
            watchCore();
            handler.postDelayed(this, appLoaded ? POLL_STEADY_MS : POLL_BOOT_MS);
        }
    };

    private void watchCore() {
        String error = CoreRuntimeState.lastError;
        if (error != null) {
            if (recentHome != null) recentHome.close();
            if (CoreRuntimeState.restarting) {
                splash.showTransient(error);
            } else {
                splash.showFatalError(error);
            }
            return;
        }
        if (CoreRuntimeState.serverUrl != null && webViewHost != null) {
            int generation = CoreRuntimeState.readyGeneration;
            if (!appLoaded || (loadedGeneration > 0 && generation != loadedGeneration)) {
                appLoaded = true;
                loadedGeneration = generation;
                splash.clearFatal();
                if (generation > 1) {
                    splash.showLoading();
                }
                Log.i(TAG, "Core ready ms=" + (android.os.SystemClock.elapsedRealtime() - startup));
                webViewHost.loadApp();
                handler.postDelayed(new Runnable() {
                    @Override
                    public void run() {
                        if (appLoaded && generation == loadedGeneration && !splash.isFatalShown() && !splash.isDismissed()) {
                            Log.w(TAG, "watchdog: auto-dismissing splash after timeout");
                            dismissSplash();
                        }
                    }
                }, 10000);
            }
            return;
        }
        if (CoreRuntimeState.serverUrl == null && !splash.isFatalShown()
                && System.currentTimeMillis() > splashDeadline) {
            showFatalError("core did not start within " + (SPLASH_TIMEOUT_MS / 1000) + "s");
        }
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        activeActivity = this;
        requestWindowFeature(Window.FEATURE_NO_TITLE);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);

        themeManager = new ThemeManager(this);
        themeManager.applyToActivity(this);
        getWindow().setBackgroundDrawable(new android.graphics.drawable.ColorDrawable(themeManager.getBackgroundColor()));

        rootLayout = new FrameLayout(this);
        rootLayout.setBackgroundColor(themeManager.getBackgroundColor());
        rootLayout.setFocusableInTouchMode(true);
        setContentView(rootLayout);
        rootLayout.requestFocus();

        splash = new SplashController(this, themeManager);
        splash.setRetryListener(this::retryCore);
        rootLayout.addView(splash.view(), ViewParams.full());
        splash.loadInitial();

        receiveProtectionTap(getIntent());
        boolean recent = !returnToChat && Intent.ACTION_MAIN.equals(getIntent().getAction())
                && !getIntent().hasExtra(EXTRA_APPLY_OTA_UPDATE) && !DesktopModePrefs.isDesktopMode(this)
                && new java.io.File(getFilesDir(), ".codex/auth.json").isFile()
                && new java.io.File(getFilesDir(), ".codex/state_5.sqlite").isFile();
        if (recent) {
            recentHome = new RecentHome(this, themeManager, new RecentHome.Listener() {
                @Override public void displayed() {
                    Log.i(TAG, "Recent list drawn ms=" + (android.os.SystemClock.elapsedRealtime() - startup));
                }

                @Override public void closed() { recentHome = null; }

                @Override public void open(String destination) {
                    WebView web = getWebView();
                    if (web == null || !com.ce.ide.util.LoopbackHost.isCoreOriginUrl(
                            web.getUrl(), androidBridge.getEnginePort())) return;
                    web.evaluateJavascript("window.__ceOpenStartup?.(" +
                            org.json.JSONObject.quote(destination) + ")", null);
                }
            });
            rootLayout.addView(recentHome, ViewParams.full());
        } else {
            splash.installExitAnimation(this);
        }

        splashDeadline = System.currentTimeMillis() + SPLASH_TIMEOUT_MS;
        startCoreService();
        // Schedule renderer setup after the first traversal. Removing an
        // OnDrawListener during dispatch is forbidden on Android.
        rootLayout.getViewTreeObserver().addOnPreDrawListener(new android.view.ViewTreeObserver.OnPreDrawListener() {
            @Override public boolean onPreDraw() {
                rootLayout.getViewTreeObserver().removeOnPreDrawListener(this);
                rootLayout.post(() -> {
                    if (isDestroyed() || isFinishing()) return;
                    Log.i(TAG, "Startup surface first traversal ms="
                            + (android.os.SystemClock.elapsedRealtime() - startup));
                    requestStoragePermissions();
                    attachWorkbench();
                });
                return true;
            }
        });
        handleUpdateNotificationIntent(getIntent());
    }

    public static void onCoreReady() {
        MainActivity activity = activeActivity;
        if (activity == null) return;
        activity.handler.post(() -> {
            if (activity != activeActivity || !activity.foreground || activity.isDestroyed()
                    || activity.isFinishing() || activity.webViewHost == null) return;
            activity.watchCore();
        });
    }

    private void attachWorkbench() {
        if (isDestroyed() || isFinishing() || webViewHost != null) return;
        oauthManager = new OAuthManager();
        runtimeManager = new RuntimeManager(this);
        shizukuBridge = new ShizukuBridge(this);
        androidBridge = new AndroidBridge(this, runtimeManager, shizukuBridge, oauthManager, themeManager);
        androidBridge.setActivity(this);
        webViewHost = new WebViewHost(this, themeManager, oauthManager, androidBridge, this);
        webViewHost.setListener(this);
        WebView web = webViewHost.getWebView();
        rootLayout.addView(web, 0, ViewParams.full());
        com.ce.ide.update.AppUpdateManager.getInstance(this).attachWebView(web);
        Log.i(TAG, "WebView attached ms=" + (android.os.SystemClock.elapsedRealtime() - startup));
        if (foreground) {
            AppLifecycle.resume(web);
            syncDisplayRate();
            refreshOptions();
            handler.removeCallbacks(pollServer);
            pollServer.run();
        } else {
            AppLifecycle.pauseTimers(web);
        }
    }

    private void startCoreService() {
        try {
            CoreServiceLauncher.start(this);
        } catch (Exception e) {
            showFatalError("cannot start core service: "
                    + (e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage()));
        }
    }

    /** Keep the splash visible and replace it with a readable failure message. */
    public void showFatalError(String message) {
        if (recentHome != null) recentHome.close();
        splash.showFatalError(message);
    }

    /** Retry stops the old service cleanly and restarts it after port release. */
    private void retryCore() {
        splash.clearFatal();
        appLoaded = false;
        loadedGeneration = -1;
        splashDeadline = System.currentTimeMillis() + SPLASH_TIMEOUT_MS;
        splash.showLoading();
        CoreServiceLauncher.stop(this);
        handler.postDelayed(this::startCoreService, 900);
    }

    @Override
    public void onPageFinished(String url) {
        Log.i(TAG, "onPageFinished " + com.ce.ide.util.CoreUrl.stripUrlSecrets(url));
        Log.i(TAG,"WebView page finished ms="+(android.os.SystemClock.elapsedRealtime()-startup));
        WebView wv = getWebView();
        syncDisplayRate();
        com.ce.ide.update.AppUpdateManager.getInstance(this).onWebViewPageFinished(wv);
        deliverProtectionTap();
    }

    public WebView getWebView() {
        return webViewHost != null ? webViewHost.getWebView() : null;
    }

    private boolean returnToChat, sendingTap, retryTap;

    private void receiveProtectionTap(Intent intent) {
        if (!com.ce.ide.core.ForegroundNotification.OPEN_CONVERSATION.equals(intent.getAction())) return;
        intent.setAction(Intent.ACTION_MAIN);
        returnToChat = true;
        if (recentHome != null) recentHome.close();
        deliverProtectionTap();
    }

    // A newly created WebView can finish loading before the workbench is mounted.
    private void deliverProtectionTap() {
        if (!returnToChat || !foreground || !appLoaded || isDestroyed()) return;
        if (sendingTap) {
            retryTap = true;
            return;
        }
        WebView web = getWebView();
        if (web == null || !com.ce.ide.util.LoopbackHost.isCoreOriginUrl(
                web.getUrl(), androidBridge.getEnginePort())) return;
        sendingTap = true;
        retryTap = false;
        int generation = loadedGeneration;
        web.evaluateJavascript("window.__ceProtectionTap?.() === true", result -> {
            sendingTap = false;
            if (generation == loadedGeneration && "true".equals(result)) returnToChat = false;
            else if (retryTap || generation != loadedGeneration) deliverProtectionTap();
        });
    }

    private void handleUpdateNotificationIntent(Intent intent) {
        if (intent != null && intent.getBooleanExtra(EXTRA_APPLY_OTA_UPDATE, false)) {
            String nonce = intent.getStringExtra(com.ce.ide.update.AppUpdateManager.EXTRA_OTA_NONCE);
            intent.removeExtra(EXTRA_APPLY_OTA_UPDATE);
            intent.removeExtra(com.ce.ide.update.AppUpdateManager.EXTRA_OTA_NONCE);
            if (com.ce.ide.update.AppUpdateManager.isValidOtaNonce(nonce)) {
                handler.postDelayed(() -> com.ce.ide.update.AppUpdateManager.getInstance(this).applyUpdate(), 250);
            }
        }
    }

    /** Idempotent; called by AndroidBridge.onUiReady() on the main thread. */
    public void dismissSplash() {
        deliverProtectionTap();
        if (splash == null || splash.isDismissed() || splash.isFatalShown() || isDestroyed()) return;
        Log.i(TAG, "First UI ms=" + (android.os.SystemClock.elapsedRealtime() - startup));
        splash.dismiss();
        if (recentHome != null) {
            splash.view().setVisibility(android.view.View.GONE);
            // The login and recovery pages never send a home signal.
            handler.postDelayed(() -> {
                if (recentHome != null && !recentHome.isReady()) recentHome.close();
            }, 10000);
        }
    }

    public void onHomeReady() {
        deliverProtectionTap();
        if (recentHome == null || splash.isFatalShown() || !appLoaded) return;
        dismissSplash();
        WebView web = getWebView();
        if (web == null) return;
        web.postVisualStateCallback(loadedGeneration, new WebView.VisualStateCallback() {
            @Override public void onComplete(long generation) {
                if (generation != loadedGeneration || recentHome == null || isDestroyed()) return;
                Log.i(TAG, "Workbench history drawn ms=" + (android.os.SystemClock.elapsedRealtime() - startup));
                recentHome.workbenchReady();
            }
        });
    }

    public void onComposerReady() {
        if (composerReported || splash == null || splash.isFatalShown() || !appLoaded) return;
        dismissSplash();
        composerReported = true;
        Log.i(TAG, "Composer ready ms=" + (android.os.SystemClock.elapsedRealtime() - startup));
        reportFullyDrawn();
    }

    public boolean isDesktopMode() {
        return webViewHost != null ? webViewHost.isDesktopMode() : DesktopModePrefs.isDesktopMode(this);
    }

    public void setDesktopMode(boolean enabled) {
        if (webViewHost != null) {
            webViewHost.setDesktopMode(enabled);
        } else {
            DesktopModePrefs.setDesktopMode(this, enabled);
        }
    }

    @Override
    protected void onDestroy() {
        com.ce.ide.ssh.TransferService.detach(this);
        if(browser!=null){browser.dispose();browser=null;}
        clearTerminal();
        if (activeActivity == this) {
            activeActivity = null;
        }
        if (pendingWebPermissionRequest != null) {
            try {
                pendingWebPermissionRequest.deny();
            } catch (Throwable ignored) {
            }
            pendingWebPermissionRequest = null;
        }
        if (filePathCallback != null) {
            try {
                filePathCallback.onReceiveValue(null);
            } catch (Throwable ignored) {
            }
            filePathCallback = null;
        }
        WebView wv = getWebView();
        com.ce.ide.update.AppUpdateManager.getInstance(this).detachWebView(wv);
        if (androidBridge != null) {
            androidBridge.setCoreOriginActive(false);
            androidBridge.setActivity(null);
        }
        AppLifecycle.destroy(handler);
        if (recentHome != null) recentHome.close();
        if (splash != null) splash.destroy();
        if (webViewHost != null) {
            webViewHost.destroy();
            webViewHost = null;
        }
        super.onDestroy();
    }

    @Override
    public void onTrimMemory(int level) {
        super.onTrimMemory(level);
        AppLifecycle.trimMemory(level, handler, webViewHost);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        receiveProtectionTap(intent);
        com.ce.ide.ssh.TransferService.attach(this,intent);
        handleUpdateNotificationIntent(intent);
    }

    private boolean foreground;
    public boolean isForeground() { return foreground; }
    private void syncDisplayRate(){
        float hz=DisplayRate.apply(getWindow(),foreground);
        WebView page=getWebView();
        if(page!=null){
            DisplayRate.request(page,hz);
            page.evaluateJavascript("window.__ceDisplayHz="+hz+";window.dispatchEvent(new Event('ce:display-rate'));",null);
        }
        if(terminalPanel!=null)terminalPanel.refreshRate(hz);
    }
    @Override
    public void onWindowFocusChanged(boolean focus){
        super.onWindowFocusChanged(focus);
        if(focus&&foreground)syncDisplayRate();
    }

    @Override
    public void onConfigurationChanged(Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        syncDisplayRate();
        if (terminalPanel != null) terminalPanel.refreshTheme();
        com.ce.ide.ui.webview.LocalAssetServer.setHostLocaleHint(
                com.ce.ide.core.CoreEnvironment.resolveSystemLocaleTag());
        refreshTheme();
    }

    @Override
    protected void onPause() {
        foreground=false;
        syncDisplayRate();
        super.onPause();
        com.ce.ide.update.AppUpdateManager.getInstance(this).onActivityPaused();
        if (appLoaded) {
            handler.removeCallbacks(pollServer);
        }
        if (webViewHost != null) {
            AppLifecycle.pauseTimers(webViewHost.getWebView());
        }
    }

    @Override
    protected void onStop() {
        super.onStop();
        handler.removeCallbacks(pollServer);
        com.ce.ide.theme.LauncherIconSwitcher.onAppBackgrounded(this);
        if (webViewHost != null) {
            AppLifecycle.pauseTimers(webViewHost.getWebView());
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        com.ce.ide.ssh.TransferService.attach(this,getIntent());
        foreground=true;
        syncDisplayRate();
        activeActivity = this;
        handler.removeCallbacks(pollServer);
        handler.post(pollServer);
        if (webViewHost != null) {
            AppLifecycle.resume(webViewHost.getWebView());
            deliverProtectionTap();
        }
        com.ce.ide.update.AppUpdateManager.getInstance(this).onActivityResumed(this, getWebView());
        refreshTheme();
        refreshOptions();
    }

    private boolean exempt() {
        return getSystemService(android.os.PowerManager.class).isIgnoringBatteryOptimizations(getPackageName());
    }

    private void refreshOptions() {
        WebView view = getWebView();
        if (view == null) return;
        BackgroundProtection.refresh();
        BackgroundProtection.applyLayer(view);
        if (terminalPanel != null) terminalPanel.refreshLayer();
        org.json.JSONObject data = new org.json.JSONObject();
        try {
            for (String key : new String[]{"gpu", "wake", "wakeSsh", "audio", "location", "overlay"}) {
                data.put(key, BackgroundProtection.prefs(this).getBoolean(key, false));
            }
            data.put("battery", exempt());
            data.put("notify", getSystemService(android.app.NotificationManager.class).areNotificationsEnabled());
            RootProtection.describe(this, data);
            com.ce.ide.core.TaskProtection.describe(this, data);
            com.ce.ide.core.WakeProtection.describe(data);
            data.put("busy", pendingOption != null || RootProtection.busy());
            view.evaluateJavascript("window.__ceOptions?.(" + data + ")", null);
        } catch (org.json.JSONException error) {
            Log.w(TAG, "Options", error);
        }
    }

    private boolean allowed(String permission) {
        return checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED;
    }

    private void optionSettings(String action, boolean withPackage) {
        Intent intent = new Intent(action);
        if (withPackage) intent.setData(Uri.parse("package:" + getPackageName()));
        intent.putExtra(android.provider.Settings.EXTRA_APP_PACKAGE, getPackageName());
        startActivityForResult(intent, OPTION_SETTINGS);
    }

    public void option(String key, boolean on) {
        if (key == null || isFinishing() || isDestroyed()) return;
        if (pendingOption != null || key.isEmpty()) {
            refreshOptions();
            return;
        }
        if(key.startsWith("wake.")){
            com.ce.ide.core.WakeProtection.action(key.substring(5));
            refreshOptions();return;
        }
        if (RootProtection.request(this, key, on, this::refreshOptions)) return;
        pendingOption = key;
        try {
            switch (key) {
                case "battery":
                    optionSettings(exempt() ? android.provider.Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS
                            : android.provider.Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, !exempt());
                    return;
                case "notify":
                    if (on && Build.VERSION.SDK_INT >= 33 && !allowed("android.permission.POST_NOTIFICATIONS")) {
                        requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, OPTION_PERMISSION);
                    } else optionSettings(android.provider.Settings.ACTION_APP_NOTIFICATION_SETTINGS, false);
                    return;
                case "overlay":
                    if (on && !android.provider.Settings.canDrawOverlays(this)) {
                        optionSettings(android.provider.Settings.ACTION_MANAGE_OVERLAY_PERMISSION, true);
                        return;
                    }
                    break;
                case "location":
                    if (on && !allowed("android.permission.ACCESS_COARSE_LOCATION")) {
                        requestPermissions(new String[]{"android.permission.ACCESS_COARSE_LOCATION"}, OPTION_PERMISSION);
                        return;
                    }
                    if (on && Build.VERSION.SDK_INT >= 29 && !allowed("android.permission.ACCESS_BACKGROUND_LOCATION")) {
                        if (Build.VERSION.SDK_INT == 29) {
                            requestPermissions(new String[]{"android.permission.ACCESS_BACKGROUND_LOCATION"}, OPTION_PERMISSION);
                        } else optionSettings(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS, true);
                        return;
                    }
                    if (on && !BackgroundProtection.granted(this, key)) {
                        optionSettings(android.provider.Settings.ACTION_LOCATION_SOURCE_SETTINGS, false);
                        return;
                    }
                    break;
                case "gpu": case "wake": case "wakeSsh": case "audio": break;
                default: pendingOption = null; refreshOptions(); return;
            }
            finishOption(on);
        } catch (RuntimeException error) {
            Log.w(TAG, "Options", error);
            pendingOption = null;
            refreshOptions();
            android.widget.Toast.makeText(this, "无法打开此项，请检查系统权限", 0).show();
        }
    }

    private void finishOption(boolean on) {
        String key = pendingOption;
        pendingOption = null;
        if (key != null && !"battery".equals(key) && !"notify".equals(key)) {
            boolean enable = on && ("gpu".equals(key) || BackgroundProtection.available())
                    && BackgroundProtection.granted(this, key);
            BackgroundProtection.prefs(this).edit().putBoolean(key, enable).apply();
            refreshOptions();
            if (on && !BackgroundProtection.prefs(this).getBoolean(key, false)) {
                android.widget.Toast.makeText(this, "未开启，请检查权限和系统服务", 0).show();
            }
        } else refreshOptions();
    }

    private void refreshTheme() {
        ThemeRefresher.refresh(this, themeManager, rootLayout, splash, webViewHost);
        rootLayout.post(() -> { if (!isDestroyed()) com.ce.ide.theme.AppIcons.sync(this); });
        if (webViewHost != null && webViewHost.getWebView() != null) {
            String resolved = themeManager != null ? themeManager.getTheme() : "dark";
            webViewHost.getWebView().evaluateJavascript(
                    "window.__CE_RESOLVED_THEME__='" + resolved + "'; window.__ceOnSystemThemeChanged && window.__ceOnSystemThemeChanged();", null);
        }
    }

    @Override
    public void onBackPressed() {
        if (recentHome != null && recentHome.getParent() != null) {
            if (!recentHome.back()) moveTaskToBack(true);
            return;
        }
        backNavigator.handle(this, webViewHost == null ? null : webViewHost.getWebView());
    }

    @Override
    public boolean dispatchKeyEvent(android.view.KeyEvent event) {
        if (event.getKeyCode() != android.view.KeyEvent.KEYCODE_BACK) {
            return super.dispatchKeyEvent(event);
        }
        if (event.getAction() == android.view.KeyEvent.ACTION_UP && !event.isCanceled()) {
            onBackPressed();
        }
        return true;
    }

    @Override
    public boolean dispatchTouchEvent(android.view.MotionEvent event) {
        if (event.getActionMasked() == android.view.MotionEvent.ACTION_DOWN) backNavigator.reset();
        return super.dispatchTouchEvent(event);
    }

    private void requestStoragePermissions() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            try {
                if (!android.os.Environment.isExternalStorageManager()) {
                    Intent intent = new Intent(
                            android.provider.Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION);
                    intent.setData(Uri.parse("package:" + getPackageName()));
                    startActivity(intent);
                }
            } catch (Exception e) {
                try {
                    startActivity(new Intent(
                            android.provider.Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION));
                } catch (Exception ignored) {
                }
            }
        } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            if (checkSelfPermission(android.Manifest.permission.READ_EXTERNAL_STORAGE)
                    != PackageManager.PERMISSION_GRANTED
                    || checkSelfPermission(android.Manifest.permission.WRITE_EXTERNAL_STORAGE)
                    != PackageManager.PERMISSION_GRANTED) {
                requestPermissions(new String[]{
                        android.Manifest.permission.READ_EXTERNAL_STORAGE,
                        android.Manifest.permission.WRITE_EXTERNAL_STORAGE
                }, REQUEST_STORAGE);
            }
        }
    }

    private boolean openPhotos(boolean multiple) {
        Intent picker = new Intent(MediaStore.ACTION_PICK_IMAGES).setType("image/*");
        if (multiple) {
            if (android.os.Build.VERSION.SDK_INT >= 33) {
                picker.putExtra(MediaStore.EXTRA_PICK_IMAGES_MAX, MediaStore.getPickImagesMaxLimit());
            } else {
                picker.putExtra(MediaStore.EXTRA_PICK_IMAGES_MAX, 150);
            }
            picker.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
        }
        Intent gallery = new Intent(Intent.ACTION_PICK)
                .setDataAndType(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, "image/*")
                .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, multiple);
        Intent images = new Intent(Intent.ACTION_GET_CONTENT).setType("image/*")
                .addCategory(Intent.CATEGORY_OPENABLE)
                .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, multiple);
        for (Intent intent : new Intent[]{picker, gallery, images}) {
            try {
                startActivityForResult(intent, REQUEST_PHOTOS);
                return true;
            } catch (ActivityNotFoundException | SecurityException unavailable) {
                Log.i(TAG, "Photo provider unavailable: " + intent.getAction());
            }
        }
        return false;
    }

    @Override
    public boolean onShowFileChooser(WebView webView, ValueCallback<Uri[]> callback,
                                      WebChromeClient.FileChooserParams fileChooserParams) {
        if (filePathCallback != null) {
            filePathCallback.onReceiveValue(null);
            filePathCallback = null;
        }
        filePathCallback = callback;
        activeFileRequest = REQUEST_FILE_CHOOSER;
        if (fileChooserParams != null && PhotoRequest.matches(fileChooserParams.getAcceptTypes(),
                fileChooserParams.isCaptureEnabled(), fileChooserParams.getMode())) {
            activeFileRequest = REQUEST_PHOTOS;
            if (!openPhotos(fileChooserParams.getMode() == WebChromeClient.FileChooserParams.MODE_OPEN_MULTIPLE)) {
                filePathCallback = null;
                callback.onReceiveValue(null);
            }
            return true;
        }

        Intent chooserIntent = null;

        // 1. Try standard intent built by Chromium WebChromeClient
        if (fileChooserParams != null) {
            try {
                Intent defaultIntent = fileChooserParams.createIntent();
                if (defaultIntent != null) {
                    chooserIntent = Intent.createChooser(defaultIntent, "Select Media / Files");
                }
            } catch (Throwable t) {
                Log.w(TAG, "fileChooserParams.createIntent failed: " + t.getMessage());
            }
        }

        // 2. Fallback to universal ACTION_GET_CONTENT chooser (supports Gallery, Photos, Files)
        if (chooserIntent == null) {
            Intent contentIntent = new Intent(Intent.ACTION_GET_CONTENT);
            contentIntent.addCategory(Intent.CATEGORY_OPENABLE);
            contentIntent.setType("*/*");
            if (fileChooserParams != null) {
                String[] acceptTypes = fileChooserParams.getAcceptTypes();
                if (acceptTypes != null && acceptTypes.length > 0) {
                    List<String> validMimes = new ArrayList<>();
                    for (String type : acceptTypes) {
                        if (type != null && type.contains("/")) {
                            validMimes.add(type.trim());
                        }
                    }
                    if (!validMimes.isEmpty()) {
                        contentIntent.putExtra(Intent.EXTRA_MIME_TYPES, validMimes.toArray(new String[0]));
                    }
                }
                if (fileChooserParams.getMode() == WebChromeClient.FileChooserParams.MODE_OPEN_MULTIPLE) {
                    contentIntent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                }
            }
            chooserIntent = Intent.createChooser(contentIntent, "Select Media / Files");
        }

        try {
            startActivityForResult(chooserIntent, REQUEST_FILE_CHOOSER);
            return true;
        } catch (Throwable e) {
            Log.w(TAG, "Chooser failed, fallback to plain GET_CONTENT: " + e.getMessage());
            try {
                Intent fallback = new Intent(Intent.ACTION_GET_CONTENT);
                fallback.addCategory(Intent.CATEGORY_OPENABLE);
                fallback.setType("*/*");
                if (fileChooserParams != null
                        && fileChooserParams.getMode() == WebChromeClient.FileChooserParams.MODE_OPEN_MULTIPLE) {
                    fallback.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                }
                startActivityForResult(fallback, REQUEST_FILE_CHOOSER);
                return true;
            } catch (Throwable ex) {
                Log.e(TAG, "Cannot launch file chooser: " + ex.getMessage());
                if (filePathCallback != null) {
                    filePathCallback.onReceiveValue(null);
                    filePathCallback = null;
                }
                return false;
            }
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if(requestCode==com.ce.ide.ssh.FileBridge.PICK){
            fileBridge.picked(resultCode,data);return;
        }
        if((requestCode==REQUEST_SHORTCUT||requestCode==com.ce.ide.ssh.Ssh.MANAGE)&&resultCode==RESULT_OK&&data!=null&&data.hasExtra("tool")){
            openRemote(data.getStringExtra("tool"),data.getStringExtra("host"),data.getStringExtra("identity"),"");
            return;
        }
        if (requestCode == REQUEST_SHORTCUT) {
            WebView web = getWebView();
            if (resultCode == RESULT_OK && web != null) {
                int index = data == null ? -1 : data.getIntExtra("row", -1);
                web.post(() -> web.evaluateJavascript("window.__ceShortcutResult?.(" + index + ")", null));
            }
            return;
        }
        if (requestCode == OPTION_SETTINGS) {
            finishOption(true);
            return;
        }
        if(browser!=null)browser.result(requestCode,resultCode,data);
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQUEST_FILE_CHOOSER || requestCode == REQUEST_PHOTOS) {
            if (filePathCallback != null && activeFileRequest == requestCode) {
                ValueCallback<Uri[]> callback = filePathCallback;
                filePathCallback = null;
                if (requestCode == REQUEST_PHOTOS) {
                    List<Uri> photos = new ArrayList<>();
                    if (resultCode == RESULT_OK && data != null) {
                        ClipData selected = data.getClipData();
                        if (selected != null) {
                            for (int i = 0; i < selected.getItemCount(); i++) {
                                Uri uri = selected.getItemAt(i).getUri();
                                if (uri != null && "content".equals(uri.getScheme()) && !photos.contains(uri)) {
                                    photos.add(uri);
                                }
                            }
                        }
                        Uri single = data.getData();
                        if (photos.isEmpty() && single != null && "content".equals(single.getScheme())) {
                            photos.add(single);
                        }
                    }
                    callback.onReceiveValue(photos.isEmpty() ? null : photos.toArray(new Uri[0]));
                    return;
                }
                Uri[] results = null;
                try {
                    results = WebChromeClient.FileChooserParams.parseResult(resultCode, data);
                } catch (Throwable t) {
                    Log.w(TAG, "parseResult error: " + t.getMessage());
                }
                if (results == null && resultCode == RESULT_OK && data != null) {
                    ClipData clipData = data.getClipData();
                    if (clipData != null && clipData.getItemCount() > 0) {
                        results = new Uri[clipData.getItemCount()];
                        for (int i = 0; i < clipData.getItemCount(); i++) {
                            results[i] = clipData.getItemAt(i).getUri();
                        }
                    } else if (data.getData() != null) {
                        results = new Uri[]{data.getData()};
                    } else if (data.getDataString() != null) {
                        results = new Uri[]{Uri.parse(data.getDataString())};
                    }
                }
                if (results != null) {
                    for (Uri uri : results) {
                        if (uri != null) {
                            try {
                                grantUriPermission(getPackageName(), uri, Intent.FLAG_GRANT_READ_URI_PERMISSION);
                            } catch (Throwable ignored) {}
                            try {
                                getContentResolver().takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION);
                            } catch (Throwable ignored) {}
                        }
                    }
                }
                callback.onReceiveValue(results);
            }
            return;
        }
        if (requestCode == REQUEST_DIRECTORY_PICKER) {
            String cbId = this.pendingDirectoryJsCallbackId;
            this.pendingDirectoryJsCallbackId = null;
            String resolvedPath = "";
            if (resultCode == RESULT_OK && data != null && data.getData() != null) {
                Uri treeUri = data.getData();
                try {
                    int takeFlags = data.getFlags()
                            & (Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
                    if (takeFlags == 0) {
                        takeFlags = Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION;
                    }
                    getContentResolver().takePersistableUriPermission(treeUri, takeFlags);
                } catch (Throwable ignored) {
                }
                resolvedPath = resolveDocumentTreeUriToPath(treeUri);
                if (resolvedPath != null && !resolvedPath.isEmpty()) {
                    try {
                        java.io.File dir = new java.io.File(resolvedPath);
                        if (!dir.exists()) {
                            dir.mkdirs();
                        }
                    } catch (Throwable ignored) {
                    }
                }
            }
            resolveDirectoryJsCallback(cbId, resolvedPath != null ? resolvedPath : "");
        }
    }

    public void pickProjectDirectoryFromJs(final String callbackId) {
        handler.post(() -> {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R
                    && !android.os.Environment.isExternalStorageManager()) {
                android.widget.Toast.makeText(
                        this,
                        "Activa acceso a archivos para abrir carpetas del dispositivo",
                        android.widget.Toast.LENGTH_LONG).show();
                requestStoragePermissions();
                resolveDirectoryJsCallback(callbackId, "");
                return;
            }
            this.pendingDirectoryJsCallbackId = callbackId;
            try {
                Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
                intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION
                        | Intent.FLAG_GRANT_WRITE_URI_PERMISSION
                        | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION
                        | Intent.FLAG_GRANT_PREFIX_URI_PERMISSION);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    try {
                        Uri initialUri = android.provider.DocumentsContract.buildDocumentUri(
                                "com.android.externalstorage.documents", "primary:Documents");
                        intent.putExtra(android.provider.DocumentsContract.EXTRA_INITIAL_URI, initialUri);
                    } catch (Throwable ignored) {
                    }
                }
                startActivityForResult(intent, REQUEST_DIRECTORY_PICKER);
            } catch (Throwable t) {
                Log.e(TAG, "Cannot launch ACTION_OPEN_DOCUMENT_TREE: " + t.getMessage());
                this.pendingDirectoryJsCallbackId = null;
                resolveDirectoryJsCallback(callbackId, "");
            }
        });
    }

    private void resolveDirectoryJsCallback(final String callbackId, final String path) {
        if (webViewHost == null || webViewHost.getWebView() == null) {
            return;
        }
        final String safeId = callbackId == null ? "" : callbackId;
        final String safePath = path == null ? "" : path;
        handler.post(() -> {
            try {
                webViewHost.getWebView().evaluateJavascript(
                        "window.__ceOnDirectoryPicked&&window.__ceOnDirectoryPicked("
                                + org.json.JSONObject.quote(safeId) + ","
                                + org.json.JSONObject.quote(safePath) + ");",
                        null);
            } catch (Throwable ignored) {
            }
        });
    }

    private String resolveDocumentTreeUriToPath(Uri treeUri) {
        if (treeUri == null) {
            return "";
        }
        try {
            if ("file".equalsIgnoreCase(treeUri.getScheme())) {
                return treeUri.getPath() != null ? treeUri.getPath() : "";
            }
            String docId = android.provider.DocumentsContract.getTreeDocumentId(treeUri);
            if (docId == null || docId.isEmpty()) {
                return "";
            }
            if (docId.startsWith("raw:")) {
                return docId.substring(4);
            }
            if (docId.startsWith("/")) {
                return docId;
            }
            String extRoot = android.os.Environment.getExternalStorageDirectory().getAbsolutePath();
            int colon = docId.indexOf(':');
            String volume = colon >= 0 ? docId.substring(0, colon) : docId;
            String rel = colon >= 0 ? docId.substring(colon + 1) : "";
            while (rel.startsWith("/")) {
                rel = rel.substring(1);
            }
            if ("primary".equalsIgnoreCase(volume) || "0".equals(volume)) {
                return rel.isEmpty() ? extRoot : (extRoot + "/" + rel);
            }
            if ("home".equalsIgnoreCase(volume)) {
                String docsRoot = extRoot + "/Documents";
                return rel.isEmpty() ? docsRoot : (docsRoot + "/" + rel);
            }
            java.io.File storageVol = new java.io.File("/storage", volume);
            if (storageVol.exists()) {
                String volPath = storageVol.getAbsolutePath();
                return rel.isEmpty() ? volPath : (volPath + "/" + rel);
            }
            return rel.isEmpty() ? extRoot : (extRoot + "/" + rel);
        } catch (Throwable t) {
            Log.w(TAG, "resolveDocumentTreeUriToPath fallback: " + t.getMessage());
            return "";
        }
    }

    public void requestWebViewAudioPermission(android.webkit.PermissionRequest request) {
        if (this.pendingWebPermissionRequest != null && this.pendingWebPermissionRequest != request) {
            try {
                this.pendingWebPermissionRequest.deny();
            } catch (Throwable ignored) {
            }
        }
        this.pendingWebPermissionRequest = request;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            requestPermissions(new String[]{android.Manifest.permission.RECORD_AUDIO}, REQUEST_AUDIO_PERMISSION);
        } else if (request != null) {
            request.grant(new String[]{android.webkit.PermissionRequest.RESOURCE_AUDIO_CAPTURE});
            this.pendingWebPermissionRequest = null;
        }
    }

    public void requestMicAccessFromJs(final String callbackId) {
        handler.post(() -> {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
                    && checkSelfPermission(android.Manifest.permission.RECORD_AUDIO)
                    != PackageManager.PERMISSION_GRANTED) {
                this.pendingMicJsCallbackId = callbackId;
                requestPermissions(new String[]{android.Manifest.permission.RECORD_AUDIO}, REQUEST_AUDIO_PERMISSION);
            } else {
                resolveMicJsCallback(callbackId, "granted");
            }
        });
    }

    private void resolveMicJsCallback(final String callbackId, final String status) {
        if (callbackId == null || webViewHost == null || webViewHost.getWebView() == null) {
            return;
        }
        handler.post(() -> {
            try {
                webViewHost.getWebView().evaluateJavascript(
                        "window.__agResolveMicAccess&&window.__agResolveMicAccess("
                                + org.json.JSONObject.quote(callbackId) + ","
                                + org.json.JSONObject.quote(status) + ");",
                        null);
            } catch (Throwable ignored) {
            }
        });
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == OPTION_PERMISSION) {
            if ("location".equals(pendingOption) && grantResults.length > 0 &&
                    grantResults[0] == PackageManager.PERMISSION_GRANTED) {
                pendingOption = null;
                option("location", true);
            } else finishOption(true);
            return;
        }
        if (Build.VERSION.SDK_INT >= 33) {
            if (checkSelfPermission("android.permission.POST_NOTIFICATIONS")
                    == PackageManager.PERMISSION_GRANTED) {
                com.ce.ide.core.CoreServiceLauncher.start(this);
            }
        }
        if (requestCode == REQUEST_AUDIO_PERMISSION) {
            boolean granted = false;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                granted = checkSelfPermission(android.Manifest.permission.RECORD_AUDIO)
                        == PackageManager.PERMISSION_GRANTED;
            } else if (grantResults != null && grantResults.length > 0) {
                granted = grantResults[0] == PackageManager.PERMISSION_GRANTED;
            }
            android.webkit.PermissionRequest req = this.pendingWebPermissionRequest;
            this.pendingWebPermissionRequest = null;
            if (req != null) {
                try {
                    if (granted) {
                        req.grant(new String[]{android.webkit.PermissionRequest.RESOURCE_AUDIO_CAPTURE});
                    } else {
                        req.deny();
                    }
                } catch (Throwable ignored) {
                }
            }
            String cbId = this.pendingMicJsCallbackId;
            this.pendingMicJsCallbackId = null;
            if (cbId != null) {
                resolveMicJsCallback(cbId, granted ? "granted" : "denied");
            }
            return;
        }
        if (requestCode == com.ce.ide.ui.download.FileDownloader.REQUEST_STORAGE_DOWNLOAD) {
            WebView wv = (webViewHost != null) ? webViewHost.getWebView() : null;
            com.ce.ide.ui.download.FileDownloader.onPermissionResult(this, wv, requestCode, grantResults);
        }
    }
}
