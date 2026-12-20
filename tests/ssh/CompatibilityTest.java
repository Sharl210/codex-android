package com.ce.ide.ssh;

public final class CompatibilityTest {
    public static void main(String[] args) {
        if(!Ssh.compatible(265121513L,265121512L)
            || !Ssh.compatible(265121513L,265121513L)
            || Ssh.compatible(265121513L,265121511L)
            || !Ssh.compatible(265121514L,265121512L)
            || !Ssh.compatible(265121514L,265121513L)
            || !Ssh.compatible(265121515L,265121512L)
            || !Ssh.compatible(265121515L,265121513L)
            || !Ssh.compatible(265121515L,265121514L)
            || Ssh.compatible(265121515L,265121511L)
            || Ssh.compatible(265121516L,265121512L)
            || Ssh.compatible(265121514L,265121511L)
            || !Ssh.compatible(17L,17L)) throw new AssertionError("SSH package pairing");
        System.out.println("PASS SSH companion patch compatibility");
    }
}
