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

test("admin manual commands require session/CSRF and share public API cooldown, retries, validation and queue", async (t) => {
  const { app, advance } = await appFor(t);
  const url = "/api/v1/admin/commands";
  const submit = (payload, headers) =>
    app.inject({ method: "POST", url, headers, payload });
  assert.equal((await submit(cmd(), auth)).statusCode, 401);
  const session = await login(app);
  assert.equal(
    (await submit(cmd(), { cookie: session.cookie })).statusCode,
    403,
  );
  assert.equal(
    (await submit(cmd(), { ...session, origin: "https://evil.example" }))
      .statusCode,
    403,
  );
  const metadata = (
    await app.inject({ url: "/api/v1/admin/state", headers: session })
  ).json().manualControls;
  assert.equal(metadata.identity.user, "Admin test driver");
  assert.equal(metadata.nextAllowedAt, 0);
  const body = {
    requestId: "manual-intent",
    payload: { ...metadata.identity, command: "forward", distance: 5 },
  };
  assert.equal(
    (
      await submit(
        { ...body, payload: { ...body.payload, distance: 21 } },
        session,
      )
    ).statusCode,
    400,
  );
  assert.equal(app.game.players.size, 0);
  const accepted = await submit(body, session);
  assert.equal(accepted.statusCode, 202);
  assert.equal(app.game.queue.length, 1);
  const publicRetry = await post(app, body);
  assert.equal(publicRetry.statusCode, 202);
  assert.deepEqual(publicRetry.json(), accepted.json());
  assert.equal(app.game.playerList()[0].acceptedCount, 1);
  assert.equal(
    (await post(app, { ...body, requestId: "another-intent" })).statusCode,
    429,
  );
  const second = await login(app);
  const wait = await submit({ ...body, requestId: "second-tab" }, second);
  assert.equal(wait.statusCode, 429);
  assert.equal(wait.headers["retry-after"], "5");
  assert.equal(
    (await app.inject({ url: "/api/v1/admin/state", headers: second })).json()
      .manualControls.nextAllowedAt,
    accepted.json().nextAllowedAt,
  );
  advance(5000);
  assert.equal(
    (
      await submit(
        { payload: { ...metadata.identity, command: "honk" } },
        second,
      )
    ).statusCode,
    202,
  );
  app.game.step();
  assert.equal(app.game.playerList()[0].acceptedCount, 2);
  const denied = await post(app, body, { cookie: session.cookie });
  assert.equal(
    denied.statusCode,
    401,
    "Session does not replace controller auth on the public endpoint",
  );
});
test("manual identity works in GUID mode and operator stop remains independent of its cooldown", async (t) => {
  const { app } = await appFor(t, { useUserGuid: true });
  const session = await login(app);
  const identity = (
    await app.inject({ url: "/api/v1/admin/state", headers: session })
  ).json().manualControls.identity;
  const response = await app.inject({
    method: "POST",
    url: "/api/v1/admin/commands",
    headers: session,
    payload: { payload: { ...identity, command: "forward", distance: 20 } },
  });
  assert.equal(response.statusCode, 202);
  app.game.step();
  assert.ok(app.game.active);
  const stop = await app.inject({
    method: "POST",
    url: "/api/v1/admin/actions",
    headers: session,
    payload: { action: "stop" },
  });
  assert.equal(stop.statusCode, 200);
  assert.equal(app.game.active, null);
  assert.equal(app.game.playerList()[0].acceptedCount, 1);
  assert.equal(app.game.playerList()[0].guid, identity.userGuid);
});
