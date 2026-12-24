package com.ce.ide.ui;

import android.webkit.WebChromeClient.FileChooserParams;

public final class PhotoRequestTest {
    public static void main(String[] args) {
        String[] images = {"image/*"};
        if (!PhotoRequest.matches(images, false, FileChooserParams.MODE_OPEN)
                || !PhotoRequest.matches(images, false, FileChooserParams.MODE_OPEN_MULTIPLE)
                || PhotoRequest.matches(images, true, FileChooserParams.MODE_OPEN)
                || PhotoRequest.matches(images, false, FileChooserParams.MODE_SAVE)) {
            throw new AssertionError("Photo request routing");
        }
        for (String[] other : new String[][]{null, {}, {null}, {""}, {"*/*"}, {"image/png"},
                {"image/*", "application/pdf"}, {"video/*"}}) {
            if (PhotoRequest.matches(other, false, FileChooserParams.MODE_OPEN)) {
                throw new AssertionError("Unexpected gallery request");
            }
        }
        System.out.println("Photo request routing verified");
    }
}
