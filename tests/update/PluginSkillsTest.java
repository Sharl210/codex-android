package com.ce.ide.bridge;

import org.json.JSONArray;

import java.nio.file.Files;
import java.nio.file.Path;

public final class PluginSkillsTest {
    public static void main(String[] args) throws Exception {
        Path home = Files.createTempDirectory("ce-plugin-skills");
        Path plugin = Files.createDirectories(home.resolve("science/skills"));
        Path codex = home.resolve(".codex/skills");
        Path agents = home.resolve(".agents/skills");
        for (String name : new String[]{"credentials", "other"}) {
            Files.writeString(Files.createDirectory(plugin.resolve(name)).resolve("SKILL.md"), name);
        }
        Files.writeString(plugin.resolve("SKILL.md"), "multi");
        Path personal = Files.createDirectories(codex.resolve("credentials")).resolve("SKILL.md");
        Files.writeString(personal, "mine");
        for (int i = 0; i < 2; i++) {
            JSONArray names = EngineBridge.syncPluginSkills("science", plugin.toFile(), codex.toFile(), agents.toFile());
            if (!names.toString().equals("[\"science\",\"other\"]")) throw new AssertionError(names);
            for (Path dest : new Path[]{codex,agents}) {
                if (!Files.exists(dest.resolve("other/SKILL.md")) || Files.exists(dest.resolve("science/credentials")))
                    throw new AssertionError("nested copy");
            }
            EngineBridge.removePluginSkills(names.put("credentials"), codex.toFile(), agents.toFile());
            if (!Files.readString(personal).equals("mine") || Files.exists(agents.resolve("credentials"))
                    || Files.exists(agents.resolve("other"))) throw new AssertionError("disable");
        }
        System.out.println("PASS plugin re-enable and legacy uninstall preserve personal skills");
    }
}
