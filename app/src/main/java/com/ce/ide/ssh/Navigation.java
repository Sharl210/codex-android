package com.ce.ide.ssh;

import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;
import com.ce.ide.ui.terminal.TerminalPanel;

public final class Navigation extends Activity {
    public static void open(Activity from,boolean dark,String thread,String busy) {
        from.startActivityForResult(new Intent(from,Navigation.class).putExtra("dark",dark)
            .putExtra("thread",thread).putExtra("busy",busy),Ssh.MANAGE);
    }
    @Override protected void onCreate(Bundle state){
        super.onCreate(state);
        if(state==null)launch();
    }
    private void launch(){
        Intent i=getIntent();
        if(!Ssh.installed(this)){
            Ssh.install(this);
            return;
        }
        Ssh.manage(this,i.getBooleanExtra("dark",false),i.getStringExtra("thread"),
            i.getStringExtra("busy")+" "+TerminalPanel.busyHosts());
    }
    @Override protected void onActivityResult(int code,int result,Intent data){
        super.onActivityResult(code,result,data);
        if(code==Ssh.INSTALL&&Ssh.installed(this)){launch();return;}
        if(code==Ssh.MANAGE&&result==RESULT_OK&&data!=null)setResult(result,data);
        finish();
    }
}
