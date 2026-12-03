// Build/verify an isolated candidate, or verify the supplied image. Never reads deployment .env.
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
const supplied = process.argv[2] ?? process.env.CART_VERIFY_IMAGE;
const image = supplied ?? `cart-verification:${randomBytes(5).toString("hex")}`;
try {
  if (!supplied) {
    const revision = execFileSync("git", ["rev-parse", "HEAD"], {
      encoding: "utf8",
    }).trim();
    execFileSync(
      "docker",
      [
        "build",
        "--build-arg",
        `SOURCE_COMMIT=${revision}`,
        "--build-arg",
        `VERSION=${JSON.parse(readFileSync("package.json")).version}`,
        "-t",
        image,
        ".",
      ],
      { stdio: "inherit" },
    );
  }
  execFileSync(process.execPath, ["scripts/verify-image.mjs", image], {
    stdio: "inherit",
  });
} finally {
  if (!supplied)
    execFileSync("docker", ["image", "rm", image], { stdio: "ignore" });
}
