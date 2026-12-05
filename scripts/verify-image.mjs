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
    "--memory=384m",
    "--cpus=1",
    "--pids-limit=128",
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
    for (let level = 1; level < 7; level++) await action("skip");
    assert.equal((await state()).level, 7);
    assert.equal((await command("honk", "Upgrade player")).status, 202);
    const savedBanner = await request(
      "/api/v1/admin/banner",
      { enabled: true, text: "Upgrade fixture" },
      { cookie, "X-CSRF-Token": csrf },
    );
    assert.equal(savedBanner.status, 200);
    // Fixture edits are restricted to this verifier's stopped, uniquely owned
    // disposable volume. The old image creates its real level-seven geometry;
    // one transaction then supplies representative populated legacy fields.
    docker(["stop", name]);
    const legacyFixture = `import {DatabaseSync} from 'node:sqlite';
const db=new DatabaseSync('/data/cart.sqlite');
let expected;
db.exec('BEGIN IMMEDIATE');
try {
  const world=JSON.parse(db.prepare('SELECT value FROM world WHERE id=1').get().value);
  world.battery={...world.battery,started:true,remainingMs:123456};
  world.falls=3;world.lights=true;
  world.goose={...world.goose,used:true,bandStart:1,honks:20,stage:'idle'};
  db.prepare('UPDATE world SET value=? WHERE id=1').run(JSON.stringify(world));
  const setting=db.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value');
  setting.run('gooseAchievement','true');setting.run('adminCooldownDisabled','true');
  expected={world,players:db.prepare('SELECT value FROM players').all().map(r=>JSON.parse(r.value)),
    banner:JSON.parse(db.prepare("SELECT value FROM settings WHERE key='banner'").get().value)};
  db.exec('COMMIT');
} catch(error) {db.exec('ROLLBACK');throw error;} finally {db.close();}
process.stdout.write(JSON.stringify(expected));`;
    const legacy = JSON.parse(docker([
      "run", "--rm", "--network", "none", "--mount",
      `type=volume,source=${volume},target=/data`, "--entrypoint", "node",
      process.env.CART_UPGRADE_FROM, "--input-type=module", "-e", legacyFixture,
    ]));
    assert.equal(legacy.world.level, 7);
    await start();
    // Read the migrated checkpoint before active simulation's five-second
    // battery checkpoint. This verifies exact migration separately from normal
    // drain between HTTP observations; no fixture values are printed.
    const migratedCheckpoint = JSON.parse(docker([
      "exec", name, "node", "--input-type=module", "-e",
      `import {DatabaseSync} from 'node:sqlite';const db=new DatabaseSync('/data/cart.sqlite',{readOnly:true});const world=JSON.parse(db.prepare('SELECT value FROM world WHERE id=1').get().value);db.close();process.stdout.write(JSON.stringify(world));`,
    ]));
    assert.equal(migratedCheckpoint.battery.remainingMs, legacy.world.battery.remainingMs);
    assert.equal(migratedCheckpoint.battery.started, true);
    const upgraded = await state();
    for (const key of ["runId", "level", "levelInstanceId", "falls", "lights", "completions"])
      assert.equal(upgraded[key], legacy.world[key]);
    assert.deepEqual(upgraded.course, legacy.world.course);
    assert.equal(upgraded.battery.started, true);
    assert.ok(upgraded.battery.remainingMs <= legacy.world.battery.remainingMs);
    assert.ok(upgraded.battery.remainingMs >= legacy.world.battery.remainingMs - 5000);
    assert.equal(upgraded.goose.used, true);
    assert.equal(upgraded.goose.bandStart, 1);
    assert.equal(upgraded.goose.honks, 20);
    assert.equal(upgraded.goose.available, false);
    assert.equal(upgraded.gooseAchievement, true);
    assert.deepEqual(upgraded.presentation.banner, legacy.banner);
    const admin = await login();
    const previousPlayer = legacy.players.find((player) => player.name === "Upgrade player");
    const migratedPlayer = admin.players.find((player) => player.name === "Upgrade player");
    assert.equal(migratedPlayer.acceptedCount, previousPlayer.acceptedCount);
    assert.equal(migratedPlayer.lastCommand, previousPlayer.lastCommand);
    assert.ok(migratedPlayer.retryAfterMs > 0);
    assert.equal(admin.manualControls.cooldownDisabled, true);
    assert.equal((await command("honk", "Upgrade player")).status, 429);
    assert.equal(upgraded.mobile.enabled, false);
    const restoreManualExemption = await request("/api/v1/admin/cooldown", { disabled: false }, {
      cookie, "X-CSRF-Token": csrf,
    });
    assert.equal(restoreManualExemption.status, 200);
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
  const gooseStartCompletions = (await state()).completions;
  for (let i = 0; i < 20; i++) {
    assert.equal(
      (await command("honk", `Goose image tester ${i}`)).status,
      202,
    );
    await delay(1100);
  }
  await until(async () => {
    const current = await state();
    return current.gooseAchievement === true && current.completions > gooseStartCompletions;
  }, 60000);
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
  if (process.env.CART_VERIFY_BROWSER === "1") {
    stage = "competitive image browser journey";
    await start({ guid: false, cooldown: 5 });
    await login();
    await mobileEnable(false);
    execFileSync(process.execPath, ["test/competitive-browser.mjs"], {
      env: {
        ...env,
        CART_TEST_URL: url,
        CART_TEST_ISOLATED: "1",
        CART_COMPETITIVE_TEST_OUTPUT:
          process.env.CART_COMPETITIVE_TEST_OUTPUT ?? join(backup, "competitive-browser"),
      },
      stdio: "inherit",
    });
  }
  stage = "competitive native image admission, hosting and control policy";
  await start({ guid: false, cooldown: 5 });
  await login();
  const coopBeforeVS = await state();
  assert.equal(coopBeforeVS.mode, "coop");
  const serverAdminHeaders = () => ({ cookie, "X-CSRF-Token": csrf });
  async function vsAdmin(path, body, expectedStatus = 200) {
    const response = await request("/api/v1/admin/" + path, body, serverAdminHeaders());
    const data = await response.json();
    assert.equal(response.status, expectedStatus, `${path}: ${data.error ?? "unexpected response"}`);
    return data;
  }
  async function controller(headers) {
    const response = await request("/api/v1/mobile/state", null, headers);
    assert.equal(response.status, 200);
    return response.json();
  }
  async function hostAction(headers, action, extra = {}, expectedStatus = 200) {
    const current = await controller(headers);
    const response = await request("/api/v1/mobile/host", {
      action, context: current.membership.context, ...extra,
    }, headers);
    const data = await response.json();
    assert.equal(response.status, expectedStatus, `Host ${action}: ${data.error ?? "unexpected response"}`);
    return data;
  }
  function vsCommand(context, payload, requestId = randomUUID()) {
    return {
      requestId,
      expectedMatchId: context.expectedMatchId,
      expectedRoundId: context.expectedRoundId,
      expectedCartId: context.expectedCartId,
      expectedAttemptId: context.expectedAttemptId ?? context.attemptId,
      ...(context.expectedMembershipRevision === undefined ? {} : {
        expectedMembershipRevision: context.expectedMembershipRevision,
      }),
      payload,
    };
  }
  await mobileEnable(true);
  await vsAdmin("control-policy", {
    moveDistance: 7, moveLocked: true, steering: 6, steeringLocked: true,
    gooseLockedOff: false,
  });
  await vsAdmin("mode", { mode: "vs" });
  const firstPhone = await mobileJoin("Native VS first phone");
  const secondPhone = await mobileJoin("Native VS second phone");
  let firstController = await controller(firstPhone);
  const secondController = await controller(secondPhone);
  assert.equal(firstController.isHost, true);
  assert.equal(secondController.isHost, false);
  assert.notEqual(firstController.teamId, secondController.teamId);
  const unenrolled = await request("/api/v1/commands", {
    payload: { command: "stop", user: "Native unenrolled caller" },
  }, { Authorization: `Bearer ${credentials.API_TOKEN}` });
  assert.equal(unenrolled.status, 409);
  assert.equal((await unenrolled.json()).error, "ENROLLMENT_REQUIRED");
  await hostAction(firstPhone, "start", { rules: { rounds: 2, roundMinutes: 2, gooseEnabled: true } });
  await until(async () => (await state()).phase === "RACING", 7000);
  let competitive = await state();
  assert.equal(competitive.carts.length, 2);
  assert.deepEqual(competitive.scores, { red: 0, blue: 0 });
  assert.ok(competitive.carts.every((cart) => cart.lights === false && cart.battery.started === false));
  assert.notDeepEqual(competitive.carts[0].cart, competitive.carts[1].cart);
  assert.equal(competitive.rules.moveDistance, 7);
  assert.equal(competitive.rules.steering, 6);
  const integrationResponse = await request("/api/v1/players/join", {
    user: "Native VS integration",
  }, { Authorization: `Bearer ${credentials.API_TOKEN}` });
  assert.equal(integrationResponse.status, 200);
  const integration = await integrationResponse.json();
  for (const key of ["key", "guid", "sessions"]) assert.ok(!(key in integration.member));
  firstController = await controller(firstPhone);
  const phoneConflict = await request("/api/v1/mobile/commands",
    vsCommand(firstController, { command: "forward", distance: 5 }), firstPhone);
  assert.equal(phoneConflict.status, 409);
  assert.equal((await phoneConflict.json()).error, "CONTROL_VALUE_LOCKED");
  assert.equal((await controller(firstPhone)).nextAllowedAt, 0);
  const integrationConflict = await request("/api/v1/commands", vsCommand(integration.context, {
    command: "steerLeft", angleDeg: 10, user: "Native VS integration",
  }), { Authorization: `Bearer ${credentials.API_TOKEN}` });
  assert.equal(integrationConflict.status, 409);
  assert.equal((await integrationConflict.json()).error, "CONTROL_VALUE_LOCKED");
  const nativeAdmin = await login();
  assert.ok(!nativeAdmin.players.some((player) => player.name === "Native VS integration"));
  const forgedOpponent = await request("/api/v1/commands", {
    ...vsCommand(integration.context, { command: "stop", user: "Native VS integration" }),
    expectedCartId: integration.member.teamId === "red" ? "blue" : "red",
  }, { Authorization: `Bearer ${credentials.API_TOKEN}` });
  assert.equal(forgedOpponent.status, 409);
  assert.equal((await forgedOpponent.json()).error, "STALE_CONTEXT");
  const routed = await request("/api/v1/commands", vsCommand(integration.context, {
    command: "steerCenter", user: "Native VS integration",
  }), { Authorization: `Bearer ${credentials.API_TOKEN}` });
  assert.equal(routed.status, 202);
  const routedReceipt = await routed.json();
  assert.equal(routedReceipt.cartId, integration.member.teamId);
  await settle(routedReceipt.id);
  const phoneIntent = vsCommand(await controller(firstPhone), { command: "lights", enabled: true });
  const acceptedPhone = await request("/api/v1/mobile/commands", phoneIntent, firstPhone);
  assert.equal(acceptedPhone.status, 202);
  const phoneReceipt = await acceptedPhone.json();
  await settle(phoneReceipt.id);
  await hostAction(firstPhone, "transfer", { targetId: secondController.memberId });
  assert.equal((await controller(secondPhone)).isHost, true);
  assert.equal((await hostAction(firstPhone, "pause", {}, 403)).error, "HOST_REQUIRED");
  const phoneRetry = await request("/api/v1/mobile/commands", phoneIntent, firstPhone);
  assert.equal(phoneRetry.status, 202);
  assert.equal((await phoneRetry.json()).id, phoneReceipt.id);
  assert.equal((await controller(firstPhone)).nextAllowedAt, phoneReceipt.nextAllowedAt);
  assert.equal((await hostAction(secondPhone, "configure", { rules: { rounds: 3 } }, 409)).error, "RULES_FROZEN");
  await vsAdmin("control-policy", { moveDistance: 8 }, 409);

  stage = "competitive durable rescue consumption and disabled-path cancellation";
  await vsAdmin("cooldown", { disabled: true });
  const adminIdentity = nativeAdmin.manualControls.identity;
  competitive = await state();
  const rescueTeam = firstController.teamId;
  const otherTeam = rescueTeam === "red" ? "blue" : "red";
  for (let index = 0; index < 20; index++) {
    const current = await state(), cart = current.carts.find((value) => value.id === rescueTeam);
    const response = await request("/api/v1/admin/commands", vsCommand({
      expectedMatchId: current.matchId, expectedRoundId: current.roundId,
      expectedCartId: cart.id, expectedAttemptId: cart.attemptId,
    }, { ...adminIdentity, command: "honk", durationMs: 100 }), serverAdminHeaders());
    assert.equal(response.status, 202);
    const honk = await settle((await response.json()).id);
    assert.equal(honk.status, "completed", "Only executed unsuppressed horns may count toward rescue.");
    if (index < 19) await delay(1100);
  }
  competitive = await state();
  assert.equal(competitive.carts.find((cart) => cart.id === rescueTeam).goose.used, true);
  assert.notEqual(competitive.carts.find((cart) => cart.id === rescueTeam).goose.stage, "idle");
  assert.equal(competitive.carts.find((cart) => cart.id === otherTeam).goose.used, false);
  await vsAdmin("control-policy", { gooseLockedOff: true });
  competitive = await state();
  assert.equal(competitive.rules.gooseEnabled, false);
  assert.ok(competitive.carts.every((cart) => cart.goose.stage === "idle" && cart.goose.available === false));
  assert.equal(competitive.carts.find((cart) => cart.id === rescueTeam).goose.used, true);
  await vsAdmin("cooldown", { disabled: false });
  await vsAdmin("competition", { action: "pause" });
  const savedRace = await state(), oldPhone = secondPhone, oldAdminCookie = cookie;

  stage = "competitive image replacement, safe attempts and transient authority";
  await start({ guid: false, cooldown: 5 });
  let recoveredRace = await state();
  assert.equal(recoveredRace.mode, "vs");
  assert.equal(recoveredRace.phase, "PAUSED");
  assert.equal(recoveredRace.pausedPhase, "RACING");
  assert.equal(recoveredRace.pauseAuthority, "admin");
  assert.deepEqual(recoveredRace.course, savedRace.course);
  assert.deepEqual(recoveredRace.scores, savedRace.scores);
  assert.equal(recoveredRace.roundId, savedRace.roundId);
  assert.equal(recoveredRace.remainingMs, savedRace.remainingMs);
  assert.deepEqual(recoveredRace.rules, savedRace.rules);
  assert.equal(recoveredRace.membership.host, null);
  assert.equal(recoveredRace.membership.roster.length, 0);
  for (const cart of recoveredRace.carts) {
    const previous = savedRace.carts.find((value) => value.id === cart.id);
    assert.notEqual(cart.attemptId, previous.attemptId);
    assert.equal(cart.queueDepth, 0);
    assert.equal(cart.cart.x, recoveredRace.course.spawns[cart.id].x);
    assert.equal(cart.cart.z, recoveredRace.course.spawns[cart.id].z);
    assert.equal(cart.battery.remainingMs, previous.battery.remainingMs);
    assert.equal(cart.goose.used, previous.goose.used);
  }
  assert.equal((await request("/api/v1/admin/state", null, { cookie: oldAdminCookie })).status, 401);
  await login();
  await mobileEnable(true);
  assert.equal((await request("/api/v1/mobile/state", null, oldPhone)).status, 401);
  const recoveryHost = await mobileJoin("Native VS first phone");
  assert.equal((await controller(recoveryHost)).isHost, true);
  assert.equal((await vsAdmin("competition", { action: "resume" }, 409)).error, "EMPTY_TEAM");
  await mobileJoin("Native VS second phone");
  assert.equal((await hostAction(recoveryHost, "resume", {}, 409)).error, "ADMIN_PAUSED");
  await vsAdmin("competition", { action: "resume" });
  assert.equal((await state()).phase, "RACING");
  const staleIntegration = await request("/api/v1/commands", vsCommand(integration.context, {
    command: "stop", user: "Native VS integration",
  }), { Authorization: `Bearer ${credentials.API_TOKEN}` });
  assert.equal(staleIntegration.status, 409);
  assert.equal((await staleIntegration.json()).error, "ENROLLMENT_REQUIRED");
  await hostAction(recoveryHost, "endRound");
  const committedResult = await state();
  assert.equal(committedResult.phase, "ROUND_RESULT");
  assert.equal(committedResult.result.reason, "host_ended");
  assert.deepEqual(committedResult.scores, { red: 0, blue: 0 });

  stage = "competitive committed-result replacement and co-op restoration";
  await start({ guid: false, cooldown: 5 });
  const recoveredResult = await state();
  assert.equal(recoveredResult.phase, "PAUSED");
  assert.equal(recoveredResult.pausedPhase, "ROUND_RESULT");
  assert.equal(recoveredResult.round, committedResult.round);
  assert.deepEqual(recoveredResult.result, committedResult.result);
  assert.deepEqual(recoveredResult.scores, committedResult.scores);
  assert.equal(recoveredResult.carts.find((cart) => cart.id === rescueTeam).goose.used, true);
  assert.ok(recoveredResult.resultRemainingMs > 0 && recoveredResult.resultRemainingMs <= 10000);
  assert.ok(Math.abs(recoveredResult.resultRemainingMs - committedResult.resultRemainingMs) <= 5000, "Result timer recovery stays within the documented checkpoint bound.");
  await login();
  await vsAdmin("competition", { action: "endMatch" });
  await vsAdmin("mode", { mode: "coop" });
  await vsAdmin("control-policy", {
    moveDistance: 5, moveLocked: false, steering: 10, steeringLocked: false,
    gooseLockedOff: false,
  });
  await mobileEnable(false);
  const coopAfterVS = await state();
  for (const key of ["runId", "level", "falls", "completions", "gooseAchievement"])
    assert.equal(coopAfterVS[key], coopBeforeVS[key]);
  assert.deepEqual(coopAfterVS.course, coopBeforeVS.course);
  assert.equal(coopAfterVS.lights, coopBeforeVS.lights);
  assert.equal(coopAfterVS.goose.used, coopBeforeVS.goose.used);
  assert.equal(coopAfterVS.goose.bandStart, coopBeforeVS.goose.bandStart);
  assert.ok(Math.abs(coopAfterVS.battery.remainingMs - coopBeforeVS.battery.remainingMs) <= 250);
  assert.deepEqual(coopAfterVS.presentation, coopBeforeVS.presentation);
  assert.equal(coopAfterVS.mobile.enabled, false);
  assert.equal(coopAfterVS.mode, "coop");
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
      ...(process.env.CART_UPGRADE_FROM ? ["populated legacy level-seven geometry, battery, player cooldown, consumed goose, cosmetic and settings migration"] : []),
      ...(process.env.CART_VERIFY_BROWSER === "1" ? ["published-image competitive viewer, Red/Blue phones, Host and server-admin browser journey"] : []),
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
      "VS two-cart hosting, integration routing, locks and retry authority",
      "VS consumed rescue, immediate forced-disable and per-team persistence",
      "VS race/result replacement, safe attempts, session invalidation and co-op restoration",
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
