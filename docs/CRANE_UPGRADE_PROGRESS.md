# Approved Crane improvements — review checkpoint

Scope: approved recommendations 1–9, 11 and 12 from CRANE_IMPROVEMENTS.md. Item10 (desktop keyboard commands) and items13–15 are excluded. The explicit Phase1 list includes pickup diagnostics and queue visibility; these were implemented in Phase1 even though the earlier estimates called them Medium.

Phase1 complete: authoritative container/whole-shipment stability progress and fresh counted-cargo HUD cue; distinct grab/release and travel/hoist/yaw synthesis; Host two-container/12-minute practice with normal cooldowns/server locks and restoration of normal setup; verdict/zero-loss debrief and Host next-step emphasis; Crane adaptive/manual graphics; server-derived pickup diagnostics; saved steady/high-contrast cues with shape distinctions; manual camera presets/focus without auto-follow; named bounded active/queued actions. No keyboard command bindings added.

Phase1 validation: 228 unit/API tests passed, zero failures/skips; build passed; desktop Crane browser loading/day-night/Host/admin/mode-return flow passed with added graphics, cue and camera assertions. Regression checks include practice permissions/cooldowns/operator-pause, post-practice server-lock restoration, pickup thresholds, immediate hold/cue revocation, queue cancellation, distinct bounded sound profiles and manual-camera ownership.

Phase2 pending: cosmetic mechanism/contact animation and atomic local crew records/debrief comparisons. Production and public releases remain untouched; the existing owner-test gate remains in effect.
