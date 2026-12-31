# Changelog

## 1.2.0 — 2026-12-31

### Trade Deck: analysis
- Extended indicator set: Ichimoku (9, 26, 52) with cloud and Chikou span, Supertrend, Parabolic SAR, Donchian channel, Williams %R, CCI, Money Flow Index, On-Balance Volume trend, Stochastic RSI, ATR percentile and Bollinger squeeze detection
- RSI and MACD divergences against price swings, market-structure labelling (HH/HL/LH/LL with equal-top/bottom tolerance), 20+ candlestick patterns (harami, piercing line, dark cloud cover, tweezers, three inside up/down, rising/falling three methods, …)
- Higher-timeframe analysis (15m→1h, 1h→4h, 4h→1d, …) feeds the confluence score and the chart review; the UI shows a second chart and an indicator grid with bias colouring
- Chart overlays (Bollinger, EMA200, Supertrend, Ichimoku, Parabolic SAR, VWAP) with an RSI or MACD sub-pane

### Trade Deck: fundamentals
- Fear & Greed index, funding rate, open interest, long/short and taker ratios for crypto symbols; economic calendar from MetaTrader's built-in calendar (new EA `calendar` command, trade-server time converted to UTC) or Finnhub (`FINNHUB_API_KEY`)
- Sentiment score blended into the confluence score with a configurable weight; news blackout that blocks new entries around high-impact events; honest "not available" states when a source fails

### Trade Deck: trade management
- Stop types: blend (default), ATR only, swing, fixed percent — also selectable in backtests
- Partial close at a configurable R trigger, configurable break-even and trailing triggers and distance, time stop after N bars, daily profit target, max trades per day, volatility (ATR%) filter, slippage deviation for MetaTrader
- Expert Advisor: partial close (`lots` on `close`), `deviation` on `order`, swap and margin data in `symbol` output
- AI analyst: market brief (text) and per-position hold / close / tighten review; chart review now receives both timeframes plus the fundamental context and reports patterns, key levels and timeframe alignment

### Platform
- 15 new tests (67 total), including engine-level time-stop and partial-close cycles and fundamentals fixtures

## 1.1.0 — 2026-12-31

### Trade Deck (new module)
- MetaTrader 5 bridge through a shipped Expert Advisor (`mql5/CyberdeckBridge.mq5`): account, symbols, candles, ticks, positions, market orders with mandatory stops, modify, close, close-all, fill events and heartbeats
- Technical analysis (EMA, RSI, MACD, ADX, ATR, Bollinger, Stochastic, VWAP, swing levels, daily pivots, candlestick patterns) and four strategies with reasons, stops and targets
- Risk engine: sizing by risk %, daily-loss and drawdown halts, break-even and ATR trailing stops, cooldown after losses, spread filter, real-money lock with a confirmation phrase
- Autonomous agent loop with journal, paper broker on live public crypto prices, backtester with equity curve and statistics, CSV export
- AI chart review with Gemini vision (advisor or required mode)

### Browser
- Fill a saved login from the Blackbox Vault into a Live page (domain-checked), find in page for Live pages

### Platform
- Dependency-free PNG chart renderer for the vision-model review; 29 new tests (52 total)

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
