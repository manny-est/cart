// Runs the downloadable public Compose example with its own project, volume and random loopback port.
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { randomBytes } from "node:crypto";
import assert from "node:assert/strict";
const image = process.argv[2];
if (!image) throw Error("Usage: node scripts/verify-compose.mjs IMAGE");
const project = "cart-public-" + randomBytes(5).toString("hex"),
  directory = mkdtempSync(
    join(process.env.CART_VERIFY_TMPDIR ?? tmpdir(), project),
  );
const env = {
  ...process.env,
  CART_IMAGE: image,
  CART_PORT: "127.0.0.1:0",
  ADMIN_PASSWORD: randomBytes(24).toString("hex"),
  API_TOKEN: randomBytes(24).toString("hex"),
  PUBLIC_ORIGIN: "",
  TRUSTED_PROXY_CIDRS: "",
  MOBILE_JOIN_ENABLED: "false",
  MOBILE_MAX_PLAYERS: "50",
  MOBILE_SESSION_HOURS: "8",
  LOGO_ENABLED: "false",
  LOGO_FILE: "",
  USE_USER_GUID: "false",
  USER_COMMAND_COOLDOWN_SECONDS: "5",
};
const base = [
  "compose",
  "--project-directory",
  directory,
  "-p",
  project,
  "-f",
  resolve("compose.public.yaml"),
];
if(process.env.CART_VERIFY_COMPOSE_OVERRIDE)base.push('-f',resolve(process.env.CART_VERIFY_COMPOSE_OVERRIDE));
function compose(args) {
  return execFileSync("docker", [...base, ...args], {
    env,
    encoding: "utf8",
    stdio: ["pipe", "pipe", "pipe"],
  });
}
try {
  compose(["up", "-d", "--pull", "always", "--wait"]);
  const endpoint = compose(["port", "cart", "3000"]).trim(),
    url = "http://" + endpoint;
  assert.equal((await fetch(url + "/readyz")).status, 200);
  assert.equal((await fetch(url + "/admin")).status, 200);
  const login = await fetch(url + "/api/v1/admin/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ password: env.ADMIN_PASSWORD }),
  });
  assert.equal(login.status, 200);
  const cookie = login.headers.get("set-cookie").split(";")[0],
    data = await fetch(url + "/api/v1/admin/state", {
      headers: { cookie },
    }).then((r) => r.json());
  assert.equal(data.settings.useUserGuid, false);
  assert.equal(data.settings.userCommandCooldownSeconds, 5);
  const honk = await fetch(url + "/api/v1/admin/commands", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      cookie,
      "X-CSRF-Token": data.csrfToken,
    },
    body: JSON.stringify({
      payload: { ...data.manualControls.identity, command: "honk" },
    }),
  });
  assert.equal(honk.status, 202);
  compose(["up", "-d", "--force-recreate", "--wait"]);
  const state = await fetch(
    "http://" + compose(["port", "cart", "3000"]).trim() + "/api/v1/state",
  ).then((r) => r.json());
  assert.deepEqual(state.course, data.state.course);
  assert.equal(state.falls, data.state.falls);
  console.log(
    "Public Compose pulls, starts, authenticates, admits browser controls and preserves its SQLite volume on replacement.",
  );
} finally {
  try {
    compose(["down"]);
    // Remove only this uniquely owned test project's data volume explicitly.
    const owned=`${project}_cart-data`;
    const label=execFileSync('docker',['volume','inspect',owned,'--format','{{index .Labels "com.docker.compose.project"}}'],{encoding:'utf8'}).trim();
    assert.equal(label,project);
    execFileSync('docker',['volume','rm',owned],{stdio:'pipe'});
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}
