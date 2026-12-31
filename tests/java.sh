#!/usr/bin/env bash
set -euo pipefail
python="${1:-python3}"
out="$(mktemp -d)"
python3 build/ssh-deps.py "$out/deps"
artifact=org/json/json/20250517/json-20250517.jar
curl -fsSL --retry 1 --retry-max-time 10 "https://repo.maven.apache.org/maven2/$artifact" -o "$out/json.jar" ||
    curl -fsSL --retry 2 "https://maven-central.storage-download.googleapis.com/maven2/$artifact" -o "$out/json.jar"
echo "3ea61b2a06e31edf1c91134fe9106b0ebb16628be169f3db75bc7a2b06b45796  $out/json.jar" | sha256sum -c -
export CE_TEST_CP="$out:$out/json.jar:tools/android.jar:$out/deps/*"
cat > "$out/BuildConfig.java" <<'EOF'
package com.ce.ide;
public final class BuildConfig {
 public static final String OAUTH_SCHEME="codex", CORE_VERSION="26.51218.102019";
 public static final boolean DEBUG=false;
 public static final int PORT=443, MIN_API=28;
}
EOF
cat > "$out/R.java" <<'EOF'
package com.ce.ide;
public final class R {
 public static final class drawable { public static final int splash_logo=3,ic_notification=4; }
 public static final class mipmap { public static final int ic_launcher_dark=5,ic_launcher_light=6; }
 public static final class style { public static final int CeDialogDark=1,CeDialogLight=2; }
}
EOF
mapfile -d '' sources < <(find app/src/main/java ssh/src/com/ce/ssh -name '*.java' -print0)
javac -encoding UTF-8 -cp "$CE_TEST_CP" -d "$out" "$out/BuildConfig.java" "$out/R.java" \
  "${sources[@]}" tests/terminal/*.java tests/ssh/*.java tests/browser/*.java tests/update/*.java
java -cp "$CE_TEST_CP" com.ce.ide.ui.DisplayRateTest
java -cp "$CE_TEST_CP" com.ce.ide.ui.ReadOnlyZoomTest
java -cp "$CE_TEST_CP" com.ce.ide.ui.PhotoRequestTest
java -cp "$CE_TEST_CP" com.ce.ide.ui.terminal.TerminalTest
java -cp "$CE_TEST_CP" com.ce.ide.core.WakePolicyTest
java -cp "$CE_TEST_CP" com.ce.ide.core.DeviceReaderTest
java -cp "$CE_TEST_CP" com.ce.ide.ssh.HostOrderTest
java -cp "$CE_TEST_CP" com.ce.ide.ssh.CompatibilityTest
java -cp "$CE_TEST_CP" com.ce.ide.ssh.TransferTarTest
java -cp "$CE_TEST_CP" com.ce.ide.update.UpdateTest
java -cp "$CE_TEST_CP" com.ce.ide.runtime.SkillDistributionTest
java -cp "$CE_TEST_CP" com.ce.ide.bridge.PluginSkillsTest
java -cp "$CE_TEST_CP" com.ce.ide.bridge.ChromiumPanelTest
"$python" tests/ssh/fixture.py
java -cp "$CE_TEST_CP" com.ce.ssh.SessionTest
