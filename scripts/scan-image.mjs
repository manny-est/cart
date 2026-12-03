// Scan an exported image without printing credential values. Optional secret file is comparison-only.
import { execFileSync, spawn } from "node:child_process";
import {
  mkdtempSync,
  rmSync,
  readdirSync,
  readFileSync,
  openSync,
  readSync,
  closeSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseEnv } from "node:util";
import { randomBytes } from "node:crypto";
const image = process.argv[2];
if (!image) throw Error("Supply the candidate image");
const secretFile = process.env.CART_SCAN_SECRETS_FILE;
const values = secretFile ? parseEnv(readFileSync(secretFile, "utf8")) : {};
for (const key of (process.env.CART_SCAN_SECRET_ENV_KEYS ?? "")
  .split(",")
  .filter(Boolean))
  values[key] = process.env[key];
const secrets = Object.entries(values)
  .filter(
    ([key, value]) =>
      /PASSWORD|TOKEN|SECRET|KEY/.test(key) &&
      typeof value === "string" &&
      value.length >= 8,
  )
  .map(([key, value]) => ({ key, value, bytes: Buffer.from(value) }));
const scrub = (text) =>
  secrets.reduce((s, v) => s.replaceAll(v.value, "[redacted]"), text);
const findings = [];
const directory = mkdtempSync(
    join(process.env.CART_VERIFY_TMPDIR ?? tmpdir(), "cart-image-scan-"),
  ),
  name = "cart-scan-" + randomBytes(5).toString("hex");
const docker = (args) =>
  execFileSync("docker", args, {
    encoding: "utf8",
    stdio: ["pipe", "pipe", "pipe"],
  });
function scanBuffer(buffer, path) {
  for (const secret of secrets)
    if (buffer.includes(secret.bytes))
      findings.push({ location: scrub(path), credential: secret.key });
}
try {
  scanBuffer(
    Buffer.from(docker(["image", "inspect", image])),
    "image configuration",
  );
  scanBuffer(
    Buffer.from(
      docker(["history", "--no-trunc", "--format", "{{json .}}", image]),
    ),
    "image layer history",
  );
  docker(["create", "--name", name, image]);
  await new Promise((resolve, reject) => {
    const output = spawn("docker", ["export", name], {
        stdio: ["ignore", "pipe", "pipe"],
      }),
      tar = spawn("tar", ["-xf", "-", "-C", directory], {
        stdio: ["pipe", "ignore", "pipe"],
      });
    output.stdout.pipe(tar.stdin);
    output.on("error", reject);
    tar.on("error", reject);
    output.on("close", (code) => {
      if (code) reject(Error("Image export failed"));
    });
    tar.on("close", (code) =>
      code ? reject(Error("Image extraction failed")) : resolve(),
    );
  });
  let files = 0;
  const longest = Math.max(1, ...secrets.map((s) => s.bytes.length));
  function walk(dir) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (entry.isFile()) {
        files++;
        const fd = openSync(path, "r"),
          chunk = Buffer.alloc(65536);
        let tail = Buffer.alloc(0),
          size;
        try {
          while ((size = readSync(fd, chunk)) > 0) {
            const data = Buffer.concat([tail, chunk.subarray(0, size)]);
            scanBuffer(data, path.slice(directory.length));
            tail = data.subarray(Math.max(0, data.length - longest + 1));
          }
        } finally {
          closeSync(fd);
        }
      }
    }
  }
  walk(directory);
  const unique = [
    ...new Map(findings.map((f) => [JSON.stringify(f), f])).values(),
  ];
  if (unique.length) {
    console.error(JSON.stringify({ findings: unique, rotationRequired: true }));
    process.exitCode = 1;
  } else
    console.log(
      `Image/frontend credential scan passed (${files} files; ${secrets.length} private comparison values; no values logged).`,
    );
} finally {
  try {
    docker(["rm", "-f", name]);
  } catch {}
  rmSync(directory, { recursive: true, force: true });
}
