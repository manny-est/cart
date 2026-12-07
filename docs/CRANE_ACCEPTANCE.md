# Crane acceptance — unreleased

Owner testing and explicit approval are pending. No publication or production rollout is authorized. Source checks use disposable fixtures; browser checks emulate phones and audio graphs, not physical phones/speakers.

| ID | Status | Evidence |
| --- | --- | --- |
| C01 | Pass | Runtime selects three modes; inactive engines do not step. Source/runtime-crane and image held-recovery checks. |
| C02 | Pass | 174 original tests and all nine original browser suites passed on integrated source; populated published 2.1.0 image upgrade passed. |
| C03 | Pass | Engine supported/released predicate, held/hovering rejection and full-target success tests. |
| C04 | Pass | Crane browser phone controls, API ranges and actual pickup/hoist/yaw/release physics. |
| C05 | Pass | Shared player map; runtime transfer/cooldown/retry tests and two-participant real-admission practical run. |
| C06 | Pass | Independent rules/ranges; API locked conflict rejects without cooldown; frozen configuration and server precedence. |
| C07 | Pass | Deterministic exposed target and actual browser pickup; no-target/already-holding outcomes. |
| C08 | Pass | Physical distance constraint and actual quaternion/velocity tests; meshes render authoritative bodies. |
| C09 | Pass | Long suspended yaw contacts/deflects on another body with bounded speeds; 240 Hz substeps. |
| C10 | Pass | Actual suspended-load push knocks a previously counted body off the deck (no post-setup teleport). |
| C11 | Pass | Supported/released/upright/in-bounds predicate plus stable-stack/hover/overhang tests. |
| C12 | Pass | One-second qualification, contact revocation and overlapping two-second final hold tests. |
| C13 | Pass | Exact target ten/loaded seven loss arithmetic; unplaced loss leaves loaded unchanged. |
| C14 | Pass | 25 repeated losses retain same job/size, distinct instances, bounded bodies/queue/events; blocked-pad checks. |
| C15 | Pass | Accessible inverted cargo physically rights during hoist; reachable dock drops remain active jobs. |
| C16 | Pass | Stop versus pause test freezes complete scene only on Pause and retains attachment. |
| C17 | Pass | Full stable hold succeeds once; support loss revokes count; frozen committed result. |
| C18 | Pass | Final-step stable hold wins; same-step water loss invalidates success before timeout. |
| C19 | Pass | Retry preserves seed/manifest with new IDs; Next Ship varies capped layout and starts countdown. |
| C20 | Pass | 80 target/locked-step seed cases plus constructive validated deterministic fallback; complete reference packing on control lattice. |
| C21 | Pass | verify-crane-practical: ten real loads, two enrolled integrations, ordinary 5-second cooldown, 127 commands, 375.74 active test seconds; 110.21 seconds remaining. |
| C22 | Pass | Existing membership suite plus Crane concurrent role reuse/transfer API/browser flow; integration enrollment never hosts. |
| C23 | Pass | Mode permission API test, availability policy, host switch boundary, inactive save and guest/cooldown preservation. |
| C24 | Pass | Mandatory Crane epoch/round/attempt guards and fresh process/mode context; no legacy Cart reinterpretation. |
| C25 | Pass | Original accepted receipt survives switch; changed request conflicts; authentication remains in routes. |
| C26 | Pass | File-backed process replacement while holding preserves exactly one attachment, bodies, cooldown, inactive Cart geometry and cosmetic. |
| C27 | Pass | Engine paused/countdown/result recovery plus file-backed operator pause; fresh transient enrollment and no replay. |
| C28 | Pass | Synthetic day/night viewer screenshots; actual shared renderer, camera and grab/footprint cues. Owner playtest still required. |
| C29 | Pass | Portrait phone browser flow, all control markup/ranges, minimal geometry-free controller state, no Three.js/mobile audio. |
| C30 | Pass | Shared HUD, QR with actual custom port, original-timestamp feed, dynamic snapshots with per-activation static geometry cache. |
| C31 | Pass | Existing music/effect browser suites plus actual Crane audio activation and unique grab/contact/splash/settled cues; bounded sound graph. |
| C32 | Pending final gate | Crane browser exercises physical completion/result, reload baseline, repeated round geometry disposal and mode return (final check pending). |
| C33 | Pending final gate | Initial local amd64 image/offline/upgrade gates passed; initial 5-minute 50-player/2-viewer soak passed (2,462 accepted, API p95 14 ms, 0 closes). Final candidate/native checks pending. |
| C34 | Pending final gate | Separate preview port/project/volume/credentials/origin and cookie namespace; unit isolation rejects production cookie names. Final preview smoke pending. |
| C35 | Pass | Production container ID remains unchanged on healthy published 2.1.0; no merge/tag/registry/publication/deployment. |
| C36 | Pending final gate | Pending exact final candidate/image/preview identity, manual playtest and owner handoff. |

Sources: [engine tests](../test/crane.test.mjs), [runtime/API/migration tests](../test/runtime-crane.test.mjs), [browser walkthrough](../test/crane-browser.mjs), [practical default job](../scripts/verify-crane-practical.mjs), [image replacement](../scripts/verify-crane-image.mjs), [bounded soak](../scripts/soak-crane.mjs). Private logs/resource identities/credentials stay outside Git.
