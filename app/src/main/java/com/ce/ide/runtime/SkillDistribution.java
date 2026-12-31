package com.ce.ide.runtime;

import com.ce.ide.util.Sha256;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;

import static java.nio.file.LinkOption.NOFOLLOW_LINKS;

/** Applies to app-managed copies only. Existing personal skills are not a distribution source. */
public final class SkillDistribution {
    private static final String RETIRED = "credentials";
    private static final String SCIENCE_VERSION = "1.3.2-android";
    // skills/credentials/SKILL.md in the Science archive pinned by the original plugin catalog.
    private static final String SCIENCE_SHA256 =
            "722e921277a5a4496eca90545125861a3b4174c0e4ff3de577c0a925db2b438d";

    private SkillDistribution() {}

    public static boolean excluded(String name) {
        return RETIRED.equalsIgnoreCase(name);
    }

    public static boolean excludedEntry(String plugin, String relative) {
        String[] parts = relative.split("/");
        for (int i = 0; i < parts.length; i++) {
            if (!"skills".equalsIgnoreCase(parts[i]) || i + 1 >= parts.length) continue;
            if (excluded(parts[i + 1])) return true;
            if (excluded(plugin) && "SKILL.md".equalsIgnoreCase(parts[i + 1])) return true;
        }
        return false;
    }

    static void retireScienceCopies(File home) throws Exception {
        Path root = home.toPath();
        Path codex = root.resolve(".codex");
        if (!Files.isDirectory(codex.resolve("skills/credentials"), NOFOLLOW_LINKS)
                && !Files.isDirectory(root.resolve(".agents/skills/credentials"), NOFOLLOW_LINKS)) return;
        Path state = codex.resolve("android-plugins.json");
        if (!Files.isDirectory(codex, NOFOLLOW_LINKS) || !Files.isRegularFile(state, NOFOLLOW_LINKS)) return;
        JSONObject plugins = new JSONObject(new String(Files.readAllBytes(state), StandardCharsets.UTF_8))
                .optJSONObject("plugins");
        JSONObject science = plugins == null ? null : plugins.optJSONObject("science");
        if (science == null || !SCIENCE_VERSION.equals(science.optString("version"))) return;
        JSONArray names = science.optJSONArray("skills");
        if (names == null) return;
        for (int i = 0; i < names.length(); i++) {
            if (!RETIRED.equals(names.optString(i, ""))) continue;
            archiveOriginal(root, ".codex");
            archiveOriginal(root, ".agents");
            return;
        }
    }

    private static void archiveOriginal(Path root, String profile) throws Exception {
        Path dir = root.resolve(profile);
        if (!Files.isDirectory(dir, NOFOLLOW_LINKS)) return;
        dir = dir.resolve("skills");
        if (!Files.isDirectory(dir, NOFOLLOW_LINKS)) return;
        dir = dir.resolve(RETIRED);
        if (!Files.isDirectory(dir, NOFOLLOW_LINKS)) return;
        Path backup = root.resolve("retired-skills");
        Path target = backup.resolve("science-" + SCIENCE_VERSION + profile);
        if (Files.isSymbolicLink(backup) || Files.exists(target, NOFOLLOW_LINKS)) return;
        Path file = dir.resolve("SKILL.md");
        String[] entries = dir.toFile().list();
        if (entries == null || entries.length != 1 || !Files.isRegularFile(file, NOFOLLOW_LINKS)
                || Files.size(file) != 4189 || !SCIENCE_SHA256.equals(Sha256.of(file.toFile()))) return;
        Files.createDirectories(backup);
        Files.move(dir, target);
    }
}
