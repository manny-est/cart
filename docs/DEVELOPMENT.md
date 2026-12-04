# Development and isolated verification

Use Node.js 24+, npm and Docker. The public Compose installation is documented in README.md. Local operator instructions and deployment checkpoints are intentionally maintained outside this public repository.

```bash
npm ci
npm run build
npm test
npx playwright install --with-deps chromium
npm run test:features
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
| CART_VERIFY_BROWSER | Set 1 to include the actual image browser walkthrough. |
| CART_BROWSER_CONTAINER_IMAGE | Optional matching Playwright container override for network-disabled browser checks. |

`verify-image.mjs IMAGE` uses unique temporary containers/volumes and loopback ports. It checks image privacy, API commands, state transitions, cooldown/retry behavior, GUID mode, administration, persistence, backup/restore and offline runtime. `verify-compose.mjs IMAGE` exercises the portable Compose file with a unique project and generated credentials. `verify-offline.mjs IMAGE` tests a network-disabled container; optional browser checks use a matching Playwright image and no deployment configuration mounts.

The generic development Compose project is separate from production. Keep operator-specific network settings, source paths and secret configuration outside the public checkout. Do not prune shared Docker resources. See SECURITY.md for reverse proxy and security verification guidance.

For the HTTPS-origin fix, `test/proxy.test.mjs` supports `CART_VERIFY_HTTPS_BROWSER=1` (Playwright Chromium and OS libraries), `CART_VERIFY_NGINX=1` (Linux Docker with a disposable digest-pinned Nginx container), and optional `CART_PROXY_TEST_OUTPUT` for browser screenshots. Both flags together test real Nginx TLS termination, sustained WSS messages and browser recovery after proxy restart. Only the generated fixture is restarted. See [proxy deployment and troubleshooting](REVERSE_PROXY.md).

`test/features.mjs` uses an isolated logo-enabled fixture and independent credentials; optional CART_FEATURE_TEST_OUTPUT sets its screenshot directory. External mode requires CART_TEST_URL plus explicit independent ADMIN_PASSWORD/API_TOKEN values and a temporary logo-enabled, zero-cooldown test deployment. It must never point at a live game. Screenshots are captured only with API token redaction restored.
