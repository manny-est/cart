import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import WebSocket from "ws";
import { createApp } from "../src/server.mjs";
import { readConfig } from "../src/config.mjs";
import { Store } from "../src/store.mjs";
import { ApiInspector } from "../src/inspector.mjs";
const execute = promisify(execFile);
const env = () => ({
  ADMIN_PASSWORD: randomBytes(24).toString("hex"),
  API_TOKEN: randomBytes(24).toString("hex"),
});
async function fixture(t, overrides = {}, path = ":memory:") {
  const credentials = { ...env(), ...overrides },
    config = readConfig(credentials);
  const app = await createApp(config, { store: new Store(path), loop: false });
  t.after(() => app.close());
  await app.ready();
  const origin = config.publicOrigin ?? "http://localhost:80";
  const login = await app.inject({
    method: "POST",
    url: "/api/v1/admin/login",
    headers: { origin },
    payload: { password: credentials.ADMIN_PASSWORD },
  });
  assert.equal(login.statusCode, 200);
  const cookie = login.headers["set-cookie"].split(";")[0];
  const data = (
    await app.inject({ url: "/api/v1/admin/state", headers: { cookie } })
  ).json();
  const headers = { origin, cookie, "x-csrf-token": data.csrfToken };
  const post = (path, body, custom = headers) =>
    app.inject({
      method: "POST",
      url: "/api/v1/admin/" + path,
      headers: custom,
      payload: body,
    });
  return { app, config, credentials, headers, post };
}

test("banner is public plain text, synchronized, CSRF protected and independent of game resets", async (t) => {
  const { app, credentials, headers, post } = await fixture(t);
  const text =
    'Want to play? Send "cart help". <script>window.evil=true</script>';
  for (const custom of [
    {},
    { cookie: headers.cookie },
    { ...headers, origin: "https://attacker.example.test" },
  ])
    assert.ok(
      [401, 403].includes(
        (await post("banner", { enabled: true, text }, custom)).statusCode,
      ),
    );
  for (const body of [
    { enabled: true, text: " " },
    { enabled: true, text: "x".repeat(501) },
    { enabled: "true", text },
    { enabled: true, text: credentials.API_TOKEN },
    { enabled: true, text, extra: true },
  ])
    assert.equal((await post("banner", body)).statusCode, 400);
  await app.listen({ host: "127.0.0.1", port: 0 });
  const ws = new WebSocket(`ws://127.0.0.1:${app.server.address().port}/ws`);
  t.after(() => ws.terminate());
  const [initial] = await once(ws, "message");
  assert.equal(JSON.parse(initial).state.presentation.banner.enabled, false);
  const update = once(ws, "message");
  assert.equal((await post("banner", { enabled: true, text })).statusCode, 200);
  assert.deepEqual(JSON.parse((await update)[0]).state.presentation.banner, {
    enabled: true,
    text,
  });
  assert.equal(
    (await app.inject("/api/v1/state")).json().presentation.banner.text,
    text,
  );
  await post("actions", { action: "newRun", seed: "banner-independent" });
  assert.equal(
    (await app.inject("/api/v1/state")).json().presentation.banner.text,
    text,
  );
  await post("banner", { enabled: false, text });
  assert.equal(
    (await app.inject("/api/v1/state")).json().presentation.banner.enabled,
    false,
  );
  const closed = once(ws, "close");
  ws.close();
  await closed;
});

test("banner settings survive SQLite replacement without resetting game progress", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "cart-banner-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, "cart.sqlite");
  const first = await fixture(t, {}, path);
  await first.post("banner", { enabled: true, text: "Join the shared game." });
  const runId = first.app.game.world.runId;
  await first.app.close();
  const second = await fixture(t, {}, path);
  assert.equal(second.app.game.world.runId, runId);
  assert.deepEqual(
    (await second.app.inject("/api/v1/state")).json().presentation.banner,
    { enabled: true, text: "Join the shared game." },
  );
});

test("inspector requires session and CSRF, preserves request bodies and only explicitly reveals configured controller token", async (t) => {
  const { app, credentials, headers, post } = await fixture(t, {
    PUBLIC_ORIGIN: "https://cart.example.test:8443",
  });
  assert.equal(
    (await post("api-inspector", { revealToken: true }, {})).statusCode,
    401,
  );
  assert.equal(
    (
      await post(
        "api-inspector",
        { revealToken: true },
        { cookie: headers.cookie },
      )
    ).statusCode,
    403,
  );
  assert.equal(
    (
      await post(
        "api-inspector",
        { revealToken: true },
        { ...headers, origin: "https://evil.example.test" },
      )
    ).statusCode,
    403,
  );
  const body =
    '{\n  "payload": {"command":"honk", "user":"API inspector test"}\n}';
  assert.equal(
    (
      await app.inject({
        method: "POST",
        url: "/api/v1/commands",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${credentials.API_TOKEN}`,
          "x-csrf-token": "private-csrf-value",
          cookie: "private-cookie-value",
        },
        payload: body,
      })
    ).statusCode,
    202,
  );
  await app.inject({
    method: "POST",
    url: "/api/v1/commands",
    headers: {
      "content-type": "application/json",
      authorization: "Bearer invalid-private-token",
    },
    payload:
      '{"password":"other-private-password", "token":"unterminated-private-value',
  });
  const inspect = async (revealToken) => {
    const response = await post("api-inspector", { revealToken });
    assert.equal(response.statusCode, 200);
    assert.match(response.headers["cache-control"], /no-store/);
    return response;
  };
  const escaped = [...credentials.API_TOKEN]
    .map((c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"))
    .join("");
  await app.inject({
    method: "POST",
    url: "/api/v1/commands",
    headers: { "content-type": "application/json" },
    payload:
      '{"user":"' + escaped + '","p\\u0061ssword":"unicode-private-password"}',
  });
  const redacted = await inspect(false);
  assert.ok(!redacted.body.includes(credentials.API_TOKEN));
  assert.ok(!redacted.body.includes(credentials.ADMIN_PASSWORD));
  const row = redacted.json().activity.find((r) => r.status === 202);
  assert.equal(row.body, body);
  assert.equal(row.headers.authorization, "[REDACTED]");
  const revealed = await inspect(true);
  assert.ok(revealed.body.includes(credentials.API_TOKEN));
  for (const value of [
    credentials.ADMIN_PASSWORD,
    "private-csrf-value",
    "private-cookie-value",
    "invalid-private-token",
    "other-private-password",
    "unterminated-private-value",
    "unicode-private-password",
  ])
    assert.ok(
      !revealed.body.includes(value),
      "unrelated credentials must never reveal",
    );
  assert.equal(revealed.json().baseUrl, "https://cart.example.test:8443");
  assert.equal(revealed.json().openapi.servers[0].url, revealed.json().baseUrl);
  assert.ok(
    revealed
      .json()
      .examples.every((r) =>
        r.curl.includes("https://cart.example.test:8443/api/v1/commands"),
      ),
  );
  for (const path of [
    "/api/v1/state",
    "/api/v1/config",
    "/api/v1/openapi.json",
    "/",
    "/admin",
    "/assets/admin.js",
    "/assets/viewer.js",
  ])
    assert.ok(!(await app.inject(path)).body.includes(credentials.API_TOKEN));
  const again = await inspect(false);
  assert.ok(!again.body.includes(credentials.API_TOKEN));
  assert.ok(
    again
      .json()
      .activity.every(
        (r) => !r.path.includes("api-inspector") && !r.path.includes("login"),
      ),
  );
});

test("activity ring stays bounded, expires old requests, masks queries, and omits oversized bodies", async () => {
  const credentials = env(),
    inspector = new ApiInspector(readConfig(credentials));
  for (let i = 0; i < 105; i++) {
    const req = {
      url: `/api/v1/state?api_token=private-query-value&n=${i}`,
      method: "GET",
      headers: {},
    };
    inspector.start(req, false);
    inspector.complete(req, 200);
  }
  assert.equal(inspector.recent(false).length, 100);
  assert.ok(
    !JSON.stringify(inspector.recent(true)).includes("private-query-value"),
  );
  inspector.entries[0].at = Date.now() - 16 * 60000;
  assert.equal(inspector.recent(false).length, 99);
  const req = { url: "/api/v1/commands", method: "POST", headers: {} };
  inspector.start(req, false);
  req.apiActivity.truncated = true;
  req.apiActivity.chunks = [Buffer.from("sensitive fragment")];
  inspector.complete(req, 413);
  assert.equal(inspector.recent(true)[0].body, "[Body omitted: exceeds 8 KiB]");
});

test("instance examples are executable on this HTTP instance including quoted token and GUID mode", async (t) => {
  const { app, credentials } = await fixture(t, {
    API_TOKEN: "private'quoted$" + randomBytes(18).toString("hex"),
    USE_USER_GUID: "true",
  });
  await app.listen({ host: "127.0.0.1", port: 0 });
  const base = `http://127.0.0.1:${app.server.address().port}`;
  const login = await fetch(base + "/api/v1/admin/login", {
    method: "POST",
    headers: { "content-type": "application/json", origin: base },
    body: JSON.stringify({ password: credentials.ADMIN_PASSWORD }),
  });
  const cookie = login.headers.get("set-cookie").split(";")[0];
  const state = await fetch(base + "/api/v1/admin/state", {
    headers: { cookie },
  }).then((r) => r.json());
  const docs = await fetch(base + "/api/v1/admin/api-inspector", {
    method: "POST",
    headers: {
      cookie,
      origin: base,
      "x-csrf-token": state.csrfToken,
      "content-type": "application/json",
    },
    body: JSON.stringify({ revealToken: true }),
  }).then((r) => r.json());
  assert.equal(docs.baseUrl, base);
  const example = docs.examples.find((r) => r.command === "lights");
  assert.ok(example.body.payload.userGuid);
  const { stdout } = await execute("bash", ["-c", example.curl]);
  assert.ok(
    JSON.parse(stdout).id,
    "copied curl authenticates and receives a command receipt",
  );
});

test("roof logo is optional, defaults to bundled MIT graphic, and supports bounded custom raster files", async (t) => {
  const disabled = await fixture(t);
  assert.equal(
    (await disabled.app.inject("/branding/roof-logo")).statusCode,
    404,
  );
  assert.equal(
    (await disabled.app.inject("/api/v1/state")).json().presentation.logo
      .enabled,
    false,
  );
  const enabled = await fixture(t, { LOGO_ENABLED: "true" });
  const logo = await enabled.app.inject("/branding/roof-logo");
  assert.equal(logo.statusCode, 200);
  assert.match(logo.headers["content-type"], /image\/svg/);
  const dir = mkdtempSync(join(tmpdir(), "cart-logo-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, "custom.png");
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aRZkAAAAASUVORK5CYII=",
    "base64",
  );
  writeFileSync(path, png);
  const custom = await fixture(t, { LOGO_ENABLED: "true", LOGO_FILE: path });
  assert.deepEqual(
    (await custom.app.inject("/branding/roof-logo")).rawPayload,
    png,
  );
  writeFileSync(path, "<svg><script>alert(1)</script></svg>");
  const store = new Store(":memory:");
  await assert.rejects(
    createApp(readConfig({ ...env(), LOGO_ENABLED: "true", LOGO_FILE: path }), {
      store,
    }),
    /LOGO_FILE/,
  );
  store.close();
  assert.throws(
    () => readConfig({ ...env(), LOGO_ENABLED: "yes" }),
    /LOGO_ENABLED/,
  );
});
