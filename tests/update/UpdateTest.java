package com.ce.ide.update;

import java.lang.reflect.Method;
import java.net.URL;

public final class UpdateTest {
    public static void main(String[] args) throws Exception {
        String latest="26.51215.71";
        String[] previous={"26.51215.8","26.51215.9","26.51215.10","26.51215.11",
                "26.51215.12","26.51215.13","26.51215.14","26.51215.15","26.51215.16","26.51215.17","26.51215.18","26.51215.19","26.51215.20","26.51215.21","26.51215.22","26.51215.23","26.51215.24","26.51215.25","26.51215.26","26.51215.27","26.51215.28","26.51215.29","26.51215.30","26.51215.31","26.51215.32","26.51215.33","26.51215.34","26.51215.35","26.51215.36","26.51215.37","26.51215.38","26.51215.39","26.51215.40","26.51215.41","26.51215.42","26.51215.43","26.51215.44","26.51215.45","26.51215.46","26.51215.47","26.51215.48","26.51215.49","26.51215.50","26.51215.51","26.51215.52","26.51215.53","26.51215.54","26.51215.55","26.51215.56","26.51215.57","26.51215.58","26.51215.59","26.51215.60","26.51215.61","26.51215.62","26.51215.63","26.51215.64","26.51215.65","26.51215.66","26.51215.67","26.51215.68","26.51215.69","26.51215.70","26.51214.99"};
        for(String version:previous) {
            if(!AppUpdateManager.isRemoteNewer(version,latest)||AppUpdateManager.isRemoteNewer(latest,version))
                throw new AssertionError(version);
        }
        if(AppUpdateManager.isRemoteNewer(latest,latest))throw new AssertionError("equal");
        String repo="Sharl210/codex-android", upstream="Yhoanes/codex-android";
        String api="https://api.github.com/repos/"+repo+"/releases/latest";
        String asset="https://github.com/"+repo+"/releases/download/v"+latest+"/Codex-v"+latest+".apk";
        Method allow=AppUpdateManager.class.getDeclaredMethod("isAllowedOtaUrl",URL.class);
        allow.setAccessible(true);
        String[] good={api,asset,"https://release-assets.githubusercontent.com/a","https://objects.githubusercontent.com/b"};
        String[] bad={api.replace(repo,upstream),asset.replace(repo,upstream),asset.replace("https:","http:"),
                asset.replace(".com/",".com.invalid/"),asset.replace(".com/",".com:8080/"),
                asset.replace("//","//n@"),api+"?ref=main",asset+"#other",api.replace("/latest","/tags/v"+latest)};
        for(String url:good)if(!(boolean)allow.invoke(null,new URL(url)))throw new AssertionError(url);
        for(String url:bad)if((boolean)allow.invoke(null,new URL(url)))throw new AssertionError(url);
        System.out.println("PASS update source, "+(previous.length*2+1)+" version and "+(good.length+bad.length)+" URL checks");
    }
}
