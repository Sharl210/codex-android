package com.ce.ide.core;

import java.io.IOException;
import java.nio.file.*;
import java.util.Arrays;
import java.util.Comparator;
import org.json.JSONObject;

public final class DeviceReaderTest {
    private static void check(boolean value) {
        if(!value)throw new AssertionError();
    }
    private static JSONObject request(String action,Path file)throws Exception {
        return new JSONObject().put("action",action).put("path",file.toString());
    }
    private static JSONObject read(String action,Path file)throws Exception {
        ProcessBuilder process=new ProcessBuilder("java","-cp",System.getProperty("java.class.path"),DeviceReader.class.getName());
        return new JSONObject(DeviceReader.exchange(process,request(action,file)));
    }
    public static void main(String[] args)throws Exception {
        Path dir=Files.createTempDirectory("ce-device-read-").toRealPath();
        try {
            Path report=dir.resolve("中文 ' test #1.txt");
            Files.writeString(report,"first\n第二行");
            check(read("stat",report).getString("path").equals(report.toString().substring(1)));
            JSONObject preview=read("file",report);
            check(preview.getString("text").equals("first\n第二行")&&!preview.has("revision"));
            Path link=Files.createSymbolicLink(dir.resolve("link"),report);
            check(read("file",link).has("error"));
            JSONObject list=read("files",dir);
            check(list.getJSONArray("entries").length()==1);
            check(list.getJSONArray("entries").getJSONObject(0).getString("name").equals(report.getFileName().toString()));
            byte[] large=new byte[140000];
            Arrays.fill(large,(byte)'X');
            Files.write(report,large);
            preview=read("file",report);
            check(preview.getBoolean("truncated")&&preview.getString("text").length()==128*1024);
            Files.write(report,new byte[]{(byte)137,80,78,71,13,10,26,10,0,0,0,0});
            check(read("file",report).getString("imageData").startsWith("data:image/png;base64,iVBOR"));
            check(read("file",dir.resolve("missing")).has("error"));
            for(String action:new String[]{"save","delete","rename","upload","mkdir"}){
                try{DeviceReader.validate(request(action,report));throw new AssertionError();}
                catch(IOException expected){}
            }
            for(String path:new String[]{"relative","/proc","/dev/null","/sys/path","/a/../b","/a/.ssh/key","/a/auth.json"}){
                try{DeviceReader.validate(request("stat",Paths.get(path)));throw new AssertionError();}
                catch(IOException expected){}
            }
            check(Files.size(report)==12);
            System.out.println("PASS device read child: Unicode, list, text, image, truncation, missing, symlinks and write rejection");
        } finally {
            try(java.util.stream.Stream<Path> files=Files.walk(dir)){
                for(Path path:files.sorted(Comparator.reverseOrder()).toArray(Path[]::new))Files.deleteIfExists(path);
            }
        }
    }
}
