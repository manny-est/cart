import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import https from "node:https";
import { once } from "node:events";
import { randomBytes } from "node:crypto";
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import WebSocket from "ws";
import { readConfig } from "../src/config.mjs";
import { createApp } from "../src/server.mjs";
import { Store } from "../src/store.mjs";
const credentials = {
  ADMIN_PASSWORD: randomBytes(24).toString("hex"),
  API_TOKEN: randomBytes(24).toString("hex"),
};
test("placeholder credentials and wildcard proxy trust reject at startup", () => {
  for (const value of [
    "replace-with-a-long-random-admin-password",
    "replace-with-your-controller-token",
    "changeme",
    "your-secret",
    "example-password",
    "password",
  ])
    assert.throws(
      () => readConfig({ ...credentials, ADMIN_PASSWORD: value }),
      /placeholder/,
    );
  for (const value of [
    "true",
    "*",
    "0.0.0.0/0",
    "::/0",
    "invalid",
    "127.0.0.1/33",
  ])
    assert.throws(
      () => readConfig({ ...credentials, TRUSTED_PROXY_CIDRS: value }),
      /TRUSTED_PROXY/,
    );
  assert.deepEqual(readConfig(credentials).trustedProxyCidrs, []);
  assert.deepEqual(
    readConfig({ ...credentials, TRUSTED_PROXY_CIDRS: "127.0.0.1,::1/128" })
      .trustedProxyCidrs,
    ["127.0.0.1", "::1/128"],
  );
});
test("untrusted forwarded headers cannot spoof HTTPS, host or origin", async (t) => {
  const app = await createApp(
    readConfig({ ...credentials, TRUSTED_PROXY_CIDRS: "127.0.0.1" }),
    { store: new Store(":memory:"), loop: false },
  );
  t.after(() => app.close());
  const headers = {
    host: "backend.example.test",
    "x-forwarded-host": "cart.example.test",
    "x-forwarded-proto": "https",
    origin: "https://cart.example.test",
  };
  const rejected = await app.inject({
    method: "POST",
    url: "/api/v1/admin/login",
    remoteAddress: "198.51.100.10",
    headers,
    payload: { password: credentials.ADMIN_PASSWORD },
  });
  assert.equal(rejected.statusCode, 403);
  const direct = await app.inject({
    method: "POST",
    url: "/api/v1/admin/login",
    remoteAddress: "198.51.100.10",
    headers: { ...headers, origin: "http://backend.example.test" },
    payload: { password: credentials.ADMIN_PASSWORD },
  });
  assert.equal(direct.statusCode, 200);
  assert.ok(!direct.headers["set-cookie"].includes("; Secure"));
  const trusted = await app.inject({
    method: "POST",
    url: "/api/v1/admin/login",
    remoteAddress: "127.0.0.1",
    headers,
    payload: { password: credentials.ADMIN_PASSWORD },
  });
  assert.equal(trusted.statusCode, 200);
  assert.ok(trusted.headers["set-cookie"].includes("; Secure"));
});
async function proxyFixture(t, { canonical = false, trust = true } = {}) {
  const directory = mkdtempSync(join(tmpdir(), "cart-proxy-"));
  execFileSync(
    "openssl",
    [
      "req",
      "-x509",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-keyout",
      join(directory, "key.pem"),
      "-out",
      join(directory, "cert.pem"),
      "-days",
      "1",
      "-subj",
      "/CN=localhost",
      "-addext",
      "subjectAltName=DNS:localhost,IP:127.0.0.1",
    ],
    { stdio: "ignore" },
  );
  let app;
  const options = (req) => ({
    host: "127.0.0.1",
    port: app.server.address().port,
    path: req.url,
    method: req.method,
    headers: {
      ...req.headers,
      // Model proxies which rewrite Host to an upstream address (including NPM).
      host: "backend.example.test:3000",
      "x-forwarded-host": req.headers.host,
      "x-forwarded-proto": "https",
      "x-forwarded-for": req.socket.remoteAddress,
    },
  });
  const proxy = https.createServer(
    {
      key: readFileSync(join(directory, "key.pem")),
      cert: readFileSync(join(directory, "cert.pem")),
    },
    (req, res) => {
      const upstream = http.request(options(req), (response) => {
        res.writeHead(response.statusCode, response.headers);
        response.pipe(res);
      });
      upstream.on("error", () => res.destroy());
      req.pipe(upstream);
    },
  );
  const sockets = new Set();
  proxy.on("connection", (s) => {
    sockets.add(s);
    s.on("close", () => sockets.delete(s));
  });
  proxy.on("upgrade", (req, client, head) => {
    const upstream = http.request(options(req));
    upstream.on("upgrade", (response, server, serverHead) => {
      let headers = `HTTP/1.1 ${response.statusCode} ${response.statusMessage}\r\n`;
      for (let i = 0; i < response.rawHeaders.length; i += 2)
        headers += `${response.rawHeaders[i]}: ${response.rawHeaders[i + 1]}\r\n`;
      client.write(headers + "\r\n");
      if (serverHead.length) client.write(serverHead);
      if (head.length) server.write(head);
      server.pipe(client);
      client.pipe(server);
      client.on("close", () => server.destroy());
      server.on("error", () => client.destroy());
    });
    upstream.on("response", (response) => {
      client.write(
        `HTTP/1.1 ${response.statusCode} Rejected\r\nConnection: close\r\n\r\n`,
      );
      response.pipe(client);
    });
    upstream.on("error", () => client.destroy());
    upstream.end();
  });
  await new Promise((r) => proxy.listen(0, "127.0.0.1", r));
  const base = "https://127.0.0.1:" + proxy.address().port;
  app = await createApp(
    readConfig({
      ...credentials,
      TRUSTED_PROXY_CIDRS: trust ? "127.0.0.1" : "",
      ...(canonical ? { PUBLIC_ORIGIN: base } : {}),
    }),
    { store: new Store(":memory:") },
  );
  await app.listen({ host: "127.0.0.1", port: 0 });
  let nginxName;
  let nodeProxyOpen = true;
  t.after(async () => {
    if (nginxName)
      execFileSync("docker", ["rm", "-f", nginxName], { stdio: "ignore" });
    for (const socket of sockets) socket.destroy();
    if (nodeProxyOpen) await new Promise((r) => proxy.close(r));
    await app.close();
    rmSync(directory, { recursive: true, force: true });
  });
  if (process.env.CART_VERIFY_NGINX === "1") {
    const port = proxy.address().port;
    await new Promise((r) => proxy.close(r));
    nodeProxyOpen = false;
    nginxName = "cart-proxy-test-" + randomBytes(6).toString("hex");
    writeFileSync(
      join(directory, "nginx.conf"),
      `
      pid /tmp/nginx.pid;
      error_log /dev/stderr warn;
      events {}
      http {
        access_log off;
        client_body_temp_path /tmp/client;
        proxy_temp_path /tmp/proxy;
        fastcgi_temp_path /tmp/fastcgi;
        uwsgi_temp_path /tmp/uwsgi;
        scgi_temp_path /tmp/scgi;
        server {
          listen 127.0.0.1:${port} ssl;
          ssl_certificate /fixture/cert.pem;
          ssl_certificate_key /fixture/key.pem;
          location / {
            proxy_pass http://127.0.0.1:${app.server.address().port};
            proxy_http_version 1.1;
            proxy_set_header Host backend.example.test:3000;
            ${canonical ? "" : "proxy_set_header X-Forwarded-Host $http_host;"}
            proxy_set_header X-Forwarded-Proto $scheme;
            proxy_set_header X-Forwarded-For $remote_addr;
            proxy_set_header Upgrade $http_upgrade;
            proxy_set_header Connection "upgrade";
          }
        }
      }
    `,
    );
    execFileSync(
      "docker",
      [
        "run",
        "-d",
        "--name",
        nginxName,
        "--network",
        "host",
        "--read-only",
        "--cap-drop",
        "ALL",
        "--security-opt",
        "no-new-privileges:true",
        "--tmpfs",
        "/tmp",
        "--user",
        `${process.getuid()}:${process.getgid()}`,
        "-v",
        `${directory}:/fixture:ro`,
        "--entrypoint",
        "nginx",
        "nginx@sha256:8eb04fe3b385090e9aa02961f77398ad09b6bf33ab07f6669a5bb7acce22c0d3",
        "-c",
        "/fixture/nginx.conf",
        "-g",
        "daemon off;",
      ],
      { stdio: "pipe" },
    );
    let ready = false;
    for (let i = 0; i < 100; i++) {
      try {
        ready = (await request("/readyz")).status === 200;
      } catch {}
      if (ready) break;
      await new Promise((r) => setTimeout(r, 50));
    }
    assert.ok(
      ready,
      "disposable Nginx proxy started: " +
        (!ready
          ? execFileSync(
              "docker",
              ["inspect", "--format", "{{json .State}}", nginxName],
              { encoding: "utf8" },
            )
          : ""),
    );
  }
  function request(path, body, headers = {}) {
    return new Promise((resolve, reject) => {
      const req = https.request(
        base + path,
        {
          rejectUnauthorized: false,
          agent: false,
          method: body ? "POST" : "GET",
          headers: {
            ...(body ? { "Content-Type": "application/json" } : {}),
            ...headers,
          },
        },
        (res) => {
          let text = "";
          res.on("data", (chunk) => (text += chunk));
          res.on("end", () =>
            resolve({
              status: res.statusCode,
              headers: res.headers,
              body: JSON.parse(text),
            }),
          );
        },
      );
      req.on("error", reject);
      if (body) req.write(JSON.stringify(body));
      req.end();
    });
  }
  return {
    app,
    base,
    request,
    disconnect() {
      if (nginxName)
        execFileSync("docker", ["restart", nginxName], { stdio: "pipe" });
      else for (const socket of sockets) socket.destroy();
    },
  };
}

for (const canonical of [false, true])
  test(
    canonical
      ? "canonical origin supports HTTPS proxy, rewritten Host and untrusted forwarding peer"
      : "trusted TLS proxy supports origin-checked login, Secure cookies, CSRF and WSS",
    { timeout: 60000 },
    async (t) => {
      const { app, base, request, disconnect } = await proxyFixture(t, {
        canonical,
        trust: !canonical,
      });
      const login = await request(
        "/api/v1/admin/login",
        { password: credentials.ADMIN_PASSWORD },
        { origin: base },
      );
      assert.equal(login.status, 200);
      assert.ok(login.headers["set-cookie"][0].includes("; Secure"));
      const cookie = login.headers["set-cookie"][0].split(";")[0];
      const state = await request("/api/v1/admin/state", null, { cookie });
      assert.equal(state.status, 200);
      assert.equal(
        (
          await request(
            "/api/v1/admin/actions",
            { action: "pause" },
            { cookie, origin: base, "X-CSRF-Token": state.body.csrfToken },
          )
        ).status,
        200,
      );
      assert.equal(
        (
          await request(
            "/api/v1/admin/actions",
            { action: "resume" },
            {
              cookie,
              origin: "https://other.example.test",
              "X-CSRF-Token": state.body.csrfToken,
            },
          )
        ).status,
        403,
      );
      assert.equal(
        (
          await request(
            "/api/v1/admin/actions",
            { action: "resume" },
            {
              cookie,
              origin: base,
              "X-CSRF-Token": state.body.csrfToken,
            },
          )
        ).status,
        200,
      );
      const adminHeaders = {
        cookie,
        origin: base,
        "X-CSRF-Token": state.body.csrfToken,
      };
      assert.equal(
        (await request("/api/v1/admin/mobile", { enabled: true }, adminHeaders))
          .status,
        200,
      );
      const challenge = await request("/api/v1/mobile/session");
      assert.ok(challenge.headers["set-cookie"][0].includes("; Secure"));
      const phoneJoin = await request(
        "/api/v1/mobile/join",
        { name: "TLS guest" },
        {
          cookie: challenge.headers["set-cookie"][0].split(";")[0],
          origin: base,
          "X-CSRF-Token": challenge.body.csrfToken,
        },
      );
      assert.equal(phoneJoin.status, 200);
      const guestCookie = phoneJoin.headers["set-cookie"].find((x) =>
        x.startsWith("cart_guest="),
      );
      assert.ok(guestCookie.includes("; Secure"));
      const guestHeaders = {
        cookie: guestCookie.split(";")[0],
        origin: base,
        "X-CSRF-Token": phoneJoin.body.csrfToken,
      };
      const guestCommand = {
        requestId: "proxy-mobile",
        payload: { command: "honk" },
      };
      assert.equal(
        (
          await request("/api/v1/mobile/commands", guestCommand, {
            ...guestHeaders,
            origin: "https://other.example.test",
          })
        ).status,
        403,
      );
      assert.equal(
        (await request("/api/v1/mobile/commands", guestCommand, guestHeaders))
          .status,
        202,
      );
      assert.equal(
        (await request("/api/v1/admin/state", null, guestHeaders)).status,
        401,
      );
      const ws = new WebSocket(base.replace("https:", "wss:") + "/ws", {
        rejectUnauthorized: false,
        origin: base,
      });
      await verifyStream(t, ws, app, async () => {
        assert.equal(
          (
            await request("/api/v1/commands", {
              payload: {
                command: "lights",
                user: "Proxy regression",
                enabled: true,
              },
            })
          ).status,
          401,
        );
        assert.equal(
          (
            await request(
              "/api/v1/commands",
              {
                payload: {
                  command: "lights",
                  user: "Proxy regression",
                  enabled: true,
                },
              },
              { authorization: `Bearer ${credentials.API_TOKEN}` },
            )
          ).status,
          202,
        );
      });
      // A normal close must release the viewer slot and permit a fresh initial state.
      await verifyStream(
        t,
        new WebSocket(base.replace("https:", "wss:") + "/ws", {
          rejectUnauthorized: false,
          origin: base,
        }),
        app,
      );
      assert.equal(
        (
          await request(
            "/api/v1/admin/login",
            {
              password: credentials.ADMIN_PASSWORD,
            },
            { origin: "https://attacker.example.test" },
          )
        ).status,
        403,
      );
      await rejectedSocket(t, base.replace("https:", "wss:") + "/ws", {
        rejectUnauthorized: false,
        origin: "https://attacker.example.test",
        headers: {
          "X-Forwarded-Host": "attacker.example.test",
          "X-Forwarded-Proto": "https",
        },
      });
      if (process.env.CART_VERIFY_HTTPS_BROWSER === "1") {
        const { chromium } = await import("playwright");
        const browser = await chromium.launch({
          headless: true,
          args: ["--no-sandbox", "--enable-unsafe-swiftshader"],
        });
        try {
          const context = await browser.newContext({ ignoreHTTPSErrors: true });
          const page = await context.newPage();
          await page.goto(base + "/admin");
          await page.locator("#password").fill(credentials.ADMIN_PASSWORD);
          await page
            .getByRole("button", { name: "Sign in", exact: true })
            .click();
          await page.locator("#dashboard").waitFor({ state: "visible" });
          assert.ok(
            (await context.cookies()).find(
              (cookie) => cookie.name === "cart_session",
            )?.secure,
          );
          await page
            .getByRole("button", { name: "Pause", exact: true })
            .click();
          await page
            .getByRole("button", { name: "Resume", exact: true })
            .click();
          assert.equal(app.game.world.phase, "ACTIVE");
          const phoneContext = await browser.newContext({
            ignoreHTTPSErrors: true,
            viewport: { width: 390, height: 844 },
            isMobile: true,
            hasTouch: true,
          });
          const phone = await phoneContext.newPage();
          await phone.goto(base + "/join");
          await phone.locator("#guest-name").fill("TLS browser");
          await phone
            .getByRole("button", { name: "Join game", exact: true })
            .click();
          await phone
            .getByRole("heading", { name: "Ready to drive", exact: true })
            .waitFor();
          const guestSession = (await phoneContext.cookies()).find(
            (c) => c.name === "cart_guest",
          );
          assert.ok(
            guestSession?.secure &&
              guestSession.httpOnly &&
              guestSession.sameSite === "Strict",
          );
          assert.ok(
            !(await phoneContext.cookies()).some(
              (c) => c.name === "cart_session",
            ),
          );
          await phone
            .getByRole("button", { name: "Honk", exact: true })
            .click();
          await phone
            .locator("#guest-outcome")
            .filter({ hasText: "honk:" })
            .waitFor();
          await phoneContext.close();
          const viewer = await context.newPage();
          await viewer.goto(base + "/");
          await viewer.waitForFunction(
            () =>
              window.cartView?.().connected &&
              window.cartView().renderer &&
              window.cartView().state?.course?.platforms?.length > 0,
          );
          const frame = await viewer.evaluate(
            () => window.cartView().state.serverTime,
          );
          await viewer.waitForFunction(
            (before) => window.cartView().state.serverTime > before,
            frame,
          );
          // Simulate a real network interruption, then verify automatic WSS recovery.
          const fresh = viewer.waitForEvent("websocket");
          disconnect();
          await viewer.waitForFunction(() => !window.cartView().connected);
          await fresh;
          await viewer.waitForFunction(() => window.cartView().connected);
          assert.equal(
            await viewer.locator("#connection").textContent(),
            "Live shared world",
          );
          if (process.env.CART_PROXY_TEST_OUTPUT) {
            mkdirSync(process.env.CART_PROXY_TEST_OUTPUT, { recursive: true });
            await viewer.bringToFront();
            await viewer.screenshot({
              path: join(
                process.env.CART_PROXY_TEST_OUTPUT,
                canonical ? "proxy-canonical.png" : "proxy-trusted.png",
              ),
            });
          }
        } finally {
          await browser.close();
        }
      }
    },
  );

async function verifyStream(t, ws, app, command) {
  t.after(() => ws.terminate());
  const frames = [];
  ws.on("message", (data) => {
    const frame = JSON.parse(data);
    if (frame.type === "state") frames.push(frame.state);
  });
  const timeout = setTimeout(() => ws.terminate(), 5000);
  try {
    await once(ws, "open");
    if (command) await command();
    await new Promise((r) => setTimeout(r, 250));
    assert.equal(
      ws.readyState,
      WebSocket.OPEN,
      "connection survives its handshake",
    );
    assert.ok(
      frames.length >= 4,
      "initial state and periodic updates delivered",
    );
    assert.ok(frames[0].course.platforms.length > 0);
    assert.ok(frames.at(-1).serverTime > frames[0].serverTime);
    if (command) assert.equal(frames.at(-1).lights, true);
    const closed = once(ws, "close");
    ws.close(1000, "Normal test closure");
    assert.equal((await closed)[0], 1000);
    assert.equal(app.game.ready, true);
  } finally {
    clearTimeout(timeout);
  }
}

async function rejectedSocket(t, url, options) {
  const ws = new WebSocket(url, options);
  t.after(() => ws.terminate());
  const timeout = setTimeout(() => ws.terminate(), 5000);
  try {
    const [req, response] = await once(ws, "unexpected-response");
    assert.equal(
      response.statusCode,
      403,
      "origin rejects before a misleading 101",
    );
    response.resume();
    req.destroy();
  } finally {
    // Destroying a rejected handshake emits an expected client error.
    ws.on("error", () => {});
    clearTimeout(timeout);
  }
}

test("canonical origin configuration is explicit and narrowly validated", () => {
  for (const value of [
    "*",
    "null",
    "true",
    "ftp://cart.example.test",
    "https://*.example.test",
    "https://user:pass@cart.example.test",
    "https://cart.example.test/game",
    "https://cart.example.test?x=1",
    "https://cart.example.test#fragment",
    "https://cart.example.test,https://other.example.test",
  ])
    assert.throws(
      () => readConfig({ ...credentials, PUBLIC_ORIGIN: value }),
      /PUBLIC_ORIGIN/,
    );
  assert.equal(
    readConfig({
      ...credentials,
      PUBLIC_ORIGIN: " https://CART.example.test:443/ ",
    }).publicOrigin,
    "https://cart.example.test",
  );
});

test("canonical origin cannot be overridden by spoofed forwarding, Host or browser metadata", async (t) => {
  const base = "https://cart.example.test:8443";
  const app = await createApp(
    readConfig({ ...credentials, PUBLIC_ORIGIN: base }),
    {
      store: new Store(":memory:"),
      loop: false,
    },
  );
  t.after(() => app.close());
  const headers = {
    host: "backend.example.test",
    "x-forwarded-proto": "http",
    "x-forwarded-host": "attacker.example.test",
  };
  for (const origin of [
    "http://cart.example.test:8443",
    "https://cart.example.test",
    "https://attacker.example.test",
    "null",
  ])
    assert.equal(
      (
        await app.inject({
          method: "POST",
          url: "/api/v1/admin/login",
          headers: { ...headers, origin },
          payload: { password: credentials.ADMIN_PASSWORD },
        })
      ).statusCode,
      403,
    );
  assert.equal(
    (
      await app.inject({
        method: "POST",
        url: "/api/v1/admin/login",
        headers: { ...headers, origin: base, "sec-fetch-site": "cross-site" },
        payload: { password: credentials.ADMIN_PASSWORD },
      })
    ).statusCode,
    403,
  );
  const login = await app.inject({
    method: "POST",
    url: "/api/v1/admin/login",
    headers: { ...headers, origin: base },
    payload: { password: credentials.ADMIN_PASSWORD },
  });
  assert.equal(login.statusCode, 200);
  assert.ok(login.headers["set-cookie"].includes("; Secure"));
});

test(
  "direct HTTP streams and reconnects; untrusted forwarding cannot authorize a foreign origin",
  { timeout: 10000 },
  async (t) => {
    const app = await createApp(readConfig(credentials), {
      store: new Store(":memory:"),
    });
    t.after(() => app.close());
    await app.listen({ host: "127.0.0.1", port: 0 });
    const base = `http://127.0.0.1:${app.server.address().port}`;
    const url = base.replace("http:", "ws:") + "/ws";
    for (let i = 0; i < 2; i++)
      await verifyStream(t, new WebSocket(url, { origin: base }), app);
    await rejectedSocket(t, url, {
      origin: "https://attacker.example.test",
      headers: {
        "X-Forwarded-Proto": "https",
        "X-Forwarded-Host": "attacker.example.test",
      },
    });
  },
);

test(
  "TLS termination without either origin configuration reproduces the mismatch",
  { timeout: 10000 },
  async (t) => {
    const { base, request } = await proxyFixture(t, { trust: false });
    assert.equal(
      (
        await request(
          "/api/v1/admin/login",
          { password: credentials.ADMIN_PASSWORD },
          { origin: base },
        )
      ).status,
      403,
    );
    await rejectedSocket(t, base.replace("https:", "wss:") + "/ws", {
      origin: base,
      rejectUnauthorized: false,
    });
  },
);

test(
  "transient WebSocket backpressure skips stale snapshots and recovers current state without disconnecting",
  { timeout: 10000 },
  async (t) => {
    const app = await createApp(readConfig(credentials), {
      store: new Store(":memory:"),
    });
    let ws;
    t.after(async () => {
      ws?.terminate();
      await app.close();
    });
    await app.listen({ host: "127.0.0.1", port: 0 });
    ws = new WebSocket(`ws://127.0.0.1:${app.server.address().port}/ws`);
    const closes = [];
    ws.on("close", (code, reason) =>
      closes.push({ code, reason: reason.toString() }),
    );
    await once(ws, "message");
    const peer = [...app.websocketServer.clients][0];
    let congested = true;
    Object.defineProperty(peer, "bufferedAmount", {
      get: () => (congested ? 300000 : 0),
    });
    const result = await app.inject({
      method: "POST",
      url: "/api/v1/commands",
      headers: {
        authorization: `Bearer ${credentials.API_TOKEN}`,
      },
      payload: {
        payload: {
          command: "lights",
          enabled: true,
          user: "Backpressure tester",
        },
      },
    });
    assert.equal(result.statusCode, 202);
    await new Promise((resolve) => setTimeout(resolve, 200));
    assert.equal(ws.readyState, WebSocket.OPEN, JSON.stringify(closes));
    congested = false;
    const [message] = await once(ws, "message");
    const frame = JSON.parse(message);
    assert.equal(frame.type, "state");
    assert.equal(frame.state.lights, true);
    assert.ok(frame.state.feed.some((r) => r.user === "Backpressure tester"));
    const closed = once(ws, "close");
    ws.close(1000);
    await closed;
  },
);

test(
  "a persistently stalled viewer is reclaimed even below the byte cap",
  { timeout: 3000 },
  async (t) => {
    let now = Date.now();
    t.mock.method(Date, "now", () => now);
    const app = await createApp(readConfig(credentials), {
      store: new Store(":memory:"),
    });
    let ws;
    t.after(async () => {
      ws?.terminate();
      await app.close();
    });
    await app.listen({ host: "127.0.0.1", port: 0 });
    ws = new WebSocket(`ws://127.0.0.1:${app.server.address().port}/ws`);
    await once(ws, "message");
    const peer = [...app.websocketServer.clients][0];
    Object.defineProperty(peer, "bufferedAmount", { get: () => 128000 });
    await new Promise((resolve) => setTimeout(resolve, 100));
    const closed = once(ws, "close");
    now += 16000;
    const [code, reason] = await closed;
    assert.equal(code, 1013);
    assert.equal(reason.toString(), "Slow viewer");
  },
);
