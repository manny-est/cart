# Crane — unreleased owner review

Crane adds cooperative ship loading to the existing Cart application, alongside Cart Cooperative and Cart VS. It is an isolated review candidate: no stable release/version has been selected. Production and published installation examples remain on 2.1.0. Publication, default-branch merge and production deployment require Manny's explicit approval of the tested candidate.

All players share one crane. Join through the same QR/`/join`; first eligible mobile guest hosts, while bearer integrations never claim hosting. The Host controls target (1–20), time (2–20 minutes), automatic difficulty, independent motion steps/locks, round lifecycle, removal and host transfer. Hosting retains the ordinary personal cooldown. A disconnected host has the existing 90-second grace; server admin can replace the host. Server admin retains password/CSRF protected policy and diagnostics.

Start freezes a target-sized manifest, rules and timer, then runs a three-second countdown. Default target is 10, time is eight minutes. Automatic jobs use 8–12 containers with capped layout/size/transfer variation; every fourth job is dark. Retry repeats the job; Next Ship advances difficulty with a fresh seed. Results wait for an explicit next action.

Cargo begins on two dock pads. Short/long containers each count as one. Other jobs wait virtually. Only released, reasonably upright cargo completely inside the ship's deck, supported by deck or stable cargo, with speed below 0.22 units/second and angular speed below 0.18 radians/second qualifies. One second of stability shows Loaded; two continuous seconds for the entire manifest wins. These intervals overlap. Cargo remains dynamic after loading: impacts, grabbing, tipping, support loss and overhang revoke eligibility. All bodies use the same physical pose as the meshes. Physics uses pinned MIT cannon-es 0.20.0 in the single Node process, bounded 240 Hz substeps and at most one active body per manifest entry. No native physics build/service/GPU is required. Cargo uses 0.65 linear/angular damping and no contact stiction: undisturbed loads settle, while later contact can really push a counted load overboard. This intentionally slippery arcade choice avoids effectively pinning loaded bodies. Wait briefly for swing to settle above a landing region before lowering.

A water loss below the visible water plane retires that instance once and schedules the same size/job after two simulation seconds, waiting for a clear pad. The target never changes. Loaded 7/10 becomes 6/10 if one loaded container is lost; losing an unplaced load leaves 7/10. Dry dock drops remain recoverable. Accessible inverted loads can be grabbed and gradually righted by hoisting; collision remains active. A maximum of 20 live cargo bodies and target-sized pending obligations prevents an underwater backlog.

The hook starts over the first pad at height 3. Grab accepts a deterministic exposed target within 1.8 horizontal units and 1.4 vertical units of its top attachment, with yaw aligned within 15 degrees (or half a coarse locked yaw step plus five degrees, whichever is wider). End-for-end alignment is equivalent. Tipped/inverted loads use exposed-face recovery so they remain grabbable. The spreader adapts to short/long length. Grab/Release are explicit; invalid physical attempts report an outcome. Stop cancels powered work while keeping the attachment, gravity, swing and timer running. Pause freezes everything and cancels motor intents. Resume does not replay them. Server-admin pauses remain operator-only across recovery and cannot be bypassed by host Start.

Phone controls cover Left/Right along the ship, Toward Ship/Dock across the gap, Raise/Lower, Rotate Left/Right, Grab/Release, Stop, horn and lights. World directions are independent of camera orbit. Phones contain no renderer/geometry/audio. Viewer has grab-ready highlight, projected load footprint, loaded/settling/loss/time/host HUD, QR and original-timestamp 30-second feed. Effects and quiet original music have independent local activation/volume/mute. Reconnect establishes an effect baseline; pause/hide/disconnect stops loops. Reduced motion removes cosmetic confetti, preserving represented swing.

Server admin selects games and availability. Host game selection is off by default; when explicitly enabled it is limited to lobby/results. An operator may pause an active round and switch away. Inactive simulations do not tick. Returning restores suspended Crane/VS paused, preserves valid sessions/host/team history and personal cooldowns, cancels outgoing work and issues fresh context. Cart's original saves, batteries, goose policies, cosmetics and APIs remain separate.

## API

Use bearer authentication for enrollment and `/api/v1/commands`; use existing mobile sessions for phone commands. Enroll integrations with `POST /api/v1/players/join`, body `{"user":"Loader"}` (include stable `userGuid` when GUID mode requires it). Enrollment returns current guards and grants no Host authority. All Crane players route to one machine.

```json
{
  "requestId": "one-unique-intention",
  "expectedMode": "crane",
  "expectedModeEpoch": "FROM_ENROLLMENT",
  "expectedRoundId": "FROM_ENROLLMENT",
  "expectedAttemptId": "FROM_ENROLLMENT",
  "payload": { "user": "Loader", "command": "raise", "distance": 2 }
}
```

| Commands | Parameter/range/default |
| --- | --- |
| moveLeft, moveRight, moveTowardShip, moveTowardDock | distance, 1–10, default 5 |
| raise, lower | distance, 1–5, default 2 |
| rotateLeft, rotateRight | angleDeg, 1–90, default 15; wraps full yaw |
| grab, release, stop | No numeric parameter |
| honk | Optional durationMs 100–1000; restrained shared suppression |
| lights | Optional boolean enabled |

Defaults/exact locks are independent of Cart steering/movement. Omission binds the effective frozen rule; explicit conflict returns `409 CONTROL_VALUE_LOCKED` without cooldown. Server locks override Host rules; pausing does not unlock rules. All accepted ordinary commands consume the normal five-second personal cooldown. There are five pending FIFO actions; stop has priority. Accepted retry receipts remain keyed by identity/requestId across modes, returned before context/phase/cooldown. Changed intentions conflict. Authentication always comes first. Restart clears transient retry protection. Context-free legacy Cart requests retain their documented limitations in Cart and never execute in Crane.

Admin endpoints `/api/v1/admin/crane`, `/crane-policy`, `/mode-policy` reuse password session/origin/CSRF. Crane lifecycle actions are configure/start/pause/resume/endRound/retry/next/transfer. Host actions use `/api/v1/mobile/host` with current `membership.context`; host permission/context is rechecked at execution. API inspector generates current Crane examples; bundled OpenAPI includes distinct Crane numeric ranges and required guards.

## Persistence and future upgrade

The additive `settings.crane` JSON namespace stores one coherent versioned scene in the existing SQLite database. Cargo poses, quaternions, velocities, attachment, manifest/instances, supply delay, remaining time, stable intervals, losses, result and pause authority are checkpointed together every two active seconds and on attachment/loss/replacement/result/pause/shutdown. A crash may rewind up to two seconds; downtime consumes none. Recovery gives a fresh epoch/attempt, retains one held load, drops motor intents, recomputes eligibility and pauses loading. Countdown recovers paused and restarts its full three seconds on Resume. Results restore once. Sessions/queues/retry cache/effects stay transient. Invalid snapshots fail closed with recoverable data rather than regenerating a round.

For a future approved upgrade, take a consistent SQLite/config backup and retain the exact prior image. Keep volume/secrets/origin/ports and existing selected settings. Rollback uses that previous image; restore a compatible backup if necessary. These instructions do not authorize production changes for this review.

## Owner playtest

1. Open the labeled review viewer and scan its QR with two phones. First joined phone should host.
2. Set target 1 for practice, Start, Grab, Raise twice, move Toward Ship onto the deck, Lower twice, Release. Watch settling then SHIP LOADED!.
3. Retry; rotate both directions while carrying. Compare Stop with Pause during swing.
4. Load several containers and bump them with another load; try a high drop and water loss. Confirm unchanged target and same-size replacement.
5. Transfer Host; check old authority disappears while driving cooldown remains. Try admin exact locks and operator pause.
6. Try a short-limit timeout and Retry/Next Ship. Switch among the three games at permitted boundaries and return to a suspended round.
7. Try ten loads with a small group; assess clarity/swing/music on actual phones and speakers. Report approval or specific changes against the exact candidate identity.

See [acceptance evidence](CRANE_ACCEPTANCE.md) and [checkpoint](CRANE_STATUS.md). Private preview addresses, credentials and exact lifecycle commands are supplied outside this public checkout.

Synthetic candidate screenshots: [day viewer](images/crane-review.png), [night viewer](images/crane-review-night.png), [stable success](images/crane-review-success.png). These contain only disposable test data and an example hostname.

Control-polish follow-up: [UI changes and hands-on test steps](CRANE_POLISH.md).

Harbor art follow-up: [quay/ship modeling, screenshots and viewing instructions](CRANE_HARBOR.md).

Approved two-phase additions: [items1–9,11–12 and verification](CRANE_APPROVED_UPGRADE.md). Keyboard commands remain excluded.
