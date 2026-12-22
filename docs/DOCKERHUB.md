# Cart — collective driving club

One cart. Everyone drives. A lightweight shared-screen department game with **optional QR phone controllers** and a JSON API. Drive a golf cart through raised procedural courses, dodge obstacles, fall off, try again, and argue about the steering. Two rear golf bags and eight clubs wobble along for the ride.

![Actual game with QR joining](https://raw.githubusercontent.com/manny-est/cart/main/docs/images/mobile-game-qr.png)

One non-root Node/Fastify container, Three.js on the shared screen, SQLite storage and vanilla phone controls. No accounts, native app, cloud QR service, external database, server GPU or runtime internet connection. Current stable image: **mannyest/cart:2.1.0**; also available as **latest** for linux/amd64 and linux/arm64.

Full documentation: [GitHub README](https://github.com/manny-est/cart#readme), [release notes](https://github.com/manny-est/cart/releases/tag/v2.1.0), [security guidance](https://github.com/manny-est/cart/blob/main/SECURITY.md).

## Install without a source build

Create a directory with this `compose.yaml`:

```yaml
services:
  cart:
    image: mannyest/cart:2.1.0
    ports:
      - "3000:3000"
    environment:
      ADMIN_PASSWORD: "${ADMIN_PASSWORD:?Set admin password in .env}"
      API_TOKEN: "${API_TOKEN:?Set API token in .env}"
      MOBILE_JOIN_ENABLED: "${MOBILE_JOIN_ENABLED:-false}"
      MOBILE_MAX_PLAYERS: "${MOBILE_MAX_PLAYERS:-50}"
      MOBILE_SESSION_HOURS: "${MOBILE_SESSION_HOURS:-8}"
      PUBLIC_ORIGIN: "${PUBLIC_ORIGIN:-}"
      TRUSTED_PROXY_CIDRS: "${TRUSTED_PROXY_CIDRS:-}"
      USE_USER_GUID: "${USE_USER_GUID:-false}"
      USER_COMMAND_COOLDOWN_SECONDS: "${USER_COMMAND_COOLDOWN_SECONDS:-5}"
      LOGO_ENABLED: "${LOGO_ENABLED:-false}"
      LOGO_FILE: "${LOGO_FILE:-}"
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

Set two different long random secrets in a private `.env` beside the file:

```dotenv
ADMIN_PASSWORD=replace-with-a-long-random-admin-password
API_TOKEN=replace-with-a-different-long-random-controller-token
```

Replace both example values; the application rejects known placeholders. Keep `.env` private. Start:

```bash
docker compose up -d --wait
```

Open `http://YOUR_HOST:3000`, administration at `/admin`, and phone joining at `/join`. Change the left port to publish another host port, such as `8085:3000`; the right port stays 3000. The published volume preserves your game when containers are replaced. Do not run multiple application instances against the same world volume.

You can also download [the release Compose](https://github.com/manny-est/cart/releases/download/v2.1.0/compose.public.yaml) and [environment template](https://github.com/manny-est/cart/releases/download/v2.1.0/env.example), which include configurable host port/image overrides. No custom Docker subnet is imposed.

For `docker run`, use a plain unquoted environment file with generated hex/URL-safe values:

```bash
docker run -d --name golf-cart -p 3000:3000 --env-file .env \
  -v cart-data:/data --init --read-only --cap-drop ALL \
  --security-opt no-new-privileges:true --memory 384m --cpus 1 \
  --restart unless-stopped mannyest/cart:2.1.0
```

## Invite phones

Joining is **disabled by default**. Refresh the shared-screen viewer after upgrading, sign into `/admin`, open **Mobile**, and enable participation. A persistent QR invitation, readable link and joined count appear on the shared screen. Scan, enter a unique display name and drive. Every phone shares the same cart with API integrations and admin controls.

<img src="https://raw.githubusercontent.com/manny-est/cart/main/docs/images/mobile-ready.png" width="320" alt="Actual phone controller">

Forward, reverse, left/right steering, center, horn, lights and stop are discrete presses. Choose 5/10/20 movement units and 5/10 steering degrees. Each player has the same independent five-second cooldown; changing USER_COMMAND_COOLDOWN_SECONDS affects mobile and API players together. No exclusive driver turns. Phone pages load no 3D scene or course geometry. Offline presses are never automatically queued or replayed; explicit uncertain-response retry reuses the same intention ID.

Use the shared viewer's actual LAN address so phones can reach it. `PUBLIC_ORIGIN` takes precedence when configured, including custom HTTPS ports. Loopback/wildcard origins show a warning instead of a misleading QR. Internal DNS must resolve on the phones. The QR is generated locally, includes a quiet zone, and contains only the join URL, never credentials.

Admin can copy/preview the QR/link, inspect participants/cooldowns and kick a session. Disabling revokes guests and cancels only their unstarted commands; current movement and unrelated API/admin work continue. New game keeps valid phone sessions but resets run statistics and cooldowns. A kicked/expired guest can rejoin an available name; its stable current-run mapping preserves applicable statistics/cooldown. Guest authentication expires on restart. Names are casual identities, not proof of a real person; active names are protected, but unused/inactive names can be claimed. See [the complete policy and screenshots](https://github.com/manny-est/cart#join-and-drive-from-a-phone).

## Settings

| Variable                      | Default  | Meaning                                                                                                         |
| ----------------------------- | -------- | --------------------------------------------------------------------------------------------------------------- |
| ADMIN_PASSWORD                | Required | Shared admin password; no username or default credential.                                                       |
| API_TOKEN                     | Required | Separate controller integration Bearer token; never sent to guests.                                             |
| MOBILE_JOIN_ENABLED           | false    | Initial joining state at each startup; admin can toggle until restart.                                          |
| MOBILE_MAX_PLAYERS            | 50       | Concurrent registered guests; integer 1–100.                                                                    |
| MOBILE_SESSION_HOURS          | 8        | Absolute guest lifetime; one minute through one week.                                                           |
| PUBLIC_ORIGIN                 | Empty    | Canonical browser origin, e.g. https://cart.example.test, for HTTPS proxies and joining.                        |
| TRUSTED_PROXY_CIDRS           | Empty    | Explicit trusted proxy peers only; arbitrary forwarding headers stay untrusted.                                 |
| USE_USER_GUID                 | false    | Name identity by default; true requires stable UUIDs from API callers. Mobile UUIDs are assigned by the server. |
| USER_COMMAND_COOLDOWN_SECONDS | 5        | Independent player cooldown; zero disables this gameplay gate.                                                  |
| LOGO_ENABLED                  | false    | Optional original MIT golf-ball roof graphic.                                                                   |
| LOGO_FILE                     | Empty    | Optional mounted PNG/JPEG/WebP up to 2 MiB; see full guide.                                                     |

Set `PUBLIC_ORIGIN` to your public HTTPS origin and use that origin for viewer/admin/join. Configure the reverse proxy for WebSockets and HTTPS → HTTP forwarding. You do not need proxy IP discovery just to validate canonical origins. Trusted forwarding CIDRs are a separate choice; never enable arbitrary forwarded-header trust. [Nginx/NPM/Swarm guide](https://github.com/manny-est/cart/blob/main/docs/REVERSE_PROXY.md).

## JSON API and Node-RED

API guide: `/docs`; instance OpenAPI: `/api/v1/openapi.json`. The authenticated admin API pane has redacted activity and copyable instance-specific examples. Phones never need API knowledge or credentials.

```bash
curl -X POST "$CART_URL/api/v1/commands" \
  -H "Authorization: Bearer $CART_API_TOKEN" \
  -H 'Content-Type: application/json' \
  --data '{"requestId":"move-001","payload":{"command":"forward","user":"Example player","distance":5}}'
```

Use a new requestId for each new intention and reuse it only for identical retries. GUID mode also requires payload.userGuid. Commands are forward, reverse, steerLeft, steerRight, steerCenter, stop, honk and lights. Steering persists; a stop can cancel another player's unfinished driving. HTTP 202 means accepted, not necessarily a full unobstructed movement; HTTP 429 explains the cooldown/retry timing.

For Node-RED, set the HTTP Request node to POST, keep the outer payload envelope and put the token in the integration environment:

```javascript
msg.headers = {
  "Content-Type": "application/json",
  Authorization: "Bearer " + env.get("CART_API_TOKEN"),
};
msg.payload = {
  requestId: msg.commandRequestId,
  payload: { command: "forward", user: msg.playerName, distance: 5 },
};
return msg;
```

Reuse a stable msg.playerGuid as payload.userGuid when GUID mode is enabled. [Complete integration examples and rules](https://github.com/manny-est/cart#readme).

## Progress, upgrades and rollback

A level battery starts draining on actual movement: seven minutes at level 1, gradually decreasing to a five-minute floor from level 10 (5:36 down to 4:00 with headlights). Empty battery recharges/respawns at the same level without a fall; administrator pause freezes drain. Course/platform, falls, player participation and presentation settings persist. Current courses have a circular starting pad; headlight state resets off on advancement. QR joining does not alter vehicle physics.

Update the selected numbered image, then:

```bash
docker compose pull
docker compose up -d --wait
```

Retain the same volume and private configuration. Refresh viewers/admin after updating. Stop with `docker compose down`; **do not add -v** unless intentionally deleting game data. For rollback, pin the previous working numbered image (1.3.1 before this release), recreate with its existing volume, and retain a stopped-container database/config backup before upgrading. No numbered release is overwritten. `latest` advances only after stable-release checks and fresh-pull verification pass.

Original code/procedural assets are MIT licensed. [License](https://github.com/manny-est/cart/blob/main/LICENSE), [dependency notices](https://github.com/manny-est/cart/blob/main/docs/THIRD_PARTY_NOTICES.md), [security/private reporting](https://github.com/manny-est/cart/blob/main/SECURITY.md), [acceptance evidence](https://github.com/manny-est/cart/blob/main/docs/ACCEPTANCE.md). Automated phone testing uses Chromium mobile profiles and actual QR decoding; physical iPhone/Android cameras and iOS Safari are not claimed.

## New in 1.3

Dark night HUD/cards, mobile reactions (👍 🤬 😂 🪿), authenticated Test drive cooldown exemption, loose falling bags and battery depletion shudder/flicker. Battery falls gradually from seven minutes on level 1 to five on level 10, with headlights taking 25% more power (5:36 to 4:00). Twenty executed, unsuppressed honks in one level summon a goose rescue, available once per ten-level band from 1.4.0. It walks aboard and collision-checks its forward/reverse drive to the finish. A successful rescue permanently unlocks a goose club-head cover. New game restores rescue availability; the cosmetic survives resets. Normal controls and admission rules remain available outside rescue; stop/pause can interrupt it.

### Visibility corrections introduced in 1.3.1

The larger goose now approaches on the visible side for 4.5 seconds and boards for two seconds, keeping its head visible while driving. Existing earned cosmetics are shown as a distinct plush head cover behind the roof and an earned badge. All clubs are shorter and clear the roof while swaying. Mobile reactions now rise from the cart's world position, grow slightly and fade over four seconds; reduced-motion mode uses a stationary fade. Progress and earned awards are preserved on upgrade. Refresh old viewer tabs after replacing the container.

### Documentation maintenance

Current proxy/image examples, battery/mobile/goose help, environment recreation and viewer refresh troubleshooting, refreshed screenshots, developer verification instructions and clarified public reaction metadata. Backup guidance uses a fresh private directory and clears old database journals before restoring a complete snapshot. Gameplay and configuration defaults are unchanged.

## New in 1.4.0

Seeded courses mix boxes, solid bushes and flagged cups. Irregular sand is crossable at one-quarter forward speed or one-half reverse speed, with a protected grass route. Existing saved courses remain intact until progression. Goose availability renews each ten-level band without stacking; Admin shows status and can reset availability without resetting progress. Compact desktop controls keep driving beside game/goose tools; phone layouts stack, with player history/settings in expandable sections. Water hazards are deferred.


## New in 2.1.0

Competitive courses now rotate through five route silhouettes and progressively add length, bends and shared narrow bridges. Quiet original arcade music has independent local enable/mute/volume. Final match victories have team-colored confetti, a prominent winner/final score and a larger flourish than round wins. Existing saved courses remain unchanged until the next round. No extra service or runtime download.

## Competitive features

Optional Red vs Blue places two colliding team carts on one shared course. Server admin enables VS; first eligible joined phone guest becomes Host with transfer/succession, team and fixed scheduled-round controls. Default five rounds,3-second countdown, 8-minute limit and 10-second result interval; same-step finishes/timeouts draw. Host uses normal cooldowns and cannot clear a password-admin pause. Co-op remains default and its saved geometry/progress stays separate.

Persistent server movement/steering defaults and exact locks apply to every input path. VS goose saves are off by default, optionally enabled before Start within server policy. Local synthesized viewer effects have enable/mute/volume; phones remain silent. VS integrations first enroll through `/api/v1/players/join` and submit current match/round/cart/attempt guards. See README and bundled `/docs` for full API, host lifecycle, policies, audio and recovery. Interrupted races resume paused with fresh enrollment/attempts; durable results are never rescored. Timers/charge checkpoint within five seconds. Back up data/config and retain the prior image before upgrading; rollback restores a compatible backup. No extra service or volume is needed.

Crane is an unreleased local review candidate on its feature branch. No candidate image is published to this repository before owner testing and explicit approval. Existing stable installation instructions remain unchanged.
