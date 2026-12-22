import { execFileSync } from "node:child_process";
import { randomUUID, randomBytes } from "node:crypto";
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
const image = process.argv[2];
assert.ok(image, "Supply a local review image");
const name = `cart-crane-verify-${randomUUID().slice(0, 8)}`,
  volume = name + "-data",
  password = randomBytes(24).toString("hex"),
  token = randomBytes(24).toString("hex");
const docker = (args) =>
  execFileSync("docker", args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
let base, auth;
async function req(path, body, headers = {}) {
  const r = await fetch(base + path, {
    method: body ? "POST" : "GET",
    headers: { "content-type": "application/json", ...headers },
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(5000),
  });
  return { r, data: await r.json() };
}
async function login() {
  const { r } = await req("/api/v1/admin/login", { password });
  assert.equal(r.status, 200);
  const cookie = r.headers.getSetCookie()[0].split(";")[0],
    s = await req("/api/v1/admin/state", null, { cookie });
  auth = { cookie, "x-csrf-token": s.data.csrfToken };
}
async function admin(path, body) {
  const v = await req("/api/v1/admin/" + path, body, auth);
  assert.equal(v.r.status, 200, v.data.error);
  return v.data;
}
async function start() {
  docker([
    "run",
    "-d",
    "--name",
    name,
    "--read-only",
    "--cap-drop=ALL",
    "--security-opt=no-new-privileges",
    "--memory=384m",
    "--cpus=1",
    "--pids-limit=128",
    "--network=bridge",
    "-p",
    "127.0.0.1::3000",
    "-v",
    volume + ":/data",
    "-e",
    "MOBILE_JOIN_ENABLED=true",
    "-e", "MOBILE_MAX_PLAYERS=17",
    "-e", "MOBILE_SESSION_HOURS=2",
    "-e", "REVIEW_LABEL=custom reset fixture",
    "-e",
    "ADMIN_PASSWORD=" + password,
    "-e",
    "API_TOKEN=" + token,
    image,
  ]);
  const bindings = JSON.parse(docker(["inspect", name]))[0].NetworkSettings
    .Ports["3000/tcp"];
  base = "http://127.0.0.1:" + bindings[0].HostPort;
  for (let i = 0; i < 100; i++) {
    try {
      if ((await req("/readyz")).r.ok) return;
    } catch {}
    await delay(100);
  }
  throw Error("Review image did not become ready");
}
try {
  docker(["volume", "create", volume]);
  await start();
  await login();
  const coop = (await req("/api/v1/state")).data;
  assert.equal(coop.mobile.joinMode, "qr");
  assert.equal((await admin("mobile", { joinMode: "link" })).joinMode, "link");
  await admin("mode", { mode: "crane" });
  await req(
    "/api/v1/players/join",
    { user: "Image loader" },
    { authorization: "Bearer " + token },
  );
  await admin("crane", { action: "start" });
  await delay(3200);
  let s = (await req("/api/v1/state")).data;
  const body = {
    requestId: randomUUID(),
    expectedMode: "crane",
    expectedModeEpoch: s.modeEpoch,
    expectedRoundId: s.roundId,
    expectedAttemptId: s.attemptId,
    payload: { user: "Image loader", command: "grab" },
  };
  assert.equal(
    (await req("/api/v1/commands", body, { authorization: "Bearer " + token }))
      .r.status,
    202,
  );
  await delay(100);
  await admin("crane", { action: "pause" });
  s = (await req("/api/v1/state")).data;
  assert.ok(s.crane.holding);
  docker(["stop", "-t", "10", name]);
  docker(["rm", name]);
  await start();
  assert.equal((await req("/api/v1/admin/state", null, auth)).r.status, 401);
  await login();
  const restored = (await req("/api/v1/state")).data;
  assert.equal(restored.phase, "PAUSED");
  assert.equal(restored.mobile.joinMode, "link");
  assert.equal((await admin("mobile", { joinMode: "qr" })).joinMode, "qr");
  assert.equal(restored.crane.holding, s.crane.holding);
  assert.equal(restored.cargo.length, s.cargo.length);
  assert.notEqual(restored.modeEpoch, s.modeEpoch);
  assert.equal(restored.membership.roster.length, 0);
  assert.equal(restored.pauseAuthority, "admin");
  assert.equal(
    (await req("/api/v1/commands", body, { authorization: "Bearer " + token }))
      .r.status,
    409,
  );
  await admin("mode", { mode: "coop" });
  const after = (await req("/api/v1/state")).data;
  assert.deepEqual(after.course, coop.course);
  assert.equal(after.runId, coop.runId);
  assert.equal(after.level, coop.level);
  // Destructive checks are confined to this uniquely owned disposable volume.
  await admin("mobile", {enabled:true, joinMode:"link"});
  const bootstrap=await req("/api/v1/mobile/session");
  const joinCookie=bootstrap.r.headers.getSetCookie().find(c=>c.startsWith("cart_join=")).split(';')[0];
  const joined=await req("/api/v1/mobile/join",{name:"Reset image crew"},{cookie:joinCookie,"x-csrf-token":bootstrap.data.csrfToken});
  assert.equal(joined.r.status,200);
  const guestHeaders={cookie:joined.r.headers.getSetCookie().find(c=>c.startsWith("cart_guest=")).split(';')[0],"x-csrf-token":joined.data.csrfToken};
  docker(['exec',name,'node','--input-type=module','-e',"import{DatabaseSync}from'node:sqlite';const db=new DatabaseSync('/data/cart.sqlite');db.prepare('INSERT INTO crane_records VALUES(?,?)').run('image-reset-record','{}');db.close();"]);
  assert.equal((await req('/api/v1/admin/actions',{action:'resetGameState'},auth)).r.status,400);
  await admin('actions',{action:'resetGameState',confirmation:'RESET GAME STATE'});
  const fresh=(await req('/api/v1/state')).data;
  assert.notEqual(fresh.runId,after.runId);assert.equal(fresh.level,1);assert.equal(fresh.gooseAchievement,false);assert.equal(fresh.mobile.joinMode,'qr');assert.equal(fresh.mobile.enabled,false);assert.equal(fresh.mobile.capacity,50);assert.equal(fresh.reviewLabel,'');
  const continuing=await req('/api/v1/mobile/state',null,guestHeaders);
  assert.equal(continuing.r.status,403);
  await admin('mobile',{enabled:true});
  assert.equal((await req('/api/v1/mobile/state',null,guestHeaders)).r.status,401);
  const audit=(await req('/api/v1/admin/state',null,auth)).data.lastGameReset;
  assert.equal(audit.command,'resetGameState');
  const recordCount=docker(['exec',name,'node','--input-type=module','-e',"import{DatabaseSync}from'node:sqlite';const db=new DatabaseSync('/data/cart.sqlite');console.log(db.prepare('SELECT count(*) AS n FROM crane_records').get().n);db.close();"]);
  assert.equal(recordCount,'0');
  docker(['stop','-t','10',name]);docker(['rm',name]);await start();await login();
  assert.equal((await req('/api/v1/admin/state',null,auth)).data.lastGameReset.id,audit.id);
  assert.equal((await req('/api/v1/admin/state',null,auth)).data.players.length,0);
  await admin('mode',{mode:'crane'});
  const resetCrane=(await req('/api/v1/state')).data;
  assert.equal(resetCrane.phase,'LOBBY');assert.equal(resetCrane.job.index,1);assert.equal(resetCrane.lost,0);assert.equal(resetCrane.mobile.joinMode,'qr');assert.equal(resetCrane.mobile.enabled,false);assert.equal(resetCrane.mobile.capacity,50);
  assert.equal((await req('/api/v1/admin/state',null,auth)).data.mobile.sessionHours,8);
  console.log(
    JSON.stringify({
      passed: true,
      image,
      checks: [
        "persisted join presentation after container replacement",
        "factory reset confirmation, guest revocation, shipped settings, records purge and replacement persistence",
        "local image Crane pickup",
        "coherent held volume replacement",
        "fresh context and revoked sessions",
        "operator pause retained",
        "unchanged inactive Cart save",
      ],
    }),
  );
} finally {
  try {
    docker(["rm", "-f", name]);
  } catch {}
  try {
    docker(["volume", "rm", volume]);
  } catch {}
}
