package com.ce.ide.ui;

import android.view.Display;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;

public final class DisplayRate {
    private DisplayRate(){}
    static boolean faster(int w,int h,float hz,int width,int height,float best){
        return w==width && h==height && Float.isFinite(hz) && hz>best;
    }
    static float apply(Window window,boolean foreground){
        View root=window.getDecorView();
        Display display=root.getDisplay();
        if(display==null)return 0;
        Display.Mode current=display.getMode(),best=current;
        for(Display.Mode mode:display.getSupportedModes()){
            if(faster(mode.getPhysicalWidth(),mode.getPhysicalHeight(),mode.getRefreshRate(),
                    current.getPhysicalWidth(),current.getPhysicalHeight(),best.getRefreshRate()))best=mode;
        }
        float hz=foreground?best.getRefreshRate():0;
        WindowManager.LayoutParams attrs=window.getAttributes();
        int id=foreground?best.getModeId():0;
        if(attrs.preferredDisplayModeId!=id||attrs.preferredRefreshRate!=hz){
            attrs.preferredDisplayModeId=id;
            attrs.preferredRefreshRate=hz;
            window.setAttributes(attrs);
        }
        request(root,hz);
        return hz;
    }
    public static void request(View view,float hz){
        if(view==null||android.os.Build.VERSION.SDK_INT<35)return;
        // The app also builds with older SDK stubs. Window mode selection works on API 28+.
        try{View.class.getMethod("setRequestedFrameRate",float.class).invoke(view,hz);}
        catch(ReflectiveOperationException unavailable){
            android.util.Log.d("DisplayRate","Using window refresh preference");
        }
    }
}
