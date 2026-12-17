#!/usr/bin/env bash
#
# flags.sh - command-line parsing for Codex Android build.sh.

parse_args() {
    DEV_MODE=0
    LOCAL_SIGNED=0
    FORK_SIGNED=0
    NO_PATCH=0
    DRY_RUN=0
    for arg in "$@"; do
        case "$arg" in
            --dev)      DEV_MODE=1 ;;
            --local-signed) LOCAL_SIGNED=1 ;;
            --fork-signed) FORK_SIGNED=1 ;;
            --no-patch) NO_PATCH=1 ;;
            --dry-run)  DRY_RUN=1 ;;
            -h|--help)
                cat <<'EOF'
Usage: bash build.sh [--dev | --local-signed | --fork-signed]

Options:
  --dev       Build side-by-side Dev edition (com.ce.dev, Codex Dev, port 45198)
  --local-signed  Test the release package ID with a local debug certificate
  --fork-signed   Build com.ce.ide with the fork's pinned test signing certificate
  -h, --help  Show this help message
EOF
                exit 0
                ;;
            *) echo "unknown flag: $arg" >&2; exit 2 ;;
        esac
    done
    if [ "$((DEV_MODE + LOCAL_SIGNED + FORK_SIGNED))" -gt 1 ]; then
        echo "Choose only one build edition" >&2
        exit 2
    fi
    export DEV_MODE LOCAL_SIGNED FORK_SIGNED NO_PATCH DRY_RUN
}
