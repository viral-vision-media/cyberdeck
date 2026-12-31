# Security policy

## Reporting a vulnerability

Please do not open a public issue for security problems. Use GitHub's private **Report a vulnerability** form on this repository, or contact the maintainer directly. You can expect an initial response within a few days.

## Scope

Of particular interest: the GhostShell Live proxy (`server/liveProxy.ts`, `server/liveShim.ts`), the SSRF guard, cookie isolation, the vault (`src/lib/crypto.ts`, `src/context/DeckContext.tsx`), and the access-token / rate-limit middleware in `server.ts`.

## Design guarantees

- Proxied web content runs in an opaque-origin sandbox and cannot access Cyberdeck's origin.
- Upstream requests refuse loopback/private/link-local targets and re-validate redirects.
- The vault ciphertext is produced in the browser (AES-256-GCM, PBKDF2-SHA256 600k); the server never sees vault data.
- The server binds to localhost by default; network exposure requires an explicit `HOST` change and should be paired with `CYBERDECK_TOKEN`.
