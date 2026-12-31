# Cyberdeck on Android (Termux)

Cyberdeck runs on Android through [Termux](https://github.com/termux/termux-app#installation) (install Termux from F-Droid or GitHub — the Play Store build is outdated). The app itself is a fast, installable web app.

## 1. Install

```bash
pkg update && pkg install -y git nodejs
git clone https://github.com/viral-vision-media/cyberdeck && cd cyberdeck
bash install.sh
```

`install.sh` detects Termux, installs Node.js if missing, builds Cyberdeck and creates the `cyberdeck` command in Termux's `bin`.

## 2. Run

```bash
cyberdeck
```

The server starts in the background and Android opens `http://127.0.0.1:3000` in your default browser.

## 3. Install as an app

In Chrome: menu ⟶ **Add to Home screen** (or **Install app**). Cyberdeck then launches full-screen with its own icon and the interface is cached for instant start.

Tips for phones:

- Keep Termux alive: run `termux-wake-lock`, and disable battery optimisation for Termux in Android settings.
- Start on boot: `pkg install termux-boot`, open the Termux:Boot app once, then `bash install.sh --boot`.
- The vault needs a secure origin: `http://127.0.0.1:3000` qualifies on Android too, so the vault, 2FA codes and clipboard features work.
- Storage for media: `termux-setup-storage` before using Media Ripper output paths.

## Updating

```bash
cd cyberdeck && git pull && bash install.sh
```
