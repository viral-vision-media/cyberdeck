#!/usr/bin/env bash
# Cyberdeck installer for Linux and Android (Termux).
#
#   ./install.sh                 install into the current directory and create a launcher
#   ./install.sh --service       also install + start a systemd user service (Linux)
#   ./install.sh --boot          also start Cyberdeck when Termux boots (needs termux-boot)
#   ./install.sh --no-build      skip `npm run build` (dist/ must already exist)
#   ./install.sh --uninstall     remove launcher / menu entry / service (keeps your data)
#   ./install.sh --uninstall --purge   ... and delete ~/.cyberdeck (vault data, missions, logs)
#
# Everything is per-user: no root required except for installing Node.js itself.
set -euo pipefail

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DATA_HOME="${CYBERDECK_HOME:-$HOME/.cyberdeck}"
BIN_DIR="${HOME}/.local/bin"
SERVICE_NAME="cyberdeck"
PORT_DEFAULT=3000
DO_SERVICE=0 DO_BOOT=0 DO_BUILD=1 DO_UNINSTALL=0 DO_PURGE=0

is_termux() { [[ -n "${TERMUX_VERSION:-}" || "${PREFIX:-}" == /data/data/com.termux* ]]; }
log() { printf '\033[1;36m==> \033[0m%s\n' "$*"; }
warn() { printf '\033[1;33m[!] \033[0m%s\n' "$*" >&2; }
fail() { printf '\033[1;31m[x] \033[0m%s\n' "$*" >&2; exit 1; }

for arg in "$@"; do
  case "$arg" in
    --service) DO_SERVICE=1 ;;
    --boot) DO_BOOT=1 ;;
    --no-build) DO_BUILD=0 ;;
    --uninstall) DO_UNINSTALL=1 ;;
    --purge) DO_PURGE=1 ;;
    -h|--help) sed -n '2,12p' "$0"; exit 0 ;;
    *) fail "Unknown option: $arg (try --help)" ;;
  esac
done

if is_termux; then
  BIN_DIR="${PREFIX}/bin"
  SERVICE_NAME=""
  DO_SERVICE=0
fi

# ----------------------------------------------------------------------------- uninstall
if [[ $DO_UNINSTALL -eq 1 ]]; then
  if [[ -n "$SERVICE_NAME" ]] && command -v systemctl >/dev/null 2>&1; then
    systemctl --user disable --now "$SERVICE_NAME" >/dev/null 2>&1 || true
    rm -f "$HOME/.config/systemd/user/$SERVICE_NAME"
  fi
  rm -f "$BIN_DIR/cyberdeck" "$HOME/.local/share/applications/cyberdeck.desktop" "$HOME/.local/share/icons/cyberdeck.png"
  rm -f "$HOME/.termux/boot/start-cyberdeck.sh"
  if [[ $DO_PURGE -eq 1 ]]; then
    rm -rf "$DATA_HOME"
    log "Removed $DATA_HOME (all local data)."
  fi
  log "Cyberdeck launcher removed. Your data in $DATA_HOME was kept (use --purge to delete it)."
  exit 0
fi

# ----------------------------------------------------------------------------- node
node_major() { node -v 2>/dev/null | sed 's/^v//' | cut -d. -f1; }
if ! command -v node >/dev/null 2>&1 || [[ "$(node_major)" -lt 20 ]]; then
  log "Node.js >= 20 is required."
  if is_termux; then
    pkg update -y && pkg install -y nodejs git
  elif command -v apt-get >/dev/null 2>&1; then
    sudo apt-get update -y && sudo apt-get install -y nodejs npm
  elif command -v dnf >/dev/null 2>&1; then
    sudo dnf install -y nodejs npm
  elif command -v pacman >/dev/null 2>&1; then
    sudo pacman -S --noconfirm nodejs npm
  elif command -v apk >/dev/null 2>&1; then
    sudo apk add nodejs npm
  elif command -v nix-env >/dev/null 2>&1; then
    nix-env -iA nixpkgs.nodejs
  else
    fail "Could not install Node.js automatically. Install Node 20+ (https://nodejs.org) and re-run."
  fi
fi
log "Node $(node -v), npm $(npm -v)"

# ----------------------------------------------------------------------------- build
cd "$APP_DIR"
[[ -f package.json ]] || fail "Run this script from inside the Cyberdeck folder (package.json not found)."
# Release tarballs ship a prebuilt dist/ without the TypeScript sources: skip the build there
# and install runtime dependencies only.
PREBUILT=0
if [[ -f dist/server.mjs && ! -f vite.config.ts ]]; then PREBUILT=1; DO_BUILD=0; fi
log "Installing dependencies…"
if [[ -f package-lock.json ]]; then
  if [[ $PREBUILT -eq 1 ]]; then npm ci --omit=dev --no-audit --no-fund; else npm ci --no-audit --no-fund; fi
else
  if [[ $PREBUILT -eq 1 ]]; then npm install --omit=dev --no-audit --no-fund; else npm install --no-audit --no-fund; fi
fi
if [[ $DO_BUILD -eq 1 ]]; then
  log "Building…"
  npm run build
else
  log "Using the prebuilt bundle in dist/."
fi
[[ -f dist/server.mjs && -f dist/index.html ]] || fail "Build output missing (dist/). Run 'npm run build' and check for errors."

# ----------------------------------------------------------------------------- config file
mkdir -p "$DATA_HOME"
ENV_FILE="$DATA_HOME/env"
if [[ ! -f "$ENV_FILE" ]]; then
  cat >"$ENV_FILE" <<EOF
# Cyberdeck runtime environment. Uncomment what you need.
# GEMINI_API_KEY=your_key_here            # enables Neural Co-Pilot, missions and translation
# PORT=$PORT_DEFAULT                      # default $PORT_DEFAULT
# HOST=127.0.0.1                          # use 0.0.0.0 to share on your LAN (set CYBERDECK_TOKEN too)
# CYBERDECK_TOKEN=change-me               # access token required when reachable from other devices
# GEMINI_MODEL=gemini-helium              # optional model override
# TOR_PROXY=socks5://127.0.0.1:9050       # makes "Tor SOCKS5" profile routing real
# WARP_PROXY=socks5://127.0.0.1:40000     # makes "WARP WireGuard" profile routing real (warp-cli mode proxy)
# DOH_PROVIDER=cloudflare                 # cloudflare | google | quad9 | adguard | https://…/dns-query
EOF
  chmod 600 "$ENV_FILE"
  log "Created $ENV_FILE — add GEMINI_API_KEY there to enable the AI features."
fi

# ----------------------------------------------------------------------------- launcher
mkdir -p "$BIN_DIR"
cat >"$BIN_DIR/cyberdeck" <<EOF
#!/usr/bin/env bash
# Cyberdeck launcher: starts the server if needed, then opens the workspace.
set -euo pipefail
APP_DIR="$APP_DIR"
DATA_HOME="$DATA_HOME"
[[ -f "\$DATA_HOME/env" ]] && set -a && . "\$DATA_HOME/env" && set +a
PORT="\${PORT:-$PORT_DEFAULT}"
URL="http://127.0.0.1:\${PORT}"
if ! curl -fsS "\$URL/api/health" >/dev/null 2>&1; then
  mkdir -p "\$DATA_HOME"
  cd "\$APP_DIR"
  if command -v setsid >/dev/null 2>&1; then
    NODE_ENV=production setsid nohup node dist/server.mjs >>"\$DATA_HOME/server.log" 2>&1 </dev/null &
  else
    NODE_ENV=production nohup node dist/server.mjs >>"\$DATA_HOME/server.log" 2>&1 </dev/null &
  fi
  for _ in \$(seq 1 40); do
    curl -fsS "\$URL/api/health" >/dev/null 2>&1 && break
    sleep 0.25
  done
fi
if curl -fsS "\$URL/api/health" >/dev/null 2>&1; then
  echo "Cyberdeck is running at \$URL"
  if command -v termux-open-url >/dev/null 2>&1; then termux-open-url "\$URL"
  elif command -v xdg-open >/dev/null 2>&1; then xdg-open "\$URL" >/dev/null 2>&1 || true
  else echo "Open \$URL in your browser."; fi
else
  echo "Cyberdeck failed to start — see \$DATA_HOME/server.log" >&2
  exit 1
fi
EOF
chmod 755 "$BIN_DIR/cyberdeck"
log "Launcher installed: $BIN_DIR/cyberdeck"

# ----------------------------------------------------------------------------- desktop entry (Linux)
if ! is_termux && [[ -d "$HOME/.local/share" || -w "$HOME" ]]; then
  mkdir -p "$HOME/.local/share/applications" "$HOME/.local/share/icons"
  cp -f "$APP_DIR/public/icon-512.png" "$HOME/.local/share/icons/cyberdeck.png" 2>/dev/null || true
  cat >"$HOME/.local/share/applications/cyberdeck.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=Cyberdeck
Comment=Portable terminal workspace: container browser, encrypted vault, 2FA, audits, media pipeline and AI co-pilot
Exec=$BIN_DIR/cyberdeck
Icon=$HOME/.local/share/icons/cyberdeck.png
Terminal=false
Categories=Utility;Development;Security;
Keywords=browser;vault;2fa;dns;privacy;ai;termux;
StartupWMClass=Cyberdeck
EOF
  log "Menu entry created."
fi

# ----------------------------------------------------------------------------- systemd user service
if [[ $DO_SERVICE -eq 1 ]]; then
  command -v systemctl >/dev/null 2>&1 || fail "systemctl not available; use the launcher without --service."
  mkdir -p "$HOME/.config/systemd/user"
  cat >"$HOME/.config/systemd/user/$SERVICE_NAME" <<EOF
[Unit]
Description=Cyberdeck workspace server
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
WorkingDirectory=$APP_DIR
EnvironmentFile=-$DATA_HOME/env
Environment=NODE_ENV=production
Environment=CYBERDECK_DATA_DIR=$DATA_HOME/server
ExecStart=$(command -v node) $APP_DIR/dist/server.mjs
Restart=on-failure
RestartSec=3

[Install]
WantedBy=default.target
EOF
  systemctl --user daemon-reload
  systemctl --user enable --now "$SERVICE_NAME"
  log "systemd user service '$SERVICE_NAME' enabled and started."
fi

# ----------------------------------------------------------------------------- termux boot
if [[ $DO_BOOT -eq 1 ]]; then
  is_termux || fail "--boot only applies to Termux (Android)."
  command -v termux-boot >/dev/null 2>&1 || warn "termux-boot is not installed (pkg install termux-boot); the boot script was written but will not run until it is."
  mkdir -p "$HOME/.termux/boot"
  cat >"$HOME/.termux/boot/start-cyberdeck.sh" <<EOF
#!/data/data/com.termux/files/usr/bin/sh
termux-wake-lock 2>/dev/null || true
export NODE_ENV=production
export CYBERDECK_DATA_DIR="$DATA_HOME/server"
cd "$APP_DIR" && nohup node dist/server.mjs >>"$DATA_HOME/server.log" 2>&1 &
EOF
  chmod 755 "$HOME/.termux/boot/start-cyberdeck.sh"
  log "Boot script installed."
fi

echo
log "Done. Run 'cyberdeck' to start Cyberdeck and open it in your browser."
if is_termux; then
  echo "   Tip: in Chrome open http://127.0.0.1:$PORT_DEFAULT → menu → 'Add to Home screen' for a full-screen app."
fi
echo "   Configure AI and network options in $ENV_FILE"
