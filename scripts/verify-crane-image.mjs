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
  console.log(
    JSON.stringify({
      passed: true,
      image,
      checks: [
        "persisted join presentation after container replacement",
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
