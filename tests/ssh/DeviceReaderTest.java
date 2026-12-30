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
    private static DeviceReader.Preview take(JSONObject meta)throws Exception{
        String url=meta.getString("stream");
        DeviceReader.Preview body=DeviceReader.take(url);
        check(body!=null&&body.length==meta.getLong("size")&&DeviceReader.take(url)==null);
        return body;
    }
    public static void main(String[] args)throws Exception {
        Path dir=Files.createTempDirectory("ce-device-read-").toRealPath();
        try {
            Path report=dir.resolve("中文 ' test #1.txt");
            Files.writeString(report,"first\n第二行");
            check(read("stat",report).getString("path").equals(report.toString().substring(1)));
            JSONObject preview=read("file",report);
            try(DeviceReader.Preview stream=take(preview)){
                check(new String(stream.readAllBytes(),"UTF-8").equals("first\n第二行")&&!preview.has("revision"));
            }
            Path link=Files.createSymbolicLink(dir.resolve("link"),report);
            check(read("file",link).has("error"));
            JSONObject list=read("files",dir);
            check(list.getJSONArray("entries").length()==1);
            check(list.getJSONArray("entries").getJSONObject(0).getString("name").equals(report.getFileName().toString()));
            Path downloads=Files.createDirectory(dir.resolve("Download"));
            for(int i=0;i<2100;i++)Files.createFile(downloads.resolve("item"+i));
            Files.createFile(downloads.resolve("示例_4.2.1.apk"));
            JSONObject complete=read("files",downloads);
            check(!complete.getBoolean("truncated")&&complete.getJSONArray("entries").length()==2101);
            check(complete.toString().contains("示例_4.2.1.apk"));
            byte[] large=new byte[50*1024*1024];
            Arrays.fill(large,(byte)'X');
            large[large.length-1]='Z';
            Files.write(report,large);
            preview=read("file",report);
            check(!preview.getBoolean("truncated"));
            try(DeviceReader.Preview stream=take(preview)){
                check(Arrays.equals(large,stream.readAllBytes()));
            }
            Files.write(report,new byte[1],StandardOpenOption.APPEND);
            JSONObject over=read("file",report);
            check(over.getString("tooLarge").equals("text")&&!over.has("stream"));
            int width=6000,height=5825, length=100*1024*1024;
            byte[] header=java.nio.ByteBuffer.allocate(54).order(java.nio.ByteOrder.LITTLE_ENDIAN)
                .putShort((short)0x4d42).putInt(length).putInt(0).putInt(54).putInt(40)
                .putInt(width).putInt(height).putShort((short)1).putShort((short)24).array();
            try(java.io.OutputStream out=Files.newOutputStream(report)){
                out.write(header);
                for(int remaining=length-54;remaining>0;remaining-=large.length)
                    out.write(large,0,Math.min(large.length,remaining));
            }
            long start=System.nanoTime();
            preview=read("file",report);
            check(preview.getString("image").equals("image/bmp"));
            try(DeviceReader.Preview stream=take(preview)){
                check(Arrays.equals(header,stream.readNBytes(54)));
                check(stream.transferTo(java.io.OutputStream.nullOutputStream())==length-54);
            }
            System.out.println("Streamed "+length+" bytes in "+(System.nanoTime()-start)/1000000+" ms");
            Files.write(report,new byte[1],StandardOpenOption.APPEND);
            over=read("file",report);
            check(over.getString("tooLarge").equals("image")&&!over.has("stream"));
            check(read("file",dir.resolve("missing")).has("error"));
            for(String action:new String[]{"save","delete","rename","upload","mkdir"}){
                try{DeviceReader.validate(request(action,report));throw new AssertionError();}
                catch(IOException expected){}
            }
            for(String path:new String[]{"relative","/proc","/dev/null","/sys/path","/a/../b","/a/.ssh/key","/a/auth.json"}){
                try{DeviceReader.validate(request("stat",Paths.get(path)));throw new AssertionError();}
                catch(IOException expected){}
            }
            check(Files.size(report)==length+1);
            System.out.println("PASS device read child: Unicode, list, 50 MiB text, 100 MiB image, both +1 rejected, single-use, missing, symlinks and write rejection");
        } finally {
            try(java.util.stream.Stream<Path> files=Files.walk(dir)){
                for(Path path:files.sorted(Comparator.reverseOrder()).toArray(Path[]::new))Files.deleteIfExists(path);
            }
        }
    }
}
