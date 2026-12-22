"""Stage only the isolated ARM64 (or emulator x86_64) runtime. Verify before unpacking."""
import hashlib, json, subprocess, sys, shutil, tarfile, os
from pathlib import Path

arch, work = sys.argv[1], Path(sys.argv[2]).resolve()
assets = work / 'assets'
assets.mkdir(parents=True, exist_ok=True)
pins = json.loads(Path(__file__).with_name('sources.json').read_text())[arch]

def download(url, name, sha):
    p = work / name
    def verified(file):
        return file.is_file() and hashlib.sha256(file.read_bytes()).hexdigest() == sha
    cache = os.environ.get('CE_LINUX_CACHE')
    if cache and verified(Path(cache) / arch / name):
        return Path(cache) / arch / name
    if not verified(p):
        part = p.with_suffix(p.suffix + '.part')
        subprocess.run(['curl', '-fsSL', '--retry', '3', '--max-time', '240', url, '-o', str(part)], check=True)
        if not verified(part):
            raise ValueError('Unexpected contents: ' + name)
        part.replace(p)
    return p

# Read only pinned regular files. The Termux links may point outside the staging tree.
targets = {'bin/script':'script','bin/proot':'proot','libexec/proot/loader':'loader',
           'lib/libtalloc.so.2.6.0':'libtalloc.so.2','lib/libandroid-shmem.so':'libandroid-shmem.so'}
for filename, sha in pins['packages']:
    package = download('https://packages.termux.dev/apt/termux-main/' + filename, Path(filename).name, sha)
    with package.open('rb') as ar:
        if ar.read(8) != b'!<arch>\n':
            raise ValueError('Bad Debian package')
        while header := ar.read(60):
            size = int(header[48:58])
            if not header.startswith(b'data.tar.'):
                ar.seek(size + size % 2, 1)
                continue
            with tarfile.open(fileobj=ar, mode='r|*') as archive:
                for entry in archive:
                    key = entry.name.removeprefix('./').removeprefix('data/data/com.termux/files/usr/')
                    if entry.isfile() and key in targets:
                        (assets / targets.pop(key)).write_bytes(archive.extractfile(entry).read())
            break
if targets:
    raise ValueError('Runtime files missing: ' + ', '.join(targets))
image = pins['debian']
url = ('https://raw.githubusercontent.com/debuerreotype/docker-debian-artifacts/' +
       image['revision'] + '/trixie/slim/oci/blobs/rootfs.tar.gz')
archive = download(url, 'debian.tar.gz', image['sha256'])
with tarfile.open(archive) as tar:
    if not tar.extractfile('etc/debian_version').read().startswith(b'13.'):
        raise ValueError('Debian 13 required')
    links = [(m.name, m.linkname) for m in tar if m.islnk()]
    if links != [('usr/bin/perl5.40.1', 'usr/bin/perl')]:
        raise ValueError('Review Android hard link handling for this image')
    machine = int.from_bytes(tar.extractfile('usr/bin/bash').read(20)[18:20], 'little')
    if machine != {'aarch64':183, 'x86_64':62}[arch]:
        raise ValueError('Debian architecture mismatch')
    for item in ('usr/bin/apt','usr/bin/dpkg','usr/bin/env','usr/share/keyrings/debian-archive-keyring.pgp'):
        tar.getmember(item)
shutil.copyfile(archive, assets / 'debian.tar.gz')
shutil.copyfile(Path(__file__).parents[1]/'core/certs/ca-certificates.crt', assets/'ca-certificates.crt')
(assets / 'sources.json').write_text(json.dumps({arch:pins}, separators=(',', ':')))
(assets / 'alpine.tar.gz').unlink(missing_ok=True)
