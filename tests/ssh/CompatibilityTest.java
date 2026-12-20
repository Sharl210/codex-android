package com.ce.ide.ssh;
import java.nio.file.*;
import java.util.*;
import java.io.*;
import java.util.zip.*;

public final class CompatibilityTest {
    public static void main(String[] args)throws Exception {
        Path root=Files.createTempDirectory("ce-file-test").toRealPath();
        FileStore store=new FileStore(root,null,n->{});
        store.create("/test",true);
        store.create("/test/空",true);
        byte[] bytes={0,-1,12,7};
        store.put("/test/data",new ByteArrayInputStream(bytes),4);
        try{store.put("/test/data",new ByteArrayInputStream(bytes),4);throw new AssertionError();}catch(FileAlreadyExistsException ok){}
        try{new FileStore(root,null,n->{throw new InterruptedIOException();}).put("/cancel",new ByteArrayInputStream(bytes),4);
            throw new AssertionError();}catch(InterruptedIOException ok){}
        if(Files.exists(root.resolve("cancel")))throw new AssertionError();
        for(String p:new String[]{"/../a","/","/.ssh/x","/test/./a"}){
            try{store.create(p,false);throw new AssertionError();}catch(IOException ok){}
        }
        List<FileStore.Entry> items=store.scan("/test",true);
        ByteArrayOutputStream data=new ByteArrayOutputStream();
        try(ZipOutputStream zip=new ZipOutputStream(data)){store.zip(items,zip,n->{});}
        int count=0;
        try(ZipInputStream input=new ZipInputStream(new ByteArrayInputStream(data.toByteArray()))){
            for(ZipEntry entry;(entry=input.getNextEntry())!=null;){
                count++;
                if(!entry.isDirectory()&&!Arrays.equals(input.readAllBytes(),bytes))throw new AssertionError();
            }
        }
        if(count!=3)throw new AssertionError();
        Collections.reverse(items);
        for(FileStore.Entry e:items)store.remove(e.path,e.folder);
        Files.delete(root);
        System.out.println("PASS integrated file store, binary ZIP, empty directory, cancellation, path guard");
    }
}
