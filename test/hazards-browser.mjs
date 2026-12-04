import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, devices } from "playwright";
import { createApp } from "../src/server.mjs";
import { Store } from "../src/store.mjs";
import { readConfig } from "../src/config.mjs";
const password = randomBytes(24).toString("hex"),
  token = randomBytes(24).toString("hex");
const app = await createApp(
  readConfig({
    ADMIN_PASSWORD: password,
    API_TOKEN: token,
    MOBILE_JOIN_ENABLED: "true",
    USER_COMMAND_COOLDOWN_SECONDS: "0",
  }),
  { store: new Store(":memory:") },
);
await app.listen({ host: "127.0.0.1", port: 0 });
const base = `http://127.0.0.1:${app.server.address().port}`,
  output =
    process.env.CART_HAZARD_TEST_OUTPUT ?? join(tmpdir(), "cart-hazards");
await mkdir(output, { recursive: true });
const browser = await chromium.launch({
  headless: true,
  args: ["--no-sandbox", "--enable-unsafe-swiftshader"],
});
const errors = [];
try {
  const ctx = await browser.newContext({
    viewport: { width: 1440, height: 960 },
  });
  ctx.on("page", (p) => p.on("pageerror", (e) => errors.push(e.message)));
  const viewer = await ctx.newPage();
  await viewer.goto(base);
  await viewer.waitForFunction(
    () => window.cartView?.().connected && window.cartView().renderer,
  );
  const counts = await viewer.evaluate(() => window.cartView().hazardCounts);
  for (const k of ["box", "bush", "hole", "sand"])
    assert.ok(counts[k] >= 1, `${k} geometry rendered`);
  await viewer.screenshot({ path: join(output, "course-variety.png") });
  const admin = await ctx.newPage();
  await admin.goto(base + "/admin");
  await admin.locator("#password").fill(password);
  await admin.locator("#login-form button").click();
  await admin.locator("#dashboard").waitFor({ state: "visible" });
  const driveBox = await admin
    .locator('[aria-labelledby="manual-title"]')
    .boundingBox();
  const gooseBox = await admin
    .locator('[aria-labelledby="goose-title"]')
    .boundingBox();
  assert.ok(
    gooseBox.x > driveBox.x + driveBox.width,
    "desktop goose controls beside driving pad",
  );
  await admin.screenshot({
    path: join(output, "admin-layout-check.png"),
    fullPage: true,
  });
  assert.ok(
    gooseBox.y + gooseBox.height < 960,
    "goose controls fit first desktop viewport",
  );
  for (const id of ["player-details", "settings-details"]) {
    assert.equal(await admin.locator(`#${id}`).getAttribute("open"), null);
    await admin.locator(`#${id} summary`).focus();
    await admin.keyboard.press("Enter");
    assert.equal(await admin.locator(`#${id}`).getAttribute("open"), "");
    await admin.keyboard.press("Enter");
  }
  await admin.setViewportSize({ width: 390, height: 844 });
  assert.ok(
    await admin.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
    "phone admin has no horizontal overflow",
  );
  const phoneDrive = await admin
    .locator('[aria-labelledby="manual-title"]')
    .boundingBox();
  const phoneGoose = await admin
    .locator('[aria-labelledby="goose-title"]')
    .boundingBox();
  assert.ok(
    phoneGoose.y > phoneDrive.y + phoneDrive.height,
    "phone controls stack in reading order",
  );
  await admin.screenshot({
    path: join(output, "admin-compact-phone.png"),
    fullPage: true,
  });
  await admin.setViewportSize({ width: 1440, height: 960 });
  app.game.world.goose.used = true;
  app.game.world.goose.honks = 19;
  app.game.persist();
  await admin
    .locator("#goose-status")
    .filter({ hasText: "Summon used" })
    .waitFor();
  const before = {
    run: app.game.world.runId,
    attempt: app.game.world.attemptId,
    falls: app.game.world.falls,
  };
  const reset = admin.waitForResponse(
    (r) =>
      r.url().endsWith("/api/v1/admin/actions") &&
      r.request().postDataJSON()?.action === "resetGoose",
  );
  await admin.locator("#reset-goose").click();
  assert.equal((await reset).status(), 200);
  await admin.locator("#goose-status").filter({ hasText: "0/20" }).waitFor();
  assert.equal(app.game.world.goose.used, false);
  assert.equal(app.game.world.runId, before.run);
  assert.equal(app.game.world.attemptId, before.attempt);
  assert.equal(app.game.world.falls, before.falls);
  app.game.world.goose.used = true;
  for (let i = 1; i < 11; i++) app.game.admin("skip");
  await admin
    .locator("#goose-status")
    .filter({ hasText: "Levels 11–20" })
    .waitFor();
  await admin
    .locator("#goose-status")
    .filter({ hasText: "Summon available" })
    .waitFor();
  await admin.screenshot({
    path: join(output, "admin-goose-bands.png"),
    fullPage: true,
  });
  app.game.summonGoose();
  await viewer.bringToFront();
  await viewer.waitForFunction(() => window.cartView().gooseVisible);
  await admin.locator('[data-action="pause"]').click();
  await viewer.waitForFunction(
    () => window.cartView().state.phase === "PAUSED",
  );
  await viewer.waitForTimeout(150);
  const frozen = await viewer.evaluate(() => window.cartView().goosePosition);
  await viewer.waitForTimeout(650);
  const still = await viewer.evaluate(() => window.cartView().goosePosition);
  assert.ok(
    Math.hypot(...still.map((v, i) => v - frozen[i])) < 0.01,
    "paused goose presentation is stationary",
  );
  await admin.locator('[data-action="resume"]').click();
  await viewer.waitForFunction(
    () => window.cartView().state.phase === "ACTIVE",
  );
  await admin.locator("#manual-emergency-stop").click();
  // Isolated surface fixture; movement still goes through ordinary authenticated controls.
  app.game.admin("newRun", "sand-demo");
  app.game.world.course = {
    ...app.game.world.course,
    platforms: [{ x: 40, z: 0, length: 160, width: 60, heading: 0 }],
    obstacles: [],
    spawn: { x: 0, z: 0, heading: 0 },
    finish: { x: 100, z: 0, width: 18, heading: 0 },
    surfaces: [
      {
        kind: "sand",
        x: 7,
        z: 0,
        rx: 25,
        rz: 15,
        points: [
          { x: -12, z: -12 },
          { x: 20, z: -10 },
          { x: 29, z: -3 },
          { x: 24, z: 10 },
          { x: 3, z: 13 },
          { x: -14, z: 5 },
        ],
        forwardMultiplier: 0.25,
        reverseMultiplier: 0.5,
      },
    ],
  };
  app.game.world.levelInstanceId = randomUUID();
  app.game.respawn();
  app.game.persist();
  await viewer.bringToFront();
  await viewer.waitForFunction(
    () => window.cartView().state.terrain.kind === "sand",
  );
  await viewer
    .locator("#battery-hint")
    .filter({ hasText: "reverse escapes faster" })
    .waitFor();
  await viewer.screenshot({ path: join(output, "sand-traction.png") });
  const phoneCtx = await browser.newContext({
    ...devices["iPhone 13"],
    defaultBrowserType: undefined,
  });
  const phone = await phoneCtx.newPage();
  phone.on("pageerror", (e) => errors.push(e.message));
  await phone.goto(base + "/join");
  await phone.locator("#guest-name").fill("Sand tester");
  await phone.locator("#guest-join").click();
  await phone.locator("#controller").waitFor({ state: "visible" });
  await phone.locator("#guest-steering").filter({ hasText: "Sand" }).waitFor();
  await phone.locator('[data-guest-command="forward"]').click();
  await phone
    .locator("#guest-outcome")
    .filter({ hasText: "completed" })
    .waitFor();
  assert.ok(Math.abs(app.game.world.cart.x - 5) < 0.01);
  await phone.locator('[data-guest-command="reverse"]').click();
  await phone
    .locator("#guest-outcome")
    .filter({ hasText: "reverse: completed" })
    .waitFor();
  assert.ok(Math.abs(app.game.world.cart.x) < 0.01);
  assert.equal(app.game.world.falls, 0);
  await phone.screenshot({
    path: join(output, "phone-sand.png"),
    fullPage: true,
  });
  assert.deepEqual(errors, []);
  console.log(
    "Hazard browsers passed: solid box/bush/cup and crossable sand rendered; real admin reset/band rollover; terrain feedback, forward/reverse phone commands and preserved identity/progress.",
  );
} finally {
  await browser.close();
  await app.close();
}
