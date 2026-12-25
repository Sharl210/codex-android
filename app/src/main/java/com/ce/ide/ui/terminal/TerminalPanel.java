package com.ce.ide.ui.terminal;

import android.app.Activity;
import android.content.Context;
import android.widget.*;
import com.ce.ide.ssh.Ssh;
import com.ce.ide.ssh.Linux;
import com.ce.ide.core.RootProtection;
import com.ce.ide.ssh.TerminalTransfers;
import org.json.JSONArray;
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
    private String thread="";
    private JSONObject pendingHost;
    private int pendingTab;
    private String pendingInstance;
    private static final java.util.Map<File,Tab> lastViewed=new java.util.HashMap<>();

    public TerminalPanel(Activity host, FrameLayout parent, String path, Runnable onClose) {
        this.host = host;
        this.parent = parent;
        this.path = path;
        this.onClose = onClose;
    }

    public boolean matches(String value) { return path.equals(value); }

    public void refreshRate(float hz){
        com.ce.ide.ui.DisplayRate.request(web,hz);
    }

    public void place(FrameLayout.LayoutParams bounds) {
        if (web == null) open();
        if (web == null) return;
        if (web.getParent() == null) parent.addView(web, bounds);
        else web.setLayoutParams(bounds);
        web.setVisibility(android.view.View.VISIBLE);
        refreshRate(host.getWindow().getAttributes().preferredRefreshRate);
        send("fullscreen",bounds.width>=parent.getWidth()-Math.round(4*host.getResources().getDisplayMetrics().density));
        if(current!=null&&current.owner!=this)attach(current);
        else if(current!=null){renderTabs();send("active",current.active&&!current.ended);}
    }

    public void hide() {
        if (web == null || closed) return;
        if(current!=null&&current.owner==this){
            synchronized(current){current.owner=null; current.suspended=this;}
            send("active",false);
        }
        if(web.hasFocus())((android.view.inputmethod.InputMethodManager)host.getSystemService(android.content.Context.INPUT_METHOD_SERVICE)).hideSoftInputFromWindow(web.getWindowToken(),0);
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
    private static final int OUTPUT_CHUNK = 32 * 1024;
    private static final int INPUT_LIMIT = 32 * 1024;

    private final Handler main = new Handler(Looper.getMainLooper());
    private static final java.util.List<Tab> tabs = new java.util.ArrayList<>();
    private static final java.util.Set<Process> ending=java.util.concurrent.ConcurrentHashMap.newKeySet();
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

        confirmed=true;
        buildWebView();
    }

    private File validatedWorkspace(String requested) throws IOException {return validatedWorkspace(host,requested);}
    private static File validatedWorkspace(Context host,String requested) throws IOException {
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
        web = new TerminalWebView(host);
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

    private boolean acceptsKeyboard(Tab tab, long stamp) {
        return !closed && web != null && web.isShown() && current == tab && tab != null
                && tab.owner == this && tab.active && !tab.ended && tab.access.manualWritable(stamp);
    }

    private void receive(String raw) {
        if(raw==null||raw.length()>INPUT_LIMIT+128&&!raw.startsWith("{\"type\":\"copy\""))return;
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
                    send("fullscreen",web.getWidth()>=parent.getWidth()-Math.round(4*host.getResources().getDisplayMetrics().density));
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
                case "keyboard": {
                    Tab target = current;
                    long stamp = packet.optLong("handoff", -1);
                    if (!acceptsKeyboard(target, stamp) || packet.optInt("id") != target.id) break;
                    web.setFocusableInTouchMode(true);
                    web.requestFocus();
                    web.post(() -> {
                        if (acceptsKeyboard(target, stamp) && web.hasFocus()) {
                            android.view.inputmethod.InputMethodManager ime =
                                host.getSystemService(android.view.inputmethod.InputMethodManager.class);
                            if (ime != null) ime.showSoftInput(web, android.view.inputmethod.InputMethodManager.SHOW_IMPLICIT);
                        }
                    });
                    break;
                }
                case "input":
                    if (current == null || packet.optInt("id") != current.id || !current.active) return;
                    byte[] data = packet.optString("data").getBytes(StandardCharsets.UTF_8);
                    if (data.length == 0 || data.length > INPUT_LIMIT || !current.user(data,packet.optLong("handoff",-1))) {
                        send("inputRejected", true);
                    }
                    break;
                case "rendered":
                    if (current != null && packet.optInt("id") == current.id) current.pump();
                    break;
                case "new":
                    if (confirmed && geometryReady) chooseTarget();
                    break;
                case "select":
                    for (Tab tab : tabs) if ((tab.workspace.equals(workspace)||tab==current) && tab.id == packet.optInt("id")) {
                        if(tab.sleeping)tab.setSleeping(false);
                        if (tab != current) attach(tab);
                        break;
                    }
                    break;
                case "cancelConnect":
                    Tab connecting=visibleTab(packet.optInt("id"));
                    if(connecting==null||connecting.id!=packet.optInt("id")||connecting.remote==null||
                       connecting.active||connecting.established||connecting.ended||"ai".equals(connecting.access.state()))return;
                    connecting.closed=true;
                    connecting.owner=null;
                    connecting.recording.stop();
                    connecting.stopProcess();
                    tabs.remove(connecting);
                    lastViewed.remove(connecting.workspace,connecting);
                    if(connecting!=current){renderTabs();break;}
                    current=null;
                    Tab prior=previous();
                    if(prior==null)finish();else attach(prior);
                    break;
                case "closeTab":
                    Tab target=visibleTab(packet.optInt("id"));
                    if(target==null||!target.ended&&"ai".equals(target.access.state()))return;
                    com.ce.ide.theme.AppDialogs.builder(host).setMessage(target.ended?tr("关闭终端标签 #","Close terminal tab #")+target.id+"?":
                        tr("结束终端 #", "End terminal #") + target.id + "?\n"+
                        (target.sessionName!=null?tr("只断开连接，服务器上的 tmux 程序可能仍会继续。","Detach only. Remote tmux jobs may continue."):
                        tr("运行中的程序可能会中断。","Running tasks may be interrupted.")))
                        .setNegativeButton(android.R.string.cancel, null)
                        .setPositiveButton(android.R.string.ok, (dialog, which) -> {
                            if(!target.ended&&"ai".equals(target.access.state()))return;
                            target.take(true);
                            target.recording.stop();
                            target.closed = true;
                            target.owner = null;
                            target.stopProcess();
                            tabs.remove(target);
                            lastViewed.remove(target.workspace,target);
                            if(target!=current){renderTabs();return;}
                            current = null;
                            Tab next = previous();
                            if (next == null) finish(); else attach(next);
                        }).show();
                    break;
                case "fullscreen":
                    WebView page=((com.ce.ide.ui.MainActivity)host).getWebView();
                    if(page!=null)page.evaluateJavascript("window.dispatchEvent(new Event('ce:terminal-full'))",null);
                    break;
                case "copy":
                    if(current!=null&&packet.optInt("id")==current.id){
                        android.content.ClipboardManager cb=(android.content.ClipboardManager)host.getSystemService(Context.CLIPBOARD_SERVICE);
                        if(cb!=null)cb.setPrimaryClip(android.content.ClipData.newPlainText("Terminal",packet.optString("text")));
                    }
                    break;
                case "follow":
                    host.getSharedPreferences("terminal",0).edit().putBoolean("follow",packet.optBoolean("on")).apply();break;
                case "share":
                    if(current!=null)permissions(current);
                    break;
                case "take":
                    if(current!=null&&current.id==packet.optInt("id")&&!current.ended
                            &&packet.optLong("handoff",-1)==current.access.handoff())current.take(false);
                    renderTabs();
                    break;
                case "resume":
                    if(current!=null&&current.id==packet.optInt("id")&&!current.ended
                            &&packet.optLong("handoff",-1)==current.access.handoff()&&current.access.resume())
                        current.log(tr("已交还 AI","AI control restored"));
                    renderTabs();
                    break;
                case "sleep":
                case "wake":
                    Tab resting=visibleTab(packet.optInt("id"));
                    if(resting!=null&&!resting.ended)resting.setSleeping("sleep".equals(packet.optString("type")));
                    if(resting!=current)renderTabs();
                    break;
                case "scrollback":
                    if(current!=null&&current.id==packet.optInt("id"))current.inspect(packet.optInt("offset"),packet.optLong("request"));
                    break;
                case "details":
                    if(current!=null)details(current);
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
        Tab viewed=lastViewed.get(workspace);
        if(viewed!=null&&!viewed.closed&&tabs.contains(viewed))return viewed;
        for (int i = tabs.size() - 1; i >= 0; i--) {
            Tab tab = tabs.get(i);
            if (tab.workspace.equals(workspace)) return tab;
        }
        return null;
    }

    private void startWhenReady() {
        if (closed || !confirmed || !geometryReady || current != null) return;
        if (openPending())return;
        Tab tab = previous();
        if(tab==null&&RootProtection.busy())return;
        attach(tab == null ? new Tab(this) : tab);
    }

    private void attach(Tab tab) {
        if(!tab.started&&tab.requester==null&&!tab.manual){
            final String from=thread;
            workers.execute(()->{
                try{
                    JSONArray rows=Ssh.terminalRecipients(from);
                    if(rows.length()==0)throw new IOException();
                    JSONObject selected=rows.getJSONObject(0);
                    if(from.isEmpty())selected.put("everyone",true).put("title",tr("全部对话","All chats"));
                    else if(!from.equals(selected.optString("thread")))throw new IOException();
                    main.post(()->{
                        if(tab.closed||tab.ended||tab.manual||tab.access.shared())return;
                        try{
                            tab.access.grant(selected,false,true,true);
                            tab.log(tr("已共享给 ","Shared with ")+selected.optString("title",from));
                        }catch(Exception ignored){tab.log(tr("共享失败","Sharing failed"));}
                    });
                }catch(Exception e){main.post(()->{if(!tab.closed)tab.log(tr("未找到共享对话","No matching chat"));});}
            });
        }
        // Reopening the same WebView keeps xterm's screen, input modes and scroll position.
        boolean resume;
        synchronized(tab){
            resume = current == tab && tab.suspended == this && tab.owner == null && tab.cursor >= tab.first;
            tab.suspended = null;
            tab.owner = this;
            if(resume){
                tab.pending.clear();
                long next = tab.first;
                for(byte[] part : tab.history) if(next++ >= tab.cursor) tab.pending.add(part);
            }
        }
        if (current != null && current != tab) current.owner = null;
        current = tab;
        lastViewed.put(tab.workspace,tab);
        tabs.remove(tab);
        tabs.add(tab);
        tab.requestedSize = geometry;
        if(!resume)send("reset", tab.id);
        send("follow",host.getSharedPreferences("terminal",0).getBoolean("follow",true));
        renderTabs();
        send("status", tab.lastStatus);
        send("active", tab.active&&!tab.ended);
        if(resume){
            synchronized(tab){if(!tab.inFlight)tab.pump();}
            return;
        }
        synchronized (tab) { tab.pending.clear(); tab.pending.addAll(tab.history); tab.cursor = tab.first; tab.replayEnd = tab.first + tab.history.size(); tab.inFlight = false; }
        tab.pump();
        tab.start();
    }

    private Tab visibleTab(int id){
        for(Tab t:tabs)if(t.id==id&&!t.closed&&(t==current||workspace.equals(t.workspace)))return t;
        return null;
    }

    private void renderTabs() {
        org.json.JSONArray list = new org.json.JSONArray();
        for (Tab tab : tabs) if (workspace.equals(tab.workspace)||current==tab) {
            org.json.JSONArray item = new org.json.JSONArray();
            item.put(tab.id).put(tab.access.shared()).put(tab.ai).put(tab.name)
                .put(!tab.access.writer().isEmpty()).put(tab.ended).put(tab.access.paused())
                .put(tab.events.peekLast()==null?"":tab.events.peekLast().split("\\n",2)[0]).put(tab.sessionName!=null).put(tab.activity)
                .put(tab.remote!=null).put(tab.active).put(tab.exit).put(tab.access.state()).put(tab.access.handoff())
                .put(android.os.SystemClock.elapsedRealtime()-tab.createdAt).put(tab.sleeping)
                .put(tab.hostId.isEmpty()?(tab.rootMode?"root":"device"):"linux".equals(tab.hostId)?"linux":"ssh");
            list.put(item);
        }
        send("tabs", list);
    }

    private static final class Input {
        final byte[] data;
        final Access.Ticket ticket;
        PtyCommand interrupt;
        final String note;
        final long handoff;
        final java.util.concurrent.CompletableFuture<Boolean> dispatched=new java.util.concurrent.CompletableFuture<>();
        final java.util.concurrent.CompletableFuture<Boolean> written=new java.util.concurrent.CompletableFuture<>();
        Input(byte[] d,Access.Ticket t,String n,long stamp){data=d;ticket=t;note=n;handoff=stamp;}
    }
    private static final class Tab {
        final android.content.Context context;
        final File workspace;
        final int id = ++sequence;
        final Handler main = new Handler(Looper.getMainLooper());
        final Object processLock = new Object();
        final ArrayBlockingQueue<Input> inputs = new ArrayBlockingQueue<>(2);
        final long createdAt=android.os.SystemClock.elapsedRealtime();
        volatile boolean established;
        volatile Size requestedSize;
        volatile Process process;
        volatile boolean closed;
        volatile TerminalPanel owner;
        boolean ai, started,inspecting;
        long activity;
        volatile boolean active;
        final Runnable clearIndicator = () -> {
            ai = false;
            for (Tab visible : tabs) if (visible.owner != null) visible.owner.renderTabs();
        };
        String lastStatus;
        final java.util.ArrayDeque<byte[]> history = new java.util.ArrayDeque<>();
        final java.util.ArrayDeque<byte[]> pending = new java.util.ArrayDeque<>();
        int bytes;
        TerminalPanel suspended;
        long first, cursor, replayEnd;
        boolean inFlight, scheduled;

        private volatile Ssh.Stream remoteStream;
        private final boolean rootMode;
        private final String hostId;
        private final JSONObject remote;
        private final JSONObject requester;
        private final String creator;
        private String name;
        private volatile String identity,cwd;
        private final Access access=new Access();
        private final Recording recording;
        private final java.util.ArrayDeque<String> events=new java.util.ArrayDeque<>();
        private volatile boolean manual,ended;
        private volatile boolean sleeping;
        private volatile int exit=-1;
        private long commandSequence;
        private volatile PtyCommand running;
        private volatile java.util.concurrent.CompletableFuture<Boolean> paneReady;
        private void releasePane(){
            Ssh.Stream link=remoteStream;
            if(sessionName!=null&&link!=null)workers.execute(()->{
                synchronized(processLock){
                    if(running==null&&remoteStream==link)try{link.send(9,new byte[0]);}catch(IOException ignored){}
                }
            });
        }
        private synchronized void endCommand(int code){
            PtyCommand job=running;
            if(job!=null){job.ended(code);running=null;releasePane();}
        }
        private synchronized void interruptCommand(PtyCommand cmd){
            // A PTY interrupt can skip the final printf. A signal alone is not an exit code.
            if(cmd!=null&&cmd==running&&!cmd.done)endCommand(-1);
        }
        private final String instance=java.util.UUID.randomUUID().toString();
        private final String tmuxId="ce-"+java.util.UUID.randomUUID().toString().replace("-","");
        private volatile String sessionName,account="";
        Tab(TerminalPanel activity) {
            this(activity.host,activity.workspace,null,null);
        }
        Tab(android.content.Context ctx,File ws,JSONObject dest,JSONObject agent){
            context=ctx.getApplicationContext();workspace=ws;
            recording=new Recording(context);
            remote=dest;requester=agent;
            if(agent==null&&dest!=null)sessionName=dest.optString("recoverSession",null);
            hostId=dest==null?"":dest.optString("id");
            creator=agent==null?"":agent.optString("thread");
            rootMode=dest==null&&RootProtection.terminalEnabled(context);
            cwd=dest==null?workspace.getAbsolutePath():dest.optString("cwd",dest.optBoolean("sandbox")?"":dest.optString("dir"));
            identity=dest==null?"":dest.optString("identity");
            name=dest==null?(tr("真机终端","Device terminal")+(rootMode?" · ROOT":"")):dest.optString("name","SSH");
            lastStatus=remote!=null?"":name+" · "+tr("正在启动…","Starting…");
            requestedSize=new Size(80,24);
        }
        void start(){
            if(started||closed)return;
            started=true;
            new Thread(remote==null?this::runPty:this::runSsh,"CeTerminalOutput").start();
        }
        void log(String note){
            if(recording.active())recording.append(("\n["+note+"]\n").getBytes(StandardCharsets.UTF_8));
            if(events.size()>=150)events.removeFirst();
            events.addLast(java.text.DateFormat.getTimeInstance().format(new java.util.Date())+" · "+note);
            if(owner!=null)owner.renderTabs();
        }
        void take(boolean stop){
            manual=true;
            if(stop)access.remove(null);else access.take();
            cancelPending();
            ai=false;
            if(owner!=null)owner.renderTabs();
        }
        synchronized void setSleeping(boolean value){
            sleeping=value;
            if(!value&&!inFlight)pump();
            if(owner!=null)owner.renderTabs();
        }
        void cancelPending(){
            Input item;
            while((item=inputs.poll())!=null)item.dispatched.complete(false);
        }
        boolean user(byte[] data,long stamp){
            if(!access.manualWritable(stamp))return false;
            if(sleeping)setSleeping(false);
            return inputs.offer(new Input(data,null,null,stamp));
        }
        boolean allowed(Input item){
            synchronized(access){
                boolean allowed=!closed&&!ended&&(remote!=null||rootMode==RootProtection.terminalEnabled(context))
                    &&(item.interrupt!=null?item.interrupt==running&&!item.interrupt.done:
                       item.ticket==null?access.manualWritable(item.handoff):access.valid(item.ticket,true));
                return item.dispatched.complete(allowed)&&allowed;
            }
        }
        void delivered(Input item){
            item.written.complete(true);
            if(item.data.length==1&&item.data[0]==3){
                PtyCommand cmd=running;
                main.postDelayed(()->interruptCommand(cmd),800);
            }
            main.post(()->{
                if(closed)return;
                if(item.ticket==null){
                    send("inputWritten",true);
                    if(!"user".equals(lastInput)){lastInput="user";log(tr("用户输入","User input"));}
                }else{
                    lastInput=item.ticket.actor;
                    log("AI "+lastInput.substring(0,8)+" · "+tr("已发送，结果待确认","Sent, status unconfirmed")+
                        (item.note==null?"":"\n"+item.note));
                }
            });
        }
        String lastInput="";
        boolean confirmed;
        int inspectOffset;
        Runnable afterInspect;
        long inspectRequest;
        void historyError(long request){
            JSONObject result=new JSONObject();
            try{result.put("request",request).put("error",true);}catch(JSONException ignored){}
            send("scrollback",result);
        }
        void inspect(int offset){inspect(offset,0);}
        void inspect(int offset,long request){
            Ssh.Stream stream=remoteStream;
            if(stream==null||sessionName==null||ended||!active){
                historyError(request);
                return;
            }
            if(inspecting){
                if(request!=0 && inspectRequest!=request)send("historyBusy",request);
                return;
            }
            inspectOffset=offset;inspectRequest=request;
            inspecting=true;
            workers.execute(()->{
                try{stream.send(6,java.nio.ByteBuffer.allocate(4).putInt(offset).array());}
                catch(IOException e){main.post(()->{inspecting=false;historyError(request);});}
            });
        }
        void runSsh(){
            Thread writer=null;
            try{
                Size initial=requestedSize;
                JSONObject req=new JSONObject().put("op","pty").put("host",hostId).put("identity",identity)
                        .put("cwd",cwd).put("cols",initial.cols).put("rows",initial.rows)
                        .put("session",sessionName==null?tmuxId:sessionName).put("resume",sessionName!=null);
                if(requester!=null)Ssh.asAgent(req,requester);
                if(closed||requester!=null&&!access.shared())return;
                try(Ssh.Stream stream=Ssh.Stream.open(context,req)){
                    remoteStream=stream;
                    if(closed)return;
                    for(;;){
                        int kind=stream.next();
                        if(kind==4){
                            established=true;
                            if(closed)return;
                            JSONObject reply=new JSONObject(stream.value());
                            identity=reply.getString("identity");
                            cwd=reply.optString("cwd");
                            sessionName=reply.optString("session",null);
                            account=reply.optString("account");
                            name=reply.optString("name",name);
                            main.post(()->{
                                if(closed)return;
                                send("status","");send("active",true);
                                log(hostId.equals("linux")?"Linux 沙盒已连接":tr("SSH 已连接","SSH connected"));
                            });
                            writer=new Thread(()->writeRemote(stream,initial),"CeRemoteInput");
                            writer.start();
                        }else if(kind==10){
                            java.util.concurrent.CompletableFuture<Boolean> ready=paneReady;
                            PtyCommand cmd=running;
                            if(ready!=null&&cmd!=null&&stream.value().endsWith(":"+cmd.job.id()))
                                ready.complete(stream.value().startsWith("ready:"));
                        }else if(kind==8){
                            synchronized(this){
                                PtyCommand cmd=running;
                                if(cmd!=null){
                                    cmd.accept(stream.data,ignored->{});
                                    if(cmd.done&&cmd==running){running=null;releasePane();}
                                }
                            }
                        }else if(kind==9){
                            synchronized(this){
                                if(running!=null&&running.job.id().equals(stream.value()))endCommand(-1);
                            }
                        }else if(kind==6){
                            JSONObject result=new JSONObject(stream.value());
                            main.post(()->{
                                inspecting=false;
                                confirmed=result.optString("cwd").startsWith("/");
                                if(confirmed)cwd=result.optString("cwd");
                                try{result.put("request",inspectRequest);}catch(JSONException ignored){}
                                send("scrollback",result);
                                if(afterInspect!=null){Runnable done=afterInspect;afterInspect=null;done.run();}
                            });
                        }else if(kind==3){
                            exit=Integer.parseInt(stream.value());
                            finished(exit==125&&sessionName==null&&!cwd.isEmpty()?tr("请检查起始目录和访问权限","Check the start directory and permissions"):
                                exit<0?tr("连接中断，结果待确认","Disconnected, outcome unknown"):tr("已退出 · ","Exited · ")+exit);
                            break;
                        }else if(kind==1||kind==2)append(stream.data);
                    }
                }
            }catch(Exception e){
                if(!closed)finished(e instanceof IOException&&e.getMessage()!=null&&e.getMessage().matches("^[\\u4e00-\\u9fff].*")?
                    e.getMessage():tr("连接中断，结果待确认","Disconnected, outcome unknown"));
            }finally{
                remoteStream=null;
                if(writer!=null)writer.interrupt();
            }
        }
        private void writeRemote(Ssh.Stream stream, Size initial){
            Size applied=initial;
            try{
                while(!closed&&remoteStream==stream){
                    Input item=inputs.poll(60,TimeUnit.MILLISECONDS);
                    if(item!=null){
                        if(item.note!=null&&sessionName!=null){
                            java.util.concurrent.CompletableFuture<Boolean> ready=new java.util.concurrent.CompletableFuture<>();
                            paneReady=ready;
                            try{
                                PtyCommand cmd=running;
                                if(cmd==null||item.dispatched.isDone()){item.dispatched.complete(false);continue;}
                                synchronized(processLock){stream.send(8,cmd.job.id().getBytes(StandardCharsets.US_ASCII));}
                                if(!ready.get(18,TimeUnit.SECONDS)){item.dispatched.complete(false);continue;}
                            }catch(java.util.concurrent.ExecutionException|java.util.concurrent.TimeoutException e){
                                item.dispatched.complete(false);continue;
                            }finally{paneReady=null;}
                        }
                        if(allowed(item)){
                            stream.send(1,item.data);delivered(item);
                        }else if(item.note!=null)releasePane();
                    }
                    Size size=requestedSize;
                    if(!size.matches(applied)){
                        stream.send(2,java.nio.ByteBuffer.allocate(8).putInt(size.cols).putInt(size.rows).array());
                        applied=size;
                    }
                }
            }catch(InterruptedException e){Thread.currentThread().interrupt();}
            catch(IOException e){stream.close();}
        }

        String tr(String zh, String en) {
            return "zh".equals(Locale.getDefault().getLanguage()) ? zh : en;
        }

        synchronized void append(byte[] chunk) {
            PtyCommand cmd=running;
            if(cmd==null||sessionName!=null){display(chunk);return;}
            cmd.accept(chunk,this::display);
            if(cmd.done&&running==cmd)running=null;
        }

        private void display(byte[] chunk) {
            access.log.append(chunk);
            if(recording.active())recording.append(chunk);
            history.add(chunk);
            if(owner!=null)pending.add(chunk);
            bytes += chunk.length;
            while (bytes > 512 * 1024) {
                bytes -= history.remove().length;
                first++;
                if(cursor<first){suspended=null;pending.poll();cursor=first;}
            }
            if (!sleeping && owner!=null && !scheduled && !inFlight) {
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
            if (owner == null || sleeping) return;
            cursor = Math.max(first, cursor);
            if (pending.isEmpty()) return;
            java.io.ByteArrayOutputStream batch = new java.io.ByteArrayOutputStream(OUTPUT_CHUNK);
            boolean replay = cursor < replayEnd;
            while(!pending.isEmpty()){
                byte[] part=pending.remove();
                batch.write(part, 0, part.length);
                cursor++;
                if (batch.size() >= OUTPUT_CHUNK || replay && cursor >= replayEnd) break;
            }
            inFlight = true;
            owner.send(replay ? "replay" : "output", Base64.encodeToString(batch.toByteArray(), Base64.NO_WRAP));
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
                boolean root=rootMode;
                if(root!=RootProtection.terminalEnabled(context))throw new IOException();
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
                    if(owner!=null)owner.renderTabs();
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
                    exit=result;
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
                    Input item=inputs.poll(250,TimeUnit.MILLISECONDS);
                    if (item!=null&&allowed(item)) {
                        pipe.write(item.data);
                        pipe.flush();
                        delivered(item);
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
            endCommand(exit);
            main.post(() -> {
                cancelPending();
                ended=true;active=false;ai=false;access.log.signal();
                if(inspecting){inspecting=false;historyError(inspectRequest);}
                log(message);
                recording.stop();
                lastStatus = message;
                send("active", false);
                send("status", message);
            });
        }

        private void stopProcess() {
            endCommand(-1);
            Ssh.Stream link=remoteStream;
            if(link!=null)new Thread(link::close,"CeRemoteStop").start();
            Process old;
            synchronized (processLock) {
                old = process;
                process = null;
            }
            cancelPending();
            if (old == null) return;
            if(old.isAlive())ending.add(old);
            Thread stop = new Thread(() -> {
                old.destroy();
                try {
                    if (!old.waitFor(2, TimeUnit.SECONDS)) old.destroyForcibly();
                } catch (InterruptedException err) {
                    old.destroyForcibly();
                    Thread.currentThread().interrupt();
                }
                finally{if(!old.isAlive())ending.remove(old);}
            }, "CeTerminalStop");
            stop.start();
        }

    }

    public void target(String thread,String request) {
        this.thread=thread==null?"":thread;
        if(request==null||request.isEmpty())return;
        try {
            JSONObject r=new JSONObject(request);
            if(r.has("tab")){pendingInstance=r.getString("instance");pendingTab=r.getInt("tab");}
            else if(!r.optString("id").isEmpty()&&!r.optString("identity").isEmpty()){
                pendingHost=new JSONObject().put("id",r.getString("id")).put("identity",r.getString("identity"))
                    .put("cwd",r.optString("cwd")).put("name",r.optString("name","SSH"));
            }
            else return;
            if(geometryReady)openPending();
        }catch(JSONException bad){send("status",tr("终端目标无效","Target unavailable"));}
    }
    private boolean openPending(){
        if(pendingTab!=0){
            int id=pendingTab;pendingTab=0;
            for(Tab tab:tabs)if(tab.id==id&&tab.instance.equals(pendingInstance)&&tab.workspace.equals(workspace)){
                attach(tab);return true;
            }
            send("status",tr("标签已失效","Tab unavailable"));return true;
        }
        if(pendingHost==null)return false;
        JSONObject dest=pendingHost;pendingHost=null;
        attach(new Tab(host,workspace,dest,null));return true;
    }
    private android.app.AlertDialog.Builder dialog(String title){
        return com.ce.ide.theme.AppDialogs.builder(host).setTitle(title);
    }
    private void chooseTarget(){
        workers.execute(()->{
            JSONArray hosts=new JSONArray();
            try{hosts=Ssh.hosts(host,null);}catch(Exception e){main.post(()->send("status","无法读取主机列表"));}
            java.util.List<JSONObject> choices=new java.util.ArrayList<>();
            java.util.List<String> labels=new java.util.ArrayList<>();
            labels.add(tr("真机终端","Device terminal")+" · "+(RootProtection.terminalEnabled(host)?"ROOT":tr("常规","Standard")));
            for(int i=0;i<hosts.length();i++){
                JSONObject item=hosts.optJSONObject(i);
                choices.add(item);
                labels.add(item.optBoolean("sandbox")?tr("Linux 沙盒 · Debian 13","Linux sandbox · Debian 13"):item.optString("name")+"\n"+item.optString("user")+"@"+item.optString("address")+" · "+item.optInt("port"));
            }
            labels.add(tr("历史记录","History"));
            main.post(()->{
                if(closed)return;
                dialog(tr("新建终端","New terminal")).setItems(labels.toArray(new String[0]),(d,index)->{
                    if(index==0){
                        if(RootProtection.busy())return;
                        attach(new Tab(this));
                    }else if(index==choices.size()+1)history();
                    else attach(new Tab(host,workspace,choices.get(index-1),null));
                }).show();
            });
        });
    }
    private void permissions(Tab tab){
        if(tab.closed)return;
        java.util.List<String> labels=new java.util.ArrayList<>();
        java.util.List<Runnable> commands=new java.util.ArrayList<>();
        labels.add(tr("选择对话或项目","Choose chat or project"));
        commands.add(()->grantDialog(tab));
        for(Access.Grant g:tab.access.snapshot()){
            labels.add(tr("撤回 · ","Revoke · ")+g.title+(tab.access.writer().equals(g.thread)?" · 可操作":" · 只读")+
                (g.last==0?"":"\n"+java.text.DateFormat.getTimeInstance().format(new java.util.Date(g.last))));
            commands.add(()->{tab.access.remove(g.key);renderTabs();});
        }
        if(tab.access.shared()){
            labels.add(tr("停止全部共享","Revoke all"));commands.add(()->tab.take(true));
        }
        if(!tab.ended){
            labels.add(tab.recording.active()?"停止本机加密记录":"开启本机加密记录");
            commands.add(()->{
                if(tab.recording.active()){tab.recording.stop();tab.log("已停止记录");return;}
                dialog("记录此后的命令与输出").setItems(new String[]{"保留 1 天","保留 7 天","保留 30 天"},(d,n)->{
                    if(!tab.closed&&!tab.ended){
                        tab.recording.start(tab.name+" · #"+tab.id,new int[]{1,7,30}[n]);
                        tab.log("已开启加密记录");
                    }
                }).show();
            });
        }
        labels.add("历史记录");commands.add(this::history);
        labels.add(tr("仅引用一次近期输出","Quote recent output once"));
        commands.add(()->quote(tab));
        dialog(tab.name+" · #"+tab.id).setItems(labels.toArray(new String[0]),(d,i)->commands.get(i).run()).show();
    }
    private void quote(Tab tab){
        byte[] data=tab.access.log.recent(8192);
        String output=new String(data,Math.max(0,data.length-8192),Math.min(8192,data.length),StandardCharsets.UTF_8);
        android.app.AlertDialog.Builder quote=dialog(tr("检查后加入草稿","Review before adding"));
        EditText edit=new EditText(quote.getContext());edit.setMaxLines(12);
        edit.setText(output.replaceAll("\033\\[[0-?]*[ -/]*[@-~]",""));
        String expected=thread;
        quote.setView(edit).setNegativeButton(android.R.string.cancel,null)
            .setPositiveButton(tr("添加到对话","Add to chat"),(d,i)->{
                if(closed||!thread.equals(expected))return;
                WebView v=((com.ce.ide.ui.MainActivity)host).getWebView();
                if(v!=null)v.evaluateJavascript("window.__ceTerminalQuote?.("+JSONObject.quote(edit.getText().toString())+")",null);
            }).show();
    }
    private void grantDialog(Tab tab){
        workers.execute(()->{
            try{
                JSONArray items=Ssh.recipients(thread);
                if(items.length()==0)throw new IOException();
                String[] titles=new String[items.length()];
                for(int i=0;i<titles.length;i++){
                    JSONObject o=items.getJSONObject(i);
                    titles[i]=o.optString("title")+" · "+o.optString("project");
                }
                main.post(()->{
                    if(closed||tab.closed)return;
                    android.app.AlertDialog.Builder grant=dialog(tr("共享终端 · #","Share tab #")+tab.id);
                    android.content.Context themed=grant.getContext();
                    LinearLayout layout=new LinearLayout(themed);
                    int inset=(int)(16*themed.getResources().getDisplayMetrics().density);
                    layout.setPadding(inset,inset,inset,0);
                    layout.setOrientation(LinearLayout.VERTICAL);
                    Spinner picker=new Spinner(themed);
                    picker.setAdapter(new ArrayAdapter<>(themed,android.R.layout.simple_spinner_dropdown_item,titles));
                    layout.addView(picker);
                    CheckBox all=new CheckBox(themed),control=new CheckBox(themed),history=new CheckBox(themed);
                    all.setText(tr("允许同一项目其他对话查看","Allow project-wide reading"));
                    control.setText(tr("允许所选对话输入与中断","Allow input and interrupt"));
                    history.setText(tr("附带近期输出","Include recent output"));
                    picker.setOnItemSelectedListener(new android.widget.AdapterView.OnItemSelectedListener(){
                        public void onNothingSelected(android.widget.AdapterView<?> p){}
                        public void onItemSelected(android.widget.AdapterView<?> p,android.view.View v,int position,long id){
                            all.setChecked(false);control.setChecked(true);history.setChecked(true);
                            JSONObject target=items.optJSONObject(position);
                            for(Access.Grant g:tab.access.snapshot()){
                                if(!g.everyone&&g.thread.equals(target.optString("thread"))&&g.account.equals(target.optString("owner"))){
                                    all.setChecked(g.key.startsWith(g.account+"@project:"));
                                    control.setChecked(tab.access.controls(g));history.setChecked(g.recent);
                                }
                            }
                        }
                    });
                    layout.addView(all);layout.addView(control);layout.addView(history);
                    grant.setView(layout)
                        .setNegativeButton(android.R.string.cancel,null)
                        .setPositiveButton(tr("共享","Share"),(d,i)->{
                            if(tab.closed||closed)return;
                            try{
                                tab.manual=true;
                                tab.access.grant(items.getJSONObject(picker.getSelectedItemPosition()),all.isChecked(),control.isChecked(),history.isChecked());
                                renderTabs();
                            }catch(Exception e){send("status",tr("共享失败","Sharing failed"));}
                        }).show();
                });
            }catch(Exception e){main.post(()->send("status",tr("请先登录并打开项目对话","Open a signed-in project chat first")));}
        });
    }
    private void history(){
        java.util.List<Recording> active=new java.util.ArrayList<>();
        for(Tab t:tabs)active.add(t.recording);
        workers.execute(()->{
            try{
                JSONArray rows=Ssh.hosts(host,null);
                main.post(()->Recording.list(host,active,rows,item->{if(!closed)attach(new Tab(host,workspace,item,null));}));
            }catch(Exception e){main.post(()->Recording.list(host,active,null,item->{}));}
        });
    }
    private void details(Tab tab){
        if(tab.sessionName==null||!tab.active||tab.ended){details(tab,false);return;}
        Runnable fallback=()->{if(tab.afterInspect!=null){tab.afterInspect=null;details(tab,false);}};
        tab.afterInspect=()->{main.removeCallbacks(fallback);details(tab,tab.confirmed);};
        tab.inspect(0);main.postDelayed(fallback,1800);
    }
    private void details(Tab tab,boolean known){
        if(closed||current!=tab)return;
        StringBuilder info=new StringBuilder(tab.ended?(tab.remote!=null&&tab.exit<0?"已断开":"已结束"):tab.active?"已连接":"正在连接");
        if(!tab.account.isEmpty())info.append(" · ").append(tab.account);
        if(tab.sessionName!=null)info.append(" · tmux");
        if(tab.recording.active())info.append("\n本机记录已开启");
        info.append(known?"\n\n工作目录\n":"\n\n最近目录\n").append(tab.cwd.isEmpty()?"默认目录":tab.cwd);
        info.append("\n\n共享对象");
        if(!tab.access.shared())info.append("\n仅自己");
        for(Access.Grant g:tab.access.snapshot())info.append("\n").append(g.title)
            .append(tab.access.controls(g)?(tab.access.paused()?" · 我在操作":" · 可操作"):" · 只读");
        if(!tab.events.isEmpty())info.append("\n\n最近操作");
        tab.events.descendingIterator().forEachRemaining(entry->info.append('\n').append(entry));
        android.app.AlertDialog.Builder b=dialog(tab.name+" · #"+tab.id).setMessage(info)
            .setNegativeButton(android.R.string.cancel,null);
        if(tab.remote!=null){
            b.setNeutralButton(tr("在文件中打开","Open files"),(d,i)->{
                if(known){((com.ce.ide.ui.MainActivity)host).openRemote("files",tab.hostId,tab.identity,tab.cwd);return;}
                android.app.AlertDialog.Builder picker=dialog(tr("选择远程目录","Choose remote directory"));
                EditText path=new EditText(picker.getContext());
                path.setHint(tr("留空使用主机默认目录","Leave empty for default folder"));
                path.setText(tab.cwd);
                picker.setView(path)
                    .setPositiveButton(android.R.string.ok,(dd,n)->((com.ce.ide.ui.MainActivity)host)
                        .openRemote("files",tab.hostId,tab.identity,path.getText().toString()))
                    .setNegativeButton(android.R.string.cancel,null).show();
            });
            if(tab.ended)b.setPositiveButton(tab.sessionName!=null?"接回 tmux":"重连 · 新会话",(d,i)->{
                try{
                    JSONObject target=new JSONObject().put("id",tab.hostId).put("identity",tab.identity)
                        .put("cwd",tab.cwd).put("name",tab.name);
                    Tab next=new Tab(host,workspace,target,null);
                    next.sessionName=tab.sessionName;
                    if(next.sessionName!=null){
                        next.manual=true;
                        tab.access.transferTo(next.access);
                    }
                    attach(next);
                }catch(Exception e){send("status","无法重新连接");}
            });
        }
        b.show();
    }


    private static final Handler ui=new Handler(Looper.getMainLooper());
    private static volatile Process core;
    private static volatile int serverPid;
    private static final java.util.concurrent.ExecutorService workers=java.util.concurrent.Executors.newCachedThreadPool();
    private static final java.util.concurrent.Semaphore slots=new java.util.concurrent.Semaphore(12);
    public static synchronized void register(Context context,Process process,int pid){
        Recording.clean(context.getApplicationContext());
        if(pid<1||!process.isAlive())return;
        if(core!=null&&core!=process)unregister(core);
        serverPid=pid;core=process;
        TerminalTransfers.start(context.getApplicationContext());
        if(listening)return;
        listening=true;
        new Thread(()->{
            int uid=android.os.Process.myUid();
            try(android.net.LocalServerSocket server=new android.net.LocalServerSocket("ce-tabs-"+uid)){
                for(;;){
                    android.net.LocalSocket peer=server.accept();
                    try{
                        android.net.Credentials cred=peer.getPeerCredentials();
                        Process owner=core;
                        if(cred.getUid()!=uid||cred.getPid()!=serverPid||owner==null||!owner.isAlive()||!slots.tryAcquire()){
                            peer.close();continue;
                        }
                        workers.execute(()->{try{handle(peer,context,owner);}finally{slots.release();}});
                    }catch(IOException e){peer.close();}
                }
            }catch(IOException e){
                synchronized(TerminalPanel.class){listening=false;}
                android.util.Log.w("CeTerminal","Terminal bridge unavailable");
            }
        },"CeTabBridge").start();
    }

    public static synchronized void unregister(Process p){
        if(p==null||core!=p)return;
        serverPid=0;core=null;
        RemoteJob.revoke(null);
        ui.post(()->{for(Tab t:tabs)t.take(true);});
    }
    public static void revokeHost(String hostId){
        if(hostId==null||hostId.isEmpty())return;
        RemoteJob.revoke(hostId);
        ui.post(()->{for(Tab tab:tabs)if(tab.hostId.equals(hostId))tab.take(true);});
    }
    public static String busyHosts(){
        StringBuilder b=new StringBuilder();
        for(Tab t:tabs)if(!t.hostId.isEmpty())b.append(t.hostId).append(' ');
        return b.toString();
    }
    public static String localTasks(){
        StringBuilder b=new StringBuilder();
        ending.removeIf(p->!p.isAlive());
        if(RemoteJob.deviceBusy())b.append("真机一次性命令运行中\n");
        if(!ending.isEmpty())b.append("本机进程正在结束\n");
        for(Tab t:tabs)if(t.remote==null&&!t.ended&&!t.closed)b.append(t.name).append(" #").append(t.id).append('\n');
        return b.toString();
    }
    private static <T> T onUi(java.util.concurrent.Callable<T> call)throws Exception{
        java.util.concurrent.FutureTask<T> action=new java.util.concurrent.FutureTask<>(call);
        ui.post(action);
        try{return action.get(5,TimeUnit.SECONDS);}
        catch(Exception e){action.cancel(false);throw e;}
    }
    private static void check(Process p,JSONObject req)throws Exception{
        String token=com.ce.ide.core.CoreRuntimeState.configToken;
        if(core!=p||!p.isAlive()||token==null||!java.security.MessageDigest.isEqual(token.getBytes(StandardCharsets.UTF_8),
                req.getString("auth").getBytes(StandardCharsets.UTF_8))||req.getString("owner").isEmpty()||
                !req.getString("thread").matches("[0-9a-fA-F-]{36}"))throw new SecurityException();
    }
    private static void handle(android.net.LocalSocket peer,Context c,Process process){
        try(android.net.LocalSocket socket=peer){
            socket.setSoTimeout(4000);
            java.io.DataInputStream input=new java.io.DataInputStream(socket.getInputStream());
            int length=input.readInt();
            if(length<=0||length>128*1024)return;
            byte[] bytes=new byte[length];input.readFully(bytes);
            JSONObject request=new JSONObject(new String(bytes,StandardCharsets.UTF_8));
            check(process,request);
            JSONObject result;
            try{result=dispatch(c,process,request);}
            catch(Exception e){result=new JSONObject().put("error","Operation unavailable. Check the target, permission and connection. Do not replay input.");}
            check(process,request);
            socket.getOutputStream().write(result.toString().getBytes(StandardCharsets.UTF_8));
        }catch(Exception ignored){}
    }
    private static JSONObject describe(Tab tab,JSONObject request)throws Exception {
        JSONObject result=new JSONObject().put("tab",tab.id).put("instance",tab.instance).put("target",tab.name)
            .put("control",tab.access.state()).put("write",tab.access.ticket(request,true)!=null).put("state",tab.active?"open":tab.ended?tab.exit<0?"unknown":"exited":"connecting")
            .put("environment",tab.hostId.isEmpty()?(tab.rootMode?"device-root":"device"):("linux".equals(tab.hostId)?"linux-sandbox":"ssh"))
            .put("mode","persistent").put("sleeping",tab.sleeping);
        if(tab.remote!=null)result.put("host",tab.hostId);
        if(tab.exit>=0)result.put("exitCode",tab.exit);
        return result;
    }
    private static JSONObject takeover()throws Exception{
        return new JSONObject().put("status","user_takeover").put("executed",false)
            .put("message","用户正在接手中").put("retryable",false).put("commandState","not_executed");
    }
    private static JSONObject dispatch(Context c,Process process,JSONObject request)throws Exception{
        String verb=request.getString("verb");
        JSONObject args=request.getJSONObject("args");
        if ("browser_start".equals(verb)) {
            com.ce.ide.ui.MainActivity host = onUi(() -> {
                check(process, request);
                com.ce.ide.ui.MainActivity current = com.ce.ide.ui.MainActivity.activeActivity;
                if (current != null) current.startBrowser();
                return current;
            });
            long deadline = android.os.SystemClock.elapsedRealtime() + 12000;
            while (host != null && "starting".equals(host.browserStatus)
                    && android.os.SystemClock.elapsedRealtime() < deadline) {
                check(process, request);
                Thread.sleep(40);
            }
            return new JSONObject().put("status", host == null || host != com.ce.ide.ui.MainActivity.activeActivity
                    ? "no_window" : host.browserStatus);
        }
        if("transfer".equals(verb)||"transfer_status".equals(verb))
            return TerminalTransfers.agent(c,request,args,validatedWorkspace(c,request.getString("cwd")));
        if("device_exec".equals(verb)){
            validatedWorkspace(c,request.getString("cwd"));
            if(RootProtection.busy())throw new SecurityException();
            args.put("requestedRoot",RootProtection.terminalEnabled(c)).put("host","device");
            request.put("verb","exec");verb="exec";
        }else if("exec".equals(verb)&&"device".equals(args.optString("host")))throw new SecurityException();
        final String operation=verb;
        if("exec".equals(verb)||"result".equals(verb)||"cancel".equals(verb)||"status".equals(verb)){
            try{return RemoteJob.invoke(c,request,args);}
            catch(SecurityException denied){
                if(!"status".equals(verb))throw denied;
                return new JSONObject().put("state","unknown").put("commandState","unknown");
            }
        }
        if("list".equals(verb)){
            JSONArray hosts;
            try{hosts=Ssh.hosts(c,request);}catch(Exception unavailable){hosts=new JSONArray().put(Linux.entry());}
            JSONObject result=new JSONObject().put("hosts",hosts).put("deviceMode",RootProtection.terminalEnabled(c)?"root":"regular");
            return onUi(()->{
                check(process,request);
                JSONArray visible=new JSONArray();
                for(Tab t:tabs)if(!t.closed&&t.access.ticket(request,false)!=null)visible.put(describe(t,request));
                return result.put("tabs",visible);
            });
        }
        if("open".equals(verb)){
            File project=validatedWorkspace(c,request.getString("cwd"));
            String hostId=args.optString("host");
            JSONObject server=null;
            if("linux".equals(hostId))server=Linux.entry().put("cwd",args.optString("cwd"));
            else if(!hostId.isEmpty()){
                JSONArray hosts=Ssh.hosts(c,request);
                for(int i=0;i<hosts.length();i++){
                    JSONObject entry=hosts.getJSONObject(i);
                    if(hostId.equals(entry.getString("id")))server=entry.put("cwd",args.optString("cwd"));
                }
                if(server==null)throw new SecurityException();
            }
            final JSONObject target=server;
            return onUi(()->{
                check(process,request);
                if(target==null&&RootProtection.busy())throw new SecurityException();
                Tab tab=new Tab(c,project,target,request);
                tab.access.grant(request,false,true,false);
                tab.access.claim(tab.access.ticket(request,true));
                tabs.add(tab);tab.start();
                refreshTabs();
                return describe(tab,request);
            });
        }
        int id=args.getInt("tab");
        Tab t=onUi(()->{
            for(Tab tab:tabs)if(tab.id==id&&!tab.closed)return tab;
            throw new SecurityException();
        });
        if("read".equals(verb)||"wait".equals(verb)){
            Access.Ticket ticket=t.access.ticket(request,false);
            int wait="wait".equals(verb)&&!t.ended?Math.min(25,args.optInt("seconds",5)):0;
            JSONObject portion=t.access.read(ticket,args,Math.max(0,Math.min(8192,request.optInt("budget",2048))),wait);
            if(!t.access.valid(ticket,false))throw new SecurityException();
            JSONObject result=describe(t,request);
            for(java.util.Iterator<String> it=portion.keys();it.hasNext();){
                String key=it.next();result.put(key,portion.get(key));
            }
            return result;
        }
        final Access.Ticket ticket;
        final long stamp;
        synchronized(t.access){
            if(t.access.heldFor(request))return takeover();
            ticket=t.access.ticket(request,true);stamp=t.access.handoff();
        }
        if(ticket==null)throw new SecurityException();
        Input[] queued=new Input[1];
        JSONObject response=onUi(()->{
            check(process,request);
            if(t.access.heldFor(request)||stamp!=t.access.handoff()&&!t.access.valid(ticket,true))return takeover();
            if(t.closed||!t.access.valid(ticket,true))throw new SecurityException();
            if("close".equals(operation)){
                if(!t.creator.equals(request.getString("thread")))throw new SecurityException();
                t.take(false);t.stopProcess();t.ended=true;t.send("active",false);t.send("status","已结束");
                return new JSONObject().put("state","closing").put("tab",t.id);
            }
            if(!t.active||t.ended)throw new IllegalStateException();
            if(t.sleeping)t.setSleeping(false);
            if("run".equals(operation)&&t.running!=null)
                return describe(t,request).put("command",args.getString("command")).put("commandState","not_executed")
                    .put("message","这个标签有命令在运行，请先查看输出，或新建标签。");
            String text,note=null;
            switch(operation){
                case "input":text=args.getString("text");break;
                case "run":note=args.getString("command");text=note+"\r";break;
                case "key":
                    switch(args.getString("key")){
                        case "enter":text="\r";break;
                        case "interrupt":text="\003";break;
                        case "escape":text="\033";break;
                        case "tab":text="\t";break;
                        case "up":text="\033[A";break;
                        case "down":text="\033[B";break;
                        case "left":text="\033[D";break;
                        case "right":text="\033[C";break;
                        default:throw new IllegalArgumentException();
                    }break;
                default:throw new IllegalArgumentException();
            }
            PtyCommand cmd=null;
            if(note!=null){
                if(note.isEmpty()||note.getBytes(StandardCharsets.UTF_8).length*4L+200>INPUT_LIMIT
                        &&note.replace("'","'\\''").getBytes(StandardCharsets.UTF_8).length+200>INPUT_LIMIT)throw new IOException();
                JSONObject metadata=new JSONObject().put("host",t.remote==null?"device":t.hostId)
                    .put("requestedRoot",t.rootMode).put("command",note).put("commandSequence",++t.commandSequence)
                    .put("tab",t.id).put("instance",t.instance).put("target",t.name);
                cmd=new PtyCommand(RemoteJob.register(request,metadata),t.sessionName!=null);
                text=cmd.line(note);
            }
            byte[] payload=text.getBytes(StandardCharsets.UTF_8);
            if(payload.length==0||payload.length>INPUT_LIMIT)throw new IOException();
            synchronized(t.access){
                Input item=new Input(payload,ticket,note,stamp);
                final PtyCommand tracked=cmd;
                if(tracked!=null){
                    t.running=tracked;
                    tracked.job.started(()->{
                        if(t.running!=tracked||t.closed||t.ended)return false;
                        // This stop request originates from the user's task panel.
                        Input stop=new Input(new byte[]{3},null,null,0);
                        stop.interrupt=tracked;
                        return t.inputs.offer(stop);
                    });
                    item.dispatched.thenAccept(ok->{if(!ok&&t.running==tracked)t.endCommand(-1);});
                }
                if(!t.inputs.offer(item)){item.dispatched.complete(false);throw new IOException();}
                t.access.claim(ticket);
                queued[0]=item;
            }
            t.activity=android.os.SystemClock.elapsedRealtime();t.ai=true;t.main.removeCallbacks(t.clearIndicator);t.main.postDelayed(t.clearIndicator,4000);
            t.log("AI "+ticket.actor.substring(0,8)+" · 已排队");
            refreshTabs();
            JSONObject queuedResult=describe(t,request).put("state","queued").put("commandState","submitted");
            if(cmd!=null)queuedResult.put("command",note).put("commandSequence",t.commandSequence).put("job",cmd.job.id());
            else if("input".equals(operation))queuedResult.put("input",args.getString("text"));
            else if("key".equals(operation))queuedResult.put("key",args.getString("key"));
            if(cmd!=null)return queuedResult;
            queuedResult.put("execution","queued");
            return queuedResult;
        });
        Input item=queued[0];
        if(item==null||response.has("job"))return response;
        try{
            if(item.dispatched.get(3,TimeUnit.SECONDS)){
                try{if(item.written.get(2,TimeUnit.SECONDS))response.put("commandState","written");}
                catch(java.util.concurrent.TimeoutException ignored){response.put("commandState","submitted");}
                return response;
            }
        }catch(java.util.concurrent.TimeoutException timeout){
            if(!item.dispatched.complete(false)&&item.dispatched.get())return response;
            t.inputs.remove(item);
        }
        if(t.access.heldFor(request)||!t.access.valid(ticket,true)&&t.access.handoff()!=stamp)return takeover();
        throw new IOException("Input cancelled");
    }
    private static void refreshTabs(){for(Tab t:tabs)if(t.owner!=null)t.owner.renderTabs();}

    public void refreshTheme() {
        theme.updateContext(host);
        if (web != null) theme.applyToWebView(web);
        send("theme", theme.getTheme());
    }

    public void dispose() {
        closed = true;
        main.removeCallbacksAndMessages(null);
        if (current != null && current.owner == this) current.owner = null;
        for(Tab tab:tabs)if(tab.suspended==this)tab.suspended=null;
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
