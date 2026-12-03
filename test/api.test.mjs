import test from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../src/server.mjs";
import { readConfig } from "../src/config.mjs";
import { Store } from "../src/store.mjs";
const config = (extra) => ({
  ...readConfig({
    ADMIN_PASSWORD: "test-admin-password",
    API_TOKEN: "test-controller",
  }),
  ...extra,
});
async function appFor(t, extra = {}) {
  let time = 100000;
  const app = await createApp(config(extra), {
    store: new Store(":memory:"),
    clock: () => time,
    loop: false,
  });
  t.after(() => app.close());
  await app.ready();
  return { app, advance: (ms) => (time += ms) };
}
const cmd = (user = "Manny", command = "honk", rest = {}) => ({
  payload: { user, command, ...rest },
});
const auth = { authorization: "Bearer test-controller" };
const post = (app, body, headers = auth) =>
  app.inject({
    method: "POST",
    url: "/api/v1/commands",
    headers,
    payload: body,
  });
async function login(app) {
  const r = await app.inject({
    method: "POST",
    url: "/api/v1/admin/login",
    payload: { password: "test-admin-password" },
  });
  assert.equal(r.statusCode, 200);
  const cookie = r.headers["set-cookie"].split(";")[0];
  const s = await app.inject({
    url: "/api/v1/admin/state",
    headers: { cookie },
  });
  return { cookie, "x-csrf-token": s.json().csrfToken };
}

test("controller auth, strict JSON, status codes, headers and rejection without stats", async (t) => {
  const { app } = await appFor(t);
  for (const headers of [{}, { authorization: "Bearer nope" }])
    assert.equal((await post(app, cmd(), headers)).statusCode, 401);
  assert.equal(
    (await post(app, cmd("Manny", "forward", { distance: 21 }))).statusCode,
    400,
  );
  assert.equal(
    (
      await app.inject({
        method: "POST",
        url: "/api/v1/commands",
        headers: { ...auth, "content-type": "application/json" },
        payload: "{",
      })
    ).statusCode,
    400,
  );
  assert.equal(
    (
      await app.inject({
        method: "POST",
        url: "/api/v1/commands",
        headers: { ...auth, "content-type": "application/json" },
        payload: JSON.stringify({ padding: "x".repeat(9000) }),
      })
    ).statusCode,
    413,
  );
  assert.equal(
    (
      await app.inject({
        method: "POST",
        url: "/api/v1/commands",
        headers: { ...auth, "content-type": "text/xml" },
        payload: "<command/>",
      })
    ).statusCode,
    415,
  );
  assert.equal(app.game.players.size, 0);
  assert.equal((await post(app, cmd())).statusCode, 202);
  assert.equal(app.game.playerList()[0].acceptedCount, 1);
});
test("concurrent same identity cannot bypass five-second cooldown; different player remains free", async (t) => {
  const { app, advance } = await appFor(t);
  const replies = await Promise.all(
    Array.from({ length: 12 }, (_, i) =>
      post(app, { ...cmd(i % 2 ? " MANNY " : "Manny"), requestId: `r${i}` }),
    ),
  );
  assert.equal(replies.filter((r) => r.statusCode === 202).length, 1);
  assert.equal(replies.filter((r) => r.statusCode === 429).length, 11);
  assert.equal(app.game.playerList()[0].acceptedCount, 1);
  assert.equal((await post(app, cmd("Alex"))).statusCode, 202);
  advance(1400);
  const wait = await post(app, cmd());
  assert.equal(wait.headers["retry-after"], "4");
  assert.equal(wait.json().retryAfterMs, 3600);
  assert.equal(app.game.playerList()[0].acceptedCount, 1);
});
test("zero cooldown permits repeated player commands; GUID mode validates, normalizes and renames", async (t) => {
  const { app } = await appFor(t, { cooldownMs: 0, useUserGuid: true }),
    guid = "7F41180A-72A7-46EC-BC47-804C0CC0F142";
  assert.equal((await post(app, cmd())).statusCode, 400);
  assert.equal(
    (await post(app, cmd("A", "honk", { userGuid: guid }))).statusCode,
    202,
  );
  assert.equal(
    (await post(app, cmd("B", "lights", { userGuid: guid.toLowerCase() })))
      .statusCode,
    202,
  );
  assert.equal(app.game.playerList().length, 1);
  assert.equal(app.game.playerList()[0].acceptedCount, 2);
  assert.equal(app.game.playerList()[0].name, "B");
});
test("retry response before changed phase/context; conflicts and recent result expiry", async (t) => {
  const { app, advance } = await appFor(t);
  const b = {
    ...cmd(),
    requestId: "unique",
    expectedAttemptId: app.game.world.attemptId,
  };
  const first = await post(app, b);
  app.game.step();
  app.game.admin("restart");
  app.game.admin("pause");
  const retry = await post(app, b);
  assert.equal(retry.statusCode, 202);
  assert.deepEqual(retry.json(), first.json());
  assert.equal(
    (await post(app, { ...b, payload: { user: "Manny", command: "stop" } }))
      .statusCode,
    409,
  );
  const result = await app.inject({
    url: "/api/v1/commands/" + first.json().id,
  });
  assert.equal(result.json().status, "completed");
  advance(600001);
  assert.equal(
    (await app.inject({ url: "/api/v1/commands/" + first.json().id }))
      .statusCode,
    404,
  );
});
test("busy/stale/phase rejection reserves no player, stop remains harmless during fall", async (t) => {
  const { app } = await appFor(t, { cooldownMs: 0 });
  for (let i = 0; i < 5; i++)
    assert.equal((await post(app, cmd(`p${i}`, "forward"))).statusCode, 202);
  const overflow = await post(app, cmd("overflow", "forward"));
  assert.equal(overflow.statusCode, 429);
  assert.equal(overflow.json().error, "QUEUE_BUSY");
  assert.ok(!app.game.players.has("name:overflow"));
  assert.equal(
    (await post(app, { ...cmd("stale"), expectedAttemptId: "obsolete" }))
      .statusCode,
    409,
  );
  assert.ok(!app.game.players.has("name:stale"));
  app.game.transition("FALLING");
  assert.equal((await post(app, cmd("phase", "lights"))).statusCode, 409);
  assert.equal((await post(app, cmd("safe", "stop"))).statusCode, 202);
  app.game.step();
  assert.equal(app.game.world.phase, "FALLING");
});
test("password cookie login, CSRF, origin checks, token separation, logout and throttling", async (t) => {
  const { app } = await appFor(t);
  assert.equal(
    (await app.inject({ url: "/api/v1/admin/state", headers: auth }))
      .statusCode,
    401,
  );
  assert.equal(
    (
      await app.inject({
        method: "POST",
        url: "/api/v1/admin/actions",
        payload: { action: "skip" },
      })
    ).statusCode,
    401,
  );
  const session = await login(app);
  assert.ok(session.cookie.startsWith("cart_session="));
  const cookieResponse = await app.inject({
    method: "POST",
    url: "/api/v1/admin/login",
    payload: { password: "test-admin-password" },
  });
  assert.match(
    cookieResponse.headers["set-cookie"],
    /HttpOnly; SameSite=Strict/,
  );
  assert.equal(
    (
      await app.inject({
        method: "POST",
        url: "/api/v1/admin/actions",
        headers: { cookie: session.cookie },
        payload: { action: "skip" },
      })
    ).statusCode,
    403,
  );
  assert.equal(
    (
      await app.inject({
        method: "POST",
        url: "/api/v1/admin/actions",
        headers: { ...session, origin: "https://evil.example" },
        payload: { action: "skip" },
      })
    ).statusCode,
    403,
  );
  for (const action of ["pause", "resume", "restart", "skip", "stop", "newRun"])
    assert.equal(
      (
        await app.inject({
          method: "POST",
          url: "/api/v1/admin/actions",
          headers: session,
          payload: { action },
        })
      ).statusCode,
      200,
    );
  assert.equal(
    (
      await app.inject({
        method: "POST",
        url: "/api/v1/admin/logout",
        headers: session,
        payload: {},
      })
    ).statusCode,
    200,
  );
  assert.equal(
    (await app.inject({ url: "/api/v1/admin/state", headers: session }))
      .statusCode,
    401,
  );
  for (let i = 0; i < 5; i++)
    assert.equal(
      (
        await app.inject({
          method: "POST",
          url: "/api/v1/admin/login",
          payload: { password: "bad" },
        })
      ).statusCode,
      401,
    );
  const blocked = await app.inject({
    method: "POST",
    url: "/api/v1/admin/login",
    payload: { password: "bad" },
  });
  assert.equal(blocked.statusCode, 429);
  assert.ok(Number(blocked.headers["retry-after"]) > 0);
});
test("state/config/schema/docs/static routes contain no deployment secrets; readiness failure is explicit", async (t) => {
  const { app } = await appFor(t);
  for (const url of [
    "/",
    "/admin",
    "/docs",
    "/api/v1/state",
    "/api/v1/config",
    "/api/v1/level",
    "/api/v1/openapi.json",
    "/assets/viewer.js",
    "/healthz",
    "/readyz",
  ]) {
    const r = await app.inject({ url });
    assert.equal(r.statusCode, 200, url);
    assert.ok(!r.body.includes("test-admin-password"));
    assert.ok(!r.body.includes("test-controller"));
  }
  app.game.store.save = () => {
    throw Error("disk error");
  };
  assert.equal((await post(app, cmd())).statusCode, 503);
  assert.equal((await app.inject({ url: "/readyz" })).statusCode, 503);
});
