package com.ce.ide.update;

import android.app.Activity;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.content.pm.SigningInfo;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.util.Log;
import android.webkit.WebView;
import android.widget.Toast;

import com.ce.ide.BuildConfig;
import com.ce.ide.runtime.RuntimeConfig;
import com.ce.ide.shell.RishLocator;
import com.ce.ide.shell.ShizukuBridge;
import com.ce.ide.ui.MainActivity;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedInputStream;
import java.io.BufferedOutputStream;
import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.lang.ref.WeakReference;
import java.util.HashSet;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * Native in-app auto-updater for Codex for Android.
 * Checks the fork's GitHub Releases and downloads newer APKs
 * in the background with live progress, and installs silently via
 * Shizuku (pm install -r -d) or via Android's standard PackageInstaller.
 */
public final class AppUpdateManager {

    private static final String TAG = "AppUpdateManager";

    public static final String STATE_IDLE = "idle";
    public static final String STATE_CHECKING = "checking for updates";
    public static final String STATE_AVAILABLE = "available for download";
    public static final String STATE_DOWNLOADING = "downloading";
    public static final String STATE_READY = "ready";

    private static final String RELEASE_REPOSITORY = "Sharl210/codex-android";
    private static final String RELEASES_LATEST_URL =
            "https://api.github.com/repos/" + RELEASE_REPOSITORY + "/releases/latest";
    private static final String USER_AGENT = "Codex-Android-Updater/" + RuntimeConfig.CORE_VERSION;
    private static final long MIN_AUTO_CHECK_GAP_MS = 30 * 60_000L;
    private static final String UPDATES_CHANNEL_ID = "ce_updates_channel";
    private static final String UPDATE_NOTIFICATION_TAG = "ce_ota_ready";
    private static final int UPDATE_NOTIFICATION_ID = 2003;

    private static volatile AppUpdateManager instance;

    private final Context appContext;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());

    private volatile String stateType = STATE_IDLE;
    private volatile String targetVersion = null;
    private volatile int downloadProgress = -1;
    private volatile String lastCheckResult = "";
    private volatile String lastError = null;
    private volatile String lastNotifiedVersion = null;
    private volatile boolean checkInFlight = false;
    private volatile long lastCheckStartedMs = 0L;
    private long firstCheckDue;
    private boolean foreground;
    private final Object stageLock = new Object();
    private final Runnable automaticCheck = () -> {
        if (!foreground || this.activeWebViewRef.get() == null) return;
        checkForUpdates(false);
        scheduleCheck();
    };
    private volatile boolean pendingInstallAfterPermission = false;
    private volatile WeakReference<WebView> activeWebViewRef = new WeakReference<>(null);

    private static String getLangCode() {
        try {
            String lang = Locale.getDefault().getLanguage();
            return lang != null ? lang.toLowerCase(Locale.ROOT) : "en";
        } catch (Throwable t) {
            return "en";
        }
    }

    private static String tr(String es, String en, String ar) {
        String lang = getLangCode();
        if (lang.startsWith("ar")) return ar;
        if (lang.startsWith("es")) return es;
        return en;
    }

    private static String tr(String es, String en) {
        return tr(es, en, en);
    }

    public static final String EXTRA_OTA_NONCE = "com.ce.ide.extra.OTA_NONCE";
    private static final String PROCESS_OTA_NONCE = java.util.UUID.randomUUID().toString();

    public static boolean isValidOtaNonce(String candidate) {
        return candidate != null && PROCESS_OTA_NONCE.equals(candidate);
    }

    private AppUpdateManager(Context context) {
        this.appContext = context.getApplicationContext();
        Thread cleaner = new Thread(() -> { synchronized(stageLock) { cleanupStaleStagedApk(); } }, "CeOtaCleanup");
        cleaner.setDaemon(true);
        cleaner.start();
    }

    public static AppUpdateManager getInstance(Context context) {
        if (instance == null) {
            synchronized (AppUpdateManager.class) {
                if (instance == null) {
                    instance = new AppUpdateManager(context);
                }
            }
        }
        return instance;
    }

    public static File getOtaDir(Context context) {
        File dir = new File(context.getCacheDir(), "ota_updates");
        if (!dir.exists()) {
            dir.mkdirs();
        }
        return dir;
    }

    public static File getStagedApkFile(Context context) {
        return new File(getOtaDir(context), "update.apk");
    }

    private static File getStagedMetaFile(Context context) {
        return new File(getOtaDir(context), "update.json");
    }

    public void attachWebView(WebView webView) {
        this.activeWebViewRef = new WeakReference<>(webView);
        if (firstCheckDue == 0) firstCheckDue = System.currentTimeMillis() + 10_000L;
        scheduleCheck();
    }

    public void onActivityPaused() {
        foreground = false;
        mainHandler.removeCallbacks(automaticCheck);
    }

    private void scheduleCheck() {
        mainHandler.removeCallbacks(automaticCheck);
        if (!foreground) return;
        long next = lastCheckStartedMs == 0 ? firstCheckDue : lastCheckStartedMs + MIN_AUTO_CHECK_GAP_MS;
        mainHandler.postDelayed(automaticCheck, Math.max(checkInFlight ? 60_000L : 0, next - System.currentTimeMillis()));
    }

    public void detachWebView(WebView webView) {
        WebView cur = activeWebViewRef.get();
        if (webView == null || cur == webView) {
            activeWebViewRef = new WeakReference<>(null);
        }
    }

    public void onWebViewPageFinished(WebView webView) {
        if (webView != null) {
            attachWebView(webView);
        }
        if (!STATE_IDLE.equals(stateType)) {
            updateState(stateType, targetVersion);
        }
    }

    public void onActivityResumed(Activity activity, WebView webView) {
        foreground = true;
        if (webView != null) {
            attachWebView(webView);
        }
        if (!STATE_IDLE.equals(stateType)) {
            updateState(stateType, targetVersion);
            mainHandler.postDelayed(() -> {
                if (!STATE_IDLE.equals(stateType)) {
                    updateState(stateType, targetVersion);
                }
            }, 900L);
        }
        if (pendingInstallAfterPermission) {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O
                    || appContext.getPackageManager().canRequestPackageInstalls()) {
                pendingInstallAfterPermission = false;
                mainHandler.postDelayed(this::applyUpdate, 350L);
            }
        }
    }

    public String getStateJson() {
        try {
            JSONObject obj = new JSONObject();
            String st = this.stateType;
            String ver = this.targetVersion;
            int prog = this.downloadProgress;
            String res = this.lastCheckResult;
            String err = this.lastError;
            obj.put("type", st);
            obj.put("installedVersion", getInstalledVersion());
            obj.put("repository", RELEASE_REPOSITORY);
            obj.put("lastCheck", lastCheckStartedMs);
            if (ver != null && !ver.isEmpty()) {
                obj.put("version", ver);
                if (STATE_AVAILABLE.equals(st) || STATE_DOWNLOADING.equals(st) || STATE_READY.equals(st)) {
                    JSONObject upd = new JSONObject();
                    upd.put("version", ver);
                    obj.put("update", upd);
                }
            }
            if (STATE_DOWNLOADING.equals(st) && prog >= 0) {
                obj.put("progress", prog);
            }
            if (res != null && !res.isEmpty()) {
                obj.put("result", res);
            }
            if (err != null && !err.isEmpty()) {
                obj.put("error", err);
            }
            return obj.toString();
        } catch (Throwable t) {
            return "{\"type\":\"idle\"}";
        }
    }

    private void updateState(String newType, String version) {
        this.stateType = newType;
        this.targetVersion = version;
        if (!STATE_DOWNLOADING.equals(newType)) {
            this.downloadProgress = -1;
        }
        emitStateToWebView();
        if (STATE_READY.equals(newType) && version != null && !version.isEmpty()) {
            postUpdateReadyNotification(version);
        }
    }

    private void emitStateToWebView() {
        final String json = getStateJson();
        mainHandler.post(() -> {
            WebView wv = activeWebViewRef.get();
            if (wv == null && MainActivity.activeActivity != null) {
                wv = MainActivity.activeActivity.getWebView();
                if (wv != null) {
                    activeWebViewRef = new WeakReference<>(wv);
                }
            }
            if (wv != null) {
                try {
                    wv.evaluateJavascript(
                            "(function(s){"
                                    + "if(window.__ceOnUpdaterStateChanged)window.__ceOnUpdaterStateChanged(s);"
                                    + "})(" + json + ");",
                            null);
                } catch (Throwable ignored) {
                }
            }
        });
    }

    private void showToast(final String message) {
        if (message == null || message.isEmpty()) {
            return;
        }
        mainHandler.post(() -> {
            try {
                Context ctx = MainActivity.activeActivity != null ? MainActivity.activeActivity : appContext;
                Toast.makeText(ctx, message, Toast.LENGTH_SHORT).show();
            } catch (Throwable ignored) {
            }
        });
    }

    public String getInstalledVersion() {
        try {
            PackageInfo pi = appContext.getPackageManager().getPackageInfo(appContext.getPackageName(), 0);
            if (pi != null && pi.versionName != null && !pi.versionName.trim().isEmpty()) {
                return normalizeVersion(pi.versionName);
            }
        } catch (Throwable ignored) {
        }
        return normalizeVersion(RuntimeConfig.CORE_VERSION);
    }

    public static String normalizeVersion(String raw) {
        if (raw == null) {
            return "0.0.0";
        }
        String s = raw.trim();
        while (s.startsWith("v") || s.startsWith("V")) {
            s = s.substring(1).trim();
        }
        return s.isEmpty() ? "0.0.0" : s;
    }

    private static int[] parseVersionParts(String raw) {
        String v = normalizeVersion(raw);
        int plusIdx = v.indexOf('+');
        if (plusIdx >= 0) {
            v = v.substring(0, plusIdx);
        }
        int revNum = 0;
        int dashIdx = v.indexOf('-');
        if (dashIdx >= 0) {
            String suffix = v.substring(dashIdx + 1).trim().toLowerCase();
            v = v.substring(0, dashIdx);
            if (suffix.startsWith("r")) {
                suffix = suffix.substring(1);
            }
            StringBuilder digits = new StringBuilder();
            for (int i = 0; i < suffix.length(); i++) {
                char c = suffix.charAt(i);
                if (c >= '0' && c <= '9') {
                    digits.append(c);
                } else if (digits.length() > 0) {
                    break;
                }
            }
            if (digits.length() > 0) {
                try {
                    revNum = Integer.parseInt(digits.toString());
                } catch (NumberFormatException ignored) {
                }
            }
        }
        String[] segs = v.split("\\.");
        int[] out = new int[5];
        for (int i = 0; i < Math.min(segs.length, 4); i++) {
            try {
                out[i] = Integer.parseInt(segs[i].replaceAll("[^0-9]", ""));
            } catch (NumberFormatException ignored) {
                out[i] = 0;
            }
        }
        out[4] = revNum;
        return out;
    }

    public static boolean isRemoteNewer(String installed, String remote) {
        int[] a = parseVersionParts(installed);
        int[] b = parseVersionParts(remote);
        for (int i = 0; i < a.length; i++) {
            if (b[i] != a[i]) {
                return b[i] > a[i];
            }
        }
        return false;
    }

    private void cleanupStaleStagedApk() {
        try {
            File apk = getStagedApkFile(appContext);
            File meta = getStagedMetaFile(appContext);
            if (!apk.exists() && !meta.exists()) {
                return;
            }
            String installed = getInstalledVersion();
            if (meta.isFile()) {
                String raw = readSmallFile(meta);
                JSONObject obj = new JSONObject(raw);
                String stagedVer = obj.optString("version", "");
                long expectedSize = obj.optLong("size", -1L);
                if (!stagedVer.isEmpty() && isRemoteNewer(installed, stagedVer)
                        && apk.isFile() && (expectedSize <= 0L || apk.length() == expectedSize)
                        && verified(apk, stagedVer, obj.optString("digest"))) {
                    this.stateType = STATE_READY;
                    this.targetVersion = stagedVer;
                    Log.i(TAG, "Restored verified staged update v" + stagedVer);
                    return;
                }
            }
            if (apk.exists()) apk.delete();
            if (meta.exists()) meta.delete();
            cancelUpdateReadyNotification();
        } catch (Throwable t) {
            Log.w(TAG, "cleanupStaleStagedApk: " + t.getMessage());
        }
    }

    public synchronized void checkForUpdates(final boolean manual) {
        long now = System.currentTimeMillis();
        if (checkInFlight) {
            if (manual) {
                showToast(tr("Buscando actualizaciones…", "Checking for updates…", "جارٍ التحقق من التحديثات…"));
            }
            return;
        }
        if (!manual && now >= lastCheckStartedMs && (now - lastCheckStartedMs) < MIN_AUTO_CHECK_GAP_MS) {
            return;
        }
        checkInFlight = true;
        lastCheckStartedMs = now;

        Thread worker = new Thread(() -> {
            try {
                synchronized (stageLock) { runUpdateCheck(manual); }
            } finally {
                checkInFlight = false;
            }
        }, "CeAppUpdater");
        worker.setDaemon(true);
        worker.start();
    }

    private void runUpdateCheck(boolean manual) {
        String previous = STATE_READY.equals(stateType) ? targetVersion : null;
        boolean zh = getLangCode().startsWith("zh");
        lastCheckResult = "";
        lastError = null;
        updateState(STATE_CHECKING, null);
        File part = new File(getOtaDir(appContext), "update.apk.part");
        try {
            JSONObject release = fetchJsonFollowRedirects(RELEASES_LATEST_URL);
            if (release == null || release.optBoolean("draft") || release.optBoolean("prerelease")) {
                throw new IllegalStateException("release");
            }
            String tag = release.optString("tag_name");
            if (!tag.matches("v[0-9]{1,8}(\\.[0-9]{1,8}){2,3}")) throw new IllegalStateException("release");
            String version = tag.substring(1);
            if (!isRemoteNewer(getInstalledVersion(), version)) {
                lastCheckResult = "up-to-date";
                updateState(STATE_IDLE, null);
                if (manual) showToast(zh ? "已是最新版本" : "Codex is up to date");
                return;
            }
            String filename = (BuildConfig.DEBUG ? "Codex-Dev-" : "Codex-") + tag + ".apk";
            String url = "https://github.com/" + RELEASE_REPOSITORY + "/releases/download/" + tag + "/" + filename;
            JSONArray assets = release.optJSONArray("assets");
            JSONObject found = null;
            for (int i = 0; assets != null && i < assets.length(); i++) {
                JSONObject a = assets.getJSONObject(i);
                if (filename.equals(a.optString("name")) && url.equals(a.optString("browser_download_url"))) found = a;
            }
            if (found == null || found.optLong("size") < 1024 ||
                    !found.optString("digest").matches("sha256:[a-f0-9]{64}")) throw new IllegalStateException("asset");
            long length = found.getLong("size");
            String digest = found.getString("digest");
            File apk = getStagedApkFile(appContext);
            if (apk.length() != length || !verified(apk, version, digest)) {
                updateState(STATE_AVAILABLE, version);
                updateState(STATE_DOWNLOADING, version);
                downloadBinaryFollowRedirects(url, part, length, version);
                if (!verified(part, version, digest)) throw new SecurityException("verification");
                android.system.Os.rename(part.getPath(), apk.getPath());
            }
            writeStagedMeta(getStagedMetaFile(appContext), version, length, digest);
            lastCheckResult = "ready";
            updateState(STATE_READY, version);
            if (manual) showToast(zh ? "新版本 " + tag + " 已就绪" : "Update " + tag + " is ready");
        } catch (Exception e) {
            Log.w(TAG, "Update check failed: " + e.getClass().getSimpleName());
            lastCheckResult = "error";
            String reason = String.valueOf(e.getMessage());
            lastError = e instanceof SecurityException ? "verification"
                    : reason.matches(".*HTTP (403|429).*") ? "rate"
                    : reason.equals("asset") || reason.equals("release") ? "asset" : "network";
            updateState(previous == null ? STATE_IDLE : STATE_READY, previous);
            if (manual) showToast(zh ? "检查更新失败，请稍后重试" : "Update check failed. Try again later.");
        } finally {
            if (part.exists()) part.delete();
        }
    }

    private boolean verified(File file, String version, String digest) {
        if (!digest.matches("sha256:[a-f0-9]{64}") || !isValidApkArchive(file)) return false;
        try (FileInputStream input = new FileInputStream(file)) {
            PackageManager pm = appContext.getPackageManager();
            PackageInfo info = pm.getPackageArchiveInfo(file.getAbsolutePath(), 0);
            if (info == null || !version.equals(info.versionName) || !isRemoteNewer(getInstalledVersion(), version)
                    || info.getLongVersionCode() <= pm.getPackageInfo(appContext.getPackageName(), 0).getLongVersionCode()) return false;
            MessageDigest sha = MessageDigest.getInstance("SHA-256");
            byte[] buffer = new byte[65536];
            for (int n; (n = input.read(buffer)) >= 0;) sha.update(buffer, 0, n);
            StringBuilder hash = new StringBuilder("sha256:");
            for (byte b : sha.digest()) hash.append(String.format(Locale.ROOT, "%02x", b & 255));
            return digest.contentEquals(hash);
        } catch (Exception e) {
            return false;
        }
    }

    private boolean verifyStaged(File apk) {
        synchronized (stageLock) {
            try {
                JSONObject meta = new JSONObject(readSmallFile(getStagedMetaFile(appContext)));
                return apk.length() == meta.getLong("size") && verified(apk, meta.getString("version"), meta.getString("digest"));
            } catch (Exception e) {
                return false;
            }
        }
    }

    private static boolean isAllowedOtaUrl(URL url) {
        if (url == null || !"https".equalsIgnoreCase(url.getProtocol())) {
            return false;
        }
        String host = url.getHost();
        if (host == null || url.getUserInfo() != null || url.getPort() != -1 || url.getRef() != null) {
            return false;
        }
        String lower = host.trim().toLowerCase(Locale.ROOT);
        String path = url.getPath() != null ? url.getPath() : "";
        if ("api.github.com".equals(lower)) {
            return RELEASES_LATEST_URL.equals(url.toString());
        }
        if ("github.com".equals(lower)) {
            return path.startsWith("/" + RELEASE_REPOSITORY + "/releases/download/");
        }
        return "objects.githubusercontent.com".equals(lower)
                || "release-assets.githubusercontent.com".equals(lower);
    }

    private static JSONObject fetchJsonFollowRedirects(String urlStr) throws Exception {
        String currentUrl = urlStr;
        for (int hop = 0; hop < 6; hop++) {
            URL u = new URL(currentUrl);
            if (!isAllowedOtaUrl(u)) {
                throw new SecurityException("Blocked OTA metadata URL: " + currentUrl);
            }
            HttpURLConnection conn = (HttpURLConnection) u.openConnection();
            conn.setInstanceFollowRedirects(false);
            conn.setConnectTimeout(15_000);
            conn.setReadTimeout(20_000);
            conn.setRequestMethod("GET");
            conn.setRequestProperty("User-Agent", USER_AGENT);
            conn.setRequestProperty("Accept", "application/vnd.github+json");
            try {
                int code = conn.getResponseCode();
                if (code == 301 || code == 302 || code == 303 || code == 307 || code == 308) {
                    String loc = conn.getHeaderField("Location");
                    if (loc == null || loc.isEmpty()) {
                        throw new IllegalStateException("Redirect missing Location");
                    }
                    URL nextUrl = new URL(u, loc);
                    if (!RELEASES_LATEST_URL.equals(nextUrl.toString())) {
                        throw new SecurityException("Blocked OTA metadata redirect");
                    }
                    currentUrl = nextUrl.toString();
                    continue;
                }
                if (code == 404) {
                    return null;
                }
                if (code != 200) {
                    throw new IllegalStateException("GitHub API HTTP " + code);
                }
                try (InputStream in = new BufferedInputStream(conn.getInputStream());
                     ByteArrayOutputStream bos = new ByteArrayOutputStream()) {
                    byte[] buf = new byte[8192];
                    int n;
                    while ((n = in.read(buf)) != -1) {
                        bos.write(buf, 0, n);
                    }
                    return new JSONObject(new String(bos.toByteArray(), StandardCharsets.UTF_8));
                }
            } finally {
                conn.disconnect();
            }
        }
        throw new IllegalStateException("Too many redirects");
    }

    private void downloadBinaryFollowRedirects(String urlStr, File destFile,
                                               long expectedSize, String remoteVer) throws Exception {
        String currentUrl = urlStr;
        for (int hop = 0; hop < 6; hop++) {
            URL u = new URL(currentUrl);
            if (!isAllowedOtaUrl(u)) {
                throw new SecurityException("Blocked OTA download URL: " + currentUrl);
            }
            HttpURLConnection conn = (HttpURLConnection) u.openConnection();
            conn.setInstanceFollowRedirects(false);
            conn.setConnectTimeout(20_000);
            conn.setReadTimeout(60_000);
            conn.setRequestMethod("GET");
            conn.setRequestProperty("User-Agent", USER_AGENT);
            conn.setRequestProperty("Accept", "application/octet-stream, */*");
            try {
                int code = conn.getResponseCode();
                if (code == 301 || code == 302 || code == 303 || code == 307 || code == 308) {
                    String loc = conn.getHeaderField("Location");
                    if (loc == null || loc.isEmpty()) {
                        throw new IllegalStateException("Asset redirect missing Location");
                    }
                    URL nextUrl = new URL(u, loc);
                    if (!isAllowedOtaUrl(nextUrl) || !("objects.githubusercontent.com".equals(nextUrl.getHost())
                            || "release-assets.githubusercontent.com".equals(nextUrl.getHost()))) {
                        throw new SecurityException("Blocked OTA asset redirect");
                    }
                    currentUrl = nextUrl.toString();
                    continue;
                }
                if (code != 200) {
                    throw new IllegalStateException("Download HTTP " + code);
                }
                long contentLen = conn.getContentLengthLong();
                long denom = expectedSize > 0L ? expectedSize : contentLen;
                long total = 0L;
                long lastEmitMs = 0L;
                try (InputStream in = new BufferedInputStream(conn.getInputStream(), 65536);
                     OutputStream out = new BufferedOutputStream(new FileOutputStream(destFile), 65536)) {
                    byte[] buf = new byte[65536];
                    int n;
                    while ((n = in.read(buf)) != -1) {
                        out.write(buf, 0, n);
                        total += n;
                        if (total > expectedSize) throw new SecurityException("Unexpected size");
                        if (denom > 0L) {
                            int pct = (int) Math.min(100L, (total * 100L) / denom);
                            long now = System.currentTimeMillis();
                            if (pct != this.downloadProgress && (now - lastEmitMs >= 250L || pct == 100)) {
                                this.downloadProgress = pct;
                                lastEmitMs = now;
                                emitStateToWebView();
                            }
                        }
                    }
                    out.flush();
                }
                if (expectedSize > 0L && total != expectedSize) {
                    destFile.delete();
                    throw new IllegalStateException("Incomplete APK download (" + total + "/" + expectedSize + " bytes)");
                }
                return;
            } finally {
                conn.disconnect();
            }
        }
        throw new IllegalStateException("Too many download redirects");
    }

    private static Set<String> extractSignerSha256Digests(PackageInfo pi) {
        Set<String> digests = new HashSet<>();
        if (pi == null) {
            return digests;
        }
        try {
            Signature[] sigs = null;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                SigningInfo si = pi.signingInfo;
                if (si != null) {
                    sigs = si.hasMultipleSigners()
                            ? si.getApkContentsSigners()
                            : si.getSigningCertificateHistory();
                }
            }
            if ((sigs == null || sigs.length == 0) && pi.signatures != null) {
                sigs = pi.signatures;
            }
            if (sigs != null) {
                for (Signature s : sigs) {
                    if (s == null) continue;
                    byte[] hash = MessageDigest.getInstance("SHA-256").digest(s.toByteArray());
                    StringBuilder hex = new StringBuilder(hash.length * 2);
                    for (byte b : hash) {
                        hex.append(String.format("%02x", b & 0xff));
                    }
                    digests.add(hex.toString());
                }
            }
        } catch (Throwable ignored) {
        }
        return digests;
    }

    private boolean isValidApkArchive(File apkFile) {
        if (apkFile == null || !apkFile.isFile() || apkFile.length() < 1024L) {
            return false;
        }
        try (FileInputStream fis = new FileInputStream(apkFile)) {
            byte[] magic = new byte[4];
            if (fis.read(magic) != 4
                    || magic[0] != 0x50 || magic[1] != 0x4B || magic[2] != 0x03 || magic[3] != 0x04) {
                return false;
            }
        } catch (Throwable t) {
            return false;
        }
        try {
            PackageManager pm = appContext.getPackageManager();
            int flags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                    ? PackageManager.GET_SIGNING_CERTIFICATES
                    : PackageManager.GET_SIGNATURES;
            PackageInfo archiveInfo = pm.getPackageArchiveInfo(apkFile.getAbsolutePath(), flags);
            if (archiveInfo == null || !appContext.getPackageName().equals(archiveInfo.packageName)) {
                return false;
            }
            PackageInfo installedInfo = pm.getPackageInfo(appContext.getPackageName(), flags);
            Set<String> installedCerts = extractSignerSha256Digests(installedInfo);
            Set<String> archiveCerts = extractSignerSha256Digests(archiveInfo);
            if (installedCerts.isEmpty() || archiveCerts.isEmpty()) {
                Log.w(TAG, "OTA APK rejected: missing signing certificate metadata");
                return false;
            }
            for (String d : archiveCerts) {
                if (installedCerts.contains(d)) {
                    return true;
                }
            }
            Log.e(TAG, "OTA APK rejected: signing certificate SHA-256 mismatch against installed app");
            return false;
        } catch (Throwable t) {
            Log.w(TAG, "OTA APK verification failed: " + t.getMessage());
            return false;
        }
    }

    public void applyUpdate() {
        cancelUpdateReadyNotification();
        final File apk = getStagedApkFile(appContext);
        Thread installerThread = new Thread(() -> {
            if (!apk.isFile() || !verifyStaged(apk)) {
                checkForUpdates(true);
                return;
            }
            if (trySilentInstallViaShizuku(apk)) {
                return;
            }
            mainHandler.post(() -> launchSystemPackageInstaller(MainActivity.activeActivity));
        }, "CeApkInstaller");
        installerThread.setDaemon(true);
        installerThread.start();
    }

    private boolean trySilentInstallViaShizuku(File apkFile) {
        try {
            ShizukuBridge shizuku = new ShizukuBridge(appContext);
            if (!shizuku.isAvailable()) {
                return false;
            }
            String idCheck = shizuku.exec("id");
            if (idCheck == null || (!idCheck.contains("uid=2000") && !idCheck.contains("uid=0"))) {
                return false;
            }

            File rish = new RishLocator(appContext).rishBinary();
            if (!rish.isFile() || !rish.canExecute()) {
                return false;
            }

            String pkg = appContext.getPackageName();
            String remoteTmp = "/data/local/tmp/ce_ota_" + pkg.replace('.', '_') + ".apk";

            showToast(tr("Instalando actualización vía Shizuku…", "Installing update via Shizuku…"));

            ProcessBuilder pb = new ProcessBuilder(
                    rish.getAbsolutePath(),
                    "-c",
                    "env -u LD_LIBRARY_PATH sh -c 'rm -f " + remoteTmp
                            + " && cat > " + remoteTmp
                            + " && chmod 644 " + remoteTmp
                            + " && wc -c < " + remoteTmp + "'");
            pb.redirectErrorStream(true);
            Map<String, String> env = pb.environment();
            env.remove("LD_LIBRARY_PATH");
            env.put("RISH_APPLICATION_ID", pkg);
            pb.directory(appContext.getFilesDir());

            Process p = pb.start();
            try (InputStream fis = new BufferedInputStream(new FileInputStream(apkFile), 65536);
                 OutputStream pos = new BufferedOutputStream(p.getOutputStream(), 65536)) {
                byte[] buf = new byte[65536];
                int n;
                while ((n = fis.read(buf)) != -1) {
                    pos.write(buf, 0, n);
                }
                pos.flush();
            }

            StringBuilder out = new StringBuilder();
            try (BufferedReader br = new BufferedReader(new InputStreamReader(p.getInputStream()))) {
                String line;
                while ((line = br.readLine()) != null) {
                    out.append(line.trim());
                }
            }
            int code = p.waitFor();
            if (code != 0) {
                Log.w(TAG, "Shizuku stream APK exited " + code + ": " + out);
                return false;
            }

            long remoteBytes = -1L;
            try {
                remoteBytes = Long.parseLong(out.toString().replaceAll("[^0-9]", ""));
            } catch (NumberFormatException ignored) {
            }
            if (remoteBytes != apkFile.length()) {
                shizuku.exec("rm -f " + remoteTmp);
                Log.w(TAG, "Shizuku size mismatch: " + remoteBytes + " != " + apkFile.length());
                return false;
            }

            String installCmd = "nohup sh -c 'sleep 0.6; pm install -r -d " + remoteTmp
                    + " >/dev/null 2>&1; rm -f " + remoteTmp
                    + "; monkey -p " + pkg + " -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1'"
                    + " </dev/null >/dev/null 2>&1 &";
            String res = shizuku.exec(installCmd);
            if (res != null && res.startsWith("error:")) {
                shizuku.exec("rm -f " + remoteTmp);
                return false;
            }
            Log.i(TAG, "Detached Shizuku pm install scheduled for " + remoteTmp);
            return true;
        } catch (Throwable t) {
            Log.w(TAG, "Shizuku install fallback: " + t.getMessage());
            return false;
        }
    }

    private void launchSystemPackageInstaller(Activity activity) {
        try {
            Context host = activity != null ? activity : appContext;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                    && !appContext.getPackageManager().canRequestPackageInstalls()) {
                pendingInstallAfterPermission = true;
                showToast(getLangCode().equals("zh")?"请允许安装未知应用，然后返回继续安装":tr("Permite 'Instalar apps desconocidas' para actualizar",
                        "Allow 'Install unknown apps' to apply update"));
                Intent permIntent = new Intent(
                        Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:" + appContext.getPackageName()));
                if (!(host instanceof Activity)) {
                    permIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                }
                host.startActivity(permIntent);
                return;
            }

            pendingInstallAfterPermission = false;
            new Thread(()->{
                synchronized(stageLock){
                    File apk=getStagedApkFile(appContext);
                    if(!verifyStaged(apk)){checkForUpdates(true);return;}
                    try{
                        InstallResult.install(appContext,appContext.getPackageName(),new FileInputStream(apk),apk.length());
                    }catch(Exception e){
                        Log.e(TAG,"Install session failed",e);
                        showToast(getLangCode().equals("zh")?"无法提交更新，请检查存储空间和安装权限":"Check storage and installation permissions");
                    }
                }
            },"CeInstallSession").start();
        } catch (RuntimeException e) {
            Log.e(TAG,"Cannot open installer settings",e);
            pendingInstallAfterPermission=false;
            showToast(getLangCode().equals("zh")?"请在系统设置中允许安装未知应用":"Allow installing unknown apps in Settings");
        }
    }

    private static void writeStagedMeta(File metaFile, String version, long size, String digest) throws Exception {
        File temp = new File(metaFile.getParentFile(), "update.json.part");
        {
            JSONObject obj = new JSONObject();
            obj.put("version", version);
            obj.put("size", size);
            obj.put("digest", digest);
            obj.put("savedAt", System.currentTimeMillis());
            try (FileOutputStream fos = new FileOutputStream(temp)) {
                fos.write(obj.toString().getBytes(StandardCharsets.UTF_8));
            }
        }
        android.system.Os.rename(temp.getPath(), metaFile.getPath());
    }

    private static String readSmallFile(File f) throws Exception {
        try (FileInputStream fis = new FileInputStream(f);
             ByteArrayOutputStream bos = new ByteArrayOutputStream()) {
            byte[] buf = new byte[4096];
            int n;
            while ((n = fis.read(buf)) != -1) {
                bos.write(buf, 0, n);
            }
            return new String(bos.toByteArray(), StandardCharsets.UTF_8);
        }
    }

    private void postUpdateReadyNotification(String version) {
        if (version == null || version.isEmpty() || version.equals(lastNotifiedVersion)) {
            return;
        }
        lastNotifiedVersion = version;
        try {
            NotificationManager nm = (NotificationManager) appContext.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) {
                return;
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                NotificationChannel ch = new NotificationChannel(
                        UPDATES_CHANNEL_ID,
                        "App Updates",
                        NotificationManager.IMPORTANCE_DEFAULT);
                nm.createNotificationChannel(ch);
            }
            int iconId = appContext.getResources().getIdentifier(
                    "ic_notification", "drawable", appContext.getPackageName());
            if (iconId == 0) {
                iconId = android.R.drawable.stat_sys_download_done;
            }
            Intent tapIntent = appContext.getPackageManager().getLaunchIntentForPackage(appContext.getPackageName());
            if (tapIntent == null) {
                tapIntent = new Intent(appContext, com.ce.ide.ui.launcher.LauncherDarkActivity.class);
            }
            tapIntent.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            tapIntent.putExtra(MainActivity.EXTRA_APPLY_OTA_UPDATE, true);
            tapIntent.putExtra(EXTRA_OTA_NONCE, PROCESS_OTA_NONCE);
            int piFlags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
                    ? (PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE)
                    : PendingIntent.FLAG_UPDATE_CURRENT;
            PendingIntent pi = PendingIntent.getActivity(appContext, UPDATE_NOTIFICATION_ID, tapIntent, piFlags);

            String title = tr("Codex v" + version + " listo para instalar",
                    "Codex v" + version + " ready to install",
                    "تحديث Codex v" + version + " جاهز للتثبيت");
            String body = tr("Actualización descargada y verificada. Toca para instalar sin perder tus datos.",
                    "Update downloaded and verified. Tap to install without losing data.",
                    "تم تنزيل التحديث والتحقق منه. اضغط للتثبيت دون فقدان بياناتك.");
            Notification.Builder builder = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                    ? new Notification.Builder(appContext, UPDATES_CHANNEL_ID)
                    : new Notification.Builder(appContext);
            builder.setContentTitle(title)
                    .setContentText(body)
                    .setStyle(new Notification.BigTextStyle().bigText(body))
                    .setSmallIcon(iconId)
                    .setContentIntent(pi)
                    .setOnlyAlertOnce(true)
                    .setAutoCancel(true);
            nm.notify(UPDATE_NOTIFICATION_TAG, UPDATE_NOTIFICATION_ID, builder.build());
        } catch (Throwable ignored) {
        }
    }

    private void cancelUpdateReadyNotification() {
        try {
            NotificationManager nm = (NotificationManager) appContext.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) {
                nm.cancel(UPDATE_NOTIFICATION_TAG, UPDATE_NOTIFICATION_ID);
            }
        } catch (Throwable ignored) {
        }
    }

    private static void copyFile(File src, File dst) throws Exception {
        try (InputStream in = new BufferedInputStream(new FileInputStream(src), 65536);
             OutputStream out = new BufferedOutputStream(new FileOutputStream(dst), 65536)) {
            byte[] buf = new byte[65536];
            int n;
            while ((n = in.read(buf)) != -1) {
                out.write(buf, 0, n);
            }
            out.flush();
        }
    }
}
