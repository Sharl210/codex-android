package com.ce.ide.bridge;

import java.nio.file.Files;
import java.nio.file.Path;
import javax.xml.parsers.DocumentBuilderFactory;
import org.w3c.dom.Element;
import org.json.JSONObject;

public final class ChromiumPanelTest {
    private static Element namedChild(Element parent, String tag, String name) {
        var nodes = parent.getChildNodes();
        for (int i = 0; i < nodes.getLength(); i++) {
            if (nodes.item(i) instanceof Element child && tag.equals(child.getTagName())
                    && name.equals(child.getAttribute("android:name"))) return child;
        }
        throw new AssertionError("Missing " + tag + ": " + name);
    }

    public static void main(String[] args) throws Exception {
        var catalog = new JSONObject(Files.readString(Path.of("web/__ce_plugins_catalog.json"))).getJSONArray("plugins");
        if (catalog.length()==0) throw new AssertionError("Missing other plugins");
        for(int i=0;i<catalog.length();i++)
            if(PluginRelease.BROWSER.equals(catalog.getJSONObject(i).getString("id")))throw new AssertionError("Legacy browser");
        var manifest = DocumentBuilderFactory.newInstance().newDocumentBuilder()
                .parse(Path.of("app/src/main/AndroidManifest.xml").toFile());
        var app = (Element) manifest.getElementsByTagName("application").item(0);
        String library = "libcontent_shell_content_view.so";
        if (!"org.chromium.content_shell_apk.ContentShellApplication".equals(app.getAttribute("android:name"))
                || !"org.chromium.content_public.app.ZygotePreload".equals(app.getAttribute("android:zygotePreloadName"))
                || !library.equals(app.getAttribute("android:zygotePreloadNativeLib")))
            throw new AssertionError("Missing Chromium application or preload");
        for (int i = 0; i < 2; i++) {
            for (String prefix : new String[]{"", "NativeOnly"}) {
                String name = "org.chromium.content.app." + prefix + "SandboxedProcessService" + i;
                Element service = namedChild(app, "service", name);
                if (!(":sandboxed_process" + i).equals(service.getAttribute("android:process"))
                        || !"false".equals(service.getAttribute("android:exported"))
                        || !"true".equals(service.getAttribute("android:isolatedProcess"))
                        || (i == 0) != Boolean.parseBoolean(service.getAttribute("android:useAppZygote")))
                    throw new AssertionError(name);
                if (prefix.isEmpty()) continue;
                String property = "android.app.PROPERTY_NATIVE_SERVICE_";
                Element lib = namedChild(service, "property", property + "LIBRARY_NAME");
                Element entry = namedChild(service, "property", property + "FUNCTION_NAME");
                if (!"true".equals(service.getAttribute("android:nativeService"))
                        || !library.equals(lib.getAttribute("android:value"))
                        || !"NativeChildProcessService_onCreate".equals(entry.getAttribute("android:value")))
                    throw new AssertionError("Missing native entry point for " + name);
            }
        }
    }
}
