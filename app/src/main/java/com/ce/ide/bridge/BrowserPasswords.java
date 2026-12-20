package com.ce.ide.bridge;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.text.InputType;
import android.util.Base64;
import android.widget.*;
import com.ce.ide.theme.AppDialogs;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import org.json.*;

final class BrowserPasswords {
    private final Activity host;
    private final String scope;
    private final SharedPreferences prefs;
    private static final String KEY="ce.browser.passwords.v1";
    BrowserPasswords(Activity host,String scope){
        this.host=host;
        this.scope=scope;
        prefs=host.getSharedPreferences(KEY,0);
    }
    private static synchronized SecretKey key()throws Exception{
        KeyStore ks=KeyStore.getInstance("AndroidKeyStore");
        ks.load(null);
        if(ks.containsAlias(KEY))return (SecretKey)ks.getKey(KEY,null);
        KeyGenerator generator=KeyGenerator.getInstance("AES","AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(KEY,KeyProperties.PURPOSE_ENCRYPT|KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes("GCM").setEncryptionPaddings("NoPadding").build());
        return generator.generateKey();
    }
    private JSONArray read()throws Exception{
        String value=prefs.getString(scope,null);
        if(value==null)return new JSONArray();
        String[] fields=value.split(":");
        Cipher c=Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.DECRYPT_MODE,key(),new GCMParameterSpec(128,Base64.decode(fields[0],2)));
        c.updateAAD(scope.getBytes(StandardCharsets.UTF_8));
        return new JSONArray(new String(c.doFinal(Base64.decode(fields[1],2)),StandardCharsets.UTF_8));
    }
    private void write(JSONArray rows)throws Exception{
        Cipher c=Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.ENCRYPT_MODE,key());
        c.updateAAD(scope.getBytes(StandardCharsets.UTF_8));
        String value=Base64.encodeToString(c.getIV(),2)+":"+Base64.encodeToString(c.doFinal(rows.toString().getBytes(StandardCharsets.UTF_8)),2);
        if(!prefs.edit().putString(scope,value).commit())throw new java.io.IOException();
    }
    private void failed(){Toast.makeText(host,"无法读写设备中的密码",Toast.LENGTH_LONG).show();}
    void show(String site){
        try{
            JSONArray rows=read();
            String[] choices=new String[rows.length()+1];
            choices[0]="＋ 新增密码";
            for(int i=0;i<rows.length();i++){
                JSONObject item=rows.getJSONObject(i);
                choices[i+1]=item.optString("site")+"\n"+item.optString("user");
            }
            AppDialogs.builder(host).setTitle("保存的密码").setItems(choices,(d,i)->edit(rows,i-1,site))
                .setNegativeButton("关闭",null).show();
        }catch(Exception e){failed();}
    }
    private void edit(JSONArray rows,int index,String site){
        JSONObject item=rows.optJSONObject(index);
        AlertDialog.Builder builder=AppDialogs.builder(host);
        LinearLayout fields=new LinearLayout(builder.getContext());
        fields.setOrientation(LinearLayout.VERTICAL);
        int gap=(int)(20*host.getResources().getDisplayMetrics().density);
        fields.setPadding(gap,0,gap,0);
        EditText url=new EditText(fields.getContext()),user=new EditText(fields.getContext()),password=new EditText(fields.getContext());
        url.setHint("网站");url.setText(item==null?site:item.optString("site"));
        user.setHint("用户名");user.setText(item==null?"":item.optString("user"));
        password.setHint("密码");password.setInputType(InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_VARIATION_PASSWORD);
        password.setText(item==null?"":item.optString("password"));
        CheckBox reveal=new CheckBox(fields.getContext());
        reveal.setText("显示密码");
        reveal.setOnCheckedChangeListener((v,on)->password.setTransformationMethod(on?null:android.text.method.PasswordTransformationMethod.getInstance()));
        fields.addView(url);fields.addView(user);fields.addView(password);fields.addView(reveal);
        ScrollView scroll=new ScrollView(fields.getContext());scroll.addView(fields);
        builder.setTitle(item==null?"新增密码":"编辑密码").setView(scroll)
            .setPositiveButton("保存",null).setNegativeButton("取消",(d,n)->show(site));
        if(item!=null)builder.setNeutralButton("删除",(d,n)->AppDialogs.builder(host).setMessage("删除这条密码？")
            .setPositiveButton("删除",(a,b)->{try{rows.remove(index);write(rows);show(site);}catch(Exception e){failed();}})
            .setNegativeButton("取消",(a,b)->show(site)).show());
        AlertDialog dialog=builder.show();
        dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(v->{
            if(url.length()==0||password.length()==0){(url.length()==0?url:password).setError("请填写");return;}
            try{
                JSONObject row=new JSONObject().put("site",url.getText().toString()).put("user",user.getText().toString())
                    .put("password",password.getText().toString());
                rows.put(index<0?rows.length():index,row);
                write(rows);dialog.dismiss();show(site);
            }catch(Exception e){failed();}
        });
    }
}
