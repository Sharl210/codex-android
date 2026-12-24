package com.ce.ide.ui;

import android.webkit.WebChromeClient.FileChooserParams;

final class PhotoRequest {
    private PhotoRequest() {}

    static boolean matches(String[] types, boolean capture, int mode) {
        return !capture && (mode == FileChooserParams.MODE_OPEN || mode == FileChooserParams.MODE_OPEN_MULTIPLE)
                && types != null && types.length == 1 && types[0] != null
                && "image/*".equalsIgnoreCase(types[0].trim());
    }
}
