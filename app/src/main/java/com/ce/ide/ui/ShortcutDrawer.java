package com.ce.ide.ui;

import android.app.Activity;
import android.content.Intent;
import android.os.Binder;
import android.os.IBinder;
import android.os.Parcel;
import android.os.RemoteException;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.VelocityTracker;
import android.view.View;
import android.view.ViewConfiguration;
import android.webkit.WebView;
import android.widget.BaseAdapter;
import android.widget.FrameLayout;
import android.widget.ListView;
import android.widget.TextView;

import org.json.JSONArray;

/** Navigation surface above the isolated page. The site never receives a bridge. */
final class ShortcutDrawer extends FrameLayout {
    // Page a UTF-16 string below the Binder transaction limit.
    static final class Labels extends Binder {
        private final String rows;
        Labels(String rows) { this.rows = rows; }
        @Override protected boolean onTransact(int code, Parcel data, Parcel reply, int flags) throws RemoteException {
            if (code != FIRST_CALL_TRANSACTION) return super.onTransact(code,data,reply,flags);
            if (getCallingUid() != android.os.Process.myUid() || reply == null) return false;
            int start = data.readInt();
            reply.writeString(start >= 0 && start < rows.length()
                    ? rows.substring(start,Math.min(rows.length(),start+16384)) : "");
            return true;
        }
    }

    private final WebView page;
    private final View shade;
    private final ListView list;
    private final int slop;
    private float x, y, start;
    private boolean tracking, dragging, open;
    private VelocityTracker velocity;

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    ShortcutDrawer(Activity host, View content, WebView web, boolean dark, boolean zh) {
        super(host);
        page = web;
        slop = ViewConfiguration.get(host).getScaledTouchSlop();
        addView(content,-1,-1);
        shade = new View(host);
        shade.setBackgroundColor(0x66000000);
        shade.setOnClickListener(v -> settle(false));
        shade.setContentDescription(zh ? "收起会话" : "Close chats");
        addView(shade,-1,-1);
        list = new ListView(host);
        list.setBackgroundColor(dark ? 0xff181818 : 0xfff8f8f8);
        list.setDivider(null);
        list.setPadding(dp(8),dp(4),dp(8),dp(8));
        addView(list,new LayoutParams(1,-1,Gravity.LEFT));
        showPanel(false);
        IBinder source = host.getIntent().getExtras().getBinder("rows");
        new Thread(() -> {
            try {
                StringBuilder rows = new StringBuilder();
                while (source != null) {
                    Parcel in = Parcel.obtain(), out = Parcel.obtain();
                    try {
                        in.writeInt(rows.length());
                        if (!source.transact(IBinder.FIRST_CALL_TRANSACTION,in,out,0)) break;
                        String part = out.readString();
                        if (part == null || part.isEmpty()) break;
                        rows.append(part);
                    } finally { in.recycle(); out.recycle(); }
                }
                JSONArray labels = new JSONArray(rows.toString());
                post(() -> {
                    if (host.isDestroyed()) return;
                    list.setAdapter(new BaseAdapter() {
                        @Override public int getCount() { return labels.length(); }
                        @Override public JSONArray getItem(int i) { return labels.optJSONArray(i); }
                        @Override public long getItemId(int i) { return i; }
                        @Override public boolean areAllItemsEnabled() { return false; }
                        @Override public boolean isEnabled(int i) { return getItem(i).optInt(1)>=0; }
                        @Override public View getView(int i, View old, android.view.ViewGroup parent) {
                            android.widget.LinearLayout line;
                            if (old instanceof android.widget.LinearLayout) line=(android.widget.LinearLayout)old;
                            else {
                                line=new android.widget.LinearLayout(host);
                                line.setGravity(Gravity.CENTER_VERTICAL);
                                line.addView(new TextView(host),new android.widget.LinearLayout.LayoutParams(0,-2,1));
                                line.addView(new TextView(host),new android.widget.LinearLayout.LayoutParams(-2,-2));
                            }
                            TextView text=(TextView)line.getChildAt(0),time=(TextView)line.getChildAt(1);
                            JSONArray row = getItem(i);
                            int level = row.optInt(1);
                            text.setSingleLine();
                            text.setEllipsize(TextUtils.TruncateAt.END);
                            text.setText(row.optString(0));
                            text.setTextSize(level<0 ? 13 : 15);
                            text.setGravity(Gravity.CENTER_VERTICAL);
                            text.setMinHeight(dp(46));
                            text.setPadding(dp(level>0?20:10),0,dp(8),0);
                            text.setTextColor(dark ? 0xffeeeeee : 0xff202020);
                            text.setAlpha(level<0 ? .7f : 1);
                            text.setBackgroundColor(row.optBoolean(2)?0x20888888:0);
                            time.setText(row.optString(3,""));
                            time.setTextSize(11);
                            time.setPadding(0,0,dp(10),0);
                            time.setTextColor(dark ? 0xffbbbbbb : 0xff666666);
                            return line;
                        }
                    });
                    list.setOnItemClickListener((parent,view,index,id)->{
                        if(labels.optJSONArray(index).optBoolean(4)) {
                            com.ce.ide.ssh.Navigation.open(host,dark,host.getIntent().getStringExtra("thread"),host.getIntent().getStringExtra("busy"));
                        }else if (labels.optJSONArray(index).optBoolean(2)) settle(false);
                        else {
                            host.setResult(Activity.RESULT_OK,new Intent().putExtra("row",index));
                            host.finish();
                        }
                    });
                });
            } catch (RemoteException | org.json.JSONException error) {
                post(() -> {
                    TextView back = new TextView(host);
                    back.setText(zh ? "返回会话列表" : "Return to chats");
                    back.setPadding(dp(16),dp(20),dp(16),dp(20));
                    back.setOnClickListener(v -> host.finish());
                    list.addHeaderView(back);
                    list.setAdapter(new android.widget.ArrayAdapter<String>(host,android.R.layout.simple_list_item_1));
                });
            }
        },"shortcut-navigation").start();
    }

    @Override protected void onMeasure(int widthSpec, int heightSpec) {
        int width = MeasureSpec.getSize(widthSpec);
        list.getLayoutParams().width = Math.max(1,Math.min(Math.round(width*.8f),width-dp(56)));
        super.onMeasure(widthSpec,heightSpec);
    }

    @Override protected void onSizeChanged(int width,int height,int oldWidth,int oldHeight) {
        super.onSizeChanged(width,height,oldWidth,oldHeight);
        list.animate().cancel();
        shade.animate().cancel();
        list.setTranslationX(open ? 0 : -list.getMeasuredWidth());
        shade.setAlpha(open ? 1 : 0);
        showPanel(open);
    }

    private void showPanel(boolean visible) {
        list.setVisibility(visible?VISIBLE:INVISIBLE);
        shade.setVisibility(visible?VISIBLE:INVISIBLE);
        getChildAt(0).setImportantForAccessibility(visible ? IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS : IMPORTANT_FOR_ACCESSIBILITY_AUTO);
    }

    boolean close() {
        if (!open && !dragging) return false;
        settle(false);
        return true;
    }

    void settle(boolean expand) {
        open = expand;
        dragging = tracking = false;
        if (velocity!=null) { velocity.recycle(); velocity=null; }
        showPanel(true);
        shade.animate().alpha(expand?1:0).setDuration(180).start();
        list.animate().translationX(expand?0:-list.getWidth()).setDuration(190)
                .withEndAction(() -> showPanel(open)).start();
    }

    @Override public boolean onInterceptTouchEvent(MotionEvent event) {
        int action = event.getActionMasked();
        if (action==MotionEvent.ACTION_DOWN) {
            x=event.getX();
            y=event.getY();
            WebView.HitTestResult hit=page.getHitTestResult();
            tracking=open || (!page.canScrollHorizontally(-1) &&
                    (hit==null || hit.getType()!=WebView.HitTestResult.EDIT_TEXT_TYPE));
            return false;
        }
        if (event.getPointerCount()!=1) tracking=false;
        if (!tracking || action!=MotionEvent.ACTION_MOVE) return false;
        float dx=event.getX()-x, dy=Math.abs(event.getY()-y);
        if (Math.max(Math.abs(dx),dy)<slop) return false;
        if (dy>Math.abs(dx)*1.15f || (open?dx>0:dx<0)) tracking=false;
        if (!tracking || Math.abs(dx)<dy) return false;
        list.animate().cancel();
        shade.animate().cancel();
        start=list.getTranslationX();
        showPanel(true);
        dragging=true;
        velocity=VelocityTracker.obtain();
        move(event);
        return true;
    }

    private void move(MotionEvent event) {
        velocity.addMovement(event);
        float offset=Math.max(-list.getWidth(),Math.min(0,start+event.getX()-x));
        list.setTranslationX(offset);
        shade.setAlpha(1+offset/Math.max(1,list.getWidth()));
    }

    @Override public boolean onTouchEvent(MotionEvent event) {
        if (!dragging) return super.onTouchEvent(event);
        if (event.getPointerCount()!=1 || event.getActionMasked()==MotionEvent.ACTION_CANCEL) {
            settle(open);
            return true;
        }
        move(event);
        if (event.getActionMasked()==MotionEvent.ACTION_UP) {
            velocity.computeCurrentVelocity(1000);
            float speed=velocity.getXVelocity();
            settle(Math.abs(speed)>dp(460) ? speed>0 : shade.getAlpha()>(open ? .68f : .32f));
        }
        return true;
    }
}
