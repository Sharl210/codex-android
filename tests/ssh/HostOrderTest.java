package com.ce.ide.ssh;

import org.json.JSONArray;
import org.json.JSONObject;

public final class HostOrderTest {
    public static void main(String[] args)throws Exception{
        JSONArray ssh=new JSONArray();
        for(int count=0;count<=5;count++){
            JSONArray targets=Ssh.withSandbox(ssh);
            JSONObject first=targets.getJSONObject(0);
            if(targets.length()!=count+1 || ssh.length()!=count ||
                    !first.getBoolean("sandbox") || !"linux".equals(first.getString("id")))
                throw new AssertionError(targets);
            for(int i=0;i<count;i++)
                if(targets.getJSONObject(i+1)!=ssh.getJSONObject(i))throw new AssertionError(targets);
            ssh.put(new JSONObject().put("name","Builder").put("id","host-"+count));
        }
        System.out.println("PASS Linux precedes SSH and preserves host order and identity");
    }
}
