# Release acceptance

Source candidate: the commit containing the implementation refinements and browser/deployment walkthrough scripts (resolve with Git history). Previous milestone: `54a3119`, branch `main`. This report is finalized after the remaining Docker checks.

Completed verification: 23 automated engine/API tests; 48 seed/level combinations across every template and dark schedule; full Playwright walkthrough with actual WebGL rendering and multiple browser viewers. Screenshots were inspected, including daylight cart/bags, moving cart, horn, fall, finish, dark-off/on, mobile, and admin. Screenshots stay under `/mnt/cart/tmp/browser` rather than accumulating in Git.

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
| AC-22 | SQLite unit restart tests pass; clean Docker replacement/cooldown/backup-restore walkthrough pending | Pending Docker |
| AC-23 | Multi-stage image builds, non-root review stack healthy; network-disabled final walkthrough pending | Pending offline |
| AC-24 | Source, MIT and third-party license texts, scope, README/API/Node-RED/config/lockfile and tests present | Pending final handoff |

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
