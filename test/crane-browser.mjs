import { chromium, devices } from "playwright";
import { createApp } from "../src/server.mjs";
import { Store } from "../src/store.mjs";
import { readConfig } from "../src/config.mjs";
import { randomBytes } from "node:crypto";
import { mkdir } from "node:fs/promises";
import assert from "node:assert/strict";
const app = await createApp(
  readConfig({
    ADMIN_PASSWORD: randomBytes(24).toString("hex"),
    API_TOKEN: randomBytes(24).toString("hex"),
    MOBILE_JOIN_ENABLED: "true",
    COOKIE_NAMESPACE: "crane_browser",
    REVIEW_LABEL: "CRANE REVIEW · NOT PRODUCTION",
  }),
  { store: new Store(":memory:") },
);
await app.listen({ host: "0.0.0.0", port: 0 });
const url = `http://crane.test:${app.server.address().port}`;
app.game.config.publicOrigin = url;
app.game.setMode("crane");
const browser = await chromium.launch({
  headless: true,
  args: [
    "--no-sandbox",
    "--no-proxy-server",
    "--host-resolver-rules=MAP crane.test 127.0.0.1",
    "--use-gl=angle",
    "--use-angle=swiftshader",
    "--enable-unsafe-swiftshader",
  ],
});
const output =
  process.env.CART_CRANE_TEST_OUTPUT ?? "/mnt/cart/tmp/crane-browser";
await mkdir(output, { recursive: true });
const errors = [];
try {
  const vc = await browser.newContext({
      viewport: { width: 1440, height: 900 },
    }),
    viewer = await vc.newPage();
  viewer.on("pageerror", (e) => errors.push(e.message));
  await viewer.goto(url);
  await viewer.waitForFunction(() =>
    document.querySelector("#crane-hud")?.textContent.includes("LOADED"),
  );
  await viewer.locator("#review-build").waitFor();
  const join = async (name) => {
    const ctx = await browser.newContext({ ...devices["iPhone 13"] });
    const p = await ctx.newPage();
    p.on("pageerror", (e) => errors.push(e.message));
    await p.goto(url + "/join");
    await p.locator("#guest-name").fill(name);
    await p.locator("#guest-join").click();
    await p.locator("#controller").waitFor();
    return p;
  };
  const a = await join("Harbor One"),
    b = await join("Harbor Two");
  await a.locator("#crane-host").waitFor();
  assert.equal(await b.locator("#crane-host").isVisible(), false);
  await a.locator("#crane-host summary").click();
  await a.locator("#crane-host-target").fill("1");
  await a.locator("#crane-host-rules button").click();
  await a.locator('[data-crane-action="start"]').click();
  await a.waitForFunction(
    () =>
      document.querySelector("#guest-ready").textContent === "Ready to drive",
  );
  await a.locator('[data-guest-command="grab"]').click();
  await a.waitForFunction(() =>
    document.querySelector("#guest-team").textContent.includes("Holding cargo"),
  );
  await b.locator('[data-guest-command="raise"]').click();
  await viewer.locator("#sound").click();
  await viewer.locator("#music").click();
  await a.screenshot({ path: output + "/phone.png" });
  await viewer.screenshot({ path: output + "/viewer.png" });
  app.game.crane.w.job.dark = true;
  await viewer.waitForFunction(() => document.body.classList.contains("dark"));
  await viewer.screenshot({ path: output + "/night.png" });
  app.game.crane.w.job.dark = false;
  await a.locator("#crane-host-guest").selectOption({ label: "Harbor Two" });
  await a.locator("#crane-host-transfer").click();
  await b.locator("#crane-host").waitFor();
  await a.waitForFunction(() => document.querySelector("#crane-host").hidden);
  const admin = await browser.newPage();
  admin.on("pageerror", (e) => errors.push(e.message));
  await admin.goto(url + "/admin");
  await admin
    .locator('input[type="password"]')
    .fill(app.game.config.adminPassword);
  await admin.locator("#login button").click();
  await admin.locator("#dashboard").waitFor();
  await admin.locator("#competition-admin").evaluate((n) => (n.open = true));
  await admin.locator("#crane-admin").waitFor();
  await admin.locator('[data-crane-admin="pause"]').click();
  await admin.waitForFunction(() =>
    document
      .querySelector("#crane-admin-status")
      .textContent.includes("PAUSED"),
  );
  await admin.screenshot({ path: output + "/admin.png" });
  assert.deepEqual(errors, []);
  assert.ok(await viewer.locator("[data-join-qr]").isVisible());
  console.log(
    "Crane viewer/two phones/host transfer/password admin/music/effects/QR browser flow passed. No physical device/speaker claim.",
  );
} finally {
  await browser.close();
  await app.close();
}
