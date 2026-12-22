"""Compare the signed host's renderer declarations with the pinned Chromium APK."""
import hashlib
import zipfile
import re
import subprocess
import sys
from xml.etree import ElementTree as ET

PREFIX = "org.chromium.content.app."
NATIVE = PREFIX + "NativeOnlySandboxedProcessService"
REQUIRED = {NATIVE + str(i) for i in (0, 1)}


def application(apk):
    # Read linked Android attributes, not source strings or the DEX class list.
    tree = subprocess.check_output(
        ["aapt2", "dump", "xmltree", apk, "--file", "AndroidManifest.xml"],
        encoding="utf-8",
    )
    root = ET.Element("root")
    stack = [(-1, root)]
    for line in tree.splitlines():
        tag = re.match(r"^( *)E: ([\w.-]+)", line)
        if tag:
            depth = len(tag[1])
            while stack[-1][0] >= depth:
                stack.pop()
            stack.append((depth, ET.SubElement(stack[-1][1], tag[2])))
            continue
        attr = re.match(r'^\s*A: http://schemas.android.com/apk/res/android:(\w+)\(0x[0-9a-fA-F]+\)=("[^"]*"|\S+)', line)
        if attr:
            stack[-1][1].set(attr[1], attr[2].strip('"'))
    app = root.find("manifest/application")
    if app is None:
        sys.exit(f"[verify] Cannot read application in {apk}")
    return app


def services(app):
    result = {}
    for service in app.findall("service"):
        name = service.get("name", "")
        if not name.startswith(PREFIX):
            continue
        if name in result:
            sys.exit(f"[verify] Duplicate Chromium service {name}")
        result[name] = service
    return result


def verify(host, engine):
    actual, expected = services(host), services(engine)
    if not REQUIRED <= expected.keys():
        sys.exit("[verify] Review the pinned Chromium native service contract")
    if actual.keys() != expected.keys():
        sys.exit(f"[verify] Chromium service mismatch: {sorted(actual.keys() ^ expected.keys())}")
    for key in ("name", "zygotePreloadName", "zygotePreloadNativeLib"):
        if not engine.get(key) or host.get(key) != engine.get(key):
            sys.exit(f"[verify] Chromium application mismatch: {key}")
    for name, source in expected.items():
        target = actual[name]
        for key in ("process", "exported", "isolatedProcess", "nativeService", "useAppZygote"):
            # The host additionally isolates the GPU services.
            if key == "isolatedProcess" and name.startswith(PREFIX + "SandboxedGpuProcessService"):
                if target.get(key) == "true":
                    continue
                sys.exit(f"[verify] GPU isolation missing: {name}")
            if target.get(key) != source.get(key):
                sys.exit(f"[verify] Chromium {name} mismatch: {key}")
        properties = sorted((p.get("name", ""), p.get("value", "")) for p in source.findall("property"))
        if name in REQUIRED and len(properties) != 2:
            sys.exit(f"[verify] Review native properties for {name}")
        if properties != sorted((p.get("name", ""), p.get("value", "")) for p in target.findall("property")):
            sys.exit(f"[verify] Chromium {name} property mismatch")
    print(f"[verify] Chromium preload and {len(actual)} process services verified")


def verify_libraries(host, engine):
    # The Java loader also calls System.loadLibrary for libraries absent from DT_NEEDED.
    def digest(z, name):
        h = hashlib.sha256()
        with z.open(name) as source:
            for chunk in iter(lambda: source.read(1024 * 1024), b""):
                h.update(chunk)
        return h.digest()

    with zipfile.ZipFile(host) as target, zipfile.ZipFile(engine) as source:
        libs = [n for n in source.namelist() if n.startswith("lib/") and n.endswith(".so")]
        if not libs:
            sys.exit("[verify] No Chromium libraries in pinned engine")
        for name in libs:
            if name not in target.namelist() or digest(source, name) != digest(target, name):
                sys.exit("[verify] Missing or modified Chromium library: " + name)
        print(f"[verify] All {len(libs)} Chromium native libraries match")


if __name__ == "__main__":
    verify_libraries(sys.argv[1], sys.argv[2])
    host = application(sys.argv[1])
    verify(host, application(sys.argv[2]))
    linux = [s for s in host.findall("service") if s.get("name") == "com.ce.ide.linux.LinuxService"]
    if len(linux) != 1 or linux[0].get("exported") != "false" or linux[0].get("process") != ":linux":
        sys.exit("[verify] Built-in Linux service missing or incorrectly exposed")
