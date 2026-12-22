package com.ce.ide.ssh;

import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import com.ce.ide.linux.LinuxService;
import java.nio.file.Path;
import java.util.UUID;
import org.json.JSONObject;

public final class Linux {
    private static final String LEGACY="com.ce.ide.linux";

    static Intent target(Context context){return new Intent(context,LinuxService.class);}

    public static JSONObject entry()throws Exception{
        return new JSONObject().put("id","linux").put("name","Linux 沙盒").put("identity","debian-13")
            .put("dir","/work").put("sandbox",true).put("installed",true);
    }

    public static boolean legacy(Context context){
        PackageManager pm=context.getPackageManager();
        return pm.checkSignatures(context.getPackageName(),LEGACY)==PackageManager.SIGNATURE_MATCH;
    }

    public static void copyWorkspace(Context context,Path dest)throws Exception{
        if(!legacy(context))throw new SecurityException();
        Intent old=new Intent().setClassName(LEGACY,LEGACY+".LinuxService");
        JSONObject req=new JSONObject().put("op","send").put("path","/work");
        try(Ssh.Stream stream=Ssh.Stream.connect(context,req,old)){
            if(stream.next()!=4)throw new java.io.IOException();
            TransferTar.receive(stream.in,dest,UUID.randomUUID().toString(),n->{});
        }
    }
}
