# Contributing

Thanks for helping improve Cyberdeck.

1. Fork and clone, then `npm install`.
2. Make your change. Run `npm run typecheck`, `npm test` and `npm run build` — all three must pass (CI runs them on Node 20/22/24).
3. Add or update tests under `tests/` for anything behaviour-changing (Node's built-in test runner; no extra dependencies).
4. Open a pull request with a short description of what changed and why.

Guidelines: keep dependencies minimal, keep the Node 20 compatibility, do not add network calls to tests unless guarded by `NETWORK_TESTS=1`, and never commit secrets.
