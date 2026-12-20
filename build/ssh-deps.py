"""Prepare pinned Android-compatible base classes and redistribute their notices."""
import hashlib
from pathlib import Path
import sys
import urllib.request
import time
import http.client
from zipfile import ZipFile

out = Path(sys.argv[1])
out.mkdir(exist_ok=True, parents=True)
notices = []
for name, module, digest in [
    ("jsch", "com/github/mwiede/jsch/2.28.9/jsch-2.28.9",
     "c474d2eaebc8b7d9ff019d9bec37ede5d8d9a102ceae5fcec39b79cee0402c98"),
    ("bc", "org/bouncycastle/bcprov-jdk18on/1.87/bcprov-jdk18on-1.87",
     "12d2d3dd82a9ec15e92ec7c7943ee64f6097c6dc12c07e984f1693b77565b9aa")
]:
    path = out / (name + ".original")
    if not path.exists():
        sources = ("https://repo.maven.apache.org/maven2/",
                   "https://maven-central.storage-download.googleapis.com/maven2/",
                   "https://repo1.maven.org/maven2/")
        for attempt, base in enumerate(sources):
            try:
                with urllib.request.urlopen(base + module + ".jar", timeout=45) as response:
                    data = response.read()
            except (OSError, http.client.HTTPException) as error:
                if attempt == len(sources) - 1:
                    raise
                print(f"{name} download failed at {base}: {error}")
                time.sleep(2 ** attempt)
                continue
            if hashlib.sha256(data).hexdigest() != digest:
                raise ValueError("Invalid dependency " + name)
            path.write_bytes(data)
            break
    if hashlib.sha256(path.read_bytes()).hexdigest() != digest:
        raise ValueError("Invalid dependency " + name)
    with ZipFile(path) as source, ZipFile(out / (name + ".jar"), "w") as target:
        for file in source.namelist():
            if file.startswith("META-INF/LICENSE"):
                notices.extend([module, file, source.read(file).decode("utf-8")])
            if not file.startswith("META-INF/") and file.endswith(".class") and file != "module-info.class":
                target.writestr(file, source.read(file))
(out / "licenses.txt").write_text("\n\n".join(notices), encoding="utf-8")
