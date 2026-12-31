# GhostShell browser

GhostShell is Cyberdeck's multi-account browser. Each **profile** (container) has its own tabs, bookmarks, notes — and, in Live mode, its own isolated cookie jar on the server.

## Rendering modes

| Mode | How it works | Best for |
| --- | --- | --- |
| **Live** | Server-side proxy that keeps the site's JavaScript. HTML, CSS, scripts, fonts and media are rewritten to go through your server; an injected shim tunnels `fetch`/XHR/WebSockets and dynamically inserted scripts. | Wikipedia, news sites, documentation, forums, search engines, most SPAs |
| **Lite** | Server-side rendering with all scripts removed (fast, private). YouTube, Reddit and Bluesky get dedicated readers. | YouTube, Reddit, Bluesky, script-heavy trackers |
| **Direct** | The raw site in an iframe. | Sites that allow embedding |
| **Reader** | Clean extracted text; one-click **Summarize**, **Translate** (20 languages), save offline, export `.md` | Long articles |
| **Links** | Every outbound link and heading, clickable inside GhostShell | Research |

GhostShell chooses automatically: YouTube, Reddit and Bluesky open in Lite; sites with bot protection fall back with a notice; everything else opens in Live. You can switch at any time from the mode bar.

## Privacy and security model

- Proxied pages run inside an **opaque-origin sandbox**. They cannot read Cyberdeck's storage, the vault, or call Cyberdeck's API.
- Cookies are kept **per profile, in server memory only**. Logging into a site in profile `G1` does not leak into `G2`. Cookies disappear when the server restarts.
- Every upstream request passes an SSRF guard: loopback, private (RFC 1918), link-local, CGNAT and metadata addresses are refused; redirects are re-validated.
- The **Ad shield** blocks known ad/tracking hosts; the **blocklist** blocks domains you choose.
- Per-site permissions (Settings ⟶ Site permissions) can force **Lite** for a site by setting *JavaScript* to *Block*.
- Extensions (CSS or userscripts) are injected into Live pages of the profiles they are scoped to.

## Controls

- Omnibox: URLs or search terms (DuckDuckGo, Google, Brave or Startpage).
- `Ctrl+Shift+T` reopen closed tab · `Ctrl+F` find in page · `F12` DevTools · profile switch, user-agent, routing, DoH, ad shield, zoom.
- **Session** saves and restores a whole set of tabs per profile; **Vault** shows logins and 2FA codes for the current profile.
- **AI Panel**: summarize, draft or chat about the current page.

## Routing and DNS labels

The per-tab **routing** selector and per-profile **DNS** selector are real when configured on the server:

- *Tor SOCKS5* → set `TOR_PROXY=socks5://127.0.0.1:9050` (run Tor on the same machine, `Socks5Port 0.0.0.0:9050` is not needed — localhost is fine).
- *WARP WireGuard* → set `WARP_PROXY=socks5://127.0.0.1:40000` after `warp-cli mode proxy && warp-cli connect`.
- *DNS-over-HTTPS* → set `DOH_PROVIDER=cloudflare|google|quad9|adguard|<https url>`; the server then resolves names through that resolver.

When a proxy is not configured the selector shows *(not set up)* and requests go out directly.

## What Live mode cannot do

Sites that check their own top-level origin (`window.top`) or run JavaScript bot challenges — X/Twitter, Instagram, ChatGPT, YouTube's app shell, Reddit — do not render in Live mode. Use their Lite/Reader views or open them externally; this is a deliberate browser security boundary, not a bug.
