#!/usr/bin/env bash
#
# 06-rjava.sh - generate R.java in package $PKG (com.ce.ide) for both normal and --dev builds.

log "[6/11] aapt: generate R.java (minSdk=$MIN_API, targetSdk=$TARGET_SDK)"
aapt2 compile --dir "$TARGET_RES" -o "$BUILD_DIR/staging/app-res.zip"
aapt2 link --allow-reserved-package-id --package-id 0x7e --custom-package "$PKG" \
    --min-sdk-version "$MIN_API" --target-sdk-version "$TARGET_SDK" \
    --java "$GEN_DIR" --manifest "$TARGET_MANIFEST" -I "$MANIFEST_JAR" \
    -o "$BUILD_DIR/staging/app.apk" "$BUILD_DIR/staging/app-res.zip"
