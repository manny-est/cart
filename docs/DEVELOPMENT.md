# Development and isolated verification

Use Node.js 24+, npm and Docker. The public Compose installation is documented in README.md. Local operator instructions and deployment checkpoints are intentionally maintained outside this public repository.

```bash
npm ci
npm run build
npm test
npx playwright install --with-deps chromium
npm run test:features
npm run test:mobile
npm run test:playtest
npm run test:hazards
npm run test:admin
npm run test:browser
node scripts/verify-deployment.mjs
```

Acceptance/offline tests never read deployment .env. For a private comparison-only image scan, explicitly set CART_SCAN_SECRETS_FILE; it is never used to authenticate the test game and values are not logged. External browser tests require explicit ADMIN_PASSWORD and API_TOKEN environment values generated for that isolated test application. Do not point reset-capable acceptance tests at a live game.

| Variable | Meaning |
| --- | --- |
| CART_VERIFY_IMAGE | Existing candidate image to verify; may also be supplied as a script argument. |
| CART_VERIFY_TMPDIR | Existing writable base directory for temporary verification data; defaults to the OS temp directory. |
| CART_VERIFY_REPORT | Optional image-verification JSON report filename. |
| CART_TEST_OUTPUT | Game browser screenshot directory; defaults under the OS temp directory. |
| CART_ADMIN_TEST_OUTPUT | Admin screenshot directory; defaults under the OS temp directory. |
| CART_FEATURE_TEST_OUTPUT | Banner, branding, inspector and battery screenshot directory. |
| CART_MOBILE_TEST_OUTPUT | QR and mobile acceptance screenshots. |
| CART_PLAYTEST_OUTPUT | Goose, club clearance and reaction animation screenshots. |
| CART_HAZARD_TEST_OUTPUT | Hazard/course, sand phone and admin goose-band screenshots. |
| CART_UPGRADE_FROM | Previous published image used to verify an upgrade with an owned volume. |
| CART_VERIFY_MOBILE_BROWSER | Set 1 for the focused published-image mobile walkthrough. |
| CART_VERIFY_BROWSER | Set 1 to include the actual image browser walkthrough. |
| CART_BROWSER_CONTAINER_IMAGE | Optional matching Playwright container override for network-disabled browser checks. |

`verify-image.mjs IMAGE` uses unique temporary containers/volumes and loopback ports. It checks image privacy, API commands, state transitions, cooldown/retry behavior, GUID mode, administration, persistence, backup/restore and offline runtime. `verify-compose.mjs IMAGE` exercises the portable Compose file with a unique project and generated credentials. `verify-offline.mjs IMAGE` tests a network-disabled container; optional browser checks use a matching Playwright image and no deployment configuration mounts.

The generic development Compose project is separate from production. Keep operator-specific network settings, source paths and secret configuration outside the public checkout. Do not prune shared Docker resources. See SECURITY.md for reverse proxy and security verification guidance.

For the HTTPS-origin fix, `test/proxy.test.mjs` supports `CART_VERIFY_HTTPS_BROWSER=1` (Playwright Chromium and OS libraries), `CART_VERIFY_NGINX=1` (Linux Docker with a disposable digest-pinned Nginx container), and optional `CART_PROXY_TEST_OUTPUT` for browser screenshots. Both flags together test real Nginx TLS termination, sustained WSS messages and browser recovery after proxy restart. Only the generated fixture is restarted. See [proxy deployment and troubleshooting](REVERSE_PROXY.md).

`test/features.mjs` uses an isolated logo-enabled fixture and independent credentials; optional CART_FEATURE_TEST_OUTPUT sets its screenshot directory. External mode requires CART_TEST_URL plus explicit independent ADMIN_PASSWORD/API_TOKEN values and a temporary logo-enabled, zero-cooldown test deployment. It must never point at a live game. Screenshots are captured only with API token redaction restored.

## Mobile acceptance

`npm run test:mobile` starts an isolated in-memory application, independent guest/admin sessions and a real viewer. Playwright Chromium must be installed (`npx playwright install --with-deps chromium`). `CART_MOBILE_TEST_OUTPUT` selects screenshot output (OS temporary directory by default). The test locally resolves the synthetic cart.test hostname and independently decodes QR pixels with jsQR. It verifies eight controls, holding/no repetition, shared cooldown/retry/identity, actual fall/respawn, QR layout/persistence and admin revocation. Tests use mobile profiles, not physical devices.

`CART_UPGRADE_FROM=mannyest/cart:1.3.1 node scripts/verify-image.mjs IMAGE` adds previous published-version upgrade evidence using a uniquely owned volume and synthetic credentials. `CART_VERIFY_BROWSER=1` runs all published-image browser walkthroughs, including mobile; `CART_VERIFY_MOBILE_BROWSER=1` selects the focused mobile walkthrough in addition to normal image/API/offline/backup checks. Both require Playwright runtime dependencies. All verification containers/volumes are owned and cleaned by the script; never point it at a live game's volume or reuse deployment credentials. Direct external mobile acceptance additionally requires explicit CART_TEST_ISOLATED=1 and independent test credentials; normal source mode needs neither.

## Visual acceptance and CI timing

`npm run test:playtest` verifies the default-camera goose and earned cover with projected size and ray occlusion, all eight club shafts/cover against the roof under sway, saved award on reload, day/night presentation and a reaction's near-cart position, rise, growth, fade and expiry. It holds only the isolated fixture clock at representative approach/boarding instants for reliable screenshots; native image tests verify normal timed progression and the actual twenty-honk finish. A Three.js `visible` flag alone does not prove that an object is unobscured.

The full browser walkthrough runs two software-rendered viewers on headless CI. Level-advancement synchronization uses a bounded 30-second wait, consistent with other Playwright checks, because software rendering can lag the independently advancing simulation. It still requires the exact new level instance and verifies headlights/rendered state afterward; it does not reconnect, reload or retry to conceal a failed transition. Failure diagnostics retain viewer connection/phase/message counts and server context. This CI allowance is not a production latency benchmark. Physical phones, iOS Safari and actual TV/speaker performance remain manual validation.

The reaction browser check samples fixed authoritative server/browser timestamps while leaving timers, animation frames, networking and the real mobile API/DOM active. It waits for actual rendered styles at the initial and 800 ms ages, verifies upward motion/growth/fade, then advances past expiry. This avoids assuming an 800 ms wall-clock sleep guarantees matching rendered frames under software rendering. Waits remain bounded; there is no reaction resubmission, retry or assertion removal. The clock resumes forward afterward.


## Competitive verification

`npm run test:competitive` exercises the actual isolated server with viewer, Red/Blue phone contexts, Host and password administration. `npm run test:viewer-competitive` checks multi-cart rendering/audio with deterministic snapshots. Unit/API suites include shared contact symmetry, rounds/ties, authority, rule locks, original receipts, per-cart state and file-backed recovery. Source tests use generated credentials and disposable storage.

For a disposable release image at the normal five-second cooldown, set `CART_TEST_ISOLATED=1`, `CART_TEST_URL`, independent `ADMIN_PASSWORD`/`API_TOKEN`, and run `npm run test:soak`. Default duration is five minutes, 50 enrolled integrations and two actual browser viewers. `CART_SOAK_DURATION_MS` permits five to ten minutes; `CART_SOAK_LIMITS` records externally enforced application limits. Record actual container memory/CPU as well. Do not run against production. No .env is loaded. Client/API metrics and cleanup are bounded. Run browser suites sequentially on resource-constrained hosts and clean only owned temporary resources; never prune shared Docker state. Physical phones/speakers remain separate manual validation.

`CART_VERIFY_COMPOSE_OVERRIDE` optionally names an operator-owned test-only Compose override (for example `network_mode: bridge` when a shared host has no free default network pools). The portable file and CI verification remain unchanged. Cleanup stops only its unique project and removes its precisely identified labeled test volume; it never prunes shared resources.

Native and offline image fixtures enforce the production 384 MiB/one-CPU application limit. Temporary offline browser fixtures have explicit names, a 2 GiB/four-CPU ceiling and guaranteed cleanup. These are separate client software-rendering resources, not additional application services.

## Unreleased Crane review

`node --test test/crane.test.mjs test/runtime-crane.test.mjs` checks physical loading/accounting, context, authority, locks and recovery. `node scripts/verify-crane-practical.mjs` completes the default manifest through actual admission/physics with two integrations respecting five-second cooldowns. `node test/crane-browser.mjs` exercises the viewer, separate phone Host/guest, password admin, QR and audio. Use only disposable state. Crane images remain local; do not tag/publish/merge or change production before explicit owner approval. See [Crane](CRANE.md).
