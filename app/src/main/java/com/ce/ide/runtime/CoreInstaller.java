package com.ce.ide.runtime;

import android.content.Context;
import android.util.Log;

import com.ce.ide.install.EnvInstaller;
import com.ce.ide.install.TarExtractor;
import com.ce.ide.util.AssetUnpacker;
import com.ce.ide.util.AtomicFileWriter;
import com.ce.ide.util.FileModeUtil;
import com.ce.ide.util.IoUtil;
import com.ce.ide.util.Sha256;

import android.content.res.AssetFileDescriptor;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.HashSet;
import java.util.Set;

/** Phase 1: extract + verify OpenAI Codex Extension host, static ARM64 codex CLI, and Bionic Node. */
public final class CoreInstaller {

    private static final String TAG = "CoreInstaller";

    private CoreInstaller() {
    }

    static boolean supportsArm64(String[] abis) {
        if (abis == null) return false;
        for (String abi : abis) if ("arm64-v8a".equals(abi)) return true;
        return false;
    }

    public static void installCore(RuntimeManager rm) {
        if (!supportsArm64(android.os.Build.SUPPORTED_ABIS)) {
            throw new IllegalStateException("Codex Android requires a 64-bit ARM64 device");
        }
        Context ctx = rm.appContext();
        File runtimeDir = rm.getRuntimeDir();
        String expectedHash = getAssetManifestHash(ctx);
        boolean upToDate = isRuntimeUpToDate(rm, expectedHash);

        if (!upToDate) {
            Set<File> keep = verifiedNative(ctx, runtimeDir);
            Log.i(TAG, "Refreshing runtime, verified native files retained=" + keep.size());
            try {
                wipe(rm, runtimeDir, keep);
                AssetUnpacker.unpackTree(ctx.getAssets(), RuntimePaths.RUNTIME_ASSET, runtimeDir);
            } catch (IOException e) {
                throw new IllegalStateException(
                        "cannot unpack assets/runtime into " + runtimeDir + ": " + e.getMessage(), e);
            }

            String manifestError = ManifestVerifier.verifyError(ctx, runtimeDir);
            if (manifestError != null) {
                throw new IllegalStateException("runtime integrity check failed: " + manifestError);
            }

            if (keep.isEmpty()) {
                try (InputStream coreStream = ctx.getAssets().open(RuntimePaths.CORE_ARCHIVE_ASSET)) {
                    TarExtractor.untarGz(coreStream, runtimeDir);
                } catch (IOException e) {
                    throw new IllegalStateException("cannot extract " + RuntimePaths.CORE_ARCHIVE_ASSET, e);
                }
            }

            FileModeUtil.recursiveSetReadableExecutable(rm.getBinDir());
            if (rm.getNodeLibDir().isDirectory()) {
                FileModeUtil.recursiveSetReadableExecutable(rm.getNodeLibDir());
            }
            File hostServe = new File(runtimeDir, "host/codex-serve.cjs");
            if (hostServe.isFile()) {
                FileModeUtil.setExec(hostServe);
            }

            writeMarker(rm.getRuntimeDir(), RuntimePaths.RUNTIME_MARKER, expectedHash);
        } else {
            Log.i(TAG, "runtime up to date (manifest hash matched); skipping extract");
        }

        // assets/web is outside the runtime manifest and can change on a web-only update.
        File apk = new File(ctx.getApplicationInfo().sourceDir);
        String webVersion = apk.getAbsolutePath() + ":" + apk.lastModified() + ":" + apk.length();
        File webDir = rm.getWebDir();
        if (!upToDate || !webReady(webDir, webVersion)) {
            try {
                AssetUnpacker.unpackTree(ctx.getAssets(), RuntimePaths.WEB_ASSET, webDir);
                writeMarker(webDir, RuntimePaths.WEB_MARKER, webVersion);
            } catch (IOException e) {
                throw new IllegalStateException(
                        "cannot unpack assets/web into " + webDir + ": " + e.getMessage(), e);
            }
        }

        rm.writeNetworkConfig();
        rm.startNetworkMonitor();
        OnboardingSeeder.seed(ctx, rm.getCodexDir(), rm.getProjectsDir(), rm.getHttpsPort(), rm.getCsrfToken());
        File bin = rm.getBinDir();
        // EnvInstallScheduler refreshes the full tool set after launch.
        if (EnvInstaller.isInstalled(ctx)) {
            if (!upToDate || !ShellBridgeInstaller.readyForLaunch(bin)) {
                ShellBridgeInstaller.install(rm);
            }
        } else {
            ShellBridgeInstaller.installFallbackBridges(bin, ctx);
            ShellBridgeInstaller.installOpenUrlShims(bin, ctx);
        }
        ensureUsrBinCoreLinks(ctx, bin);
    }

    private static boolean webReady(File dir, String expected) {
        // The web bundle is immutable for a given APK.  Scanning every asset on
        // every cold start made the first frame wait behind thousands of APK
        // asset lookups on slower Android storage.  The marker plus a few
        // always-required entry points is enough for the normal path.  A
        // missing sentinel still falls back to the regular unpack path, so a
        // partial install is repaired instead of being accepted.
        try (InputStream stream = new FileInputStream(new File(dir, RuntimePaths.WEB_MARKER))) {
            if (!expected.equals(IoUtil.readAll(stream, "UTF-8").trim())) return false;
            for (String sentinel : new String[]{
                    "__ce_android_boot.js", "__ce_workbench.js", "__ce_file_explorer.js", "__ce_editor.js",
                    "__ce_workbench.css", "__ce_file_explorer.css"}) {
                File file = new File(dir, sentinel);
                if (!file.isFile() || file.length() == 0) return false;
            }
            return true;
        } catch (IOException ignored) {
            return false;
        }
    }

    public static void ensureUsrBinCoreLinks(Context ctx, File runtimeBin) {
        try {
            File usrBin = new File(ctx.getFilesDir(), "usr/bin");
            if (!usrBin.isDirectory() && !usrBin.mkdirs()) {
                return;
            }
            for (String tool : new String[]{"codex", "codex-code-mode-host", "node"}) {
                File src = new File(runtimeBin, tool);
                File dst = new File(usrBin, tool);
                if (src.isFile() && !dst.exists()) {
                    try {
                        android.system.Os.symlink(src.getAbsolutePath(), dst.getAbsolutePath());
                    } catch (Throwable ignored) {
                    }
                }
            }
        } catch (Throwable ignored) {
        }
    }

    private static boolean isRuntimeUpToDate(RuntimeManager rm, String expectedHash) {
        if (expectedHash == null || expectedHash.isEmpty()) {
            return false;
        }
        File marker = new File(rm.getRuntimeDir(), RuntimePaths.RUNTIME_MARKER);
        File core = new File(rm.getBinDir(), RuntimePaths.CORE_NAME);
        File codexElf = new File(rm.getBinDir(), "codex.elf");
        File codeModeHost = new File(rm.getBinDir(), "codex-code-mode-host");
        File nodeElf = new File(rm.getBinDir(), "node.elf");
        File index = new File(rm.getRuntimeDir(), "host/webview-index.json");
        if (!marker.isFile() || !core.isFile() || !codexElf.isFile() || !codeModeHost.isFile() || !nodeElf.isFile() || !index.isFile()) {
            return false;
        }
        try (FileInputStream fis = new FileInputStream(marker)) {
            String actual = IoUtil.readAll(fis, "UTF-8").trim();
            return expectedHash.equals(actual);
        } catch (Exception e) {
            return false;
        }
    }

    private static String getAssetManifestHash(Context ctx) {
        try (InputStream in = ctx.getAssets().open(RuntimePaths.MANIFEST_ASSET)) {
            return Sha256.of(in);
        } catch (Exception e) {
            Log.w(TAG, "cannot hash asset manifest: " + e.getMessage());
            return "";
        }
    }

    private static void writeMarker(File dir, String name, String content) {
        try {
            AtomicFileWriter.writeText(new File(dir, name), content + "\n");
        } catch (Exception e) {
            Log.w(TAG, "cannot write marker " + name + ": " + e.getMessage());
        }
    }

    // The build verifies that this asset is stored without ZIP compression.
    static void webBundle(Context context, ProcessBuilder pb) throws IOException {
        File apk = new File(context.getApplicationInfo().sourceDir);
        try (AssetFileDescriptor asset = context.getAssets().openFd(RuntimePaths.WEBVIEW_PAK_ASSET)) {
            long start = asset.getStartOffset(), length = asset.getLength();
            if (start < 0 || length <= 0 || start > apk.length() - length)
                throw new IOException("Invalid WebView asset range");
            pb.environment().put("CE_WEB_APK", apk.getAbsolutePath());
            pb.environment().put("CE_WEB_START", Long.toString(start));
            pb.environment().put("CE_WEB_SIZE", Long.toString(length));
        }
    }

    // Only run the large-file comparison on an upgrade, never on ordinary starts.
    private static Set<File> verifiedNative(Context ctx, File dir) {
        Set<File> none = java.util.Collections.emptySet();
        if (!new File(dir, RuntimePaths.RUNTIME_MARKER).isFile()
                || java.nio.file.Files.isSymbolicLink(dir.toPath())) return none;
        try (InputStream stream = ctx.getAssets().open("runtime/core-files.json")) {
            org.json.JSONObject files = new org.json.JSONObject(IoUtil.readAll(stream, "UTF-8"));
            if (!files.has("bin/codex.elf") || !files.has("bin/node.elf")
                    || !files.has("bin/codex-code-mode-host")) return none;
            HashSet<File> keep = new HashSet<>();
            java.util.Iterator<String> names = files.keys();
            while (names.hasNext()) {
                String name = names.next();
                File file = new File(dir, name);
                if (!name.matches("(bin|node-lib)/[a-zA-Z0-9_.+-]+")
                        || java.nio.file.Files.isSymbolicLink(file.getParentFile().toPath())
                        || !java.nio.file.Files.isRegularFile(file.toPath(), java.nio.file.LinkOption.NOFOLLOW_LINKS)
                        || android.system.Os.lstat(file.getAbsolutePath()).st_nlink != 1
                        || !files.getString(name).equals(Sha256.of(file))) return none;
                keep.add(file);
                keep.add(file.getParentFile());
            }
            keep.add(dir);
            return keep;
        } catch (Exception e) {
            Log.w(TAG, "Native files require extraction", e);
            return none;
        }
    }

    private static void wipe(RuntimeManager rm, File dir, Set<File> keep) throws IOException {
        if (dir == null) {
            return;
        }
        try {
            android.system.StructStat st = android.system.Os.lstat(dir.getAbsolutePath());
            if (android.system.OsConstants.S_ISLNK(st.st_mode)) {
                if (!dir.delete()) {
                    try {
                        android.system.Os.remove(dir.getAbsolutePath());
                    } catch (Throwable t) {
                        throw new IOException("cannot remove symlink " + dir, t);
                    }
                }
                return;
            }
        } catch (Throwable ignored) {
            if (!dir.exists()) {
                return;
            }
        }
        if (keep.contains(dir) && dir.isFile()) return;
        assertSafeToWipe(rm, dir);
        if (!dir.exists()) {
            return;
        }
        if (dir.isDirectory()) {
            File[] children = dir.listFiles();
            if (children != null) {
                for (File child : children) {
                    wipe(rm, child, keep);
                }
            }
        }
        if (!keep.contains(dir) && !dir.delete()) {
            throw new IOException("cannot delete " + dir);
        }
    }

    private static void assertSafeToWipe(RuntimeManager rm, File dir) throws IOException {
        File files = rm.appContext().getFilesDir();
        String filesPath = files.getCanonicalPath();
        String target = dir.getCanonicalPath();
        if (!target.startsWith(filesPath + File.separator)) {
            throw new IOException("refusing to wipe outside filesDir: " + dir);
        }
        for (String protectedRel : new String[]{".codex", ".agents", ".config", ".local", ".gemini", "workspace"}) {
            String protPath = new File(files, protectedRel).getCanonicalPath();
            if (target.equals(protPath)
                    || target.startsWith(protPath + File.separator)
                    || protPath.startsWith(target + File.separator)) {
                throw new IOException("refusing to wipe user data under " + protectedRel + ": " + dir);
            }
        }
    }
}
