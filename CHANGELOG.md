# Changelog

## 1.0.0 — 2026-12-31

First production-ready release. Highlights over the initial commit:

### Browser (GhostShell)
- **Live mode**: JavaScript-capable sandboxed proxy with per-profile cookie jars, WebSocket relay, Range streaming, userscript/CSS injection and page-console diagnostics
- HTTP/2 upstream (fixes Wikimedia "Too Many Reqs"), bot-protection detection with graceful fallback, smarter per-site defaults
- Per-site JavaScript block and extension rules now have a real effect; honest routing/DoH labels; "Clear site data" per profile
- Reader: AI **Translate** (20 languages)

### AI
- Streaming Co-Pilot (SSE) with Cancel and token usage; review-before-apply for agent actions; prompt-injection fencing; steering fix; non-overlapping mission polling; configurable model chain with automatic fallbacks, timeouts and retries; `/api/ai/status`

### Security & data safety
- Vault secrets no longer persist as plaintext clips; clipboard auto-clear; PBKDF2 600k; idle auto-lock; lock-race guard; updater-form saves; quote-aware CSV import
- Server binds to localhost; optional access token; per-category rate limits; async errors no longer crash the process; data dir moved out of `dist/`; CSP/security headers; server bundle no longer served
- Fixed command injection in generated curl commands, Dev Forge crash on non-localhost HTTP, silent storage-quota data loss, and a one-request remote crash (`/api/research/ai-scrape`)

### Platform
- Linux and Termux installers (`install.sh`), launcher, menu entry, systemd user service, Termux boot script
- Installable PWA (manifest + service worker + icon set)
- 13 interface languages with RTL
- Tests (23), CI on Node 20/22/24, release pipeline with prebuilt tarball, GitHub Pages homepage
