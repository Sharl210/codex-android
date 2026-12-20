package com.ce.ide.ui.terminal;

import java.nio.charset.StandardCharsets;
import java.util.regex.Pattern;

final class PrivatePrompt {
    private static final Pattern control=Pattern.compile("\033\\[[0-?]*[ -/]*[@-~]");
    private static final Pattern secret=Pattern.compile("(?iu)(?:\\b(?:password|passphrase|otp|pin|verification code|one.time (?:code|password))\\b|密码|口令|验证码)[^\\n:：]{0,120}[:：]\\s*$");
    private byte[] tail=new byte[0];
    boolean matches(byte[] data){
        int take=Math.min(512,data.length);
        int before=Math.min(512-take,tail.length);
        byte[] suffix=new byte[before+take];
        System.arraycopy(tail,tail.length-before,suffix,0,before);
        System.arraycopy(data,data.length-take,suffix,before,take);
        tail=suffix;
        boolean match=secret.matcher(control.matcher(new String(tail,StandardCharsets.UTF_8)).replaceAll("")).find();
        if(match)tail=new byte[0];
        return match;
    }
}
