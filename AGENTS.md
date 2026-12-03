# Cart operating instructions

Work in `/mnt/cart/workspace`; temporary files belong in `/mnt/cart/tmp`, development source documents in `/mnt/cart/dev`. Read `docs/SPEC.md` and `docs/BUILD_STATUS.md` when resuming. Preserve unrelated work and shared Git history.

The owner authorized implementation, dependency installation, tests, project-owned Docker services, local secret generation, commits, pushes, and merging into the intended target when checks/rules permit. Repository: manny-est/cart, public, target main; no required external review was configured at kickoff. Do not change visibility, purchase infrastructure, expose a new public service, or alter unrelated services. Bind review deployment to loopback. No release/tag is required. Continue through all mandatory features and 24 acceptance checks; milestones are checkpoints, not approval gates.

Use one Node process, Fastify, Three.js, SQLite, and one application container. Keep assets local. Server owns simulation; browsers render. Keep secrets in ignored `.env`; never print or commit them. One writer per checkout. No agents or separate orchestration are needed.

Run `npm test`, `npm run build`, focused Playwright checks, then clean Docker build/deployment and restart verification. Update one concise checkpoint at milestones and before interruption, including branch/commit, results, remaining work, failures/reproduction and exact next action. Resume by inspecting Git and that checkpoint. This interactive session does not provide automatic background agent recovery; another session can resume from these records.
