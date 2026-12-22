package com.ce.ide.bridge;

import android.content.Context;
import android.os.Handler;
import android.os.Looper;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;

import com.ce.ide.oauth.OAuthManager;
import com.ce.ide.runtime.RuntimeConfig;
import com.ce.ide.runtime.RuntimeManager;
import com.ce.ide.shell.ShizukuBridge;
import com.ce.ide.theme.ThemeManager;
import com.ce.ide.ui.MainActivity;
import com.ce.ide.ui.download.FileDownloader;
import com.ce.ide.update.AppUpdateManager;

import org.json.JSONObject;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;

/**
 * Capability-hardened JS bridge exposed to the WebView as {@code window.Android}.
 *
 * Security model:
 *  - Unauthenticated shell/password methods ({@code exec}, {@code shizuku}, {@code getCsrfToken})
 *    are NEVER exposed via {@code @JavascriptInterface}.
 *  - Every method requires {@code coreOriginActive == true} (verified by {@code AgyWebViewClient}).
 *  - Privileged plugin, config, OTA install, URL, blob, notification, and directory actions require a
 *    per-instance 256-bit capability token ({@code bridgeAuthToken}) captured inside
 *    {@code __ce_android_boot.js}'s private closure and deleted from {@code window} immediately.
 *  - Heavy plugin operations run asynchronously on background worker threads so {@code JavaBridge}
 *    never stalls UI messages.
 */
public final class AndroidBridge {

    private final Context appContext;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final UiBridge ui = new UiBridge();
    private final ThemeBridge themeBridge;
    private final EngineBridge engine;
    private final EngineConfigJson config;
    private final ExternalUrlBridge external;
    private final ShellBridge shell;
    private final NotificationBridge notification;
    private final String bridgeAuthToken;
    private final String rawInterfaceName;
    private volatile boolean coreOriginActive = false;

    public AndroidBridge(Context context, RuntimeManager runtime,
                         ShizukuBridge shizuku, OAuthManager oauth,
                         ThemeManager theme) {
        Context appContext = context.getApplicationContext();
        this.appContext = appContext;
        this.themeBridge = new ThemeBridge(theme);
        this.engine = new EngineBridge(runtime);
        this.config = new EngineConfigJson(appContext, runtime, engine, shizuku, themeBridge);
        this.external = new ExternalUrlBridge(appContext, oauth);
        this.shell = new ShellBridge(shizuku);
        this.notification = new NotificationBridge(appContext, shizuku);
        this.bridgeAuthToken = generateCapabilityToken();
        this.rawInterfaceName = generateRandomBindingName();
    }

    private static String generateCapabilityToken() {
        byte[] raw = new byte[32];
        new SecureRandom().nextBytes(raw);
        StringBuilder sb = new StringBuilder(64);
        for (byte b : raw) {
            sb.append(String.format("%02x", b & 0xff));
        }
        return sb.toString();
    }

    private static String generateRandomBindingName() {
        byte[] raw = new byte[8];
        new SecureRandom().nextBytes(raw);
        StringBuilder sb = new StringBuilder("__ce_nb_");
        for (byte b : raw) {
            sb.append(String.format("%02x", b & 0xff));
        }
        return sb.toString();
    }

    /** Java-only accessor (never exposed to JS). */
    public String getBridgeAuthToken() {
        return bridgeAuthToken;
    }

    /** Java-only accessor (never exposed to JS). */
    public String getRawInterfaceName() {
        return rawInterfaceName;
    }

    /** Java-only accessor (never exposed to JS). */
    public void setCoreOriginActive(boolean active) {
        this.coreOriginActive = active;
    }

    /** Java-only accessor (never exposed to JS). */
    public String getInternalCsrfToken() {
        return engine.getCsrfToken();
    }

    @JavascriptInterface
    public void outlineTick(String token, boolean fast) {
        if (!isAuthorized(token)) return;
        mainHandler.post(() -> {
            MainActivity host = MainActivity.activeActivity;
            if (host == null || !host.hasWindowFocus() || !isAuthorized(token)) return;
            host.getWindow().getDecorView().performHapticFeedback(
                    fast && android.os.Build.VERSION.SDK_INT >= 29
                        ? android.view.HapticFeedbackConstants.TEXT_HANDLE_MOVE
                        : android.view.HapticFeedbackConstants.CLOCK_TICK);
        });
    }

    @JavascriptInterface
    public int holdDelay(String token) {
        return isAuthorized(token) ? android.view.ViewConfiguration.getLongPressTimeout() : 0;
    }

    @JavascriptInterface
    public void holdFeedback(String token) {
        if (!isAuthorized(token)) return;
        mainHandler.post(() -> {
            MainActivity host = MainActivity.activeActivity;
            if (host != null && host.hasWindowFocus() && isAuthorized(token))
                host.getWindow().getDecorView().performHapticFeedback(android.view.HapticFeedbackConstants.LONG_PRESS);
        });
    }

    @JavascriptInterface
    public void pageKeyboard(String token) {
        if(!isAuthorized(token))return;
        mainHandler.post(()->{
            MainActivity host=MainActivity.activeActivity;
            WebView web=host==null?null:host.getWebView();
            if(web!=null&&web.hasWindowFocus()&&web.hasFocus()&&isAuthorized(token)){
                android.view.inputmethod.InputMethodManager ime=host.getSystemService(android.view.inputmethod.InputMethodManager.class);
                if(ime!=null)ime.showSoftInput(web,android.view.inputmethod.InputMethodManager.SHOW_IMPLICIT);
            }
        });
    }

    @JavascriptInterface
    public boolean remoteFilesAuth(String token,String callback,String request) {
        if(!isAuthorized(token)||callback==null||!callback.matches("sftp_[a-zA-Z0-9_-]+")||request==null)return false;
        MainActivity host=MainActivity.activeActivity;
        if(host==null)return false;
        host.fileBridge.request(request,result->{
            if(isAuthorized(token)&&host==MainActivity.activeActivity)emitPluginCallback(callback,result);
        });
        return true;
    }

    @JavascriptInterface
    public boolean siteItem(String token,String callback,String scope,String key,String info) {
        if(!isAuthorized(token)||callback==null||!callback.matches("cookie_[a-zA-Z0-9_-]+")||scope==null||key==null)return false;
        MainActivity host=MainActivity.activeActivity;
        if(host==null)return false;
        mainHandler.post(()->{
            if(isAuthorized(token)&&host==MainActivity.activeActivity&&host.hasWindowFocus())
                new SiteItemDialog(host,engine,scope,key,info,()->emitPluginCallback(callback,"{}")).show();
            else emitPluginCallback(callback,"{}");
        });
        return true;
    }

    @JavascriptInterface
    public boolean browserPasswords(String token,String scope,String site) {
        if(!isAuthorized(token)||scope==null||!scope.matches("[a-f0-9]{64}"))return false;
        MainActivity host=MainActivity.activeActivity;
        if(host==null)return false;
        mainHandler.post(()->{
            if(isAuthorized(token)&&host==MainActivity.activeActivity&&host.hasWindowFocus())
                new BrowserPasswords(host,scope).show(site);
        });
        return true;
    }

    @JavascriptInterface
    public String browserEngineStatus(String token) {
        MainActivity host=MainActivity.activeActivity;
        if(!isAuthorized(token)||host==null||android.os.Build.VERSION.SDK_INT<29)return "unavailable";
        if("cold".equals(host.browserStatus))mainHandler.post(()->{
            if(isAuthorized(token)&&host==MainActivity.activeActivity)host.startBrowser();
        });
        return host.browserStatus;
    }
    @JavascriptInterface
    public boolean positionBrowser(String token,String id,boolean locked,boolean pick,int x,int y,int w,int h){
        MainActivity host=MainActivity.activeActivity;
        if(host==null||!isAuthorized(token)||id==null||!id.isEmpty()&&!id.matches("ce-[a-f0-9-]{36}")||
            Math.abs((long)x)>10000||y<0||w<0||w>10000||h<0||(long)y+h>10000)return false;
        mainHandler.post(()->{
            if(isAuthorized(token)&&host==MainActivity.activeActivity)host.positionBrowser(id,locked,pick,x,y,w,h);
        });
        return true;
    }

    @JavascriptInterface
    public boolean manageSsh(String token,String thread,String busy) {
        if(!isAuthorized(token))return false;
        mainHandler.post(()->{
            MainActivity host=MainActivity.activeActivity;
            if(host!=null&&host.hasWindowFocus()&&isAuthorized(token))host.manageSsh(thread,busy);
        });
        return true;
    }

    @JavascriptInterface
    public boolean openShortcutAuth(String token, String address, String rows,String thread,String busy) {
        if (!isAuthorized(token) || !com.ce.ide.ui.ShortcutActivity.allowed(address)) return false;
        mainHandler.post(() -> {
            MainActivity host = MainActivity.activeActivity;
            if (host != null && isAuthorized(token)) host.openShortcut(address, rows,thread,busy);
        });
        return true;
    }

    @JavascriptInterface
    public boolean shareChatAuth(String token, String title, String text) {
        if (!isAuthorized(token) || text == null || text.isEmpty()) return false;
        mainHandler.post(() -> {
            MainActivity host = MainActivity.activeActivity;
            if (host != null && isAuthorized(token)) host.shareChat(title, text);
        });
        return true;
    }

    @JavascriptInterface
    public String automationAlarmAuth(String token, boolean request) {
        if (!isAuthorized(token)) return "unavailable";
        MainActivity host = MainActivity.activeActivity;
        if (request && host != null) {
            host.runOnUiThread(() -> com.ce.ide.core.AutomationAlarm.request(host));
        }
        return com.ce.ide.core.AutomationAlarm.status(appContext);
    }

    @JavascriptInterface
    public void workbenchOptionAuth(String token, String key, boolean enabled) {
        MainActivity host = MainActivity.activeActivity;
        if (!isAuthorized(token) || host == null) return;
        host.runOnUiThread(() -> host.option(key, enabled));
    }

    private boolean isAuthorized(String token) {
        if (!coreOriginActive || token == null || token.length() != bridgeAuthToken.length()) {
            return false;
        }
        return MessageDigest.isEqual(
                token.getBytes(StandardCharsets.UTF_8),
                bridgeAuthToken.getBytes(StandardCharsets.UTF_8));
    }

    public void setActivity(MainActivity activity) {
        ui.setActivity(activity);
    }

    @JavascriptInterface
    public boolean chooseViewer(String token, String path) {
        return isAuthorized(token) && path != null && ui.chooseViewer(path);
    }

    /** The main WebView can place the renderer but cannot send shell input. */
    @JavascriptInterface
    public boolean positionTerminal(String token, String workspacePath, int x, int y, int width, int height, String thread, String target) {
        if (thread==null || thread.length()>256 || target==null || target.length()>16384) return false;
        if (!isAuthorized(token) || workspacePath == null || workspacePath.length() > 4096
                || workspacePath.indexOf('\0') >= 0) return false;
        if (!workspacePath.isEmpty() && (x < 0 || y < 0 || width <= 0 || height <= 0
                || width > 10000 - x || height > 10000 - y)) return false;
        return ui.positionTerminal(workspacePath, x, y, width, height, thread, target);
    }

    @JavascriptInterface
    public void onHomeReady() {
        if (coreOriginActive) ui.onHomeReady();
    }

    @JavascriptInterface
    public void onComposerReady() {
        if (coreOriginActive) ui.onComposerReady();
    }

    @JavascriptInterface
    public void onUiReady() {
        if (!coreOriginActive) return;
        ui.onUiReady();
    }

    @JavascriptInterface
    public void onUiError(final String errorMessage) {
        if (!coreOriginActive) return;
        ui.onUiError(errorMessage);
    }

    @JavascriptInterface
    public boolean setTheme(String mode) {
        if (!coreOriginActive) return false;
        return themeBridge.setTheme(mode);
    }

    @JavascriptInterface
    public boolean setThemeByUser(final String mode) {
        if (!coreOriginActive) return false;
        return themeBridge.setThemeByUser(mode);
    }

    @JavascriptInterface
    public void onVisualThemeChanged(String visual) {
        if (!coreOriginActive) return;
        themeBridge.onVisualThemeChanged(visual);
    }

    @JavascriptInterface
    public int getThemeMode() {
        return coreOriginActive ? com.ce.ide.theme.ThemePrefs.load(appContext) : 0;
    }

    @JavascriptInterface
    public String getTheme() {
        if (!coreOriginActive) return "system";
        return themeBridge.getTheme();
    }

    @JavascriptInterface
    public boolean isDesktopMode() {
        if (!coreOriginActive) return false;
        return ui.isDesktopMode();
    }

    @JavascriptInterface
    public void setDesktopMode(boolean enabled) {
        if (!coreOriginActive) return;
        ui.setDesktopMode(enabled);
    }

    @JavascriptInterface
    public boolean isEngineReady() {
        if (!coreOriginActive) return false;
        return engine.isReady();
    }

    public int getEnginePort() {
        return engine.getPort();
    }

    @JavascriptInterface
    public String getConfigAuth(String authToken) {
        if (!isAuthorized(authToken)) {
            return "{}";
        }
        return config.get();
    }

    @JavascriptInterface
    public void openUrlAuth(String authToken, String url) {
        if (!isAuthorized(authToken)) return;
        external.open(url);
    }

    @JavascriptInterface
    public boolean shizukuAvailable() {
        if (!coreOriginActive) return false;
        return shell.available();
    }

    @JavascriptInterface
    public boolean postNotificationAuth(String authToken, String title, String message, String tag) {
        if (!isAuthorized(authToken)) return false;
        return notification.post(title, message, tag);
    }

    @JavascriptInterface
    public void saveBlobAuth(String blobToken, String base64Data, String filename, String mimeType) {
        if (!coreOriginActive || !FileDownloader.consumeBlobToken(blobToken)) return;
        if (MainActivity.activeActivity != null) {
            FileDownloader.handleBlobData(
                    MainActivity.activeActivity, base64Data, filename, mimeType);
        }
    }

    @JavascriptInterface
    public String getPluginsCatalogJson() {
        if (!coreOriginActive) return "{\"plugins\":[]}";
        return engine.getPluginsCatalogJson();
    }

    @JavascriptInterface
    public String listAndroidPluginsAuth(String authToken) {
        if (!isAuthorized(authToken)) {
            return "{}";
        }
        return engine.listAndroidPlugins();
    }

    private void emitPluginCallback(final String callbackId, final String resultJson) {
        if (callbackId == null || callbackId.isEmpty()) {
            return;
        }
        final String safeCb = JSONObject.quote(callbackId);
        final String safeRes = JSONObject.quote(resultJson != null ? resultJson : "{}");
        mainHandler.post(() -> {
            MainActivity act = MainActivity.activeActivity;
            WebView wv = act != null ? act.getWebView() : null;
            if (wv != null) {
                try {
                    wv.evaluateJavascript(
                            "window.__ceOnPluginOpDone&&window.__ceOnPluginOpDone("
                                    + safeCb + "," + safeRes + ");",
                            null);
                } catch (Throwable ignored) {
                }
            }
        });
    }

    @JavascriptInterface
    public void checkPluginUpdatesAsync(String authToken,String callbackId) {
        if(!isAuthorized(authToken))return;
        new Thread(()->emitPluginCallback(callbackId,PluginRelease.refresh(appContext)),"CePluginUpdates").start();
    }

    @JavascriptInterface
    public void installMarketplacePluginAsync(final String authToken,
                                              final String callbackId,
                                              final String pluginName,
                                              final String archiveUrl,
                                              final String expectedSha256,
                                              final String marketplace,
                                              final String version) {
        if (!isAuthorized(authToken)) {
            emitPluginCallback(callbackId, "{\"ok\":false,\"error\":\"Unauthorized bridge request\"}");
            return;
        }
        Thread worker = new Thread(() -> {
            String raw = engine.installMarketplacePlugin(pluginName, archiveUrl, expectedSha256, marketplace, version);
            emitPluginCallback(callbackId, raw);
        }, "CePluginInstall");
        worker.setDaemon(true);
        worker.start();
    }

    @JavascriptInterface
    public void toggleAndroidPluginAsync(final String authToken,
                                         final String callbackId,
                                         final String pluginName,
                                         final boolean enabled) {
        if (!isAuthorized(authToken)) {
            emitPluginCallback(callbackId, "{\"ok\":false,\"error\":\"Unauthorized bridge request\"}");
            return;
        }
        Thread worker = new Thread(() -> {
            String raw = engine.toggleAndroidPlugin(pluginName, enabled);
            emitPluginCallback(callbackId, raw);
        }, "CePluginToggle");
        worker.setDaemon(true);
        worker.start();
    }

    @JavascriptInterface
    public void uninstallMarketplacePluginAsync(final String authToken,
                                                final String callbackId,
                                                final String pluginName) {
        if (!isAuthorized(authToken)) {
            emitPluginCallback(callbackId, "{\"ok\":false,\"error\":\"Unauthorized bridge request\"}");
            return;
        }
        Thread worker = new Thread(() -> {
            boolean ok = engine.uninstallMarketplacePlugin(pluginName);
            emitPluginCallback(callbackId, "{\"ok\":" + ok + "}");
        }, "CePluginUninstall");
        worker.setDaemon(true);
        worker.start();
    }

    @JavascriptInterface
    public String getMicAccessStatus() {
        if (!coreOriginActive) return "denied";
        try {
            if (android.os.Build.VERSION.SDK_INT < android.os.Build.VERSION_CODES.M) {
                return "granted";
            }
            MainActivity act = MainActivity.activeActivity;
            Context ctx = act != null ? act : appContext;
            if (ctx != null && ctx.checkSelfPermission(android.Manifest.permission.RECORD_AUDIO)
                    == android.content.pm.PackageManager.PERMISSION_GRANTED) {
                return "granted";
            }
            return "not-determined";
        } catch (Throwable t) {
            return "not-determined";
        }
    }

    @JavascriptInterface
    public void requestMicAccess(final String callbackId) {
        if (!coreOriginActive) return;
        MainActivity act = MainActivity.activeActivity;
        if (act != null) {
            act.requestMicAccessFromJs(callbackId);
        }
    }

    @JavascriptInterface
    public void openAppSettings() {
        if (!coreOriginActive) return;
        try {
            MainActivity act = MainActivity.activeActivity;
            Context ctx = act != null ? act : appContext;
            if (ctx != null) {
                android.content.Intent intent = new android.content.Intent(
                        android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                intent.setData(android.net.Uri.parse("package:" + ctx.getPackageName()));
                intent.addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(intent);
            }
        } catch (Throwable ignored) {
        }
    }

    @JavascriptInterface
    public String getAppVersion() {
        if (!coreOriginActive) return RuntimeConfig.CORE_VERSION;
        try {
            return AppUpdateManager.getInstance(appContext).getInstalledVersion();
        } catch (Throwable t) {
            return RuntimeConfig.CORE_VERSION;
        }
    }

    @JavascriptInterface
    public String getUpdateStateJson() {
        if (!coreOriginActive) return "{\"type\":\"idle\"}";
        try {
            return AppUpdateManager.getInstance(appContext).getStateJson();
        } catch (Throwable t) {
            return "{\"type\":\"idle\"}";
        }
    }

    @JavascriptInterface
    public void checkForAppUpdates(boolean manual) {
        if (!coreOriginActive) return;
        try {
            AppUpdateManager.getInstance(appContext).checkForUpdates(manual);
        } catch (Throwable ignored) {
        }
    }

    @JavascriptInterface
    public void applyAppUpdateAuth(String authToken) {
        if (!isAuthorized(authToken)) return;
        try {
            AppUpdateManager.getInstance(appContext).applyUpdate();
        } catch (Throwable ignored) {
        }
    }

    @JavascriptInterface
    public String getExternalStoragePath() {
        if (!coreOriginActive) return "/storage/emulated/0";
        try {
            java.io.File ext = android.os.Environment.getExternalStorageDirectory();
            if (ext != null) {
                return ext.getAbsolutePath();
            }
        } catch (Throwable ignored) {
        }
        return "/storage/emulated/0";
    }

    @JavascriptInterface
    public void pickProjectDirectoryAuth(final String authToken, final String callbackId) {
        if (!isAuthorized(authToken)) {
            return;
        }
        MainActivity act = MainActivity.activeActivity;
        if (act != null) {
            act.pickProjectDirectoryFromJs(callbackId);
        }
    }

    @JavascriptInterface
    public String createProjectDirectoryAuth(String authToken, String parentPath, String folderName) {
        if (!isAuthorized(authToken)) {
            return "{\"ok\":false,\"error\":\"Unauthorized bridge request\"}";
        }
        try {
            if (folderName == null || folderName.trim().isEmpty()) {
                return "{\"ok\":false,\"error\":\"Empty folder name\"}";
            }
            String cleanName = folderName.trim().replace('\\', '/');
            if (cleanName.contains("..") || cleanName.startsWith("/")) {
                return "{\"ok\":false,\"error\":\"Invalid folder name\"}";
            }
            String base = (parentPath == null || parentPath.trim().isEmpty())
                    ? getExternalStoragePath() + "/Documents"
                    : parentPath.trim();
            java.io.File target = new java.io.File(base, cleanName);
            if (!target.exists() && !target.mkdirs()) {
                return "{\"ok\":false,\"error\":\"Cannot create directory: " + target.getAbsolutePath() + "\"}";
            }
            JSONObject out = new JSONObject();
            out.put("ok", true);
            out.put("path", target.getAbsolutePath());
            return out.toString();
        } catch (Throwable t) {
            return "{\"ok\":false,\"error\":\"" + String.valueOf(t.getMessage()).replace("\"", "'") + "\"}";
        }
    }
}
