package com.ce.ide.bridge;

import android.app.Activity;
import android.content.Context;
import com.ce.ide.install.EnvInstaller;
import com.ce.ide.theme.AppDialogs;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.util.Map;
import java.util.concurrent.atomic.AtomicBoolean;

public final class ChromiumSetup {
    private static final AtomicBoolean dialog = new AtomicBoolean();
    private static final Installation installation = new Installation();

    private ChromiumSetup() {}

    static boolean present(File prefix) {
        for (String name : new String[]{"chromium","chromium-browser","google-chrome"}) {
            File f = new File(prefix, "bin/" + name);
            if (f.isFile() && f.canExecute()) return true;
        }
        return false;
    }

    interface Packages {
        boolean update() throws Exception;
        boolean install() throws Exception;
    }

    static final class Installation {
        private final AtomicBoolean busy = new AtomicBoolean();
        private volatile String stage = "missing";
        String status(File prefix) {
            if (busy.get()) return stage;
            if (present(prefix)) return "ready";
            return "ready".equals(stage) ? "missing" : stage;
        }
        void run(File prefix, Packages packages) {
            if (!busy.compareAndSet(false, true)) return;
            String failure = "index-error";
            try {
                if (present(prefix)) { stage = "ready"; return; }
                stage = "updating";
                if (!packages.update()) { stage = failure; return; }
                stage = "installing";
                failure = "install-error";
                if (!packages.install()) { stage = failure; return; }
                stage = present(prefix) ? "ready" : "incomplete";
            } catch (Exception error) {
                if (error instanceof InterruptedException) Thread.currentThread().interrupt();
                stage = failure;
            } finally {
                busy.set(false);
            }
        }
    }

    public static String status(Context context) {
        return installation.status(EnvInstaller.prefix(context));
    }

    public static void prompt(Activity host, boolean zh) {
        Context context = host.getApplicationContext();
        File prefix = EnvInstaller.prefix(context);
        if (installation.busy.get() || present(prefix) || !dialog.compareAndSet(false, true)) return;
        try {
            AppDialogs.builder(host)
                .setTitle(zh ? "安装 Chromium 引擎" : "Install Chromium")
                .setMessage(zh
                    ? "将通过应用内的软件源下载 Chromium 及依赖。引擎本体约需下载 156 MiB，安装后占用约 653 MiB，实际大小会随版本和依赖变化。请预留足够空间并使用稳定网络。\n\n仅供临时浏览，请勿输入敏感信息。"
                    : "Download Chromium and its dependencies from the app’s package sources. The browser alone is about 156 MiB to download and 653 MiB installed. Sizes vary by version and dependencies. Use a stable connection.\n\nTemporary browsing only. Avoid sensitive information.")
                .setNegativeButton(android.R.string.cancel, null)
                .setPositiveButton(zh ? "下载并安装" : "Download and install", (d, w) -> {
                    new Thread(() -> installation.run(prefix, new Packages() {
                        public boolean update() throws Exception { return execute(context, prefix, true); }
                        public boolean install() throws Exception { return execute(context, prefix, false); }
                    }), "ChromiumSetup").start();
                })
                .setOnDismissListener(d -> dialog.set(false))
                .show();
        } catch (RuntimeException error) {
            dialog.set(false);
            throw error;
        }
    }

    // No shell, terminal, workspace path or arguments from WebView.
    static ProcessBuilder command(File home, File prefix, File tmp, boolean update) {
        String pkg = new File(prefix, "bin/ce-box").getPath();
        ProcessBuilder process = update ? new ProcessBuilder(pkg, "pkg", "update")
            : new ProcessBuilder(pkg, "pkg", "install", "chromium");
        process.directory(home).redirectErrorStream(true);
        Map<String,String> env = process.environment();
        env.clear();
        env.put("HOME", home.getPath());
        env.put("PREFIX", prefix.getPath());
        env.put("PATH", new File(prefix, "bin") + ":/system/bin");
        env.put("LD_LIBRARY_PATH", new File(prefix, "lib").getPath());
        env.put("SSL_CERT_FILE", new File(prefix,"etc/tls/cert.pem").getPath());
        env.put("TMPDIR", tmp.getPath());
        env.put("ANDROID_ROOT", "/system");
        env.put("ANDROID_DATA", "/data");
        env.put("LANG", "C.UTF-8");
        return process;
    }
    private static boolean execute(Context ctx, File prefix, boolean update) throws IOException, InterruptedException {
        Process child = command(ctx.getFilesDir(), prefix, ctx.getCacheDir(), update).start();
        try {
            child.getOutputStream().close();
            try (InputStream stream = child.getInputStream()) {
                byte[] buffer = new byte[8192];
                while (stream.read(buffer) != -1) { /* Never forward package logs to the page. */ }
            }
            return child.waitFor() == 0;
        } finally {
            if (child.isAlive()) child.destroy();
        }
    }
}
