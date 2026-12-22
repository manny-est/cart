# QR or link-only mobile joining — unreleased review

Mobile participation has a saved **Join presentation** choice: **QR code** (the existing default) or **Link only (no QR)**. Admin → Mobile changes it even while participation is disabled. A connected current Host has the same choice on their phone in hosted games. Unsaved Host selections survive background polling and edits made during an in-flight save are retained. Host changes require the existing authenticated guest session, CSRF token and current lobby/match/round/phase context; transfer immediately removes the former Host's authority.

Link mode shows a prominent selectable/clickable URL, Copy join link and accessible copy feedback. It removes QR image nodes and does not call the QR encoder, including when switching from an already displayed QR. New viewers and the admin preview honor the same mode. QR mode restores its image and retains the URL/copy option. Browser Clipboard API failures fall back to copying selected text on HTTP LANs; if copying is denied, the URL remains selected for manual copying.

Both modes point to the same canonical `/join` URL, using PUBLIC_ORIGIN or the viewer's reachable browser origin. The link contains no credentials. Opening it uses the established name/enrollment/controller flow with the same cap, normal cooldowns, retry handling, session revocation and command guards. A presentation change does not kick players, reset progress, enable participation or relax authentication. Invalid loopback/wildcard origins show the existing configuration warning and disable copying.

The SQLite `settings.mobileJoinMode` value survives process/container replacement and mode changes; existing saves default to `qr` without a destructive migration. MOBILE_JOIN_ENABLED continues to determine initial participation enablement after restart, and MOBILE_MAX_PLAYERS continues to set the cap. Host authority is still session-only and expires on restart.

API: authenticated `POST /api/v1/admin/mobile` accepts `enabled` and/or `joinMode: "qr" | "link"`; malformed/unknown fields are rejected before mutation. Authenticated `POST /api/v1/mobile/host` accepts `{action:"joinPresentation", joinMode:"link", context:<current membership.context>}`. Public mobile metadata and compact controller state report `joinMode`. Existing `{enabled:boolean}` callers remain compatible. OpenAPI and built-in help describe the option.

## Verification

1. Enable participation in Admin → Mobile. Choose Link only. Viewer/admin preview should show the URL and Copy join link, with no QR image. Select the address, click it in another browser, or copy it into a phone browser on the same network.
2. Join using a unique name, then issue a normal command. Verify the usual cooldown, existing guest count/cap and current game controls. Changing presentation should leave the session and cooldown intact.
3. In a hosted game, use the Host phone's Join presentation control. Transfer Host; only the new Host should retain that control/authority. A delayed request from a prior game context must fail.
4. Choose QR code. Scan the restored QR or use the same displayed URL; both reach `/join`. Switch back to Link only and reload the viewer: no QR should appear.
5. On a disposable volume, save Link only, recreate the app/container with the same volume, and confirm the selection persists. Participation enablement still follows deployment configuration.

Automated evidence: mobile unit/API coverage includes legacy defaults, invalid input, CSRF, host transfer/stale context, caps, cooldowns and file-backed restart; mobile browser coverage decodes QR, switches presentation, verifies no QR nodes/selectable link/HTTP clipboard fallback, then enrolls two emulated phones from the displayed URL and exercises normal play; Crane browser coverage checks Host controls/transfer and QR restoration alongside loading regressions. Isolated Crane image acceptance checks persistence through actual container replacement. Headless emulation does not establish physical-phone or system-clipboard behavior.

A confirmed factory reset clears this choice back to QR and resets mobile joining to disabled/50 slots/8-hour sessions, overriding old game-related environment defaults on restart. It revokes all guest sessions and identities. See [factory reset](RESET_GAME_STATE.md).
