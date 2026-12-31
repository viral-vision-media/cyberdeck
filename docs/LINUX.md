# Cyberdeck on Linux

## Install

```bash
tar -xzf cyberdeck-1.0.0-linux-x64.tar.gz && cd cyberdeck   # or git clone https://github.com/viral-vision-media/cyberdeck && cd cyberdeck
./install.sh
cyberdeck
```

`install.sh` is per-user and needs no root unless Node.js itself has to be installed (it will use `sudo apt/dnf/pacman/apk` or `nix-env` when available). It:

1. installs dependencies with `npm ci` and builds `dist/`
2. writes `~/.cyberdeck/env` (your settings; created once, never overwritten)
3. creates `~/.local/bin/cyberdeck` — starts the server if needed, waits until it is healthy, opens your browser
4. adds a **Cyberdeck** entry to your applications menu

Make sure `~/.local/bin` is on your `PATH` (most distributions do this; otherwise add `export PATH="$HOME/.local/bin:$PATH"` to your `~/.bashrc`).

## Always-on service

```bash
./install.sh --service          # installs + starts a systemd *user* service named cyberdeck
systemctl --user status cyberdeck
journalctl --user -u cyberdeck -f
```

With the service running, `cyberdeck` only opens the browser. Edit `~/.cyberdeck/env`, then `systemctl --user restart cyberdeck`.

## Updating

```bash
cd cyberdeck && git pull            # or unpack the new tarball over the folder
./install.sh
```

Your workspace lives in the browser and your missions in `~/.cyberdeck/server`; both survive updates.

## Uninstall

```bash
./install.sh --uninstall             # launcher, menu entry, service
./install.sh --uninstall --purge    # also deletes ~/.cyberdeck (missions, logs, env)
```

## Sharing with other devices on your LAN

```bash
# ~/.cyberdeck/env
HOST=0.0.0.0
CYBERDECK_TOKEN=choose-a-long-random-string
```

Restart, then open `http://<your-ip>:3000/?token=choose-a-long-random-string` on the other device. Without the token the server refuses every API call, so nobody on the network can spend your AI quota or use the proxy. The vault only works on secure origins, so over plain HTTP on a LAN the vault/clipboard features are disabled — use a HTTPS reverse proxy (Caddy, nginx) if you need them remotely.
