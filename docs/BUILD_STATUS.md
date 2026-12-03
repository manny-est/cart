# Current checkpoint

Branch: main; implementation milestone commit is the commit containing this checkpoint (`git log -1`). Target main is unprotected; owner authorized direct commits/pushes. Baseline preserved.

Completed implementation: authoritative 60Hz fixed-step cart engine, steering/collision/fall/finish lifecycle, seeded protected route templates, transactional SQLite, strict identity/cooldown/retry admission, Fastify API, WebSockets, password sessions/CSRF/throttling, admin controls, bundled Three.js scene and feed/audio/headlights, Docker/Compose with isolated internal network and loopback port. Source scope converted in full.

Verification: 23 engine/API tests pass, including concurrent HTTP cooldown admission, driveable route checks over 48 seed/level combinations, restart persistence, geometry, administration and rejection semantics. Production dependency audit is clean after static plugin upgrade. Browser installed locally; visual walkthrough and Docker clean/restart verification are next. This is not release completion.

Remaining: inspect/fix actual browser visuals and synchronization, full 24-item acceptance walkthrough, clean-checkout Docker build and persistent-volume restart, complete README/API/asset license inventory and final handoff. No known external blocker.

Exact next action: run `npm run test:browser` (create browser walkthrough first), inspect screenshots, fix observed issues, then build Compose. Local tool Node is `/mnt/cart/tmp/node/bin/node`; add that bin to PATH for npm. Local .env (ignored, chmod 600) holds generated secrets; do not print values. No background agent work continues outside the active session.
