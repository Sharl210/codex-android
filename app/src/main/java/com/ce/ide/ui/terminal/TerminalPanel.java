package com.ce.ide.ui.terminal;

import android.app.Activity;
import android.app.AlertDialog;
import android.net.Uri;
import android.widget.FrameLayout;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.util.Base64;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebMessage;
import android.webkit.WebMessagePort;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import com.ce.ide.install.EnvInstaller;
import com.ce.ide.runtime.RuntimePaths;
import com.ce.ide.theme.ThemeManager;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.TimeUnit;

/** Local PTY and a packaged terminal renderer, with no shell API on the Codex WebView. */
public final class TerminalPanel {
    private final Activity host;
    private final FrameLayout parent;
    private final String path;
    private final Runnable onClose;
    private AlertDialog prompt;

    public TerminalPanel(Activity host, FrameLayout parent, String path, Runnable onClose) {
        this.host = host;
        this.parent = parent;
        this.path = path;
        this.onClose = onClose;
    }

    public boolean matches(String value) { return path.equals(value); }

    public void place(FrameLayout.LayoutParams bounds) {
        if (web == null) open();
        if (web == null) return;
        if (web.getParent() == null) parent.addView(web, bounds);
        else web.setLayoutParams(bounds);
        web.setVisibility(android.view.View.VISIBLE);
    }

    public void hide() {
        if (web == null || closed) return;
        web.clearFocus();
        web.setVisibility(android.view.View.INVISIBLE);
    }

    private void finish() {
        if (!closed) onClose.run();
    }

    private static final Uri ORIGIN = Uri.parse("https://ce-terminal.invalid");
    private static final String INDEX = ORIGIN + "/index.html";
    private static final String CSP = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline';"
            + " connect-src 'none'; frame-src 'none'; frame-ancestors 'none'; object-src 'none';"
            + " form-action 'none'; base-uri 'none'";
    private static final Map<String, String> ASSET_TYPES;
    private static final Map<String, String> ASSET_HEADERS;
    static {
        Map<String, String> types = new HashMap<>();
        types.put("/index.html", "text/html");
        types.put("/terminal.css", "text/css");
        types.put("/terminal.js", "application/javascript");
        types.put("/vendor/xterm.css", "text/css");
        types.put("/vendor/xterm.js", "application/javascript");
        types.put("/vendor/fit.js", "application/javascript");
        ASSET_TYPES = Collections.unmodifiableMap(types);
        Map<String, String> headers = new HashMap<>();
        headers.put("Content-Security-Policy", CSP);
        headers.put("Cache-Control", "no-store");
        headers.put("X-Content-Type-Options", "nosniff");
        ASSET_HEADERS = Collections.unmodifiableMap(headers);
    }
    private static final int OUTPUT_CHUNK = 12 * 1024;
    private static final int INPUT_LIMIT = 32 * 1024;

    private final Handler main = new Handler(Looper.getMainLooper());
    private static final java.util.List<Tab> tabs = new java.util.ArrayList<>();
    private static int sequence;
    private Tab current;
    private Size geometry;
    private static boolean listening;

    private File workspace;
    private ThemeManager theme;
    private WebView web;
    private WebMessagePort channel;
    private volatile boolean closed;
    private boolean confirmed;
    private boolean channelReady;
    private boolean geometryReady;
    private boolean chinese;
    private String lastStatus;
    private String locale;

    private static final class Size {
        final int cols;
        final int rows;

        Size(int cols, int rows) {
            this.cols = cols;
            this.rows = rows;
        }

        boolean matches(Size other) {
            return other != null && cols == other.cols && rows == other.rows;
        }
    }

    private void open() {
        locale = Locale.getDefault().toLanguageTag();
        chinese = "zh".equals(Locale.getDefault().getLanguage());
        theme = new ThemeManager(host);

        try {
            workspace = validatedWorkspace(path);
        } catch (IOException err) {
            com.ce.ide.theme.AppDialogs.builder(host)
                    .setTitle(tr("终端", "Terminal"))
                    .setMessage(tr("无法打开当前工作区。", "The current workspace could not be opened."))
                    .setPositiveButton(android.R.string.ok, (dialog, which) -> finish())
                    .setOnCancelListener(dialog -> finish())
                    .show();
            return;
        }

        buildWebView();
        for (Tab tab : tabs) if (tab.workspace.equals(workspace)) {
            confirmed = true;
            return;
        }
        prompt = com.ce.ide.theme.AppDialogs.builder(host)
                .setTitle(tr("打开本地终端？", "Open local terminal?"))
                .setMessage(workspace.getAbsolutePath() + "\n\n" + tr(
                        "终端命令以应用权限运行。返回后继续运行，关闭标签才结束。",
                        "Terminal commands run with the app’s permissions. Sessions continue until you close their tabs."))
                .setNegativeButton(android.R.string.cancel, (dialog, which) -> finish())
                .setPositiveButton(tr("打开终端", "Open terminal"), (dialog, which) -> {
                    confirmed = true;
                    startWhenReady();
                })
                .setOnCancelListener(dialog -> finish())
                .create();
        prompt.show();
        prompt.getButton(AlertDialog.BUTTON_POSITIVE).setFilterTouchesWhenObscured(true);
    }

    private File validatedWorkspace(String requested) throws IOException {
        if (requested == null || requested.isEmpty() || requested.length() > 4096) throw new IOException();
        File requestedPath = new File(requested);
        if (!requestedPath.isAbsolute()) throw new IOException();
        File candidate = requestedPath.getCanonicalFile();
        File storage = new File("/storage").getCanonicalFile();
        File shared = Environment.getExternalStorageDirectory().getCanonicalFile();
        File privateWorkspace = new File(host.getFilesDir(), "workspace").getCanonicalFile();
        if (!candidate.isDirectory() || !candidate.canRead()
                || !(strictlyInside(storage, candidate) || strictlyInside(shared, candidate)
                        || strictlyInside(privateWorkspace, candidate) || privateWorkspace.equals(candidate))) {
            throw new IOException();
        }
        return candidate;
    }

    private static boolean strictlyInside(File parent, File child) {
        return child.getPath().startsWith(parent.getPath() + File.separator);
    }

    private String tr(String zh, String en) {
        return chinese ? zh : en;
    }

    @SuppressWarnings("deprecation")
    public void refreshLayer() {
        com.ce.ide.core.BackgroundProtection.applyLayer(web);
    }

    private void buildWebView() {
        web = new WebView(host);
        refreshLayer();
        web.setAlpha(0f);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowFileAccessFromFileURLs(false);
        settings.setAllowUniversalAccessFromFileURLs(false);
        settings.setAllowContentAccess(false);
        settings.setDomStorageEnabled(false);
        settings.setSupportMultipleWindows(false);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        web.setFilterTouchesWhenObscured(true);
        theme.applyToWebView(web);
        web.setBackgroundColor(theme.getBackgroundColor());
        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                String mime = ASSET_TYPES.get(url.getPath() == null ? "" : url.getPath());
                if (mime != null && "GET".equals(request.getMethod())
                        && ORIGIN.getScheme().equals(url.getScheme())
                        && ORIGIN.getEncodedAuthority().equals(url.getEncodedAuthority())
                        && url.getQuery() == null) {
                    try {
                        InputStream asset = host.getAssets().open("web/terminal" + url.getPath());
                        return new WebResourceResponse(mime, "UTF-8", 200, "OK", ASSET_HEADERS, asset);
                    } catch (IOException ignored) {
                        // Return a local error rather than a network fallback.
                    }
                }
                return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found",
                        Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return true;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                if (closed || channel != null || !INDEX.equals(url)) return;
                WebMessagePort[] ports = view.createWebMessageChannel();
                channel = ports[0];
                channel.setWebMessageCallback(new WebMessagePort.WebMessageCallback() {
                    @Override
                    public void onMessage(WebMessagePort port, WebMessage message) {
                        if (!closed && port == channel) receive(message.getData());
                    }
                }, main);
                view.postWebMessage(new WebMessage("ce-terminal", new WebMessagePort[]{ports[1]}), ORIGIN);
            }

            @Override
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                finish();
                return true;
            }
        });
        lastStatus = tr("等待打开终端", "Waiting to open terminal");
        web.loadUrl(INDEX);
    }

    private void receive(String raw) {
        if (raw == null || raw.length() > INPUT_LIMIT + 128) return;
        try {
            JSONObject packet = new JSONObject(raw);
            switch (packet.optString("type")) {
                case "ready":
                    if (channelReady) return;
                    channelReady = true;
                    JSONObject config = new JSONObject();
                    config.put("locale", locale);
                    config.put("theme", theme.getTheme());
                    config.put("workspace", workspace.getAbsolutePath());
                    config.put("status", lastStatus);
                    send("config", config);
                    break;
                case "resize":
                    if (!channelReady) return;
                    int cols = packet.optInt("cols");
                    int rows = packet.optInt("rows");
                    if (cols < 2 || cols > 500 || rows < 1 || rows > 500) return;
                    geometry = new Size(cols, rows);
                    if (current != null) current.requestedSize = geometry;
                    if (!geometryReady) {
                        web.postVisualStateCallback(1L, new WebView.VisualStateCallback() {
                            @Override public void onComplete(long id) {
                                if (!closed && web != null) web.setAlpha(1f);
                            }
                        });
                    }
                    geometryReady = true;
                    startWhenReady();
                    break;
                case "input":
                    if (current == null || packet.optInt("id") != current.id || !current.active) return;
                    byte[] data = packet.optString("data").getBytes(StandardCharsets.UTF_8);
                    if (data.length == 0 || data.length > INPUT_LIMIT || !current.inputs.offer(data)) {
                        send("inputRejected", true);
                    }
                    break;
                case "rendered":
                    if (current != null && packet.optInt("id") == current.id) current.pump();
                    break;
                case "new":
                    if (confirmed && geometryReady) attach(new Tab(this));
                    break;
                case "select":
                    if (current == null) return;
                    for (Tab tab : tabs) if (tab.workspace.equals(workspace) && tab.id == packet.optInt("id")) {
                        if (tab != current) attach(tab);
                        break;
                    }
                    break;
                case "end":
                    if (current == null) return;
                    Tab target = current;
                    com.ce.ide.theme.AppDialogs.builder(host).setMessage(tr("结束终端 #", "End terminal #") + target.id + "?")
                        .setNegativeButton(android.R.string.cancel, null)
                        .setPositiveButton(android.R.string.ok, (dialog, which) -> {
                            target.closed = true;
                            target.owner = null;
                            target.stopProcess();
                            tabs.remove(target);
                            current = null;
                            Tab next = previous();
                            if (next == null) finish(); else attach(next);
                        }).show();
                    break;
                case "share":
                    if (current == null) return;
                    Tab selected = current;
                    if (selected.shared) { selected.shared = false; renderTabs(); break; }
                    com.ce.ide.theme.AppDialogs.builder(host).setTitle("AI · #" + selected.id)
                        .setMessage(tr("允许本机 Codex 读取此标签的近期输出并输入命令，直到关闭共享或结束标签。请留意输出中的敏感信息。",
                            "Allow local Codex to read recent output and enter commands until sharing is disabled or this tab ends. Output may include sensitive data."))
                        .setNegativeButton(android.R.string.cancel, null)
                        .setPositiveButton(android.R.string.ok, (dialog, which) -> {
                            selected.shared = true;
                            startBridge();
                            renderTabs();
                        }).show();
                    break;
                case "close":
                    finish();
                    break;
                default:
                    break;
            }
        } catch (JSONException ignored) {
            // The local renderer's protocol has no side effects on malformed input.
        }
    }

    private void send(String type, Object data) {
        if (closed || channel == null) return;
        try {
            JSONObject packet = new JSONObject();
            packet.put("type", type);
            packet.put("data", data);
            channel.postMessage(new WebMessage(packet.toString()));
        } catch (IllegalStateException | JSONException ignored) {
            // Renderer can exit between enqueueing an event and posting it.
        }
    }

    private Tab previous() {
        for (int i = tabs.size() - 1; i >= 0; i--) {
            Tab tab = tabs.get(i);
            if (tab.workspace.equals(workspace)) return tab;
        }
        return null;
    }

    private void startWhenReady() {
        if (closed || !confirmed || !geometryReady || current != null) return;
        Tab tab = previous();
        attach(tab == null ? new Tab(this) : tab);
    }

    private void attach(Tab tab) {
        if (current != null) current.owner = null;
        current = tab;
        tabs.remove(tab);
        tabs.add(tab);
        tab.owner = this;
        tab.requestedSize = geometry;
        send("reset", tab.id);
        renderTabs();
        send("status", tab.lastStatus);
        send("active", tab.active);
        synchronized (tab) { tab.cursor = tab.first; tab.inFlight = false; }
        tab.pump();
        if (!tab.started) {
            tab.started = true;
            new Thread(tab::runPty, "CeTerminalOutput").start();
        }
    }

    private void renderTabs() {
        org.json.JSONArray list = new org.json.JSONArray();
        for (Tab tab : tabs) if (workspace.equals(tab.workspace)) {
            org.json.JSONArray item = new org.json.JSONArray();
            item.put(tab.id).put(tab.shared).put(tab.ai);
            list.put(item);
        }
        send("tabs", list);
    }

    private static final class Tab {
        final android.content.Context context;
        final File workspace;
        final int id = ++sequence;
        final Handler main = new Handler(Looper.getMainLooper());
        final Object processLock = new Object();
        final ArrayBlockingQueue<byte[]> inputs = new ArrayBlockingQueue<>(1);
        volatile Size requestedSize;
        volatile Process process;
        volatile boolean closed;
        TerminalPanel owner;
        boolean shared, ai, active, started;
        final Runnable clearIndicator = () -> {
            ai = false;
            for (Tab visible : tabs) if (visible.owner != null) visible.owner.renderTabs();
        };
        String lastStatus;
        final java.util.ArrayDeque<byte[]> history = new java.util.ArrayDeque<>();
        int bytes;
        long first, cursor;
        boolean inFlight, scheduled;

        Tab(TerminalPanel activity) {
            context = activity.host.getApplicationContext();
            workspace = activity.workspace;
            lastStatus = tr("正在启动…", "Starting…");
        }

        String tr(String zh, String en) {
            return "zh".equals(Locale.getDefault().getLanguage()) ? zh : en;
        }

        synchronized void append(byte[] chunk) {
            history.add(chunk);
            bytes += chunk.length;
            while (bytes > 512 * 1024) {
                bytes -= history.remove().length;
                first++;
            }
            if (!scheduled && !inFlight) {
                scheduled = true;
                main.post(() -> {
                    synchronized (Tab.this) {
                        scheduled = false;
                        if (!inFlight) pump();
                    }
                });
            }
        }

        synchronized void pump() {
            inFlight = false;
            if (owner == null) return;
            cursor = Math.max(first, cursor);
            if (cursor >= first + history.size()) return;
            java.io.ByteArrayOutputStream batch = new java.io.ByteArrayOutputStream();
            long index = first;
            for (byte[] part : history) {
                if (index++ < cursor) continue;
                batch.write(part, 0, part.length);
                cursor++;
                if (batch.size() >= OUTPUT_CHUNK) break;
            }
            inFlight = true;
            owner.send("output", Base64.encodeToString(batch.toByteArray(), Base64.NO_WRAP));
        }

        void send(String kind, Object value) {
            if ("active".equals(kind)) active = Boolean.TRUE.equals(value);
            if ("status".equals(kind)) lastStatus = (String) value;
            if (owner != null) owner.send(kind, value);
        }

        private void runPty() {
            File controlDir = null;
            File marker = null;
            Thread writer = null;
            try {
                File prefix = EnvInstaller.prefix(context);
                File script = new File(prefix, "bin/script");
                File bash = new File(prefix, "bin/bash");
                File stty = new File(prefix, "bin/stty");
                if (!script.canExecute() || !bash.canExecute() || !stty.canExecute()) {
                    finished(tr("终端工具仍在安装，请稍后重新打开。", "Terminal tools are still installing. Reopen in a moment."));
                    return;
                }

                controlDir = java.nio.file.Files.createTempDirectory(context.getCacheDir().toPath(), "terminal-").toFile();
                marker = new File(controlDir, "tty");
                Size initial = requestedSize;
                // This fixed command runs in the slave PTY. No workspace or WebView input is
                // interpolated into it. All subsequent keystrokes go to the PTY unchanged.
                boolean root = com.ce.ide.core.RootProtection.terminalEnabled(context);
                ProcessBuilder builder = new ProcessBuilder(script.getPath(), "-q", "-f", "-e", "-c",
                        "\"$PREFIX/bin/stty\" rows \"$CE_TERM_ROWS\" cols \"$CE_TERM_COLS\"; "
                                + "\"$PREFIX/bin/tty\" > \"$CE_TERM_CONTROL/tty\"; "
                                + (root ? "exec \"$CE_ROOT_LAUNCHER\" -i"
                                        : "exec \"$SHELL\" --noprofile --norc -i"), "/dev/null");
                builder.directory(workspace).redirectErrorStream(true);
                configureEnvironment(builder.environment(), prefix, bash, controlDir, initial);

                if (root) builder.environment().put("CE_ROOT_LAUNCHER",
                        new File(new RuntimePaths(context).getBinDir(), "ce-root-shell").getPath());
                Process session;
                synchronized (processLock) {
                    if (closed) return;
                    session = builder.start();
                    process = session;
                }

                File ttyMarker = marker;
                writer = new Thread(() -> writeInput(session, stty, ttyMarker, initial), "CeTerminalInput");
                writer.start();
                main.post(() -> {
                    send("status", "");
                    send("active", true);
                });

                try (InputStream output = session.getInputStream()) {
                    byte[] block = new byte[OUTPUT_CHUNK];
                    int count;
                    while (!closed && (count = output.read(block)) != -1) {
                        append(java.util.Arrays.copyOf(block, count));
                    }
                }
                if (!closed) {
                    int result = session.waitFor();
                    finished(tr("终端已退出（代码 ", "Terminal exited (code ") + result + ")");
                }
            } catch (IOException err) {
                finished(tr("无法启动或读取终端。", "Could not start or read the terminal."));
            } catch (InterruptedException err) {
                Thread.currentThread().interrupt();
            } finally {
                stopProcess();
                if (writer != null) writer.interrupt();
                if (marker != null) marker.delete();
                if (controlDir != null) controlDir.delete();
            }
        }

        private void configureEnvironment(Map<String, String> env, File prefix, File bash, File controlDir, Size size) {
            RuntimePaths appPaths = new RuntimePaths(context);
            env.clear();
            env.put("SHELL", bash.getPath());
            env.put("HOME", context.getFilesDir().getPath());
            env.put("HISTFILE", "/dev/null");
            env.put("PREFIX", prefix.getPath());
            env.put("TMPDIR", controlDir.getPath());
            env.put("PATH", appPaths.getBinDir() + ":" + new File(prefix, "bin") + ":/system/bin");
            env.put("LD_LIBRARY_PATH", new File(prefix, "lib").getPath());
            env.put("SSL_CERT_FILE", appPaths.getCertFile().getPath());
            env.put("ANDROID_ROOT", "/system");
            env.put("ANDROID_DATA", "/data");
            env.put("LANG", "C.UTF-8");
            env.put("TERM", "xterm-256color");
            env.put("TERMINFO", new File(prefix, "share/terminfo").getPath());
            env.put("PS1", "\\w $ ");
            env.put("CE_TERM_CONTROL", controlDir.getPath());
            env.put("CE_TERM_COLS", Integer.toString(size.cols));
            env.put("CE_TERM_ROWS", Integer.toString(size.rows));
        }

        private void writeInput(Process session, File stty, File marker, Size applied) {
            File tty = null;
            Size lastAttempt = null;
            long nextAttemptAt = 0;
            try (OutputStream pipe = session.getOutputStream()) {
                while (!closed && session.isAlive()) {
                    byte[] data = inputs.poll(70, TimeUnit.MILLISECONDS);
                    if (data != null) {
                        pipe.write(data);
                        pipe.flush();
                        main.post(() -> {
                            if (session == process && session.isAlive()) send("inputWritten", true);
                        });
                    }
                    Size pending = requestedSize;
                    if (!pending.matches(applied)) {
                        long now = SystemClock.uptimeMillis();
                        if (!pending.matches(lastAttempt) || now >= nextAttemptAt) {
                            lastAttempt = pending;
                            if (tty == null) tty = readTty(marker);
                            if (tty != null && resizeTty(stty, tty, pending)) applied = pending;
                            nextAttemptAt = SystemClock.uptimeMillis() + 1000;
                        }
                    } else {
                        lastAttempt = null;
                    }
                }
            } catch (IOException err) {
                if (session.isAlive()) finished(tr("无法写入终端。", "Could not write to the terminal."));
            } catch (InterruptedException err) {
                Thread.currentThread().interrupt();
            }
        }

        private File readTty(File marker) {
            try {
                if (!marker.isFile() || marker.length() == 0 || marker.length() > 64) return null;
                String name = new String(java.nio.file.Files.readAllBytes(marker.toPath()), StandardCharsets.UTF_8).trim();
                return name.matches("/dev/pts/[0-9]{1,8}") ? new File(name) : null;
            } catch (IOException err) {
                return null;
            }
        }

        private boolean resizeTty(File stty, File tty, Size size) throws InterruptedException {
            Process resize = null;
            try {
                ProcessBuilder builder = new ProcessBuilder(stty.getPath(), "rows", Integer.toString(size.rows),
                        "cols", Integer.toString(size.cols));
                builder.redirectInput(tty);
                builder.redirectOutput(new File("/dev/null"));
                builder.redirectError(new File("/dev/null"));
                builder.environment().put("LD_LIBRARY_PATH", new File(stty.getParentFile().getParentFile(), "lib").getPath());
                resize = builder.start();
                return resize.waitFor(300, TimeUnit.MILLISECONDS) && resize.exitValue() == 0;
            } catch (IOException err) {
                return false;
            } finally {
                if (resize != null && resize.isAlive()) resize.destroyForcibly();
            }
        }

        private void finished(String message) {
            main.post(() -> {
                inputs.clear();
                lastStatus = message;
                send("active", false);
                send("status", message);
            });
        }

        private void stopProcess() {
            Process old;
            synchronized (processLock) {
                old = process;
                process = null;
            }
            inputs.clear();
            if (old == null) return;
            Thread stop = new Thread(() -> {
                old.destroy();
                try {
                    if (!old.waitFor(2, TimeUnit.SECONDS)) old.destroyForcibly();
                } catch (InterruptedException err) {
                    old.destroyForcibly();
                    Thread.currentThread().interrupt();
                }
            }, "CeTerminalStop");
            stop.start();
        }

    }

    private static void startBridge() {
        if (listening) return;
        listening = true;
        Handler ui = new Handler(Looper.getMainLooper());
        new Thread(() -> {
            int uid = android.os.Process.myUid();
            try (android.net.LocalServerSocket server = new android.net.LocalServerSocket("ce-tabs-" + uid)) {
                for (;;) {
                    try (android.net.LocalSocket peer = server.accept()) {
                        if (peer.getPeerCredentials().getUid() != uid) continue;
                        peer.setSoTimeout(4000);
                        java.io.DataInputStream input = new java.io.DataInputStream(peer.getInputStream());
                        int length = input.readInt();
                        if (length <= 0 || length > INPUT_LIMIT * 4) continue;
                        byte[] body = new byte[length];
                        input.readFully(body);
                        JSONObject request = new JSONObject(new String(body, StandardCharsets.UTF_8));
                        File cwd = new File(request.getString("cwd")).getCanonicalFile();
                        java.util.concurrent.FutureTask<String> task =
                            new java.util.concurrent.FutureTask<>(() -> handleRequest(request, cwd));
                        ui.post(task);
                        peer.getOutputStream().write(task.get().getBytes(StandardCharsets.UTF_8));
                    } catch (Exception error) {
                        android.util.Log.w("CeTerminal", "Local terminal request failed");
                    }
                }
            } catch (IOException error) {
                ui.post(() -> {
                    listening = false;
                    for (Tab tab : tabs) {
                        tab.shared = false;
                        if (tab.owner != null) {
                            tab.owner.renderTabs();
                            tab.send("status", tab.tr("共享不可用", "Sharing unavailable"));
                        }
                    }
                });
            }
        }, "CeTabBridge").start();
    }

    private static String handleRequest(JSONObject request, File cwd) {
        String verb = request.optString("verb");
        org.json.JSONArray ids = new org.json.JSONArray();
        for (Tab tab : tabs) {
            if (!tab.shared || tab.closed || !cwd.equals(tab.workspace)) continue;
            ids.put(tab.id);
            if (tab.id != request.optInt("id")) continue;
            String result;
            if ("read".equals(verb)) {
                java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream();
                synchronized (tab) {
                    for (byte[] chunk : tab.history) out.write(chunk, 0, chunk.length);
                }
                result = new String(out.toByteArray(), StandardCharsets.UTF_8);
            } else if ("run".equals(verb) && tab.active) {
                byte[] command = (request.optString("command") + "\r").getBytes(StandardCharsets.UTF_8);
                if (command.length < 2 || command.length > INPUT_LIMIT || !tab.inputs.offer(command)) return "Rejected";
                result = "Queued";
            } else return "Unavailable";
            tab.ai = true;
            for (Tab visible : tabs) if (visible.owner != null) visible.owner.renderTabs();
            tab.main.removeCallbacks(tab.clearIndicator);
            tab.main.postDelayed(tab.clearIndicator, 4000);
            return result;
        }
        return "list".equals(verb) ? ids.toString() : "Unavailable";
    }


    public void refreshTheme() {
        theme.updateContext(host);
        if (web != null) theme.applyToWebView(web);
        send("theme", theme.getTheme());
    }

    public void dispose() {
        closed = true;
        if (prompt != null) prompt.dismiss();
        main.removeCallbacksAndMessages(null);
        if (current != null && current.owner == this) current.owner = null;
        if (channel != null) {
            try {
                channel.close();
            } catch (IllegalStateException ignored) {
                // Port may already be closed after renderer termination.
            }
            channel = null;
        }
        if (web != null) {
            if (web.getParent() instanceof android.view.ViewGroup) {
                ((android.view.ViewGroup) web.getParent()).removeView(web);
            }
            web.destroy();
            web = null;
        }
    }
}
