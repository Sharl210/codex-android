#!/usr/bin/env bash
log "Build isolated SSH manager"
SSH_BUILD="$BUILD_DIR/staging/ssh"
mkdir -p "$SSH_BUILD/obj" "$SSH_BUILD/dex" "$SSH_BUILD/deps"
"$PYTHON_BIN" "$BUILD_DIR/ssh-deps.py" "$SSH_BUILD/deps"
SSH_PKG="$PKG"
if [ "$DEV_MODE" -eq 1 ]; then SSH_PKG="$PKG_DEV"; fi
sed -e "s/com.ce.ide/$SSH_PKG/g" -e "s/versionCode=\"1\"/versionCode=\"$VERSION_CODE\"/" \
    -e "s/versionName=\"1\"/versionName=\"$VERSION_NAME\"/" "$PROJECT/ssh/AndroidManifest.xml" > "$SSH_BUILD/AndroidManifest.xml"
mapfile -d '' SSH_FILES < <(find "$PROJECT/ssh/src" -name '*.java' -print0 | sort -z)
javac -encoding UTF-8 -cp "$ANDROID_JAR:$SSH_BUILD/deps/*" -d "$SSH_BUILD/obj" "${SSH_FILES[@]}"
mapfile -d '' SSH_CLASSES < <(find "$SSH_BUILD/obj" -name '*.class' -print0 | sort -z)
java -Xmx4g -cp "$R8_JAR" com.android.tools.r8.D8 --output "$SSH_BUILD/dex" --lib "$ANDROID_JAR" \
    --min-api 28 "${SSH_CLASSES[@]}" "$SSH_BUILD/deps/jsch.jar" "$SSH_BUILD/deps/bc.jar"
aapt package -f -M "$SSH_BUILD/AndroidManifest.xml" -I "$ANDROID_JAR" -F "$SSH_BUILD/unsigned.apk"
"$PYTHON_BIN" - "$SSH_BUILD" <<'PY'
from zipfile import ZIP_DEFLATED, ZipFile
from pathlib import Path
import sys
root = Path(sys.argv[1])
with ZipFile(root / "unsigned.apk", "a", ZIP_DEFLATED) as z:
    for dex in sorted((root/"dex").glob("classes*.dex")):
        z.write(dex, dex.name)
    z.write(root/"deps/licenses.txt", "assets/licenses.txt")
PY
zipalign -f -p 4 "$SSH_BUILD/unsigned.apk" "$SSH_BUILD/aligned.apk"
. "$BUILD_DIR/lib/signing.sh"
sign_android_package "$SSH_BUILD/aligned.apk" "$STAGE_ASSETS/codex-ssh.apk"
run_apksigner verify --min-sdk-version 28 "$STAGE_ASSETS/codex-ssh.apk"
