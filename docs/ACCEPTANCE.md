# Release acceptance

All 24 acceptance criteria passed on December 3, 2026. Branch: `main`. Fully tested application source: `2d09b310806392e427ba5676390663a18a27b05499b39fc32f827835b99356e9`. The final handoff adds verification improvements, focused tests and operating documentation. Its only later runtime refinement removes an unrequested one-day configuration ceiling and explicitly rejects blank/non-finite cooldown values; focused configuration tests and actual final-image checks pass. All game, browser and persistence implementation remains the same. The review image is rebuilt from final HEAD with an OCI revision label; resolve it with `docker inspect cart-golf-cart-1` and Git history.

Clean no-cache build image: `sha256:e3b8f5e51b6d54c9a77768122ec0475d9a0f6396113ac3cb112381132f0f5cd9`. Clean deployment, repeated container replacement and SQLite backup/restore passed. Network-disabled Docker/browser walkthrough passed. Source is handed off through the existing repository on main; no release/tag was requested.

Completed verification: 25 automated engine/API tests; 48 seed/level combinations across every template and dark schedule; full Playwright walkthrough with actual WebGL rendering and multiple browser viewers. Screenshots were inspected, including daylight cart/bags, moving cart, horn, fall, finish, dark-off/on, mobile, and admin. Screenshots stay under `/mnt/cart/tmp/browser` rather than accumulating in Git.

| Criterion | Evidence | Current status |
| --- | --- | --- |
| AC-01 | Actual Three.js scene inspection, synchronized state/cart/wheel tests | Pass |
| AC-02 | Exact default/maximum bounds, 20 units/s and reverse tests, browser API driving | Pass |
| AC-03 | Clamp, centering, stationary chassis, curved forward/reverse and rendered steering | Pass |
| AC-04 | FIFO, five pending capacity, next-tick lights/honk and priority cancellation tests | Pass |
| AC-05 | Maximum-distance request against thin obstacle, swept footprint and actual-distance result | Pass |
| AC-06 | One-count fall/cancel/new attempt tests plus actual API-driven browser fall/respawn | Pass |
| AC-07 | Directed finite supported gate tests, valid reverse orientation, actual API course completion/advance | Pass |
| AC-08 | 48 deterministic seed/level route walks with shared support/collision geometry, all templates | Pass |
| AC-09 | Night screenshots with actual surface illumination; visible horn, enabled/muted Web Audio | Pass |
| AC-10 | Top-right fixed counters, scroll feed, plain-text names, linear midlife opacity and 30s removal | Pass |
| AC-11 | API auth, strict envelope/ranges, 400/401/413/415 and no-stat-mutation tests | Pass |
| AC-12 | Required missing-secret startup validation, cookie login, CSRF, throttling, frontend secret checks | Pass |
| AC-13 | All admin actions in API tests, browser pause/resume/restart/skip/logout; player/settings UI inspected | Pass |
| AC-14 | Trim/case/NFKC name identity, ignored GUID attribution, shared cooldown slot | Pass |
| AC-15 | Required valid UUID, normalized case, renamed identity preserving count/cooldown | Pass |
| AC-16 | Twelve concurrent same-player HTTP requests admit exactly one; zero cooldown checks | Pass |
| AC-17 | Independent identities sharing token/IP admit independently and update own stats | Pass |
| AC-18 | 429 precise milliseconds and rounded Retry-After; rejected and duplicate requests do not extend timer | Pass |
| AC-19 | Retry before cooldown/phase/context; changed-body conflict, TTL and in-memory-only restart checks | Pass |
| AC-20 | Two visible bags/eight clubs, moving sway diagnostic and screenshots, settling cosmetic-only model | Pass |
| AC-21 | Multiple viewers compare position/lights/level/feed; reload restores current state without old horn | Pass |
| AC-22 | SQLite plus actual Docker replacement preserves layout/falls/lights/statistics and unexpired cooldowns; queue/feed/results/sessions clear; backup/restore passed | Pass |
| AC-23 | Clean no-cache build, non-root review stack, network-none Docker and actual browser walkthrough; outbound probe fails and all runtime assets stay local | Pass |
| AC-24 | Source, MIT and third-party license texts, scope, README/API/Node-RED/config/lockfile and tests present; committed and pushed on main | Pass |

Browser verification command on this host (Node/browser cache are task-local; the temporary container is removed):

```bash
docker run --rm --name cart-browser-check --network host --shm-size=256m \
  --user 1000:1000 -e PLAYWRIGHT_BROWSERS_PATH=/browsers \
  -v /mnt/cart/workspace:/app -v /mnt/cart/tmp:/mnt/cart/tmp \
  -v /mnt/cart/tmp/node:/local-node:ro \
  -v /home/roamance/.cache/ms-playwright:/browsers:ro \
  -w /app mcr.microsoft.com/playwright:v1.61.1-noble \
  /local-node/bin/node test/browser.mjs
```

The installed Playwright package uses its matching downloaded Chromium 159 cache; the older image supplies desktop libraries only. Local Node 24.23.0 is used in that container. No desktop libraries were installed onto the shared host. The server uses no GPU; software WebGL is used for these headless browser checks. Real speaker output cannot be heard in the headless environment; Web Audio activation and synthesis, visual events and mute behavior were exercised.

Material decisions: loopback-only port 3000 with SSH tunneling; dedicated unused private subnet because host default pools are exhausted; plain JavaScript ESM (TypeScript was recommended, not mandatory); built-in Node SQLite binding; three seeded protected-route templates with a bounded safe fallback; no GitHub release/tag because neither is a required deliverable. A separate offline test is used because Docker on this host does not publish ports on an internal-only bridge.

No product scope was intentionally dropped. Practical limits: one server-owned world; modest department audience; 64-viewer connection guard is a safety cap, not a benchmark claim. No paid infrastructure, public exposure, external services, real club-body physics or player accounts were added.


## Deployment and recovery walkthrough

`node scripts/verify-deployment.mjs` builds committed HEAD from a clean checkout, uses only project `cart-acceptance`, loopback port 3001, subnet 10.241.253.16/28 and its own SQLite volume, then removes that test stack/volume. It verified:

- Actual API steering and bounded motion, a fall/respawn and dark-level headlights.
- Replacement preserves exact geometry, level, falls, lights and player activity. A 60-second test cooldown remains unexpired after replacement. New attempts safely spawn, without old queued input/feed/results/retry receipts; old admin sessions reject.
- Compose recreation into GUID mode requires valid UUIDs, renames one identity without splitting participation, supports zero cooldown, and switching back exposes the original name records.
- Stopped-container SQLite backup, new-run mutation, restore and ownership repair reproduce the original saved course and counters.
- Actual image startup rejects missing ADMIN_PASSWORD and missing API_TOKEN clearly.

`node scripts/verify-offline.mjs` starts the built image with `--network none`, a non-root writable tmpfs for SQLite and a read-only root. A real outbound connection fails. The temporary browser shares that network namespace and drives/views/administers the actual Docker app entirely through loopback. It verifies graphics, synchronization, steering/club motion, visual/audio controls, falling/respawn, dark headlights, reconnection, mobile and confirmed new game; the original full browser run separately verifies API-earned finish/advance and feed aging. Test artifacts are small JSON summaries and screenshots under `/mnt/cart/tmp/`; no secrets are in the reports.

Resolved verification issues: browser checks now wait for visible rendered state instead of assuming SwiftShader paints within a fixed 200–300ms; replacement requests close their HTTP connections so the harness does not reuse a pre-replacement socket; restore temporarily grants CHOWN only to the ownership-repair command because the normal app drops all capabilities. All affected checks were rerun and passed. No failures remain. Final configuration audit also verifies multi-day non-negative cooldown values and rejects blank/non-finite values without silently disabling the gate.

The README contains tested curl and Node-RED function examples, startup/shutdown/update/configuration instructions and the corrected backup/restore commands. The integration recipe is plain JSON/HTTP; Node-RED itself is not installed as another runtime service. Dependency audit: zero vulnerabilities. Tracked-source scan found neither generated deployment secret. No unrelated server services, Docker networks or volumes were removed.


## LAN testing follow-up

The owner subsequently authorized LAN exposure. Compose now uses `${CART_PORT:-3000}:3000`, equivalent to `3000:3000` by default. The current game and admin are available at http://192.168.1.55:3000/ and /admin. The service is healthy; game/admin HTTP 200, readiness and a WebSocket using the LAN browser origin were verified from the server. A second LAN device was not available for an independent client check. Alternate host-port and explicit loopback mappings validate. The isolated acceptance harness still binds to loopback. No game code, router forwarding or unrelated firewall configuration changed.


## Admin manual-control follow-up

Owner requested manual controls for easier API testing. The admin Test drive panel now provides forward/reverse arrows, left/right steering, centering, stop, horn and headlights, adjustable distances/angles, shared player cooldown countdown, outcome feedback and an Open live view link. A separate Emergency stop uses the immediate operator control. Manual commands use the same game admission via a session/CSRF-protected admin command endpoint, with no controller token exposed in browser assets. The stable Admin test driver identity works in both name and GUID modes.

Verification: all 27 engine/API checks pass. `npm run test:admin` exercises every button and parameter through real browser HTTP requests, two sessions sharing the five-second cooldown, operator stop during cooldown, GUID mode, frontend credential exclusion, request IDs on HTTP origins, and responsive desktop/mobile layout. Both screenshots were inspected (`/mnt/cart/tmp/admin-controls-desktop.png`, `admin-controls-mobile.png`). Existing gameplay and persistence logic is unchanged.

## Public Docker Hub release 1.0.0

Published through GitHub Actions: https://github.com/manny-est/cart/actions/runs/47134077932 (all jobs passed). GitHub release: https://github.com/manny-est/cart/releases/tag/v1.0.0. Released source: `ca68d110e2333e9f15d8b7c578ce2a4d72a4123e8417846b372960cffcb140d5`.

- Tags `mannyest/cart:1.0.0` and `mannyest/cart:latest` resolve to the same multi-platform digest: `sha256:cbe5ab486d7f4fafe1994495f11b7637e7ff0545508c9dfe3440801c39d2a067`.
- Linux amd64 manifest: `sha256:93cec976081e081976e1664167872debf3948f81122beb3bc7fae35560e213b2`.
- Linux arm64 manifest: `sha256:297bc74cf02e7efa6492ce348322fdfdfd49539db8b324850d42f567d9bf088d`.
- 31 regression/API/release-policy tests, full game browser walkthrough and browser admin controls pass. Both platforms were built and verified natively, then pulled and reverified by digest before numbered publication. The assembled release image passed actual browser, API/persistence/offline and portable Compose checks in CI.
- An independent Docker Hub pull on the original server passed isolated image acceptance, including SQLite replacement/cooldown/session behavior, GUID mode, manual admin commands, backup/restore, privacy checks and offline operation. The image runs as `node`; OCI source/version/license/revision agree with the release tag.
- Public Compose and environment release downloads were checked byte-for-byte against tagged source. A real `docker run --env-file` installation from those downloads passed readiness, password login and controller API commands. GitHub renames leading-dot attachment names, so the public environment attachment is deliberately `env.example`; README and future release workflow use that non-dot name.
- Docker Hub short description and full README synchronized successfully. The build context is allowlisted; runtime assets contain no local configuration, player database, registry token or server paths. Existing live LAN container ID remained unchanged; no existing game was interrupted or reset.

Only isolated temporary containers/volumes were removed. Temporary registry login configuration was removed after delivery; the repository variable `DOCKERHUB_USERNAME` and secret `DOCKERHUB_TOKEN` remain configured for future stable tag releases. Numbered Docker releases are guarded against overwrite; `latest` cannot regress to an older stable version.
