#!/usr/bin/env python3
"""Stage a pinned Codex Android runtime without changing the checkout."""

import argparse
import gzip
import hashlib
import json
import shutil
import stat
import tarfile
import tempfile
from pathlib import Path, PurePosixPath
from zipfile import ZipFile

from patch_musl_resolv import patch_elf
from patch_workbench_webview import WORKBENCH_ASSETS, patch_asset, patch_extension_host


CLI_VERSION = "0.180.0"
EXTENSION_VERSION = "26.51218.102019"
CLI_RELEASE = "https://github.com/openai/codex/releases/tag/rust-v0.180.0"
EXTENSION_SOURCE = (
    "https://openai.gallerycdn.vsassets.io/extensions/openai/chatgpt/"
    "26.51218.102019/1798476067844/Microsoft.VisualStudio.Services.VSIXPackage"
)
PINNED_INPUTS = {
    "codex-aarch64-unknown-linux-musl.tar.gz": (
        "4ed8e88d543f90fb5d695303f739f3ec50a515cf1d8cf04f6c24e3d5c9b7409c"
    ),
    "codex-code-mode-host-aarch64-unknown-linux-musl.tar.gz": (
        "e8bf862489d767f387807ddfd3b1c2c5fd51ecfba38d9fc432a35c83b92590e8"
    ),
    "extension-edge.vsix": "67c0d271296f44d80b39cd07f2a27174aad992f032b61c5416de7484bb7298c7",
}
PATCHED_DIGESTS = {
    "codex.elf": "e45203265bd316bc09cee188a45fbcb73c16237d8b9709b30711a2faed555b7e",
    "codex-code-mode-host": "fd5ab40d8b11ae4e7fec7b7e66ed79768bfeb68fb7ede16de271eba19e2de123",
}
MIME_TYPES = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".mjs": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".txt": "text/plain; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".avif": "image/avif",
    ".woff": "font/woff",
    ".woff2": "font/woff2",
    ".ttf": "font/ttf",
    ".wav": "audio/wav",
    ".ogg": "audio/ogg",
    ".mp4": "video/mp4",
    ".wasm": "application/wasm",
    ".glb": "model/gltf-binary",
    ".pdf": "application/pdf",
}
COMPRESS_EXTENSIONS = {".html", ".js", ".mjs", ".css", ".json", ".txt", ".svg", ".wasm"}


def sha256(filename):
    with filename.open("rb") as source:
        return hashlib.file_digest(source, "sha256").hexdigest()


def check_sha256(filename, expected):
    actual = sha256(filename)
    if actual != expected:
        raise ValueError(f"{filename}: expected SHA-256 {expected}, got {actual}")
    return actual


def put_bytes(target, data):
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(data)


def put_json(target, data):
    put_bytes(target, (json.dumps(data, sort_keys=True, indent=2) + "\n").encode("utf-8"))


def normalized_archive_path(name):
    if "\\" in name or ":" in name:
        raise ValueError(f"Unsafe archive path: {name!r}")
    relative = PurePosixPath(name)
    if relative.is_absolute() or ".." in relative.parts or relative.as_posix() != name:
        raise ValueError(f"Unsafe archive path: {name!r}")
    return relative


def stage_cli(downloads, temporary):
    result = {}
    for stem, name in (
        ("codex", "codex.elf"),
        ("codex-code-mode-host", "codex-code-mode-host"),
    ):
        source_member = f"{stem}-aarch64-unknown-linux-musl"
        target = temporary / name
        cached = downloads / name
        cached_digest = PATCHED_DIGESTS[name]
        if cached.is_file() and sha256(cached) == cached_digest:
            target = cached
        else:
            with tarfile.open(downloads / f"{source_member}.tar.gz", "r:gz") as archive:
                member = archive.getmember(source_member)
                if not member.isfile():
                    raise ValueError(f"Upstream executable {source_member} is not a regular file")
                with archive.extractfile(member) as source, target.open("wb") as output:
                    shutil.copyfileobj(source, output, 1 << 20)
            patch_elf(str(target))
            check_sha256(target, cached_digest)
        result[f"bin/{name}"] = target
    return result


def stage_core(baseline, replacements, target):
    found = set()
    with (
        tarfile.open(baseline, "r|gz") as old_tar,
        target.open("wb") as output,
        gzip.GzipFile(filename="", fileobj=output, mode="wb", compresslevel=6, mtime=0) as compressed,
        tarfile.open(fileobj=compressed, mode="w|") as new_tar,
    ):
        for member in old_tar:
            if member.name in replacements:
                if not member.isfile() or member.name in found:
                    raise ValueError(f"Invalid replacement entry in baseline: {member.name}")
                found.add(member.name)
                replacement = replacements[member.name]
                member.size = replacement.stat().st_size
                with replacement.open("rb") as source:
                    new_tar.addfile(member, source)
            elif member.isfile():
                with old_tar.extractfile(member) as source:
                    new_tar.addfile(member, source)
            else:
                new_tar.addfile(member)
    if found != replacements.keys():
        raise ValueError(f"Missing baseline entries: {replacements.keys() - found}")


def stage_extension(vsix, target):
    module_prefix = "extension/webview/"
    host = target / "host"
    with ZipFile(vsix) as archive:
        package = json.loads(archive.read("extension/package.json"))
        if (package.get("publisher"), package.get("name"), package.get("version")) != (
            "openai", "chatgpt", EXTENSION_VERSION,
        ):
            raise ValueError("Unexpected extension publisher, name, or version")
        main = normalized_archive_path(package["main"].removeprefix("./"))
        for original, staged in (
            (f"extension/{main.as_posix()}", "extension.js"),
            ("extension/package.json", "package.json"),
            ("extension/LICENSE.md", "LICENSE.md"),
            # Recent Marketplace packages moved the worker under `out/` while
            # keeping it as the extension's host worker.  Stage it under the
            # stable runtime name expected by the Android host.
            ("extension/out/app-data-worker.js", "app-data-worker.js"),
            ("extension/webview/index.html", "webview/index.html"),
        ):
            data = archive.read(original)
            put_bytes(host / staged, patch_extension_host(data) if staged == "extension.js" else data)
        modules = {}
        for entry in archive.infolist():
            if entry.is_dir():
                continue
            if entry.filename.startswith(("extension/resources/", module_prefix)):
                relative = normalized_archive_path(entry.filename.removeprefix("extension/"))
                if stat.S_ISLNK(entry.external_attr >> 16):
                    raise ValueError(f"Unexpected symlink in VSIX: {entry.filename}")
                if entry.filename.startswith("extension/resources/"):
                    put_bytes(host / relative, archive.read(entry))
                else:
                    key = entry.filename.removeprefix(module_prefix)
                    if key in modules:
                        raise ValueError(f"Duplicate WebView asset: {key}")
                    modules[key] = entry

        if not all(asset in modules for asset in WORKBENCH_ASSETS):
            raise ValueError("The pinned extension is missing workbench integration assets")
        index = {}
        identical = {}
        with (target / "webview-bundle.pak").open("wb") as pak:
            for key in sorted(modules, key=lambda key: (key != "index.html", key)):
                original = patch_asset(key, archive.read(modules[key]))
                suffix = PurePosixPath(key).suffix.lower()
                compressed = gzip.compress(original, compresslevel=9, mtime=0) if suffix in COMPRESS_EXTENSIONS else original
                use_compressed = len(compressed) < len(original)
                payload = compressed if use_compressed else original
                signature = (hashlib.sha256(payload).digest(), use_compressed, len(original), MIME_TYPES.get(suffix, "application/octet-stream"))
                if signature in identical:
                    index[key] = identical[signature]
                    continue
                index[key] = identical[signature] = [
                    pak.tell(), len(payload), int(use_compressed),
                    MIME_TYPES.get(suffix, "application/octet-stream"), len(original),
                ]
                pak.write(payload)
        put_bytes(host / "webview-index.json", json.dumps(index, separators=(",", ":")).encode("utf-8"))
        return len(index)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--downloads", required=True, type=Path, help="Directory holding the pinned input archives")
    parser.add_argument("--baseline", required=True, type=Path, help="Existing core archive supplying Android Node and libraries")
    parser.add_argument("--output", required=True, type=Path, help="New staging directory (must not already exist)")
    args = parser.parse_args()
    if args.output.exists() or not args.output.parent.is_dir():
        parser.error("--output must not exist, and its parent must be a directory")
    baseline_digest_path = args.baseline.with_name(args.baseline.name + ".sha256")
    baseline_digest = baseline_digest_path.read_text(encoding="utf-8").split()[0]
    input_hashes = {name: check_sha256(args.downloads / name, sha) for name, sha in PINNED_INPUTS.items()}
    input_hashes["baselineCoreArchive"] = check_sha256(args.baseline, baseline_digest)

    with tempfile.TemporaryDirectory(prefix="stage-runtime-", dir=args.output.parent) as scratch:
        temporary = Path(scratch)
        staged = temporary / "candidate"
        staged.mkdir()
        replacements = stage_cli(args.downloads, temporary)
        print("Staging Codex CLI and Android runtime archive", flush=True)
        stage_core(args.baseline, replacements, staged / "codex-core.tar.gz")
        print("Packing the VSIX WebView and extension files", flush=True)
        asset_count = stage_extension(args.downloads / "extension-edge.vsix", staged)
        artifacts = {}
        for artifact in ("codex-core.tar.gz", "webview-bundle.pak"):
            digest = sha256(staged / artifact)
            put_bytes(staged / (artifact + ".sha256"), f"{digest}  {artifact}\n".encode("ascii"))
            artifacts[artifact] = digest
        for artifact in ("extension.js", "package.json", "LICENSE.md", "app-data-worker.js", "webview/index.html", "webview-index.json"):
            artifacts[f"host/{artifact}"] = sha256(staged / "host" / artifact)
        put_json(staged / "versions.json", {
            "cliVersion": CLI_VERSION,
            "extensionVersion": EXTENSION_VERSION,
            "cliRelease": CLI_RELEASE,
            "extensionSource": EXTENSION_SOURCE,
            "inputs": input_hashes,
            "artifacts": artifacts,
            "webviewAssets": asset_count,
        })
        staged.rename(args.output)
    print(f"Staged CLI {CLI_VERSION}, extension {EXTENSION_VERSION}, {asset_count} WebView assets -> {args.output}")


if __name__ == "__main__":
    main()
