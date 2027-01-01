#!/usr/bin/env bash
#
# 09b-verify.sh - verify APK cryptographic signature and packaged Codex ARM64 payload.

log "[11/11] apksigner verify + payload integrity check"
run_apksigner verify --min-sdk-version 21 --verbose "$OUT_APK"
"$PYTHON_BIN" "$BUILD_DIR/tools/verify_chromium.py" "$OUT_APK" "$BUILD_DIR/staging/engine.apk"

"$PYTHON_BIN" - "$OUT_APK" "$PROJECT" <<'PY'
import gzip, hashlib, json, pathlib, sys, tarfile, zipfile

apk, project = sys.argv[1], pathlib.Path(sys.argv[2])
runtime_prefix = "assets/runtime/"
runtime_manifest = runtime_prefix + "manifest.json"


def check_skill_path(name):
    parts = pathlib.PurePosixPath(name.lower()).parts
    if any(parent in ("bundled-skills", "skills") and child == "credentials"
           for parent, child in zip(parts, parts[1:])):
        sys.exit("[verify] FAIL retired credentials skill in " + name)


def sha256(stream):
    digest = hashlib.sha256()
    for block in iter(lambda: stream.read(1 << 20), b""):
        digest.update(block)
    return digest.hexdigest()


workbench_sources = {
    **{f"web/{name}": f"assets/web/{name}" for name in (
        "__ce_processes.js", "__ce_browser.js", "__ce_selection.js",
        "terminal/index.html", "terminal/terminal.js", "terminal/terminal.css",
    )},
    "web/__ce_android_boot.js": "assets/web/__ce_android_boot.js",
    "web/__ce_editor.js": "assets/web/__ce_editor.js",
    "web/__ce_file_explorer.js": "assets/web/__ce_file_explorer.js",
    "web/__ce_file_explorer.css": "assets/web/__ce_file_explorer.css",
    "web/__ce_paste.js": "assets/web/__ce_paste.js",
    "web/__ce_thread_menu.js": "assets/web/__ce_thread_menu.js",
    "core/tools/ce-sandbox": "assets/runtime/bin/ce-sandbox",
    "core/tools/ce-root-shell": "assets/runtime/bin/ce-root-shell",
    "web/__ce_workbench.js": "assets/web/__ce_workbench.js",
    "web/__ce_recover_fork.js": "assets/web/__ce_recover_fork.js",
    "web/__ce_automations.js": "assets/web/__ce_automations.js",
    "web/__ce_workbench.css": "assets/web/__ce_workbench.css",
    "web/__ce_automations.css": "assets/web/__ce_automations.css",
    "web/__ce_plugins_catalog.json": "assets/web/__ce_plugins_catalog.json",
    "core/host/app-data-worker.js": "assets/runtime/host/app-data-worker.js",
    **{
        f"core/host/{name}": runtime_prefix + "host/" + name
        for name in ("codex-serve.cjs", "workbench-agents.cjs", "workbench-sessions.cjs", "workbench-tools.cjs", "workbench-automations.cjs", "automation-mcp.cjs", "terminal.cjs", "terminal-history.cjs", "sandbox.cjs", "browser-host.cjs", "chromium.cjs", "chromium-transport.cjs", "vendor/ws/lib/websocket.js", "process-monitor.cjs", "tool-host.cjs")
    },
}
required = [
    "assets/ssh-licenses.txt", "assets/linux/debian.tar.gz",
    "AndroidManifest.xml",
    "classes.dex", "classes2.dex", "lib/arm64-v8a/libcontent_shell_content_view.so",
    "assets/content_shell.pak", "assets/icudtl.dat", "assets/chromium.LICENSE",
    "resources.arsc",
    "assets/core-archive/codex-core.tar.gz",
    "assets/core-archive/webview-bundle.pak",
    "assets/runtime/core-archive.sha256",
    "assets/runtime/bin/codex-host",
    "assets/runtime/bin/codex",
    "assets/runtime/bin/node",
    "assets/runtime/bin/rish",
    "assets/runtime/bin/xdg-open",
    "assets/runtime/host/vscode-shim.cjs",
    "assets/runtime/host/codex-theme.css",
    "assets/runtime/host/extension.js",
    "assets/runtime/host/app-data-worker.js",
    "assets/runtime/host/webview/index.html",
    "assets/runtime/host/webview-index.json",
    "assets/runtime/certs/ca-certificates.crt",
    "assets/runtime/seed/AGENTS.md",
    "assets/runtime/seed/config.toml",
    runtime_manifest,
    *workbench_sources.values(),
    "assets/web/codex-icon.png",
    "assets/env/bootstrap/bootstrap.tar.gz",
    "assets/env/overlay/bin/ce-box",
    "assets/env/overlay/bin/rg",
]

with zipfile.ZipFile(apk, "r") as z:
    entries = [entry.filename for entry in z.infolist() if not entry.is_dir()]
    names = set(entries)
    for name in names:
        check_skill_path(name)
    if len(names) != len(entries):
        sys.exit("[verify] FAIL duplicate file entries in APK")
    missing = [r for r in required if r not in names]
    if missing:
        sys.exit("[verify] FAIL missing required APK entries: %r" % missing)

    for file in ("LICENSE", "NOTICE", "LICENSE-MITNC", "LICENSING.md"):
        entry = "assets/licenses/" + file
        source = {"LICENSE": "upstream/LICENSE", "LICENSE-MITNC": "LICENSE"}.get(file, file)
        original = (project / source).read_bytes()
        if not original.strip() or entry not in names or z.read(entry) != original:
            sys.exit("[verify] FAIL missing or altered license document: " + entry)

    if any(name.endswith(".apk") and name.startswith("assets/") for name in names):
        sys.exit("[verify] FAIL nested application")
    for item in ("proot","loader","script","libandroid-shmem.so","libtalloc.so.2","sources.json","session.bash"):
        if not z.getinfo("assets/linux/" + item).file_size:
            sys.exit("[verify] FAIL missing Linux runtime: " + item)
    pins = json.loads((project / "linux/sources.json").read_text())["aarch64"]
    with z.open("assets/linux/debian.tar.gz") as archive:
        if sha256(archive) != pins["debian"]["sha256"]:
            sys.exit("[verify] FAIL Debian ARM64 archive mismatch")
    if z.read("assets/linux/session.bash") != (project / "linux/session.bash").read_bytes().replace(b"\r\n", b"\n"):
        sys.exit("[verify] FAIL Debian session script mismatch")
    if "assets/codex-ssh.apk" in names or not z.read("assets/ssh-licenses.txt").strip():
        sys.exit("[verify] FAIL unexpected SSH packaging")
    for cls in (b"Lcom/ce/ide/linux/LinuxService;", b"Lcom/ce/ssh/Manager;", b"Lcom/ce/ssh/Broker;", b"Lcom/jcraft/jsch/JSch;"):
        if not any(cls in z.read(f) for f in names if f.startswith("classes") and f.endswith(".dex")):
            sys.exit("[verify] FAIL missing host class " + str(cls))
    for source, entry in workbench_sources.items():
        expected = (project / source).read_bytes().replace(b"\r\n", b"\n")
        if z.read(entry) != expected:
            sys.exit("[verify] FAIL packaged workbench file differs from source: " + entry)
    if not any(
        b"Lcom/ce/ide/ui/terminal/TerminalPanel;\0" in z.read(entry)
        for entry in names if entry.startswith("classes") and entry.endswith(".dex")
    ):
        sys.exit("[verify] FAIL embedded terminal panel is missing from DEX")
    print("[verify] current workbench resources and embedded terminal panel are packaged")

    for stored_asset in (
        "assets/env/bootstrap/bootstrap.tar.gz",
        "assets/core-archive/codex-core.tar.gz",
        "assets/core-archive/webview-bundle.pak",
    ):
        zi = z.getinfo(stored_asset)
        if zi.compress_type != zipfile.ZIP_STORED:
            sys.exit("[verify] FAIL %s is not ZIP_STORED" % stored_asset)

    expected_sha = z.read("assets/runtime/core-archive.sha256").decode("utf-8").strip()
    h = hashlib.sha256()
    head = b""
    total = 0
    with z.open("assets/core-archive/codex-core.tar.gz") as f:
        while True:
            c = f.read(1 << 20)
            if not c:
                break
            if len(head) < 16:
                head += c[:16 - len(head)]
            h.update(c)
            total += len(c)
    if head[:2] != b"\x1f\x8b":
        sys.exit("[verify] FAIL codex-core.tar.gz is not gzip")
    if h.hexdigest() != expected_sha:
        sys.exit("[verify] FAIL codex-core.tar.gz sha256 mismatch")

    core_members = set()
    native_files = json.loads(z.read("assets/runtime/core-files.json"))
    checked_files = {}
    dns_checked = {}
    with z.open("assets/core-archive/codex-core.tar.gz") as f:
        with tarfile.open(fileobj=f, mode="r|gz") as tf:
            for m in tf:
                check_skill_path(m.name)
                core_members.add(m.name)
                if not m.isfile():
                    continue
                if m.name in ("bin/codex.elf", "bin/codex-code-mode-host"):
                    raw = tf.extractfile(m).read()
                    dns_checked[m.name] = (
                        b"/data/data/com.ce." in raw and b"/files/etc/resolv.conf\x00" in raw
                    )
                    checked_files[m.name] = hashlib.sha256(raw).hexdigest()
                    del raw
                else:
                    checked_files[m.name] = sha256(tf.extractfile(m))
    if checked_files != native_files:
        sys.exit("[verify] FAIL native file manifest mismatch")

    for core_req in ("bin/node.elf", "bin/codex.elf", "bin/codex-code-mode-host"):
        if core_req not in core_members:
            sys.exit("[verify] FAIL codex-core.tar.gz missing %s" % core_req)
    for bin_name in ("bin/codex.elf", "bin/codex-code-mode-host"):
        if not dns_checked.get(bin_name, False):
            sys.exit("[verify] FAIL %s is missing Android musl resolv.conf patch!" % bin_name)

    print("[verify] codex-core.tar.gz ok (%.2f MB stored, codex.elf + codex-code-mode-host DNS-patched)" % (total / (1024 * 1024)))

    pak_info = z.getinfo("assets/core-archive/webview-bundle.pak")
    pak_index = json.loads(z.read("assets/runtime/host/webview-index.json"))
    if "index.html" not in pak_index:
        sys.exit("[verify] FAIL WebView index is missing index.html")
    with z.open(pak_info) as pak:
        for asset, markers in {
            "assets/async/386956.dc95d7ae7a.js": [b"window.__ceNavigate", b"data-ce-active-thread", b"window.__ceAttachFile",
                b"window.__ceSideRequest", b"window.__ceSourceSettings", b"window.__ceSetTitle", b"window.__ceNativeSide",
                b"CeMenuPortal", b"CeAndroidSide", b"LocalConversationSideChatTab", b"CeTaskPortal", b"ceLevels", b"ceManualConfirm", b"__ceThreadRunning"],
            "assets/async/43646.9a5b669128.js": [b"__ceTaskTurn", b"ceEditItem(no,"],
            "assets/async/290654.30ac3e3cbb.js": [b"e5.ceEditKey", b"ce-edit-resend"],
            "assets/async/613960.1816da22f2.js": [b"__ceOpenReadFile", b"__ceTerminalResult"],
            "assets/async/698949.170a0fd763.js": [b"__ceExtendMenu"],
            "assets/async/431217.5f0c096d93.js": [b"ceRecovery.__ceRecoverFork", b"ceOriginalTail", b"Edit still running"],
            "assets/async/563505.09ba0b9fb4.js": [b"!!window.__CE_HOST_LOCALE__"],
            "assets/async/118137.be7833a5e0.js": [b"__ceStartHomeFlags", b"CeTaskPicker", b"onSelectServiceTier:speed", b"if(ceManual)return"],
            "assets/async/414724.075ac7fbda.js": [b"ceBindPasteFile", b"CeUsage", b'id:"pick-photos"', b'id:"pick-local-files"'],
            "assets/async/464700.bf396f744a.js": [b"ceManualConfirm"],
            "assets/async/143703.2fa8bae4ad.js": [b'checked:S.has("persistent"),disabled:N', b"__ceAppearanceRows"],
            "assets/async/658077.6d785183fb.js": [b"data-ce-linux", b"window.parent.__ceLinuxSettings()"],
            "assets/async/237775.9484e01d50.js": [b"persistentEntry:m"],
            "assets/async/759087.afcfe3ad43.js": [b'case"appearance":return{visible:!0'],
            "assets/async/210724.31be726c49.js": [b"CeMenuLevel"],
            "assets/async/276539.e5beed7c8c.js": [b"window.__ceToggleOutline", b"CeOutline", b"__ceOpenOutline", b"__ceSubmitEdit", b"ceSplitEdit(e.onEditLastTurnMessage"],
            "assets/async/408433.c8e71e99b5.js": [b"window.__ceToggleOutline"],
        }.items():
            offset, size, compressed, *_ = pak_index[asset]
            pak.seek(offset)
            payload = pak.read(size)
            if compressed:
                payload = gzip.decompress(payload)
            if any(marker not in payload for marker in markers):
                sys.exit("[verify] FAIL missing workbench integration in " + asset)
    expected_offset = 0
    # Identical entries may reuse exactly the same byte range and decoding metadata.
    unique = {tuple(entry) for entry in pak_index.values()}
    for offset, length, *_ in sorted(unique, key=lambda entry: (entry[0], entry[1])):
        if offset != expected_offset or length < 0:
            sys.exit("[verify] FAIL WebView index has invalid or overlapping ranges")
        expected_offset += length
    if expected_offset != pak_info.file_size:
        sys.exit("[verify] FAIL WebView index does not match the archived asset size")
    print("[verify] webview-bundle.pak ok (%.2f MB stored)" % (pak_info.file_size / (1024 * 1024)))

    catalog = json.loads(z.read("assets/web/__ce_plugins_catalog.json").decode("utf-8"))
    if any(p["id"]=="chrome-devtools-plugin" for p in catalog["plugins"]):
        sys.exit("Deprecated browser plugin in catalog")
    print("[verify] __ce_plugins_catalog.json ok (%d ARM64 plugins)" % len(catalog.get("plugins", [])))

    manifest = json.loads(z.read(runtime_manifest))["files"]
    packaged_runtime = {name.removeprefix(runtime_prefix) for name in names
                        if name.startswith(runtime_prefix) and name != runtime_manifest}
    if manifest.keys() != packaged_runtime:
        sys.exit("[verify] FAIL runtime manifest and APK have different file sets")
    for relpath, expected in manifest.items():
        with z.open(runtime_prefix + relpath) as asset:
            actual = sha256(asset)
        if actual != expected:
            sys.exit("[verify] FAIL runtime manifest hash mismatch: " + relpath)
    print("[verify] runtime/manifest.json ok (%d file hashes verified)" % len(manifest))

    terminal_programs = {"bin/script", "bin/bash"}
    with z.open("assets/env/bootstrap/bootstrap.tar.gz") as bootstrap:
        with tarfile.open(fileobj=bootstrap, mode="r|gz") as tar:
            for member in tar:
                check_skill_path(member.name)
                name = member.name.removeprefix("./")
                if name in terminal_programs and member.isfile() and (member.mode & 0o100):
                    terminal_programs.remove(name)
    if terminal_programs:
        sys.exit("[verify] FAIL terminal bootstrap is missing executable files: %r" % sorted(terminal_programs))
    print("[verify] terminal bootstrap includes executable script and bash")

    crlf_hits = []
    for entry in sorted(names):
        if entry.startswith(("assets/runtime/bin/", "assets/runtime/certs/", "assets/runtime/seed/", "assets/env/overlay/", "assets/env/pkg/")):
            if entry.endswith((".dex", ".so", ".gz", ".png", ".webp")) or entry.endswith(("/ce-box", "/rg")):
                continue
            raw_entry = z.read(entry)
            if b"\x00" not in raw_entry and b"\r\n" in raw_entry:
                crlf_hits.append(entry)
    if crlf_hits:
        sys.exit("[verify] FAIL CRLF line endings detected in Android Linux scripts/configs: %r" % crlf_hits[:10])
    print("[verify] LF line-ending check ok (0 CRLF scripts/configs in runtime + env)")
PY

rm -rf "$BUILD_DIR/staging" "$BUILD_DIR/gen" "$BUILD_DIR/obj" "$BUILD_DIR/dex" \
       "$BUILD_DIR/apk" "$BUILD_DIR/res" "$BUILD_DIR/AndroidManifest.xml" \
       "$BUILD_DIR/unaligned.apk" "$BUILD_DIR/aligned.apk" \
       "$BUILD_DIR/bootstrap.tar.gz.hold" "$BUILD_DIR/codex-core.tar.gz.hold" "$BUILD_DIR/webview-bundle.pak.hold"

log "BUILD OK -> $OUT_APK"
ls -lh "$OUT_APK"
