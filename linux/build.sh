#!/usr/bin/env bash
set -euo pipefail
src="$(cd "$(dirname "$0")" && pwd)"
work="$1"
arch="$2"
android="$src/../tools/android.jar"
mkdir -p "$work/classes" "$work/dex"
python3 "$src/stage.py" "$arch" "$work"
javac -encoding UTF-8 -cp "$android" -d "$work/classes" "$src"/*.java "$src/../app/src/main/java/com/ce/ide/ssh/TransferTar.java"
java -cp "$src/../tools/r8.jar" com.android.tools.r8.D8 --lib "$android" --min-api 28 --output "$work/dex" "$work"/classes/com/ce/ide/{linux,ssh}/*.class
aapt2 link -I "${ANDROID_SDK_ROOT:-$ANDROID_HOME}/platforms/android-37.0/android.jar" --manifest "$src/AndroidManifest.xml" -A "$work/assets" -o "$work/base.apk"
python3 - "$work" <<'PY'
from zipfile import ZipFile, ZIP_DEFLATED
from pathlib import Path
import sys
root=Path(sys.argv[1])
with ZipFile(root/'base.apk','a') as apk:
    apk.write(root/'dex/classes.dex','classes.dex',ZIP_DEFLATED)
PY
zipalign -f -p 4 "$work/base.apk" "$work/aligned.apk"
