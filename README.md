# Cart — collective driving club

```text
 ▗▄▄▖ ▗▄▖ ▗▄▄▖▗▄▄▄▖
▐▌   ▐▌ ▐▌▐▌ ▐▌ █
▐▌   ▐▛▀▜▌▐▛▀▚▖ █
▝▚▄▄▖▐▌ ▐▌▐▌ ▐▌ █
```

[![Docker Hub version](https://img.shields.io/docker/v/mannyest/cart?sort=semver&label=Docker%20Hub)](https://hub.docker.com/r/mannyest/cart)
[![Build and release](https://github.com/manny-est/cart/actions/workflows/release.yml/badge.svg?branch=main)](https://github.com/manny-est/cart/actions/workflows/release.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](https://github.com/manny-est/cart/blob/main/LICENSE)

> **1.4.0:** mixed course hazards, crossable sand, a goose rescue per ten-level band, and compact admin controls.

One cart. Everyone drives. Coworkers join by phone or send API commands to maneuver a shared golf cart through floating obstacle courses. Persistent steering, awkward reversals, exposed edges, and bouncing golf clubs make cooperation frustrating and fun.

![The actual Cart game, with a raised course and rear golf bags](https://raw.githubusercontent.com/manny-est/cart/main/docs/images/game-daylight.png)

- Optional QR joining with a lightweight phone controller, unique guest names and admin participation controls.
- Shared server-owned simulation and synchronized browser viewers.
- Bounded forward/reverse, persistent steering, centering, stop, horn and headlights.
- Seeded slalom, winding and longer courses; falls, safe respawn and finish progression.
- Night levels with real headlight illumination, two rear bags and eight swaying clubs.
- Named command feed that fades over 30 seconds; independent player cooldowns.
- Optional stable GUID tracking, retry protection and participation statistics.
- Password-protected admin UI with browser driving controls.
- One non-root Node.js container and one SQLite volume. All runtime assets are bundled; no accounts, external database, GPU on the server, paid keys or runtime internet connection.

[Install](#install-from-docker-hub) · [Phone controllers](#join-and-drive-from-a-phone) · [Admin](#watch-steer-and-administer) · [API](#controller-api) · [Troubleshooting](#troubleshooting) · [Development](docs/DEVELOPMENT.md)

## Install from Docker Hub

Published image: **[mannyest/cart](https://hub.docker.com/r/mannyest/cart)**. Use a numbered version for reproducible deployments; `latest` follows the newest verified stable version. Docker selects the matching published architecture automatically. See the release workflow/notes for the platforms verified for each version.

Requirements: Docker Engine, Docker Compose v2+, and a WebGL 2 browser for viewing. The server itself needs no display or GPU.

Create a fresh directory and download the release's portable configuration; no source clone or build is required:

```bash
mkdir golf-cart && cd golf-cart
curl -fL https://github.com/manny-est/cart/releases/download/v1.4.0/compose.public.yaml -o compose.yaml
curl -fL https://github.com/manny-est/cart/releases/download/v1.4.0/env.example -o .env.example
cp .env.example .env
chmod 600 .env
# Edit .env: set TWO different, long random secrets.
docker compose up -d --wait
```

Open `http://YOUR_HOST:3000/`, administration at `/admin`, and the local API guide at `/docs`. For example, a host named `cart.example.test` serves the game at `http://cart.example.test:3000/`. No default admin password or API token is supplied. Viewing is open on the network where you publish the port; integration commands and administration require their respective credentials. Mobile guests need only a display name when joining is enabled.

### Docker Compose example

This is the complete portable [compose.public.yaml](https://github.com/manny-est/cart/blob/main/compose.public.yaml). It pulls the selected image and lets Docker choose the network; it imposes no custom subnet.

```yaml
services:
  cart:
    image: "${CART_IMAGE:-mannyest/cart:1.4.0}"
    ports:
      - "${CART_PORT:-3000}:3000"
    environment:
      MOBILE_JOIN_ENABLED: "${MOBILE_JOIN_ENABLED:-false}"
      MOBILE_MAX_PLAYERS: "${MOBILE_MAX_PLAYERS:-50}"
      MOBILE_SESSION_HOURS: "${MOBILE_SESSION_HOURS:-8}"
      ADMIN_PASSWORD: "${ADMIN_PASSWORD:?Set admin password in .env}"
      API_TOKEN: "${API_TOKEN:?Set API token in .env}"
      TRUSTED_PROXY_CIDRS: "${TRUSTED_PROXY_CIDRS:-}"
      PUBLIC_ORIGIN: "${PUBLIC_ORIGIN:-}"
      LOGO_ENABLED: "${LOGO_ENABLED:-false}"
      LOGO_FILE: "${LOGO_FILE:-}"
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
  mannyest/cart:1.4.0
```

## Join and drive from a phone

Mobile participation is **off by default**. After upgrading, refresh the shared-screen viewer to load the new interface. In `/admin`, open **Mobile** and enable **Mobile participation**. The shared screen immediately displays a persistent QR invitation, join link and guest count. Scan the code, choose a unique display name, and use the eight large phone controls while watching the shared display. Phones load no Three.js, cart models or course geometry.

![Actual shared game with locally generated joining QR](docs/images/mobile-game-qr.png)

The QR uses `PUBLIC_ORIGIN` when configured; otherwise it uses the validated address in the viewer's browser, including its port. Open the TV viewer using a host/IP that phones on that LAN can reach. For example, `http://192.168.1.100:3000/` advertises `http://192.168.1.100:3000/join`. Behind HTTPS, set `PUBLIC_ORIGIN=https://cart.example.test` and use that canonical address. Loopback/wildcard origins show an administrator warning instead of a misleading QR. A local DNS name must resolve on the phones too; the application cannot test your Wi-Fi routing or DNS. The code has a four-module quiet zone and is generated offline in the browser.

For joining to start enabled after recreation, add `MOBILE_JOIN_ENABLED=true` to `.env` and recreate the container. A runtime admin toggle deliberately does not overwrite deployment configuration. Existing ports, shared API token and admin password stay unchanged. The QR contains only `/join`, never a secret. Anyone who can reach that link while joining is enabled can attempt to register.

<img src="docs/images/mobile-ready.png" width="320" alt="Actual phone controller ready state with all eight controls"> <img src="docs/images/mobile-cooldown.png" width="320" alt="Actual phone controller with server cooldown countdown">

Each press sends one discrete command. Choose 5/10/20 units and 5/10 degrees; defaults remain 5 units and 10 degrees. Holding does not continuously drive. All controls share the existing per-player `USER_COMMAND_COOLDOWN_SECONDS` (default 5, zero works); other people and API integrations keep their independent timers. Steering persists until centered. Connection loss disables sending: old presses are never automatically queued or replayed. An explicit **Retry last press** reuses the same request identifier when a response is uncertain. The existing retry cache lasts ten minutes in memory and resets on server restart; ended sessions do not automatically replay old intentions.

The admin Mobile pane shows QR/URL copy, capacity, join times, accepted counts, last contact and cooldown, with individual **Kick** controls. Disabling joining revokes all guests and cancels only their unstarted work, preserving the game and standard API/admin controls. A movement already underway finishes normally. Kick ends that session rather than banning a person. Starting a new game keeps valid phone sessions, while resetting participation/cooldowns with the rest of the run.

![Actual mobile participation administration](docs/images/admin-mobile.png)

Names are trimmed/NFKC-normalized and unique case-insensitively, limited to 48 characters; admin and known integration names are reserved. An active name cannot be claimed by another session. Leave, kick, expiry, disable or restart releases the active claim; rejoining a previously registered available name reuses its current-run UUID and existing cooldown/statistics. Guest authentication expires on server restart and may require pressing Join again. This is casual name reservation, not proof of a real identity: another person can claim an inactive or unused name. API integrations retain their existing caller-supplied identity trust. Changing GUID mode keeps a mapped alias available while preserving the separate name/GUID statistics namespaces; it does not merge records. Up to 1,000 guest name mappings are kept for a run; a new game clears inactive mappings. Guest traffic is excluded from the API inspector and live guest/challenge credentials are masked if reflected elsewhere; mobile commands still appear in the shared 30-second feed.

Additional actual screenshots: [registration](docs/images/mobile-registration.png), [dark-level QR](docs/images/mobile-game-dark-qr.png), [disconnected](docs/images/mobile-disconnected.png), [joining disabled](docs/images/mobile-disabled.png). Browser verification uses mobile-sized Chromium contexts emulating iPhone and Pixel profiles; no physical iPhone/Android device or iOS Safari test is claimed.

## Environment configuration

Example `.env` (replace both placeholders):

```dotenv
ADMIN_PASSWORD=replace-with-a-long-random-admin-password
API_TOKEN=replace-with-a-different-long-random-controller-token
USE_USER_GUID=false
USER_COMMAND_COOLDOWN_SECONDS=5
CART_PORT=3000
```

| Variable                        | Default               | Purpose                                                                                                                      |
| ------------------------------- | --------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `ADMIN_PASSWORD`                | Required              | Shared password for `/admin`; no username. Changing it requires container recreation and invalidates sessions.               |
| `API_TOKEN`                     | Required              | Separate Bearer token for controller integrations. Keep it out of frontend code.                                             |
| `USE_USER_GUID`                 | `false`               | `false`: normalized, trimmed, case-insensitive names identify players. `true`: require a stable UUID on every command.       |
| `USER_COMMAND_COOLDOWN_SECONDS` | `5`                   | Independent non-negative cooldown per player; `0` disables it. Blank/non-finite values reject.                               |
| `MOBILE_JOIN_ENABLED`           | `false`               | Initial joining state on each startup. Admin can toggle it until the next restart.                                           |
| `MOBILE_MAX_PLAYERS`            | `50`                  | Maximum concurrently registered guest sessions; integer 1–100.                                                               |
| `MOBILE_SESSION_HOURS`          | `8`                   | Absolute guest session lifetime; from 1/60 hour (one minute) through 168 hours.                                              |
| `PUBLIC_ORIGIN`                 | Empty                 | Canonical browser origin, e.g. `https://cart.example.test`, for TLS proxies without proxy IP discovery. See the proxy guide. |
| `LOGO_ENABLED`                  | `false`               | Show the bundled original MIT golf-ball roof graphic.                                                                        |
| `LOGO_FILE`                     | Empty                 | Optional mounted PNG/JPEG/WebP up to 2 MiB, read at startup when logo is enabled.                                            |
| `TRUSTED_PROXY_CIDRS`           | Empty                 | Exact proxy peer IPs/CIDRs to trust for forwarded host/protocol/client address; see SECURITY.md. Never use wildcard trust.   |
| `CART_PORT`                     | `3000`                | Compose host port (or `IP:PORT` binding); container port stays 3000.                                                         |
| `CART_IMAGE`                    | `mannyest/cart:1.4.0` | Optional portable Compose image override, such as `mannyest/cart:latest`.                                                    |
| `PORT`                          | `3000`                | Advanced direct-container application port; update the published container port and health check if changing this.           |
| `DATA_PATH`                     | `/data/cart.sqlite`   | Advanced SQLite path. Keep it in the persistent `/data` mount.                                                               |

No separate browser steering settings or controller token are needed for the admin Test drive controls. Distance and steering increments are chosen in the Test drive panel. The player cooldown and GUID mode are deployment settings; the authenticated admin-only cooldown exemption is a persistent Test drive toggle.

For Compose, single-quote `.env` values containing a literal dollar sign. A literal dollar sign written directly in Compose YAML is escaped as `$$`. Docker `--env-file` has different quoting rules; generated hex/URL-safe values work unchanged with either installation method. Do not commit your real `.env` or share resolved Compose output containing secrets.

After editing configuration, recreate the service to load the new environment; `docker compose restart` retains the previous container environment:

```bash
docker compose up -d --force-recreate --wait
```

## Watch, steer and administer

Open `/admin` and sign in using `ADMIN_PASSWORD`; there is no username. Use **Test drive** for directional arrows, steering centering, horn, headlights and stop. Adjust move distance (1–20 units) and steering change (1–10°). **Open live view** opens the game in another tab.

![Actual browser driving controls in the admin panel, using isolated demo data](https://raw.githubusercontent.com/manny-est/cart/main/docs/images/admin-controls.png)

Manual commands use the same API admission, FIFO queue and retry handling as integrations. By default they use the same player cooldown; **Disable cooldown for Admin test driver** exempts only authenticated manual requests. All admin tabs share the **Admin test driver** identity, including a fixed UUID in GUID mode. The panel shows the countdown, current steering/lights and command outcomes. Test drive uses the admin session rather than exposing the controller token. The separate API pane can explicitly reveal it to an authenticated administrator. **Emergency stop** acts immediately without waiting for a player cooldown.

Other admin controls stop, pause/resume, restart the same layout, skip a level, or start a confirmed new game with an optional seed. New game resets level, falls, lights, participation and cooldowns. Restart/skip wait until any fall/success transition finishes. Player statistics and deployment limits are read only. Appearance, mobile participation and the admin cooldown exemption have their own controls. Valid guest sessions and the earned Goose Club cover survive a new game; there are no player accounts or leaderboards. Sessions are HttpOnly/SameSite cookies, and mutations require CSRF protection.

The game view supports orbit, zoom and camera reset. Enable sound before hearing horns; mute and volume are local to your browser. Reduced-motion preferences soften cosmetics. Every fourth level is dark; API or admin headlights illuminate the route.

![Actual night level illuminated by headlights](https://raw.githubusercontent.com/manny-est/cart/main/docs/images/game-headlights.png)

## HTTPS, Nginx Proxy Manager and Swarm

Version 1.1.0 supports `PUBLIC_ORIGIN=https://cart.example.test`. Pass it into the CART container, keep `TRUSTED_PROXY_CIDRS` empty, and configure NPM for HTTPS frontend → HTTP backend with **Websockets Support** and **Force SSL** enabled. No overlay IP discovery or special Swarm networking is required. Use the public HTTPS URL for the viewer and admin; non-browser Bearer API callers can still use the protected backend.

See [the proxy deployment and troubleshooting guide](docs/REVERSE_PROXY.md) for Compose/Swarm instructions, security details, forwarded-header alternatives, and diagnosing `101` followed by immediate disconnect. Use the current stable image when upgrading older installations; adding the variable to an image older than 1.1.0 cannot apply the fix.

## Banner, branding and API tools

In `/admin`, select **Appearance** to edit the message banner and toggle it on/off. The banner uses the game’s font/palette, shows plain text (up to 500 characters), synchronizes immediately and persists in SQLite independently of game resets. It starts disabled. Level/fall counters stay at the top right; command activity occupies a separate opaque panel at the lower right and retains its 30-second fade.

Set `LOGO_ENABLED=true` to put the included original MIT golf-ball graphic on the roof. To use your own image, add a read-only mount and point `LOGO_FILE` at the container path, for example:

```yaml
environment:
  MOBILE_JOIN_ENABLED: "${MOBILE_JOIN_ENABLED:-false}"
  MOBILE_MAX_PLAYERS: "${MOBILE_MAX_PLAYERS:-50}"
  MOBILE_SESSION_HOURS: "${MOBILE_SESSION_HOURS:-8}"
  LOGO_ENABLED: "true"
  LOGO_FILE: "/branding/roof.png"
  # Retain your existing secrets and other settings.
volumes:
  - cart-data:/data
  - ./roof.png:/branding/roof.png:ro
```

Custom files must be readable by the non-root runtime and be PNG, JPEG or WebP, at most 2 MiB; a square transparent image around 256–512 px works well. A missing/unsupported file rejects startup. Custom SVG/remote URLs are not accepted; the safe bundled SVG remains the default. Recreate the container after changing logo configuration. For Swarm, make the mounted image/config available on the service’s node. No remote asset downloads or upload service are required.

The **API** pane shows the last 100 completed public API requests and admin test-drive commands from the past 15 minutes: normalized headers, body text, status and duration. Body whitespace is retained; secret fields are masked and over-limit bodies are omitted. This volatile buffer clears on restart and does not store login/session requests or inspector polling.

Redaction starts on. Turn **Redact API token** off to reveal this deployment’s controller token in examples and valid authenticated calls. Passwords, cookies, CSRF values and invalid supplied tokens remain masked. Reveal requires the same admin session/CSRF/origin protection as other mutations, and resets when leaving the pane, hiding the page or logging out. Nothing is put into browser storage or public assets. Treat copies of revealed commands as credentials.

Choose a command and use **Copy command** for the exact current URL/token/GUID syntax. The URL comes from PUBLIC_ORIGIN when configured, otherwise the direct/trusted-proxy request origin. The pane also provides the current instance OpenAPI document and effective GUID/cooldown values. Use a fresh requestId per new intention; identical retries may reuse it. The public `/docs` guide and OpenAPI endpoint remain credential-free.

![Actual admin API pane with redacted synthetic test traffic](https://raw.githubusercontent.com/manny-est/cart/main/docs/images/admin-api.png)

New courses use seeded template generator v3: obstacles vary across the platform, including the center, with a smooth protected route reserving a 1.5-scaled cart footprint (10.5 × 6 units) and at least 10.5 units between obstacle edges. Version 1.1.1 adds a circular start pad with matching collision support. Existing saved courses automatically receive this entrance repair without resetting progress, obstacles or player data. The remainder of saved geometry stays intact; generator changes apply as levels advance or a new game is intentionally started. Dark-level completion text has an opaque high-contrast card, and headlights reset off on each level advance.

## Battery and course challenge

The first actual movement starts a per-level battery countdown: **7 minutes at level 1**, gradually decreasing to **5 minutes at level 10 and beyond**. Headlights increase drain by 25%, giving **5:36 initially and 4:00 from level 10**. The HUD shows estimated time at the current draw plus charge. Turning headlights on changes the estimate; it does not drain the battery before the cart has moved. After starting, the timer keeps running while stopped or falling; admin pause freezes it.

At zero, the cart shudders to a stop and its powered headlights flicker; pending commands are cancelled. Reduced-motion mode removes the shudder. A brief two-second recharge returns it to the same level’s start with a full battery and fresh attempt, without adding a fall or resetting players/cooldowns. Level advances and new games recharge it; same-level restarts/falls preserve charge. Initial start, periodic five-second checkpoints and graceful shutdown preserve remaining charge across replacement. Server downtime pauses drain; a crash may recover up to five seconds of drain.

From level 6 onward, generated courses are checked to prevent a supported, collision-free straight drive from spawn to finish. A lane-blocking obstacle is prioritized while the weaving route and 1.5-cart clearance remain driveable. Bend sections overlap according to deck width/angle to close unintended slits, with rendering and collision support using the same geometry. Existing saved layouts are preserved on upgrade; these changes apply to newly generated levels.

## Playtest extras

Night levels use dark HUD, activity, message and transition cards with light text. Clubs are short enough to clear the roof even while swaying; the earned cover sits behind the roof edge. During a fall the bags tumble free cosmetically, then return to the rack with their clubs on respawn.

The admin layout places driving beside game/goose controls on desktop, stacks controls on phones, and keeps player history and effective settings in expandable sections.

In **Admin → Game → Test drive**, check **Disable cooldown for Admin test driver** for rapid testing. This setting persists and affects only authenticated manual commands. Public API and mobile players retain their configured cooldown, even if an API caller supplies the admin display name. Queue, retry, validation and phase rules still apply.

Phone controllers include **👍 🤬 😂 🪿** reactions. They spawn beside the cart with the registered name, float upward, grow slightly and fade away over four seconds. Reduced-motion mode uses fading without movement/growth. A separate two-second per-session anti-spam timer keeps reactions usable during driving cooldowns; reactions do not drive, count as commands or consume a driving turn.

**Goose rescue:** execute 20 unsuppressed horn calls in a single level to summon a goose. A larger bird walks in from beside the cart for 4.5 seconds, visibly boards for two seconds and drives the real cart to the finish, reversing if needed and checking the same obstacles/platform footprint as ordinary driving. Normal driving waits during rescue; stop and administrator pause/stop remain available. Battery drain pauses. From 1.4.0, one rescue is available in each ten-level band (1–10, 11–20, etc.); unused availability expires without stacking. Twenty actual honks in a single level still summon it. Admin → Game → Goose helper shows the band, status and honk count and can reset availability for testing without resetting progress, cooldowns or the earned cover. Stop an active rescue before resetting its availability. A successful goose finish permanently unlocks a visible plush goose-head protector on the near-side rear club and a small Goose Club badge, surviving game resets and container replacement with the same volume. Duplicate retries, rejected and shared-horn-suppressed calls do not advance the counter. An unusual unrouteable pose safely refunds the summon instead of teleporting; honk again after repositioning. A restart or explicit stop interrupts a consumed rescue without replaying it.

![Night UI](docs/images/playtest-dark-ui.png)
![Mobile reactions](docs/images/playtest-mobile-reactions.png)
![The goose visibly approaches](docs/images/goose-approaches.png)
![The goose takes the wheel](docs/images/playtest-goose-driving.png)
![Short clubs and the earned goose-head cover](docs/images/short-clubs-cover.png)
![A reaction rising near the cart (detail)](docs/images/cart-reaction.png)

## Unreleased course variety preview (1.4.0)

New seeded v3 courses mix solid boxes, bushes in visible planting beds and flagged cup markers. Solid footprints match the visible beds/marker rings; putting-green tint is decorative. Irregular flat sand bunkers are crossable and slow movement to **25% forward speed / 50% reverse speed**. The same requested distance, steering, player cooldown and collision rules apply; backing out is intentionally quicker. The viewer, phone and admin controls indicate sand drag. A protected 1.5-cart route remains clear grass. Existing saved courses remain unchanged on upgrade until a new level/new game generates a v3 layout. Water is deferred.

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

| Command                   | Parameter and effect                                                                                                                                           |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `forward`, `reverse`      | `distance`: 1–20, default 5. Move at 20 units/s along the current steering arc, then stop.                                                                     |
| `steerLeft`, `steerRight` | `angleDeg`: 1–10, default 10. Persistent steering clamped to ±30°; stationary steering does not rotate the chassis.                                            |
| `steerCenter`             | Straighten the front wheels.                                                                                                                                   |
| `stop`                    | Cancel earlier unfinished commands after normal player admission.                                                                                              |
| `honk`                    | `durationMs`: 100–1000, default 300. Shared one-second horn cooldown; suppression still consumes the player's turn.                                            |
| `lights`                  | `enabled`: boolean, or omit to toggle. Shared headlights survive falls and same-level restarts, and switch off when a finish or admin skip advances the level. |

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
  Authorization: "Bearer " + env.get("CART_API_TOKEN"),
};
msg.payload = {
  requestId: msg.commandRequestId,
  payload: {
    command: "forward",
    user: msg.playerName,
    userGuid: msg.playerGuid,
    distance: 5,
  },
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
umask 077
backup_dir="backups/cart-$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p "$backup_dir"
docker compose stop cart
docker compose cp cart:/data/. "$backup_dir/"
docker compose start --wait cart
```

Restore a complete backup into the stopped volume, repair non-root ownership, then start. Set `backup_dir` to the backup you intend to restore. This example uses the default database filename; adjust the file check if you changed `DATA_PATH`. The guarded block clears only the stopped database and its journals before copying the complete snapshot, so journals from different snapshots cannot be mixed. Keep a fresh backup of the current data before a restore.

```bash
backup_dir="backups/cart-YYYYMMDDTHHMMSSZ" # Select an existing complete backup.
(
  set -eu
  test -s "$backup_dir/cart.sqlite"
  docker compose stop cart
  docker compose run --rm --no-deps --entrypoint node cart --input-type=module -e '
    import { rmSync } from "node:fs";
    const file = process.env.DATA_PATH || "/data/cart.sqlite";
    for (const suffix of ["", "-wal", "-shm"]) rmSync(file + suffix, { force: true });
  '
  docker compose cp "$backup_dir/." cart:/data/
  docker compose run --rm --no-deps --user root --cap-add CHOWN cart chown -R node:node /data
  docker compose start --wait cart
)
```

Use a fresh backup directory per backup and protect player identifiers. Back up `.env` separately through your normal secret-handling process. `/healthz` checks the process; `/readyz` checks game/storage readiness. Storage failure stops mutations until the volume is repaired and the app restarted.

## Troubleshooting

- **Password or configuration change did not apply:** recreate with `docker compose up -d --force-recreate --wait`. A restart does not reread `.env`. Existing guest/admin sessions end on recreation; sign in or join again. Keep the same data volume.
- **Viewer still shows the old models/UI after an upgrade:** hard-refresh the shared-screen tab (Ctrl+F5 or the browser's equivalent). Reload/rejoin phone controllers. Reconnecting a WebSocket alone does not replace already loaded JavaScript.
- **Phones cannot join the QR URL:** open the viewer using the reachable LAN address, or configure `PUBLIC_ORIGIN` for the canonical HTTPS origin. Phones must reach the same address and port; see [proxy setup](docs/REVERSE_PROXY.md).
- **A goose will not spawn again:** twenty actual, unsuppressed honks in one level summon one rescue per ten-level band (1–10, 11–20, etc.). Availability does not stack. The shared one-second horn limit still applies with admin cooldown disabled. Check Admin → Game → Goose helper for status or reset availability; stop an active rescue first. Earned cosmetics persist.
- **Mobile participation closed after a restart:** the startup value is `MOBILE_JOIN_ENABLED`. Enable it in Admin → Mobile, or set the environment flag to make it the next startup default.
- **Reactions fade without moving:** reduced-motion preferences intentionally suppress particle movement and growth.

## Build, test and publish

For source development, use Node.js 24+ and npm:

```bash
npm ci
npm run build
npm test
npx playwright install --with-deps chromium
npm run test:features
npm run test:mobile
npm run test:playtest
npm run test:admin
npm run test:browser
docker build -t cart:dev .
node scripts/verify-image.mjs cart:dev
```

Browser checks use isolated demo data; mobile evidence goes to `CART_MOBILE_TEST_OUTPUT`. No live game is reset. Screenshots can be redirected with `CART_TEST_OUTPUT` and `CART_ADMIN_TEST_OUTPUT`. The source checkout's `compose.yaml` is a generic development configuration; use `compose.public.yaml` for pull-only distribution. Portable development instructions are in [docs/DEVELOPMENT.md](https://github.com/manny-est/cart/blob/main/docs/DEVELOPMENT.md).

The [release workflow](https://github.com/manny-est/cart/actions/workflows/release.yml) runs regression/browser checks and native image verification before publishing. Stable `vMAJOR.MINOR.PATCH` tags trigger publication; numbered Docker tags are never overwritten. CI builds/tests each platform, uploads verified images by digest, assembles the numbered manifest, verifies a pulled release image, promotes `latest` only for a newer stable version, and creates the GitHub release. Docker Hub documentation sync is attempted when token permissions allow it.

Configure repository variable `DOCKERHUB_USERNAME` and secret `DOCKERHUB_TOKEN`. To publish a subsequent version:

1. Update `package.json`/lockfile version, the portable default image, README download links, the proxy guide, the compact `docs/DOCKERHUB.md` guide and `docs/releases/VERSION.md`. Keep the bundled `/docs` help consistent with current gameplay.
2. Commit/push to `main` and let the checks pass.
3. Confirm the numbered Docker tag is unused, then push a matching stable Git tag:

```bash
release_version=$(node -p "require('./package.json').version")
node scripts/registry.mjs check-unused "$release_version"
git tag -a "v$release_version" -m "Cart $release_version"
git push origin "v$release_version"
```

Never move a published release tag or reuse a numbered Docker version. The workflow serializes publication and protects `latest` from older version tags. If a release partially publishes, retain its existing digest and inspect the failed run before resuming; do not overwrite it.

## License and practical limits

Original source and procedural assets are **MIT licensed**; see [LICENSE](https://github.com/manny-est/cart/blob/main/LICENSE). Redistribution notices are in [docs/THIRD_PARTY_NOTICES.md](https://github.com/manny-est/cart/blob/main/docs/THIRD_PARTY_NOTICES.md) and `third_party/`. Three.js, Fastify and dependencies are bundled; no runtime model/font/sound downloads are required.

Transiently buffered viewers skip stale snapshots and receive the current state when writable again; persistent send-buffer stalls are reclaimed after a 15-second grace. One instance owns one world. This is a friendly department game, with a 64-viewer safeguard rather than a large-scale multiplayer benchmark. Keep clocks sane for timestamp cooldowns. Public internet hosting, TLS and integration identity policy are separate operator decisions. See [SECURITY.md](https://github.com/manny-est/cart/blob/main/SECURITY.md) for trusted-LAN and HTTPS deployment guidance, proxy trust configuration and private vulnerability reporting. Headless checks verify audio activation/synthesis; physical speaker output depends on the viewing device.

Docker Hub uses the [compact installation guide](docs/DOCKERHUB.md), which stays below its 25,000-character description limit and links to this complete README. The workflow's optional **documentation_only** manual input can refresh an already published version from trusted main without rebuilding or republishing images; fork/PR refs cannot receive its credentials.
