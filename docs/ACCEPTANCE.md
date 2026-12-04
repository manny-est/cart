# Acceptance evidence

Evidence below is grouped by release; historical timing and screenshots describe that release. Current behavior is documented in README.md and the latest approved SPEC.md extensions.

The original product release passed all 24 scope criteria, native Linux amd64/arm64 image acceptance, browser walkthroughs and fresh-pull verification. Release 1.0.0 remains immutable. Local deployment records are maintained privately by the operator; public evidence contains no deployment addresses, users, data or credentials.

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

## Security review for 1.0.1

Implemented: portable public documentation and verification scripts; independent temporary test credentials; placeholder rejection; POST-only login fallback; explicit proxy IP/CIDR trust with untrusted-header rejection; HTTPS origin, WSS and Secure-cookie verification; SECURITY.md; pinned actions, dependency update checks, history secret scanning and candidate image vulnerability scanning. Existing runtime hardening, limits, health and storage remain intact.

Security release completed: [publishing run](https://github.com/manny-est/cart/actions/runs/47145146730) passed all jobs. [GitHub release v1.0.1](https://github.com/manny-est/cart/releases/tag/v1.0.1) identifies source `3c66e5e419f8b3a31bbb804a1e8784463f84a5b9704ce1d1a49ee22f320b8eb8`.

- All 34 regression tests, both browser walkthroughs, actual browser HTTPS login/Secure cookies/WSS, native JavaScript-disabled POST fallback, explicit proxy trust and untrusted-header spoof rejection pass.
- Linux amd64 and arm64 were built and verified natively, including Trivy vulnerability gates. Published 1.0.1 and latest share index digest `sha256:0c15da452fcc820342304b6fcdc8655236447e066d85c02983f1a3fd3d69f903`.
- An independent fresh Docker Hub pull passed isolated image acceptance, persistence/backup/offline checks and a whole-image/frontend comparison scan against the actual deployment credentials. No credential values were printed; no matches were found.
- Gitleaks across all available refs/history and the public tree found no secrets. A separate private-value comparison over historical patches also found no deployment credentials. No credential rotation is indicated by these findings.
- The fresh image has zero fixable high/critical Trivy findings under the documented release gate. Runtime OS fixes and removal of unused npm/yarn resolved the findings in the earlier image.
- The old numbered release remains unchanged. The existing running game/container and player data were never reset, restarted or removed. Actual operating records were preserved privately outside the public repository.


History is preserved. Sanitizing the current public tree does not remove old operational documentation from historical commits; no history rewrite or force-push is authorized. Any actual secret finding is reported by location only and requires rotation before release.

## Reverse-proxy compatibility fix after 1.0.1

Baseline: the unmodified handler reproducibly upgraded with HTTP 101, then closed with code 1008 / Same origin required and no initial state when HTTPS browser Origin met an HTTP backend with untrusted forwarding headers. NPM may also rewrite Host. The reported private deployment was unreachable, so this is a locally confirmed mechanism rather than a claim of production verification.

Implemented: validated optional PUBLIC_ORIGIN independent of proxy peer/forwarded headers; Secure sessions for canonical HTTPS; origin rejection before WebSocket upgrade; viewer connected status after initial state; both Compose files/env template and NPM/Swarm documentation. Existing trusted-CIDR mode and API/session/CSRF controls are retained.

Verification: 39 regression tests, production dependency audit, bundle build, full game/admin browser walkthroughs, TLS proxy browser rendering and automatic reconnect, direct HTTP streaming/reconnect, real Nginx with rewritten upstream Host, initial and sustained state messages/command effects, cross-origin/forwarding-spoof rejection and Secure cookies. Isolated Docker candidate passes movement, falls/night, API admission, GUID/cooldown, manual controls, restart persistence, backup/restore and offline checks. Whole-image/frontend comparisons found no actual deployment credentials. Production game and volume were not modified.

See [proxy deployment/reproduction instructions](REVERSE_PROXY.md). This source change needs a rebuilt image; 1.0.1 and latest are intentionally unchanged until a subsequent versioned publication. Physical multi-node Swarm/NPM verification remains an operator check.

Source commit `7ebae2f3c06c8b567ba2f58483544aa62dab9e53ec8ae08451aaa08a0bc10f21` passed the [complete CI run](https://github.com/manny-est/cart/actions/runs/47154154695): checks and both native image platforms, including acceptance and vulnerability gates. The 8 focused real-Nginx/browser checks passed. Final all-ref/history Gitleaks and historical deployment-value comparisons found no credentials. No numbered image or latest tag was published or changed.


## 1.1.0 release candidate

All 53 regression tests pass. New evidence covers persisted banner editing/synchronization and plain-text handling; protected/redacted API activity with obfuscated-secret masking, instance OpenAPI and actually executed quoted-token/GUID curl; optional bundled/custom roof branding; desktop/mobile opaque lower-right activity; actual dark-level API completion with contrast >=7:1 and headlights off on advancement; seeded center/side obstacles with 10.5-unit edge gaps and bounded-steering routes; post-level-5 straight-drive exclusion; full-width bend seam support; ten-minute/8.5-minute battery start/drain/pause/checkpoint/legacy migration and no-fall recharge/respawn. Game, admin and feature browser walkthroughs pass, including clipboard and reveal cleanup on pane exit/logout, plus logo disabling on reconnect.

The rebuilt isolated Docker candidate passes persistent banner/branding/inspector/battery, non-root/read-only/privacy, API/physics, GUID/cooldown, restart persistence, backup/restore and offline runtime. Image/frontend comparisons against actual local deployment credentials found no matches and printed no values. Release publication and fresh-pull evidence will be recorded after the gated workflow completes. Existing numbered images and live player data remain untouched during verification. All private deployment and conversation records remain outside Git.

The suite now has 55 passing regressions, adding functional transient backpressure recovery and persistent stalled-viewer reclamation. A two-core software-browser reproduction motivated dropping stale snapshots instead of immediate disconnection. Source workflow 47239059249 passed checks/native image gates before this small recovery change; the final source/image must pass its own gate before publication.

Final source f1ca4fa8de48dbe2f8ba65e4c07e5b1cd048f54d7e14887af9ed451590433a9b passed [source workflow 47244510115](https://github.com/manny-est/cart/actions/runs/47244510115): all 55 regressions, game/admin/feature browser walkthroughs, real Nginx TLS/WSS/reconnect and Secure-cookie checks, and native amd64/arm64 acceptance/vulnerability gates. The final local candidate passes image/privacy, persistent banner/branding/battery, API/physics/admission, replacement/backup and offline checks. All-ref history/tracked-public-tree Gitleaks and actual-credential image/frontend comparisons pass. An extra local software-renderer multi-viewer run showed delayed completion snapshots; hosted full acceptance passes, and device graphics performance remains a practical limit.

## Published 1.1.0 acceptance

[Workflow 47245240557](https://github.com/manny-est/cart/actions/runs/47245240557) completed successfully on its second attempt (first cancelled during slow external browser-dependency downloads). The final tagged source is `f1ca4fa8de48dbe2f8ba65e4c07e5b1cd048f54d7e14887af9ed451590433a9b`. [GitHub release](https://github.com/manny-est/cart/releases/tag/v1.1.0) includes the verified portable Compose/environment assets. Docker Hub `1.1.0` and `latest` share `sha256:c2538d9b1c8f3cadd08ff130a3676bb6022b6af218c93586795354e067f401c7` for linux/amd64 and linux/arm64.

Both native platform images passed acceptance and fixable HIGH/CRITICAL vulnerability gates before publication. The fresh-pulled published image passed actual game/feature browser checks and the unmodified portable Compose replacement/persistence check in CI. Docker Hub short description and README synchronized successfully. Independent host fresh-pull verification passed image privacy/non-root/read-only controls, banner/branding/inspector/battery, API/physics/admission, persistence/replacement, backup and offline checks; independent image/frontend comparison against actual deployment credentials found no matches and the fresh image has zero fixable HIGH/CRITICAL findings. Downloaded release installation assets match the tested examples. Final all-ref history and tracked-public-tree scans are clean. The previous numbered release and existing live container/player data are unchanged. All 24 product acceptance criteria and approved extensions have release evidence; no required work remains.

## Circular entrance repair (1.1.1)

Source c808010c78d6618bf656e3668962757e4b17a2055969560a1d049e041671e802 passed [workflow 47254880643](https://github.com/manny-est/cart/actions/runs/47254880643): 56 regressions, all game/admin/feature browser walkthroughs, real Nginx TLS/WSS/security checks and native amd64/arm64 acceptance/vulnerability gates. A saved legacy entrance fixture reproduces the unsupported slit, verifies the circular repair, matches every polygon vertex/edge to rendered geometry, preserves progress/battery/player data, and proves repeated startup is idempotent. Actual browser evidence verifies the rendered circle radius and shows the repaired entrance; the larger pad's fall walkthrough now drives beyond its edge. Local clean image acceptance, offline/backup/replacement and actual-secret comparison scans pass. Publication and local rollout evidence will follow completion of the tag workflow.

[Published v1.1.1](https://github.com/manny-est/cart/releases/tag/v1.1.1) completed [workflow 47255512138](https://github.com/manny-est/cart/actions/runs/47255512138) with all jobs passing. Native amd64/arm64 images, pulled-image game/feature browsers and exact portable Compose persistence checks passed before latest promotion. The 1.1.1/latest index is `sha256:c75e9eb1ee8831d70c9c3d406d00bda0188f5b2dcde144cf4b0506d333ab93c7`; previous numbered releases remain unchanged. Independent fresh pull passed image privacy/hardening, API, persistence/backup/offline and actual deployment-credential comparison checks. Docker Hub README synchronized. At the owner's request, the local test deployment was backed up and upgraded with its existing configuration/volume: its old entrance migrated to a complete circle, level/falls/run identity/obstacles/route/finish/player records were preserved, and LAN readiness/admin access and actual rendered circle/live WebSocket were verified without browser errors. Deployment records/screenshots remain private outside Git.

## Mobile participation — 1.2.0 verified

Focused coverage: `npm test` (66 tests), `npm run test:mobile`, `CART_VERIFY_NGINX=1 CART_VERIFY_HTTPS_BROWSER=1 node --test test/proxy.test.mjs`, and `CART_UPGRADE_FROM=mannyest/cart:1.1.1 node scripts/verify-image.mjs IMAGE`. Tests use independent synthetic credentials, names and task-owned databases/containers. The actual LAN game is not used as an acceptance fixture.

| Criterion | Evidence |
| --- | --- |
| MC-01 | Disabled default rejects joins; public API/admin and existing 56 regression cases remain functional. |
| MC-02 | Admin UI toggle enables joining and viewer panel without process restart. |
| MC-03 | Real viewer preserves QR through dark levels, actual API-driven fall/respawn, pause, success/recharge phase snapshots and level/new-run changes. |
| MC-04 | Independent jsQR decoder reads pixels from the actual QR image and matches the exact custom-port /join destination. Quiet zone is four modules; loopback/wildcard origin cases warn. |
| MC-05 | Concurrent independent Chromium phone contexts use iPhone 13 and Pixel 7 viewport/touch profiles. Screenshots inspected; all eight controls fit the portrait viewport. |
| MC-06 | Invalid/control/malformed, reserved and normalized duplicate names rejected; UI displays clear duplicate feedback. |
| MC-07 | Concurrent case/NFKC-equivalent registration produces exactly one successful claim. |
| MC-08 | All eight controls send their bounded default/selected parameters. Holding submits one discrete command, without repetition. |
| MC-09 | Guest envelope injects server name/UUID into normal game.admit; physics/FIFO/retries/collision tests retained. |
| MC-10 | Guest display name and accepted command appear in the existing shared feed; original 30-second fade tests retained. |
| MC-11 | Independent phone identities pass while another cools; atomic same-session concurrency rejects one, and zero cooldown admits all controls. |
| MC-12 | Reload, another tab and reconnection retain cooldown. Offline/uncertain presses never automatically replay; explicit retry reuses requestId. |
| MC-13 | Both identity modes pass API/native image checks; GUID mapping remains stable across rejoin/restart. A dedicated restart/mode-change regression keeps mapped aliases available and preserves separate name/GUID statistics without merging them. |
| MC-14 | Identity override, privilege crossover, bad CSRF/origin rejected. Real TLS/Nginx browser verifies HttpOnly/SameSite/Secure guest cookies separate from admin. Guest traffic excluded from inspector; reflected live guest secrets masked even with controller reveal enabled. |
| MC-15 | Kick, leave, expiry and disable revoke sessions and cancel only owned unstarted actions; active movement and queued API actions survive. Statistics remain. |
| MC-16 | Disable hides viewer QR, closes registration and revokes existing guest commands. |
| MC-17 | New game preserves valid guest sessions and resets run statistics/cooldowns; level changes retain registration. |
| MC-18 | Two phones, authenticated API and administrator controls coexist on the same cart. |
| MC-19 | Controller requests no viewer/Three.js/WebSocket/course endpoints; state remains below 2 KiB and contains no course/full feed or privileged credentials. Mobile JS is about 8 KiB minified before compression. |
| MC-20 | Image runs with Docker network none, registers a guest and admits a guest command while outbound fetch fails. QR/assets are bundled locally; no external QR/font/model service. |
| MC-21 | 66 unit/integration regressions pass; full existing browser acceptance remains a required release gate. |
| MC-22 | Previous published 1.1.1 → candidate upgrade preserves world/course/banner/player stats/cooldown. Replacement tests retain stable mobile identity and cooldown while expiring authentication; existing backup/offline tests retained. |

Inspected actual synthetic screenshots: [shared QR](images/mobile-game-qr.png), [dark QR](images/mobile-game-dark-qr.png), [registration](images/mobile-registration.png), [ready](images/mobile-ready.png), [cooldown](images/mobile-cooldown.png), [disconnected](images/mobile-disconnected.png), [disabled](images/mobile-disabled.png), [admin participation](images/admin-mobile.png). Responsive checks also confirm the QR clears counters, activity, banner, branding and footer at desktop/tablet/narrow viewer sizes.

Limits: these are mobile-sized Chromium browser tests, not physical iPhone/Android camera or iOS Safari verification. Actual Wi-Fi reachability, local DNS and camera distance depend on the deployment/devices. QR invitation and name uniqueness do not authenticate a real-world identity. Publication, published-image browser checks and preserved-data LAN rollout are complete; evidence follows.

[Release v1.2.0](https://github.com/manny-est/cart/releases/tag/v1.2.0) identifies application source `ad499daba610f4c6056f8072d12762798691de0dd01fd5e5057de056b869dceb` and index `sha256:66689c151dadaa995499714d57621e654ad7f09ef82cae562bc0aceedd7f3334` (linux/amd64, linux/arm64). Source workflow 47268812465 passed all checks and both image platforms. [Tag workflow 47269492333](https://github.com/manny-est/cart/actions/runs/47269492333) passed all jobs on attempt 2, including all 66 regressions, phone/game/admin/feature browsers, exact portable Compose replacement/persistence and fresh image checks before latest promotion. Attempt 1 hit the previously documented intermittent software-renderer ten-second viewer-advancement wait; no image was published on that attempt, the tag/source stayed unchanged and the single retry passed.

Independent host pull of the published image passed the actual mobile browser/QR/controls/retry/revocation walkthrough plus previous 1.1.1 upgrade, mobile identity/cooldown persistence, backup and offline guest commands. Actual-credential whole-image/frontend comparison found no matches; the published image has zero fixable HIGH/CRITICAL findings. The prior numbered image remains unchanged. Final LAN upgrade used a private stopped-volume/config backup with SQLite integrity check, preserving the original course, run/level/falls, players, credentials/configuration, network/port/volume and hardening. Container is healthy on published 1.2.0; mobile remains disabled. Read-only real LAN browser verification confirmed the rendered game/live WebSocket, shipped Mobile admin interface, disabled join state and correctly decoded actual LAN QR without production-credential login or test-player/command pollution. Physical-device limits remain as stated.

The full README exceeded Docker Hub's 25,000-character limit; a compact guide was synchronized through [trusted documentation-only workflow 47272737812](https://github.com/manny-est/cart/actions/runs/47272737812) and verified from the public Hub metadata. App images/tags were not rebuilt or overwritten for that documentation correction. All MC-01…22 requirements are complete.


## 1.3.0 verified playtest release

73 automated tests pass, including battery floor/headlight draw, executed/suppressed/retried horn counting and persistence, safe goose finishes on levels 1/4/6/10/12, reverse-heading escape, pause/stop, once-per-run and permanent-cosmetic behavior. New authenticated admin cooldown exemption and guest reaction identity/CSRF/allowlist/independent throttle are covered. Existing game, admin, feature and mobile browser suites pass; all ten real Nginx HTTPS/browser proxy cases pass. No additional dependencies or required configuration.

The dedicated real-browser playtest exercises dark HUD colors, successive exempt admin commands, phone reactions during driving cooldown, shared bubbles, walking/boarding/driving goose and real finish, permanent cover after new game, depletion shudder/headlight flicker, detached bags and reattachment. Screenshot evidence is inspected, not substituted for server collision/finish assertions. Physics tests use generated courses and the same footprint checks; the fall-animation browser fixture accelerates a fall transition directly while the full existing browser suite verifies an actual driven fall. Phone testing is Chromium emulation; physical devices/iOS Safari are not claimed. A first local proxy harness attempt ran as container root without capabilities and could not start Nginx workers; running the harness under the host user's UID resolved it without changing the application or server configuration.

- [Dark UI](images/playtest-dark-ui.png)
- [Phone reactions during cooldown](images/playtest-mobile-reactions.png)
- [Goose driving](images/playtest-goose-driving.png)
- [Goose achievement](images/playtest-goose-achievement.png)
- [Detached bags](images/playtest-loose-bags.png)

Candidate native image passes upgrade from 1.2.0, persisted settings and player identity/cooldown, real twenty-honk goose finish/award, mobile reactions, normal API/GUID physics, offline gameplay and backup/restore. Publication and final LAN reset evidence follows. The authorized live reset was separate from tests and occurred only after a private backup.

Publication completed at source `23f299c2bf6eee2d609382e81e4d8f5957ff7c7e552d189fb23d20a983e8fdb7`, tag v1.3.0. [Source CI](https://github.com/manny-est/cart/actions/runs/47291156685) and [release CI](https://github.com/manny-est/cart/actions/runs/47292188962) passed every required check for native linux/amd64 and linux/arm64 without rerunning the final source/tag. The earlier source run was intentionally cancelled when superseded by the integration-deadline hardening commit. Full pulled-release browser/Compose tests pass; latest was advanced after verification and the GitHub release/portable installation assets were created. Docker Hub documentation sync and public readback succeeded.

Independent fresh Docker Hub pull on the deployment host also passed image acceptance, actual twenty-honk rescue and no-fall finish, persistent award after reset, admin exemption/reactions, previous-version upgrade, restart, backup/restore and offline gameplay. Image/frontend scans of 7,764 files found no actual deployment credential comparisons; no values were printed. Published-image Trivy found zero fixable HIGH/CRITICAL vulnerabilities. 1.3.0/latest index: `sha256:730ba08fe4e40facf3580237600a039d15f15990b4f216962e9ae6ab00fa643a`.

After the private closed-database backup/integrity check, the verified image was deployed to the existing LAN service and restarted. The owner-authorized fresh-game reset was verified: new run, level 1, zero falls/player records, full seven-minute battery, unused rescue. Credentials/configuration/presentation/volume/hardening were retained. Actual LAN browser inspection confirms live rendering, new UI and configured joining state without test registrations or commands contaminating the fresh game. Rollout screenshots and pre-reset player data remain private; previous 1.2.0 image and data backup are retained for rollback.


## 1.3.1 verified visual correction release

Read-only inspection confirmed that the reported 1.3.0 rescue completed and its award persisted; the model's visible flag did not prove that the roof/club rack did not obscure it. Presentation and acceptance checks now cover actual projected size and ray-tested model occlusion at the default camera, rather than the flag alone.

75 tests pass. Strengthened browser acceptance verifies the larger goose's visible approach, boarding, driving and earned head cover; saved award on viewer reload/new game; day/night visibility; physical roof clearance of all eight shortened clubs and the rear-facing cover during sway; and actual reaction proximity to the rendered cart, upward motion, growth, fading and expiration. The browser clock is held at representative approach/boarding instants for reliable screenshot inspection; normal timed progression/actual twenty-honk finish are independently exercised by game/native-image tests. Reduced-motion particle behavior, authoritative spawn position and level expiry remain server/client tested. No physical device testing is claimed.

- [Approach](images/goose-approaches.png)
- [Boarding](images/goose-boarding.png)
- [Night visibility](images/goose-night.png)
- [Short clubs and plush cover](images/short-clubs-cover.png)
- [Growing/fading cart reaction (detail)](images/cart-reaction.png)

The isolated native image passes upgrade from 1.3.0, normal API/mobile identity/cooldowns, actual goose finish/award, offline operation, restart persistence and backup/restore. Publication/fresh-pull and preservation of the live earned award are recorded below. This patch has no live-game reset authorization; preserve the existing run, statistics, award and user-edited environment.

Released application source `77072d3ae4801e7de358e90930a83dcb38f8db62668ceef663f456a0fc697a2a`, tag v1.3.1. [Source CI](https://github.com/manny-est/cart/actions/runs/47383789009) and [publication](https://github.com/manny-est/cart/actions/runs/47385182117) passed every gate without retries for native linux/amd64 and linux/arm64. Published-image full browser/Compose checks pass; latest was promoted after verification. The GitHub release and installation assets are available, and Docker Hub documentation was synchronized/read back. Index for 1.3.1/latest: `sha256:a91fcfec4835d3cbf4b046945b0d0561e91146a4aa8efdeae7c569e424ea3b0e`.

Independent fresh Docker Hub pull passed upgrade from 1.3.0, real twenty-honk goose finish, admin/reactions, mobile cooldown/identity, persistence, backup/restore and offline operation. Whole-image/frontend scan compared actual deployment credentials across 7,765 files with no matches and no values logged. Published-image vulnerability scan reports zero fixable HIGH/CRITICAL findings.

The existing LAN service was backed up while stopped, verified for SQLite integrity and upgraded/recreated with the published image. Current run/level/course, falls/completions, existing player records, permanent award, presentation settings and runtime participation choice were preserved; the current owner-edited environment was applied without modifying its file. Read-only actual browser inspection confirms the existing earned plush head is visibly unobscured, the badge appears and the shortened clubs clear the roof. There was no new-game reset, guest registration or gameplay test command on the live service. Private pre/post snapshots/rollout screenshots remain outside Git; previous 1.3.0 image/data/config backup retained for rollback.


## 1.4.0 candidate verification before approval

The proposed 1.3.2 documentation release was stopped before any commit/tag/publication. Its source cleanup is retained in the 1.4.0 candidate. Running/published stable remains 1.3.1.

Candidate verification: 84 automated tests pass, including ten-level goose renewals on skip/earned finish, no carryover, authenticated/CSRF-protected availability reset preserving run/attempt/player/cosmetic state, active-helper reset rejection, pause/resume timing, deterministic mixed solid hazards, precise rotated-cart circular marker collision, concave sand contact and forward/reverse speed ratios with original distance/cooldown semantics. Forty-five seeded courses retain supported, collision-free clear-grass routes; later courses retain straight-drive exclusion. Saved legacy geometry survives restart. Sand is omitted on emergency fallback layouts.

Actual browser checks render boxes, bushes, flagged cups and sand, exercise admin availability reset and level 11 renewal, verify paused helper presentation remains still, and drive forward/reverse through sand from a phone with visible terrain feedback. Existing game/admin/feature/mobile/playtest walkthroughs also pass. The final native candidate image passed upgrade from 1.3.1, API/mobile/actual goose finish, persistence, offline and backup/restore checks. Compact admin layout checks verify desktop adjacency, first-viewport goose controls, 390-pixel phone stacking without horizontal overflow and native keyboard disclosure operation. These are isolated synthetic fixtures; no live registrations, gameplay commands, resets or deployment. Water is deferred. Physical devices/iOS Safari remain unclaimed.

After the compact layout change, admin/feature/mobile browser regressions passed again. The final native amd64 image passed the isolated suite; dependency audit found zero vulnerabilities and image scanning found zero fixable HIGH/CRITICAL vulnerabilities. All-ref/history and public-tree Gitleaks scans found no leaks; image/frontend comparison against deployment credentials found no matches. At that pre-release checkpoint, arm64 and published-image verification were still pending; final results follow.

## Approved 1.4.0 release handoff

The owner reviewed the live preview and authorized public release and final data-preserving deployment. The 84-test source suite, build, audit, history scan and workflow lint pass again on release preparation. GitHub native-platform and published-image verification results are recorded after the release workflow completes; no game reset is part of this rollout.

## Final 1.4.0 publication and rollout

Release/source `4f5dfd6e6116f17a13122239477a55b46a5649812c15db3a4935c4cbfdb27f47`, [v1.4.0](https://github.com/manny-est/cart/releases/tag/v1.4.0). [Source CI](https://github.com/manny-est/cart/actions/runs/47403117909) and [release CI](https://github.com/manny-est/cart/actions/runs/47404187308) passed all checks without a retry of the final source/tag. Native linux/amd64 and linux/arm64 images passed candidate tests, vulnerability scans, exact-config upload comparison and fresh-pull verification. The published manifest passed full browser/API/mobile/persistence/Compose acceptance before latest promotion. Docker Hub documentation synchronization and public readback succeeded.

`1.4.0` and `latest` share `sha256:f60463b531ba8a7518a18cf264ec3b26aa145f92df5a0285b417a3091bcc5eb0`. Independent deployment-host fresh-pull tests passed previous-version upgrade, actual goose finish, cosmetics, API/mobile/identity/cooldown, SQLite replacement/restart, backup/restore and offline runtime. Image/frontend comparison scanned 7,765 files with no deployment credential matches; Trivy found zero fixable HIGH/CRITICAL vulnerabilities. Portable Compose also passed startup/authentication/replacement locally with an isolated temporary subnet override for this host's exhausted default Docker pool. CI tested the unchanged public file with normal network allocation. No shared network resources were changed.

After a closed-database integrity-checked backup, the published image replaced the reviewed local preview and became healthy with the same persistent volume/configuration. Read-only progress/player/cosmetic comparisons confirmed preservation; runtime participation choice was restored. No new-game reset, live gameplay test commands or guest registrations. Private rollback image/data/config records remain outside Git. Physical phones/iOS Safari remain unclaimed.

A later documentation-only main-branch run caught an intermittent reaction-growth assertion: its wall-clock sleep did not provide deterministic animation samples under software rendering. The test now controls fixture server/browser timestamps, waits for actual rendered styles and keeps the existing geometry/opacity/expiry assertions. The full playtest passed locally after the correction. This changes test execution only; the immutable 1.4.0 release and production runtime are unchanged. Main-branch checks are repeated for the corrected test.
