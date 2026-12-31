# Configuration reference

All variables can be set in `~/.cyberdeck/env` (loaded by the launcher and the systemd service) or in the environment.

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `3000` | HTTP port |
| `HOST` | `127.0.0.1` | Bind address. `0.0.0.0` exposes the server to your network — set `CYBERDECK_TOKEN` too |
| `CYBERDECK_TOKEN` | unset | When set, every `/api` request must carry it (`Authorization: Bearer …` or `?token=`); the UI picks it from the URL and remembers it for the tab |
| `CYBERDECK_DATA_DIR` | `~/.cyberdeck/server` | Mission engine storage (atomic JSON writes) |
| `GEMINI_API_KEY` | unset | Enables all AI features |
| `GEMINI_MODEL` | `gemini-helium` | Primary model |
| `GEMINI_FALLBACK_MODELS` | `gemini-flash-latest,gemini-2.5-flash` | Tried in order when the primary model is missing or overloaded |
| `GEMINI_TIMEOUT_MS` | `60000` | Hard timeout per AI call |
| `GEMINI_THINKING_LEVEL` | `low` | Reasoning effort for planner/copilot calls |
| `TOR_PROXY` | unset | `socks5://host:port` or `http://host:port` used by the *Tor SOCKS5* routing mode |
| `WARP_PROXY` | unset | Proxy used by the *WARP WireGuard* routing mode |
| `DOH_PROVIDER` | system resolver | `cloudflare`, `google`, `quad9`, `adguard`, or an `https://…/dns-query` URL |
| `CYBERDECK_RATE_AI` | `60` | AI requests per minute per client |
| `CYBERDECK_RATE_BROWSER` | `2400` | Proxy requests per minute per client |
| `CYBERDECK_RATE_API` | `240` | Other API requests per minute per client |
| `NODE_ENV` | `development` | `production` serves the built app (what the launcher uses) |
| `CYBERDECK_MT5_HOST` | `127.0.0.1` | Address of the Trade Deck socket for the MetaTrader 5 Expert Advisor |
| `CYBERDECK_MT5_PORT` | `7700` | Trade Deck bridge port |
| `CYBERDECK_MT5_TOKEN` | random | Shared secret the EA must present (shown in Trade Deck → Connection) |
| `CYBERDECK_PUBLIC_DATA_URL` | `https://api.binance.com` | Public market data for the paper broker |

## Reverse proxy (HTTPS)

Cyberdeck works behind Caddy/nginx. Example Caddyfile:

```
deck.example.com {
    reverse_proxy 127.0.0.1:3000
}
```

The Live proxy derives its public origin from `X-Forwarded-Proto`/`Host`, so set those in nginx (`proxy_set_header Host $host; proxy_set_header X-Forwarded-Proto $scheme;`). Always set `CYBERDECK_TOKEN` for a publicly reachable instance.
