import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createApp } from "../src/server.mjs";
import { Store } from "../src/store.mjs";
import { readConfig } from "../src/config.mjs";

const secrets = {
  ADMIN_PASSWORD: randomBytes(24).toString("hex"),
  API_TOKEN: randomBytes(24).toString("hex"),
};
const cookie = (response, name) => [].concat(response.headers["set-cookie"] ?? [])
  .find((value) => value.startsWith(name + "="))?.split(";")[0];
function ok(response, status = 200) {
  assert.equal(response.statusCode, status, response.body);
  return response.json();
}
async function fixture(t, extra = {}, path = ":memory:") {
  let time = 100000;
  const app = await createApp({ ...readConfig(secrets), mobileEnabled: true, ...extra }, {
    store: new Store(path), loop: false, clock: () => time, mobileClock: () => time,
  });
  await app.ready();
  t.after(() => app.close());
  const login = await app.inject({ method: "POST", url: "/api/v1/admin/login", payload: { password: secrets.ADMIN_PASSWORD } });
  ok(login);
  const adminCookie = cookie(login, "cart_session");
  const adminState = ok(await app.inject({ url: "/api/v1/admin/state", headers: { cookie: adminCookie } }));
  const adminHeaders = { cookie: adminCookie, "x-csrf-token": adminState.csrfToken };
  const apiHeaders = { authorization: `Bearer ${secrets.API_TOKEN}` };
  const post = (url, payload, headers = adminHeaders) => app.inject({ method: "POST", url, payload, headers });
  return {
    app, post, adminHeaders, apiHeaders,
    state: async () => ok(await app.inject({ url: "/api/v1/state" })),
    advance(ms) { time += ms; },
    tick(count = 1) { for (let n = 0; n < count; n++) { time += 1000 / 60; app.game.step(1 / 60); } },
    mode: async (mode = "vs") => ok(await post("/api/v1/admin/mode", { mode })),
    async guest(name) {
      const challenge = await app.inject({ url: "/api/v1/mobile/session" });
      const joined = await post("/api/v1/mobile/join", { name }, {
        cookie: cookie(challenge, "cart_join"), "x-csrf-token": ok(challenge).csrfToken,
      });
      const body = ok(joined);
      return { name, state: body.state, headers: { cookie: cookie(joined, "cart_guest"), "x-csrf-token": body.csrfToken } };
    },
    async controller(guest) { return ok(await app.inject({ url: "/api/v1/mobile/state", headers: guest.headers })); },
    async host(guest, action, body = {}) {
      const state = ok(await app.inject({ url: "/api/v1/mobile/state", headers: guest.headers }));
      return post("/api/v1/mobile/host", { action, context: state.membership.context, ...body }, guest.headers);
    },
  };
}
const command = (state, payload, requestId = randomUUID()) => ({
  requestId, expectedMatchId: state.expectedMatchId,
  expectedRoundId: state.expectedRoundId, expectedCartId: state.expectedCartId,
  expectedAttemptId: state.attemptId ?? state.expectedAttemptId,
  ...(state.expectedMembershipRevision === undefined ? {} : { expectedMembershipRevision: state.expectedMembershipRevision }),
  payload,
});

async function race(t, extra) {
  const f = await fixture(t, extra);
  await f.mode();
  const a = await f.guest("Alex"), b = await f.guest("Blair");
  ok(await f.host(a, "start", { rules: {} }));
  f.tick(181);
  assert.equal((await f.state()).phase, "RACING");
  return { ...f, a, b };
}

test("VS is optional/admin-only and restoring co-op retains geometry, progress, battery and cooldown", async (t) => {
  const f = await fixture(t), initial = await f.state();
  assert.equal(initial.mode, "coop");
  const coopCommand = ok(await f.post("/api/v1/commands", { payload: { command: "honk", user: "Integration" } }, f.apiHeaders), 202);
  assert.equal((await f.post("/api/v1/admin/mode", { mode: "vs" }, f.apiHeaders)).statusCode, 401);
  const guest = await f.guest("Alex");
  await f.mode();
  const controller = await f.controller(guest);
  assert.equal(controller.isHost, true);
  assert.equal(controller.teamId, "red");
  await f.mode("coop");
  const restored = await f.state();
  for (const key of ["runId", "level", "falls", "completions"]) assert.equal(restored[key], initial[key]);
  assert.deepEqual(restored.course, initial.course);
  assert.equal(restored.battery.remainingMs, initial.battery.remainingMs);
  assert.equal(f.app.game.players.get("name:integration").nextAllowedAt, coopCommand.nextAllowedAt);
});

test("concurrent mobile joins elect exactly one host and session tabs retain assignment", async (t) => {
  const f = await fixture(t);
  await f.mode();
  const bot = ok(await f.post("/api/v1/players/join", { user: "Bot" }, f.apiHeaders));
  assert.equal((await f.state()).membership.host, null);
  assert.equal(bot.member.host, false);
  const [a, b] = await Promise.all([f.guest("Alex"), f.guest("Blair")]);
  const state = await f.state();
  assert.equal(state.membership.roster.filter((member) => member.host).length, 1);
  const again = await f.controller(a);
  assert.equal(again.memberId, a.state.memberId);
  assert.equal(again.teamId, a.state.teamId);
  assert.equal(state.membership.roster.length, 3);
  assert.equal((await f.post("/api/v1/mobile/host", { action: "start", context: state.membership.context }, f.apiHeaders)).statusCode, 401);
  const nonHost = state.membership.host.id === a.state.memberId ? b : a;
  assert.equal((await f.host(nonHost, "start")).statusCode, 403);
});

test("transfer revokes stale host authority and delayed contexts cannot start a later match", async (t) => {
  const f = await fixture(t);
  await f.mode();
  const a = await f.guest("Alex"), b = await f.guest("Blair");
  const original = await f.controller(a);
  ok(await f.host(a, "transfer", { targetId: b.state.memberId }));
  assert.equal((await f.controller(a)).isHost, false);
  assert.equal((await f.controller(b)).isHost, true);
  assert.equal((await f.host(a, "start")).statusCode, 403);
  ok(await f.host(b, "start"));
  const stale = await f.post("/api/v1/mobile/host", { action: "endMatch", context: original.membership.context }, b.headers);
  assert.equal(stale.statusCode, 409);
  assert.equal(stale.json().error, "STALE_HOST_CONTEXT");
  assert.equal((await f.state()).phase, "COUNTDOWN");
});

test("integration enrollment is sanitized and commands route only to assigned cart with required guards", async (t) => {
  const f = await race(t);
  const enrolled = ok(await f.post("/api/v1/players/join", { user: "Bot" }, f.apiHeaders));
  for (const key of ["key", "sessions", "lastIntegrationAt", "guid"]) assert.ok(!(key in enrolled.member), key);
  const body = command(enrolled.context, { command: "forward", user: "Bot", distance: 2 });
  const spoof = await f.post("/api/v1/commands", { ...body, expectedCartId: enrolled.member.teamId === "red" ? "blue" : "red" }, f.apiHeaders);
  assert.equal(spoof.statusCode, 409);
  assert.equal(f.app.game.players.has("name:bot"), false);
  const accepted = ok(await f.post("/api/v1/commands", body, f.apiHeaders), 202);
  assert.equal(accepted.cartId, enrolled.member.teamId);
  const unknown = await f.post("/api/v1/commands", { ...body, requestId: randomUUID(), payload: { command: "stop", user: "Unknown" } }, f.apiHeaders);
  assert.equal(unknown.statusCode, 409);
  assert.equal(unknown.json().error, "ENROLLMENT_REQUIRED");
  assert.equal(f.app.game.players.has("name:unknown"), false);
});

test("accepted retries survive team/round changes without another effect and changed retry conflicts", async (t) => {
  const f = await race(t);
  const before = await f.controller(f.a);
  const body = command(before, { command: "lights", enabled: true }, "same-intention");
  const first = ok(await f.post("/api/v1/mobile/commands", body, f.a.headers), 202);
  f.tick();
  ok(await f.host(f.a, "endRound"));
  ok(await f.host(f.a, "team", { targetId: before.memberId, teamId: before.teamId === "red" ? "blue" : "red" }));
  const retry = ok(await f.post("/api/v1/mobile/commands", body, f.a.headers), 202);
  assert.deepEqual(retry, first);
  assert.equal(f.app.game.players.get("name:alex").acceptedCount, 1);
  const changed = await f.post("/api/v1/mobile/commands", { ...body, payload: { command: "lights", enabled: false } }, f.a.headers);
  assert.equal(changed.statusCode, 409);
  assert.equal(changed.json().error, "REQUEST_ID_CONFLICT");
  const stale = await f.post("/api/v1/mobile/commands", { ...body, requestId: "fresh-but-stale" }, f.a.headers);
  assert.equal(stale.statusCode, 409);
  assert.equal(f.app.game.players.get("name:alex").acceptedCount, 1);
});

test("control locks reject conflicts without cooldown through phone, bearer and admin driving", async (t) => {
  const f = await fixture(t);
  ok(await f.post("/api/v1/admin/control-policy", { moveDistance: 7, moveLocked: true, steering: 6, steeringLocked: true }));
  await f.mode();
  const a = await f.guest("Alex"), b = await f.guest("Blair");
  const override = await f.host(a, "configure", { rules: { moveDistance: 5 } });
  assert.equal(override.statusCode, 409);
  ok(await f.host(a, "start", { rules: {} }));
  f.tick(181);
  const state = await f.controller(a);
  const phoneConflict = await f.post("/api/v1/mobile/commands", command(state, { command: "forward", distance: 5 }), a.headers);
  assert.equal(phoneConflict.statusCode, 409);
  assert.equal(phoneConflict.json().error, "CONTROL_VALUE_LOCKED");
  assert.equal((await f.controller(a)).nextAllowedAt, 0);
  const bot = ok(await f.post("/api/v1/players/join", { user: "Bot" }, f.apiHeaders));
  const apiConflict = await f.post("/api/v1/commands", command(bot.context, { command: "steerLeft", user: "Bot", angleDeg: 10 }), f.apiHeaders);
  assert.equal(apiConflict.statusCode, 409);
  assert.equal(apiConflict.json().error, "CONTROL_VALUE_LOCKED");
  ok(await f.post("/api/v1/admin/cooldown", { disabled: true }));
  const adminConflict = await f.post("/api/v1/admin/commands", command(bot.context, { command: "forward", user: "Admin test driver", distance: 5 }));
  assert.equal(adminConflict.statusCode, 409);
  assert.equal(adminConflict.json().error, "CONTROL_VALUE_LOCKED");
  const accepted = ok(await f.post("/api/v1/mobile/commands", command(await f.controller(a), { command: "forward" }), a.headers), 202);
  assert.equal(f.app.game.results.get(accepted.id).parameters.distance, 7);
  assert.equal((await f.controller(b)).nextAllowedAt, 0);
});

test("frozen rules reject racing/paused changes, and admin pause survives host end/start", async (t) => {
  const f = await race(t);
  const rules = (await f.state()).rules;
  assert.equal((await f.host(f.a, "configure", { rules: { moveDistance: 9 } })).statusCode, 409);
  assert.equal((await f.host(f.a, "team", { targetId: f.b.state.memberId, teamId: "red" })).statusCode, 409);
  ok(await f.post("/api/v1/admin/competition", { action: "pause" }));
  assert.equal((await f.host(f.a, "resume")).json().error, "ADMIN_PAUSED");
  assert.equal((await f.post("/api/v1/admin/control-policy", { moveDistance: 9 })).statusCode, 409);
  assert.deepEqual((await f.state()).rules, rules);
  ok(await f.host(f.a, "endMatch"));
  const start = await f.host(f.a, "start");
  assert.equal(start.statusCode, 409);
  assert.equal(start.json().error, "ADMIN_PAUSED");
});

test("host kick revokes session and explicit leave transfers immediately", async (t) => {
  const f = await fixture(t);
  await f.mode();
  const a = await f.guest("Alex"), b = await f.guest("Blair"), c = await f.guest("Casey");
  ok(await f.host(a, "remove", { targetId: c.state.memberId }));
  const kicked = await f.app.inject({ url: "/api/v1/mobile/state", headers: c.headers });
  assert.equal(kicked.statusCode, 401);
  ok(await f.post("/api/v1/mobile/leave", {}, a.headers));
  assert.equal((await f.controller(b)).isHost, true);
});

test("GUID mode VS public state and outcomes never expose private integration or mobile GUIDs", async (t) => {
  const f = await race(t, { useUserGuid: true });
  const guid = randomUUID();
  const bot = ok(await f.post("/api/v1/players/join", { user: "Bot", userGuid: guid }, f.apiHeaders));
  const receipt = ok(await f.post("/api/v1/commands", command(bot.context, { command: "honk", user: "Bot", userGuid: guid }), f.apiHeaders), 202);
  f.tick();
  const publicState = JSON.stringify(await f.state());
  assert.ok(!publicState.includes(guid));
  const result = ok(await f.app.inject({ url: `/api/v1/commands/${receipt.id}` }));
  assert.ok(!JSON.stringify(result).includes(guid));
  const mobile = await f.controller(f.a);
  ok(await f.post("/api/v1/mobile/commands", command(mobile, { command: "lights" }), f.a.headers), 202);
  const state = await f.state();
  assert.ok(state.feed.every((entry) => !("userGuid" in entry.parameters)));
});

test("VS default goose policy allows ordinary honks but never consumes or starts a rescue", async (t) => {
  const f = await race(t, { cooldownMs: 0 });
  for (let i = 0; i < 25; i++) {
    const state = await f.controller(f.a);
    ok(await f.post("/api/v1/mobile/commands", command(state, { command: "honk", durationMs: 100 }), f.a.headers), 202);
    f.tick(10);
  }
  const state = await f.state();
  for (const cart of state.carts) {
    assert.equal(cart.goose.stage, "idle");
    assert.equal(cart.goose.used, false);
    assert.equal(cart.goose.available, false);
    assert.ok(cart.goose.disabledReason);
  }
});

test("host transfer and leave/rejoin preserve a player's existing driving cooldown", async (t) => {
  const f = await race(t);
  const original = await f.controller(f.a);
  const receipt = ok(await f.post("/api/v1/mobile/commands", command(original, { command: "lights" }), f.a.headers), 202);
  ok(await f.host(f.a, "transfer", { targetId: f.b.state.memberId }));
  const blocked = await f.post("/api/v1/mobile/commands", command(await f.controller(f.a), { command: "stop" }), f.a.headers);
  assert.equal(blocked.statusCode, 429);
  assert.equal(blocked.json().error, "USER_COOLDOWN");
  ok(await f.post("/api/v1/mobile/leave", {}, f.a.headers));
  const rejoined = await f.guest("Alex");
  assert.equal(rejoined.state.nextAllowedAt, receipt.nextAllowedAt);
  const rejected = await f.post("/api/v1/mobile/commands", command(rejoined.state, { command: "stop" }), rejoined.headers);
  assert.equal(rejected.statusCode, 429);
  assert.equal((await f.controller(f.b)).isHost, true);
});

test("admin server locks override host rules without changing paused match units", async (t) => {
  const f = await fixture(t);
  ok(await f.post("/api/v1/admin/control-policy", { moveDistance: 8, moveLocked: true, steering: 4, steeringLocked: true, gooseLockedOff: true }));
  await f.mode();
  const a = await f.guest("Alex");
  await f.guest("Blair");
  for (const rules of [{ moveDistance: 5 }, { moveLocked: false }, { steering: 10 }, { steeringLocked: false }, { gooseEnabled: true }]) {
    const response = await f.host(a, "configure", { rules });
    assert.equal(response.statusCode, 409);
  }
  ok(await f.host(a, "start", { rules: {} }));
  const rules = (await f.state()).rules;
  assert.equal(rules.moveDistance, 8);
  assert.equal(rules.steering, 4);
  assert.equal(rules.gooseEnabled, false);
  ok(await f.host(a, "pause"));
  assert.equal((await f.host(a, "configure", { rules: { moveDistance: 9 } })).statusCode, 409);
  assert.deepEqual((await f.state()).rules, rules);
});


test("file-backed VS racing restart drops sessions, retains co-op/rules/layout and needs fresh team enrollment", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "cart-vs-recovery-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, "cart.sqlite");
  const f = await fixture(t, {}, path);
  ok(await f.post("/api/v1/admin/actions", { action: "skip" }));
  const coop = await f.state();
  await f.mode();
  const a = await f.guest("Alex");
  await f.guest("Blair");
  ok(await f.host(a, "start", { rules: { rounds: 3, roundMinutes: 2 } }));
  f.tick(240);
  const commandState = await f.controller(a);
  const receipt = ok(await f.post("/api/v1/mobile/commands", command(commandState, { command: "forward", distance: 5 }), a.headers), 202);
  f.tick(6);
  const before = await f.state();
  await f.app.close();
  const g = await fixture(t, {}, path), recovered = await g.state();
  assert.equal(recovered.mode, "vs");
  assert.equal(recovered.phase, "PAUSED");
  assert.equal(recovered.pausedPhase, "RACING");
  assert.deepEqual(recovered.course, before.course);
  assert.deepEqual(recovered.scores, before.scores);
  assert.equal(recovered.remainingMs, before.remainingMs);
  assert.deepEqual(recovered.rules, before.rules);
  assert.equal(recovered.membership.host, null);
  assert.equal(recovered.membership.roster.length, 0);
  for (let i = 0; i < recovered.carts.length; i++) {
    assert.notEqual(recovered.carts[i].attemptId, before.carts[i].attemptId);
    assert.equal(recovered.carts[i].queueDepth, 0);
  }
  const staleSession = await g.app.inject({ url: "/api/v1/mobile/state", headers: a.headers });
  assert.equal(staleSession.statusCode, 401);
  const newHost = await g.guest("Alex");
  assert.equal(newHost.state.isHost, true);
  assert.equal(newHost.state.nextAllowedAt, receipt.nextAllowedAt);
  const empty = await g.host(newHost, "resume");
  assert.equal(empty.statusCode, 409);
  assert.equal(empty.json().error, "EMPTY_TEAM");
  await g.guest("Blair");
  ok(await g.host(newHost, "resume"));
  assert.equal((await g.state()).phase, "RACING");
  ok(await g.host(newHost, "endMatch"));
  await g.mode("coop");
  const restored = await g.state();
  assert.equal(restored.level, coop.level);
  assert.deepEqual(restored.course, coop.course);
  assert.equal(restored.runId, coop.runId);
});

test("committed round score recovers as paused intermission without awarding twice", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "cart-vs-result-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, "cart.sqlite"), f = await fixture(t, {}, path);
  await f.mode();
  const a = await f.guest("Alex");
  await f.guest("Blair");
  ok(await f.host(a, "start", { rules: { rounds: 2 } }));
  f.tick(181);
  f.app.game.engine.finishRound("red");
  f.tick(60);
  const before = await f.state();
  assert.deepEqual(before.scores, { red: 1, blue: 0 });
  await f.app.close();
  const g = await fixture(t, {}, path), recovered = await g.state();
  assert.equal(recovered.phase, "PAUSED");
  assert.equal(recovered.pausedPhase, "ROUND_RESULT");
  assert.equal(recovered.round, 1);
  assert.deepEqual(recovered.scores, { red: 1, blue: 0 });
  assert.equal(recovered.resultRemainingMs, before.resultRemainingMs);
  const host = await g.guest("Alex");
  await g.guest("Blair");
  ok(await g.host(host, "resume"));
  g.tick(601);
  const next = await g.state();
  assert.equal(next.round, 2);
  assert.equal(next.phase, "COUNTDOWN");
  assert.deepEqual(next.scores, { red: 1, blue: 0 });
  assert.notEqual(next.roundId, before.roundId);
});

test("enabling VS preserves old guest enrollment but elects only a recently connected guest", async (t) => {
  const f = await fixture(t);
  const early = await f.guest("Early");
  f.advance(60000);
  const connected = await f.guest("Connected");
  await f.mode();
  const state = await f.state();
  assert.equal(state.membership.roster.length, 2);
  assert.equal(state.membership.host.name, "Connected");
  assert.equal(state.membership.roster.find((member) => member.name === "Early").connected, false);
  assert.equal((await f.controller(early)).isHost, false);
  assert.equal((await f.controller(connected)).isHost, true);
});

test("administrator pause remains operator-only after process replacement and host match abort", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "cart-vs-adminpause-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, "cart.sqlite"), f = await fixture(t, {}, path);
  await f.mode();
  const a = await f.guest("Alex");
  await f.guest("Blair");
  ok(await f.host(a, "start", { rules: {} }));
  f.tick(181);
  ok(await f.post("/api/v1/admin/competition", { action: "pause" }));
  await f.app.close();
  const g = await fixture(t, {}, path);
  const recovered = await g.state();
  assert.equal(recovered.phase, "PAUSED");
  assert.equal(recovered.pauseAuthority, "admin");
  const host = await g.guest("Alex");
  await g.guest("Blair");
  const denied = await g.host(host, "resume");
  assert.equal(denied.statusCode, 409);
  assert.equal(denied.json().error, "ADMIN_PAUSED");
  ok(await g.host(host, "endMatch"));
  const start = await g.host(host, "start");
  assert.equal(start.statusCode, 409);
  assert.equal(start.json().error, "ADMIN_PAUSED");
  ok(await g.post("/api/v1/admin/competition", { action: "resume" }));
  assert.equal((await g.state()).phase, "LOBBY");
  ok(await g.host(host, "start"));
  assert.equal((await g.state()).phase, "COUNTDOWN");
});

test("simultaneous transfers from the old host produce one winner and immediately reject the loser", async (t) => {
  const f = await fixture(t);
  await f.mode();
  const a = await f.guest("Alex"), b = await f.guest("Blair"), c = await f.guest("Casey");
  const state = await f.controller(a);
  const responses = await Promise.all([b, c].map((target) => f.post("/api/v1/mobile/host", {
    action: "transfer", targetId: target.state.memberId, context: state.membership.context,
  }, a.headers)));
  assert.deepEqual(responses.map((response) => response.statusCode).sort(), [200, 403]);
  const current = await f.state();
  assert.equal(current.membership.roster.filter((member) => member.host).length, 1);
  assert.ok([b.state.memberId, c.state.memberId].includes(current.membership.host.id));
  assert.equal((await f.controller(a)).isHost, false);
});

test("host exact lock sources differ from server locks and integration removal requires reenrollment", async (t) => {
  const f = await fixture(t);
  await f.mode();
  const a = await f.guest("Alex");
  await f.guest("Blair");
  const bot = ok(await f.post("/api/v1/players/join", { user: "Bot" }, f.apiHeaders));
  ok(await f.host(a, "configure", { rules: { rounds: 3, moveDistance: 9, moveLocked: true, steering: 3, steeringLocked: true } }));
  ok(await f.host(a, "remove", { targetId: bot.member.id }));
  assert.ok(!(await f.state()).membership.roster.some((member) => member.id === bot.member.id));
  ok(await f.host(a, "start"));
  f.tick(181);
  const state = await f.controller(a);
  assert.equal(state.settings.moveDistance.lockSource, "host");
  assert.equal(state.settings.steering.lockSource, "host");
  assert.equal(state.settings.moveDistance.default, 9);
  assert.equal(state.settings.steering.default, 3);
  const removed = await f.post("/api/v1/commands", command(bot.context, { command: "stop", user: "Bot" }), f.apiHeaders);
  assert.equal(removed.statusCode, 409);
  assert.equal(removed.json().error, "ENROLLMENT_REQUIRED");
  const newEnrollment = ok(await f.post("/api/v1/players/join", { user: "Bot" }, f.apiHeaders));
  assert.equal(newEnrollment.member.teamId, bot.member.teamId);
  assert.notEqual(newEnrollment.member.id, bot.member.id);
});

test("ending an operator-paused match unlocks setup policies without clearing the operator pause", async (t) => {
  const f = await race(t);
  ok(await f.post("/api/v1/admin/competition", { action: "pause" }));
  ok(await f.host(f.a, "endMatch"));
  assert.equal((await f.state()).rulesFrozen, false);
  ok(await f.post("/api/v1/admin/control-policy", { moveDistance: 11, moveLocked: true }));
  const state = await f.state();
  assert.equal(state.pauseAuthority, "admin");
  assert.equal(state.controlPolicy.moveDistance, 11);
  assert.equal((await f.host(f.a, "start")).json().error, "ADMIN_PAUSED");
});

test("late racing guests drive immediately without changing existing teams, host or round", async (t) => {
  const f = await race(t);
  const before = await f.state();
  const existingTeams = before.membership.roster.map(({ id, teamId }) => ({ id, teamId }));
  const late = await f.guest("Late guest");
  assert.equal(late.state.phase, "ACTIVE");
  assert.equal(late.state.isHost, false);
  const afterJoin = await f.state();
  assert.equal(afterJoin.phase, "RACING");
  assert.equal(afterJoin.roundId, before.roundId);
  assert.equal(afterJoin.membership.host.id, before.membership.host.id);
  for (const member of existingTeams)
    assert.equal(afterJoin.membership.roster.find(({ id }) => id === member.id).teamId, member.teamId);
  assert.equal(afterJoin.membership.roster.length, existingTeams.length + 1);
  const receipt = ok(await f.post("/api/v1/mobile/commands", command(late.state, {
    command: "forward", distance: 5,
  }), late.headers), 202);
  assert.equal(receipt.cartId, late.state.teamId);
  f.tick(20);
  assert.equal(f.app.game.players.get("name:late guest").acceptedCount, 1);
  assert.ok(["completed", "blocked"].includes(f.app.game.results.get(receipt.id).status));
});


test("bearer use of a mobile identity requires integration enrollment and keeps the same team/cooldown", async (t) => {
  const f=await race(t);
  const state=await f.controller(f.a);
  const body=command(state,{command:'honk',user:'Alex'});
  const denied=await f.post('/api/v1/commands',body,f.apiHeaders);
  assert.equal(denied.statusCode,409);assert.equal(denied.json().error,'ENROLLMENT_REQUIRED');
  assert.equal((await f.controller(f.a)).nextAllowedAt,0);
  const joined=ok(await f.post('/api/v1/players/join',{user:'Alex'},f.apiHeaders));
  assert.equal(joined.member.teamId,state.teamId);
  const accepted=ok(await f.post('/api/v1/commands',command(joined.context,{command:'honk',user:'Alex'}),f.apiHeaders),202);
  assert.equal((await f.controller(f.a)).nextAllowedAt,accepted.nextAllowedAt);
  assert.equal(f.app.game.members.memberForKey('name:alex').integration,true);
});


test("VS storage failure reports ERROR and readiness failure without continuing simulation or management", async (t) => {
  const f=await race(t),runtime=f.app.game;
  const before=structuredClone(runtime.engine.world.carts);
  const save=runtime.store.saveSetting.bind(runtime.store);
  runtime.store.saveSetting=(key,value)=>{if(key==='competition')throw Error('isolated storage failure');return save(key,value)};
  assert.throws(()=>runtime.engine.persist(),error=>error.error==='STORAGE_UNAVAILABLE');
  assert.equal((await f.app.inject({url:'/readyz'})).statusCode,503);
  assert.equal((await f.state()).phase,'ERROR');
  f.tick(120);assert.deepEqual(runtime.engine.world.carts,before);
  const pause=await f.post('/api/v1/admin/competition',{action:'pause'});
  assert.equal(pause.statusCode,503);
});


test("forcing VS saves off replaces a configured enabled setup before the next Start", async (t) => {
  const f=await fixture(t);await f.mode();
  const a=await f.guest('Alex');await f.guest('Blair');
  ok(await f.host(a,'configure',{rules:{gooseEnabled:true}}));
  ok(await f.post('/api/v1/admin/control-policy',{gooseLockedOff:true}));
  ok(await f.host(a,'start'));
  assert.equal((await f.state()).rules.gooseEnabled,false);
});


test("server-admin competitive removal revokes mobile sessions and integration enrollment", async (t) => {
  const f=await fixture(t);await f.mode();const a=await f.guest('Alex');
  const bot=ok(await f.post('/api/v1/players/join',{user:'Bot'},f.apiHeaders));
  ok(await f.post('/api/v1/admin/competition',{action:'remove',targetId:bot.member.id}));
  ok(await f.post('/api/v1/admin/competition',{action:'remove',targetId:a.state.memberId}));
  assert.equal((await f.state()).membership.roster.length,0);
  assert.equal((await f.app.inject({url:'/api/v1/mobile/state',headers:a.headers})).statusCode,401);
});


test("pausing racing never unlocks teams, but paused result intermission permits team management without unlocking rules", async (t)=>{
  const f=await race(t);
  ok(await f.host(f.a,'pause'));
  assert.equal((await f.host(f.a,'team',{targetId:f.b.state.memberId,teamId:'red'})).statusCode,409);
  ok(await f.host(f.a,'endRound'));
  const result=await f.state();assert.equal(result.phase,'PAUSED');assert.equal(result.pausedPhase,'ROUND_RESULT');
  ok(await f.host(f.a,'team',{targetId:f.b.state.memberId,teamId:'red'}));
  assert.equal((await f.controller(f.b)).teamId,'red');
  assert.equal((await f.host(f.a,'configure',{rules:{moveDistance:9}})).statusCode,409);
  assert.equal((await f.state()).rules.moveDistance,result.rules.moveDistance);
  assert.deepEqual((await f.state()).scores,result.scores);
});


test("paused VS fall reactions use the frozen cart fall time rather than wall-clock absence", async (t)=>{
  const f=await race(t);
  f.app.game.engine.world.course.platforms=[];
  f.tick(31);
  const fallen=(await f.state()).carts.find(c=>c.id===f.b.state.teamId);
  assert.equal(fallen.phase,'FALLING');
  ok(await f.host(f.a,'pause'));f.advance(20000);
  ok(await f.post('/api/v1/mobile/reactions',{reaction:'😂'},f.b.headers));
  const reaction=(await f.state()).mobile.reactions.at(-1);
  assert.equal(reaction.position.x,fallen.cart.x);
  assert.equal(reaction.position.z,fallen.cart.z);
  const expected=6.5-Math.min(28,(fallen.phaseElapsedMs/1000)**2*12);
  assert.ok(Math.abs(reaction.position.y-expected)<1e-8);
});
