package com.ce.ide.bridge;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

public final class ChromiumSetupTest {
    static void check(boolean result) {
        if (!result) throw new AssertionError();
    }

    public static void main(String[] args) throws Exception {
        Path dir = Files.createTempDirectory("ce-engine-");
        Path bin = Files.createDirectory(dir.resolve("bin"));
        Path engine = bin.resolve("chromium");
        var prefix = dir.toFile();
        try {
            var update = ChromiumSetup.command(prefix, prefix, prefix, true);
            var install = ChromiumSetup.command(prefix, prefix, prefix, false);
            String binary = bin.resolve("ce-box").toString();
            check(update.command().equals(List.of(binary, "pkg", "update")));
            check(install.command().equals(List.of(binary, "pkg", "install", "chromium")));
            check(!install.environment().containsKey("CE_TOOL_HOST_TOKEN"));
            var setup = new ChromiumSetup.Installation();
            check(setup.status(prefix).equals("missing"));
            setup.run(prefix,new ChromiumSetup.Packages(){
                public boolean update(){return false;}
                public boolean install(){throw new AssertionError();}
            });
            check(setup.status(prefix).equals("index-error"));
            setup.run(prefix,new ChromiumSetup.Packages(){
                public boolean update(){return true;}
                public boolean install() throws Exception{throw new java.io.IOException();}
            });
            check(setup.status(prefix).equals("install-error"));
            setup.run(prefix,new ChromiumSetup.Packages(){
                public boolean update(){return true;}
                public boolean install(){return true;}
            });
            check(setup.status(prefix).equals("incomplete"));
            var started = new CountDownLatch(1);
            var finish = new CountDownLatch(1);
            var count = new AtomicInteger();
            var packages = new ChromiumSetup.Packages(){
                public boolean update(){count.incrementAndGet();return true;}
                public boolean install() throws Exception{
                    Files.createFile(engine);
                    check(engine.toFile().setExecutable(true));
                    started.countDown();
                    return finish.await(3,TimeUnit.SECONDS);
                }
            };
            var thread = new Thread(()->setup.run(prefix,packages));
            thread.start();
            check(started.await(3,TimeUnit.SECONDS));
            check(setup.status(prefix).equals("installing"));
            setup.run(prefix,packages);
            finish.countDown();
            thread.join(3000);
            check(!thread.isAlive() && setup.status(prefix).equals("ready"));
            setup.run(prefix,packages);
            check(count.get()==1);
            Files.delete(engine);
            check(setup.status(prefix).equals("missing"));
            System.out.println("PASS Chromium setup: fixed args, errors, single flight, reuse and removal");
        } finally {
            Files.deleteIfExists(engine);
            Files.deleteIfExists(bin);
            Files.deleteIfExists(dir);
        }
    }
}
