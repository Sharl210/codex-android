package com.ce.ide.bridge;

import java.nio.file.Files;
import java.nio.file.Path;
import org.json.JSONObject;

public final class ChromiumPanelTest {
    public static void main(String[] args) throws Exception {
        var catalog = new JSONObject(Files.readString(Path.of("web/__ce_plugins_catalog.json"))).getJSONArray("plugins");
        if (catalog.length()==0) throw new AssertionError("Missing other plugins");
        for(int i=0;i<catalog.length();i++)
            if(PluginRelease.BROWSER.equals(catalog.getJSONObject(i).getString("id")))throw new AssertionError("Legacy browser");
        String manifest=Files.readString(Path.of("app/src/main/AndroidManifest.xml"));
        if(!manifest.contains("ContentShellApplication")||!manifest.contains("SandboxedProcessService0"))
            throw new AssertionError("Missing embedded browser");
    }
}
