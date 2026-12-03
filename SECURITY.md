# Security policy

Use the newest stable release. Security fixes are published as new numbered versions; old image tags are not overwritten. Version 1.0.1 and later include the initial public-distribution hardening review.

## Supported deployment

Cart is intended for a trusted department/LAN or behind an access-controlled HTTPS reverse proxy. State viewing and the live feed are public to anyone who can reach the service. Choose separate long random ADMIN_PASSWORD and API_TOKEN values; shipped example placeholders are rejected. Keep credentials out of URLs, frontend code, repositories and shared logs. Protect database backups, which contain caller-supplied identifiers. The image runs without root, uses a read-only root and a persistent writable /data volume; retain the supplied capability, resource and health controls.

Names and GUIDs are supplied by the integration and are not authentication. A caller with the shared controller token can choose a different identity. GUID mode improves stable attribution/cooldown tracking; it does not verify a person or prevent a malicious integration from impersonating someone. There are no player accounts or authorization roles.

## HTTPS reverse proxy

Terminate TLS at a trusted proxy and prevent direct untrusted access to the backend (loopback publishing or a private proxy network). The default TRUSTED_PROXY_CIDRS is empty: forwarded headers are ignored. Set it only to the exact TCP peer IPs or narrowly scoped CIDRs belonging to your proxy. Wildcard trust, true and /0 networks are rejected. Do not trust a whole shared network merely for convenience.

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

Use the same public HTTPS origin for the viewer, admin UI, API and WSS endpoint. For an explicitly trusted peer, the app validates Origin against the forwarded public host/protocol, uses WSS in the viewer and sets Secure admin cookies. Untrusted peers cannot change this behavior through forwarded headers. Do not log request bodies or credential-bearing query strings at the proxy. The login form uses POST even when JavaScript is unavailable; the interactive admin application requires JavaScript.

## Reporting and verification

Report vulnerabilities privately through [GitHub private vulnerability reporting](https://github.com/manny-est/cart/security/advisories/new). Include version, deployment mode and reproduction steps with secrets removed. Do not post live credentials, player databases or working exploit credentials in public issues. If private reporting is unavailable, use the repository's Security tab to contact maintainers; do not disclose sensitive details publicly.

CI scans available Git history with Gitleaks, audits production dependencies, checks updates with Dependabot and scans candidate images with Trivy before trusted stable-tag publication. Actions are pinned to verified upstream commits. Release verification uses independent temporary credentials and data. Findings that are public synthetic fixtures must be narrowly documented; actual exposed credentials require rotation. Public history is not rewritten without explicit owner authorization.
