// Portable verification: only uniquely named temporary containers and one owned volume.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const image = process.argv[2];
if (!image) throw Error("Usage: node scripts/verify-image.mjs IMAGE");
const name = "cart-release-" + randomBytes(5).toString("hex"),
  volume = name + "-data",
  backup = mkdtempSync(join(process.env.CART_VERIFY_TMPDIR ?? tmpdir(), name));
const credentials = {
  ADMIN_PASSWORD: randomBytes(24).toString("hex"),
  API_TOKEN: randomBytes(24).toString("hex"),
};
const env = { ...process.env, ...credentials };
let url, cookie, csrf;
let stage = "image metadata";
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
function docker(args, options = {}) {
  return execFileSync("docker", args, {
    encoding: "utf8",
    env,
    stdio: ["pipe", "pipe", "pipe"],
    ...options,
  });
}
async function request(path, body, headers = {}) {
  return fetch(url + path, {
    method: body ? "POST" : "GET",
    headers: {
      Connection: "close",
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...headers,
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
}
async function state() {
  return request("/api/v1/state").then((r) => r.json());
}
async function login() {
  const response = await request("/api/v1/admin/login", {
    password: credentials.ADMIN_PASSWORD,
  });
  assert.equal(response.status, 200);
  cookie = response.headers.get("set-cookie").split(";")[0];
  const data = await request("/api/v1/admin/state", null, { cookie }).then(
    (r) => r.json(),
  );
  csrf = data.csrfToken;
  return data;
}
async function action(action, extra = {}) {
  const response = await request(
    "/api/v1/admin/actions",
    { action, ...extra },
    { cookie, "X-CSRF-Token": csrf },
  );
  assert.equal(response.status, 200);
  return response.json();
}
async function mobileJoin(name) {
  const bootstrap = await request("/api/v1/mobile/session");
  const b = await bootstrap.json();
  const challenge = bootstrap.headers
    .getSetCookie()
    .find((x) => x.startsWith("cart_join="))
    .split(";")[0];
  const joined = await request(
    "/api/v1/mobile/join",
    { name },
    { cookie: challenge, "X-CSRF-Token": b.csrfToken },
  );
  assert.equal(joined.status, 200);
  const data = await joined.json();
  return {
    cookie: joined.headers
      .getSetCookie()
      .find((x) => x.startsWith("cart_guest="))
      .split(";")[0],
    "X-CSRF-Token": data.csrfToken,
  };
}
async function mobileEnable(enabled) {
  const r = await request(
    "/api/v1/admin/mobile",
    { enabled },
    { cookie, "X-CSRF-Token": csrf },
  );
  assert.equal(r.status, 200);
}
async function command(
  command,
  user = randomUUID(),
  params = {},
  requestId = randomUUID(),
) {
  const body = { requestId, payload: { command, user, ...params } };
  const response = await request("/api/v1/commands", body, {
    Authorization: `Bearer ${credentials.API_TOKEN}`,
  });
  return { status: response.status, data: await response.json(), body };
}
async function until(check, timeoutMs = 6000) {
  for (let i = 0; i < Math.ceil(timeoutMs / 30); i++) {
    if (await check()) return;
    await delay(30);
  }
  throw Error("Verification timed out");
}
async function settle(id) {
  let result;
  await until(async () => {
    result = await request("/api/v1/commands/" + id).then((r) => r.json());
    return result.status !== "accepted";
  });
  return result;
}
function locate() {
  const ports = JSON.parse(
    docker(["inspect", name, "--format", "{{json .NetworkSettings.Ports}}"]),
  );
  url = "http://127.0.0.1:" + ports["3000/tcp"][0].HostPort;
}
async function start(settings = {}) {
  try {
    docker(["rm", "-f", name]);
  } catch {}
  docker([
    "run",
    "-d",
    "--name",
    name,
    "--network",
    "bridge",
    "-p",
    "127.0.0.1::3000",
    "--mount",
    `type=volume,source=${volume},target=/data`,
    "--read-only",
    "--cap-drop",
    "ALL",
    "--security-opt",
    "no-new-privileges:true",
    "-e",
    "ADMIN_PASSWORD",
    "-e",
    "API_TOKEN",
    "-e",
    `USE_USER_GUID=${settings.guid ?? false}`,
    "-e",
    "LOGO_ENABLED=true",
    "-e",
    `USER_COMMAND_COOLDOWN_SECONDS=${settings.cooldown ?? 60}`,
    settings.image ?? image,
  ]);
  locate();
  await until(async () => {
    try {
      return (await request("/readyz")).ok;
    } catch {
      return false;
    }
  });
}
try {
  const labels = JSON.parse(
    docker(["image", "inspect", image, "--format", "{{json .Config.Labels}}"]),
  );
  assert.equal(labels["org.opencontainers.image.licenses"], "MIT");
  assert.equal(
    labels["org.opencontainers.image.source"],
    "https://github.com/manny-est/cart",
  );
  assert.ok(labels["org.opencontainers.image.version"]);
  assert.ok(labels["org.opencontainers.image.revision"]);
  if (process.env.GITHUB_SHA)
    assert.equal(
      labels["org.opencontainers.image.revision"],
      process.env.GITHUB_SHA,
    );
  const scan = `import fs from 'node:fs';import assert from 'node:assert/strict';
 assert.ok(!fs.existsSync('/app/.env'));assert.deepEqual(fs.readdirSync('/data'),[]);
 function scan(dir){for(const item of fs.readdirSync(dir,{withFileTypes:true})){const p=dir+'/'+item.name;if(item.isDirectory())scan(p);else{assert.ok(!/\\.sqlite|\\.env$/.test(p));const text=fs.readFileSync(p,'utf8');assert.ok(!text.includes('/home/'));assert.ok(!/dckr_pat_[A-Za-z0-9_-]+/.test(text));}}}scan('/app/src');scan('/app/dist');`;
  docker([
    "run",
    "--rm",
    "--network",
    "none",
    "--entrypoint",
    "node",
    image,
    "--input-type=module",
    "-e",
    scan,
  ]);
  stage = "initial startup";
  docker(["volume", "create", volume]);
  if (process.env.CART_UPGRADE_FROM) {
    stage = "upgrade from previous published version";
    await start({ image: process.env.CART_UPGRADE_FROM });
    await login();
    await action("newRun", { seed: "upgrade-fixture" });
    assert.equal((await command("honk", "Upgrade player")).status, 202);
    const old = await state();
    const savedBanner = await request(
      "/api/v1/admin/banner",
      { enabled: true, text: "Upgrade fixture" },
      { cookie, "X-CSRF-Token": csrf },
    );
    assert.equal(savedBanner.status, 200);
    await start();
    const upgraded = await state();
    assert.equal(upgraded.runId, old.runId);
    assert.deepEqual(upgraded.course, old.course);
    assert.equal(upgraded.falls, old.falls);
    assert.equal(upgraded.presentation.banner.text, "Upgrade fixture");
    const admin = await login();
    assert.equal(
      admin.players.find((p) => p.name === "Upgrade player").acceptedCount,
      1,
    );
    assert.equal((await command("honk", "Upgrade player")).status, 429);
    assert.equal(upgraded.mobile.enabled, false);
  }
  await start();
  await login();
  await action("newRun", { seed: "release-verification" });
  stage = "banner, branding and inspector";
  assert.equal((await state()).battery.remainingSeconds, 420);
  assert.equal((await state()).battery.started, false);
  assert.equal((await request("/branding/roof-logo")).status, 200);
  let bannerSaved = await request(
    "/api/v1/admin/banner",
    { enabled: true, text: "Join the shared game." },
    { cookie, "X-CSRF-Token": csrf },
  );
  assert.equal(bannerSaved.status, 200);
  const inspector = await request(
    "/api/v1/admin/api-inspector",
    { revealToken: false },
    { cookie, "X-CSRF-Token": csrf },
  );
  assert.equal(inspector.status, 200);
  assert.ok(!(await inspector.text()).includes(credentials.API_TOKEN));
  assert.equal((await request("/docs")).status, 200);
  assert.equal((await request("/admin")).status, 200);
  assert.equal(
    (await command("forward", "invalid", { distance: 21 })).status,
    400,
  );
  stage = "mobile participation and volume identity";
  assert.equal((await state()).mobile.enabled, false);
  await mobileEnable(true);
  const mobile = await mobileJoin("Mobile persistence player");
  const mobileIntent = {
    requestId: randomUUID(),
    payload: { command: "honk" },
  };
  const mobileAccepted = await request(
    "/api/v1/mobile/commands",
    mobileIntent,
    mobile,
  );
  assert.equal(mobileAccepted.status, 202);
  const again = await request("/api/v1/mobile/commands", mobileIntent, mobile);
  assert.equal((await mobileAccepted.json()).id, (await again.json()).id);
  assert.equal(
    (
      await request(
        "/api/v1/mobile/commands",
        { ...mobileIntent, requestId: randomUUID() },
        mobile,
      )
    ).status,
    429,
  );
  stage = "movement and falls";
  const steer = await command("steerRight");
  assert.equal(steer.status, 202);
  await settle(steer.data.id);
  assert.equal((await state()).cart.steering, 10);
  const move = await command("forward", undefined, { distance: 5 });
  assert.equal(move.status, 202);
  assert.ok(Math.abs((await settle(move.data.id)).actualDistance - 5) < 0.001);
  assert.equal((await state()).battery.started, true);
  await action("restart");
  assert.equal((await state()).battery.started, true);
  const back = await command("reverse", undefined, { distance: 20 });
  await settle(back.data.id);
  const fall = await command("reverse", undefined, { distance: 20 });
  assert.equal(fall.status, 202);
  await until(async () => {
    const s = await state();
    return s.falls === 1 && s.phase === "ACTIVE";
  });
  for (let i = 0; i < 3; i++) await action("skip");
  assert.equal((await state()).course.dark, true);
  assert.equal((await state()).battery.started, false);
  assert.equal((await state()).lights, false);
  const lights = await command("lights", undefined, { enabled: true });
  await settle(lights.data.id);
  const admitted = await command("honk", "Persistence player");
  assert.equal(admitted.status, 202);
  const dup = await request("/api/v1/commands", admitted.body, {
    Authorization: `Bearer ${credentials.API_TOKEN}`,
  });
  assert.equal(dup.status, 202);
  assert.equal((await dup.json()).id, admitted.data.id);
  const rejected = await command("honk", "Persistence player");
  assert.equal(rejected.status, 429);
  assert.ok(rejected.data.retryAfterMs > 0);
  const pending = await command("forward", undefined, { distance: 20 });
  const before = await state(),
    oldCookie = cookie;
  stage = "replacement persistence";
  await start();
  const after = await state();
  assert.deepEqual(after.course, before.course);
  assert.equal(after.level, 4);
  assert.deepEqual(after.presentation.banner, {
    enabled: true,
    text: "Join the shared game.",
  });
  assert.equal(after.falls, 1);
  assert.equal(after.lights, true);
  assert.equal(after.cart.x, after.course.spawn.x);
  assert.equal(after.cart.steering, 0);
  assert.notEqual(after.attemptId, before.attemptId);
  assert.equal(after.queueDepth, 0);
  assert.deepEqual(after.feed, []);
  assert.equal(
    (await request("/api/v1/commands/" + pending.data.id)).status,
    404,
  );
  assert.equal(
    (await request("/api/v1/admin/state", null, { cookie: oldCookie })).status,
    401,
  );
  const restored = await login();
  assert.equal(
    (await state()).mobile.enabled,
    false,
    "Runtime toggle resets to environment at startup",
  );
  await mobileEnable(true);
  const rejoined = await mobileJoin("Mobile persistence player");
  assert.equal(
    (
      await request(
        "/api/v1/mobile/commands",
        { requestId: randomUUID(), payload: { command: "honk" } },
        rejoined,
      )
    ).status,
    429,
    "Restart/rejoin retains player cooldown",
  );
  assert.equal(
    (await request("/api/v1/mobile/commands", mobileIntent, mobile)).status,
    401,
    "Old authentication expired",
  );
  assert.equal(
    restored.players.find((p) => p.name === "Persistence player").acceptedCount,
    1,
  );
  assert.ok(
    restored.players.find((p) => p.name === "Persistence player").retryAfterMs >
      0,
  );
  assert.equal((await command("honk", "Persistence player")).status, 429);
  stage = "GUID configuration";
  await start({ guid: true, cooldown: 0 });
  let data = await login();
  assert.equal(data.players.length, 0);
  assert.equal((await command("honk", "No GUID")).status, 400);
  const guid = "7f41180a-72a7-46ec-bc47-804c0cc0f142";
  assert.equal(
    (await command("honk", "First", { userGuid: guid.toUpperCase() })).status,
    202,
  );
  assert.equal(
    (await command("lights", "Renamed", { userGuid: guid })).status,
    202,
  );
  data = await login();
  assert.equal(data.players.length, 1);
  assert.equal(data.players[0].acceptedCount, 2);
  const manual = await request(
    "/api/v1/admin/commands",
    { payload: { ...data.manualControls.identity, command: "steerCenter" } },
    { cookie, "X-CSRF-Token": csrf },
  );
  assert.equal(manual.status, 202);
  await mobileEnable(true);
  const guidGuest = await mobileJoin("Mobile GUID player");
  assert.equal(
    (
      await request(
        "/api/v1/mobile/commands",
        { requestId: randomUUID(), payload: { command: "honk" } },
        guidGuest,
      )
    ).status,
    202,
  );
  const withGuest = await login();
  assert.match(
    withGuest.players.find((p) => p.name === "Mobile GUID player").guid,
    /^[a-f0-9-]{36}$/,
  );
  await start({ cooldown: 0 });
  await login();
  await action("newRun", { seed: "release-browser" });
  stage = "playtest release features";
  let a = await login();
  assert.equal(a.manualControls.cooldownDisabled, false);
  assert.equal(
    (
      await request(
        "/api/v1/admin/cooldown",
        { disabled: true },
        { cookie, "X-CSRF-Token": csrf },
      )
    ).status,
    200,
  );
  for (let i = 0; i < 2; i++)
    assert.equal(
      (
        await request(
          "/api/v1/admin/commands",
          { payload: { ...a.manualControls.identity, command: "steerCenter" } },
          { cookie, "X-CSRF-Token": csrf },
        )
      ).status,
      202,
    );
  assert.equal((await login()).manualControls.cooldownDisabled, true);
  await request(
    "/api/v1/admin/cooldown",
    { disabled: false },
    { cookie, "X-CSRF-Token": csrf },
  );
  await action("newRun", { seed: "goose-release" });
  for (let i = 0; i < 20; i++) {
    assert.equal(
      (await command("honk", `Goose image tester ${i}`)).status,
      202,
    );
    await delay(1100);
  }
  await until(async () => (await state()).gooseAchievement === true, 60000);
  assert.equal((await state()).falls, 0);
  await action("newRun", { seed: "release-browser" });
  assert.equal((await state()).gooseAchievement, true);
  await request(
    "/api/v1/admin/mobile",
    { enabled: true },
    { cookie, "X-CSRF-Token": csrf },
  );
  const reactor = await mobileJoin("Image reactor");
  const reaction = await request(
    "/api/v1/mobile/reactions",
    { reaction: "👍" },
    reactor,
  );
  assert.equal(reaction.status, 200);
  assert.equal((await state()).mobile.reactions.at(-1).emoji, "👍");
  await request(
    "/api/v1/admin/mobile",
    { enabled: false },
    { cookie, "X-CSRF-Token": csrf },
  );
  if (process.env.CART_VERIFY_BROWSER === "1") {
    execFileSync(process.execPath, ["test/features.mjs"], {
      env: { ...env, CART_TEST_URL: url },
      stdio: "inherit",
    });
    execFileSync(process.execPath, ["test/browser.mjs"], {
      env: { ...env, CART_TEST_URL: url },
      stdio: "inherit",
    });
  }
  if (
    process.env.CART_VERIFY_BROWSER === "1" ||
    process.env.CART_VERIFY_MOBILE_BROWSER === "1"
  ) {
    await start({ cooldown: 5 });
    await login();
    await action("newRun", { seed: "release-mobile" });
    execFileSync(process.execPath, ["test/mobile-browser.mjs"], {
      env: {
        ...env,
        CART_TEST_URL: url,
        CART_TEST_ISOLATED: "1",
        CART_MOBILE_TEST_OUTPUT:
          process.env.CART_MOBILE_TEST_OUTPUT ?? join(backup, "mobile-browser"),
      },
      stdio: "inherit",
    });
  }
  // Stop-copy-reset-restore, following the documented backup procedure.
  stage = "backup and restore";
  const saved = await state();
  docker(["stop", name]);
  docker(["cp", name + ":/data/.", backup]);
  docker(["start", name]);
  locate();
  await until(async () => {
    try {
      return (await request("/readyz")).ok;
    } catch {
      return false;
    }
  });
  await login();
  await action("newRun", { seed: "temporary-restore" });
  docker(["stop", name]);
  // Exercise the documented restore into a cleared database/journal set, including
  // journal leftovers from a prior stopped/crashed database.
  docker([
    "run",
    "--rm",
    "--network",
    "none",
    "--mount",
    `type=volume,source=${volume},target=/data`,
    "--entrypoint",
    "node",
    image,
    "--input-type=module",
    "-e",
    `import {rmSync,writeFileSync} from 'node:fs';const file=process.env.DATA_PATH||'/data/cart.sqlite';for(const suffix of ['-wal','-shm'])writeFileSync(file+suffix,'old-journal-fixture');for(const suffix of ['','-wal','-shm'])rmSync(file+suffix,{force:true});`,
  ]);
  docker(["cp", backup + "/.", name + ":/data/"]);
  docker([
    "run",
    "--rm",
    "--network",
    "none",
    "--user",
    "root",
    "--cap-drop",
    "ALL",
    "--cap-add",
    "CHOWN",
    "--mount",
    `type=volume,source=${volume},target=/data`,
    "--entrypoint",
    "chown",
    image,
    "-R",
    "node:node",
    "/data",
  ]);
  docker(["start", name]);
  locate();
  await until(async () => {
    try {
      return (await request("/readyz")).ok;
    } catch {
      return false;
    }
  });
  assert.deepEqual((await state()).course, saved.course);
  stage = "offline runtime";
  // Built runtime remains functional with no network interface except loopback.
  docker(["rm", "-f", name]);
  docker([
    "run",
    "-d",
    "--name",
    name,
    "--network",
    "none",
    "--mount",
    `type=volume,source=${volume},target=/data`,
    "-e",
    "ADMIN_PASSWORD",
    "-e",
    "API_TOKEN",
    "-e",
    "MOBILE_JOIN_ENABLED=true",
    image,
  ]);
  const offline = `import assert from 'node:assert/strict';let ready=false;for(let i=0;i<60;i++){try{ready=(await fetch('http://127.0.0.1:3000/readyz')).ok;if(ready)break;}catch{}await new Promise(r=>setTimeout(r,50));}assert.ok(ready);for(const path of ['/','/admin','/docs','/assets/viewer.js','/api/v1/state'])assert.equal((await fetch('http://127.0.0.1:3000'+path)).status,200);const b=await fetch('http://127.0.0.1:3000/api/v1/mobile/session');const j=await b.json();const ck=b.headers.getSetCookie()[0].split(';')[0];const r=await fetch('http://127.0.0.1:3000/api/v1/mobile/join',{method:'POST',headers:{'Content-Type':'application/json',cookie:ck,'X-CSRF-Token':j.csrfToken},body:JSON.stringify({name:'Offline phone'})});assert.equal(r.status,200);const g=await r.json();const gc=r.headers.getSetCookie().find(x=>x.startsWith('cart_guest=')).split(';')[0];assert.equal((await fetch('http://127.0.0.1:3000/api/v1/mobile/commands',{method:'POST',headers:{'Content-Type':'application/json',cookie:gc,'X-CSRF-Token':g.csrfToken},body:JSON.stringify({requestId:'offline-mobile',payload:{command:'honk'}})})).status,202);let blocked=false;try{await fetch('https://example.com',{signal:AbortSignal.timeout(1200)});}catch{blocked=true;}assert.ok(blocked);`;
  docker(["exec", name, "node", "--input-type=module", "-e", offline]);
  const result = {
    image,
    passed: true,
    architecture: docker([
      "image",
      "inspect",
      image,
      "--format",
      "{{.Architecture}}",
    ]).trim(),
    version: labels["org.opencontainers.image.version"],
    revision: labels["org.opencontainers.image.revision"],
    checks: [
      "image privacy",
      "mobile sessions, shared retries/cooldown, volume identity and offline guest commands",
      "persistent banner, roof logo and protected API inspector",
      "battery admission, restart preservation and level recharge",
      "admin cooldown exemption, mobile reactions and safe goose finish/permanent award",
      "non-root startup",
      "API/steering/movement",
      "fall/respawn/night/headlights",
      "retry/cooldown",
      "replacement persistence/sessions/queue",
      "GUID and zero cooldown",
      "admin manual command",
      "SQLite backup/restore",
      "offline runtime",
    ],
  };
  if (process.env.CART_VERIFY_REPORT)
    writeFileSync(
      process.env.CART_VERIFY_REPORT,
      JSON.stringify(result, null, 2) + "\n",
    );
  console.log(JSON.stringify(result, null, 2));
} catch (error) {
  console.error(`[${stage}] ${error.message}`);
  process.exitCode = 1;
} finally {
  try {
    docker(["rm", "-f", name]);
  } catch {}
  try {
    docker(["volume", "rm", volume]);
  } catch {}
  rmSync(backup, { recursive: true, force: true });
}
