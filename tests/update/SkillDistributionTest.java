package com.ce.ide.runtime;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Arrays;
import java.util.zip.ZipFile;

public final class SkillDistributionTest {
    private static final String STATE = "{\"plugins\":{\"science\":{\"version\":\"1.3.2-android\","
            + "\"skills\":[\"other\",\"credentials\"]}}}";

    private static void check(boolean ok, String message) {
        if (!ok) throw new AssertionError(message);
    }

    private static Path install(Path root, String profile, byte[] bytes) throws Exception {
        Path dir = Files.createDirectories(root.resolve(profile + "/skills/credentials"));
        return Files.write(dir.resolve("SKILL.md"), bytes);
    }

    public static void main(String[] args) throws Exception {
        check(SkillDistribution.excludedEntry("science", "skills/credentials/SKILL.md"), "plugin entry");
        check(SkillDistribution.excludedEntry("science", "skills/Credentials/template"), "case");
        check(SkillDistribution.excludedEntry("credentials", "skills/SKILL.md"), "single skill plugin");
        check(!SkillDistribution.excludedEntry("science", "skills/other/credentials.json"), "ordinary data");
        check(!SkillDistribution.excludedEntry("science", "skills/credentials-helper/SKILL.md"), "similar name");
        Path root = Files.createTempDirectory("ce-skills");
        Path state = root.resolve(".codex/android-plugins.json");
        Path own = install(root, ".codex", new byte[4189]);
        Files.writeString(state, STATE);
        SkillDistribution.retireScienceCopies(root.toFile());
        check(Files.exists(own), "same length, different digest");
        Path runtime = root.resolve("runtime/bundled-skills");
        Files.createDirectories(runtime.resolve("credentials"));
        Files.createDirectories(runtime.resolve("pdf"));
        Files.writeString(runtime.resolve("credentials/SKILL.md"), "old");
        Files.writeString(runtime.resolve("pdf/SKILL.md"), "allowed");
        Path dest = root.resolve(".agents/skills");
        OnboardingSeeder.seedBundledSkills(root.toFile(), dest.toFile());
        check(!Files.exists(dest.resolve("credentials")), "seed restored retired skill");
        check(Files.exists(dest.resolve("pdf/SKILL.md")), "unrelated seed missing");
        System.out.println("PASS onboarding, plugin entry filter and modified skill");
        String archive = System.getenv("CE_LEGACY_SCIENCE_ZIP");
        if (archive == null) return;
        byte[] original;
        try (ZipFile zip = new ZipFile(archive)) {
            original = zip.getInputStream(zip.getEntry("skills/credentials/SKILL.md")).readAllBytes();
        }
        install(root, ".codex", original);
        Path second = install(root, ".agents", original);
        Files.delete(state);
        SkillDistribution.retireScienceCopies(root.toFile());
        check(Files.exists(own) && Files.exists(second), "missing record");
        for (String invalid : new String[]{STATE.replace("science","other"),STATE.replace("1.3.2","1.3.3"),
                STATE.replace("credentials","other")}) {
            Files.writeString(state, invalid);
            SkillDistribution.retireScienceCopies(root.toFile());
            check(Files.exists(own) && Files.exists(second), "unrelated record");
        }
        Files.writeString(state, STATE);
        Path extra = Files.writeString(own.resolveSibling("custom"), "mine");
        Path external = Files.move(second,root.resolve("external"));
        Files.createSymbolicLink(second, external);
        SkillDistribution.retireScienceCopies(root.toFile());
        check(Files.isSymbolicLink(second) && Files.exists(extra), "symlink or extra data changed");
        Files.delete(second);
        Files.move(external,second);
        Files.delete(extra);
        SkillDistribution.retireScienceCopies(root.toFile());
        SkillDistribution.retireScienceCopies(root.toFile());
        for (String profile : new String[]{".codex",".agents"}) {
            Path archived = root.resolve("retired-skills/science-1.3.2-android" + profile + "/SKILL.md");
            check(Arrays.equals(original, Files.readAllBytes(archived)), "backup mismatch");
            check(!Files.exists(root.resolve(profile+"/skills/credentials")), "still active");
            install(root, profile, original);
            SkillDistribution.retireScienceCopies(root.toFile());
            check(Files.exists(root.resolve(profile+"/skills/credentials")), "overwrote existing backup");
        }
        System.out.println("PASS original Science archive: both profiles, ownership, extra files, symlinks, repeated launch and recovery");
    }
}
