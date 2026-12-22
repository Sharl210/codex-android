#!/usr/bin/env bash
if [[ "$PKG" = com.ce.ide ]]; then
    . "$BUILD_DIR/lib/signing.sh"
    bash "$PROJECT/linux/build.sh" "$BUILD_DIR/staging/linux" aarch64
    sign_android_package "$BUILD_DIR/staging/linux/aligned.apk" "$STAGE_ASSETS/codex-linux.apk"
    run_apksigner verify "$STAGE_ASSETS/codex-linux.apk"
fi
