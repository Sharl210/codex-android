#!/usr/bin/env bash
#
# 09-sign.sh - zipalign and sign the APK with v1+v2+v3 signatures.

log "[10/11] zipalign + apksigner sign"
zipalign -f -p 4 "$BUILD_DIR/unaligned.apk" "$BUILD_DIR/aligned.apk"

sign_android_package "$BUILD_DIR/aligned.apk" "$OUT_APK"

if [ "$FORK_SIGNED" -eq 1 ]; then
    signer_details="$(run_apksigner verify --print-certs "$OUT_APK" 2>&1)"
    log "  APK signer details: $signer_details"
    signer="$(printf '%s\n' "$signer_details" | awk '/certificate SHA-256 digest:/ { print $NF; exit }')"
    embedded="$(run_apksigner verify --print-certs "$STAGE_ASSETS/codex-ssh.apk" | awk '/certificate SHA-256 digest:/ { print $NF }')"
    [ -n "$embedded" ] && [ "$embedded" = "$signer" ] || die "SSH package certificate mismatch"
    expected_signer="$(tr -d '\r\n' < "$CONFIG_DIR/fork-signing.sha256")"
    log "  APK signer SHA-256: ${signer:-missing}"
    log "  Expected signer SHA-256: $expected_signer"
    [ "$signer" = "$expected_signer" ] \
        || die "APK signer differs from the pinned fork certificate"
fi
