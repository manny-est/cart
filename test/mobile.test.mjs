import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createApp } from "../src/server.mjs";
import { readConfig } from "../src/config.mjs";
import { Store } from "../src/store.mjs";
import { joinDestination } from "../src/join-qr.mjs";
const secrets = {
  ADMIN_PASSWORD: randomBytes(24).toString("hex"),
  API_TOKEN: randomBytes(24).toString("hex"),
};
async function fixture(t, extra = {}, path = ":memory:") {
  let time = 100000,
    wall = 100000;
  const app = await createApp(
    { ...readConfig(secrets), mobileEnabled: true, ...extra },
    {
      store: new Store(path),
      loop: false,
      clock: () => time,
      mobileClock: () => wall,
    },
  );
  await app.ready();
  t.after(() => app.close());
  return {
    app,
    advance: (ms) => {
      time += ms;
      wall += ms;
    },
    tick: (n = 1) => {
      for (let i = 0; i < n; i++) {
        time += 1000 / 60;
        wall += 1000 / 60;
        app.game.step();
      }
    },
    config: extra,
  };
}
function cookies(r) {
  return (
    Array.isArray(r.headers["set-cookie"])
      ? r.headers["set-cookie"]
      : [r.headers["set-cookie"]]
  )
    .filter(Boolean)
    .map((x) => x.split(";")[0]);
}
async function guest(app, name) {
  const b = await app.inject({ url: "/api/v1/mobile/session" });
  assert.equal(b.headers["cache-control"], "no-store");
  const cookie = cookies(b).find((x) => x.startsWith("cart_join="));
  const r = await app.inject({
    method: "POST",
    url: "/api/v1/mobile/join",
    headers: { cookie, "x-csrf-token": b.json().csrfToken },
    payload: { name },
  });
  if (r.statusCode !== 200) return { r };
  return {
    r,
    headers: {
      cookie: cookies(r).find((x) => x.startsWith("cart_guest=")),
      "x-csrf-token": r.json().csrfToken,
    },
  };
}
async function admin(app) {
  const l = await app.inject({
    method: "POST",
    url: "/api/v1/admin/login",
    payload: { password: secrets.ADMIN_PASSWORD },
  });
  const cookie = cookies(l)[0];
  const s = await app.inject({
    url: "/api/v1/admin/state",
    headers: { cookie },
  });
  return { cookie, "x-csrf-token": s.json().csrfToken };
}
function press(app, g, command = "honk", extra = {}, rest = {}) {
  return app.inject({
    method: "POST",
    url: "/api/v1/mobile/commands",
    headers: g.headers,
    payload: {
      requestId: randomBytes(8).toString("hex"),
      payload: { command, ...extra },
      ...rest,
    },
  });
}
const state = (app, g) =>
  app.inject({ url: "/api/v1/mobile/state", headers: g.headers });
const post = (app, path, headers, payload) =>
  app.inject({ method: "POST", url: "/api/v1/" + path, headers, payload });

test("mobile configuration validates bounds and existing disabled installation stays normal", async (t) => {
  assert.equal(readConfig(secrets).mobileEnabled, false);
  for (const env of [
    { MOBILE_JOIN_ENABLED: "yes" },
    { MOBILE_MAX_PLAYERS: "0" },
    { MOBILE_MAX_PLAYERS: "1.5" },
    { MOBILE_MAX_PLAYERS: "101" },
    { MOBILE_SESSION_HOURS: "0" },
    { MOBILE_SESSION_HOURS: "0.00001" },
    { MOBILE_SESSION_HOURS: "NaN" },
    { MOBILE_SESSION_HOURS: "169" },
  ])
    assert.throws(() => readConfig({ ...secrets, ...env }), /MOBILE/);
  const { app } = await fixture(t, { mobileEnabled: false });
  assert.equal(
    (await app.inject({ url: "/api/v1/state" })).json().mobile.enabled,
    false,
  );
  assert.equal(
    (await post(app, "mobile/join", {}, { name: "Alex" })).statusCode,
    403,
  );
  assert.equal(
    (
      await post(
        app,
        "commands",
        { authorization: "Bearer " + secrets.API_TOKEN },
        { payload: { command: "honk", user: "API" } },
      )
    ).statusCode,
    202,
  );
  const a = await admin(app);
  assert.equal(
    (await post(app, "admin/mobile", a, { enabled: true })).statusCode,
    200,
  );
  assert.equal((await guest(app, "Alex")).r.statusCode, 200);
});

test("registration validates names, protects CSRF, binds identity and atomically reserves normalized names", async (t) => {
  const { app } = await fixture(t);
  assert.equal(
    (await post(app, "mobile/join", {}, { name: "Alex" })).statusCode,
    403,
  );
  for (const name of [
    "",
    " ".repeat(3),
    "Admin test driver",
    "Ａｄｍｉｎ",
    "Administrator",
    "x\u0000y",
    "x\u0085y",
    "\ud800",
    "x".repeat(49),
  ]) {
    const g = await guest(app, name);
    assert.ok([400, 409].includes(g.r.statusCode), JSON.stringify(name));
  }
  const two = await Promise.all([guest(app, " Alex "), guest(app, "ＡＬＥＸ")]);
  assert.deepEqual(two.map((x) => x.r.statusCode).sort(), [200, 409]);
  const g = two.find((x) => x.headers);
  assert.equal((await state(app, g)).json().name, "Alex");
  assert.equal(
    (await press(app, g, "honk", { user: "Imposter" })).statusCode,
    400,
  );
  assert.equal(
    (
      await press(app, g, "honk", {
        userGuid: "550e8400-e29b-41d4-a716-446655440000",
      })
    ).statusCode,
    400,
  );
  assert.equal(
    (
      await post(
        app,
        "mobile/commands",
        { cookie: g.headers.cookie },
        { requestId: "bad", payload: { command: "honk" } },
      )
    ).statusCode,
    403,
  );
  assert.equal(
    (
      await post(
        app,
        "mobile/leave",
        { ...g.headers, origin: "https://evil.example" },
        {},
      )
    ).statusCode,
    403,
  );
  assert.equal(
    (await post(app, "admin/mobile", g.headers, { enabled: false })).statusCode,
    401,
  );
  assert.equal(
    (
      await post(app, "commands", g.headers, {
        payload: { command: "honk", user: "Alex" },
      })
    ).statusCode,
    401,
  );
  const cmd = await press(app, g);
  assert.equal(cmd.statusCode, 202);
  assert.equal(app.game.feed.at(-1).user, "Alex");
  const result = (await state(app, g)).json();
  assert.ok(Buffer.byteLength(JSON.stringify(result)) < 2000);
  assert.ok(!("course" in result));
  assert.ok(!("feed" in result));
  assert.ok(!("userGuid" in result));
  await post(
    app,
    "commands",
    {},
    {
      requestId: g.headers["x-csrf-token"],
      payload: { command: "honk", user: "No credentials" },
    },
  );
  await post(
    app,
    "commands",
    {},
    {
      requestId: g.headers.cookie.split("=")[1],
      payload: { command: "honk", user: "No credentials" },
    },
  );
  assert.equal(
    (
      await post(app, "admin/banner", await admin(app), {
        enabled: true,
        text: "Do not publish " + g.headers["x-csrf-token"],
      })
    ).statusCode,
    400,
  );
  const inspector = await post(app, "admin/api-inspector", await admin(app), {
    revealToken: true,
  });
  for (const secret of [
    g.headers.cookie.split("=")[1],
    g.headers["x-csrf-token"],
  ])
    assert.ok(!inspector.body.includes(secret));
  assert.ok(
    !inspector
      .json()
      .activity.some((r) => r.path.startsWith("/api/v1/mobile/")),
  );
  const activeCookie = cookies(g.r).find((x) => x.startsWith("cart_guest="));
  assert.ok(activeCookie);
  assert.match(
    g.r.headers["set-cookie"].join(";"),
    /HttpOnly; SameSite=Strict; Max-Age=28800/,
  );
});

for (const useUserGuid of [false, true])
  test(`shared admission/cooldowns/retries/rejoin and new game in ${useUserGuid ? "GUID" : "name"} mode`, async (t) => {
    const { app, advance, tick } = await fixture(t, { useUserGuid });
    const g = await guest(app, "Alex"),
      h = await guest(app, "Jordan");
    const concurrent = await Promise.all([
      press(app, g, "forward", { distance: 5 }),
      press(app, g, "lights"),
    ]);
    assert.deepEqual(concurrent.map((r) => r.statusCode).sort(), [202, 429]);
    const admitted = concurrent.find((r) => r.statusCode === 202),
      rejected = concurrent.find((r) => r.statusCode === 429);
    assert.equal(rejected.headers["retry-after"], "5");
    assert.equal(rejected.json().retryAfterMs, 5000);
    assert.equal((await press(app, h)).statusCode, 202);
    assert.ok((await state(app, g)).json().nextAllowedAt > 100000);
    assert.equal(
      (
        await app.inject({ url: "/api/v1/mobile/session", headers: g.headers })
      ).json().joined,
      true,
    );
    assert.equal((await press(app, g)).statusCode, 429);
    const identity = app.game.playerList().find((p) => p.name === "Alex");
    assert.equal(identity.mode, useUserGuid ? "guid" : "name");
    if (useUserGuid) assert.match(identity.guid, /^[a-f0-9-]{36}$/);
    advance(5001);
    tick(80);
    const fixed = {
      requestId: "lost-response",
      payload: { command: "forward", distance: 5 },
    };
    const first = await post(app, "mobile/commands", g.headers, fixed);
    assert.equal(first.statusCode, 202);
    const retry = await post(app, "mobile/commands", g.headers, fixed);
    assert.equal(retry.statusCode, 202);
    assert.equal(first.json().id, retry.json().id);
    assert.equal(
      (
        await post(app, "mobile/commands", g.headers, {
          ...fixed,
          payload: { command: "reverse" },
        })
      ).statusCode,
      409,
    );
    assert.equal(
      (await post(app, "mobile/leave", g.headers, {})).statusCode,
      200,
    );
    const again = await guest(app, "alex");
    assert.equal(again.r.statusCode, 200);
    assert.equal((await press(app, again)).statusCode, 429);
    assert.equal(
      app.game.playerList().find((p) => p.name === "Alex").key,
      identity.key,
    );
    const a = await admin(app);
    await post(app, "admin/actions", a, {
      action: "newRun",
      seed: "mobile-reset",
    });
    assert.equal(
      (
        await app.inject({
          url: "/api/v1/mobile/session",
          headers: again.headers,
        })
      ).json().joined,
      true,
    );
    assert.equal((await state(app, again)).json().acceptedCount, 0);
    assert.equal((await press(app, again)).statusCode, 202);
  });

test("all controls, zero cooldown, stale context and API coexistence share the same engine", async (t) => {
  const { app, tick } = await fixture(t, { cooldownMs: 0 });
  const g = await guest(app, "Phone");
  for (const [command, params] of [
    ["forward", { distance: 5 }],
    ["reverse", { distance: 5 }],
    ["steerLeft", { angleDeg: 5 }],
    ["steerRight", { angleDeg: 10 }],
    ["steerCenter", {}],
    ["honk", {}],
    ["lights", {}],
    ["stop", {}],
  ]) {
    const r = await press(app, g, command, params);
    assert.equal(r.statusCode, 202, command);
    tick(80);
    assert.ok(
      ["completed", "suppressed"].includes(
        app.game.results.get(r.json().id).status,
      ),
      command,
    );
  }
  assert.equal(
    (await press(app, g, "forward", {}, { expectedAttemptId: "old" }))
      .statusCode,
    409,
  );
  assert.equal(
    (
      await post(
        app,
        "commands",
        { authorization: "Bearer " + secrets.API_TOKEN },
        { payload: { command: "honk", user: "API" } },
      )
    ).statusCode,
    202,
  );
  assert.equal(
    app.game.playerList().find((p) => p.name === "Phone").acceptedCount,
    8,
  );
  assert.equal(
    (await press(app, g, "forward", { distance: 21 })).statusCode,
    400,
  );
  assert.equal((await press(app, g, "warp")).statusCode, 400);
});

test("capacity, expiry, kick and disable revoke only unstarted guest work; active/API commands survive", async (t) => {
  const { app, tick, advance } = await fixture(t, {
    cooldownMs: 0,
    mobileMaxPlayers: 2,
    mobileSessionMs: 60000,
  });
  const g = await guest(app, "First"),
    h = await guest(app, "Second");
  assert.equal((await guest(app, "Third")).r.statusCode, 409);
  const active = await press(app, g, "forward", { distance: 20 });
  tick();
  const queued = await press(app, g, "reverse", { distance: 5 });
  const api = await post(
    app,
    "commands",
    { authorization: "Bearer " + secrets.API_TOKEN },
    { payload: { command: "forward", user: "API" } },
  );
  const a = await admin(app);
  const data = (
    await app.inject({ url: "/api/v1/admin/state", headers: a })
  ).json();
  const p = data.mobile.players.find((p) => p.name === "First");
  assert.equal(
    (await post(app, "admin/mobile/kick", a, { id: p.id })).statusCode,
    200,
  );
  assert.equal((await press(app, g)).statusCode, 401);
  assert.equal(app.game.results.get(queued.json().id).status, "cancelled");
  assert.equal(app.game.active.r.id, active.json().id);
  assert.equal(app.game.results.get(api.json().id).status, "accepted");
  const waiting = await press(app, h, "lights");
  assert.equal(
    (await post(app, "admin/mobile", a, { enabled: false })).statusCode,
    200,
  );
  assert.equal(app.game.results.get(waiting.json().id).status, "cancelled");
  assert.equal(app.game.results.get(api.json().id).status, "accepted");
  assert.equal((await press(app, h)).statusCode, 403);
  assert.equal(
    (await app.inject({ url: "/api/v1/state" })).json().mobile.count,
    0,
  );
  tick(100);
  assert.equal(app.game.results.get(active.json().id).status, "completed");
  assert.equal(
    (
      await post(app, "admin/commands", a, {
        payload: { command: "honk", user: "Admin test driver" },
      })
    ).statusCode,
    202,
  );
  await post(app, "admin/mobile", a, { enabled: true });
  const expiry = await guest(app, "Second");
  assert.equal(expiry.r.statusCode, 200);
  advance(60001);
  assert.equal((await press(app, expiry)).statusCode, 401);
  assert.equal(
    (await app.inject({ url: "/api/v1/state" })).json().mobile.count,
    0,
  );
});

test("known API names are reserved, join attempts throttled without sharing player cooldowns", async (t) => {
  const { app } = await fixture(t, { cooldownMs: 0 });
  await post(
    app,
    "commands",
    { authorization: "Bearer " + secrets.API_TOKEN },
    { payload: { command: "honk", user: "Known" } },
  );
  assert.equal((await guest(app, "known")).r.statusCode, 409);
  const b = await app.inject({
    url: "/api/v1/mobile/session",
    remoteAddress: "10.1.2.3",
  });
  for (let i = 0; i < 92; i++) {
    const r = await app.inject({
      method: "POST",
      url: "/api/v1/mobile/join",
      remoteAddress: "10.1.2.3",
      headers: { cookie: cookies(b)[0], "x-csrf-token": b.json().csrfToken },
      payload: { name: "admin" },
    });
    if (r.statusCode === 429) {
      assert.ok(r.json().retryAfterMs > 0);
      return;
    }
  }
  assert.fail("Join throttle was not enforced");
});

test("guest cookies use Secure through canonical HTTPS; QR origins reject loopback and preserve custom ports", async (t) => {
  const { app } = await fixture(t, {
    publicOrigin: "https://cart.example.test:8443",
  });
  const g = await guest(app, "HTTPS");
  assert.equal(g.r.statusCode, 200);
  assert.ok(g.r.headers["set-cookie"].every((x) => x.includes("; Secure")));
  assert.equal(
    joinDestination("https://cart.example.test:8443").url,
    "https://cart.example.test:8443/join",
  );
  assert.equal(
    joinDestination("http://192.168.1.100:3000").url,
    "http://192.168.1.100:3000/join",
  );
  for (const bad of [
    "http://localhost:3000",
    "http://127.0.0.1:3000",
    "http://0.0.0.0:3000",
    "http://[::1]:3000",
    "https://user:pass@cart.example.test",
    "file:///tmp",
    "https://cart.example.test/path",
  ])
    assert.equal(joinDestination(bad).url, "");
});

test("restart expires authentication but retains stable GUID, statistics, cooldown and original game", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "cart-mobile-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const cfg = {
    ...readConfig(secrets),
    mobileEnabled: true,
    useUserGuid: true,
    cooldownMs: 60000,
  };
  const first = await createApp(cfg, {
    store: new Store(join(dir, "game.sqlite")),
    loop: false,
  });
  await first.ready();
  const g = await guest(first, "Persistent");
  assert.equal((await press(first, g)).statusCode, 202);
  const p = first.game.playerList()[0],
    course = structuredClone(first.game.world.course),
    run = first.game.world.runId;
  await first.close();
  const second = await createApp(cfg, {
    store: new Store(join(dir, "game.sqlite")),
    loop: false,
  });
  t.after(() => second.close());
  await second.ready();
  assert.equal((await state(second, g)).statusCode, 401);
  const again = await guest(second, "persistent");
  assert.equal(again.r.statusCode, 200);
  assert.equal((await press(second, again)).statusCode, 429);
  assert.equal(second.game.playerList()[0].guid, p.guid);
  assert.deepEqual(second.game.world.course, course);
  assert.equal(second.game.world.runId, run);
  assert.equal(second.game.playerList()[0].acceptedCount, 1);
});

test("identity mode changes retain registered aliases without merging player namespaces", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "cart-mobile-modes-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const originalMode of [false, true]) {
    const file = join(dir, String(originalMode) + ".sqlite");
    const config = {
      ...readConfig(secrets),
      mobileEnabled: true,
      useUserGuid: originalMode,
    };
    const store = new Store(file);
    const first = await createApp(config, { store, loop: false });
    await first.ready();
    const g = await guest(first, "Mode player");
    assert.equal(g.r.statusCode, 200);
    assert.equal((await press(first, g)).statusCode, 202);
    const original = first.game.playerList()[0],
      guid = store.mobileIdentities(first.game.world.runId)[0].guid;
    await first.close();
    const second = await createApp(
      { ...config, useUserGuid: !originalMode },
      { store: new Store(file), loop: false },
    );
    try {
      await second.ready();
      const again = await guest(second, "mode player");
      assert.equal(again.r.statusCode, 200);
      assert.equal((await press(second, again)).statusCode, 202);
      assert.equal(second.game.players.get(original.key).acceptedCount, 1);
      const current = second.game.playerList()[0];
      assert.notEqual(current.key, original.key);
      assert.equal(current.acceptedCount, 1);
      assert.equal(second.game.players.size, 2);
      if (!originalMode) assert.equal(current.guid, guid);
    } finally {
      await second.close();
    }
  }
});

test("mobile reactions are allowlisted, session/CSRF bound, transient and independent of driving cooldown", async (t) => {
  const { app, advance } = await fixture(t);
  const a = await guest(app, "Reaction tester"),
    b = await guest(app, "Another reactor");
  assert.equal(
    (await post(app, "mobile/reactions", {}, { reaction: "👍" })).statusCode,
    401,
  );
  assert.equal(
    (
      await post(
        app,
        "mobile/reactions",
        { cookie: a.headers.cookie },
        { reaction: "👍" },
      )
    ).statusCode,
    403,
  );
  assert.equal(
    (await post(app, "mobile/reactions", a.headers, { reaction: "<script>" }))
      .statusCode,
    400,
  );
  assert.equal(
    (
      await post(app, "mobile/reactions", a.headers, {
        reaction: "👍",
        name: "Fake",
      })
    ).statusCode,
    400,
  );
  assert.equal((await press(app, a)).statusCode, 202);
  assert.equal(
    (await post(app, "mobile/reactions", a.headers, { reaction: "👍" }))
      .statusCode,
    200,
  );
  assert.equal(
    (await post(app, "mobile/reactions", a.headers, { reaction: "🤬" }))
      .statusCode,
    429,
  );
  assert.equal(
    (await post(app, "mobile/reactions", b.headers, { reaction: "😂" }))
      .statusCode,
    200,
  );
  let publicState = (await app.inject("/api/v1/state")).json();
  assert.equal(publicState.mobile.reactions.length, 2);
  assert.equal(publicState.mobile.reactions[0].name, "Reaction tester");
  assert.deepEqual(publicState.mobile.reactions[0].position, {
    x: app.game.world.cart.x,
    y: 6.5,
    z: app.game.world.cart.z,
  });
  assert.equal(
    publicState.mobile.reactions[0].levelInstanceId,
    app.game.world.levelInstanceId,
  );
  advance(5100);
  publicState = (await app.inject("/api/v1/state")).json();
  assert.equal(publicState.mobile.reactions.length, 0);
  assert.equal(
    (await post(app, "mobile/reactions", a.headers, { reaction: "👍" }))
      .statusCode,
    200,
  );
  app.game.admin("skip");
  assert.equal(
    (await app.inject("/api/v1/state")).json().mobile.reactions.length,
    0,
    "level changes discard old world particles",
  );
  const auth = await admin(app);
  await post(app, "admin/mobile", auth, { enabled: false });
  assert.equal(
    (await post(app, "mobile/reactions", a.headers, { reaction: "👍" }))
      .statusCode,
    403,
  );
});

test("admin-only cooldown exemption persists, cannot be claimed by API names, and retains shared validation", async (t) => {
  const { app, advance } = await fixture(t);
  const auth = await admin(app);
  let d = (
    await app.inject({ url: "/api/v1/admin/state", headers: auth })
  ).json();
  const body = { payload: { ...d.manualControls.identity, command: "honk" } };
  assert.equal(
    (await post(app, "admin/cooldown", {}, { disabled: true })).statusCode,
    401,
  );
  assert.equal(
    (await post(app, "admin/cooldown", auth, { disabled: "true" })).statusCode,
    400,
  );
  assert.equal((await post(app, "admin/commands", auth, body)).statusCode, 202);
  assert.equal((await post(app, "admin/commands", auth, body)).statusCode, 429);
  await post(app, "admin/cooldown", auth, { disabled: true });
  assert.equal(app.game.store.setting("adminCooldownDisabled", false), true);
  for (let i = 0; i < 2; i++)
    assert.equal(
      (await post(app, "admin/commands", auth, body)).statusCode,
      202,
    );
  assert.equal(
    (
      await app.inject({
        method: "POST",
        url: "/api/v1/commands",
        headers: { authorization: `Bearer ${secrets.API_TOKEN}` },
        payload: body,
      })
    ).statusCode,
    429,
  );
  advance(5100);
  assert.equal(
    (
      await app.inject({
        method: "POST",
        url: "/api/v1/commands",
        headers: { authorization: `Bearer ${secrets.API_TOKEN}` },
        payload: body,
      })
    ).statusCode,
    202,
  );
  assert.equal(
    (
      await app.inject({
        method: "POST",
        url: "/api/v1/commands",
        headers: { authorization: `Bearer ${secrets.API_TOKEN}` },
        payload: body,
      })
    ).statusCode,
    429,
  );
  assert.equal(
    (
      await post(app, "admin/commands", auth, {
        payload: {
          ...d.manualControls.identity,
          command: "forward",
          distance: 200,
        },
      })
    ).statusCode,
    400,
  );
  assert.equal((await post(app, "admin/commands", auth, body)).statusCode, 202);
  assert.equal(
    (
      await app.inject({
        method: "POST",
        url: "/api/v1/commands",
        headers: { authorization: `Bearer ${secrets.API_TOKEN}` },
        payload: body,
      })
    ).statusCode,
    429,
  );
  await post(app, "admin/cooldown", auth, { disabled: false });
  assert.equal((await post(app, "admin/commands", auth, body)).statusCode, 429);
});

test("goose reset requires administrator session/CSRF and preserves game, players and earned cosmetic", async (t) => {
  const { app } = await fixture(t);
  const g = await guest(app, "Goose reset tester");
  await press(app, g);
  const auth = await admin(app);
  app.game.world.goose.used = true;
  app.game.world.goose.honks = 12;
  app.game.gooseAchievement = true;
  app.game.store.saveSetting("gooseAchievement", true);
  app.game.persist();
  const before = {
    run: app.game.world.runId,
    attempt: app.game.world.attemptId,
    players: structuredClone(app.game.playerList()),
  };
  assert.equal(
    (await post(app, "admin/actions", {}, { action: "resetGoose" })).statusCode,
    401,
  );
  assert.equal(
    (
      await post(
        app,
        "admin/actions",
        { cookie: auth.cookie },
        { action: "resetGoose" },
      )
    ).statusCode,
    403,
  );
  assert.equal(
    (await post(app, "admin/actions", auth, { action: "resetGoose" }))
      .statusCode,
    200,
  );
  assert.equal(app.game.world.goose.used, false);
  assert.equal(app.game.world.goose.honks, 0);
  assert.equal(app.game.world.runId, before.run);
  assert.equal(app.game.world.attemptId, before.attempt);
  assert.deepEqual(app.game.playerList(), before.players);
  assert.equal(app.game.state().gooseAchievement, true);
  app.game.summonGoose();
  assert.equal(
    (await post(app, "admin/actions", auth, { action: "resetGoose" }))
      .statusCode,
    409,
  );
});

test("join presentation persists without changing enablement, admission or player cooldown", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "cart-join-mode-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, "game.sqlite");
  const { app } = await fixture(t, { mobileMaxPlayers: 1 }, path);
  const a = await admin(app);
  assert.equal((await app.inject({url:"/api/v1/state"})).json().mobile.joinMode, "qr");
  for (const payload of [{}, {joinMode:"QR"}, {joinMode:null}, {enabled:false,joinMode:"bad"}, {joinMode:"link",capacity:99}])
    assert.equal((await post(app,"admin/mobile",a,payload)).statusCode,400);
  assert.equal((await post(app,"admin/mobile",{cookie:a.cookie},{joinMode:"link"})).statusCode,403);
  assert.equal((await post(app,"admin/mobile",a,{joinMode:"link"})).json().joinMode,"link");
  assert.equal((await app.inject({url:"/join"})).statusCode,200);
  const g = await guest(app,"Link player");
  assert.equal(g.r.statusCode,200);
  assert.equal((await state(app,g)).json().joinMode,"link");
  assert.equal((await guest(app,"Over cap")).r.statusCode,409);
  assert.equal((await press(app,g)).statusCode,202);
  assert.equal((await post(app,"admin/mobile",a,{joinMode:"qr"})).json().count,1);
  assert.equal((await press(app,g)).statusCode,429);
  await post(app,"admin/mobile",a,{joinMode:"link",enabled:false});
  await app.close();
  const {app: restarted} = await fixture(t,{mobileEnabled:false},path);
  const mobile = (await restarted.inject({url:"/api/v1/state"})).json().mobile;
  assert.equal(mobile.joinMode,"link");
  assert.equal(mobile.enabled,false,"Presentation does not override deployment enablement");
  assert.equal((await state(restarted,g)).statusCode,403);
  const b = await admin(restarted);
  assert.equal((await post(restarted,"admin/mobile",b,{enabled:true})).json().joinMode,"link");
  assert.equal((await guest(restarted,"Link player")).r.statusCode,200);
});

test("join presentation Host mutations require current session, CSRF and context; transfer revokes authority", async (t) => {
  const {app} = await fixture(t);
  app.game.setMode("crane");
  const host = await guest(app,"Host link"), other = await guest(app,"Crew link");
  const hostState = (await state(app,host)).json();
  const body = {action:"joinPresentation",context:hostState.membership.context,joinMode:"link"};
  assert.equal((await post(app,"mobile/host",{},body)).statusCode,401);
  assert.equal((await post(app,"mobile/host",{cookie:host.headers.cookie},body)).statusCode,403);
  assert.equal((await post(app,"mobile/host",other.headers,body)).statusCode,403);
  assert.equal((await post(app,"mobile/host",host.headers,{...body,context:{...body.context,roundId:"old"}})).statusCode,409);
  assert.equal((await post(app,"mobile/host",host.headers,{...body,joinMode:"bad"})).statusCode,400);
  assert.equal((await post(app,"mobile/host",host.headers,body)).json().joinMode,"link");
  const targetId = hostState.membership.roster.find(m=>m.name==="Crew link").id;
  assert.equal((await post(app,"mobile/host",host.headers,{action:"transfer",context:body.context,targetId})).statusCode,200);
  assert.equal((await post(app,"mobile/host",host.headers,{...body,joinMode:"qr"})).statusCode,403);
  assert.equal((await post(app,"mobile/host",other.headers,{...body,joinMode:"qr"})).json().joinMode,"qr");
});
