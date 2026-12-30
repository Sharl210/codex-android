package com.ce.ide.core;

import android.app.Service;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.graphics.PixelFormat;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioTrack;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.util.Log;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;

public final class BackgroundProtection {
    private static BackgroundProtection current;
    private final Service service;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Runnable update=()->{
        if(current==this)updateStatus();
    };
    public static void changed(){
        BackgroundProtection owner=current;
        if(owner!=null){
            owner.handler.removeCallbacks(owner.update);
            owner.handler.post(owner.update);
        }
    }
    private void updateStatus(){
        if(types>=0)ForegroundNotification.refresh(service,types);
    }
    private AudioTrack audio;
    private View dot;
    private boolean listening;
    private int types = -1;
    private final LocationListener listener = new LocationListener() {
        @Override public void onLocationChanged(Location ignored) {}
        @Override public void onStatusChanged(String provider, int status, Bundle extras) {}
        @Override public void onProviderEnabled(String provider) {}
        @Override public void onProviderDisabled(String provider) { refresh(); }
    };
    private final Runnable check = BackgroundProtection::refresh;

    public static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences("workbench-options", Context.MODE_PRIVATE);
    }

    public static void applyLayer(View view) {
        if (view == null) return;
        int type = prefs(view.getContext()).getBoolean("gpu", false)
                ? View.LAYER_TYPE_HARDWARE : View.LAYER_TYPE_NONE;
        if (view.getLayerType() != type) view.setLayerType(type, null);
    }

    public static boolean granted(Context c, String key) {
        if ("overlay".equals(key)) return Settings.canDrawOverlays(c);
        if (!"location".equals(key)) return true;
        return c.checkSelfPermission("android.permission.ACCESS_COARSE_LOCATION") == PackageManager.PERMISSION_GRANTED
                && (Build.VERSION.SDK_INT < 29 || c.checkSelfPermission("android.permission.ACCESS_BACKGROUND_LOCATION")
                    == PackageManager.PERMISSION_GRANTED)
                && c.getSystemService(LocationManager.class).isProviderEnabled(LocationManager.NETWORK_PROVIDER);
    }

    BackgroundProtection(Service service) {
        this.service = service;
        current = this;
        WakeProtection.begin(service);
        sync();
    }

    public static void refresh() {
        if (current != null) current.sync();
    }

    public static boolean available() { return current != null; }

    private void sync() {
        handler.removeCallbacks(check);
        WakeProtection.sync();
        TaskProtection.refresh(service);
        SharedPreferences state = prefs(service);
        int wanted = 0;
        for (String key : new String[]{"overlay", "audio", "location"}) {
            boolean enable = state.getBoolean(key, false);
            try {
                if (enable && !granted(service, key)) throw new SecurityException(key);
                if (enable) start(key);
                else stop(key);
                if (enable && "audio".equals(key)) wanted |= ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK;
                if (enable && "location".equals(key)) wanted |= ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION;
            } catch (RuntimeException ex) {
                Log.w("Protection", key, ex);
                stop(key);
                state.edit().putBoolean(key, false).apply();
            }
        }
        if (wanted != types) {
            try {
                ForegroundNotification.start(service, wanted);
                types = wanted;
            } catch (RuntimeException ex) {
                Log.w("Protection", "Service type rejected", ex);
                stop("audio");
                stop("location");
                state.edit().putBoolean("audio", false).putBoolean("location", false).apply();
                ForegroundNotification.start(service, 0);
                types = 0;
            }
        }
        if (dot != null || listening || audio != null) handler.postDelayed(check, 60000);
    }

    private void start(String key) {
        if ("overlay".equals(key) && dot == null) {
            WindowManager.LayoutParams params = new WindowManager.LayoutParams(1, 1,
                    WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
                    WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE,
                    PixelFormat.TRANSLUCENT);
            params.gravity = Gravity.TOP | Gravity.END;
            params.alpha = 0.5f;
            View view = new View(service);
            view.setBackgroundColor(0xff808080);
            service.getSystemService(WindowManager.class).addView(view, params);
            dot = view;
        } else if ("audio".equals(key) && audio == null) {
            int frames = 8000;
            audio = new AudioTrack(AudioManager.STREAM_MUSIC, frames, AudioFormat.CHANNEL_OUT_MONO,
                    AudioFormat.ENCODING_PCM_16BIT, frames * 2, AudioTrack.MODE_STATIC);
            if (audio.write(new short[frames], 0, frames) != frames
                    || audio.setLoopPoints(0, frames, -1) != AudioTrack.SUCCESS)
                throw new IllegalStateException(key);
            audio.play();
            if (audio.getPlayState() != AudioTrack.PLAYSTATE_PLAYING) throw new IllegalStateException(key);
        } else if ("location".equals(key) && !listening) {
            service.getSystemService(LocationManager.class).requestLocationUpdates(
                    LocationManager.NETWORK_PROVIDER, 300000L, 0f, listener, Looper.getMainLooper());
            listening = true;
        }
    }

    private void stop(String key) {
        try {
            if ("overlay".equals(key) && dot != null) {
                service.getSystemService(WindowManager.class).removeViewImmediate(dot);
                dot = null;
            }
            if ("audio".equals(key) && audio != null) {
                audio.release();
                audio = null;
            }
            if ("location".equals(key) && listening) {
                service.getSystemService(LocationManager.class).removeUpdates(listener);
                listening = false;
            }
        } catch (RuntimeException error) {
            Log.w("Protection", "Release " + key, error);
        }
    }

    void close() {
        current = null;
        TaskProtection.stop();
        WakeProtection.stop();
        handler.removeCallbacks(check);
        for (String key : new String[]{"location", "overlay", "audio"}) stop(key);
    }
}
