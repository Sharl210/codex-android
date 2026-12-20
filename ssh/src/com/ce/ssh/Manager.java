package com.ce.ssh;

import android.app.*;
import android.content.*;
import android.os.*;
import android.text.*;
import android.view.*;
import android.widget.*;
import org.json.*;
import java.io.*;
import java.util.*;
import java.util.concurrent.*;

public final class Manager extends Activity {
    private Hosts store;
    private LinearLayout page;
    private ScrollView scroll;
    private boolean dark;
    private JSONObject original, tested;
    private JSONArray recipients;
    private EditText name,addr,port,user,dir,password,key,pass;
    private Switch enabled,useKey,keep;
    private Spinner scope,destination;
    private TextView result;
    private Button probe,save;
    private volatile Connection testing;
    private AlertDialog trust;
    private String imported;
    private IBinder targets;
    private void revoke(String id){
        Broker.revoke(id);
        if(targets==null)return;
        Parcel in=Parcel.obtain(),out=Parcel.obtain();
        try{
            in.writeString(id);
            if(targets.transact(2,in,out,0))out.readException();
        }catch(RemoteException ignored){}
        finally{in.recycle();out.recycle();}
    }
    private int dp(int n){return Math.round(n*getResources().getDisplayMetrics().density);}
    private LinearLayout line(){
        LinearLayout l=new LinearLayout(this);
        l.setGravity(Gravity.CENTER_VERTICAL);
        return l;
    }
    private void stretch(LinearLayout l,View v){l.addView(v,new LinearLayout.LayoutParams(0,-2,1));}
    private TextView text(String s,int size){
        TextView v=new TextView(this);v.setText(s);v.setTextSize(size);
        v.setTextColor(dark?0xffededed:0xff202020);
        v.setPadding(dp(8),dp(7),dp(8),dp(7));
        return v;
    }
    private TextView note(String value){
        TextView v=text(value,13);
        v.setAlpha(.75f);
        page.addView(v);return v;
    }
    private Button button(String label,Runnable run){
        Button b=new Button(this,null,android.R.attr.borderlessButtonStyle);
        b.setText(label);b.setAllCaps(false);b.setMinWidth(dp(44));b.setMinimumWidth(dp(44));
        b.setMinHeight(dp(46));b.setFilterTouchesWhenObscured(true);b.setOnClickListener(v->run.run());
        return b;
    }
    private EditText field(String title,String value,boolean secret){
        note(title);
        EditText v=new EditText(this);
        v.setSingleLine();
        v.setTextSize(16);v.setText(value);
        v.setSaveEnabled(false);
        v.setFilterTouchesWhenObscured(true);
        v.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO);
        v.setInputType(InputType.TYPE_CLASS_TEXT|(secret?InputType.TYPE_TEXT_VARIATION_PASSWORD:InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS));
        page.addView(v);return v;
    }
    private Switch toggle(String label,boolean on){
        Switch sw=new Switch(this);sw.setText(label);sw.setChecked(on);sw.setFilterTouchesWhenObscured(true);
        sw.setPadding(dp(8),0,dp(8),0);sw.setMinHeight(dp(50));page.addView(sw);return sw;
    }
    private Spinner chooser(List<String> labels,int position){
        Spinner s=new Spinner(this);
        ArrayAdapter<String> a=new ArrayAdapter<>(this,android.R.layout.simple_spinner_item,labels);
        a.setDropDownViewResource(android.R.layout.simple_spinner_dropdown_item);
        s.setAdapter(a);s.setSelection(position);s.setMinimumHeight(dp(48));page.addView(s);return s;
    }
    private void toast(String s){Toast.makeText(this,s,Toast.LENGTH_LONG).show();}
    private void view(String title,Button action){
        LinearLayout layout=line();layout.setOrientation(LinearLayout.VERTICAL);
        layout.setBackgroundColor(dark?0xff111111:0xffffffff);
        LinearLayout bar=line();
        bar.addView(button("‹",this::onBackPressed));
        stretch(bar,text(title,18));
        if(action!=null)bar.addView(action);
        layout.addView(bar,new LinearLayout.LayoutParams(-1,-2));
        scroll=new ScrollView(this);
        layout.addView(scroll,new LinearLayout.LayoutParams(-1,0,1));
        page=line();page.setGravity(Gravity.START);page.setOrientation(LinearLayout.VERTICAL);
        page.setPadding(dp(12),dp(8),dp(12),dp(36));
        scroll.addView(page,new ScrollView.LayoutParams(-1,-2));
        setContentView(layout);
    }
    @Override protected void onCreate(Bundle state){
        dark=getIntent().getBooleanExtra("dark",false);
        setTheme(dark?android.R.style.Theme_Material_NoActionBar:android.R.style.Theme_Material_Light_NoActionBar);
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        getWindow().setStatusBarColor(dark?0xff111111:0xffffffff);
        getWindow().setNavigationBarColor(dark?0xff111111:0xffffffff);
        if(!dark)getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR|View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
        try{
            String caller=getPackageName();
            if(!caller.equals(getCallingPackage())||getPackageManager().checkSignatures(caller,getPackageName())!=0){finish();return;}
            recipients=new JSONArray();
            store=new Hosts(this);
            targets=getIntent().getExtras().getBinder("targets");
            view("SSH 管理",null);note("正在读取主机…");
            new Thread(()->{
                try{
                    for(int i=0;targets!=null;i++){
                        Parcel in=Parcel.obtain(),out=Parcel.obtain();
                        try{
                            in.writeInt(i);
                            if(!targets.transact(1,in,out,0))break;
                            String row=out.readString();
                            if(row==null||row.isEmpty())break;
                            recipients.put(new JSONObject(row));
                        }finally{in.recycle();out.recycle();}
                    }
                }catch(Exception ignored){}
                runOnUiThread(()->{if(!isFinishing()&&!isDestroyed())list();});
            },"SshTargets").start();
        }catch(Exception e){toast("无法读取 SSH 配置");finish();}
    }
    private String desc(JSONObject p){return p.optString("user")+"@"+p.optString("address")+" · "+p.optInt("port");}
    private void jump(JSONObject p,String tool){
        setResult(RESULT_OK,new Intent().putExtra("host",p.optString("id")).putExtra("identity",p.optString("identity")).putExtra("tool",tool));
        finish();
    }
    private static final List<String> SCOPES=Arrays.asList("private","thread","project","all");
    private static final List<String> TYPES=Arrays.asList("仅自己","指定对话","指定项目","当前账号所有对话");
    private void list(){
        original=null;tested=null;imported=null;
        password=pass=key=null;
        view("SSH 管理",button("＋",()->edit(new JSONObject())));
        try{
            getPackageManager().getPackageInfo(getPackageName()+".ssh",0);
            if(store.list(new JSONObject()).length()==0)note("旧版 SSH 主机仍保存在独立应用中。请在这里重新添加主机并核对指纹。");
        }catch(Exception ignored){}
        try {
            JSONArray hosts=store.list(null);
            if(hosts.length()==0){
                note("添加主机后，可在右栏打开远程终端和文件。新主机默认仅自己可用。");
                page.addView(button("添加主机",()->edit(new JSONObject())));
            }
            for(int i=0;i<hosts.length();i++){
                JSONObject p=hosts.getJSONObject(i);
                String id=p.getString("id");
                int count=Broker.count(id);
                String mode=p.optBoolean("enabled")?TYPES.get(Math.max(0,SCOPES.indexOf(p.optString("scope")))):"已停用";
                String last=p.optLong("tested")>0?android.text.format.DateUtils.getRelativeTimeSpanString(p.optLong("tested")).toString():"未测试";
                LinearLayout row=line();
                TextView label=text(p.getString("name"),17);
                stretch(row,label);
                row.addView(button("编辑",()->{
                    try{edit(store.read(id));}catch(Exception e){toast("无法读取主机");}
                }));
                label.setOnClickListener(v->row.getChildAt(1).performClick());
                page.addView(row);
                note(desc(p)+"\n"+mode+" · "+(count==0?"未连接":count+" 个通道")+" · 测试 "+last);
                if(p.optBoolean("ready")&&p.optBoolean("enabled")){
                    LinearLayout actions=line();
                    stretch(actions,button("打开终端",()->jump(p,"terminal")));
                    stretch(actions,button("浏览文件",()->jump(p,"files")));
                    page.addView(actions);
                }
                View rule=new View(this);rule.setBackgroundColor(0x20888888);page.addView(rule,new LinearLayout.LayoutParams(-1,1));
            }
        }catch(Exception e){toast("无法解密已保存的主机，原数据已保留");}
    }
    private void edit(JSONObject p){
        original=p;
        tested=null;imported=null;
        boolean exists=p.has("id");
        save=button("保存",this::save);
        view(exists?"编辑主机":"添加主机",save);
        name=field("名称",p.optString("name"),false);
        addr=field("主机地址",p.optString("address"),false);
        port=field("端口",p.optString("port","22"),false);port.setInputType(InputType.TYPE_CLASS_NUMBER);
        user=field("用户名",p.optString("user"),false);
        dir=field("默认目录（可选）",p.optString("dir"),false);
        enabled=toggle("启用主机",p.optBoolean("enabled",true));
        useKey=toggle("使用私钥登录",p.optBoolean("key"));
        LinearLayout forms=page;
        page=line();page.setOrientation(LinearLayout.VERTICAL);
        LinearLayout pwdBox=page;forms.addView(page);
        password=field("登录密码","",true);
        if(!p.optBoolean("key")&&!p.optString("secret").isEmpty())password.setHint("已配置，留空保留");
        page=line();page.setOrientation(LinearLayout.VERTICAL);
        LinearLayout keyBox=page;forms.addView(page);
        key=field("私钥","",true);key.setSingleLine(false);key.setMaxLines(4);
        if(p.optBoolean("key")&&!p.optString("secret").isEmpty())key.setHint("已配置，留空保留");
        page.addView(button("从文件导入",()->startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT).setType("*/*").addCategory(Intent.CATEGORY_OPENABLE),1)));
        pass=field("私钥口令（可选）","",true);
        page=forms;
        useKey.setOnCheckedChangeListener((sw,on)->{
            if(testing!=null)cancel();
            tested=null;result.setText("");
            pwdBox.setVisibility(on?View.GONE:View.VISIBLE);
            keyBox.setVisibility(on?View.VISIBLE:View.GONE);
        });
        pwdBox.setVisibility(useKey.isChecked()?View.GONE:View.VISIBLE);
        keyBox.setVisibility(useKey.isChecked()?View.VISIBLE:View.GONE);
        if(exists)page.addView(button("清除已保存的凭据",()->{
            original.remove("secret");original.remove("pass");clearAuth();
            password.setHint("");key.setHint("");password.setText("");key.setText("");pass.setText("");imported=null;
            toast("保存后生效");
        }));
        keep=toggle("使用服务器已有的 tmux 保持交互会话",p.optBoolean("tmux"));
        note("允许 AI 在此主机执行命令");
        int pri=Math.max(0,SCOPES.indexOf(p.optString("scope")));
        scope=chooser(TYPES,pri);
        int choice=-1;
        List<String> titles=new ArrayList<>();
        for(int i=0;i<recipients.length();i++){
            JSONObject item=recipients.optJSONObject(i);
            titles.add(item.optString("title")+" · "+item.optString("project"));
            if(item.optString("owner").equals(p.optString("owner","-"))&&
                item.optString("thread").equals(p.optString("thread","-")))choice=i;
        }
        if(choice<0&&pri!=0){
            scope.setSelection(0);
            note("原授权对象当前不可用。保存后回到仅自己，也可重新指定授权。");
        }
        destination=chooser(titles,Math.max(0,choice));
        scope.setOnItemSelectedListener(new AdapterView.OnItemSelectedListener(){
            public void onNothingSelected(AdapterView<?> a){}
            public void onItemSelected(AdapterView<?> a,View v,int position,long id){
                destination.setVisibility(position==1||position==2?View.VISIBLE:View.GONE);
            }
        });
        note("授权后可直接新建终端或运行命令。已打开的私人标签需另行共享。");
        if(p.has("fingerprint")){
            note(p.optString("fingerprint"));
            page.addView(button("重新核对指纹",()->{
                original.remove("fingerprint");clearAuth();toast("请重新测试，再保存新指纹");
            }));
        }
        result=note("");result.setTextIsSelectable(true);
        probe=button("测试连接",()->{if(testing!=null)cancel();else test();});
        page.addView(probe);
        if(exists)page.addView(button("删除主机",this::remove));
        TextWatcher watch=new TextWatcher(){
            public void beforeTextChanged(CharSequence s,int a,int b,int c){}
            public void onTextChanged(CharSequence s,int a,int b,int c){}
            public void afterTextChanged(Editable e){if(testing!=null)cancel();tested=null;result.setText("");}
        };
        for(EditText v:new EditText[]{addr,port,user,dir,key,pass,password})v.addTextChangedListener(watch);
    }
    private void clearAuth(){
        scope.setSelection(0);tested=null;original.remove("identity");result.setText("");
    }
    private JSONObject collect()throws Exception{
        JSONObject p=new JSONObject(original.toString());
        for(EditText v:new EditText[]{name,addr,user,port}){
            String val=v.getText().toString().trim();
            if(val.isEmpty()||val.matches("(?s).*[\\x00-\\x1f].*")){
                v.requestFocus();throw new IOException("请填写有效的名称、地址、用户名和端口");
            }
        }
        String address=addr.getText().toString().trim();
        if(address.startsWith("[")&&address.endsWith("]"))address=address.substring(1,address.length()-1);
        if(address.contains(":")){
            if(!address.matches("[a-fA-F0-9:.]+")||!(java.net.InetAddress.getByName(address) instanceof java.net.Inet6Address))
                throw new IOException("IPv6 地址无效");
        }else{
            try{address=java.net.IDN.toASCII(address,java.net.IDN.USE_STD3_ASCII_RULES);}
            catch(Exception e){throw new IOException("请填写域名或 IP 地址");}
        }
        int portValue;
        try{portValue=Integer.parseInt(port.getText().toString());}
        catch(NumberFormatException e){portValue=0;}
        if(portValue<1||portValue>65535)throw new IOException("端口范围为 1 至 65535");
        String path=dir.getText().toString().trim();
        Connection.directory(path);
        boolean type=useKey.isChecked();
        String secret=type?key.getText().toString():password.getText().toString();
        if(type&&secret.isEmpty()&&imported!=null)secret=imported;
        String phrase=type?pass.getText().toString():"";
        if(secret.isEmpty()&&type==original.optBoolean("key")){
            secret=original.optString("secret");
            if(type&&phrase.isEmpty())phrase=original.optString("pass");
        }
        String username=user.getText().toString().trim();
        boolean serverChanged=!address.equals(p.optString("address"))||portValue!=p.optInt("port");
        if(serverChanged)p.remove("fingerprint");
        if(serverChanged||!username.equals(p.optString("user"))||type!=p.optBoolean("key")||
           !secret.equals(p.optString("secret"))||!phrase.equals(p.optString("pass"))||!p.has("identity")){
            p.remove("tested");
            p.remove("identity");
        }
        if(!path.equals(p.optString("dir")))p.remove("tested");
        p.put("name",name.getText().toString().trim()).put("address",address).put("port",portValue)
            .put("user",username).put("dir",path).put("secret",secret).put("key",type)
            .put("pass",phrase).put("enabled",enabled.isChecked()).put("tmux",keep.isChecked());
        if(tested!=null&&sameIdentity(p,tested)){
            p.put("fingerprint",tested.optString("fingerprint")).put("tested",tested.optLong("tested"));
        }
        return p;
    }
    private boolean sameIdentity(JSONObject a,JSONObject b){
        for(String k:new String[]{"user","address","port","secret","key","pass","dir"})
            if(!a.optString(k).equals(b.optString(k)))return false;
        return true;
    }
    private void save(){
        try{
            JSONObject p=collect();
            boolean exists=p.has("id");
            boolean changed=!p.has("identity");
            if(!exists)p.put("id",UUID.randomUUID().toString());
            if(changed)p.put("identity",UUID.randomUUID().toString());
            String access=SCOPES.get(scope.getSelectedItemPosition());
            if(!p.optBoolean("enabled")||changed&&exists||p.optString("secret").isEmpty())access="private";
            if(changed&&exists&&getIntent().getStringExtra("busy")!=null&&getIntent().getStringExtra("busy").contains(p.optString("id"))){
                throw new IOException("请先处理此主机的终端和草稿，再修改登录身份");
            }
            if(!"private".equals(access)){
                JSONObject item=recipients.optJSONObject(destination.getSelectedItemPosition());
                if(item==null||item.optString("owner").isEmpty())throw new IOException("请先打开一个已登录的对话");
                if(p.optString("fingerprint").isEmpty())throw new IOException("启用 AI 之前，请先测试并核对服务器指纹");
                p.put("owner",item.getString("owner")).put("thread",item.getString("thread")).put("project",item.getString("project"));
            }else{p.remove("owner");p.remove("thread");p.remove("project");}
            p.put("scope",access);
            boolean revoked=changed||!p.optBoolean("enabled");
            for(String k:new String[]{"owner","thread","project","scope"})
                if(!p.optString(k).equals(original.optString(k)))revoked=true;
            store.write(p);
            if(exists&&(revoked||!p.optBoolean("tmux")))Sessions.invalidate(this,p.getString("id"));
            if(revoked&&exists)revoke(p.getString("id"));
            if(changed&&exists)toast("登录身份已变化，请重新指定 AI 权限");
            else if(p.optString("fingerprint").isEmpty())toast("已保存，首次使用前请测试并确认指纹");
            list();
        }catch(Exception e){toast(e instanceof IOException?e.getMessage():"无法保存主机");}
    }
    private void remove(){
        String id=original.optString("id");
        int n=Broker.count(id);
        if(n>0){toast("还有 "+n+" 个连接或传输，请先结束");return;}
        if(getIntent().getStringExtra("busy")!=null&&getIntent().getStringExtra("busy").contains(id)){
            toast("请先处理此主机的终端和未保存草稿");return;
        }
        new AlertDialog.Builder(Manager.this,dark?android.R.style.Theme_Material_Dialog_Alert:android.R.style.Theme_Material_Light_Dialog_Alert).setTitle("从设备移除 "+original.optString("name")+"？")
            .setMessage("会移除保存的登录资料和授权。服务器上的文件和账号不受影响。")
            .setNegativeButton("取消",null).setPositiveButton("删除",(d,w)->{
                try{
                    if(Broker.count(id)>0)throw new IOException();
                    store.remove(id);Sessions.invalidate(this,id);revoke(id);list();
                }catch(Exception e){toast("主机正在使用或无法删除");}
            }).show();
    }
    private void cancel(){
        Connection c=testing;testing=null;
        if(c!=null)new Thread(c::close).start();
        if(trust!=null)trust.dismiss();
        save.setEnabled(true);probe.setText("测试连接");result.setText("测试已取消");
    }
    private void test(){
        JSONObject p;
        try{p=collect();}
        catch(Exception e){toast(e instanceof IOException?e.getMessage():"请核对登录设置");return;}
        Connection conn=new Connection();
        testing=conn;tested=null;result.setText("");probe.setText("取消测试");save.setEnabled(false);
        Connection.Events events=new Connection.Events(){
            public void status(String text){
                runOnUiThread(()->{if(testing==conn){result.append(text+"\n");scroll.post(()->scroll.fullScroll(View.FOCUS_DOWN));}});
            }
            public boolean confirm(String fingerprint){
                CountDownLatch wait=new CountDownLatch(1);
                boolean[] proceed={false};
                runOnUiThread(()->{
                    if(isFinishing()||testing!=conn){wait.countDown();return;}
                    trust=new AlertDialog.Builder(Manager.this,dark?android.R.style.Theme_Material_Dialog_Alert:android.R.style.Theme_Material_Light_Dialog_Alert).setTitle("核对服务器指纹")
                        .setMessage(desc(p)+"\n\n"+fingerprint+"\n\n请与管理员或可信来源核对后再继续。")
                        .setNegativeButton("取消",null).setPositiveButton("已核对，继续",(d,w)->proceed[0]=true).create();
                    trust.setOnDismissListener(d->wait.countDown());trust.show();
                    trust.getButton(AlertDialog.BUTTON_POSITIVE).setFilterTouchesWhenObscured(true);
                });
                try{wait.await();return proceed[0]&&testing==conn;}catch(InterruptedException e){return false;}
            }
        };
        new Thread(()->{
            try(Connection c=conn){
                Connection.probe(c.connect(p,events),events);
                p.put("tested",System.currentTimeMillis());
                runOnUiThread(()->{if(testing==conn)tested=p;});
                events.status("测试已结束，保存后生效");
            }catch(Exception e){events.status(e instanceof IOException?e.getMessage():"连接测试未完成");}
            finally{runOnUiThread(()->{if(testing==conn){testing=null;probe.setText("重新测试");save.setEnabled(true);}});}
        },"SshTest").start();
    }
    @Override protected void onActivityResult(int req,int code,Intent data){
        super.onActivityResult(req,code,data);
        if(req!=1||code!=RESULT_OK||data==null||data.getData()==null)return;
        EditText target=key;
        new Thread(()->{
            try(InputStream in=getContentResolver().openInputStream(data.getData());ByteArrayOutputStream out=new ByteArrayOutputStream()){
                byte[] block=new byte[4096];
                for(int n;(n=in.read(block))>0;){
                    out.write(block,0,n);
                    if(out.size()>1024*1024)throw new IOException();
                }
                String text=out.toString("UTF-8");
                if(!text.contains("PRIVATE KEY"))throw new IOException();
                runOnUiThread(()->{if(key!=null&&target==key){key.setText("");imported=text;key.setHint("已选择私钥文件");}});
            }catch(Exception e){runOnUiThread(()->toast("无法读取私钥，请选择 OpenSSH 或 PEM 文件"));}
        }).start();
    }
    @Override public void onBackPressed(){
        if(testing!=null)cancel();
        else if(original!=null)list();
        else finish();
    }
    @Override protected void onDestroy(){
        if(testing!=null)cancel();
        super.onDestroy();
    }
}
