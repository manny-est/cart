# HTTPS reverse proxies and Docker Swarm

Version 1.1.0 includes the canonical-origin fix and is published as a ready-to-run image; no source build is needed. Upgrade the service image to `mannyest/cart:1.2.0`. Older 1.0.x images do not recognize PUBLIC_ORIGIN. Numbered images are never overwritten.

## Nginx Proxy Manager: recommended setup

Use one canonical browser origin, for example `https://cart.example.test`:

```yaml
services:
  cart:
    image: mannyest/cart:1.2.0
    environment:
      PUBLIC_ORIGIN: "https://cart.example.test"
      TRUSTED_PROXY_CIDRS: ""
      # Retain ADMIN_PASSWORD, API_TOKEN, GUID/cooldown and volume configuration.
```

In Nginx Proxy Manager, configure the public hostname and certificate, choose **HTTP** for the upstream, point to the existing reachable CART service/published port, enable **Websockets Support**, and enable **Force SSL**. No custom location, Origin-header removal, overlay-address discovery or Advanced-tab snippet is needed for origin validation. Keep the Origin header intact. Use the same public origin for the viewer, admin and API; `/ws` is the WebSocket endpoint.

Pass PUBLIC_ORIGIN into the container's environment. Adding it only to a Compose substitution `.env` does not pass it into a container unless the environment block references it. The supplied source Compose examples include `PUBLIC_ORIGIN: "${PUBLIC_ORIGIN:-}"`. With those files, set it in `.env` and recreate the container while retaining its data volume. In Swarm, add the literal value to the stack service environment and redeploy through your usual stack procedure. Do not reset or remove the volume.

PUBLIC_ORIGIN is one absolute HTTP(S) origin, including a non-default public port if used. A trailing slash is normalized away; paths, credentials, query strings, fragments and wildcards are rejected. With a canonical origin configured, browser Origin checks use that exact value, independently of upstream Host, scheme, forwarded headers or peer address. HTTPS canonical origins always produce Secure admin cookies. Use the public HTTPS address for browser access; browser requests from the raw HTTP backend address are intentionally rejected in this mode. Direct HTTP operation with PUBLIC_ORIGIN unset continues to work as before. Bearer-authenticated non-browser controller integrations can still use the protected backend endpoint.

### Docker Swarm and changing proxy addresses

This configuration works independently of which node runs either service, whether the proxy uses an existing shared overlay service address or a published routing-mesh port, and whether upstream Host is preserved or rewritten. No stable proxy container IP is needed. CART still requires **one replica** with its persistent SQLite volume: multiple independent worlds behind a load balancer are unsupported. Keep the existing storage placement/affinity suitable for that volume.

PUBLIC_ORIGIN does not grant trust to any proxy, authorize players or restrict TCP reachability. Leave TRUSTED_PROXY_CIDRS empty unless you separately need trustworthy forwarded client addresses. With empty proxy trust, rate/login limits see the TCP peer (possibly the proxy/routing mesh), not each browser IP. If per-client address attribution is needed, narrowly trust only controlled ingress peers and require them to overwrite forwarding headers. Do not trust arbitrary overlay peers or all addresses. Restrict backend access with the existing firewall/private-network policy; do not expose it publicly to work around this issue.

## Generic Nginx TLS termination

Within a TLS server using your certificate, forward ordinary HTTP and upgrades to CART:

```nginx
location / {
    proxy_pass http://cart_backend;
    proxy_http_version 1.1;
    proxy_set_header Host $http_host;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header X-Forwarded-Host $http_host;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header X-Forwarded-For $remote_addr;
}
```

Use `PUBLIC_ORIGIN=https://cart.example.test` in CART and leave TRUSTED_PROXY_CIDRS empty. Forwarded headers are then ignored for origin/cookie decisions. If PUBLIC_ORIGIN is omitted, the existing alternative is explicit TRUSTED_PROXY_CIDRS plus correctly overwritten X-Forwarded-Host and X-Forwarded-Proto from those trusted peers. That mode depends on the peer address CART actually sees and may be inconvenient through Swarm routing mesh; the canonical-origin mode avoids that dependency.

Nginx requires explicit forwarding of hop-by-hop Upgrade/Connection headers: [official WebSocket proxying documentation](https://nginx.org/en/docs/http/websocket.html). NPM's [upstream include](https://github.com/NginxProxyManager/nginx-proxy-manager/blob/develop/docker/rootfs/etc/nginx/conf.d/include/proxy.conf) may rewrite Host to the configured upstream, and its [proxy-host template](https://github.com/NginxProxyManager/nginx-proxy-manager/blob/develop/backend/templates/proxy_host.conf) enables upgrade forwarding through the Websockets Support option. Defaults can differ across NPM versions; fixed PUBLIC_ORIGIN avoids depending on that Host behavior. Fastify's [proxy-trust documentation](https://fastify.dev/docs/latest/Reference/Server/#trustproxy) explains why arbitrary forwarded headers must not be trusted.

## Diagnosing 101 followed by an immediate disconnect

Before this fix, origin validation ran inside the upgraded socket handler. TLS termination with empty/unmatched proxy trust made the backend compare the browser's HTTPS Origin to an HTTP backend origin. Rewritten Host could add a hostname mismatch. The baseline reproduction returned **101**, then **1008 / Same origin required**, with **zero state messages**. A successful upgrade alone did not prove the application admitted the viewer. API Bearer commands use a separate authentication path, explaining why integrations could still work.

After this fix, a bad browser Origin returns **HTTP 403 / CROSS_SITE before upgrade**. Check the container actually receives PUBLIC_ORIGIN, its scheme/hostname/port exactly match the browser URL, the proxy retains Origin and forwards `/ws`, and you are running the rebuilt image. Do not disable origin checking, strip Origin, trust every forwarded header or increase timeouts to conceal an immediate policy rejection.

For an admitted connection, DevTools should show an initial `type: "state"` message containing the course, followed by state updates roughly every 50 ms. The viewer reports Live shared world only after receiving state. Ordinary network failures still retry after about 1.2 seconds. Capacity rejection is 1013; a client sending data on this view-only socket gets 1008; these are separate from origin validation. Persistent updates keep normal proxy idle timeouts from expiring.

## Reproducible verification and limits

```bash
npm run build
npm test
# Requires Playwright Chromium and its OS libraries:
CART_VERIFY_HTTPS_BROWSER=1 node --test test/proxy.test.mjs
# Linux + Docker: real disposable Nginx with TLS and HTTP upstream:
CART_VERIFY_NGINX=1 CART_VERIFY_HTTPS_BROWSER=1 node --test test/proxy.test.mjs
```

Tests generate independent credentials, certificates, in-memory databases, temporary ports and uniquely named proxy containers. They check initial state, sustained updates and command effects, normal closure/reconnection, browser automatic recovery, Secure cookies, origin/CSRF rejection, API authentication and untrusted-header spoofing. The Nginx fixture rewrites Host and omits X-Forwarded-Host in canonical-origin mode, modelling common NPM behavior. It binds only loopback and removes its own container/files.

The reported private deployment was unreachable from the development environment (DNS and backend connectivity unavailable). The failure mechanism was reproduced locally before the fix; the fix is validated with disposable TLS proxies. Actual NPM/physical multi-node Swarm deployment verification remains an operator check. No live deployment, proxy configuration or player data was modified.

## Mobile joins through the proxy

Use the same canonical PUBLIC_ORIGIN for the viewer, admin and `/join`, including any nonstandard public port. Mobile guest cookies follow the same Secure-cookie and origin policy, independently of administrator sessions. No new exposed port or WebSocket endpoint is required: controllers poll compact authenticated state about once per second; the shared viewer retains its existing WSS connection. The QR library is bundled locally. Runtime joining is initially off unless MOBILE_JOIN_ENABLED=true; enable it in the admin Mobile pane. If PUBLIC_ORIGIN is unset, QR generation validates the browser's actual origin, never an application bind address or rewritten backend Host. Loopback/wildcard origins show a warning.
