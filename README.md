# Cyberdeck

**A portable terminal workspace for Linux and Android: multi-account container browsing, an encrypted vault, 2FA, DNS/header auditing, a media pipeline builder and an AI co-pilot — in one self-hosted app.**

[![CI](https://github.com/viral-vision-media/cyberdeck/actions/workflows/ci.yml/badge.svg)](https://github.com/viral-vision-media/cyberdeck/actions/workflows/ci.yml)
[![Release](https://github.com/viral-vision-media/cyberdeck/releases)](https://github.com/viral-vision-media/cyberdeck/releases)
[![License: MIT](https://img.shields.io/badge/License-MIT-22D3EE.svg)](LICENSE)

![GhostShell Live mode](docs/img/ghostshell-live.jpg)

Cyberdeck runs as a small Node.js server on your own machine (Linux PC, laptop, Raspberry Pi, or an Android phone with [Termux](https://termux.dev)) and opens in your browser. Nothing is hosted anywhere else: your data stays in your browser's storage, your vault is encrypted with a passphrase only you know, and the only outbound connections are the websites you visit and (optionally) the Gemini API.

---

## Quick start

### Linux

```bash
# from a release tarball (https://github.com/viral-vision-media/cyberdeck/releases) or a git clone:
tar -xzf cyberdeck-1.0.0-linux-x64.tar.gz && cd cyberdeck   # or: git clone https://github.com/viral-vision-media/cyberdeck && cd cyberdeck
./install.sh          # installs dependencies, builds, creates the `cyberdeck` launcher and a menu entry
cyberdeck             # starts the server and opens http://127.0.0.1:3000
```

`./install.sh --service` also installs a systemd **user** service so the server is always running; the launcher then just opens the browser. See [docs/LINUX.md](docs/LINUX.md).

### Android (Termux)

```bash
pkg update && pkg install -y git nodejs
git clone https://github.com/viral-vision-media/cyberdeck && cd cyberdeck
bash install.sh          # Termux is detected automatically
cyberdeck                # starts the server and opens your browser
```

Then in Chrome open `http://127.0.0.1:3000` → menu → **Add to Home screen** for a full-screen, installable app. `bash install.sh --boot` starts Cyberdeck when the phone boots (needs `pkg install termux-boot`). See [docs/ANDROID.md](docs/ANDROID.md).

### Enable the AI (optional)

Neural Co-Pilot, missions and page translation need a free Gemini API key. Put it in `~/.cyberdeck/env`:

```bash
GEMINI_API_KEY=your_key_here
```

Restart with `cyberdeck`. Everything else works without a key.

### Requirements

- Node.js 20 or newer (installed automatically by `install.sh` when possible)
- A modern browser (Chrome, Firefox, Edge, Safari). For the vault and clipboard features open Cyberdeck via `http://localhost` / `http://127.0.0.1` or HTTPS — browsers only expose WebCrypto and the clipboard on secure origins.

---

## What's inside

| Module | What it does |
| --- | --- |
| **Bridge Deck** | Tab matrix across every profile, automation macros, focus timer, scratchpad, system controls |
| **GhostShell** | Multi-account container browser with profiles, tabs, bookmarks, history, sessions, ad shield, per-site permissions, extensions, and a JavaScript-capable **Live** mode (see below) |
| **Research Lab** | Scraper, batch extractor, AI synthesis of multiple sources, trend feeds |
| **Neural Co-Pilot** | Streaming chat/summarizer/briefing/code helper, 4-lane parallel runner, lead extractor, agent planner with review-before-apply, long-running autonomous missions with steering and budgets |
| **Leads & Sheets** | AI contact extraction, editable sheet, CSV and Markdown export |
| **Dev Forge** | JWT decoder, SHA/HMAC hashes, JSON, regex tester, chmod calculator, UUID/password generators |
| **Blackbox Vault** | AES-256-GCM vault (PBKDF2-SHA256, 600k iterations) for logins, API keys, TOTP 2FA codes, notes and recovery codes; RAM-only session mode; idle auto-lock |
| **Netrunner Suite** | DNS-over-HTTPS lookups, exit-IP and resolver race, HTTP header security audit, LAN map, CyberShell terminal |
| **Memory Bank** | 20-slot clipboard memory; secrets copied from the vault expire after 60 seconds and are never written to disk |
| **Media Ripper** | yt-dlp / FFmpeg pipeline builder for Linux and Termux (copy-paste commands) |
| **Field HUD** | Device telemetry, battery, network, audio spectrum, camera snapshot |
| **Trade Deck** | MetaTrader 5 and paper trading: candlestick charts with overlays, full technical and fundamental analysis (incl. economic calendar and news filter), four strategies, risk-managed orders with mandatory stops, partial profits, trailing and time stops, an autonomous agent with daily-loss/drawdown halts, backtesting, trade journal and an AI analyst (Gemini vision) — demo-first, real money locked by default. See [docs/TRADING.md](docs/TRADING.md) |
| **Blackout Core** | Offline reference archive (Linux, Termux, networking, security) and `.deck` workspace backups |

The interface is available in 13 languages (English, Español, Français, Deutsch, Português, Русский, العربية with RTL, हिन्दी, বাংলা, 中文, 日本語, 한국어, Bahasa Indonesia), and the AI answers in the language you pick.

---

## GhostShell: the browser

Websites are rendered inside Cyberdeck in three ways, and GhostShell picks the best one per site:

- **Live** *(new)* — a JavaScript-capable proxy. The site's HTML, scripts, styles, fonts and media are rewritten to flow through your local server; a small injected shim tunnels `fetch`, `XMLHttpRequest`, WebSockets and dynamically inserted scripts so modern SPAs keep working. Wikipedia, Hacker News, GitHub, BBC, Bing, documentation sites, forums and most content sites render fully with their scripts.
- **Lite** — a fast, script-free rendering (the classic mode), with dedicated readers for YouTube, Reddit and Bluesky. Default for those three sites and for sites whose bot protection blocks Live.
- **Direct** — the raw site in an iframe for sites that allow embedding; **Reader** extracts clean text (with one-click **AI translation**), and **Links** lists every outbound link.

Security model: proxied pages run in an **opaque-origin sandbox** (iframe `sandbox` + CSP `sandbox`), so they can never read Cyberdeck's storage, vault or API. Each profile has its **own cookie jar on the server** (in memory only), so multi-account sessions stay separate. Everything is guarded against server-side request forgery (loopback, private and link-local addresses are blocked). Details and limits: [docs/BROWSER.md](docs/BROWSER.md).

---

## Trade Deck: trading with MetaTrader 5

Trade Deck connects Cyberdeck to your MetaTrader 5 terminal through an Expert Advisor that ships with the repo (`mql5/CyberdeckBridge.mq5`) — MetaTrader's own, officially supported automation mechanism. On top of it sits a risk-first trading engine:

- **Full technical analysis** on every completed candle: EMA 20/50/200, RSI, MACD, Stochastic, Stochastic RSI, Williams %R, CCI, MFI, OBV, ADX, ATR (with percentile and squeeze detection), Bollinger, Donchian, Supertrend, Parabolic SAR, Ichimoku, VWAP, market structure (HH/HL/LH/LL), RSI/MACD divergences, a higher-timeframe trend read, swing support/resistance, daily pivots and 20+ candlestick patterns — with toggleable chart overlays and an RSI/MACD pane.
- **Fundamentals**: Fear & Greed, funding, open interest, long/short and taker ratios for crypto, plus an economic calendar (MetaTrader's built-in one or Finnhub) with a news blackout that keeps the agent out of high-impact events.
- **Four strategies** (Confluence, Trend Rider, Range Reversal, Breakout Hunter), each explaining its reasons, stop and targets.
- **Risk management enforced by the server**: stop-loss on every order (blend, ATR, swing or percent stops), position sizing by risk %, daily-loss and drawdown halts, daily profit target, trade limit, volatility filter, break-even and ATR trailing stops with configurable triggers, partial profit taking, time stop, cooldown after losses.
- **Autonomous agent** you start and stop with one click; it decides once per candle and journals every trade *and* every skipped trade with the reason.
- **AI analyst** with Gemini's vision model: chart review of the trading and higher timeframe (advisor or required second opinion), a text market brief, and a hold / close / tighten check on open positions.
- **Backtesting** with equity curve, win rate, profit factor, expectancy and drawdown, selectable stop types; a trade journal with CSV export.
- **Paper broker** with live public crypto prices for testing without an account. **Real-money accounts stay locked** until you explicitly unlock them for a session.

No strategy wins every trade — the module is built to keep losses small and measurable. Setup guide and honest limits: [docs/TRADING.md](docs/TRADING.md).

## Configuration

All settings live in `~/.cyberdeck/env` (created by the installer) or environment variables:

| Variable | Purpose |
| --- | --- |
| `GEMINI_API_KEY` | Enables Neural Co-Pilot, missions, translation |
| `GEMINI_MODEL`, `GEMINI_FALLBACK_MODELS`, `GEMINI_TIMEOUT_MS`, `GEMINI_THINKING_LEVEL` | AI model chain, timeout (default 60 s) and reasoning level |
| `PORT` (default `3000`), `HOST` (default `127.0.0.1`) | Where the server listens. Set `HOST=0.0.0.0` to reach it from other devices on your network — **and** set `CYBERDECK_TOKEN`. |
| `CYBERDECK_TOKEN` | Access token required by every API call (open `http://host:3000/?token=…`). Strongly recommended whenever the server is not bound to localhost. |
| `CYBERDECK_DATA_DIR` | Where mission data is stored (default `~/.cyberdeck/server`) |
| `TOR_PROXY` (e.g. `socks5://127.0.0.1:9050`) | Makes the **Tor SOCKS5** profile routing real |
| `WARP_PROXY` (e.g. `socks5://127.0.0.1:40000`) | Makes the **WARP WireGuard** profile routing real (`warp-cli mode proxy`) |
| `DOH_PROVIDER` (`cloudflare` \| `google` \| `quad9` \| `adguard` \| URL) | The server resolves names over DNS-over-HTTPS |
| `CYBERDECK_MT5_HOST`, `CYBERDECK_MT5_PORT` (default `127.0.0.1:7700`), `CYBERDECK_MT5_TOKEN` | Local socket the MetaTrader 5 Expert Advisor connects to; the token is generated per start when not set |

More: [docs/CONFIGURATION.md](docs/CONFIGURATION.md).

---

## Security notes

- The vault is encrypted in your browser before anything is written to disk; the passphrase never leaves the page. Secrets copied from the vault are marked sensitive: they vanish from Memory Bank after 60 s and the clipboard is cleared (when the browser allows reading it back).
- The server binds to `127.0.0.1` by default. On a shared or untrusted network, always set `CYBERDECK_TOKEN` before changing `HOST`.
- Report issues privately: see [SECURITY.md](SECURITY.md).

## Known limitations (honest list)

- Live mode cannot defeat sites that use aggressive bot protection or check their own top-level origin (X/Twitter, Instagram, ChatGPT, YouTube's app shell, Reddit). Those fall back to Lite renderers, Reader, or opening externally.
- Logging into accounts inside Live mode works for many sites but cookies are kept in memory only (lost on server restart) and are not synced with your real browser.
- "WARP WireGuard" routing requires a running WARP proxy; Cyberdeck does not implement the WireGuard protocol itself.
- Trade Deck's MetaTrader Expert Advisor was tested against a protocol-accurate simulator, not compiled in MetaEditor during development; compile it in MetaEditor (F7) and report any message. No strategy or AI review can guarantee profitable trades.
- The Android experience is a Termux-hosted server plus an installable web app — there is no native APK.

## Development

```bash
npm install
npm run dev          # dev server with Vite HMR
npm run typecheck && npm test && npm run build
npm start            # production server from dist/
```

Architecture: Express + Vite/React 19 + TypeScript (trading engine in `server/trading/`, pure functions with 29 dedicated tests). Server code in `server.ts` and `server/` (Live proxy, cookie jars, upstream networking, AI client, mission engine, SSRF guard). Tests use Node's built-in test runner (`tests/`). Contributions welcome — see [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE) © 2026 viral-vision-media
