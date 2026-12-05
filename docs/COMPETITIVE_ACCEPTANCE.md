# Competitive upgrade evidence

Target: integrated 2.0.0; development branch `feat/competitive-v2`. Paused at owner request before SSD installation. Incomplete development checkpoint; no release or production migration yet. Evidence is recorded only after checks run.

Baseline: clean main at 6891fcb; running immutable 1.4.0 digest matches the recorded release. Running goose/game module SHA-256 values match checkout. Read-only inspection found level 17 with current band 11 and rescue consumed. This does not reproduce an every-level allowance or establish a root cause. Existing narrow pre-drive refund and explicit admin reset remain relevant; additional lifecycle regression checks pending.

| Criteria | Evidence/status |
| --- | --- |
| A01 | Pending implementation and focused validation. |
| A02 | Pending implementation and focused validation. |
| A03 | Pending implementation and focused validation. |
| A04 | Pending implementation and focused validation. |
| A05 | Pending implementation and focused validation. |
| A06 | Pending implementation and focused validation. |
| A07 | Pending implementation and focused validation. |
| A08 | Pending implementation and focused validation. |
| A09 | Pending implementation and focused validation. |
| A10 | Pending implementation and focused validation. |
| A11 | Pending implementation and focused validation. |
| A12 | Pending implementation and focused validation. |
| A13 | Pending implementation and focused validation. |
| A14 | Pending implementation and focused validation. |
| A15 | Pending implementation and focused validation. |
| A16 | Pending implementation and focused validation. |
| A17 | Pending implementation and focused validation. |
| A18 | Pending implementation and focused validation. |
| A19 | Pending implementation and focused validation. |
| A20 | Pending implementation and focused validation. |
| A21 | Pending implementation and focused validation. |
| A22 | Pending implementation and focused validation. |
| A23 | Pending implementation and focused validation. |
| A24 | Pending implementation and focused validation. |
| A25 | Pending implementation and focused validation. |
| A26 | Pending implementation and focused validation. |
| A27 | Pending implementation and focused validation. |
| A28 | Pending implementation and focused validation. |
| A29 | Pending implementation and focused validation. |
| A30 | Pending implementation and focused validation. |
| A31 | Pending implementation and focused validation. |
| A32 | Pending implementation and focused validation. |
| A33 | Pending implementation and focused validation. |
| A34 | Pending implementation and focused validation. |
| A35 | Pending implementation and focused validation. |
| A36 | Pending implementation and focused validation. |
| A37 | Pending implementation and focused validation. |
| A38 | Pending implementation and focused validation. |

## Checkpoint evidence (not final acceptance)

- Baseline: 84 tests passed. Integrated run before final recovery-test edits: 136 tests passed.
- `test/competition.test.mjs`: focused shared-course/contact, independent cart state, rounds/ties/timing, respawn/battery/goose and recovery checks.
- `test/competition-members.test.mjs`: join balance, host election/transfer/succession, session authority/context and team-history checks.
- `test/runtime-competition.test.mjs`: API/mobile/admin permissions/routing/locks/retries/cooldown/GUID checks. Final file-backed restart additions still need validation.
- `test/control-policy.test.mjs`: locked values/centering and co-op consumed allowance across levels/restart.
- `test/sound.test.mjs`: audio baseline/dedup/motor/voice bounds. `test/viewer-competition.mjs`: synthetic shared-viewer/QR/team/cosmetics/audio browser walkthrough passed.
- Existing admin browser walkthrough passed. Existing mobile browser walkthrough failed during screenshot capture. Other browser walkthroughs have no final recorded passing result for this branch.

All A01–A38 rows remain pending final acceptance. No image/release/deployment evidence is claimed. Full UI, migration/recovery, security, resource-soak and publication gates remain required. See BUILD_STATUS.md for pause and resume instructions.
