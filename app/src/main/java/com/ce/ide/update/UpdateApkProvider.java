package com.ce.ide.update;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;

import java.io.File;
import java.io.FileNotFoundException;

/**
 * Minimal read-only ContentProvider that exposes the staged OTA update APK
 * inside cacheDir/ota_updates/update.apk to Android's system PackageInstaller
 * via content://&lt;package&gt;.updateprovider/update.apk without AndroidX.
 */
public final class UpdateApkProvider extends ContentProvider {

    private static final java.util.Map<Uri, ParcelFileDescriptor> previews = new java.util.concurrent.ConcurrentHashMap<>();

    public static Uri preview(Context context, File file) throws java.io.IOException {
        Uri uri = buildUpdateUri(context).buildUpon().path("/preview")
                .appendPath(java.util.UUID.randomUUID().toString()).appendPath(file.getName()).build();
        ParcelFileDescriptor fd = ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY);
        android.system.StructStat stat;
        try {
            stat = android.system.Os.fstat(fd.getFileDescriptor());
            if (!android.system.OsConstants.S_ISREG(stat.st_mode) || stat.st_nlink > 1 ||
                    !android.system.Os.readlink("/proc/self/fd/" + fd.getFd()).equals(file.getPath())) {
                fd.close();
                throw new java.io.IOException();
            }
        } catch (android.system.ErrnoException error) {
            fd.close();
            throw new java.io.IOException(error);
        }
        previews.put(uri, fd);
        new android.os.Handler(android.os.Looper.getMainLooper()).postDelayed(() -> {
            previews.remove(uri);
            context.getApplicationContext().revokeUriPermission(uri, android.content.Intent.FLAG_GRANT_READ_URI_PERMISSION);
            try { fd.close(); } catch (java.io.IOException ignored) {}
        }, 300000);
        return uri;
    }

    private static final String MIME_APK = "application/vnd.android.package-archive";

    public static Uri buildUpdateUri(Context context) {
        return Uri.parse("content://" + context.getPackageName() + ".updateprovider/update.apk");
    }

    @Override
    public boolean onCreate() {
        return true;
    }

    @Override
    public String getType(Uri uri) {
        if (previews.containsKey(uri)) {
            if(uri.getLastPathSegment()!=null&&uri.getLastPathSegment().endsWith(".apk"))return MIME_APK;
            String type = java.net.URLConnection.guessContentTypeFromName(uri.getLastPathSegment());
            return type == null ? "*/*" : type;
        }
        return MIME_APK;
    }

    @Override
    public Cursor query(Uri uri, String[] projection, String selection,
                        String[] selectionArgs, String sortOrder) {
        Context ctx = getContext();
        if (ctx == null) {
            return null;
        }
        File apk = AppUpdateManager.getStagedApkFile(ctx);
        ParcelFileDescriptor preview = previews.get(uri);
        if (preview == null && !buildUpdateUri(ctx).equals(uri)) return null;
        String[] cols = projection != null && projection.length > 0
                ? projection
                : new String[]{OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE};
        MatrixCursor cursor = new MatrixCursor(cols, 1);
        Object[] row = new Object[cols.length];
        for (int i = 0; i < cols.length; i++) {
            String col = cols[i];
            if (OpenableColumns.DISPLAY_NAME.equals(col)) {
                row[i] = preview == null ? apk.getName() : uri.getLastPathSegment();
            } else if (OpenableColumns.SIZE.equals(col)) {
                row[i] = preview != null ? preview.getStatSize() : apk.isFile() ? apk.length() : 0L;
            } else {
                row[i] = null;
            }
        }
        cursor.addRow(row);
        return cursor;
    }

    @Override
    public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        if (mode != null && !"r".equals(mode)) {
            throw new SecurityException("UpdateApkProvider is read-only");
        }
        Context ctx = getContext();
        if (ctx == null) {
            throw new FileNotFoundException("No context");
        }
        File apk = AppUpdateManager.getStagedApkFile(ctx);
        ParcelFileDescriptor preview = previews.get(uri);
        if (preview != null) return ParcelFileDescriptor.open(new File("/proc/self/fd/" + preview.getFd()), ParcelFileDescriptor.MODE_READ_ONLY);
        if (!buildUpdateUri(ctx).equals(uri)) throw new FileNotFoundException();
        if (!apk.isFile() || apk.length() <= 0L) {
            throw new FileNotFoundException("Staged update APK not found");
        }
        return ParcelFileDescriptor.open(apk, ParcelFileDescriptor.MODE_READ_ONLY);
    }

    @Override
    public Uri insert(Uri uri, ContentValues values) {
        throw new UnsupportedOperationException("Read-only provider");
    }

    @Override
    public int delete(Uri uri, String selection, String[] selectionArgs) {
        throw new UnsupportedOperationException("Read-only provider");
    }

    @Override
    public int update(Uri uri, ContentValues values, String selection, String[] selectionArgs) {
        throw new UnsupportedOperationException("Read-only provider");
    }
}
