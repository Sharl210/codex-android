"""Embed the pinned Chromium Content API without its test APK entry points."""
import hashlib, re, struct, subprocess, sys, zipfile, zlib
from pathlib import Path

URL = 'https://storage.googleapis.com/chromium-browser-snapshots/Android_Arm64/1778977/chrome-android.zip'
SHA = '2e3a070679f3c8ac22c405397dd62a5ba815230574542c3365baab6a10da30ff'
X64 = 'cca61672aae582d64e0aab97d1021815f86fd4195ef473981904f8d5e60297ab'

def fetch(dest):
    if dest.is_file() and hashlib.sha256(dest.read_bytes()).hexdigest() == SHA:
        return
    result = subprocess.check_output(['curl','-fsSL','--retry','4','--range','170402983-287715658',URL])
    if result.startswith(b'PK') and len(result)==449626509:
        result=result[170402983:287715659]
    name, extra = struct.unpack_from('<HH', result, 26)
    assert result[30:30+name] == b'chrome-android/apks/ContentShell.apk'
    apk = zlib.decompress(result[30+name+extra:], -15)
    if hashlib.sha256(apk).hexdigest() != SHA:
        raise ValueError('Chromium snapshot hash mismatch')
    dest.write_bytes(apk)

def num(b, pos):
    return struct.unpack_from('<I', b, pos)[0]

def pool(arsc):
    h = struct.unpack_from('<HH6I',arsc,12)
    kind, header, size, count, styles, flags, start, end = h
    assert (kind,header,styles,flags,end)==(1,28,0,256,0)
    offsets = struct.unpack_from(f'<{count}I',arsc,40)
    return offsets,arsc[12+start:12+size],bytearray(arsc[12+size:])

def chunks(b, start, end):
    while start < end:
        typ, header, size = struct.unpack_from('<HHI',b,start)
        assert 8 <= header <= size <= end-start
        yield typ, start, header
        start += size

def resources(host, chromium):
    # The pinned Chromium dex and layout XML reference package 0x7f. The
    # independently compiled host (0x7e) has a small, dense aapt2 table.
    c, raw, cp = pool(chromium)
    h, app, hp = pool(host)
    assert num(hp,8)==126 and num(cp,8)==127
    for typ, pos, hdr in chunks(hp,0,len(hp)):
        assert typ==0x200
        for kind, p, size in chunks(hp,pos+hdr,pos+num(hp,pos+4)):
            if kind!=0x201:
                continue
            assert hp[p+9]==0
            for i in range(num(hp,p+12)):
                off=num(hp,p+size+4*i)
                if off==0xffffffff:
                    continue
                entry=p+num(hp,p+16)+off
                flags=struct.unpack_from('<H',hp,entry+2)[0]
                assert not flags&8
                values = (entry+20+12*j for j in range(num(hp,entry+12))) if flags&1 else [entry+8]
                for v in values:
                    if hp[v+3]==3:
                        assert num(hp,v+4)<len(h)
                        struct.pack_into('<I',hp,v+4,num(hp,v+4)+len(c))
    offsets=c+tuple(i+len(raw) for i in h)
    start=28+4*len(offsets)
    strings=struct.pack('<HH6I',1,28,start+len(raw)+len(app),len(offsets),0,256,start,0)
    strings+=struct.pack(f'<{len(offsets)}I',*offsets)+raw+app
    tables=strings+hp+cp
    return struct.pack('<HHII',2,12,12+len(tables),2)+tables

def merge(src, engine, dest, fixture=False):
    expected=X64 if fixture else SHA
    if hashlib.sha256(engine.read_bytes()).hexdigest()!=expected:
        raise ValueError('Wrong Chromium architecture or revision')
    with zipfile.ZipFile(src) as base, zipfile.ZipFile(engine) as cr, zipfile.ZipFile(dest,'w') as out:
        dex=1 if not fixture else 0
        for entry in base.infolist():
            if entry.filename=='resources.arsc':
                out.writestr(entry.filename,resources(base.read(entry),cr.read(entry.filename)))
                continue
            if re.fullmatch(r'classes\d*\.dex',entry.filename):
                dex+=1
            with base.open(entry) as stream,out.open(entry,'w') as target:
                import shutil
                shutil.copyfileobj(stream,target)
        for name in cr.namelist():
            source=name
            if re.fullmatch(r'classes\d*\.dex',name):
                dex+=1
                name=f'classes{dex}.dex'
            elif not (name.startswith('res/') or name in ('assets/content_shell.pak','assets/icudtl.dat','assets/snapshot_blob_64.bin')
                       or name.endswith(('/libcontent_shell_content_view.so','/libchrome_crashpad_handler.so','/libtest_trace_processor.so'))):
                continue
            if name in out.NameToInfo:
                raise ValueError('Resource collision: '+name)
            out.writestr(name, cr.read(source),compress_type=zipfile.ZIP_DEFLATED if name.endswith(('.dex','.so')) else zipfile.ZIP_STORED)
        out.write(Path(__file__).with_name('chromium.LICENSE'),'assets/chromium.LICENSE')

if __name__=='__main__':
    src,dest=map(Path,sys.argv[1:3])
    fixture=len(sys.argv)==4 and sys.argv[3]=='--emulator'
    engine=src.parent/('x64.apk' if fixture else 'engine.apk')
    if not fixture:
        fetch(engine)
    merge(src,engine,dest,fixture)
