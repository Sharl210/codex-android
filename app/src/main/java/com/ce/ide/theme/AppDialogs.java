package com.ce.ide.theme;

import android.app.Activity;
import android.app.AlertDialog;

public final class AppDialogs {
    private AppDialogs() {}

    public static AlertDialog.Builder builder(Activity host) {
        boolean dark = ThemeResolver.isDark(ThemePrefs.load(host), host);
        return new AlertDialog.Builder(host, dark ? com.ce.ide.R.style.CeDialogDark
                : com.ce.ide.R.style.CeDialogLight);
    }
}
