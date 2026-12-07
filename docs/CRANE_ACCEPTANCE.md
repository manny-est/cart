# Crane acceptance — unreleased

Runtime candidate `a0ac008` on `feature/crane-review`, [draft PR #6](https://github.com/manny-est/cart/pull/6). Owner testing and explicit approval are pending. No publication or production rollout is authorized. Source checks use disposable fixtures; browser checks emulate phones and audio graphs, not physical phones/speakers.

| ID | Status | Evidence |
| --- | --- | --- |
| C01 | Pass | Runtime selects three modes; inactive engines do not step. Source/runtime-crane and image held-recovery checks. |
| C02 | Pass | 174 original tests and all existing browser/proxy suites passed on integrated source; populated published 2.1.0 image upgrade passed. |
| C03 | Pass | Engine supported/released predicate, held/hovering rejection and full-target success tests. |
| C04 | Pass | Crane browser phone controls, API ranges and actual pickup/hoist/yaw/release physics. |
| C05 | Pass | Shared player map; runtime transfer/cooldown/retry tests and two-participant real-admission practical run. |
| C06 | Pass | Independent rules/ranges and defaults preserve practice target; API locked conflict rejects without cooldown; atomic policy/scene transaction rollback, frozen configuration and server precedence. |
| C07 | Pass | Deterministic exposed target, yaw-alignment/symmetry/exposed-face tests, adaptive short/long spreader and actual browser pickup; no-target/already-holding outcomes. |
| C08 | Pass | Physical distance constraint and actual quaternion/velocity tests; meshes render authoritative bodies. |
| C09 | Pass | Long suspended yaw contacts/deflects on another body with bounded speeds; 240 Hz substeps. |
| C10 | Pass | Actual suspended-load push knocks a previously counted body off the deck (no post-setup teleport). |
| C11 | Pass | Supported/released/upright/in-bounds predicate plus stable-stack/hover/overhang tests. |
| C12 | Pass | One-second qualification, contact revocation and overlapping two-second final hold tests. |
| C13 | Pass | Exact target ten/loaded seven loss arithmetic; unplaced loss leaves loaded unchanged. |
| C14 | Pass | 25 repeated losses retain same job/size, distinct instances, bounded bodies/queue/events; full rotated long-cargo pad-clearance checks. |
| C15 | Pass | Accessible inverted cargo physically rights during hoist; reachable dock drops remain active jobs. |
| C16 | Pass | Stop versus pause test freezes complete scene only on Pause and retains attachment. |
| C17 | Pass | Full stable hold succeeds once; support loss revokes count; frozen committed result. |
| C18 | Pass | Final-step stable hold wins; same-step water loss invalidates success before timeout. |
| C19 | Pass | Retry preserves seed/manifest with new IDs; Next Ship varies capped layout and starts countdown; both discard old held constraint. |
| C20 | Pass | 80 target/locked-step seed cases plus constructive validated deterministic fallback; complete reference packing on control lattice. |
| C21 | Pass | verify-crane-practical: ten real loads, two enrolled integrations, ordinary 5-second cooldown, 127 commands, 375.74 active test seconds; 110.21 seconds remaining. |
| C22 | Pass | Existing membership suite plus Crane concurrent role reuse/transfer API/browser flow; integration enrollment never hosts. |
| C23 | Pass | Mode permission API test, availability policy, host switch boundary, inactive save and guest/cooldown preservation. |
| C24 | Pass | Mandatory Crane epoch/round/attempt guards and fresh process/mode/pause context; no legacy Cart reinterpretation. |
| C25 | Pass | Original accepted receipt survives switch; changed request conflicts; authentication remains in routes. |
| C26 | Pass | File-backed process replacement while holding preserves exactly one attachment, bodies, cooldown, inactive Cart geometry and cosmetic. Incoherent duplicate/missing job or quaternion checkpoints reject without writes. |
| C27 | Pass | Engine paused/countdown/result recovery plus file-backed operator pause; fresh transient enrollment, zero-time deadline resolves once before new admission/physics, and no replay. |
| C28 | Pass | Synthetic day/night viewer screenshots; actual shared renderer, camera and grab/footprint cues. Owner playtest still required. |
| C29 | Pass | Portrait phone browser flow, all control markup/ranges, minimal geometry-free controller state, no Three.js/mobile audio. |
| C30 | Pass | Shared HUD, QR with actual custom port, original-timestamp feed, dynamic snapshots with per-activation static geometry cache. |
| C31 | Pass | Existing music/effect browser suites plus actual Crane audio activation, unique grab/contact/splash/settled cues and ship horn/win flourish; bounded sound graph. |
| C32 | Pass | Final Crane browser physically completes a job, observes shipWin once and success card/confetti; reload baseline, repeated-round geometry disposal, reactions and mode-return detached-bag cleanup pass. |
| C33 | Pass | Exact candidate image passed offline/upgrade/replacement/privacy/vulnerability gates and native AMD64/ARM64 [CI](https://github.com/manny-est/cart/actions/runs/47773236184). Final 300.064-second soak: 50 active participants, two viewers, 2,480 accepted, API p95 11 ms/max 43 ms, zero closes/errors; app peak 82.9 MiB at one CPU/384 MiB, no OOM. Queue ≤5/events ≤64, observed two bodies/18 pending; ten-body practical test and repeated-loss bounds are separate. |
| C34 | Pass | Separate preview image/project/port/volume/credentials/origin/cookie namespace. Actual LAN browser Join/Host/admin smoke verifies correct QR and unchanged production-cookie sentinels; clean normal-target lobby left for owner. |
| C35 | Pass | Production container ID remains unchanged on healthy published 2.1.0; no merge/tag/registry/publication/deployment. |
| C36 | Pass — owner testing pending | Private owner handoff records exact runtime commit/local image ID, viewer/join/admin URLs, credential retrieval, preview-only lifecycle and manual checklist. READY FOR MANNY TO TEST — AWAITING EXPLICIT APPROVAL. |

Sources: [engine tests](../test/crane.test.mjs), [runtime/API/migration tests](../test/runtime-crane.test.mjs), [browser walkthrough](../test/crane-browser.mjs), [practical default job](../scripts/verify-crane-practical.mjs), [image replacement](../scripts/verify-crane-image.mjs), [bounded soak](../scripts/soak-crane.mjs). Private logs/resource identities/credentials stay outside Git.

Final local `npm test`: 214 passed, zero failed/skipped. Exact runtime CI passed all browser/proxy/security and both native image jobs; publish was skipped. Final QR assertion/screenshot refresh is test/documentation only. Soak software-rendered viewers averaged about 148 ms/frame (roughly 6.7 fps); no claim of physical-display smoothness. Memory sampling rose with bounded warm-up caches and dropped to 57.7 MiB after the soak; peak was 82.9 MiB. No physical phone, Safari or speaker test was performed.
