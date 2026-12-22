# Factory admin reset — unreleased review

RESET GAME STATE replaces the portal's partial New game control. Typed confirmation triggers an atomic reset of all saved progress, achievements, statistics/records/history and game settings; all guests/names/Host enrollment are revoked. Shipped defaults persist across restart despite old environment overrides, and browser-local preferences clear on connection. Deployment credentials/network/data wiring survive. [Exact behavior and verification](RESET_GAME_STATE.md). Validation:250 unit/API tests, build and mobile/Crane/general browser suites pass, including revocation, defaults, confirmation/cancel, preference clearing and fresh rejoin. Isolated image/CI/preview evidence is maintained privately. Destructive checks use disposable data only. Production/release hold remains in effect.

# Join presentation option — unreleased review

QR/link-only selection is implemented in Admin → Mobile and current Host phone controls. The SQLite choice survives restarts; link mode renders no QR and uses the same mobile enrollment/controller flow, caps and cooldowns. [Behavior and verification](JOIN_PRESENTATION.md). Validation: 241 unit/API tests, build, mobile browser and Crane browser flows pass, including link-only enrollment/play, HTTP copy fallback, fresh-viewer QR absence and Host transfer. Isolated image/preview evidence is maintained privately. Production/public releases remain untouched pending explicit approval.

# Approved improvements 1–9, 11–12 — unreleased

2026-12-11: both requested phases implemented. Phase1 covers authoritative placement/hold feedback, distinct sound, practice/debrief, graphics, readiness/cue/camera options and crew queue; Phase2 adds cosmetic mechanisms/contact dust and atomic local crew records. Item10 keyboard controls and13–15 remain excluded. [Per-item behavior and verification](CRANE_APPROVED_UPGRADE.md) · [phase checkpoint](CRANE_UPGRADE_PROGRESS.md).

Phase1 passed228 unit/API tests, build and browser flow; Phase2 passed239 unit/API tests, build, expanded Crane browser and existing Cart controller regression. Records are local SQLite aggregates with compatibility fingerprints, durable exclusion flags and atomic result receipts. Harbor, physics, controls, personal cooldowns and inactive-mode saves remain intact. Private preview/image/CI evidence is supplied separately. Production/public releases remain untouched pending explicit approval.

# Dock-anchored berth scene — unreleased

2026-12-10 desktop 3D scene follow-up: removed all world-space label plaques, added empty-claw cargo outline breathing with reduced-motion fallback, joined the quay to continuous background land with water only seaward, and replaced ship-side crane legs with dock-side portal frames/cantilever girders. Existing ship art, physics, pickup bounds, targets and controls remain unchanged. No mobile/responsive/layout changes. [Current scene details and screenshots](CRANE_HARBOR.md).

Validation: 218 unit/API tests, build and desktop Crane walkthrough passed. New checks cover shore/water separation, landward support feet, absence of sprites and cue visibility/pulse/reduced motion; existing loading, scene disposal and mode-return checks remain. Private image/preview evidence is supplied outside Git. Previous saved round preserved; production/public releases remain untouched pending explicit approval.

# Harbor visual upgrade — unreleased

2026-12-09 follow-up: recognizable concrete/steel quay, hazard edge, bollards/fenders, A/B staging; faceted ship bow/stern and hull bands, aft bridge/windows, funnel/mast, anchor and painted container bays. Purely renderer/model changes; server simulation, loading bounds, pickup pads, targets and controls remain unchanged. Raised fittings are outside playable surfaces. Repeated geometry is instanced and released on scene disposal. [Details, screenshots and how to see it](CRANE_HARBOR.md).

Validation: 216 unit/API tests passed plus final harbor footprint/raised-detail checks; build and Crane browser flow (including actual loading, day/night, repeated-round cleanup and mode return). Private image/preview evidence is supplied outside Git. Existing preview progress is preserved. No production change, release or registry push; explicit approval is still required.

# Crane control polish — unreleased

2026-12-09 player-feedback follow-up on `feature/crane-review` / draft PR #6. Spatial phone pad, compact travel/lift/cargo grouping, expandable step sizes, button values and sending states; clear shared machine states/outcomes, empty-claw marker, faster bounded polling with stale-response protection; coherent bounded viewer interpolation. Existing physics/motor speeds, normal cooldowns, APIs, host/admin boundaries and saved rounds remain intact. [Changes and playtest](CRANE_POLISH.md).

Validation: 215 unit/API tests and build passed. Added interpolation boundary/coherence regression and browser assertions for immediate feedback, duplicate taps, impossible cargo actions, collapsed settings and narrow touch targets. Crane two-phone/viewer/Host/admin walkthrough and existing Cart mobile regression passed. Isolated image/preview details are recorded privately. Earlier five-minute/native evidence below belongs to the initial candidate; it is not a new soak claim for this polish update. No production changes or publication; explicit owner approval remains required.

# Initial Crane candidate evidence — unreleased

READY FOR MANNY TO TEST — AWAITING EXPLICIT APPROVAL. Owner selected the Crane scope on 2026-12-07. Baseline main 818a338 / published 2.1.0. Branch `feature/crane-review`, [draft PR #6](https://github.com/manny-est/cart/pull/6), auto-merge off. Runtime candidate `a0ac008beafc627ece151c9ca08e8838bd090376301663df868b2df59684c452`; local image tag `cart-crane-review:a0ac008`, image ID `sha256:fe0bdd7705e0b68e4bc0e2d57557b553a48e8ee244847d2cd13184cc4d457ae9`. The final evidence commit changes only docs, synthetic screenshots and a browser QR assertion; runtime files match this image. Private preview URLs/credentials/lifecycle are supplied outside Git.

Implemented authoritative cargo physics, fixed manifest/two-pad same-size replacement, movable loaded cargo, stable support/hold/deadline rules, full lifecycle/recovery, seeded constructive jobs/fallback, independent locks, shared membership/cooldown/host/API context, viewer/phone/admin, quiet music/effects/confetti and isolated review Compose/cookies. Pinned MIT cannon-es 0.20.0 runs in the existing Node process with 240 Hz bounded substeps and two-second coherent checkpoints. No extra application process/service/GPU. Cargo damping 0.65 and no stiction deliberately keep settled loads bumpable. Wait for swing to settle above the deck before lowering.

Final local gates: 214 tests, build, all existing Cart/VS browser suites, Crane viewer/two-phone/Host/password-admin/physical-loading flow, HTTPS proxy/security, populated published 2.1.0 upgrade, volume/held-load replacement, offline assets, SQLite backup/restore, all-ref/public-tree Gitleaks, image privacy (7,781 files; no production credential comparison) and zero fixable HIGH/CRITICAL image findings. [Exact runtime CI](https://github.com/manny-est/cart/actions/runs/47773236184) passed checks and native linux/amd64 and linux/arm64 image verification; publication skipped. Initial CI caught a nonportable browser artifact directory; portable temporary output fixed it without weakening gates.

Practical default job: two enrolled integrations, normal five-second personal cooldown, 127 actually admitted physical commands, ten loads in 375.74 test seconds, 110.21 seconds remaining. No pose fixture or cooldown bypass. The separate browser diagnostic walkthrough uses documented admin testing exemptions and is not this timing proof.

Final exact-image 300.064-second soak: 50 active simulated participants/two viewers, 2,480 accepted commands, 426 bounded QUEUE_BUSY responses, API p95 11 ms/max 43 ms, zero errors/closes. Queue ≤5, event buffer ≤64, observed two bodies/18 pending (separate practical test loads ten; repeated-loss tests exercise supply bounds). App peak 82.9 MiB at one CPU/384 MiB, no OOM; post-soak 57.7 MiB. Viewers received 2,948/2,780 states, max gaps 771/786 ms, one music source/motor each. Software rendering averaged roughly 6.7 fps; physical display/phone/Safari/speaker performance and play feel remain owner tests.

Actual LAN preview viewer/QR, guest Join→Host→Leave, password admin login/logout and production-cookie sentinels passed. Preview left running in a clean normal ten-container/eight-minute Crane lobby with Host vacant. Independent credentials and preview-only start/stop/reset instructions are in the private handoff. No production migration/backup/cutover occurred. Production remains the same healthy 2.1.0 container, selected VS lobby with joining enabled, original volume/port/configuration. Main and published tag remain unchanged; no merge/tag/release/registry push/latest promotion. Future backed-up release/rollback procedure is prepared in CRANE.md but requires explicit owner approval.

[Acceptance evidence C01–C36](CRANE_ACCEPTANCE.md), [controls/API/recovery and owner playtest](CRANE.md). No known release-candidate blocker; owner testing and approval are the required next step.
