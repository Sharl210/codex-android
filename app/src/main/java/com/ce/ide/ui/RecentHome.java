package com.ce.ide.ui;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.drawable.GradientDrawable;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.text.TextUtils;
import android.util.Log;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.BaseAdapter;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ListView;
import android.widget.ProgressBar;
import android.widget.ScrollView;
import android.widget.TextView;

import com.ce.ide.theme.ThemeManager;

import java.io.File;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Local history is usable independently of the extension host. */
final class RecentHome extends LinearLayout {
    interface Listener {
        void displayed();
        void closed();
        void open(String destination);
    }

    private final File directory;
    private final Listener listener;
    private final ExecutorService reader = Executors.newSingleThreadExecutor();
    private final Handler main = new Handler(Looper.getMainLooper());
    private final boolean zh;
    private final int ink, muted, surface;
    private final String recent;
    private final ListView list;
    private final TextView title;
    private final TextView action;
    private final View nav;
    private final LinearLayout header;
    private final FrameLayout body;
    private final long createdAt=SystemClock.elapsedRealtime();
    private List<LocalThreads.Row> rows;
    private LocalThreads.Row selected;
    private boolean all, ready, closed, down, reported, expanding, settling;
    private int generation;
    private String destination;
    private final Runnable finishTouch = () -> {
        settling = false;
        handoff();
    };

    RecentHome(Context context, ThemeManager theme, Listener callbacks) {
        super(context);
        listener = callbacks;
        directory = new File(context.getFilesDir(), ".codex");
        zh = "zh".equals(getResources().getConfiguration().getLocales().get(0).getLanguage());
        recent = zh ? "最近会话" : "Recent chats";
        ink = theme.isDark() ? 0xffeeeeee : 0xff212121;
        muted = theme.isDark() ? 0xffaaaab0 : 0xff737378;
        surface = theme.isDark() ? 0xff292929 : 0xfff2f2f3;
        setOrientation(VERTICAL);
        setBackgroundColor(theme.getBackgroundColor());
        setClickable(true);
        header = new LinearLayout(context);
        header.setGravity(Gravity.CENTER_VERTICAL);
        header.setPadding(dp(10),0,dp(10),0);
        nav = new View(context) {
            private final Paint pen = new Paint(Paint.ANTI_ALIAS_FLAG);
            @Override protected void onDraw(Canvas c) {
                c.save();
                c.translate(getWidth()/2f, getHeight()/2f);
                c.scale(dp(18)/20f, dp(18)/20f);
                pen.setColor(muted);
                pen.setStyle(Paint.Style.STROKE);
                pen.setStrokeWidth(1.5f);
                pen.setStrokeJoin(Paint.Join.ROUND);
                pen.setStrokeCap(Paint.Cap.ROUND);
                if (all || selected != null) {
                    Path arrow = new Path();
                    arrow.moveTo(1,-6); arrow.lineTo(-5,0); arrow.lineTo(1,6);
                    c.drawPath(arrow,pen);
                } else {
                    c.drawRoundRect(-8,-7,8,7,2,2,pen);
                    c.drawLine(-2,-7,-2,7,pen);
                }
                c.restore();
            }
        };
        nav.setOnClickListener(v -> { if (!back()) expand(); });
        header.addView(nav,dp(48),dp(48));
        title = label(recent,16,ink);
        title.setPadding(dp(4),0,0,0);
        title.setTypeface(android.graphics.Typeface.create("sans-serif-medium",0));
        title.setOnClickListener(v -> nav.performClick());
        header.addView(title,new LayoutParams(0,-1,1));
        action = label(zh ? "新对话" : "New chat",14,ink);
        action.setGravity(Gravity.CENTER);
        action.setPadding(dp(12),0,dp(12),0);
        action.setOnClickListener(v -> request("new"));
        header.addView(action,-2,dp(48));
        addView(header,-1,dp(48));
        body = new FrameLayout(context);
        FrameLayout loading=new FrameLayout(context);
        ProgressBar spinner=new ProgressBar(context);
        spinner.getIndeterminateDrawable().setTint(muted);
        int spinnerSize=dp(26);
        FrameLayout.LayoutParams spinnerParams=new FrameLayout.LayoutParams(spinnerSize,spinnerSize,Gravity.CENTER);
        spinnerParams.topMargin=-dp(24);
        loading.addView(spinner,spinnerParams);
        TextView hint=label(zh?"正在载入最近会话…":"Loading recent chats…",13,muted);
        hint.setGravity(Gravity.CENTER);
        FrameLayout.LayoutParams hintParams=new FrameLayout.LayoutParams(-1,dp(40),Gravity.CENTER);
        hintParams.topMargin=dp(50);
        loading.addView(hint,hintParams);
        body.addView(loading);
        list = new ListView(context) {
            @Override protected void dispatchDraw(Canvas c) {
                super.dispatchDraw(c);
                if (!reported && !closed && getChildCount() > 0) {
                    reported = true;
                    listener.displayed();
                }
            }
        };
        list.setDivider(null);
        list.setOnItemClickListener((parent, v, index, id) -> {
            if (index == rows.size()) expand();
            else preview(rows.get(index));
        });
        addView(body,new LayoutParams(-1,0,1));
        load(false);
    }

    private int dp(int size) {
        return Math.round(size * getResources().getDisplayMetrics().density);
    }

    private TextView label(String text, int size, int color) {
        TextView v = new TextView(getContext());
        v.setText(text);
        v.setGravity(Gravity.CENTER_VERTICAL);
        v.setTextSize(size);
        v.setTextColor(color);
        v.setSingleLine();
        v.setEllipsize(TextUtils.TruncateAt.END);
        return v;
    }

    private void load(boolean full) {
        expanding = full;
        final int request = ++generation;
        reader.execute(() -> {
            List<LocalThreads.Row> result = LocalThreads.read(directory, full);
            main.post(() -> {
                if (closed || request != generation) return;
                Log.i("RecentHome","Session index loaded ms="+(SystemClock.elapsedRealtime()-createdAt)
                        +" rows="+result.size()+" all="+full);
                expanding = false;
                if (result.isEmpty()) {
                    if (full) request("list");
                    else close();
                    return;
                }
                rows = result;
                all = full;
                render();
            });
        });
    }

    private void expand() {
        if (all || expanding || closed) return;
        destination = null;
        if (ready) request("list");
        else load(true);
    }

    private void render() {
        action.setEnabled(destination == null);
        nav.invalidate();
        nav.setContentDescription(all ? (zh ? "返回" : "Back") : (zh ? "查看全部" : "View all"));
        title.setText(all ? (zh ? "全部会话" : "All chats") : recent);
        action.setText(zh ? "新对话" : "New chat");
        action.setOnClickListener(v -> request("new"));
        body.removeAllViews();
        body.addView(list);
        list.setAdapter(new BaseAdapter() {
            @Override public int getCount() { return rows.size() + (all ? 0 : 1); }
            @Override public Object getItem(int i) { return i < rows.size() ? rows.get(i) : null; }
            @Override public long getItemId(int i) { return i; }
            @Override public View getView(int i, View recycled, ViewGroup parent) {
                boolean more = i == rows.size();
                LinearLayout row = (LinearLayout)recycled;
                if (row == null) {
                    row = new LinearLayout(getContext());
                    row.setPadding(dp(16),0,dp(16),0);
                    row.setGravity(Gravity.CENTER_VERTICAL);
                    row.addView(label("",15,ink),new LayoutParams(0,-2,1));
                    TextView time = label("",12,muted);
                    time.setPadding(dp(12),0,0,0);
                    row.addView(time);
                }
                TextView text = (TextView)row.getChildAt(0);
                text.setTextColor(more ? muted : ink);
                text.setTextSize(more ? 14 : 15);
                row.setMinimumHeight(dp(all ? 48 : 40));
                text.setText(more ? (zh ? "查看全部" : "View all") : rows.get(i).title);
                TextView time = (TextView)row.getChildAt(1);
                long when = more ? 0 : rows.get(i).activity;
                time.setText(when <= 0 ? "" : android.text.format.DateFormat.format(
                        android.text.format.DateUtils.isToday(when) ? "HH:mm" : "MM/dd", when));
                return row;
            }
        });
        if (all) {
            action.setText(zh ? "侧栏" : "Sidebar");
            action.setOnClickListener(v -> request("list"));
        }
    }

    private void preview(LocalThreads.Row row) {
        if (closed) return;
        expanding = false;
        destination = null;
        action.setEnabled(true);
        selected = row;
        if (ready) { request(row.id); return; }
        final int request = ++generation;
        nav.invalidate();
        nav.setContentDescription(zh ? "返回" : "Back");
        title.setText(row.title);
        action.setText(zh ? "继续对话" : "Continue");
        action.setOnClickListener(v -> request(row.id));
        ScrollView scroll = new ScrollView(getContext());
        LinearLayout content = new LinearLayout(getContext());
        content.setOrientation(VERTICAL);
        content.setPadding(dp(18),dp(8),dp(18),dp(20));
        scroll.addView(content);
        TextView status = label(zh ? "正在打开…" : "Opening…",14,muted);
        content.addView(status);
        body.removeAllViews();
        body.addView(scroll);
        reader.execute(() -> {
            List<String> messages = LocalThreads.preview(directory, row);
            main.post(() -> {
                if (closed || request != generation) return;
                if (messages.isEmpty()) {
                    request(row.id);
                    return;
                }
                content.removeView(status);
                for (String message : messages) {
                    boolean user = message.charAt(0) == '1';
                    TextView line = new TextView(getContext());
                    line.setText(message.substring(1));
                    line.setTextSize(15);
                    line.setLineSpacing(dp(3),1);
                    line.setTextColor(ink);
                    line.setTextIsSelectable(true);
                    LayoutParams params = new LayoutParams(-2,-2);
                    params.gravity = user ? Gravity.END : Gravity.START;
                    params.topMargin = dp(14);
                    if (user) {
                        GradientDrawable bubble = new GradientDrawable();
                        bubble.setColor(surface);
                        bubble.setCornerRadius(dp(18));
                        line.setBackground(bubble);
                        line.setPadding(dp(14),dp(10),dp(14),dp(10));
                        params.leftMargin = dp(40);
                    }
                    content.addView(line,params);
                }
                scroll.post(() -> scroll.fullScroll(FOCUS_DOWN));
            });
        });
    }

    private void request(String target) {
        if (closed) return;
        if (expanding) {
            expanding = false;
            ++generation;
        }
        destination = target;
        if (ready) handoff();
        else {
            action.setEnabled(false);
            action.setText(zh ? "正在打开…" : "Opening…");
        }
    }

    @Override public boolean dispatchTouchEvent(android.view.MotionEvent event) {
        int kind = event.getActionMasked();
        if (kind == android.view.MotionEvent.ACTION_DOWN) down = true;
        boolean handled = super.dispatchTouchEvent(event);
        if (kind == android.view.MotionEvent.ACTION_UP || kind == android.view.MotionEvent.ACTION_CANCEL) {
            down = false;
            // ListView can dispatch its click after ACTION_UP.
            settling = true;
            main.removeCallbacks(finishTouch);
            main.postDelayed(finishTouch, android.view.ViewConfiguration.getPressedStateDuration() + 16);
        }
        return handled;
    }

    boolean back() {
        if (closed) return false;
        if (destination == null && selected == null && !all && !expanding) return false;
        destination = null;
        expanding = false;
        action.setEnabled(true);
        ++generation;
        if (selected != null) selected = null;
        else if (all) {
            all = false;
            rows = new java.util.ArrayList<>(rows.subList(0, Math.min(3,rows.size())));
        }
        if (ready && !all) close();
        else if (rows != null) render();
        else load(false);
        return true;
    }

    boolean isReady() { return ready; }

    void workbenchReady() {
        ready = true;
        handoff();
    }

    private void handoff() {
        if (!ready || closed || down || settling) return;
        if (destination == null && (selected != null || all || expanding)) return;
        close();
        if (destination != null) listener.open(destination);
    }

    void close() {
        if (closed) return;
        closed = true;
        reader.shutdownNow();
        main.removeCallbacksAndMessages(null);
        if (getParent() instanceof ViewGroup) ((ViewGroup)getParent()).removeView(this);
        listener.closed();
    }
}
