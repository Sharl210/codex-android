package com.ce.ide.ui;

import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.util.Log;

import java.io.File;
import java.io.IOException;
import java.nio.file.Files;
import java.io.RandomAccessFile;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.regex.Pattern;

import org.json.JSONObject;

/** The local CLI owns this database, including recovery and migrations. */
final class LocalThreads {
    private static final Pattern ID = Pattern.compile("[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}");
    private static final String QUERY =
            "SELECT id, substr(coalesce(nullif(trim(name),''),nullif(trim(title),''),first_user_message),1,140),"
            + " rollout_path, coalesce(nullif(recency_at_ms,0),updated_at_ms,updated_at*1000)"
            + " FROM threads WHERE archived=0 AND has_user_event=1 AND attached_thread_parent_id IS NULL"
            + " AND (agent_path IS NULL OR agent_path='/root') AND lower(source) NOT LIKE '%subagent%'"
            + " AND coalesce(thread_source,'') <> 'side_chat'"
            + " ORDER BY recency_at_ms DESC,id DESC";

    static final class Row {
        final String id, title;
        final long activity;
        private final String file;

        Row(Cursor c) {
            id = c.getString(0);
            title = c.getString(1).replaceAll("\\s+", " ").trim();
            file = c.getString(2);
            activity = c.getLong(3);
        }
    }

    private static boolean hasValue(JSONObject obj, String key) {
        return obj != null && obj.opt(key) instanceof String && !obj.optString(key).trim().isEmpty();
    }

    private static boolean signedIn(File dir) {
        File auth = new File(dir, "auth.json");
        if (!auth.isFile()) return false;
        try {
            JSONObject state = new JSONObject(new String(Files.readAllBytes(auth.toPath()), StandardCharsets.UTF_8));
            JSONObject tokens = state.optJSONObject("tokens");
            return hasValue(state, "OPENAI_API_KEY") || hasValue(tokens, "access_token")
                    || hasValue(tokens, "refresh_token") || hasValue(tokens, "id_token");
        } catch (IOException | org.json.JSONException e) {
            return false;
        }
    }

    static List<Row> read(File dir, boolean all) {
        File db = new File(dir, "state_5.sqlite");
        List<Row> rows = new ArrayList<>();
        if (!db.isFile() || !signedIn(dir)) return rows;
        int flags = SQLiteDatabase.OPEN_READONLY | SQLiteDatabase.NO_LOCALIZED_COLLATORS;
        try (SQLiteDatabase connection = SQLiteDatabase.openDatabase(db.getPath(), null, flags,
                ignored -> Log.w("RecentHome", "Local index unavailable"));
             Cursor c = connection.rawQuery(QUERY + (all ? "" : " LIMIT 3"), null)) {
            while (c.moveToNext() && !Thread.currentThread().isInterrupted()) {
                if (c.isNull(0) || c.isNull(1) || c.isNull(2) || !ID.matcher(c.getString(0)).matches()) continue;
                Row row = new Row(c);
                if (!row.title.isEmpty()) rows.add(row);
            }
        } catch (RuntimeException e) {
            Log.w("RecentHome", "Index read failed: " + e.getClass().getSimpleName());
            rows.clear();
        }
        return rows;
    }

    // Only display conversation text from the active local rollout tree.
    static List<String> preview(File dir, Row row) {
        List<String> messages = new ArrayList<>();
        try {
            File base = new File(dir, "sessions");
            File file = new File(row.file).getCanonicalFile();
            if (!file.getPath().startsWith(base.getCanonicalPath() + File.separator)
                    || !file.getName().endsWith("-" + row.id + ".jsonl") || !file.isFile()) return messages;
            try (RandomAccessFile reader = new RandomAccessFile(file, "r")) {
                long size = reader.length();
                int length = (int)Math.min(size, 128 * 1024);
                reader.seek(size - length);
                byte[] tail = new byte[length];
                reader.readFully(tail);
                String[] lines = new String(tail, StandardCharsets.UTF_8).split("\n");
                for (int i = size > length ? 1 : 0; i < lines.length; i++) {
                    if (Thread.currentThread().isInterrupted()) break;
                    if (!lines[i].contains("\"event_msg\"")) continue;
                    try {
                        JSONObject event = new JSONObject(lines[i]);
                        if (!"event_msg".equals(event.optString("type"))) continue;
                        JSONObject payload = event.getJSONObject("payload");
                        String type = payload.optString("type");
                        if (!"user_message".equals(type) && !"agent_message".equals(type)) continue;
                        String text = payload.optString("message", "").trim();
                        if (!text.isEmpty()) messages.add(("user_message".equals(type) ? "1" : "0") + text);
                    } catch (org.json.JSONException ignored) {
                        // A live rollout may have an unfinished last line.
                    }
                }
            }
        } catch (IOException | SecurityException e) {
            Log.i("RecentHome", "Preview unavailable");
        }
        return messages;
    }
}
