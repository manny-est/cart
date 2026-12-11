import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { Store } from "../src/store.mjs";
import { createApp } from "../src/server.mjs";
import { readConfig } from "../src/config.mjs";
const cookie = (r) =>
  []
    .concat(r.headers["set-cookie"] ?? [])
    .find(
      (v) =>
        v.includes("_session=") ||
        v.includes("_guest=") ||
        v.includes("_join="),
    )
    ?.split(";")[0];
const ok = (r, status = 200) => {
  assert.equal(r.statusCode, status, r.body);
  return r.json();
};
async function fixture(t, namespace = "cart") {
  const config = readConfig({
    ADMIN_PASSWORD: randomBytes(24).toString("hex"),
    API_TOKEN: randomBytes(24).toString("hex"),
    COOKIE_NAMESPACE: namespace,
    MOBILE_JOIN_ENABLED: "true",
  });
  let now = 10000;
  const app = await createApp(config, {
    store: new Store(":memory:"),
    loop: false,
    clock: () => now,
    mobileClock: () => now,
  });
  t.after(() => app.close());
  const login = await app.inject({
      method: "POST",
      url: "/api/v1/admin/login",
      payload: { password: config.adminPassword },
    }),
    ac = cookie(login),
    s = ok(
      await app.inject({ url: "/api/v1/admin/state", headers: { cookie: ac } }),
    ),
    ah = { cookie: ac, "x-csrf-token": s.csrfToken };
  const post = (path, payload, headers = ah) =>
    app.inject({ method: "POST", url: "/api/v1/" + path, payload, headers });
  ok(await post("admin/mode", { mode: "crane" }));
  const guest = async (name) => {
    const bootstrap = await app.inject({ url: "/api/v1/mobile/session" }),
      r = await post(
        "mobile/join",
        { name },
        { cookie: cookie(bootstrap), "x-csrf-token": ok(bootstrap).csrfToken },
      ),
      v = ok(r);
    return {
      headers: {
        cookie: []
          .concat(r.headers["set-cookie"])
          .find((v) => v.startsWith(namespace + "_guest="))
          .split(";")[0],
        "x-csrf-token": v.csrfToken,
      },
      state: v.state,
    };
  };
  const controller = async (g) =>
    ok(await app.inject({ url: "/api/v1/mobile/state", headers: g.headers }));
  const host = async (g, action, extra = {}) =>
    post(
      "mobile/host",
      { action, context: (await controller(g)).membership.context, ...extra },
      g.headers,
    );
  const tick = (s) => {
    for (let i = 0; i < s * 60; i++) {
      now += 1000 / 60;
      app.game.step(1 / 60);
    }
  };
  const command = (state, command, params = {}, id = randomUUID()) => ({
    requestId: id,
    expectedMode: "crane",
    expectedModeEpoch: state.modeEpoch,
    expectedRoundId: state.roundId,
    expectedAttemptId: state.attemptId,
    payload: { command, ...params },
  });
  return {
    app,
    post,
    guest,
    controller,
    host,
    tick,
    command,
    config,
    ah,
    api: { authorization: `Bearer ${config.apiToken}` },
  };
}
test("Crane mobile host transfer revokes authority without changing shared turn or physics", async (t) => {
  const f = await fixture(t),
    a = await f.guest("A"),
    b = await f.guest("B");
  assert.equal(a.state.isHost, true);
  assert.equal(a.state.cargo,undefined);assert.equal(a.state.events,undefined);assert.equal(a.state.job.deck,undefined);
  assert.equal(b.state.isHost, false);
  ok(await f.host(a, "start"));
  f.tick(3.1);
  const s = await f.controller(a);
  ok(await f.post("mobile/commands", f.command(s, "grab"), a.headers), 202);
  const body = (app) => app.game.crane.w.holding;
  const held = body(f.app);
  assert.ok(held === null);
  f.tick(0.1);
  assert.ok(body(f.app));
  ok(
    await f.host(a, "transfer", { targetId: (await f.controller(b)).memberId }),
  );
  ok(await f.host(a, "pause"), 403);
  assert.ok((await f.controller(b)).isHost);
  ok(
    await f.post(
      "mobile/commands",
      f.command(await f.controller(a), "raise"),
      a.headers,
    ),
    429,
  );
  assert.ok(body(f.app));
});
test("wrong epoch and exact locks reject without cooldown; enrollment never grants host", async (t) => {
  const f = await fixture(t);
  ok(
    await f.post("admin/crane-policy", {
      horizontal: 5,
      horizontalLocked: true,
    }),
  );
  const g = await f.guest("Phone");
  ok(await f.host(g, "start"));
  f.tick(3.1);
  const s = await f.controller(g),
    bad = f.command(s, "moveLeft", { distance: 4 });
  ok(await f.post("mobile/commands", bad, g.headers), 409);
  assert.equal((await f.controller(g)).nextAllowedAt, 0);
  bad.payload.distance = 5;
  bad.expectedModeEpoch = "old";
  ok(await f.post("mobile/commands", bad, g.headers), 409);
  const joined = ok(await f.post("players/join", { user: "Robot" }, f.api));
  assert.equal(joined.member.host, false);
  assert.equal(joined.context.expectedMode, "crane");
  ok(
    await f.post(
      "commands",
      {
        ...joined.context,
        payload: { command: "rotateLeft", angleDeg: 90, user: "Robot" },
      },
      f.api,
    ),
    202,
  );
  assert.equal(
    f.app.game.members.hostSessionId,
    f.app.game.members.sessions.keys().next().value,
  );
});
test("accepted identical Crane retry survives Cart switch, changed intention conflicts", async (t) => {
  const f = await fixture(t),
    g = await f.guest("Pilot");
  ok(await f.host(g, "start"));
  f.tick(3.1);
  const body = f.command(await f.controller(g), "grab"),
    receipt = ok(await f.post("mobile/commands", body, g.headers), 202);
  f.tick(0.1);
  ok(await f.post("admin/crane", { action: "pause" }));
  const before = f.app.game.coop.world.level;
  ok(await f.post("admin/mode", { mode: "coop" }));
  assert.equal(f.app.game.coop.world.level, before);
  assert.deepEqual(
    ok(await f.post("mobile/commands", body, g.headers), 202),
    receipt,
  );
  ok(
    await f.post(
      "mobile/commands",
      { ...body, payload: { command: "release" } },
      g.headers,
    ),
    409,
  );
  ok(await f.post("admin/mode", { mode: "crane" }));
  assert.equal(f.app.game.crane.w.phase, "PAUSED");
  ok(await f.host(g, "resume"), 403);
  ok(await f.post("admin/crane", { action: "resume" }));
  assert.equal(f.app.game.crane.w.phase, "LOADING");
});
test("preview admin and guest cookies use separate names; regular names cannot authenticate", async (t) => {
  const f = await fixture(t, "crane_review"),
    g = await f.guest("Preview");
  assert.ok(f.ah.cookie.startsWith("crane_review_session="));
  assert.ok(g.headers.cookie.startsWith("crane_review_guest="));
  ok(
    await f.app.inject({
      url: "/api/v1/admin/state",
      headers: {
        cookie: f.ah.cookie.replace("crane_review_session", "cart_session"),
      },
    }),
    401,
  );
  ok(
    await f.app.inject({
      url: "/api/v1/mobile/state",
      headers: {
        cookie: g.headers.cookie.replace("crane_review_guest", "cart_guest"),
      },
    }),
    401,
  );
  assert.equal((await f.controller(g)).name, "Preview");
});
test("host game selection is denied by default, enabled only at safe boundaries", async (t) => {
  const f = await fixture(t),
    g = await f.guest("Host");
  ok(await f.host(g, "mode", { mode: "vs" }), 403);
  ok(
    await f.post("admin/mode-policy", {
      available: ["coop", "vs", "crane"],
      allowHostSelection: true,
    }),
  );
  ok(await f.host(g, "start"));
  f.tick(3.1);
  ok(await f.host(g, "mode", { mode: "vs" }), 409);
  ok(await f.host(g, "endRound"));
  ok(await f.host(g, "mode", { mode: "vs" }));
  assert.equal(f.app.game.mode, "vs");
  assert.equal((await f.controller(g)).isHost, true);
});

test("populated Cart saves and coherent held Crane checkpoint survive file-backed process replacement", async (t) => {
  const { mkdtempSync, rmSync } = await import("node:fs"),
    { tmpdir } = await import("node:os"),
    { join } = await import("node:path");
  const dir = mkdtempSync(join(tmpdir(), "cart-crane-migrate-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, "cart.sqlite");
  const config = readConfig({
    ADMIN_PASSWORD: randomBytes(24).toString("hex"),
    API_TOKEN: randomBytes(24).toString("hex"),
  });
  let first = await createApp(config, { store: new Store(path), loop: false });
  const original = structuredClone(first.game.coop.world.course),
    run = first.game.world.runId;
  first.game.coop.gooseAchievement = true;
  first.game.store.saveSetting("gooseAchievement", true);
  first.game.setMode("crane");
  first.game.enroll({ user: "Persisted loader" });
  first.game.management({ action: "start" });
  for (let i = 0; i < 190; i++) first.game.step(1 / 60);
  const receipt = first.game.admit({
    ...first.game.crane.context(),
    payload: { user: "Persisted loader", command: "grab" },
  });
  first.game.step(1 / 60);
  assert.ok(first.game.crane.w.holding);
  first.game.persist();
  const saved = first.game.crane.snapshot(),
    nextAllowed = first.game.players.get("name:persisted loader").nextAllowedAt;
  await first.close();
  const second = await createApp(config, {
    store: new Store(path),
    loop: false,
  });
  t.after(() => second.close());
  assert.equal(second.game.mode, "crane");
  assert.equal(second.game.crane.w.phase, "PAUSED");
  assert.equal(second.game.crane.w.holding, saved.holding);
  assert.equal(second.game.crane.w.cargo.length, saved.cargo.length);
  assert.equal(second.game.members.members.size, 0);
  assert.equal(second.game.members.hostSessionId, null);
  assert.equal(
    second.game.players.get("name:persisted loader").nextAllowedAt,
    nextAllowed,
  );
  assert.deepEqual(second.game.coop.world.course, original);
  assert.equal(second.game.world.runId, run);
  assert.equal(second.game.gooseAchievement, true);
  assert.equal(second.game.results.has(receipt.id), false);
});

 test('host cannot end a Crane round before it starts or repeat a committed end',async t=>{const f=await fixture(t),g=await f.guest('Phase host');ok(await f.host(g,'endRound'),409);assert.equal(f.app.game.crane.w.phase,'LOBBY');ok(await f.host(g,'start'));ok(await f.host(g,'endRound'));const result=f.app.game.crane.w.result.id;ok(await f.host(g,'endRound'),409);assert.equal(f.app.game.crane.w.result.id,result)});

 test('a pre-pause unaccepted press cannot execute after Resume or spend a fresh turn',async t=>{const f=await fixture(t),g=await f.guest('Paused pilot');ok(await f.host(g,'start'));f.tick(3.1);const old=f.command(await f.controller(g),'raise');ok(await f.host(g,'pause'));ok(await f.host(g,'resume'));const s=await f.controller(g);ok(await f.post('mobile/commands',old,g.headers),409);assert.equal((await f.controller(g)).nextAllowedAt,0);ok(await f.post('mobile/commands',f.command(s,'raise'),g.headers),202)});

 test('independent server motion updates retain other defaults and durably preserve the selected practice target',async t=>{const f=await fixture(t),g=await f.guest('Practice host');ok(await f.host(g,'configure',{rules:{target:1,minutes:3}}));ok(await f.post('admin/crane-policy',{hoist:4,hoistLocked:true}));ok(await f.post('admin/crane-policy',{horizontal:7,horizontalLocked:true}));assert.equal(f.app.game.crane.policy.hoist,4);assert.equal(f.app.game.crane.policy.hoistLocked,true);const saved=f.app.game.store.setting('crane');assert.equal(saved.setupRules.target,1);assert.equal(saved.setupRules.minutes,3);assert.equal(saved.setupRules.horizontal,7);assert.equal(saved.setupRules.hoist,4);ok(await f.host(g,'start'));assert.equal(f.app.game.crane.w.rules.target,1);assert.equal(f.app.game.crane.w.rules.horizontal,7)});

 test('a failed policy/scene transaction leaves both saved policy and practice setup unchanged',async t=>{const f=await fixture(t),g=await f.guest('Atomic host');ok(await f.host(g,'configure',{rules:{target:1}}));const store=f.app.game.store,before=structuredClone(f.app.game.crane.policy),saved=store.setting('crane');store.db.exec("CREATE TRIGGER crane_write_failure BEFORE UPDATE ON settings WHEN NEW.key='crane' BEGIN SELECT RAISE(ABORT,'isolated storage failure'); END");assert.throws(()=>f.app.game.setCranePolicy({horizontal:7,horizontalLocked:true}));assert.deepEqual(f.app.game.crane.policy,before);assert.deepEqual(store.setting('crane'),saved);assert.equal(store.setting('cranePolicy',null),null);store.db.exec('DROP TRIGGER crane_write_failure');ok(await f.post('admin/crane-policy',{horizontal:7,horizontalLocked:true}));assert.equal(store.setting('crane').setupRules.horizontal,7);assert.equal(store.setting('cranePolicy').horizontal,7)});

test('only the current Host can launch practice and it keeps the ordinary personal cooldown',async t=>{
 const f=await fixture(t),a=await f.guest('Practice Host'),b=await f.guest('Practice Guest');
 ok(await f.host(b,'practice'),403);ok(await f.host(a,'practice'));
 const round=f.app.game.crane.w.roundId;assert.equal(f.app.game.crane.w.practice,true);assert.equal(f.app.game.crane.w.rules.target,2);
 f.tick(3.2);ok(await f.post('mobile/commands',f.command(await f.controller(a),'grab'),a.headers),202);
 ok(await f.post('mobile/commands',f.command(await f.controller(a),'raise',{distance:2}),a.headers),429);
 ok(await f.host(a,'practice'),409);assert.equal(f.app.game.crane.w.roundId,round);
});

test('server locks changed after practice also govern the restored normal setup',async t=>{
 const f=await fixture(t),a=await f.guest('Restore Host');ok(await f.host(a,'practice'));ok(await f.host(a,'endRound'));
 ok(await f.post('admin/crane-policy',{horizontal:7,horizontalLocked:true}));ok(await f.host(a,'next'));
 assert.equal(f.app.game.crane.w.rules.target,10);assert.equal(f.app.game.crane.w.rules.horizontal,7);assert.equal(f.app.game.crane.w.rules.horizontalLocked,true);
});

test('accepted diagnostics exclude the current run but old receipts cannot taint a later Host retry',async t=>{
 const f=await fixture(t),a=await f.guest('Record Host');ok(await f.host(a,'start'));f.tick(3.2);
 assert.equal(f.app.game.crane.w.runInfo.kind,'normal');const body={...f.command(await f.controller(a),'raise',{distance:2}),payload:{command:'raise',distance:2,user:'Record diagnostic'}};
 const receipt=ok(await f.post('admin/commands',body),202);assert.equal(f.app.game.crane.w.runInfo.kind,'admin-test');
 ok(await f.host(a,'endRound'));ok(await f.host(a,'retry'));assert.equal(f.app.game.crane.w.runInfo.kind,'normal');
 const retry=ok(await f.post('admin/commands',body),202);assert.equal(retry.id,receipt.id);assert.equal(f.app.game.crane.w.runInfo.kind,'normal');
});

test('a normal Host completion writes a crew record and retry compares against the same job',async t=>{
 const f=await fixture(t),a=await f.guest('Crew Record Host');ok(await f.host(a,'configure',{rules:{target:1}}));
 const finish=()=>{const c=f.app.game.crane,b=[...c.bodies.values()][0],p=c.w.job.reference[0];b.position.set(p.x,1,p.z);b.velocity.setZero();b.angularVelocity.setZero();f.tick(2.2);assert.equal(c.w.phase,'SUCCESS');};
 ok(await f.host(a,'start'));f.tick(3.2);finish();const first=f.app.game.crane.w.result.records;
 assert.equal(first.eligible,true);assert.equal(first.previous,null);
 ok(await f.host(a,'retry'));f.tick(3.2);finish();const second=f.app.game.crane.w.result.records;
 assert.equal(second.key,first.key);assert.equal(second.previous.wins,1);assert.equal(second.best.wins,2);
});

test('Retry cannot replay old frozen units through a newly enforced server lock',async t=>{
 const f=await fixture(t),a=await f.guest('Locked Retry Host');ok(await f.host(a,'start'));ok(await f.host(a,'endRound'));
 ok(await f.post('admin/crane-policy',{horizontal:7,horizontalLocked:true}));
 const round=f.app.game.crane.w.roundId;ok(await f.host(a,'retry'),409);assert.equal(f.app.game.crane.w.roundId,round);
 ok(await f.host(a,'next'));assert.equal(f.app.game.crane.w.rules.horizontal,7);
});

test('ordinary admin round management does not disqualify a crew, while forced test restart does',async t=>{
 const f=await fixture(t);await f.guest('Admin Managed Crew');ok(await f.post('admin/crane',{action:'start'}));
 assert.equal(f.app.game.crane.w.runInfo.kind,'normal');f.app.game.admin('restart');assert.equal(f.app.game.crane.w.runInfo.kind,'admin-test');
});
