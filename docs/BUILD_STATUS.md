# Current checkpoint

Branch: main. Previous pushed milestone `54a3119`. Current candidate is the implementation refinements commit containing this checkpoint (resolve with `git log -1`). Main is the agreed target and has no required external review.

Completed: every mandatory game/API/admin/persistence feature implemented; all 23 engine/API tests pass; 48 seed/level driveability checks pass; full Playwright browser walkthrough passes with actual API-driven finish/fall, synchronized viewers, graphics, sound controls, fading and mobile. Desktop/mobile/admin/day/night/fall screenshots inspected. README, API/Node-RED examples, source scope, configuration, Docker and license inventory/texts are present. Audit has zero vulnerabilities. Review stack `cart` runs healthy on loopback port 3000; its first image predates the final formatting/docs/refinements and will be replaced at handoff.

Current task: final delivery verification. Remaining: clean-checkout no-cache Docker build; replacement persistence/unexpired cooldowns, GUID/cooldown recreation, backup/restore; offline Docker/browser walkthrough; final AC-22–24 confirmation, final review stack update, final commit/push. No external blocker.

Resolved test setup issues: host browser lacks libatk; use temporary Playwright image and mounted matching browser cache. Browser feed-aging checks now wait for rendered state instead of assuming a frame arrives in 200ms. Docker default address pool exhausted: project subnet 10.241.253.0/28 selected after checking for overlap. Internal bridge suppresses publishing here; review uses ordinary dedicated bridge and offline is verified separately. No shared resources were pruned or reconfigured.

Exact next action: commit this candidate, then run `PATH=/mnt/cart/tmp/node/bin:$PATH node scripts/verify-deployment.mjs`. That script builds committed HEAD from an isolated clean checkout in `/mnt/cart/tmp/cart-acceptance/`, uses project `cart-acceptance`, loopback port 3001 and subnet 10.241.253.16/28, and removes only its own test stack/volume. Next perform offline browser checks and update docs/ACCEPTANCE.md.

Secrets: ignored `/mnt/cart/workspace/.env`, mode 600; never print values. Temporary acceptance environment and backup data remain under `/mnt/cart/tmp/cart-acceptance`, outside Git. Node lives at `/mnt/cart/tmp/node/bin`. Interactive agent work stops when the session stops; no background agent runner is claimed.
