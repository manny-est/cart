API Golf Cart — Project Scope

Version 1.2Department game edition — autonomous deliveryUpdated December 2, 2026

Build a small, fully open-source department game in which coworkers collectively drive one golf cart through obstacle courses using API calls. The experience should be frustrating but fun: persistent steering, awkward reversals, exposed edges, shared decisions, a five-second player cooldown, and golf clubs bouncing around in the back. Controls, deployment, and administration must stay straightforward.

This revision retains the administrator password, small admin page, optional GUID-based player tracking, configurable per-player cooldown, and lightweight game design. It adds an autonomous delivery requirement: complete a short GitHub and execution-environment setup with the owner, then continue through the entire implementation and verified handoff without routine requests to continue. It supersedes versions 1.0 and 1.1 wherever requirements differ. Numeric movement and animation values remain proposed prototype defaults; this is a scope, not an implemented or benchmarked application.

1. Product boundary and intended experience

One deployment contains one shared cart and one active course. People submit short commands from scripts, Node-RED, or another HTTP client. Everyone watching the browser sees the same result. A person does not need an account or player login. An administrator uses one shared password to manage the game.

Keep every requested game feature: browser visualization, API movement and steering, obstacles, finish progression, procedural variation, falls, dark levels, headlights, horn, and the top-right 30-second command feed.

Add two golf bags on the rear rack with clubs that bob and sway as the cart moves.

Use one Node.js application container, one small local data store, and ordinary browser UI. All runtime assets are bundled.

Make the challenge come from maneuvering and coworkers sharing a cart. Unexplained input loss, impossible courses, invisible walls, and long input delays are defects.

Do not add player registration, SSO, detailed permissions, multiple worlds, leaderboards, replay playback, a physics engine for loose clubs, or a separate metrics stack.

The default cooldown is per player, not a global turn timer. Manny can submit a command and Alex can submit another immediately; Manny must wait five seconds before his next accepted command. Nobody owns the cart during that interval. A honk or light toggle uses the same opportunity as a driving command, which is part of the intended shared-cart comedy.

2. Small application architecture

| Component | Recommendation and boundary |
| --- | --- |
| Application | One Node.js process serves the UI, JSON API, WebSocket, game loop, and admin routes. |
| Browser | Three.js renders the cart and course. Plain HTML/CSS provides the HUD, login form, and admin page. |
| Simulation | Server-owned position, heading, steering, collisions, falls, level changes, headlights, and command ordering. |
| API | Fastify with fixed command schemas, one shared controller API token, and a small command queue. |
| Storage | One SQLite file in /data for current game progress, geometry, player activity, and cooldown times. |
| Deployment | One Docker container, one exposed port, and one persistent volume. No external database or cloud service. |

TypeScript is recommended for shared command/state definitions. Node.js runs the world; each browser renders it. API control must work with no browser open, and low browser frame rate must not change movement or counters. The host needs no GPU passthrough or display server. Only one application instance owns a world.

Three.js is MIT licensed; use its browser renderer for the 3D scene. Three.js license

The proposed WebGLRenderer requires WebGL 2 in the viewer. Show a useful message when graphics support is unavailable. Three.js renderer documentation

Fastify is MIT licensed. Fastify license

SQLite’s deliverable code is public domain; the selected Node driver still needs an appropriate redistribution license. SQLite copyright statement

A fixed simulation step, lower-frequency snapshots, and simple interpolation are sufficient. Start around 60 simulation steps and 20 snapshots per second, then tune if necessary. Reconnecting viewers receive the current state and still-live feed entries. There is no requirement for durable event replay, exact physics replay, an event broker, or elaborate telemetry.

3. Golf cart, bags, clubs, and scene

Use a recognizable low-poly golf cart with four wheels, seats, a roof, a clear front and rear, visible front-wheel steering, and two headlights. Wheel spin follows actual distance traveled, including reverse. The default camera is raised and isometric; local zoom, bounded orbit, and a reset view are useful. Camera changes never affect game distances.

3.1 Rear golf bags and bouncing clubs

Mount two differently colored golf bags on the rear rack. Each contains approximately three or four simple clubs with recognizable shafts and heads.

Bags bob gently and clubs sway with slightly exaggerated motion while the cart moves. Add a brief extra wobble when starting, stopping, turning, or hitting an obstacle.

Motion settles smoothly when stopped. Bags and clubs remain attached when the cart falls and return with it on respawn.

Implement this as inexpensive cosmetic animation in the browser, derived from displayed cart motion. Do not create separate physics bodies, collision shapes, inventory, network state, or persistence for clubs.

Build the shapes procedurally or include small editable assets with clear redistribution permission. No external model download is required at runtime.

The platform must have visible thickness, exposed edges, readable obstacles, a safe spawn area, and an obvious finish gate. Decorative objects do not collide. Solid objects should match their visible collision boundaries. A fall should be visually obvious and a little ridiculous, but recovery should be quick enough to keep people playing. Reduced-motion preferences may soften cosmetic bouncing and camera movement.

4. Driving and course rules

4.1 Commands and units

Distances use fixed game units, equivalent to logical design-space pixels. Browser zoom and screen size do not change the result. Forward/reverse cover a bounded distance and stop; the cart does not continue accelerating indefinitely. Proposed defaults are five units per move, a range of one to 20, and a speed of 20 units per second.

| Command | Required behavior |
| --- | --- |
| forward / reverse | Move along the current steering arc. Optional distance uses the documented bounds. |
| steerLeft / steerRight | Change front-wheel steering by 10 degrees by default; optional angleDeg is from 1 to 10. Clamp at 30 degrees left/right. |
| steerCenter | Straighten the front wheels. Steering otherwise persists between movement commands. |
| stop | Stop active motion and cancel earlier unfinished commands; player cooldown still applies to admission. |
| honk | Emit a short audible/visual horn event. Optional durationMs defaults to 300 and is bounded to 100–1,000. |
| lights | Set headlights using optional enabled: true/false, or toggle when enabled is omitted. |

Stationary steering moves the front wheels without rotating the chassis. Forward and reverse follow vehicle-like curves. A small kinematic movement model is enough; full suspension and tire physics are outside scope. Movement checks the cart footprint along its path so a long request cannot jump through a thin obstacle.

4.2 Queue, collision, and stop

Movement and steering run in server acceptance order through a small FIFO queue, initially limited to five pending drive actions. Horn and lights apply on the next simulation step. Stop takes priority over earlier unfinished work after it passes normal player admission checks. Requests exceeding queue capacity receive an explicit busy/rate-limit response and do not consume the player’s cooldown.

A solid collision ends that movement at contact with a blocked outcome and actual traveled distance. It does not add a fall. New gameplay input is accepted only while the world is ACTIVE, apart from a harmless stop allowed during other phases. An administrator can always use the dedicated stop/pause control to halt active driving without waiting for a player cooldown; it cannot undo an already-started fall.

4.3 Falls and finish

For this arcade version, a fall begins when the projected chassis center leaves the supported platform. Count it once, cancel unfinished attempt commands, show the cart dropping, and respawn after roughly two seconds at the same level’s start. Preserve its layout, level number, cumulative falls, and headlights; center steering and issue a new attempt ID.

The finish is a finite directed gate. The cart’s center must cross from the approach side while the full cart footprint remains on supported ground. A valid reverse crossing may count. Crossing while falling or entering from behind does not. Detect crossings along movement, not only at its endpoint. A completed level advances once after a roughly three-second success transition, preserves cumulative falls, and clears obsolete input.

Administrator restarts, skips, and normal container restarts do not add falls. Admin skips advance the level without recording a player-earned completion. A new run resets level to 1, falls, headlights, player run statistics, and player cooldowns. The reset button must state those effects and request one simple confirmation.

5. Request format, player identity, and cooldown

5.1 Request envelope

Keep payload.command and payload.user. The latter is the visible display name. Add payload.userGuid, whose identity behavior is controlled once for the whole deployment by USE_USER_GUID. Do not let individual requests choose their own identity mode.

{

  "requestId": "move-001",

  "payload": {

    "command": "forward",

    "user": "Manny Estrella",

    "userGuid": "7f41180a-72a7-46ec-bc47-804c0cc0f142",

    "distance": 5

  }

}

requestId is optional but recommended for retries. Optional expectedLevelInstanceId and expectedAttemptId may appear alongside payload to prevent a delayed request from controlling a different level or attempt. The server always binds accepted commands to the current run, level, and attempt, then cancels obsolete queued work on transitions.

5.2 Two simple identity modes

| Setting | Player identity and request rules |
| --- | --- |
| USE_USER_GUID= falseDefault | payload.user is required. Track/cool down by its trimmed, normalized, case-insensitive value. A supplied userGuid is ignored for player identity. Two people with the same normalized name share one slot. |
| USE_USER_GUID= true | Require a valid UUID in payload.userGuid and a display name in payload.user. Normalize GUID case and use the GUID for tracking/cooldown. Missing or invalid GUID returns 400. Changing the display name does not create a new slot. |

A GUID is optional at the deployment level: turn its use off for name-only play, or turn it on for consistent player tracking. In GUID mode it is required on each command so omitting it cannot bypass the timer. The sending integration must reuse one GUID per person rather than generating one per request. Name and GUID keys use separate namespaces; switching modes must never silently merge different people’s records.

Display names remain visible in the public activity feed. GUIDs need not appear there; the admin page may expose one in a detail or copy action. These values are identifiers supplied by the integration, not authentication. For this friendly department game, trust the integration to send each person’s real stable ID. No player-account or identity-verification system is required.

5.3 Five-second player cooldown

USER_COMMAND_COOLDOWN_SECONDS defaults to 5. A player can submit one new accepted command every five seconds; zero disables this gameplay cooldown. Count from server acceptance, not animation completion. All player commands consume the same allowance, including steering, movement, stop, lights, and honk. The shared API token or source IP must not be the player cooldown key, because many coworkers may use one integration.

Perform identity lookup, cooldown eligibility, queue admission, and timer reservation atomically. Two simultaneous requests from the same player cannot both pass. Different players have independent timers. A valid accepted command consumes its turn even if a later collision, fall, stop, or transition shortens or cancels it. Invalid, unauthenticated, stale, busy, and cooldown-rejected requests do not consume or extend the timer.

After authentication and structural validation, check an existing requestId before current cooldown, phase, or expected-level/attempt checks. Key the cache by identity mode, normalized player identity, and requestId. An identical retry returns its existing receipt without another action, player-stat increment, feed row, or timer change, even after a fall or level change. A changed body with that same key returns 409. Keep a bounded 10-minute in-memory retry cache; it resets on application restart. There is no cross-restart exactly-once promise or durable command-history requirement.

When a player is too early, return HTTP 429 with a Retry-After header rounded upward to whole seconds and a precise retryAfterMs value. The response should explain how long to wait. Rejections stay out of the shared command feed.

HTTP/1.1 429 Too Many Requests

Retry-After: 4

{

  "error": "USER_COOLDOWN",

  "message": "Manny can send another command in 4 seconds.",

  "retryAfterMs": 3600

}

Cooldown never applies to reading state or using authorized admin controls. Preserve a small independent global request/body/connection limit and a one-second shared horn cooldown to prevent accidental flooding. A horn suppressed by the horn cooldown still has an accepted command entry and a suppressed outcome. These safeguards do not create a global five-second turn timer.

6. Player view, activity feed, lights, and horn

The top-right HUD always shows Level and cumulative Falls. Place the command feed beneath it so counters remain fixed. Each accepted command produces one row with the submitted display name and command, plus a useful parameter or outcome. Update that row as the action completes without restarting its lifetime.

Fade each row linearly from full opacity at its server acceptance timestamp to zero at 30 seconds, then remove it. A scrollable or virtualized bounded-height area retains all accepted entries still within that window. Reconnection, a background tab, or a paused game must not extend the original expiry. A reduced-motion preference may keep the row readable until expiry instead of animating opacity. Render all names as plain text.

Dark levels must be part of the initial completed game; every fourth level starting with level 4 is the proposed schedule. Two forward headlight beams must illuminate real course surfaces and obstacles, follow the cart’s heading, and expose enough route for a maximum movement step. Keep subtle ambient/edge visibility and a readable HUD. Preserve lights across falls and same-level restarts; reset them off whenever the level advances (earned finish or admin skip), and for a new run. This behavior incorporates the approved 1.1.0 playtest correction.

An unsuppressed honk produces visual feedback for all viewers and sound for those who enabled it. Provide Enable sound and local mute/volume. Sound preferences are local; headlight state is shared. Reconnection must not replay historical horn audio. A global horn cooldown keeps bursts tolerable without affecting other players’ driving timers.

Browsers can block programmatically triggered audio until a viewer interacts with the page, so a visible sound-enable control is required. Browser autoplay guidance

7. Administrator password and simple admin UI

7.1 Password configuration and login

Require ADMIN_PASSWORD from the container environment. Support setting it directly under Compose environment or loading it from an .env file. There is one shared administrator password and no registration, username directory, account management, or password-reset workflow. Refuse startup with a clear message if the password is missing or empty; do not ship a working default.

Serve a password login form at /admin and one admin page after login. Verify the password on the server, never in frontend code. Do not store or log the plaintext password in the application database. Use an expiring server-validated session cookie with HttpOnly and SameSite protection, Secure when served over HTTPS, logout, and basic failed-login throttling. Protect state-changing admin requests against cross-site submission. Existing controller API tokens do not grant admin access.

The password is set only through deployment configuration. Changing it means changing the environment and recreating the container, which invalidates existing admin sessions. The app must not rewrite its Compose file or maintain a competing database password setting.

7.2 One-page controls

| Control or panel | Required behavior |
| --- | --- |
| Game status | Show level, falls, phase, connected viewers, and queue depth. |
| Stop cart | Immediately stop active driving and clear earlier pending commands. No player cooldown; no added fall. |
| Pause / Resume | Pause an active game with pending input cleared; resume without resetting progress. |
| Restart level | Return to the start of the same layout, center steering, and clear obsolete input; preserve falls. |
| Next level | Skip to one next generated course without counting it as a player-earned finish. |
| New game | After confirmation, start a new run and reset the run’s counters and player activity. An optional seed field is sufficient. |
| Players | Show display name, accepted commands this run, last accepted command/time, and time until another command is allowed. |
| Settings | Show current GUID mode and cooldown as read-only values, plus a short note to change them through Compose/.env. |
| Logout | End the current admin session. |

Use straightforward buttons and a small table. Reuse the existing game API/service logic so admin actions do not bypass state consistency. Show clear feedback when an action is unavailable in the current lifecycle phase. No chart dashboard, bulk user management, moderation suite, or custom settings engine is needed.

Player statistics are participation statistics, not competitive scores or definitive blame for shared-cart falls. Keep them for the current run and preserve them across ordinary container restarts. In GUID mode, a changed display name updates the label without splitting statistics or resetting the cooldown. On identity-mode changes, show the active mode’s records rather than trying to infer matches between names and GUIDs.

8. Lightweight procedural courses

Use a few known-driveable course templates with seeded variation. At least three visibly different layouts should be available: a gentle slalom, a winding route with exposed edges, and a longer obstacle course. Vary safe obstacle placements, platform shape within allowed bounds, route length, and lighting. Early levels have generous clearances; difficulty increases modestly and then caps.

Every template must provide a route with enough room for the cart’s width, length, and turning radius. Reserve that corridor before adding randomized obstacles. Apply basic geometric checks to ensure spawn, path, and finish remain supported and unobstructed. Template routes may have a small pre-authored drive sequence used in tests; a general-purpose maze solver or runtime search for an optimal route is not required.

Use deterministic placement/retry limits and a known-good fallback if a candidate fails checks. Never expose an impossible level or wait indefinitely for generation. Retain the seed, generator identifier, and actual current geometry. A fall reuses that geometry. A restart restores it rather than regenerating a different course. Exact replay across arbitrary future software versions is outside scope.

9. Minimal API and recovery contract

| Endpoint | Purpose |
| --- | --- |
| POST /api/v1/commands | Accept one command; return a command ID, acceptance status, and nextAllowedAt for the player. |
| GET /api/v1/commands/{id} | Read a recent in-memory result; expire entries after 10 minutes. No permanent command archive. |
| GET /api/v1/state | Current cart, course identifiers, level/falls, lights, phase, and still-live activity feed. |
| GET /api/v1/levelGET /api/v1/config | Current geometry and non-secret command limits/settings. |
| GET /ws | Live state snapshots and command/lifecycle events. Full state on reconnect. |
| POST /api/v1/admin/loginPOST /api/v1/admin/logout | Password-session lifecycle. |
| GET /api/v1/admin/state | Authenticated game status, player table, and effective settings. |
| POST /api/v1/admin/actions | Authenticated stop, pause/resume, restart, skip, and new-run actions. |
| GET /healthz and /readyz | Basic process and game/storage readiness. |
| GET /docs and /api/v1/openapi.json | Locally bundled API examples and schema. |

A new valid command returns 202 Accepted, not a claim that the full movement already happened. Send the eventual completed, blocked, cancelled, expired, suppressed, or failed result through the live channel and recent-result endpoint. Include actual distance and interruption reason when movement is shortened. Return useful 400/401/403/409/413/429/503 errors without stack traces or secrets. Accept only JSON with a small body limit, finite bounded values, allowlisted fields, and a trimmed display name of 1–48 characters.

Protect driver commands with one shared API_TOKEN supplied by deployment configuration. This is an integration secret, not a per-player account. Read-only viewing may remain open on the department network. The GUID controls attribution/cooldown only. Admin routes require the password session, not that controller token. Keep the frontend and API on the same origin by default.

SQLite stores run/level/attempt state, fall totals, headlights, current geometry, player run statistics, and the last accepted command time used for cooldown. Commit a new command’s player record and cooldown reservation together before acceptance; commit fall/finish transitions once. The live command queue, 30-second feed, recent results, and retry cache may stay in memory. A server restart may clear those transient records.

On restart, restore the course, counters, and player records; preserve any unexpired cooldown using server timestamps. Respawn safely with centered steering and saved lights, issue a new attempt, and discard unfinished movement. Do not add a fall. Do not replay pre-restart commands. Clients must not assume that retry protection survives a restart. If persistent storage fails, stop accepting mutations and display an actionable readiness error.

10. Compose and environment configuration

Keep the main configuration surface to four settings. GUID mode and cooldown come from environment configuration and are displayed read-only in the admin UI. This avoids conflicting runtime and Compose settings. Changing them requires container recreation; ordinary game progress remains in the volume.

| Variable | Default / requirement |
| --- | --- |
| ADMIN_PASSWORD | Required; shared password for /admin. No working default. |
| API_TOKEN | Required; shared token for the driving integration. Keep separate from the admin password. |
| USE_USER_GUID | false. Set true to require GUIDs and track/cool down by stable player identity. |
| USER_COMMAND_COOLDOWN_SECONDS | 5. Use a non-negative number; zero disables the player cooldown. |

Illustrative compose.yaml for the future repository:

services:

  golf-cart:

    build: .

    ports:

      - "3000:3000"

    environment:

      ADMIN_PASSWORD: "${ADMIN_PASSWORD:?Set ADMIN_PASSWORD}"

      API_TOKEN: "${API_TOKEN:?Set API_TOKEN}"

      USE_USER_GUID: "${USE_USER_GUID:-false}"

      USER_COMMAND_COOLDOWN_SECONDS: "${USER_COMMAND_COOLDOWN_SECONDS:-5}"

    volumes:

      - golf-cart-data:/data

    restart: unless-stopped

volumes:

  golf-cart-data:

Example .env for a deployment with GUID tracking enabled. The two secret values below are placeholders to replace:

ADMIN_PASSWORD='replace-with-your-admin-password'

API_TOKEN='replace-with-your-controller-token'

USE_USER_GUID=true

USER_COMMAND_COOLDOWN_SECONDS=5

Direct values under environment are also supported, for example USE_USER_GUID: "true" and USER_COMMAND_COOLDOWN_SECONDS: "5". Alternatively, use env_file: .env and put the values in that file. Choose one documented path; do not accidentally override env_file values with a conflicting environment block. The app must validate the resulting environment, not rely solely on Compose substitution.

Compose can pass container values through environment or env_file. Its ${VARIABLE} syntax can interpolate values from a project .env file; an .env file alone is not automatically a container environment. Docker environment configuration

Required-value and default-value interpolation used above are documented by Docker. Compose interpolation

Document that values containing a literal dollar sign are most simply single-quoted in .env, and that a literal dollar sign directly in a Compose value must use Compose’s escaping rules. Never print resolved secret values in application logs. The README should show editing .env followed by docker compose up -d --force-recreate, preserving the data volume.

Ship a multi-stage production Dockerfile, Compose file, lockfile, .dockerignore, and .env.example. Run as a non-root user; keep writable data in /data. Build server and browser assets into the image; do not install dependencies on startup. Once built/pulled, the game must run with outbound networking blocked. A first source build may download documented public dependencies. Include a straightforward backup/restore procedure for the SQLite file.

11. Small milestones and focused tests

| Milestone | Runnable result |
| --- | --- |
| 1 — Shared cart | Browser cart with bags/clubs, bounded API driving/steering, shared state, and basic collision. |
| 2 — Department play | Player names/GUID mode, five-second cooldown, 30-second feed, admin login/page, and operator controls. |
| 3 — Full game loop | Falls/respawn, finish/next level, seeded template variety, dark levels, headlights, and horn. |
| 4 — Docker handoff | Persistent game/player state, configuration examples, source/licenses, clean deployment, and acceptance walkthrough. |

All four milestones are required for completion. Keep tests focused on driving geometry, collisions, one-count falls/finishes, concurrent cooldown admission, GUID mode, login protection, and restart behavior. Exercise representative seeds from every template and lighting mode; use the same gameplay collision rules for course checks. A small browser walkthrough covers visuals, fading, audio enablement, and reconnection. Run the full acceptance walkthrough before release, not after each cosmetic edit.

Aim for smooth desktop viewing with a small department audience. Verify one driver integration and several simultaneous viewers, plus a brief burst to confirm queue/cooldown rejection. Record any practical limits. Dedicated benchmark infrastructure, a 1,000-seed release campaign, multi-architecture certification, enterprise monitoring, and extensive replay guarantees are not mandatory for this initial lightweight game.

12. Open-source handoff and completion

Deliver the complete source, Docker configuration, API schema/examples, editable or procedural assets, focused tests, README, configuration reference, and license notices. MIT is the proposed license for original code. Every included model, font, texture, icon, and sound must permit redistribution; keep a simple dependency/asset license inventory. No paid runtime key, proprietary engine, or private source dependency is required.

MIT permits broad reuse while requiring retention of the license/copyright notice. MIT license

The README must show starting the container, setting/changing the admin password, using /admin, toggling GUID mode, setting/disabling the cooldown, issuing a command, reading a 429 response, and preserving/restoring the volume. Supply curl and Node-RED examples. Future chat integrations, competitive scoring, editable courses, and multiple carts remain optional extensions.

Definition of done: coworkers can drive the shared cart through generated courses entirely through the API, see named commands fade over 30 seconds, wait their own five-second cooldown, laugh at the bouncing clubs and falls, and use the small password-protected admin page to keep the game moving. The complete application must remain easy to build, understand, and run in Docker.

13. Autonomous implementation and delivery

The owner wants a few initial setup steps, followed by continuous agent-led implementation from the empty repository through the complete verified release. All four milestones are required. A plan, scaffold, prototype, or completed intermediate milestone is not the endpoint. The agent must continue working until the completion gate below is satisfied or an external blocker prevents all remaining useful work.

13.1 Complete setup once

| Setup step | Required outcome |
| --- | --- |
| 1 — GitHub | Create or select the agreed repository and establish access. Record owner, name, visibility, and any required review rules. Use MIT for original code unless the owner specifies another open-source license. |
| 2 — Execution | Select the actual agent environment. Verify repository access and a usable path to Node.js builds, browser checks, and Docker build/run verification, locally or through agreed CI. Use the runner’s supported long-running mode. |
| 3 — Authority | Record permitted GitHub actions and required handoff deliverables together. Obtain only missing permissions; do not ask again for actions already authorized. Separate publishing source from deploying a live service to a department host. |

Batch any genuinely missing setup questions. Use ordinary defaults for file structure, branch names, and tooling details. Generate development-only secrets in ignored local configuration when needed for verification; document how to set production ADMIN_PASSWORD and API_TOKEN. Do not commit secrets or make choosing them an unnecessary prerequisite to implementation.

13.2 Continue without routine approval gates

After setup, implement, install project dependencies, build, test, fix defects, refine the UI, write documentation, and make coherent commits within the recorded authority. Milestones are checkpoints, not requests for permission. After each milestone, start the next unfinished requirement. Progress updates must report results and the next action without asking whether to continue.

Use the scope’s defaults and reasonable implementation judgment. Resolve ordinary coding problems, failing tests, dependency issues, and conflicts in the agent’s own work autonomously. A material scope contradiction or unavailable access may need the owner; ordinary technical difficulty does not. Do not expand the game with unrelated features or build a separate agent-orchestration product.

Push completed work and perform permitted merges/releases when the agreed checks pass. Respect repository protections and any required external review. The initial authority does not include unrelated destructive changes, paid infrastructure, visibility changes, or deployment to an unapproved host. Continue other useful work when one external dependency is blocked.

13.3 Keep a small, resumable project record

| Repository file | Purpose |
| --- | --- |
| AGENTS.md | Durable operating instructions, already-granted authority, working conventions, and the requirement to continue through completion. |
| docs/SPEC.md | The full approved scope and accepted clarifications, converted into repository-readable text without dropping required features. |
| docs/BUILD_STATUS.md | One current checkpoint: branch/commit, completed requirements, current task, remaining work, meaningful check results, blockers, and the exact next action. |

Update the checkpoint at milestones and before interruptions, not after every small edit. Include reproduction commands for unresolved failures. A resumed agent reads these files, inspects the current checkout, preserves existing work, and continues the next unfinished step. Keep one active writer per checkout; separate parallel work into isolated branches or worktrees.

Use the chosen environment’s existing goal, long-running, or resume facilities. Record the verified launch/resume instructions during setup. Continuous work remains subject to the environment staying available with valid credentials, model capacity, and applicable access controls. A document cannot prevent a process from stopping or provide automatic recovery that the selected runner lacks. Never report background work as running unless it is actually running.

Current OpenAI guidance describes long-running work in ChatGPT Work and goal-based work in supported interactive environments; the same sandbox and approval boundaries still apply. Long-running work documentation

13.4 Handle interruptions and verification efficiently

Retry transient external failures within bounded limits. If missing credentials, required external approval, exhausted capacity, an unavailable runner, or essential information prevents all remaining useful work, save the checkpoint and report the smallest action needed to resume. Distinguish an interruption from completion. Do not silently drop requirements or claim a future retry has been scheduled when no such mechanism exists.

Use focused automated checks and browser inspections while building. Run the complete release acceptance walkthrough when the candidate is feature-complete, including a clean Docker build/start and persistence/restart check. Re-run checks to resolve observed failures or concrete regression risks. Do not require an indefinite testing loop, exhaustive procedural-seed campaign, or perfect coverage before shipping this small game.

13.5 Completion gate and final handoff

All mandatory features and all 24 product acceptance criteria in Appendix B are implemented and verified; there are no undisclosed incomplete requirements.

A clean checkout builds and runs using the documented Docker/Compose procedure, including the admin login, controller API, GUID settings, cooldown, and persistent volume.

The README, API examples, open-source license, asset/dependency notices, and current checkpoint are present. Secrets remain outside committed source.

Source is pushed to the agreed repository, and required handoff actions are complete. Merge, tag, or release is required only when selected as a deliverable during setup; permission alone does not make an action mandatory.

The owner receives the repository and tested commit/release, startup command and access URLs, verification results, practical limits, and any necessary operating instructions.

Once this completion gate is satisfied, finish the task. Do not keep adding unsolicited features. The deliverable is the complete department game and a clear handoff; the autonomous execution requirement does not create a permanent game-maintenance service.

Appendix A. Integration examples

Example curl call; reuse its requestId only when retrying the same intent during the documented cache window. In GUID mode, use the same userGuid for all of this person’s commands.

curl -X POST "$CART_URL/api/v1/commands" \

  -H "Authorization: Bearer $CART_API_TOKEN" \

  -H "Content-Type: application/json" \

  --data '{"requestId":"move-001","payload":{

    "command":"forward","user":"Manny Estrella",

    "userGuid":"7f41180a-72a7-46ec-bc47-804c0cc0f142",

    "distance":5

  }}' 

For Node-RED, msg.payload is the outgoing HTTP body, so explicitly retain the outer payload object. Supply msg.playerName and a stable msg.playerGuid from the incoming person, and a distinct msg.commandRequestId for each new intention. Configure the HTTP Request node for POST to the command endpoint. These example values are not automatic Node-RED fields.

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

The HTTP request recipe documents outgoing headers/payload; keep the API token in integration environment configuration. Node-RED HTTP recipe

A 202 receipt means accepted; later completion may be shortened by a collision or another player’s action. On 429, show the returned wait time instead of retrying continuously. Setting a five-second inject timer for one player is optional; the server remains responsible for enforcing the limit across simultaneous senders.

Appendix B. Release acceptance criteria

| ID | Area | Pass condition |
| --- | --- | --- |
| AC-01 | Golf-cart scene | A supported browser displays a recognizable golf cart, raised platform, solid obstacles, and finish line, with cart heading and wheel animation matching the authoritative game state. |
| AC-02 | Incremental movement | On unobstructed ground, forward and reverse default to five game units at 20 units per second, accept distances from one through 20, and travel the same game-space distance regardless of browser size or zoom. |
| AC-03 | Steering | steerLeft and steerRight default to ten-degree changes within plus or minus 30 degrees, steerCenter returns to zero, and forward or reverse follows the current steering without stationary body rotation. |
| AC-04 | Command scheduling | Accepted movement and steering retain FIFO order, accepted honk and lights commands apply on the next simulation tick, and an accepted stop cancels earlier unfinished player commands without later replay. |
| AC-05 | Obstacle collision | A maximum-distance movement stops at the first solid obstacle without tunneling through it, and the resulting cart position agrees across the state API and connected browsers. |
| AC-06 | Falls and recovery | When the cart center leaves the platform, the fall counter increases once, a falling animation plays, stale attempt commands are cancelled, and the cart respawns stopped on the same level. |
| AC-07 | Finish and advancement | A valid directed finish crossing while the cart is fully supported advances exactly one level after the configured transition and prevents old queued movement from controlling the new level. |
| AC-08 | Seeded courses | Every generated course uses a validated driveable template, preserves its protected driving corridor, and reproduces the same layout from the same seed, template version, level, and settings. |
| AC-09 | Dark levels and effects | The level sequence includes dark courses with API-toggleable headlights that illuminate the driving direction; an unsuppressed honk produces visible feedback and sound in enabled browsers while local mute or audio blocking leaves gameplay working. |
| AC-10 | Top-right HUD and feed | The top-right level and fall counters remain visible, and each accepted command shows its user and command once in a scrollable feed that fades linearly from acceptedAt and removes the entry at 30 seconds. |
| AC-11 | Controller API | The configured API_TOKEN authorizes the documented payload.command and payload.user envelope; missing or invalid credentials and invalid command bodies receive documented errors without changing gameplay or player statistics. |
| AC-12 | Shared admin login | Startup fails when ADMIN_PASSWORD is missing; the configured password opens a cookie-authenticated session at /admin, unauthenticated admin actions are denied, and neither administrator nor controller secrets appear in frontend assets. |
| AC-13 | Admin controls and visibility | An authenticated administrator can stop, pause, resume, restart the level, advance the level, and reset the game, and can view read-only settings plus player name, accepted count, last command, last seen, and cooldown. |
| AC-14 | Display-name identity mode | With USE_USER_GUID=false, names differing only by surrounding whitespace or case use the same player record and cooldown, and any supplied userGuid has no effect on that identity. |
| AC-15 | GUID identity mode | With USE_USER_GUID=true, a missing or invalid UUID in payload.userGuid returns 400, UUID values differing only by case normalize to one player, and changing that player's display name does not reset statistics or cooldown. |
| AC-16 | Atomic player cooldown | The default five-second cooldown starts atomically on acceptance for every player command, including stop, honk, and lights; concurrent requests cannot both bypass it, and setting USER_COMMAND_COOLDOWN_SECONDS=0 disables this gate. |
| AC-17 | Independent players | Two different player identities using the same API_TOKEN and source IP maintain independent cooldowns, while accepted counts and last-command details update only for the player whose command was accepted. |
| AC-18 | Cooldown rejection | A cooldown rejection returns 429 with Retry-After and retryAfterMs reflecting the remaining wait; invalid requests, rejected requests, and duplicate retries neither extend the cooldown nor increment accepted counts. |
| AC-19 | Lightweight retry protection | Within the ten-minute in-memory cache keyed by identity mode, normalized player identity, and requestId, an identical authorized retry returns its receipt before cooldown, phase, or expected-context checks without another effect; changed content conflicts, and restart clears the cache. |
| AC-20 | Golf bags and clubs | The cart carries at least two visible golf bags with three or four clubs each, and their client-side sway or bob responds to movement without affecting server physics, collisions, or gameplay outcomes. |
| AC-21 | Browser synchronization | Multiple browsers agree on cart state, lights, level, falls, and accepted-command order; reconnecting restores current state and correct feed ages without replaying old movement or honks. |
| AC-22 | Persistent progress and players | Replacing the container with its SQLite volume preserves levels, falls, the current layout, player statistics, and unexpired cooldowns, while applying the documented safe restart behavior without restoring queued commands or durable command history. |
| AC-23 | Docker and offline operation | The documented Compose setup starts one Node.js application container with its SQLite volume and plain HTML admin page; after the image is built, browser viewing and all game features work with outbound networking blocked and without a server GPU. |
| AC-24 | Open-source handoff | A fresh checkout includes licensed source and redistributable assets, deployment files, configuration examples, API documentation, and focused game, cooldown, identity, and admin checks sufficient to build, run, modify, and verify the application. |

Record the tested source/image version and any intentional deviation. This checklist defines the game’s required behavior without requiring a separate reporting or certification system.

Source-document references (retained from DOCX hyperlinks):

- https://threejs.org/license/
- https://threejs.org/docs/pages/WebGLRenderer
- https://github.com/fastify/fastify/blob/main/LICENSE
- https://www.sqlite.org/copyright.html
- https://developer.mozilla.org/en-US/docs/Web/Media/Guides/Autoplay
- https://docs.docker.com/compose/how-tos/environment-variables/set-environment-variables/
- https://docs.docker.com/compose/how-tos/environment-variables/variable-interpolation/
- https://opensource.org/license/mit
- https://learn.chatgpt.com/docs/long-running-work
- https://cookbook.nodered.org/http/set-request-header

## Approved extension: presentation and operator API tools

The next published release includes the canonical PUBLIC_ORIGIN reverse-proxy fix and these additions:

- An optional plain-text operator banner, editable and enabled/disabled in the admin Appearance pane. It uses the existing viewer typography/palette, synchronizes across viewers, and persists independently of game resets and application replacement. Maximum 500 characters; off by default. Banner edits require the normal admin session, same-origin check and CSRF token.
- Level/fall counters remain at the top right. The command activity feed moves to a separate opaque panel at the lower right, above sound/camera controls, preserving linear 30-second entry fading and mobile usability.
- An authenticated admin API pane shows bounded recent public API requests and manual test-drive commands, including methods, paths, normalized headers, raw JSON body text, outcome status and duration. It excludes login/session/inspector traffic and stays in memory, with no durable request log. Sensitive values are redacted by default. An explicit switch may reveal the configured controller token in authenticated request headers and examples; administrator passwords, cookies, CSRF values and invalid supplied credentials remain hidden. Access/reveal requires session and CSRF/origin validation. Reveal resets when leaving the pane, hiding the page or logging out; nothing is saved in browser storage.
- The same pane generates copyable curl examples for every cart command, correct GUID mode/cooldown information and an OpenAPI document for the current server origin. PUBLIC_ORIGIN is used when configured, otherwise the direct/trusted-proxy request origin. Secret-bearing examples are generated only in the authenticated response after explicit reveal, never committed or bundled in static/public assets.
- LOGO_ENABLED defaults to false. Enabling it places an included, original MIT-licensed golf-ball graphic on the cart roof. Optional LOGO_FILE selects a locally mounted PNG/JPEG/WebP up to 2 MiB, served from the same origin; no runtime remote download or uploads service. The default SVG is original project artwork rather than a third-party image of unverified provenance. Logo configuration must preserve non-root/read-only/offline deployment.
- The owner approved committing and publishing these additions with the proxy correction as a new immutable stable version after regression, browser, image and privacy checks. Existing deployments and player data must remain untouched. Private hostnames, conversation logs and operational records remain outside Git and public images.


### Approved playtest corrections for the same release

Completion/phase text must retain strong contrast in dark levels. New generated courses must place obstacles with seeded variation across the platform, including its center, rather than reserving the entire centerline. Reserve a smooth driveable route using a 1.5-scaled cart footprint (10.5 × 6 units) and at least 10.5 units edge-to-edge between obstacles, a conservative 1.5-cart-length interpretation of the requested spacing. Template generator v2 may widen platforms to retain steering clearance; existing saved geometry is preserved until progression generates a new course. Keep route validation against the actual collision model and representative bounded-steering drives. Headlights switch off when advancing by an earned finish or admin skip; falls, same-level restarts and process restarts on the same level preserve their state. These owner corrections supersede the earlier cross-level headlight-persistence default.


### Approved battery and later-course challenge extension

Each level starts fully charged. The first actual non-blocked movement starts a ten-minute battery countdown, which continues while the cart is stopped or falling; an administrator pause freezes it. Headlights consume power at 600/510 of the ordinary rate, giving about 8.5 minutes from full charge if continuously on. Show remaining time at the current draw and a charge bar beneath the unchanged top-right level/fall counters. Headlights before the first movement do not consume charge. On depletion, stop/cancel pending commands, show a two-second RECHARGING phase, then recharge and respawn at the same level's start with a fresh attempt ID and no added fall. Player cooldowns/statistics and layout remain intact. New levels/new runs recharge; same-level restart/fall preserves charge. Persist the initial start, then battery checkpoints every five active seconds and on graceful shutdown; downtime does not consume charge, and a crash may restore up to five seconds of drain.

After level 5, validate that no fully supported collision-free straight drive connects spawn to the finish. Prioritize a lane-blocking obstacle while preserving the 1.5-scaled cart route and inter-obstacle gaps; mirror the course/route together to avoid cancellation into a straight protected path. Validate with the same cart footprint/collision rules used by gameplay. This applies to newly generated courses; upgrading does not overwrite existing saved geometry.

Platform sections must overlap according to bend angle and deck width so the start and later bends have no unintended slits. Rendering and collision support use the same repaired sections; saved layouts remain preserved on upgrade.


### Approved start-pad correction

Use a complete circular start platform to close the visible slit at the course entrance. Render and collision-check the same regular 64-sided polygon. Repair existing saved entrances on startup as well as new courses; preserve run/level identity, level, falls, route, obstacles, finish, battery and player records. This targeted repair supersedes the earlier preservation of the defective saved entrance. Existing normal safe restart behavior still applies.

## Approved mobile participation release

The complete approved optional QR joining/mobile-controller requirements, acceptance criteria and release/deployment safeguards are maintained in [MOBILE_SPEC.md](MOBILE_SPEC.md). They extend this scope and preserve all existing game features.


## Approved v1.3 playtest changes

These supersede earlier conflicting defaults: night HUD, feed, banner, transitions and join-panel text surfaces use dark backgrounds with readable light text; QR pixels retain white quiet zones. Persist an admin Test drive cooldown exemption, off by default, restricted to authenticated manual identity and never trusted from API/mobile requests. Mobile users can send allowlisted thumbs-up, censored frustration, laugh and goose reactions with a separate two-second anti-spam throttle; reactions consume no driving turn and expire within five seconds.

Battery capacity decreases linearly from seven minutes at level 1 to five at level 10, then stays at five minutes. Headlight drain is 1.25 times normal (5:36 initially, 4:00 at level 10). Courses span roughly 120–225 units. Ten/twenty-unit moves and independent teammates leave comfortable room within the four-minute lit floor; a single player choosing only five-unit moves and five-second cooldowns will have less margin on a long night course. The gradual early-level allowance preserves learning time without removing late-level pressure. Preserve all previous start/pause/recharge semantics. Depletion adds a brief settling vibration and lamp flicker before returning to spawn, honoring reduced motion. Bags fly free cosmetically during falls, with their clubs, and return to the rack on respawn; no separate physics engine.

Twenty executed, unsuppressed horn calls in the same level summon a goose once per playthrough. Duplicate retries, shared-horn-suppressed calls and rejected calls do not count. Walking and boarding precede autonomous forward/reverse driving using the same bicycle arcs, footprint checks and finish gate. Shared gameplay pauses during rescue; stop and administrator stop/pause remain available. Battery drain freezes during rescue. The server incrementally plans with bounded search and state; an unrouteable starting pose safely refunds the rescue (19 honks) rather than teleporting or falling. Admin stop/restart interrupts rescue without refund. Process restart resumes safely at spawn with rescue consumed, without replay. New game restores rescue availability. Completing the rescue permanently unlocks a procedural goose club-head cover stored outside run statistics; subsequent game resets/restarts preserve it.

The owner explicitly requested backing up, upgrading/restarting the LAN container and resetting the current game to a new level-1 run for this release. Preserve deployment credentials and configuration; this authorization supersedes the earlier live-game no-reset instruction for this rollout only.


### Approved 1.3.1 visibility and reaction corrections

Playtest feedback confirms the rescue/award persisted but its visual presentation was obscured. Use a larger goose approaching from the visible side of the cart over 4.5 seconds and boarding over two seconds. Keep its head/neck visible outside the roof while driving; retain the same simulation/admission/pathfinding and once-per-run semantics. Replace the tiny whole-bird ornament with a recognizable plush goose-head cover on a near-side short club behind the roof edge, plus a compact permanent earned badge. Shorten all eight shafts so clubs clear the roof under maximum sway. Preserve existing earned cosmetics, progress and user-edited environment configuration during this patch rollout; do not repeat the previous release's one-time fresh-game reset.

Mobile reactions must originate near the cart, rise, grow slightly and fade over four seconds; use authoritative spawn position/time/level, shared across viewers and independent of later cart movement. Retain per-session throttle, identity binding and CSRF. Reduced-motion users get a stationary fade. Do not render particles at a fixed bottom-screen location or replay expired reactions on reconnect. Browser acceptance must verify actual screen projection/occlusion, roof clearances and animation over time, rather than relying only on the Three.js visible flag or successful API status.


## Approved unreleased 1.4.0 course and goose extension — RELEASE HOLD

The owner stopped publication/deployment before the proposed 1.3.2 maintenance release. Preserve those pending documentation/CI improvements and implement this extension for review, without tagging, publishing or replacing/resetting the running game until the owner releases the hold. Water is explicitly deferred.

- One goose summon per ten-level band: 1–10, 11–20, etc. Twenty executed/unsuppressed honks in the same level remain the trigger. Used availability persists until the next band; unused availability expires without stacking. New band clears honk progress and grants one summon. Earned cover/badge remain permanent. Legacy saved goose consumption is conservatively retained for its current band.
- Admin Game pane shows current band, availability/stage, honk progress and cosmetic status. Authenticated CSRF-protected resetGoose restores only current-band availability and clears honks; preserve run/level/attempt, progress, player statistics/cooldowns and earned cosmetic. Stop an active helper before resetting. Reject reset during fall/success/recharge transitions.
- Newly generated v3 courses mix boxes, bushes in visible solid planting beds and circular flagged cups with collision. Green patches are decorative. The marker rim matches its solid footprint; neither cup nor green introduces a fall. Keep existing saved geometry unchanged until progression/new game.
- Seeded irregular sand polygons are crossable: forward speed ×0.25, reverse ×0.5, with original distance/steering/cooldown/admission semantics. Footprint contact activates drag. Recompute speed in bounded swept movement steps so boundary crossing cannot skip a patch. Goose movement also observes drag. Preserve a 1.5-cart clear grass route and protected spawn/finish; omit sand on emergency fallback layouts. Viewer/admin/phone indicate sand. No external assets/dependencies/services or new ports.
- After actual tests/browser inspection, discuss UI polish with the owner. Optional next items include an update-available notice, compact hazard legend and denser admin controls; do not implement unrelated UI changes or publish while held.

### Approved compact administrator layout

The owner selected less scrolling with goose status near driving controls. Place Test drive beside stacked Game controls and Goose helper on desktop, stack them in reading order on phones, and put Players this run and Effective settings in keyboard-accessible collapsed disclosures below. Preserve existing controls, confirmations, authentication and mobile/API behavior. Publication/deployment hold remains in force.


## Competitive upgrade supersession (2.0.0)

The complete competitive product requirements and A01–A38 verification checklist are summarized in README.md (Cooperative and Red vs Blue) and tracked in COMPETITIVE_ACCEPTANCE.md. They supersede historical release holds and once-per-run rescue descriptions above. Co-op is preserved/default; optional VS uses one shared course/two physical carts, transferable authenticated phone Host separate from server admin, fixed scheduled rounds, persistent independent control defaults/exact locks, default-disabled VS saves and locally synthesized effects. Runtime keeps co-op and competition separate in the existing SQLite volume and does not run the inactive mode. Follow the owner scope for all acceptance details; no deferred feature is silently removed from this integrated release.


## Competitive presentation feedback (2.1.0)

Owner feedback of 2026-12-06 requires visibly different route shapes/curves/bends/narrow bridges and increasing complexity, quiet arcade background music with separate local music volume/mute while retaining effects, and a distinct match-win sequence with team confetti/prominent winner/final score/brief flourish. Round wins are smaller. Preserve saved courses and operator state; apply new generation only at normal round progression. See releases/2.1.0.md and BUILD_STATUS.md for evidence.
