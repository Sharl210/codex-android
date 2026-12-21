package com.ce.ide.bridge;

import android.content.Context;
import com.ce.ide.util.IoUtil;
import java.io.*;
import java.net.*;
import java.security.MessageDigest;
import org.json.*;

public final class PluginRelease {
    public static final String BROWSER="chrome-devtools-plugin";
    static final String SERVICE="android_browser";
    private static final String PIN="browser-pin-1";

    public static String browser(Context context) {
        try {
            String saved=context.getSharedPreferences(PIN,0).getString("release","");
            if(!saved.isEmpty()) {
                JSONObject record=new JSONObject(saved);
                String data=record.getString("data");
                if(compare(new JSONObject(data).getString("version"),"2.10.0-android")>=0&&MessageDigest.isEqual(mac(data),android.util.Base64.decode(record.getString("mac"),2)))
                    return data;
            }
        }catch(Exception ignored){}
        try {
            return lookup(new JSONObject(bundled(context)).getJSONArray("plugins"),BROWSER).toString();
        }catch(Exception ignored){return "{}";}
    }
    static void pin(Context context,JSONObject release)throws Exception {
        String text=release.toString();
        String record=new JSONObject().put("data",text).put("mac",android.util.Base64.encodeToString(mac(text),2)).toString();
        if(!context.getSharedPreferences(PIN,0).edit().putString("release",record).commit())
            throw new IOException("Cannot save plugin information");
    }
    private static synchronized byte[] mac(String data)throws Exception {
        java.security.KeyStore store=java.security.KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        if(!store.containsAlias(PIN)) {
            javax.crypto.KeyGenerator generator=javax.crypto.KeyGenerator.getInstance("HmacSHA256","AndroidKeyStore");
            generator.init(new android.security.keystore.KeyGenParameterSpec.Builder(PIN,
                android.security.keystore.KeyProperties.PURPOSE_SIGN | android.security.keystore.KeyProperties.PURPOSE_VERIFY).build());
            generator.generateKey();
        }
        javax.crypto.Mac mac=javax.crypto.Mac.getInstance("HmacSHA256");
        mac.init(store.getKey(PIN,null));
        return mac.doFinal(data.getBytes("UTF-8"));
    }
    private static final String REPO = "Sharl210/antigravity-android-plugins";
    private static final String BASE = "https://github.com/" + REPO + "/releases/download/";
    private static final String API = "https://api.github.com/repos/" + REPO + "/releases/latest";
    private static volatile String latest;

    static String bundled(Context c) throws Exception {
        try (InputStream in = c.getAssets().open("web/__ce_plugins_catalog.json")) {
            return IoUtil.readAll(in, "UTF-8");
        }
    }

    static boolean allowed(URL u, boolean redirect) {
        if (!"https".equals(u.getProtocol()) || u.getUserInfo()!=null || u.getPort()!=-1 || u.getRef()!=null) return false;
        if (redirect) return "release-assets.githubusercontent.com".equals(u.getHost())
                || "objects.githubusercontent.com".equals(u.getHost());
        return u.toString().startsWith(BASE) && u.getQuery()==null &&
            u.toString().substring(BASE.length()).matches("plugins-v\\d+\\.\\d+\\.\\d+/(catalog\\.json|[a-z0-9.-]+\\.zip)");
    }

    private static JSONObject get(String url, String digest) throws Exception {
        URL target = new URL(url);
        for (int hop=0; hop<5; hop++) {
            if (!(hop==0 && url.equals(API)) && !allowed(target,hop>0)) throw new IOException("Invalid release URL");
            HttpURLConnection conn=(HttpURLConnection)target.openConnection();
            conn.setConnectTimeout(12000);
            conn.setReadTimeout(18000);
            conn.setInstanceFollowRedirects(false);
            conn.setRequestProperty("User-Agent","Codex-Android");
            try {
                int code=conn.getResponseCode();
                if (digest!=null && (code==302 || code==301 || code==307 || code==308)) {
                    target=new URL(target,conn.getHeaderField("Location"));
                    continue;
                }
                if(code!=200) throw new IOException("GitHub HTTP "+code);
                try(InputStream in=conn.getInputStream(); ByteArrayOutputStream out=new ByteArrayOutputStream()) {
                    byte[] b=new byte[8192];
                    for(int n;(n=in.read(b))!=-1;) {
                        if(out.size()+n>2*1024*1024)throw new IOException("Oversized catalog");
                        out.write(b,0,n);
                    }
                    byte[] data=out.toByteArray();
                    if(digest!=null) {
                        StringBuilder h=new StringBuilder("sha256:");
                        for(byte v:MessageDigest.getInstance("SHA-256").digest(data)) h.append(String.format("%02x",v&255));
                        if(!h.toString().equals(digest))throw new SecurityException("Catalog mismatch");
                    }
                    return new JSONObject(new String(data,"UTF-8"));
                }
            } finally { conn.disconnect(); }
        }
        throw new IOException("Too many redirects");
    }

    static int compare(String a,String b) {
        String[] x=a.split("-",2)[0].split("\\."),y=b.split("-",2)[0].split("\\.");
        if(x.length<3||y.length<3)throw new IllegalArgumentException("Invalid version");
        for(int i=0;i<Math.max(x.length,y.length);i++) {
            int d=Integer.compare(i<x.length?Integer.parseInt(x[i]):0,i<y.length?Integer.parseInt(y[i]):0);
            if(d!=0)return d;
        }
        return 0;
    }
    private static JSONObject lookup(JSONArray list,String id)throws JSONException {
        for(int i=0;i<list.length();i++)if(id.equals(list.getJSONObject(i).optString("id")))return list.getJSONObject(i);
        return null;
    }
    private static void check(Context c,String tag,JSONObject p)throws Exception {
        String id=p.getString("id"),v=p.getString("version");
        String app=c.getPackageManager().getPackageInfo(c.getPackageName(),0).versionName;
        if(!v.matches("[0-9]+\\.[0-9]+\\.[0-9]+-android") ||
           !p.getString("archiveUrl").equals(BASE+tag+"/"+id+"-"+v+".zip") ||
           !p.getString("sha256").matches("[a-f0-9]{64}") ||
           !allowed(new URL(p.getString("archiveUrl")),false))
            throw new SecurityException("Invalid release");
        if(compare(app,p.getString("minAppVersion"))<0)throw new UnsupportedOperationException("请先更新应用");
    }
    static String refresh(Context c) {
        try {
            JSONObject release=get(API,null);
            String tag=release.getString("tag_name");
            if(release.getBoolean("draft")||release.getBoolean("prerelease")||!tag.matches("plugins-v\\d+\\.\\d+\\.\\d+"))
                throw new SecurityException();
            JSONObject assets=new JSONObject();
            JSONArray files=release.getJSONArray("assets");
            for(int i=0;i<files.length();i++) {
                JSONObject f=files.getJSONObject(i);
                String name=f.getString("name");
                if(!"uploaded".equals(f.optString("state")) ||
                   !(BASE+tag+"/"+name).equals(f.optString("browser_download_url")))continue;
                assets.put(name,f);
            }
            JSONObject cat=assets.getJSONObject("catalog.json");
            JSONObject remote=get(BASE+tag+"/catalog.json",cat.getString("digest"));
            if(!tag.equals(remote.getString("tag"))||remote.getInt("schema")!=1)throw new SecurityException();
            JSONObject base=new JSONObject(bundled(c));
            JSONArray allowed=base.getJSONArray("plugins"), items=remote.getJSONArray("plugins"),updates=new JSONArray();
            for(int i=0;i<items.length();i++) {
                JSONObject p=items.getJSONObject(i);
                JSONObject own=lookup(allowed,p.getString("id"));
                if(own==null||own.optBoolean("localOnly"))continue;
                try {check(c,tag,p);} catch(UnsupportedOperationException newer) {continue;}
                String url=p.getString("archiveUrl");
                JSONObject zip=assets.getJSONObject(url.substring(url.lastIndexOf('/')+1));
                if(!("sha256:"+p.getString("sha256")).equals(zip.getString("digest")))throw new SecurityException();
                if(compare(p.getString("version"),own.getString("version"))>=0)updates.put(p);
            }
            latest=new JSONObject().put("ok",true).put("tag",tag).put("plugins",updates).toString();
            return latest;
        }catch(Exception e){return "{\"ok\":false}";}
    }
    static JSONObject resolve(Context c,String id,String version,String url,String hash)throws Exception {
        JSONObject cat=new JSONObject(bundled(c));
        JSONObject entry=lookup(cat.getJSONArray("plugins"),id);
        if(entry==null||entry.optBoolean("localOnly"))throw new SecurityException("Local only");
        String saved=latest;
        if(saved!=null) {
            JSONObject current=new JSONObject(saved);
            JSONObject update=lookup(current.getJSONArray("plugins"),id);
            if(update!=null && compare(update.getString("version"),version)>=0) {
                cat=current;
                entry=update;
            }
        }
        check(c,cat.getString("tag"),entry);
        if(!entry.getString("archiveUrl").equals(url)||!entry.getString("sha256").equals(hash)
           ||!entry.getString("version").equals(version))throw new SecurityException("Refresh plugin catalog");
        return entry;
    }
}
