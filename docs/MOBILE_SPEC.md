# Approved mobile participation scope — 1.2.0

Add optional phone participation to the existing shared cart, preserving the single Node/Fastify/SQLite/Three.js container, port, physics and game engine. Use vanilla controller UI and locally bundled redistributable QR generation. No accounts, native apps, exclusive turns, external authentication, clouds, services or queues.

Configuration: MOBILE_JOIN_ENABLED=false sets the initial state on each process startup; the administrator can toggle at runtime. MOBILE_MAX_PLAYERS=50 caps concurrent authenticated guests. MOBILE_SESSION_HOURS=8 sets absolute session expiry. Validate values. Reuse PUBLIC_ORIGIN, USE_USER_GUID and USER_COMMAND_COOLDOWN_SECONDS=5. Update both public/development Compose, environment examples and release artifacts.

When enabled, a fixed high-contrast QR panel remains on the shared viewer in every phase, including dark levels, pause, falls and transitions. It contains a locally generated large QR with four-module quiet zone, “Think you can drive better?”, scan instructions, joined count and readable clickable /join URL. Use PUBLIC_ORIGIN or validated viewer origin with its custom port/DNS/HTTPS. Never use backend bind addresses or advertise loopback/wildcards; warn the administrator about unsuitable origins. Avoid counters/battery, feed, message banner, branding and camera/sound controls. Toggle/count changes synchronize viewers. QR contains only the invitation URL, never credentials.

/join is a portrait-first registration/controller page bearing Cart branding, one display-name field and clear validation. Normalize names identically to API tracking (trim, NFKC, case-insensitive), 1–48 characters, no controls/malformed Unicode; reserve admin identities and practical known-player collisions. Atomic registration prevents simultaneous duplicate claims. Names render as plain text.

Successful registration assigns a server-owned UUID and temporary random HttpOnly, SameSite-protected, HTTPS-Secure guest cookie distinct from admin authentication, with absolute expiry, session CSRF and same-origin enforcement. Guest requests cannot override name/UUID. In name mode track by normalized name; in GUID mode use the assigned stable UUID. Persist a bounded current-run mapping in SQLite to retain applicable statistics/cooldowns across rejoin/restart. Refresh, reconnect and tabs retain authentication/cooldown. Restart may expire authentication; never silently claim another active session. Document reservation/release policy and caller-supplied identity limitations.

The controller loads no Three.js, WebGL, scene, geometry or main viewer bundle. Eight discrete controls: forward, reverse, steerLeft, steerRight, steerCenter, honk, lights, stop. One press sends one command; holding does not repeat. Distance selectors 5/10/20, default 5; steering 5/10 degrees, default 10, constrained by existing public settings. Display only name, connection/ready/cooldown/countdown, recent command execution outcome, headlights, level, battery and leave. Large accessible touch targets and ordinary HTTP LAN compatibility are required.

All guest commands inject server identity and call existing game.admit(): identical validation/FIFO/simulation, independent per-player cooldowns (including zero), admission atomicity, retry cache and feed. Disable while submitting/cooling down, explain 429 timing, preserve rejected timers. Unique requestId and current attempt/level IDs protect retries/stale commands. An explicit lost-response retry reuses the same intent; never queue or automatically replay presses on reconnection.

Use narrow guest routes: POST /api/v1/mobile/join; GET /session; GET /state; POST /commands; POST /leave. Poll limited authenticated state about once a second while visible, refresh after submission/visibility return, no course or full feed. Include server time, own cooldown/recent result, phase, level, battery, lights, steering and context IDs. Handle network loss, expiry, kick, disable and restart clearly. Never return controller or administrator secrets.

Add admin Mobile pane: enable switch, QR preview, effective URL/copy, count/capacity and table with display name, join time, accepted count, last contact/cooldown, individual Kick. All mutations use admin cookie/CSRF/origin. Disable hides shared QR, rejects joins/guest commands, revokes guest sessions, cancels only their unstarted work, retains progress/stats and API/admin capabilities. Kick has equivalent per-session semantics, no history deletion/permanent ban. New game retains valid guest sessions/mappings, resetting current-run participation and cooldown consistently with existing game semantics. Level transitions do not force re-registration.

Security: disabled by default, bounded registry/sessions, random cookies, registration throttling allowing multiple phones behind one IP, existing request/body safeguards, strict identity/schema/origin/CSRF, revocation/expiry and safe text. Guest cookies and CSRF must never enter inspector records or public data, URLs, bundles, logs/screenshots. QR is an invitation, not an authentication secret. Reachable users can claim unused names; uniqueness does not verify real-world identity. Keep protections proportional to trusted-LAN play.

## Acceptance

| ID | Required evidence |
| --- | --- |
| MC-01 | Existing installations work with mobile disabled. |
| MC-02 | Admin enables joining without restart. |
| MC-03 | QR appears across viewers and persists throughout phases. |
| MC-04 | QR actually decodes to correct reachable /join URL/custom port. |
| MC-05 | Join/controller works in mobile-sized browser profiles. |
| MC-06 | Invalid, reserved and duplicate names rejected. |
| MC-07 | Concurrent normalized-name registration has one winner. |
| MC-08 | All eight controller buttons work. |
| MC-09 | Existing admission/simulation used. |
| MC-10 | Accepted guest commands appear in shared 30-second feed. |
| MC-11 | Independent and zero cooldowns work. |
| MC-12 | Refresh/reconnect/tabs cannot bypass cooldown. |
| MC-13 | GUID and display-name modes work. |
| MC-14 | No identity override/privilege or secret exposure. |
| MC-15 | Kick/revocation/expiry blocks further commands. |
| MC-16 | Disable hides QR and revokes guests. |
| MC-17 | New game/levels retain valid registration. |
| MC-18 | Multiple phones, API and admin coexist. |
| MC-19 | No Three.js or course geometry on controller. |
| MC-20 | QR/join/play work with outbound access blocked. |
| MC-21 | All existing regressions pass. |
| MC-22 | Docker replacement preserves game/settings/identity/cooldown data. |

Use concurrent independent phone contexts plus viewer/admin; inspect actual screenshots of main QR, dark QR, registration, ready, cooldown, disconnected/disabled and admin pane. Decode QR with an independent decoder. Document emulation and physical-device limitations honestly.

Update README, Compose, env examples, OpenAPI, SECURITY, dependency/license inventory, screenshots, acceptance and release notes. Run established history/secret/dependency/image vulnerability gates. Publish unused next minor version through existing GitHub Actions on supported amd64/arm64; promote latest only after verification, create GitHub release and independently fresh-pull verify mobile on the published image.

Preserve running LAN game/config/data during development; use only isolated temporary test credentials/containers/ports/volumes. No unrelated Docker pruning, firewall/services changes, public exposure, secret publication or history rewriting. After verified publication, back up and deploy to existing LAN container with persistent volume/config intact and previous version available for rollback. Leave mobile disabled unless local configuration explicitly enables it. Keep resumable checkpoint and host-specific records private. Continue autonomously to complete implementation, tests, documentation, publication and rollout; ask only for genuine external blockers. Handoff includes release/source, image tags/digests/platforms, actual LAN/viewer/admin/join URLs, enable/config/default instructions, screenshots, acceptance, upgrade/rollback and practical limitations.
