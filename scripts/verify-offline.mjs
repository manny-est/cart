// Uses the already-built cart:verified image and a temporary network-less container.
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
process.loadEnvFile(".env");
const root = process.cwd(),
  name = "cart-offline-check";
function docker(args, options = {}) {
  return execFileSync("docker", args, {
    encoding: "utf8",
    env: process.env,
    ...options,
  });
}
try {
  docker([
    "run",
    "-d",
    "--name",
    name,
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
    "USE_USER_GUID=false",
    "-e",
    "USER_COMMAND_COOLDOWN_SECONDS=0",
    "cart:verified",
  ]);
  let ready = false;
  for (let i = 0; i < 30; i++) {
    try {
      docker(
        [
          "exec",
          name,
          "node",
          "-e",
          "fetch('http://127.0.0.1:3000/readyz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))",
        ],
        { stdio: "ignore" },
      );
      ready = true;
      break;
    } catch {
      await new Promise((r) => setTimeout(r, 200));
    }
  }
  if (!ready) throw Error("Offline container failed readiness");
  const probe = `import assert from 'node:assert/strict';
 const c=await fetch('http://127.0.0.1:3000/api/v1/config').then(r=>r.json());assert.equal(c.useUserGuid,false);assert.equal(c.userCommandCooldownSeconds,0);
 let blocked=false;try{await fetch('https://example.com',{signal:AbortSignal.timeout(1500)});}catch{blocked=true;}assert.ok(blocked,'Outbound traffic must be blocked');
 console.log('Offline container ready; no outbound connection; effective settings verified.');`;
  docker(["exec", "-i", name, "node", "--input-type=module"], {
    input: probe,
    stdio: ["pipe", "inherit", "inherit"],
  });
  docker(
    [
      "run",
      "--rm",
      "--name",
      "cart-offline-browser",
      "--network",
      `container:${name}`,
      "--shm-size=256m",
      "--user",
      "1000:1000",
      "-e",
      "PLAYWRIGHT_BROWSERS_PATH=/browsers",
      "-e",
      "CART_TEST_URL=http://127.0.0.1:3000",
      "-e",
      "CART_TEST_OUTPUT=/mnt/cart/tmp/browser-offline",
      "-v",
      root + ":/app",
      "-v",
      "/mnt/cart/tmp:/mnt/cart/tmp",
      "-v",
      "/mnt/cart/tmp/node:/local-node:ro",
      "-v",
      "/home/roamance/.cache/ms-playwright:/browsers:ro",
      "-w",
      "/app",
      "mcr.microsoft.com/playwright:v1.61.1-noble",
      "/local-node/bin/node",
      "test/browser.mjs",
    ],
    { stdio: "inherit" },
  );
  const image = docker([
    "container",
    "inspect",
    name,
    "--format",
    "{{.Image}}",
  ]).trim();
  writeFileSync(
    "/mnt/cart/tmp/cart-acceptance/offline-result.json",
    JSON.stringify(
      {
        passed: true,
        image,
        checks: [
          "network none",
          "outbound request fails",
          "actual Docker viewer and API",
          "synchronized viewers",
          "headlights and horn",
          "fall/respawn",
          "admin including confirmed new run",
          "all runtime requests local",
        ],
      },
      null,
      2,
    ) + "\n",
  );
  console.log("Network-disabled Docker/browser acceptance passed.");
} finally {
  docker(["rm", "-f", name], { stdio: "ignore" });
}
