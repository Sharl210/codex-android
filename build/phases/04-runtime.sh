#!/usr/bin/env bash
#
# 04-runtime.sh - assemble assets/runtime/{bin,certs,seed,host,bundled-skills}.

log "[2/11] assemble assets/runtime/{bin,certs,seed,host,bundled-skills}"
mkdir -p "$RT/bin" "$RT/certs" "$RT/seed" "$RT/host" "$RT/bundled-skills"

for tool in "$TOOLS_SRC_DIR"/*; do
    [ -e "$tool" ] || continue
    cp -f "$tool" "$RT/bin/"
done

cp -r "$HOST_SRC_DIR/." "$RT/host/"
if [ -n "${CE_RUNTIME_CANDIDATE:-}" ]; then
    candidate_host="$CE_RUNTIME_CANDIDATE/host"
    cp -f "$candidate_host/"{extension.js,package.json,webview-index.json,LICENSE.md,app-data-worker.js} "$RT/host/"
    for subdir in resources webview; do
        if [ -d "$candidate_host/$subdir" ]; then
            mkdir -p "$RT/host/$subdir"
            cp -r "$candidate_host/$subdir/." "$RT/host/$subdir/"
        fi
    done
fi
for skill in "$SKILLS_SRC_DIR"/*; do
    [ -d "$skill" ] || continue
    name="${skill##*/}"
    [[ "${name,,}" != credentials ]] || continue
    cp -r "$skill" "$RT/bundled-skills/"
done
cp -f "$CERTS_DIR"/* "$RT/certs/"
cp -f "$SEED_DIR"/* "$RT/seed/"
chmod 755 "$RT/bin"/* "$RT/host/codex-serve.cjs" 2>/dev/null || true
