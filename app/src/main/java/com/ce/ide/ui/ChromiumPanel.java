package com.ce.ide.ui;

import android.app.Activity;
import android.content.ComponentName;
import android.content.Intent;
import android.view.*;
import android.widget.*;
import android.util.Log;
import java.lang.reflect.*;
import java.util.*;
import java.util.function.Consumer;

/** One compositor per Activity. The Chromium DEX is version pinned by embed_chromium.py. */
public final class ChromiumPanel extends FrameLayout {
    public static final String SOCKET="ce_chromium_"+UUID.randomUUID().toString().replace("-","");
    private static final String BASE="org.chromium.";
    private static final String UI="ui.base.";
    private static final String CONTENT="content_public.browser.";
    private final Map<String,View> tabs=new HashMap<>();
    private final Activity activity;
    private final Consumer<String> signal;
    private ViewGroup manager;
    private Object window, tracker;
    private boolean ready, disposed, switching, blocked=true, pick;
    private boolean forwardingTouch, pickingTouch, parked;
    private final ReadOnlyZoom zoom=new ReadOnlyZoom();
    private final int slop;
    private boolean inspecting;
    private float downX,downY;
    private String wanted="";

    private static Class<?> type(String name) throws Exception {
        return Class.forName(BASE+name);
    }
    private static Object call(Object obj,String method,Object... args) throws Exception {
        Class<?> c=obj instanceof Class?(Class<?>)obj:obj.getClass();
        for(Method m:c.getMethods()){
            if(!m.getName().equals(method)||m.getParameterCount()!=args.length)continue;
            m.setAccessible(true);
            return m.invoke(obj instanceof Class?null:obj,args);
        }
        throw new NoSuchMethodException(c+"."+method);
    }
    private static void invoke(ViewGroup mgr,String name,View shell)throws Exception{
        Method m=mgr.getClass().getDeclaredMethod(name,type("content_shell.Shell"));
        m.setAccessible(true);
        m.invoke(mgr,shell);
    }
    public ChromiumPanel(Activity a,Consumer<String> callback){
        super(a);
        activity=a;signal=callback;
        slop=ViewConfiguration.get(a).getScaledTouchSlop();
        setVisibility(INVISIBLE);
        setFocusableInTouchMode(true);
        setMotionEventSplittingEnabled(false);
        try {
            // Resolve before the asynchronous launcher can fail outside this try block.
            if (android.os.Build.VERSION.SDK_INT >= 37) {
                for (int i = 0; i < 2; i++) {
                    ComponentName service = new ComponentName(activity,
                            BASE + "content.app.NativeOnlySandboxedProcessService" + i);
                    activity.getPackageManager().getServiceInfo(service, 0);
                }
            }
            Class<?> cmd=type("base.CommandLine");
            if(!(boolean)call(cmd,"isInitialized"))
                call(cmd,"init",(Object)new String[]{"codex","--remote-debugging-socket-name="+SOCKET,
                    "--disable-geolocation","--renderer-process-limit=3","--disable-background-networking",
                    "--disable-background-timer-throttling","--disable-renderer-backgrounding",
                    "--disable-background-media-suspend"});
            call(type(CONTENT+"DeviceUtils"),"updateDeviceSpecificUserAgentSwitch",activity);
            call(call(type("base.library_loader.LibraryLoader"),"getInstance"),"ensureInitialized");
            manager=(ViewGroup)type("content_shell.ShellManager").getConstructor(
                android.content.Context.class,android.util.AttributeSet.class).newInstance(activity,null);
            tracker=call(type(UI+"IntentRequestTracker"),"createFromActivity",activity);
            for(Constructor<?> constructor:type(UI+"ActivityWindowAndroid").getConstructors()){
                if(constructor.getParameterCount()==5){
                    window=constructor.newInstance(activity,true,tracker,null,true);
                    break;
                }
            }
            if(window==null)throw new IllegalStateException("Missing ActivityWindowAndroid");
            call(manager,"setWindow",window);
            Object compositor=call(manager,"getContentViewRenderView");
            call(window,"setAnimationPlaceholderView",call(compositor,"getSurfaceView"));
            addView(manager,new LayoutParams(-1,-1));
            manager.setOnHierarchyChangeListener(new OnHierarchyChangeListener(){
                public void onChildViewAdded(View parent,View child){
                    if(switching)return;
                    child.setVisibility(INVISIBLE);
                    post(()->identify(child,0));
                }
                public void onChildViewRemoved(View parent,View child){
                    if(!switching)post(()->{visibility(child,false);select();});
                }
            });
            int process=type("base.library_loader.LibraryProcessType").getField("PROCESS_BROWSER").getInt(null);
            Object startup=call(type(CONTENT+"BrowserStartupController"),"getInstance");
            Class<?> cb=type(CONTENT+"BrowserStartupController$StartupCallback");
            Object listener=Proxy.newProxyInstance(cb.getClassLoader(),new Class<?>[]{cb},(obj,m,args)->{
                switch(m.getName()){
                    case "onSuccess": ready=true;signal.accept("ready");break;
                    case "onFailure": signal.accept("failed");break;
                    case "hashCode": return System.identityHashCode(obj);
                    case "equals": return obj==args[0];
                    case "toString":return "BrowserStartup";
                }
                return null;
            });
            call(startup,"startBrowserProcessesAsync",process,true,false,false,listener);
        }catch(Exception|LinkageError e){fail(e);}
    }
    private void fail(Throwable error){
        Log.e("CEChromium","Browser integration",error);
        signal.accept("failed");
    }
    public boolean ready(){return ready;}
    private void identify(View shell,int attempt){
        if(disposed)return;
        try{
            if((boolean)call(shell,"isDestroyed"))return;
            Object contents=call(shell,"getWebContents");
            String url=contents==null?"":(String)call(call(contents,"getVisibleUrl"),"getSpec");
            if(!url.matches("about:blank#ce-[a-f0-9-]{36}")){
                if(attempt<100)postDelayed(()->identify(shell,attempt+1),30);
                else {call(shell,"close");select();}
                return;
            }
            String key=url.substring(url.indexOf('#')+1);
            if(tabs.get(key)==shell)return;
            if(tabs.containsKey(key)){call(shell,"close");return;}
            Object gestures=call(type(CONTENT+"GestureListenerManager"),"fromWebContents",contents);
            call(gestures,"updateMultiTouchZoomSupport",true);
            tabs.put(key,shell);
            shell.findViewById(0x7f010232).setVisibility(GONE);
            // A new Shell can expose its pending URL before its renderer can run
            // JavaScript. WebContents.evaluateJavaScript would abort the process.
            // Acknowledge only this UUID, out of band and outside the document.
            java.io.File ack = new java.io.File(activity.getCacheDir(), key);
            if (!ack.createNewFile()) throw new java.io.IOException("Duplicate browser surface");
            postDelayed(ack::delete, 15000);
            select();
        }catch(Exception e){fail(e);}
    }
    private void visibility(View shell,boolean shown){
        try{
            if(shell==null||Boolean.TRUE.equals(call(shell,"isDestroyed")))return;
            Object contents=call(shell,"getWebContents");
            if(contents!=null)call(contents,"updateWebContentsVisibility",
                type(CONTENT+"Visibility").getField(shown?"VISIBLE":"HIDDEN").getInt(null));
        }catch(Exception e){fail(e);}
    }
    private void select(){
        if(disposed||manager==null)return;
        try{
            Iterator<View> it=tabs.values().iterator();
            while(it.hasNext())if((boolean)call(it.next(),"isDestroyed"))it.remove();
            View target=tabs.get(wanted),current=(View)call(manager,"getActiveShell");
            if(target==null){
                // Slide the last live surface out of the hit area. Hiding its
                // WebContents pauses video and recreates the SurfaceView on return.
                if(wanted.isEmpty()&&current!=null&&tabs.containsValue(current)){
                    parked=true;
                    setDescendantFocusability(FOCUS_BLOCK_DESCENDANTS);
                    setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
                    setTranslationX(-Math.max(getResources().getDisplayMetrics().widthPixels,getRootView().getWidth())-getWidth());
                    current.setVisibility(VISIBLE);
                    setVisibility(VISIBLE);
                    visibility(current,true);
                    return;
                }
                parked=false;
                if(current!=null)visibility(current,false);
                setVisibility(INVISIBLE);
                return;
            }
            if(current!=target){
                switching=true;
                try{
                    if(current!=null){visibility(current,false);invoke(manager,"removeShell",current);}
                    invoke(manager,"showShell",target);
                }finally{switching=false;}
            }
            parked=false;
            setTranslationX(0);
            setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_AUTO);
            target.setVisibility(VISIBLE);
            setVisibility(VISIBLE);
            visibility(target,true);
        }catch(Exception e){fail(e);}
    }
    private boolean sameBounds(LayoutParams next){
        if(next==null)return true;
        if(!(getLayoutParams() instanceof LayoutParams))return false;
        LayoutParams old=(LayoutParams)getLayoutParams();
        return old.width==next.width&&old.height==next.height&&old.gravity==next.gravity
                &&old.leftMargin==next.leftMargin&&old.topMargin==next.topMargin;
    }

    public void place(String surface,boolean ai,boolean selecting,LayoutParams bounds){
        if(disposed)return;
        if(surface==null)surface="";
        boolean hidden=surface.isEmpty();
        boolean nextPick=!hidden&&selecting;
        boolean nextBlocked=hidden||ai||nextPick;
        boolean sameInput=surface.equals(wanted)&&blocked==nextBlocked&&pick==nextPick;
        if(sameInput&&bounds!=null&&getLayoutParams() instanceof LayoutParams&&getVisibility()==VISIBLE&&
                surface.equals(wanted)&&!parked&&bounds.width==getWidth()&&bounds.height==getHeight()&&
                bounds.topMargin==((LayoutParams)getLayoutParams()).topMargin){
            LayoutParams previous=(LayoutParams)getLayoutParams();
            int offset=bounds.leftMargin-previous.leftMargin;
            bounds.leftMargin=previous.leftMargin;
            setTranslationX(offset);
        }
        boolean sameSize=sameBounds(bounds);
        int focus=nextBlocked?FOCUS_BLOCK_DESCENDANTS:FOCUS_AFTER_DESCENDANTS;
        if(sameInput&&sameSize&&getDescendantFocusability()==focus&&
                (hidden?parked||getVisibility()==INVISIBLE:!parked&&getVisibility()==VISIBLE))return;
        if(!sameInput){
            if(!surface.equals(wanted)||!nextBlocked)resetZoom();
            inspecting=false;
            // Never leave a press in Chromium or deliver the tail of it to a new tab.
            if(forwardingTouch){
                long now=android.os.SystemClock.uptimeMillis();
                MotionEvent cancel=MotionEvent.obtain(now,now,MotionEvent.ACTION_CANCEL,0f,0f,0);
                try{super.dispatchTouchEvent(cancel);}finally{cancel.recycle();}
            }
            forwardingTouch=pickingTouch=false;
            if(hasFocus()&&(nextBlocked||!surface.equals(wanted))){
                ((android.view.inputmethod.InputMethodManager)activity.getSystemService(
                        android.content.Context.INPUT_METHOD_SERVICE)).hideSoftInputFromWindow(getWindowToken(),0);
                clearFocus();
            }
        }
        wanted=surface;
        blocked=nextBlocked;
        pick=nextPick;
        setDescendantFocusability(focus);
        if(!sameSize)setLayoutParams(bounds);
        select();
    }
    // Transform only the compositor's parent. The panel still receives touch
    // events in its original coordinates, even when the surface is magnified.
    private void applyZoom(){
        if(manager==null)return;
        manager.setPivotX(0);
        manager.setPivotY(0);
        manager.setScaleX(zoom.scale);
        manager.setScaleY(zoom.scale);
        manager.setTranslationX(zoom.x);
        manager.setTranslationY(zoom.y);
    }
    private void resetZoom(){
        inspecting=false;
        pickingTouch=false;
        if(zoom.scale==1)return;
        zoom.reset();
        applyZoom();
    }
    @Override protected void onSizeChanged(int w,int h,int oldW,int oldH){
        super.onSizeChanged(w,h,oldW,oldH);
        resetZoom();
    }
    private void inspect(MotionEvent event,int action){
        if(action==MotionEvent.ACTION_DOWN){
            inspecting=true;
            downX=event.getX();
            downY=event.getY();
        }
        if(!inspecting)return;
        if(action==MotionEvent.ACTION_CANCEL||action==MotionEvent.ACTION_UP){
            inspecting=false;
            return;
        }
        int skip=action==MotionEvent.ACTION_POINTER_UP?event.getActionIndex():-1;
        int first=skip==0?1:0,second=skip<=1&&skip>=0?2:1;
        float cx=event.getX(first),cy=event.getY(first),span=0;
        if(event.getPointerCount()>second){
            float dx=event.getX(second)-cx,dy=event.getY(second)-cy;
            cx+=dx/2;
            cy+=dy/2;
            span=(float)Math.hypot(dx,dy);
        }
        if(action!=MotionEvent.ACTION_MOVE){
            zoom.begin(cx,cy,span);
            if(action==MotionEvent.ACTION_POINTER_DOWN||zoom.scale>1)
                requestDisallowInterceptTouchEvent(true);
            return;
        }
        if(pickingTouch&&Math.hypot(cx-downX,cy-downY)>slop)pickingTouch=false;
        if(span>0||zoom.scale>1){
            zoom.move(cx,cy,span,getWidth(),getHeight());
            applyZoom();
        }
    }
    @Override public boolean dispatchTouchEvent(MotionEvent e){
        int action=e.getActionMasked();
        if(action==MotionEvent.ACTION_POINTER_DOWN)pickingTouch=false;
        if(action==MotionEvent.ACTION_DOWN){
            forwardingTouch=!blocked;
            pickingTouch=pick;
        }
        if(blocked&&!parked&&!wanted.isEmpty())inspect(e,action);
        boolean forward=forwardingTouch&&!blocked;
        boolean report=action==MotionEvent.ACTION_UP&&pickingTouch&&pick;
        if(action==MotionEvent.ACTION_UP||action==MotionEvent.ACTION_CANCEL){
            pickingTouch=forwardingTouch=false;
        }
        if(report&&getWidth()>0&&getHeight()>0)
            signal.accept("pick:"+wanted+":"+zoom.pageX(e.getX())/getWidth()+":"+zoom.pageY(e.getY())/getHeight());
        if(forward&&action==MotionEvent.ACTION_POINTER_DOWN)requestDisallowInterceptTouchEvent(true);
        return !forward||super.dispatchTouchEvent(e);
    }
    @Override public boolean dispatchGenericMotionEvent(MotionEvent e){
        return blocked||super.dispatchGenericMotionEvent(e);
    }
    @Override public boolean dispatchKeyEvent(KeyEvent e){
        return blocked||super.dispatchKeyEvent(e);
    }
    public void result(int request,int code,Intent data){
        if(tracker!=null)try{call(tracker,"onActivityResult",request,code,data);}catch(Exception e){fail(e);}
    }
    public void dispose(){
        disposed=true;
        try{
            for(View shell:new ArrayList<>(tabs.values()))if(!(boolean)call(shell,"isDestroyed"))call(shell,"close");
            tabs.clear();
            if(manager!=null)call(manager,"destroy");
            if(window!=null)call(window,"destroy");
        }catch(Exception e){Log.w("CEChromium","Close",e);}
    }
}
