# Cart — collective driving club

A small API-controlled golf cart game for coworkers. One shared cart, persistent steering, floating courses, exposed edges, occasional darkness, and two rear golf bags full of wobbling clubs. The server owns every movement; browser viewers share one world.

Original code is MIT licensed. One Node.js 24 process serves Fastify, a bundled Three.js scene, WebSockets, a plain HTML admin page and SQLite. One Docker container and one persistent volume; no accounts, external runtime services, paid keys or downloaded models.

## Start and review

Requirements: Linux with Docker Engine and Compose v2 or later. The first build downloads public npm dependencies and the official Node image. Runtime works without outbound networking or a GPU. Viewers need a WebGL 2 browser.

```bash
cd /mnt/cart/workspace
cp .env.example .env  # only on a new checkout; preserve an existing .env
chmod 600 .env
# Edit .env: replace BOTH placeholder secrets with different random values.
docker compose up -d --build --wait
```

On the supplied host, `.env` already contains generated local secrets. The game is available on the LAN at **http://192.168.1.55:3000/**, administration at **http://192.168.1.55:3000/admin**, and the API guide at **http://192.168.1.55:3000/docs**. Local access through http://127.0.0.1:3000 also works.

Compose supports the standard `HOST_PORT:CONTAINER_PORT` mapping:

```yaml
ports:
  - "${CART_PORT:-3000}:3000"
```

With `CART_PORT=3000` this is equivalent to `"3000:3000"` and publishes the game on the host's network interfaces. Change `CART_PORT` in `.env` (for example `8085`), or edit the mapping directly to `"8085:3000"`, then apply it with `docker compose up -d --force-recreate --wait`. Keep the container port at `3000`.

For loopback-only access instead, set `CART_PORT=127.0.0.1:3000`; an SSH tunnel can then provide remote access:

```bash
ssh -N -L 3000:127.0.0.1:3000 roamance@YOUR_SERVER
```

The current LAN exposure was requested for testing. No router port forwarding or server firewall changes were made.

```bash
docker compose ps                         # readiness / health
docker compose logs --tail=50 golf-cart   # no secrets are logged
docker compose stop                      # stop; retain container and data
docker compose start --wait               # start existing container
docker compose down                      # remove this project's services, retain data
```

The Compose project is named `cart`; only its network, container and volume are managed. Its dedicated bridge uses `10.241.253.0/28` because this host's default subnet pools are exhausted. If that subnet conflicts on another host, set optional `CART_SUBNET` to an unused private subnet. Never prune shared Docker resources. The review stack uses a normal private bridge; offline functionality is separately verified with `--network none`.

## Configure and update

Edit the ignored `.env`, then recreate the container:

```bash
docker compose up -d --force-recreate --wait
```

| Setting | Meaning |
| --- | --- |
| `ADMIN_PASSWORD` | Required shared admin password, no default. Set/change here; sessions clear on recreation. |
| `API_TOKEN` | Required distinct controller Bearer token. Keep it in integration environment configuration. |
| `USE_USER_GUID` | `false` by default: trimmed NFKC-normalized case-insensitive names identify players. `true`: a stable UUID is required on every command; changing display name does not reset cooldown or activity. |
| `USER_COMMAND_COOLDOWN_SECONDS` | Nonnegative finite number, default `5`; `0` disables player cooldown. Blank or non-finite values are rejected. |

Names and GUIDs are trusted attribution from your integration, not authentication. People with the same normalized name share a cooldown in name mode. Name/GUID records use separate namespaces; changing mode displays that mode's records without merging people. Existing unexpired cooldown timestamps survive configuration changes. Settings are read only in the admin UI.

Compose explicitly passes interpolated `.env` values into the container. A literal dollar sign in `.env` is easiest single-quoted: `ADMIN_PASSWORD='contains$a$dollar'`. A literal dollar sign directly in a Compose YAML value must be escaped as `$$`. Do not print `docker compose config` output into shared logs because it resolves secrets.

To update source while preserving the volume:

```bash
git pull --ff-only
docker compose up -d --build --wait
```

The application container runs as non-root, with a read-only root filesystem and writable `/data` volume. No dependencies install at startup. `/healthz` checks the process; `/readyz` reports game/storage readiness. On a storage write failure, mutation admission stops with 503 and the game displays an error; fix the volume and restart.

## Drive through the API

Set `CART_URL` to the running server and `CART_API_TOKEN` to the integration token using your secure environment mechanism. The frontend never receives that token or the admin password.

```bash
curl -X POST "$CART_URL/api/v1/commands" \
  -H "Authorization: Bearer $CART_API_TOKEN" \
  -H "Content-Type: application/json" \
  --data '{"requestId":"move-001","payload":{
    "command":"forward","user":"Manny Estrella",
    "userGuid":"7f41180a-72a7-46ec-bc47-804c0cc0f142",
    "distance":5
  }}'
```

A 202 receipt includes `id`, `acceptedAt`, `nextAllowedAt`, `runId`, `levelInstanceId` and `attemptId`. Read `GET /api/v1/commands/{id}` for `completed`, `blocked`, `cancelled` or `suppressed` outcomes with `actualDistance` and any interruption `reason`. Results expire after ten minutes. `GET /api/v1/state`, `/api/v1/level`, `/api/v1/config` and the read-only `/ws` stream provide shared state. The current contract and examples are bundled at `/docs` and `/api/v1/openapi.json`.

| Command | Optional parameter / behavior |
| --- | --- |
| `forward`, `reverse` | `distance`: 1–20, default 5. Speed 20 units/s; stop after requested distance or first obstruction. |
| `steerLeft`, `steerRight` | `angleDeg`: 1–10, default 10. Persistent steering clamped to ±30°. Stationary steering does not turn the chassis. |
| `steerCenter` | Return steering to zero. |
| `stop` | After normal cooldown admission, cancel earlier unfinished commands. Harmless during falls/transitions. |
| `honk` | `durationMs`: 100–1000, default 300. Shared one-second horn cooldown; suppression still consumes the player's turn. |
| `lights` | `enabled`: boolean, or omit to toggle. Shared across viewers and preserved through falls/level changes. |

Movement/steering are FIFO with five pending actions. Horn/lights apply on the next simulation tick. Accepted stop takes priority over earlier unfinished actions; later accepted drive actions retain their order. Queue overflow rejects without charging cooldown. The simulation runs at fixed 60Hz with 20Hz state snapshots, independent of viewers.

Display names are required, trimmed, 1–48 characters, and rendered as text. Unknown fields, invalid UUIDs in GUID mode, non-finite/out-of-range values and wrong command parameters reject with 400. Bodies are at most 8 KiB. Use JSON. Missing/invalid controller credentials return 401; admin CSRF failures return 403; stale context, inactive phase and changed retries return 409; large bodies return 413; non-JSON content returns 415; storage failure returns 503.

Each player's five-second timer begins on acceptance, including steering, stop, honk and lights. Another person can act immediately. Concurrent requests for one identity cannot bypass the timer. A rejection does not change activity or extend the timer:

```http
HTTP/1.1 429 Too Many Requests
Retry-After: 4

{"error":"USER_COOLDOWN","message":"Manny can send another command in 4 seconds.","retryAfterMs":3600}
```

Respect `retryAfterMs`; do not retry in a tight loop. `QUEUE_BUSY` and independent request limits also return 429. The independent burst guard allows 160 HTTP requests/second per source IP and 64 WebSocket viewers, with backpressure disconnection for slow viewers; these safeguards are not player turn timers.

`requestId` is optional and recommended. Reuse it only for identical retries of one intention. An authorized, structurally valid identical retry returns the original receipt before cooldown/phase/context checks, without a new action or activity row. Changed content for that identity/requestId returns 409. The cache lasts ten minutes, is bounded to 10,000 recent commands, and clears on restart; there is no cross-restart exactly-once guarantee. Optional `expectedLevelInstanceId` and `expectedAttemptId` alongside `payload` prevent stale new input. Rejections never appear in the public feed.

### Node-RED

Put the token in the integration environment. Populate `msg.playerName`, a stable `msg.playerGuid` (required only in GUID mode) and a unique `msg.commandRequestId` upstream. In a Function node:

```js
msg.headers = {
  "Content-Type": "application/json",
  "Authorization": "Bearer " + env.get("CART_API_TOKEN")
};
msg.payload = {
  requestId: msg.commandRequestId,
  payload: {
    command: "forward",
    user: msg.playerName,
    userGuid: msg.playerGuid,
    distance: 5
  }
};
return msg;
```

Connect an HTTP Request node configured for POST to `$CART_URL/api/v1/commands`. Preserve the **outer** `payload` object in the HTTP JSON body. No Node-RED runtime is required by the game.

## Watch and administer

The browser has a raised orbit/zoom view, reset camera, top-right level/fall counters and an activity feed that fades linearly over 30 seconds from original acceptance. Reduced-motion preferences soften cart cosmetics and keep feed rows readable until expiry. Two rear bags and eight attached clubs sway cosmetically; they have no physics or network bodies.

Every fourth level is dark. API headlights illuminate real surfaces in front of the cart. Enable sound with a button before hearing a horn; mute and volume affect only your browser. The horn is also visible. Refresh/reconnect restores live state without replaying old horn sounds or extending feed expiry. Audio hardware/output remains the viewer's responsibility.

At `/admin`, enter `ADMIN_PASSWORD`. The eight-hour HttpOnly/SameSite session is separate from the controller token. Mutating admin calls require the session's CSRF token; the page handles this. Failed logins are throttled. Logout ends the session. HTTPS deployments use Secure cookies; this review deployment uses HTTP on the LAN.

The **Test drive** panel sends forward/reverse, left/right steering, centering, stop, horn and headlight commands. Adjust move distance (1–20) and steering increments (1–10 degrees). Open the live view in another tab to watch. The panel uses `POST /api/v1/admin/commands` with your existing admin session and CSRF token; the controller token stays on the server. Commands use exactly the same validation, FIFO queue, retry handling, participation and player cooldown as controller commands. All admin viewers share the stable **Admin test driver** identity (with a fixed UUID in GUID mode), so refreshing or opening another tab does not bypass cooldown. A countdown and command outcome show when the next command is available. **Emergency stop** uses the existing immediate operator stop and ignores player cooldown.

Controls: stop, pause/resume, restart the same layout, skip to next level, and confirmed new game with optional seed. Stop/pause do not add falls or consume a player turn. Stop cannot reverse an already-started fall. Restart/skip are unavailable during fall/success transitions; wait for the transition to finish. New game explicitly resets level, falls, headlights, current-run participation and cooldowns. Settings and participation tables are read only. Skips do not count as earned completions.

## Courses and persistence

Three deterministic protected-route templates provide slalom, winding, and longer courses. Seed, generator version, level and settings reproduce layouts; obstacles stay outside the protected corridor. Generation checks support and collision with the same geometry rules as play and has a straight safe fallback. Difficulty caps. Spawn and finish areas stay clear. Movement uses a bicycle model with 0.1-unit collision substeps; this is an arcade vehicle, not a full vehicle physics engine.

A fall begins when the chassis center leaves the platform, counts once, cancels stale commands, and respawns after two seconds on the same layout. A finite directed finish crossing with the whole footprint supported advances once after a three-second transition. Reverse travel can count if it crosses from the approach side. Lights persist; steering centers on respawn.

SQLite at `/data/cart.sqlite` persists course geometry, seed, level, falls, run identifiers, lights, participation and cooldown timestamps transactionally. Container replacement safely respawns on the saved course with a new attempt; it adds no fall and discards pending commands. Queues, recent results, live feed, retry cache and admin sessions are intentionally transient.

### Backup and restore

Stop writes before copying the SQLite database and any journal files. Do not remove the volume with `down -v`.

```bash
mkdir -p /mnt/cart/dev/backups
docker compose stop golf-cart
docker compose cp golf-cart:/data/. /mnt/cart/dev/backups/cart-data/
docker compose start --wait golf-cart
```

Restore the directory contents into the stopped container's mounted volume, retaining the non-root ownership:

```bash
docker compose stop golf-cart
docker compose cp /mnt/cart/dev/backups/cart-data/. golf-cart:/data/
docker compose run --rm --no-deps --user root --cap-add CHOWN golf-cart chown -R node:node /data
docker compose start --wait golf-cart
```

Use a fresh backup directory for each backup; preserve all `cart.sqlite*` files together. Backups contain player identifiers and cooldown timestamps, so keep them private. Configuration secrets live separately in `.env`; back that up through your normal secret-handling process.

## Develop and verify

Use Node.js 24+, npm and a supported Playwright browser environment. Host Node is optional for deployment.

```bash
npm ci
npm run build
npm test
npx playwright install --with-deps chromium
npm run test:browser
```

Browser tests launch an isolated in-memory application, exercise real APIs and multiple viewers, and save a small set of screenshots under `/mnt/cart/tmp/browser` (override `CART_TEST_OUTPUT`). The tests include one full API-driven course, a fall/respawn, night headlights, sound enable/mute, admin controls, reconnect and feed aging. If host desktop libraries are unavailable, run the checks in a Playwright container with the installed browser cache mounted; the acceptance report records the tested command. Browser tests require software WebGL or a GPU-capable browser; the application server does not.

For the host-specific complete delivery checks, use `node scripts/verify-deployment.mjs` (committed HEAD, separate clean checkout/Compose project on port 3001) and `node scripts/verify-offline.mjs` (built `cart:verified` image with networking disabled). The offline script uses the task-local browser/tool paths recorded in `docs/ACCEPTANCE.md`. These scripts remove only their own temporary containers and test volume. The normal `cart` deployment remains running.

`AGENTS.md` records operating authority, `docs/SPEC.md` preserves the complete approved project scope, `docs/BUILD_STATUS.md` is the resumable checkpoint, and `docs/ACCEPTANCE.md` records release checks. Dependency/asset inventory is in `docs/THIRD_PARTY_NOTICES.md`; retained licenses are in `third_party/`.

Practical limits: one instance owns one world; keep clocks sane for timestamp cooldowns. This is a friendly department integration, not a hostile public multiplayer service. There are no player accounts, identity verification, leaderboards, permanent command history or cross-restart replay guarantees. Source builds need internet; the built game does not. The review is exposed on the LAN for testing; production TLS/domain exposure is a separate deployment decision.
