# Security policy

Use the newest stable release. Security fixes are published as new numbered versions; old image tags are not overwritten. Version 1.0.1 and later include the initial public-distribution hardening review.

## Supported deployment

Cart is intended for a trusted department/LAN or behind an access-controlled HTTPS reverse proxy. State viewing and the live feed are public to anyone who can reach the service. Choose separate long random ADMIN_PASSWORD and API_TOKEN values; shipped example placeholders are rejected. Keep credentials out of URLs, frontend code, repositories and shared logs. Protect database backups, which contain caller-supplied identifiers. The image runs without root, uses a read-only root and a persistent writable /data volume; retain the supplied capability, resource and health controls.

Names and GUIDs are supplied by the integration and are not authentication. A caller with the shared controller token can choose a different identity. GUID mode improves stable attribution/cooldown tracking; it does not verify a person or prevent a malicious integration from impersonating someone. There are no player accounts or authorization roles.

## HTTPS reverse proxy

Terminate TLS at a trusted proxy and prevent direct untrusted access to the backend (loopback publishing, a private network or a restricted published Swarm port).

Version 1.1.0 supports the recommended `PUBLIC_ORIGIN=https://cart.example.test`: an exact administrator-configured browser origin, independent of upstream Host/scheme/peer IP. It takes precedence over forwarded host/protocol for Origin validation and ensures Secure admin cookies for HTTPS. This keeps origin checks strict without trusting arbitrary forwarded headers or discovering changing Swarm container addresses. With it set, use that canonical URL for browser access. See [NPM/Swarm deployment and regression details](docs/REVERSE_PROXY.md). Upgrade 1.0.x images to 1.1.0 to use this fix.

The default TRUSTED_PROXY_CIDRS is empty: forwarded headers are ignored. If PUBLIC_ORIGIN is unset, the existing alternative is to set TRUSTED_PROXY_CIDRS only to exact TCP peer IPs or narrowly scoped CIDRs belonging to your proxy, and ensure it supplies the public host/protocol. Wildcard trust, true and /0 networks are rejected. Do not trust a whole shared network merely for convenience. Proxy trust is still needed separately if you require forwarded client IPs for rate limits; PUBLIC_ORIGIN does not enable that trust.

The proxy must overwrite client-supplied forwarding headers, retain the public authority including any non-default port, and forward WebSocket upgrades. For Nginx, within a TLS server with your certificate configured:

```nginx
location / {
    proxy_pass http://cart_backend;
    proxy_http_version 1.1;
    proxy_set_header Host $http_host;
    proxy_set_header X-Forwarded-Host $http_host;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header X-Forwarded-For $remote_addr;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
}
```

Use the same public HTTPS origin for the viewer, admin UI, API and WSS endpoint. The app validates Origin against PUBLIC_ORIGIN when configured, otherwise against the request origin (using forwarded public host/protocol only for explicitly trusted peers). Rejected WebSocket origins fail with HTTP 403 before upgrade. The viewer uses WSS and HTTPS sessions use Secure cookies. Untrusted peers cannot change this behavior through forwarded headers. Do not log request bodies or credential-bearing query strings at the proxy. The login form uses POST even when JavaScript is unavailable; the interactive admin application requires JavaScript.

## Reporting and verification

Report vulnerabilities privately through [GitHub private vulnerability reporting](https://github.com/manny-est/cart/security/advisories/new). Include version, deployment mode and reproduction steps with secrets removed. Do not post live credentials, player databases or working exploit credentials in public issues. If private reporting is unavailable, use the repository's Security tab to contact maintainers; do not disclose sensitive details publicly.

CI scans available Git history with Gitleaks, audits production dependencies, checks updates with Dependabot and scans candidate images with Trivy before trusted stable-tag publication. Actions are pinned to verified upstream commits. Release verification uses independent temporary credentials and data. Findings that are public synthetic fixtures must be narrowly documented; actual exposed credentials require rotation. Public history is not rewritten without explicit owner authorization.


## Administrator API diagnostics

The authenticated API pane has a small in-memory request buffer (100 completed public/API test-drive requests; only the last 15 minutes are shown). It excludes administrator login/session/inspector requests, masks sensitive header/query/body fields and configured secrets, and omits oversized bodies. Invalid supplied credentials are never archived for later reveal. No request log is written to disk. This pane contains player-supplied names/commands; protect administrator access as usual.

An administrator may explicitly turn token redaction off. The CSRF/origin-protected inspector response can then include the configured controller token in examples and previously valid Authorization headers, so copyable calls work for this instance. Passwords, cookies and CSRF values remain masked. Public assets, viewing endpoints and OpenAPI schemas never embed credentials. Reveal is not persistent and resets on pane exit, page hiding and logout. Credentials copied to the clipboard or another application are under the operator's control. Banners are public plain text; do not enter sensitive information. Known configured credentials are rejected in banner text.
