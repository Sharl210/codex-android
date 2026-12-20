package com.ce.ide.bridge;

import android.app.Activity;
import android.app.AlertDialog;
import android.widget.*;
import com.ce.ide.core.CoreRuntimeState;
import com.ce.ide.theme.AppDialogs;
import com.ce.ide.util.IoUtil;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import org.json.JSONObject;

final class SiteItemDialog {
    private final Activity host;
    private final EngineBridge engine;
    private final String scope,key,info;
    private final Runnable done;
    private AlertDialog dialog;
    private EditText value;
    private String original;

    SiteItemDialog(Activity host,EngineBridge engine,String scope,String key,String info,Runnable done){
        this.host=host;this.engine=engine;this.scope=scope;this.key=key;this.info=info;this.done=done;
    }
    void show(){
        AlertDialog.Builder builder=AppDialogs.builder(host);
        LinearLayout layout=new LinearLayout(builder.getContext());
        layout.setOrientation(LinearLayout.VERTICAL);
        int pad=(int)(20*host.getResources().getDisplayMetrics().density);
        layout.setPadding(pad,0,pad,0);
        TextView label=new TextView(layout.getContext());
        label.setText(info);
        value=new EditText(layout.getContext());
        value.setMinLines(3);
        value.setHint("正在读取…");
        value.setInputType(android.text.InputType.TYPE_CLASS_TEXT|android.text.InputType.TYPE_TEXT_FLAG_MULTI_LINE|
            android.text.InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);
        value.setGravity(android.view.Gravity.TOP);
        value.setSaveEnabled(false);
        layout.addView(label);layout.addView(value);
        ScrollView scroll=new ScrollView(layout.getContext());scroll.addView(layout);
        dialog=builder.setTitle("编辑 Cookie").setView(scroll).setNegativeButton("取消",null)
            .setPositiveButton("保存",null).setNeutralButton("删除",null).show();
        dialog.setCanceledOnTouchOutside(false);
        dialog.setOnDismissListener(d->done.run());
        dialog.getButton(-1).setOnClickListener(v->submit(original==null?"cookieDetail":"editCookie"));
        dialog.getButton(-3).setOnClickListener(v->AppDialogs.builder(host).setMessage("删除这条 Cookie？")
            .setPositiveButton("删除",(d,n)->submit("removeCookie")).setNegativeButton("取消",null).show());
        submit("cookieDetail");
    }
    private void submit(String action){
        String text=value.getText().toString(),before=original;
        value.setEnabled(false);
        dialog.getButton(-1).setEnabled(false);
        dialog.getButton(-3).setEnabled(false);
        dialog.getButton(-2).setEnabled(before==null);
        dialog.setCancelable(before==null);
        dialog.setCanceledOnTouchOutside(false);
        new Thread(()->{
            JSONObject response=null;
            try{
                JSONObject body=new JSONObject().put("action",action).put("key",key).put("scope",scope)
                    .put("previous",before).put("value",text);
                response=request(body);
            }catch(Exception ignored){}
            final JSONObject reply=response;
            host.runOnUiThread(()->{
                if(!dialog.isShowing()||host.isDestroyed())return;
                if(reply!=null&&reply.optBoolean("ok")){dialog.dismiss();return;}
                if(reply!=null&&reply.has("value")){
                    original=reply.optString("value");
                    value.setText(original);value.setHint("空值");
                }else if(before==null)value.setHint("未能读取，请重试");
                else value.setError("未能保存，请检查输入或重新打开条目");
                value.setEnabled(original!=null);
                dialog.getButton(-1).setText(original==null?"重试":"保存");
                dialog.getButton(-1).setEnabled(true);
                dialog.getButton(-2).setEnabled(true);
                dialog.getButton(-3).setEnabled(original!=null);
                dialog.setCancelable(true);
                dialog.setCanceledOnTouchOutside(false);
            });
        },"SiteItem").start();
    }
    private JSONObject request(JSONObject body)throws Exception{
        URL endpoint=new URL("http://127.0.0.1:"+engine.getPort()+"/api/native/site-item");
        HttpURLConnection conn=(HttpURLConnection)endpoint.openConnection();
        try{
            conn.setInstanceFollowRedirects(false);
            conn.setConnectTimeout(1500);conn.setReadTimeout(18000);
            conn.setDoOutput(true);conn.setRequestMethod("POST");
            conn.setRequestProperty("Content-Type","application/json");
            conn.setRequestProperty("X-CE-Token",engine.getCsrfToken());
            conn.setRequestProperty("X-CE-Config",CoreRuntimeState.configToken);
            byte[] payload=body.toString().getBytes(StandardCharsets.UTF_8);
            conn.setFixedLengthStreamingMode(payload.length);
            try(java.io.OutputStream os=conn.getOutputStream()){os.write(payload);}
            try(java.io.InputStream in=conn.getInputStream()){return new JSONObject(IoUtil.readAll(in,"UTF-8"));}
        }finally{conn.disconnect();}
    }
}
