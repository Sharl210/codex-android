#!/usr/bin/env bash
#
# prereqs.sh - host tool + input existence checks and build scratch cleanup.

need() { command -v "$1" >/dev/null 2>&1 || die "missing host tool: $1"; }

check_tools() {
    for t in aapt aapt2 javac java zipalign sha256sum gzip mktemp; do
        need "$t"
    done
    command -v "$PYTHON_BIN" >/dev/null 2>&1 || die "missing Python 3 interpreter: $PYTHON_BIN"
    if [ -z "${APKSIGNER_JAR:-}" ] && ! command -v apksigner >/dev/null 2>&1 && ! command -v apksigner.bat >/dev/null 2>&1; then
        die "missing host tool: apksigner"
    fi

    [ -f "$HOST_SRC_DIR/codex-serve.cjs" ]     || die "Codex host server not found: $HOST_SRC_DIR/codex-serve.cjs"
    [ -f "$HOST_SRC_DIR/extension.js" ]        || die "Official OpenAI extension.js not found: $HOST_SRC_DIR/extension.js"
    [ -f "$HOST_SRC_DIR/app-data-worker.js" ]  || die "Official OpenAI app-data-worker.js not found: $HOST_SRC_DIR/app-data-worker.js"
    [ -f "$HOST_SRC_DIR/webview/index.html" ]  || die "Official OpenAI webview/index.html not found: $HOST_SRC_DIR/webview/index.html"
    [ -f "$HOST_SRC_DIR/webview-index.json" ]  || die "webview-index.json not found: $HOST_SRC_DIR/webview-index.json"
    [ -d "$SKILLS_SRC_DIR" ]                   || die "Bundled skills directory not found: $SKILLS_SRC_DIR"
    [ -f "$CERTS_DIR/ca-certificates.crt" ]    || die "CA bundle not found: $CERTS_DIR/ca-certificates.crt"
    [ -f "$SEED_DIR/AGENTS.md" ]               || die "Seed AGENTS.md not found: $SEED_DIR/AGENTS.md"
    [ -f "$TOOLS_SRC_DIR/codex-host" ]         || die "codex-host launcher not found: $TOOLS_SRC_DIR/codex-host"
    [ -f "$TOOLS_SRC_DIR/codex" ]              || die "codex wrapper not found: $TOOLS_SRC_DIR/codex"
    [ -f "$TOOLS_SRC_DIR/node" ]               || die "node wrapper not found: $TOOLS_SRC_DIR/node"
    [ -f "$TOOLS_SRC_DIR/rish" ]               || die "Shizuku rish script not found: $TOOLS_SRC_DIR/rish"
    [ -f "$ANDROID_JAR" ]                      || die "android.jar not found: $ANDROID_JAR"
    # API 37 defines the nativeService and zygotePreloadNativeLib manifest attributes.
    # Keep javac/D8 on the existing stub and preserve the runtime target SDK.
    MANIFEST_JAR="${MANIFEST_JAR:-${ANDROID_SDK_ROOT:-${ANDROID_HOME:-}}/platforms/android-37.0/android.jar}"
    [ -f "$MANIFEST_JAR" ] || die "Install platforms;android-37.0 with sdkmanager or set MANIFEST_JAR to its android.jar"
    [ -f "$R8_JAR" ]                           || die "r8.jar not found: $R8_JAR"
    [ -f "$MANIFEST_XML" ]                     || die "AndroidManifest.xml not found: $MANIFEST_XML"
    [ -d "$WEB_DIR" ]                          || die "web/ directory not found: $WEB_DIR"
    [ -f "$GEN_ANDROID_CONFIG" ]               || die "gen_android_config.py not found: $GEN_ANDROID_CONFIG"
    if [ "$FORK_SIGNED" -eq 1 ]; then
        need keytool
        [ -n "${CE_RUNTIME_CANDIDATE:-}" ] || die "--fork-signed requires the staged fork runtime (CE_RUNTIME_CANDIDATE)"
        [ "$PKG" = com.ce.ide ] || die "--fork-signed requires application ID com.ce.ide"
        CE_FORK_SIGNING_KEYSTORE="$(native_path "${CE_FORK_SIGNING_KEYSTORE:-${HOME:-.}/.android/debug.keystore}")"
        [ -r "$CE_FORK_SIGNING_KEYSTORE" ] || die "Fork signing keystore is missing"
        export CE_FORK_SIGNING_KEYSTORE
        local fingerprint
        fingerprint="$(keytool -exportcert -keystore "$CE_FORK_SIGNING_KEYSTORE" \
            -storepass android -alias androiddebugkey | sha256sum)" || die "Cannot read fork signing certificate"
        fingerprint="${fingerprint%% *}"
        [ "$fingerprint" = "$(tr -d '\r\n' < "$CONFIG_DIR/fork-signing.sha256")" ] \
            || die "Fork signing certificate differs from the installed test build"
    fi
    if [ -n "${CE_RUNTIME_CANDIDATE:-}" ]; then
        local file
        for file in codex-core.tar.gz codex-core.tar.gz.sha256 webview-bundle.pak webview-bundle.pak.sha256 \
                host/extension.js host/package.json host/webview-index.json host/webview/index.html host/LICENSE.md host/app-data-worker.js; do
            [ -f "$CE_RUNTIME_CANDIDATE/$file" ] || die "candidate is missing $file"
        done
        "$PYTHON_BIN" - "$CE_RUNTIME_CANDIDATE/host/package.json" <<'PY' || die "unexpected extension in candidate"
import json, sys
with open(sys.argv[1], encoding="utf-8") as f:
    package = json.load(f)
if (package["publisher"], package["name"], package["version"]) != ("openai", "chatgpt", "26.51218.102019"):
    sys.exit("unexpected Marketplace package identity")
PY
        CORE_VERSION=26.51218.102019
        VERSION_CODE=265121570
        VERSION_NAME=26.51215.70
        export CORE_VERSION VERSION_CODE VERSION_NAME
    fi
}

clean_build() {
    log "clean build scratch directories"
    rm -rf "$BUILD_DIR/staging" "$BUILD_DIR/gen" "$BUILD_DIR/obj" "$BUILD_DIR/dex" \
           "$BUILD_DIR/apk" "$BUILD_DIR/res" "$BUILD_DIR/AndroidManifest.xml" \
           "$BUILD_DIR/unaligned.apk" "$BUILD_DIR/unaligned.apk.tmp" \
           "$BUILD_DIR/aligned.apk" "$BUILD_DIR/bootstrap.tar.gz.hold" \
           "$BUILD_DIR/codex-core.tar.gz.hold" "$BUILD_DIR/webview-bundle.pak.hold"
    mkdir -p "$BUILD_DIR/staging" "$BUILD_DIR/gen" "$BUILD_DIR/obj" "$BUILD_DIR/dex" \
             "$STAGE_ASSETS" "$DIST_DIR"
}
