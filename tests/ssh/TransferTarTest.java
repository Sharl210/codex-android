package com.ce.ide.ssh;
import java.io.*;
import java.nio.file.*;
import java.util.*;

public final class TransferTarTest {
    interface Action {void run()throws Exception;}
    static void rejects(Action test)throws Exception{
        try{test.run();throw new AssertionError("Unexpected success");}catch(IOException ok){}
    }
    static void check(boolean value){if(!value)throw new AssertionError();}
    static final String ID=UUID.randomUUID().toString();
    static byte[] encode(Path source)throws Exception{
        ByteArrayOutputStream buf=new ByteArrayOutputStream();
        TransferTar.send(source,new DataOutputStream(buf),n->{});
        return buf.toByteArray();
    }
    static DataInputStream input(byte[] src){return new DataInputStream(new ByteArrayInputStream(src));}
    public static void main(String[] args)throws Exception{
        Path temp=Files.createTempDirectory("ce-transfer-").toRealPath();
        try{
            Path src=Files.createDirectory(temp.resolve("src"));
            Path dir=Files.createDirectory(src.resolve("目录"));
            Files.createDirectory(dir.resolve("空"));
            String name="文".repeat(42)+".bin";
            byte[] data=new byte[512*1024+1];
            new Random(2).nextBytes(data);
            Path file=Files.write(dir.resolve(name),data);
            byte[] stream=encode(src);
            Path dst=temp.resolve("out"),part=TransferTar.temporary(dst,ID);
            for(String invalid:new String[]{"../out","a//b","/file","dir/./file","a\\b","x\nz",""})
                rejects(()->TransferTar.check(invalid));
            for(String invalid:new String[]{".env.production",".git",".ssh","auth.json"})
                rejects(()->FileStore.projectName(invalid));
            rejects(()->TransferTar.receive(input(stream),dst,ID,n->{if(n>0)throw new InterruptedIOException();}));
            check(!Files.exists(dst)&&!Files.exists(part));
            rejects(()->TransferTar.receive(input(stream),dst,ID,n->{},path->{},()->{throw new InterruptedIOException();}));
            check(!Files.exists(dst)&&!Files.exists(part));
            rejects(()->TransferTar.receive(input(Arrays.copyOf(stream,stream.length-2)),dst,ID,n->{}));
            byte[] broken=stream.clone();broken[1]^=1;
            rejects(()->TransferTar.receive(input(broken),dst,ID,n->{}));
            check(!Files.exists(dst)&&!Files.exists(part));
            Files.createDirectory(part);Files.write(part.resolve("aborted"),data);
            TransferTar.receive(input(stream),dst,ID,n->{});
            check(Files.isDirectory(dst.resolve("目录/空"))&&!Files.exists(part));
            check(Arrays.equals(data,Files.readAllBytes(dst.resolve("目录").resolve(name))));
            rejects(()->TransferTar.receive(input(stream),dst,ID,n->{}));
            check(Arrays.equals(data,Files.readAllBytes(file)));
            byte[] single=encode(file);
            check(single.length==data.length+13);
            TransferTar.receive(input(single),temp.resolve("one"),ID,n->{});
            check(Arrays.equals(data,Files.readAllBytes(temp.resolve("one"))));
            long[] count={0};TransferTar.clean(dst,n->count[0]+=n);
            check(count[0]==4&&!Files.exists(dst));
            System.out.println("PASS raw file, GNU long path, empty directory, stream corruption, abort, no clobber, cleanup");
        }finally{TransferTar.clean(temp);}
    }
}
