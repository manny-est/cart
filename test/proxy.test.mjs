import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import https from "node:https";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import WebSocket from "ws";
import { readConfig } from "../src/config.mjs";
import { createApp } from "../src/server.mjs";
import { Store } from "../src/store.mjs";
const credentials = {
  ADMIN_PASSWORD: "proxy-test-admin",
  API_TOKEN: "proxy-test-controller",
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
test("actual TLS reverse proxy supports origin-checked login, Secure cookie, CSRF and WSS", async () => {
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
  const app = await createApp(
    readConfig({ ...credentials, TRUSTED_PROXY_CIDRS: "127.0.0.1" }),
    { store: new Store(":memory:"), loop: false },
  );
  await app.listen({ host: "127.0.0.1", port: 0 });
  const options = (req) => ({
    host: "127.0.0.1",
    port: app.server.address().port,
    path: req.url,
    method: req.method,
    headers: {
      ...req.headers,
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
    upstream.on("error", () => client.destroy());
    upstream.end();
  });
  await new Promise((r) => proxy.listen(0, "127.0.0.1", r));
  const base = "https://127.0.0.1:" + proxy.address().port;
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
  try {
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
    const ws = new WebSocket(base.replace("https:", "wss:") + "/ws", {
      rejectUnauthorized: false,
      origin: base,
    });
    const timeout = setTimeout(() => ws.terminate(), 5000);
    const [message] = await once(ws, "message");
    assert.equal(JSON.parse(message).type, "state");
    ws.close();
    await once(ws, "close");
    clearTimeout(timeout);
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
        await page.getByRole("button", { name: "Resume", exact: true }).click();
        assert.equal(app.game.world.phase, "ACTIVE");
        const viewer = await context.newPage();
        await viewer.goto(base + "/");
        await viewer.waitForFunction(
          () =>
            window.cartView?.().connected &&
            window.cartView().renderer &&
            window.cartView().state,
        );
      } finally {
        await browser.close();
      }
    }
  } finally {
    for (const socket of sockets) socket.destroy();
    await new Promise((r) => proxy.close(r));
    await app.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
