#!/usr/bin/env bash
# Build the release tarball locally (same as .github/workflows/release.yml).
#   scripts/release.sh            -> dist-release/cyberdeck-<version>-linux-x64.tar.gz (+ .sha256)
set -euo pipefail
cd "$(dirname "$0")/.."
VERSION="$(node -p "require('./package.json').version")"
OUT="dist-release"
rm -rf "$OUT" && mkdir -p "$OUT/pack/cyberdeck"
npm run typecheck
npm test
npm run build
cp -r dist docs mql5 package.json package-lock.json install.sh README.md LICENSE CHANGELOG.md SECURITY.md CONTRIBUTING.md "$OUT/pack/cyberdeck/"
cat >"$OUT/pack/cyberdeck/START-HERE.txt" <<EOF
Cyberdeck $VERSION (Linux / Android Termux)
1. cd cyberdeck && ./install.sh        # installs runtime deps, creates the launcher
2. cyberdeck                           # starts the server and opens the workspace
Add GEMINI_API_KEY in ~/.cyberdeck/env to enable the AI features.
Trade Deck: paper trading works out of the box; see docs/TRADING.md to connect MetaTrader 5 (mql5/CyberdeckBridge.mq5).
EOF
tar -czf "$OUT/cyberdeck-$VERSION-linux-x64.tar.gz" -C "$OUT/pack" cyberdeck
( cd "$OUT" && sha256sum "cyberdeck-$VERSION-linux-x64.tar.gz" > "cyberdeck-$VERSION-linux-x64.tar.gz.sha256" )
echo "Built:"
ls -la "$OUT"/*.tar.gz "$OUT"/*.sha256
