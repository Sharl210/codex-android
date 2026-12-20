#!/usr/bin/env bash
#
# 07-javac.sh - compile Codex Android Java host sources + generated R/BuildConfig (UTF-8).

log "[7/11] javac (UTF-8)"
SSH_DEPS="$BUILD_DIR/staging/ssh/deps"
mkdir -p "$SSH_DEPS"
"$PYTHON_BIN" "$BUILD_DIR/ssh-deps.py" "$SSH_DEPS"
mapfile -d '' JAVA_SOURCES < <(find "$JAVA_DIR" "$PROJECT/ssh/src" -name '*.java' -print0 | sort -z)
[ "${#JAVA_SOURCES[@]}" -gt 0 ] || die "no java sources under $JAVA_DIR"
mapfile -d '' GEN_SOURCES < <(find "$GEN_DIR" -name '*.java' -print0 | sort -z)
[ "${#GEN_SOURCES[@]}" -gt 0 ] || die "no generated sources under $GEN_DIR"

log "  compiling ${#JAVA_SOURCES[@]} app sources + ${#GEN_SOURCES[@]} generated sources"
javac -encoding UTF-8 -J-Dfile.encoding=UTF-8 -J-Dsun.jnu.encoding=UTF-8 \
    -d "$OBJ_DIR" \
    -cp "$ANDROID_JAR:$SSH_DEPS/*" \
    "${GEN_SOURCES[@]}" \
    "${JAVA_SOURCES[@]}"
