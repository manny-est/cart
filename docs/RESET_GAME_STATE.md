# Factory reset — unreleased review

**Admin → Game → RESET GAME STATE** replaces the portal's partial New game control. The prompt explicitly warns that it erases game data, restores settings and disconnects every mobile guest. Type `RESET GAME STATE` exactly; cancel/wrong text sends no reset request. The server independently checks the exact phrase, authenticated admin session, CSRF and origin. Hosts, guests and bearer integrations cannot factory-reset. This is destructive and has no in-app undo.

## What resets

All active and inactive saves reset together. Co-op returns to the shipped `department` layout at level 1 with zero falls/completions, a full battery, fresh rescue allowance and no earned Goose Club cover. Crane returns to ship 1/setup with no old cargo, losses, elapsed time, result or comparison. VS returns to its lobby with zero rounds/scores/falls/rescues. Shared player statistics/cooldowns, crew best-time/fewest-loss aggregates and their result receipts, run/result/retry history, active/queued work, goose planners, feed/reactions and API inspector history are erased.

Every guest session/challenge, registered name/GUID, Host/team enrollment and assignment history is revoked/deleted. Phones return to the closed join screen. Enabling participation again cannot revive old guest cookies; every player must join afresh. The reset does not automatically re-enroll anyone.

All SQLite game settings are removed and shipped defaults take effect: co-op selected; all game modes available; Host mode selection off; mobile participation off, capacity 50, sessions 8 hours, QR presentation; identity-by-name and normal five-second cooldown; movement 5/steering 10 with locks off; normal Crane target 10/time 8 minutes and default units; VS five eight-minute rounds with goose saves off; admin cooldown exemption off; banners/custom logo/review label disabled. Custom/practice setup and server policies are cleared. The optional seed control is removed from this factory action; the legacy API `newRun` retains its historical partial co-op behavior for compatibility.

Each browser clears Cart's stored graphics/cue and effects/music volume preferences when it sees the durable reset epoch, then reloads once to rebuild camera/render/audio/UI state from defaults. Multiple open tabs each react; offline clients clear their old preferences on their next connection. Unrelated origin storage and OS/browser accessibility preferences are untouched. Audio starts off again, volumes default to effects 25%/music 10%, and Crane graphics return to Auto with steady/high-contrast overrides off.

## What survives

Deployment/security wiring survives: admin password, integration token, current administrator session, public origin/port, trusted proxy rules, cookie namespace and database location/volume. There is no insecure shipped factory password to substitute. External deployment/configuration files and service logs are not deleted. The configured logo file, if mounted externally, is disabled rather than removed from the host.

Only new reset bookkeeping survives inside game data: a durable reset ID/defaults marker and the new audit row. A persisted factory-defaults profile prevents old environment values for gameplay/join/branding from silently restoring custom settings after restart. Later in-app mode/rule/presentation changes work normally. Mobile enablement remains a runtime toggle; its startup default after factory reset is disabled.

## Persistence and audit

Detached shipped-default engines are built before touching the running game. One SQLite `BEGIN IMMEDIATE` transaction clears world/player/settings/identity/record tables, writes fresh checkpoints and then inserts the reset audit row/defaults marker. Only after commit are engines/configuration swapped and sessions revoked. A transaction failure leaves old game state, settings and sessions intact. Old attempts, callbacks and inspector requests cannot restore erased history.

`Server admin · resetGameState · completed` is the first new activity entry and follows the normal 30-second feed fade. Its durable ID/timestamp remains visible as **Last complete reset** in the portal and `lastGameReset` in admin state after restart/feed expiry.

API: `POST /api/v1/admin/actions` with `{ "action": "resetGameState", "confirmation": "RESET GAME STATE" }`. Extra reset fields, including custom seed, are rejected. Existing non-factory API `newRun` remains backward compatible; the portal exposes only the factory action.

## Verification

Use disposable data. Cancel the prompt, then submit incorrect text: nothing should change. Type the exact phrase: verify co-op/level 1, empty stats/records/achievement/history, one reset feed row, default rules/settings, closed joining and disconnected phones. Verify50 slots/8-hour sessions/QR defaults and cleared browser quality/audio choices. Re-enable participation and rejoin: old cookies/names do not authenticate automatically. Recreate the disposable container with its existing volume and original custom environment: defaults and erased data must persist, with the reset timestamp available.

Automated evidence covers all three starting modes, file-backed restart against original environment overrides, admin/CSRF/origin/confirmation denial, revocation, defaults, held/queued/retry cancellation, rollback, late inspector requests and multi-tab/offline preference epochs. Browser checks cover actual portal confirmation, forced rejoin, local preference defaults and clean subsequent Crane play. Image acceptance repeats factory reset and container replacement on its uniquely owned disposable volume. Operator production/review saves are never factory-reset for implementation or deployment checks.
