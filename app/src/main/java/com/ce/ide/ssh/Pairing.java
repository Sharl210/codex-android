package com.ce.ide.ssh;

import android.app.Service;
import android.content.Intent;
import android.os.*;
import com.ce.ide.ui.terminal.TerminalPanel;

public final class Pairing extends Service {
    public static final String API="com.ce.ssh.v1";
    private final Binder peer=new Binder(){
        @Override protected boolean onTransact(int code, Parcel data,Parcel reply,int flags)throws RemoteException {
            if(code!=1&&code!=2)return super.onTransact(code,data,reply,flags);
            data.enforceInterface(API);
            if(!Ssh.installed(Pairing.this)||!getPackageName().concat(".ssh").equals(
                getPackageManager().getNameForUid(Binder.getCallingUid())))throw new SecurityException();
            reply.writeNoException();
            if(code==1)reply.writeInt(android.os.Process.myPid());
            else TerminalPanel.revokeHost(data.readString());
            return true;
        }
    };
    @Override public IBinder onBind(Intent intent){return peer;}
}
