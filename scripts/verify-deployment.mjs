// Destructive only to the explicitly named cart-acceptance test project/volume.
// Run after committing: uses a clean Git checkout and generated local secrets.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
const root = process.cwd(),
  temp = "/mnt/cart/tmp/cart-acceptance";
mkdirSync(temp, { recursive: true });
process.loadEnvFile(root + "/.env");
const sha = execFileSync("git", ["rev-parse", "HEAD"], {
  encoding: "utf8",
}).trim();
const checkout = temp + "/checkout";
if (!existsSync(checkout))
  execFileSync("git", ["clone", "--no-hardlinks", root, checkout], {
    stdio: "ignore",
  });
else {
  execFileSync("git", ["-C", checkout, "fetch", "origin"], { stdio: "ignore" });
  execFileSync("git", ["-C", checkout, "checkout", "--detach", sha], {
    stdio: "ignore",
  });
}
const envPath = temp + "/acceptance.env";
writeFileSync(
  envPath,
  readFileSync(root + "/.env", "utf8") +
    "\nUSE_USER_GUID=false\nUSER_COMMAND_COOLDOWN_SECONDS=60\nCART_PORT=127.0.0.1:3001\nCART_SUBNET=10.241.253.16/28\nCART_IMAGE=cart:verified\n",
  { mode: 0o600 },
);
const baseEnv = {
  ...process.env,
  USE_USER_GUID: "false",
  USER_COMMAND_COOLDOWN_SECONDS: "60",
  CART_PORT: "127.0.0.1:3001",
  CART_SUBNET: "10.241.253.16/28",
  CART_IMAGE: "cart:verified",
};
function docker(args, options = {}) {
  return execFileSync("docker", args, { encoding: "utf8", ...options });
}
function compose(args, env = {}) {
  return docker(
    [
      "compose",
      "--env-file",
      envPath,
      "-p",
      "cart-acceptance",
      "-f",
      checkout + "/compose.yaml",
      ...args,
    ],
    {
      env: { ...baseEnv, ...env },
      stdio: args[0] === "ps" ? "pipe" : "inherit",
    },
  );
}
const url = "http://127.0.0.1:3001",
  delay = (ms) => new Promise((r) => setTimeout(r, ms));
let cookie, csrf;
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
  const r = await request("/api/v1/admin/login", {
    password: process.env.ADMIN_PASSWORD,
  });
  assert.equal(r.status, 200);
  cookie = r.headers.get("set-cookie").split(";")[0];
  const s = await request("/api/v1/admin/state", null, { cookie }).then((r) =>
    r.json(),
  );
  csrf = s.csrfToken;
  return s;
}
async function action(action, extra = {}) {
  const r = await request(
    "/api/v1/admin/actions",
    { action, ...extra },
    { cookie, "X-CSRF-Token": csrf },
  );
  assert.equal(r.status, 200);
  return r.json();
}
async function command(
  command,
  user = randomUUID(),
  params = {},
  requestId = randomUUID(),
) {
  const r = await request(
    "/api/v1/commands",
    { requestId, payload: { command, user, ...params } },
    { authorization: `Bearer ${process.env.API_TOKEN}` },
  );
  return { status: r.status, body: await r.json(), requestId };
}
async function settle(id) {
  for (let i = 0; i < 100; i++) {
    const r = await request("/api/v1/commands/" + id).then((r) => r.json());
    if (r.status !== "accepted") return r;
    await delay(30);
  }
  throw Error("Timed out waiting for motion");
}
try {
  if (process.env.CART_REUSE_IMAGE === "1") {
    assert.equal(
      docker([
        "image",
        "inspect",
        "cart:verified",
        "--format",
        '{{index .Config.Labels "org.opencontainers.image.revision"}}',
      ]).trim(),
      sha,
      "Reusable image must match committed source",
    );
  } else {
    docker(
      [
        "build",
        "--no-cache",
        "--build-arg",
        `SOURCE_COMMIT=${sha}`,
        "-t",
        "cart:verified",
        checkout,
      ],
      { stdio: "inherit" },
    );
  }
  compose(["up", "-d", "--wait"]);
  await login();
  await action("newRun", { seed: "docker-acceptance" });
  assert.equal((await request("/readyz")).status, 200);
  assert.equal((await request("/docs")).status, 200);
  const turn = await command("steerRight");
  assert.equal(turn.status, 202);
  await settle(turn.body.id);
  const move = await command("forward", undefined, { distance: 5 });
  const outcome = await settle(move.body.id);
  assert.equal(outcome.status, "completed");
  assert.ok(Math.abs(outcome.actualDistance - 5) < 0.001);
  await action("restart");
  const fall = await command("reverse", undefined, { distance: 20 });
  assert.equal(fall.status, 202);
  for (let i = 0; i < 120; i++) {
    const s = await state();
    if (s.falls === 1 && s.phase === "ACTIVE") break;
    await delay(30);
  }
  assert.equal((await state()).falls, 1);
  for (let i = 0; i < 3; i++) await action("skip");
  assert.equal((await state()).course.dark, true);
  const lights = await command("lights", undefined, { enabled: true });
  await settle(lights.body.id);
  const stableName = "Persistence player",
    receipt = await command("honk", stableName);
  assert.equal(receipt.status, 202);
  const pending = await command("forward", undefined, { distance: 20 });
  assert.equal(pending.status, 202);
  const before = await state(),
    oldCookie = cookie;
  compose(["up", "-d", "--force-recreate", "--wait"]);
  const after = await state();
  assert.equal(after.level, before.level);
  assert.equal(after.falls, before.falls);
  assert.equal(after.lights, true);
  assert.deepEqual(after.course, before.course);
  assert.notEqual(after.attemptId, before.attemptId);
  assert.equal(after.cart.x, after.course.spawn.x);
  assert.equal(after.cart.steering, 0);
  assert.equal(after.queueDepth, 0);
  assert.deepEqual(after.feed, []);
  assert.equal(
    (await request("/api/v1/commands/" + pending.body.id)).status,
    404,
  );
  assert.equal(
    (await request("/api/v1/admin/state", null, { cookie: oldCookie })).status,
    401,
  );
  const stats = await login();
  const p = stats.players.find((p) => p.name === stableName);
  assert.equal(p.acceptedCount, 1);
  assert.ok(p.retryAfterMs > 0);
  const retry = await command("honk", stableName, {}, receipt.requestId);
  assert.equal(retry.status, 429);
  assert.equal(retry.body.error, "USER_COOLDOWN");
  compose(["up", "-d", "--force-recreate", "--wait"], {
    USE_USER_GUID: "true",
    USER_COMMAND_COOLDOWN_SECONDS: "0",
  });
  const guidAdmin = await login();
  assert.equal(guidAdmin.settings.useUserGuid, true);
  assert.equal(guidAdmin.settings.userCommandCooldownSeconds, 0);
  assert.equal(guidAdmin.players.length, 0);
  assert.equal((await command("honk", "No GUID")).status, 400);
  const guid = "7F41180A-72A7-46EC-BC47-804C0CC0F142";
  assert.equal(
    (await command("honk", "First", { userGuid: guid })).status,
    202,
  );
  assert.equal(
    (await command("lights", "Renamed", { userGuid: guid.toLowerCase() }))
      .status,
    202,
  );
  const details = await login();
  assert.equal(details.players.length, 1);
  assert.equal(details.players[0].acceptedCount, 2);
  assert.equal(details.players[0].name, "Renamed");
  compose(["up", "-d", "--force-recreate", "--wait"]);
  const named = await login();
  assert.ok(named.players.find((p) => p.name === stableName));
  assert.equal(named.settings.useUserGuid, false);
  assert.equal(named.settings.userCommandCooldownSeconds, 60);
  // SQLite backup/restore using the documented stopped-container copy procedure.
  compose(["stop", "golf-cart"]);
  mkdirSync(temp + "/backup", { recursive: true });
  compose(["cp", "golf-cart:/data/.", temp + "/backup/"]);
  compose(["start", "--wait", "golf-cart"]);
  await login();
  await action("newRun", { seed: "temporary-restore-test" });
  assert.equal((await state()).level, 1);
  compose(["stop", "golf-cart"]);
  compose(["cp", temp + "/backup/.", "golf-cart:/data/"]);
  compose([
    "run",
    "--rm",
    "--no-deps",
    "--user",
    "root",
    "--cap-add",
    "CHOWN",
    "golf-cart",
    "chown",
    "-R",
    "node:node",
    "/data",
  ]);
  compose(["start", "--wait", "golf-cart"]);
  const restored = await state();
  assert.equal(restored.level, before.level);
  assert.equal(restored.falls, before.falls);
  assert.deepEqual(restored.course, before.course);
  const image = docker([
    "image",
    "inspect",
    "cart:verified",
    "--format",
    "{{.Id}}",
  ]).trim();
  writeFileSync(
    temp + "/result.json",
    JSON.stringify(
      {
        sha,
        image,
        passed: true,
        checks: [
          "clean no-cache build",
          "non-root Docker deployment",
          "API driving",
          "falls",
          "dark level/headlights",
          "persistent geometry/falls/lights/player cooldown",
          "safe queue/feed/retry/session restart",
          "GUID recreation and namespace isolation",
          "cooldown zero",
          "SQLite backup/restore",
        ],
      },
      null,
      2,
    ) + "\n",
  );
  console.log(`Docker acceptance passed at ${sha}; ${image}`);
} finally {
  compose(["down", "-v"]);
}
