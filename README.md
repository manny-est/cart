# Cart — collective driving club

[![Docker Hub version](https://img.shields.io/docker/v/mannyest/cart?sort=semver&label=Docker%20Hub)](https://hub.docker.com/r/mannyest/cart)
[![Build and release](https://github.com/manny-est/cart/actions/workflows/release.yml/badge.svg?branch=main)](https://github.com/manny-est/cart/actions/workflows/release.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](https://github.com/manny-est/cart/blob/main/LICENSE)

One cart. Everyone drives. Coworkers send API commands to maneuver a shared golf cart through floating obstacle courses. Persistent steering, awkward reversals, exposed edges, and bouncing golf clubs make cooperation frustrating and fun.

![The actual Cart game, with a raised course and rear golf bags](https://raw.githubusercontent.com/manny-est/cart/main/docs/images/game-daylight.png)

- Shared server-owned simulation and synchronized browser viewers.
- Bounded forward/reverse, persistent steering, centering, stop, horn and headlights.
- Seeded slalom, winding and longer courses; falls, safe respawn and finish progression.
- Night levels with real headlight illumination, two rear bags and eight swaying clubs.
- Named command feed that fades over 30 seconds; independent player cooldowns.
- Optional stable GUID tracking, retry protection and participation statistics.
- Password-protected admin UI with browser driving controls.
- One non-root Node.js container and one SQLite volume. All runtime assets are bundled; no accounts, external database, GPU on the server, paid keys or runtime internet connection.

## Install from Docker Hub

Published image: **[mannyest/cart](https://hub.docker.com/r/mannyest/cart)**. Use a numbered version for reproducible deployments; `latest` follows the newest verified stable version. Docker selects the matching published architecture automatically. See the release workflow/notes for the platforms verified for each version.

Requirements: Docker Engine, Docker Compose v2+, and a WebGL 2 browser for viewing. The server itself needs no display or GPU.

Create a fresh directory and download the release's portable configuration; no source clone or build is required:

```bash
mkdir golf-cart && cd golf-cart
curl -fL https://github.com/manny-est/cart/releases/download/v1.0.1/compose.public.yaml -o compose.yaml
curl -fL https://github.com/manny-est/cart/releases/download/v1.0.1/env.example -o .env.example
cp .env.example .env
chmod 600 .env
# Edit .env: set TWO different, long random secrets.
docker compose up -d --wait
```

Open `http://YOUR_HOST:3000/`, administration at `/admin`, and the local API guide at `/docs`. For example, a host named `cart.example.test` serves the game at `http://cart.example.test:3000/`. No default admin password or API token is supplied. Viewing is open on the network where you publish the port; controller commands and administration require their respective credentials.

### Docker Compose example

This portable example matches release 1.0.1. The current source [compose.public.yaml](https://github.com/manny-est/cart/blob/main/compose.public.yaml) additionally passes PUBLIC_ORIGIN for rebuilt images. Both pull the selected image and let Docker choose the network; neither imposes a custom subnet.

```yaml
services:
  cart:
    image: "${CART_IMAGE:-mannyest/cart:1.0.1}"
    ports:
      - "${CART_PORT:-3000}:3000"
    environment:
      ADMIN_PASSWORD: "${ADMIN_PASSWORD:?Set admin password in .env}"
      API_TOKEN: "${API_TOKEN:?Set API token in .env}"
      TRUSTED_PROXY_CIDRS: "${TRUSTED_PROXY_CIDRS:-}"
      USE_USER_GUID: "${USE_USER_GUID:-false}"
      USER_COMMAND_COOLDOWN_SECONDS: "${USER_COMMAND_COOLDOWN_SECONDS:-5}"
    volumes:
      - cart-data:/data
    mem_limit: 384m
    cpus: 1.0
    restart: unless-stopped
    init: true
    read_only: true
    cap_drop: [ALL]
    security_opt: [no-new-privileges:true]
volumes:
  cart-data:
```

The default port mapping is equivalent to `"3000:3000"`. Use `CART_PORT=8085` for `8085:3000`, or `CART_PORT=127.0.0.1:3000` for loopback-only access. To track stable releases automatically, set `CART_IMAGE=mannyest/cart:latest`.

### docker run example

Use a plain, unquoted `.env` file with generated hex/URL-safe secret values for this command; Docker's `--env-file` preserves quote characters literally.

```bash
docker run -d --name golf-cart \
  -p 3000:3000 \
  --env-file .env \
  --init --read-only --cap-drop ALL \
  --security-opt no-new-privileges:true --memory 384m --cpus 1 \
  -v cart-data:/data \
  --restart unless-stopped \
  mannyest/cart:1.0.1
```

## Environment configuration

Example `.env` (replace both placeholders):

```dotenv
ADMIN_PASSWORD=replace-with-a-long-random-admin-password
API_TOKEN=replace-with-a-different-long-random-controller-token
USE_USER_GUID=false
USER_COMMAND_COOLDOWN_SECONDS=5
CART_PORT=3000
```

| Variable | Default | Purpose |
| --- | --- | --- |
| `ADMIN_PASSWORD` | Required | Shared password for `/admin`; no username. Changing it requires container recreation and invalidates sessions. |
| `API_TOKEN` | Required | Separate Bearer token for controller integrations. Keep it out of frontend code. |
| `USE_USER_GUID` | `false` | `false`: normalized, trimmed, case-insensitive names identify players. `true`: require a stable UUID on every command. |
| `USER_COMMAND_COOLDOWN_SECONDS` | `5` | Independent non-negative cooldown per player; `0` disables it. Blank/non-finite values reject. |
| `PUBLIC_ORIGIN` | Empty | Source after 1.0.1: canonical browser origin, e.g. `https://cart.example.test`, for TLS proxies without proxy IP discovery. Requires a rebuilt image; see proxy guide. |
| `TRUSTED_PROXY_CIDRS` | Empty | Exact proxy peer IPs/CIDRs to trust for forwarded host/protocol/client address; see SECURITY.md. Never use wildcard trust. |
| `CART_PORT` | `3000` | Compose host port (or `IP:PORT` binding); container port stays 3000. |
| `CART_IMAGE` | `mannyest/cart:1.0.1` | Optional portable Compose image override, such as `mannyest/cart:latest`. |
| `PORT` | `3000` | Advanced direct-container application port; update the published container port and health check if changing this. |
| `DATA_PATH` | `/data/cart.sqlite` | Advanced SQLite path. Keep it in the persistent `/data` mount. |

No separate browser steering settings or controller token are needed in the admin page. Distance and steering increments are chosen in the Test drive panel; cooldown and GUID mode remain deployment settings.

For Compose, single-quote `.env` values containing a literal dollar sign. A literal dollar sign written directly in Compose YAML is escaped as `$$`. Docker `--env-file` has different quoting rules; generated hex/URL-safe values work unchanged with either installation method. Do not commit your real `.env` or share resolved Compose output containing secrets.

After editing configuration:

```bash
docker compose up -d --force-recreate --wait
```

## Watch, steer and administer

Open `/admin` and sign in using `ADMIN_PASSWORD`; there is no username. Use **Test drive** for directional arrows, steering centering, horn, headlights and stop. Adjust move distance (1–20 units) and steering change (1–10°). **Open live view** opens the game in another tab.

![Actual browser driving controls in the admin panel, using isolated demo data](https://raw.githubusercontent.com/manny-est/cart/main/docs/images/admin-controls.png)

Manual commands use the same API admission, FIFO queue, retry handling and player cooldown as integrations. All admin tabs share the **Admin test driver** identity, including a fixed UUID in GUID mode. The panel shows the countdown, current steering/lights and command outcomes. The controller token stays server-side. **Emergency stop** acts immediately without waiting for a player cooldown.

Other admin controls stop, pause/resume, restart the same layout, skip a level, or start a confirmed new game with an optional seed. New game resets level, falls, lights, participation and cooldowns. Restart/skip wait until any fall/success transition finishes. Settings and participation are read only; there are no player accounts or leaderboards. Sessions are HttpOnly/SameSite cookies, and mutations require CSRF protection.

The game view supports orbit, zoom and camera reset. Enable sound before hearing horns; mute and volume are local to your browser. Reduced-motion preferences soften cosmetics. Every fourth level is dark; API or admin headlights illuminate the route.

![Actual night level illuminated by headlights](https://raw.githubusercontent.com/manny-est/cart/main/docs/images/game-headlights.png)

## HTTPS, Nginx Proxy Manager and Swarm

The source proxy fix after 1.0.1 adds `PUBLIC_ORIGIN=https://cart.example.test`. Pass it into the rebuilt CART container, keep `TRUSTED_PROXY_CIDRS` empty, and configure NPM for HTTPS frontend → HTTP backend with **Websockets Support** and **Force SSL** enabled. No overlay IP discovery or special Swarm networking is required. Use the public HTTPS URL for the viewer and admin; non-browser Bearer API callers can still use the protected backend.

See [the proxy deployment and troubleshooting guide](docs/REVERSE_PROXY.md) for Compose/Swarm instructions, security details, forwarded-header alternatives, and diagnosing `101` followed by immediate disconnect. Existing 1.0.1 images need rebuilding; adding the variable to that image alone cannot apply the fix.

## Controller API

Set `CART_URL` and `CART_API_TOKEN` in your integration's environment. Keep each person's name stable; in GUID mode, reuse one UUID per person.

```bash
curl -X POST "$CART_URL/api/v1/commands" \
  -H "Authorization: Bearer $CART_API_TOKEN" \
  -H "Content-Type: application/json" \
  --data '{"requestId":"move-001","payload":{
    "command":"forward","user":"Example player",
    "userGuid":"7f41180a-72a7-46ec-bc47-804c0cc0f142",
    "distance":5
  }}'
```

| Command | Parameter and effect |
| --- | --- |
| `forward`, `reverse` | `distance`: 1–20, default 5. Move at 20 units/s along the current steering arc, then stop. |
| `steerLeft`, `steerRight` | `angleDeg`: 1–10, default 10. Persistent steering clamped to ±30°; stationary steering does not rotate the chassis. |
| `steerCenter` | Straighten the front wheels. |
| `stop` | Cancel earlier unfinished commands after normal player admission. |
| `honk` | `durationMs`: 100–1000, default 300. Shared one-second horn cooldown; suppression still consumes the player's turn. |
| `lights` | `enabled`: boolean, or omit to toggle. Shared headlights survive falls and level changes. |

A `202` receipt includes command ID, acceptance time, next allowed time, run/level/attempt identifiers. Read `GET /api/v1/commands/{id}` for completion, blocked/cancelled/suppressed outcomes and actual distance. Read `/api/v1/state`, `/api/v1/level`, `/api/v1/config` or `/ws` for shared state. Full schemas/examples are bundled at `/docs` and `/api/v1/openapi.json`.

There are five pending FIFO drive slots; horn/lights apply on the next simulation tick, and stop takes priority over earlier unfinished work. Every accepted player command consumes that player's turn, including horn, lights and stop. Other players can act immediately. Invalid, busy, stale or cooldown-rejected requests consume no turn and never appear in the feed.

```http
HTTP/1.1 429 Too Many Requests
Retry-After: 4

{"error":"USER_COOLDOWN","message":"Wait before your next command.","retryAfterMs":3600}
```

Respect the returned wait rather than retrying continuously. Bodies must be JSON, at most 8 KiB, with allowlisted parameters and a 1–48-character display name. Errors include 400 invalid input, 401 missing/invalid credentials, 403 admin CSRF failure, 409 stale context/inactive phase/conflicting retry, 413 body too large, 415 non-JSON, 429 cooldown/queue/request limits, and 503 storage failure.

Reuse `requestId` only for an identical retry of one intention. The bounded ten-minute in-memory cache returns the original receipt before cooldown/phase/context checks, without another effect. Changed content conflicts. Optional `expectedLevelInstanceId` and `expectedAttemptId` alongside `payload` guard against stale new input. Restart clears retry/results/feed history; there is no cross-restart exactly-once promise. Names/GUIDs are trusted integration attribution, not player authentication.

## Node-RED integration

Configure an HTTP Request node for POST to the command endpoint. Supply the person's name, stable GUID (when enabled) and one unique intention ID upstream. Preserve the **outer** `payload` object in the HTTP body:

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

Store the token in the integration environment. Show `retryAfterMs` on 429; a timer is optional, and the server enforces cooldown across concurrent senders. Node-RED is not required to run the game.

## Updates, persistence and backup

```bash
# Update the selected image; change CART_IMAGE first for a new pinned version.
docker compose pull
docker compose up -d --wait

# Stop or remove containers without deleting saved progress.
docker compose stop
docker compose down
```

SQLite at `/data/cart.sqlite` retains run/level, exact geometry, falls, lights, participation and unexpired cooldowns. Container replacement safely respawns at the saved level's start with centered steering and a new attempt. Queued movement, sessions, live feed, recent results and retry cache are intentionally transient. Do not use `down -v` unless you intend to delete the game.

Back up the stopped database and its journal files together; these commands use the portable Compose service `cart`:

```bash
mkdir -p backups/cart-data
docker compose stop cart
docker compose cp cart:/data/. ./backups/cart-data/
docker compose start --wait cart
```

Restore a complete backup into the stopped volume, repair non-root ownership, then start:

```bash
docker compose stop cart
docker compose cp ./backups/cart-data/. cart:/data/
docker compose run --rm --no-deps --user root --cap-add CHOWN cart chown -R node:node /data
docker compose start --wait cart
```

Use a fresh backup directory per backup and protect player identifiers. Back up `.env` separately through your normal secret-handling process. `/healthz` checks the process; `/readyz` checks game/storage readiness. Storage failure stops mutations until the volume is repaired and the app restarted.

## Build, test and publish

For source development, use Node.js 24+ and npm:

```bash
npm ci
npm run build
npm test
npx playwright install --with-deps chromium
npm run test:admin
npm run test:browser
docker build -t cart:dev .
node scripts/verify-image.mjs cart:dev
```

Browser checks use isolated demo data; no live game is reset. Screenshots can be redirected with `CART_TEST_OUTPUT` and `CART_ADMIN_TEST_OUTPUT`. The source checkout's `compose.yaml` is a generic development configuration; use `compose.public.yaml` for pull-only distribution. Portable development instructions are in [docs/DEVELOPMENT.md](https://github.com/manny-est/cart/blob/main/docs/DEVELOPMENT.md).

The [release workflow](https://github.com/manny-est/cart/actions/workflows/release.yml) runs regression/browser checks and native image verification before publishing. Stable `vMAJOR.MINOR.PATCH` tags trigger publication; numbered Docker tags are never overwritten. CI builds/tests each platform, uploads verified images by digest, assembles the numbered manifest, verifies a pulled release image, promotes `latest` only for a newer stable version, and creates the GitHub release. Docker Hub documentation sync is attempted when token permissions allow it.

Configure repository variable `DOCKERHUB_USERNAME` and secret `DOCKERHUB_TOKEN`. To publish a subsequent version:

1. Update `package.json`/lockfile version, the portable default image, README download links and `docs/releases/VERSION.md`.
2. Commit/push to `main` and let the checks pass.
3. Confirm the numbered Docker tag is unused, then push a matching stable Git tag:

```bash
git tag -a v1.0.2 -m "Cart 1.0.2"
git push origin v1.0.2
```

Never move a published release tag or reuse a numbered Docker version. The workflow serializes publication and protects `latest` from older version tags. If a release partially publishes, retain its existing digest and inspect the failed run before resuming; do not overwrite it.

## License and practical limits

Original source and procedural assets are **MIT licensed**; see [LICENSE](https://github.com/manny-est/cart/blob/main/LICENSE). Redistribution notices are in [docs/THIRD_PARTY_NOTICES.md](https://github.com/manny-est/cart/blob/main/docs/THIRD_PARTY_NOTICES.md) and `third_party/`. Three.js, Fastify and dependencies are bundled; no runtime model/font/sound downloads are required.

One instance owns one world. This is a friendly department game, with a 64-viewer safeguard rather than a large-scale multiplayer benchmark. Keep clocks sane for timestamp cooldowns. Public internet hosting, TLS and integration identity policy are separate operator decisions. See [SECURITY.md](https://github.com/manny-est/cart/blob/main/SECURITY.md) for trusted-LAN and HTTPS deployment guidance, proxy trust configuration and private vulnerability reporting. Headless checks verify audio activation/synthesis; physical speaker output depends on the viewing device.
