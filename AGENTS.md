# Contributor operating instructions

Work from the repository root. Read docs/SPEC.md and docs/BUILD_STATUS.md when resuming. Preserve unrelated changes, shared history, existing services and persistent data. Do not reset a live game for tests.

Authorized project work includes implementation, dependency updates, isolated tests, documentation, commits/pushes and stable Docker Hub/GitHub releases after checks pass. Never overwrite numbered images, move released tags, force-push history, purchase infrastructure or change unrelated host configuration. Local deployment records belong outside this public repository and are maintained by the operator.

Keep the architecture lightweight: one Node process, Fastify, Three.js, SQLite and one application container. Server owns simulation; clients render. No player accounts or enterprise platform. Preserve non-root execution, read-only root, dropped capabilities, resource limits, health checks and the persistent data volume.

Never commit or print credentials. Never reuse deployment .env for test authentication: generate independent temporary credentials and use uniquely owned containers/volumes. An explicit CART_SCAN_SECRETS_FILE may be read for comparison-only image scanning, with values never logged. Use OS temporary directories or documented test environment variables. Keep public docs and test scripts free of operator addresses, usernames and infrastructure paths. Never commit chat transcripts, pasted conversation logs, private browser screenshots or actual deployment hostnames. Keep private operational records outside the checkout; use example domains in public configuration and documentation.

Run npm test, npm run build, affected browser/security checks and isolated image acceptance. Scan all available Git refs/history with Gitleaks and scan release images before publication. CI registry credentials are used only for trusted stable tag releases; actions are pinned to verified upstream commits. Update the concise public checkpoint at milestones and before interruptions. No unattended agent work is implied by these files.

Approved product scope is maintained in docs/SPEC.md, with complete mobile requirements in docs/MOBILE_SPEC.md. Presentation/API tools, QR guests, battery/goose/reaction behavior and tested Docker Hub/GitHub publication are authorized. Preserve existing player cooldown/admission and security boundaries. Guest revocation cancels only that session's unstarted work. Keep mobile disabled by default; preserve the operator's chosen configuration during maintenance.

A one-time fresh-game reset was explicitly authorized and completed for the 1.3.0 rollout. That historical authorization does not permit resets during later upgrades, tests or reviews. Preserve current progress, players, earned cosmetics and owner-edited configuration unless a new reset is explicitly requested. Back up before deployment and retain the previous image reference for rollback.

The owner approved the reviewed 1.4.0 candidate for public release and final deployment, lifting the earlier hold. Finish normal CI, immutable multi-architecture publication, fresh-pull verification and data-preserving live rollout. Keep configuration, progress, cosmetics and rollback backups; no fresh-game reset is authorized. Water hazards remain deferred.
