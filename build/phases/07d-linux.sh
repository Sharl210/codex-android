#!/usr/bin/env bash
"$PYTHON_BIN" "$PROJECT/linux/stage.py" aarch64 "$BUILD_DIR/staging/linux"
mkdir -p "$STAGE_ASSETS/linux"
cp "$BUILD_DIR/staging/linux/assets/"* "$STAGE_ASSETS/linux/"
