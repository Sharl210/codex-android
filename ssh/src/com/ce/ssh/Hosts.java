package com.ce.ssh;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import org.json.*;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.*;
import javax.crypto.*;
import javax.crypto.spec.GCMParameterSpec;

final class Hosts {
    private static final String NAME="ce-ssh-hosts-v1";
    private final SharedPreferences prefs;
    private final SecretKey key;
    Hosts(Context c)throws Exception {
        prefs=c.getSharedPreferences(NAME,0);
        KeyStore store=KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        synchronized(Hosts.class) {
            if(!store.containsAlias(NAME)){
                KeyGenerator gen=KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES,"AndroidKeyStore");
                gen.init(new KeyGenParameterSpec.Builder(NAME,KeyProperties.PURPOSE_ENCRYPT|KeyProperties.PURPOSE_DECRYPT)
                        .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                        .setKeySize(256).build());
                gen.generateKey();
            }
            key=(SecretKey)store.getKey(NAME,null);
        }
    }
    static boolean allowed(JSONObject p,JSONObject req) {
        if(!p.optBoolean("enabled")||p.optString("fingerprint").isEmpty()||p.optString("secret").isEmpty())return false;
        if(!req.optBoolean("ai"))return true;
        if(req.optString("owner").isEmpty()||!p.optString("owner").equals(req.optString("owner")))return false;
        switch(p.optString("scope")){
            case "all":return true;
            case "thread":return !p.optString("thread").isEmpty()&&p.optString("thread").equals(req.optString("thread"));
            case "project":return !p.optString("project").isEmpty()&&p.optString("project").equals(req.optString("project"));
            default:return false;
        }
    }
    JSONObject read(String id)throws Exception{
        if(id.isEmpty()||!prefs.contains(id))throw new IOException("主机不可用");
        String[] pair=prefs.getString(id,"").split("\\.");
        Cipher c=Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.DECRYPT_MODE,key,new GCMParameterSpec(128,Base64.getDecoder().decode(pair[0])));
        c.updateAAD(id.getBytes(StandardCharsets.UTF_8));
        byte[] plain=c.doFinal(Base64.getDecoder().decode(pair[1]));
        try{return new JSONObject(new String(plain,StandardCharsets.UTF_8));}
        finally{Arrays.fill(plain,(byte)0);}
    }
    void write(JSONObject p)throws Exception{
        String id=p.getString("id");
        Cipher c=Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.ENCRYPT_MODE,key);
        c.updateAAD(id.getBytes(StandardCharsets.UTF_8));
        byte[] bytes=p.toString().getBytes(StandardCharsets.UTF_8);
        try {
            String data=Base64.getEncoder().encodeToString(c.getIV())+"."+Base64.getEncoder().encodeToString(c.doFinal(bytes));
            if(!prefs.edit().putString(id,data).commit())throw new IOException("无法保存主机");
        }finally{Arrays.fill(bytes,(byte)0);}
    }
    void remove(String id)throws IOException{
        if(!prefs.edit().remove(id).commit())throw new IOException("无法删除主机");
    }
    JSONArray list(JSONObject req)throws Exception{
        JSONArray result=new JSONArray();
        ArrayList<JSONObject> all=new ArrayList<>();
        for(String id:prefs.getAll().keySet()){
            JSONObject p=read(id);
            if(req!=null&&!allowed(p,req))continue;
            JSONObject item=new JSONObject().put("id",id).put("name",p.getString("name"));
            if(req==null||!req.optBoolean("ai")){
                for(String field:new String[]{"address","user","port","dir","enabled","tested","scope","identity","tmux"})
                    item.put(field,p.opt(field));
                item.put("ready",!p.optString("fingerprint").isEmpty()&&!p.optString("secret").isEmpty());
            }
            all.add(item);
        }
        all.sort((a,b)->a.optString("name").compareToIgnoreCase(b.optString("name")));
        for(JSONObject item:all)result.put(item);
        return result;
    }
}
