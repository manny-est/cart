// Independent, portable network-disabled check. No deployment configuration is read.
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
const image = process.argv[2] ?? process.env.CART_VERIFY_IMAGE;
if (!image) throw Error("Supply an image argument or CART_VERIFY_IMAGE");
const name = "cart-offline-" + randomBytes(5).toString("hex");
const env = {
  ...process.env,
  ADMIN_PASSWORD: randomBytes(24).toString("hex"),
  API_TOKEN: randomBytes(24).toString("hex"),
};
const docker = (args, options = {}) =>
  execFileSync("docker", args, {
    env,
    encoding: "utf8",
    stdio: ["pipe", "pipe", "pipe"],
    ...options,
  });
try {
  docker([
    "run",
    "-d",
    "--name",
    name,
    "--memory=384m",
    "--cpus=1",
    "--pids-limit=128",
    "--network",
    "none",
    "--read-only",
    "--cap-drop",
    "ALL",
    "--security-opt",
    "no-new-privileges:true",
    "--tmpfs",
    "/data:rw,noexec,nosuid,size=16m,uid=1000,gid=1000",
    "-e",
    "ADMIN_PASSWORD",
    "-e",
    "API_TOKEN",
    "-e",
    "USER_COMMAND_COOLDOWN_SECONDS=0",
    image,
  ]);
  const probe = `import assert from 'node:assert/strict';const base='http://127.0.0.1:3000';let ready=false;for(let i=0;i<100;i++){try{ready=(await fetch(base+'/readyz')).ok;if(ready)break;}catch{}await new Promise(r=>setTimeout(r,50));}assert.ok(ready);let blocked=false;try{await fetch('https://example.com',{signal:AbortSignal.timeout(1500)});}catch{blocked=true;}assert.ok(blocked);const r=await fetch(base+'/api/v1/commands',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+process.env.API_TOKEN},body:JSON.stringify({payload:{command:'honk',user:'Offline tester'}})});assert.equal(r.status,202);`;
  docker(["exec", name, "node", "--input-type=module", "-e", probe]);
  if (process.env.CART_VERIFY_BROWSER === "1") {
    const version = JSON.parse(
      readFileSync("node_modules/playwright/package.json"),
    ).version;
    const browserImage =
      process.env.CART_BROWSER_CONTAINER_IMAGE ??
      `mcr.microsoft.com/playwright:v${version}-noble`;
    const output =
      process.env.CART_TEST_OUTPUT ??
      mkdtempSync(
        join(
          process.env.CART_VERIFY_TMPDIR ?? tmpdir(),
          "cart-offline-browser-",
        ),
      );
    mkdirSync(output, { recursive: true });
    const mounts = ["src", "test", "node_modules", "package.json"].flatMap(
      (p) => ["-v", `${resolve(p)}:/app/${p}:ro`],
    );
    docker(
      [
        "run",
        "--rm",
        "--init",
        "--name",
        name + "-browser",
        "--memory=2g",
        "--cpus=4",
        "--pids-limit=512",
        "--network",
        `container:${name}`,
        "--shm-size=256m",
        "--user",
        `${process.getuid?.() ?? 1000}:${process.getgid?.() ?? 1000}`,
        ...mounts,
        "-v",
        `${resolve(output)}:/output`,
        "-e",
        "ADMIN_PASSWORD",
        "-e",
        "API_TOKEN",
        "-e",
        "CART_TEST_URL=http://127.0.0.1:3000",
        "-e",
        "CART_TEST_OUTPUT=/output",
        "-w",
        "/app",
        browserImage,
        "node",
        "test/browser.mjs",
      ],
      { stdio: "inherit" },
    );
  }
  console.log(
    "Offline runtime passed using independent temporary credentials.",
  );
} finally {
  try { docker(["rm", "-f", name + "-browser"]); } catch {}
  try {
    docker(["rm", "-f", name]);
  } catch {}
}
