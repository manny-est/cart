# Acceptance evidence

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

Current affected regression suite: 34 tests pass, including an actual TLS reverse proxy, secure login cookie, CSRF and WSS, wildcard trust rejection and spoofed forwarding-header rejection. Browser tests additionally exercise native POST submission with JavaScript disabled. Full release scans, native CI checks, fresh pulls and final digests are recorded after release verification completes.

History is preserved. Sanitizing the current public tree does not remove old operational documentation from historical commits; no history rewrite or force-push is authorized. Any actual secret finding is reported by location only and requires rotation before release.
