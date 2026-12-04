# Contributor operating instructions

Work from the repository root. Read docs/SPEC.md and docs/BUILD_STATUS.md when resuming. Preserve unrelated changes, shared history, existing services and persistent data. Do not reset a live game for tests.

Authorized project work includes implementation, dependency updates, isolated tests, documentation, commits/pushes and stable Docker Hub/GitHub releases after checks pass. Never overwrite numbered images, move released tags, force-push history, purchase infrastructure or change unrelated host configuration. Local deployment records belong outside this public repository and are maintained by the operator.

Keep the architecture lightweight: one Node process, Fastify, Three.js, SQLite and one application container. Server owns simulation; clients render. No player accounts or enterprise platform. Preserve non-root execution, read-only root, dropped capabilities, resource limits, health checks and the persistent data volume.

Never commit or print credentials. Never reuse deployment .env for test authentication: generate independent temporary credentials and use uniquely owned containers/volumes. An explicit CART_SCAN_SECRETS_FILE may be read for comparison-only image scanning, with values never logged. Use OS temporary directories or documented test environment variables. Keep public docs and test scripts free of operator addresses, usernames and infrastructure paths. Never commit chat transcripts, pasted conversation logs, private browser screenshots or actual deployment hostnames. Keep private operational records outside the checkout; use example domains in public configuration and documentation.

Run npm test, npm run build, affected browser/security checks and isolated image acceptance. Scan all available Git refs/history with Gitleaks and scan release images before publication. CI registry credentials are used only for trusted stable tag releases; actions are pinned to verified upstream commits. Update the concise public checkpoint at milestones and before interruptions. No unattended agent work is implied by these files.

The owner approved the banner, admin API inspector/instance examples and optional roof logo, followed by a tested versioned publication including the proxy fix. Private conversation/deployment exclusions remain in effect.

The owner also authorized optional QR/mobile guest participation (docs/MOBILE_SPEC.md), tested minor-version publication and upgrade of the existing LAN deployment after isolated fresh-pull verification. Keep mobile disabled on rollout unless existing configuration explicitly enables it; retain the previous image/config reference and database backup for rollback. Guest identity always passes through existing admission; revocation cancels only that session's unstarted work.

The owner authorized v1.3 playtest feedback (docs/SPEC.md), tested publication and local upgrade/restart followed by an intentional fresh-game reset for this rollout. Back up first; retain credentials/configuration and previous image. Permanent earned cosmetics survive ordinary game resets. This specific reset authorization supersedes the general live-test reset prohibition above.
