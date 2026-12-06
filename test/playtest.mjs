import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, devices } from "playwright";
import { createApp } from "../src/server.mjs";
import { Store } from "../src/store.mjs";
import { GOOSE_TIMING } from "../src/goose.mjs";
import { readConfig } from "../src/config.mjs";
const password = randomBytes(24).toString("hex"),
  token = randomBytes(24).toString("hex");
let offset = 0,
  heldTime = null;
const app = await createApp(
  readConfig({
    ADMIN_PASSWORD: password,
    API_TOKEN: token,
    MOBILE_JOIN_ENABLED: "true",
  }),
  {
    store: new Store(":memory:"),
    clock: () => heldTime ?? Date.now() + offset,
  },
);
await app.listen({ host: "127.0.0.1", port: 0 });
const base = `http://127.0.0.1:${app.server.address().port}`,
  output = process.env.CART_PLAYTEST_OUTPUT ?? join(tmpdir(), "cart-playtest");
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
  const view = await ctx.newPage();
  await view.goto(base);
  await view.waitForFunction(
    () => window.cartView?.().connected && window.cartView().renderer,
  );
  const admin = await ctx.newPage();
  await admin.goto(base + "/admin");
  await admin.locator("#password").fill(password);
  await admin.locator("#login-form button").click();
  await admin.locator("#dashboard").waitFor({ state: "visible" });
  await admin.locator("#admin-cooldown-disabled").check();
  await admin.waitForTimeout(1100);
  await admin.locator('[data-command="steerLeft"]').click();
  await admin.waitForTimeout(300);
  await admin.locator('[data-command="steerRight"]').click();
  await admin.waitForTimeout(300);
  assert.ok(!(await admin.locator('[data-command="honk"]').isDisabled()));
  await admin.screenshot({
    path: join(output, "admin-cooldown.png"),
    fullPage: true,
  });
  const phoneContext = await browser.newContext({
    ...devices["iPhone 13"],
    defaultBrowserType: undefined,
  });
  const phone = await phoneContext.newPage();
  phone.on("pageerror", (e) => errors.push(e.message));
  await phone.goto(base + "/join");
  await phone.locator("#guest-name").fill("Party tester");
  await phone.locator("#guest-join").click();
  await phone.locator("#controller").waitFor({ state: "visible" });
  await phone.locator('[data-guest-command="honk"]').click();
  await phone
    .locator("#guest-ready")
    .filter({ hasText: "Next move" })
    .waitFor();
  // Sample authoritative animation ages, not an assumed software-rendering frame rate.
  // Keep timers/RAF and the actual reaction API/DOM running normally.
  heldTime = Date.now() + offset;
  await view.clock.setFixedTime(heldTime);
  await view.evaluate(() => document.fonts.ready);
  await phone.locator('[data-reaction="🤬"]').click();
  await view.bringToFront();
  await view.locator(".reaction-bubble").filter({ hasText: "🤬" }).waitFor();
  assert.ok(
    await view
      .locator("#reactions")
      .textContent()
      .then((t) => t.includes("Party tester")),
  );
  const reaction = view.locator(".reaction-bubble").filter({ hasText: "🤬" });
  await view.waitForFunction(() => {
    const n = [...document.querySelectorAll(".reaction-bubble")].find((n) =>
      n.textContent.includes("🤬"),
    );
    return (
      n &&
      getComputedStyle(n).transform !== "none" &&
      Number(getComputedStyle(n).opacity) > 0.99
    );
  });
  const first = await reaction.evaluate((n) => {
    const r = n.getBoundingClientRect(),
      s = getComputedStyle(n),
      p = window.cartView().cartScreen;
    return {
      top: r.top,
      width: r.width,
      opacity: Number(s.opacity),
      near: Math.hypot(r.left + r.width / 2 - p.x, r.bottom - p.y),
    };
  });
  assert.ok(
    first.near < 150,
    "reaction starts near the rendered cart, not the bottom of the screen",
  );
  heldTime += 800;
  await view.clock.setFixedTime(heldTime);
  await view.waitForFunction(
    (t) => window.cartView().state.serverTime === t,
    heldTime,
  );
  await view.waitForFunction(() => {
    const n = [...document.querySelectorAll(".reaction-bubble")].find((n) =>
      n.textContent.includes("🤬"),
    );
    return n && Number(getComputedStyle(n).opacity) <= 0.81;
  });
  const next = await reaction.evaluate((n) => {
    const r = n.getBoundingClientRect();
    return {
      top: r.top,
      width: r.width,
      opacity: Number(getComputedStyle(n).opacity),
    };
  });
  assert.ok(next.top < first.top - 8, "reaction floats upward");
  assert.ok(next.width > first.width, "reaction grows slightly");
  assert.ok(next.opacity < first.opacity, "reaction fades");
  await view.screenshot({
    path: join(output, "cart-reaction.png"),
    clip: { x: 330, y: 280, width: 760, height: 420 },
  });
  await phone.screenshot({
    path: join(output, "mobile-reactions.png"),
    fullPage: true,
  });
  heldTime += 4001;
  await view.clock.setFixedTime(heldTime);
  await reaction.waitFor({ state: "detached", timeout: 6000 });
  // Resume forward-moving wall time without reintroducing an expired reaction.
  offset = heldTime - Date.now();
  heldTime = null;
  await view.clock.setSystemTime(Date.now() + offset);
  await admin.getByRole("tab", { name: "Mobile", exact: true }).click();
  await admin.locator("#mobile-enabled").uncheck();
  await view.locator("#join-panel").waitFor({ state: "hidden" });
  for (let i = 1; i < 4; i++) app.game.admin("skip");
  await view.waitForFunction(() => window.cartView().state.level === 4);
  await view.bringToFront();
  for (const selector of [".hud", ".activity-panel"]) {
    const bg = await view
      .locator(selector)
      .evaluate((n) => getComputedStyle(n).backgroundColor);
    assert.equal(bg, "rgb(28, 48, 47)");
  }
  await view.screenshot({ path: join(output, "dark-ui.png") });
  app.game.admin("skip");
  await view.waitForFunction(() => window.cartView().state.level === 5);

  // Twenty distinct, executed horn commands in one level, never bypassing gameplay admission.
  for (let i = 0; i < 20; i++) {
    offset += 5100;
    app.game.admit({ payload: { command: "honk", user: "Goose tester" } });
    app.game.step();
  }
  heldTime = app.game.world.goose.since + 750;
  await view.waitForFunction(() => {
    const v = window.cartView({ visuals: true });
    return (
      v.state.goose.stage === "walking" &&
      v.gooseVisibility?.visibleSamples >= 2 &&
      v.gooseVisibility.heightPx >= 15
    );
  });
  await view.screenshot({ path: join(output, "goose-approaches.png") });
  heldTime = app.game.world.goose.since + GOOSE_TIMING.walkMs + 1;
  app.game.step();
  heldTime += 1000;
  app.game.step();
  await view.waitForFunction(
    () => window.cartView().state.goose.stage === "boarding",
  );
  await view.screenshot({ path: join(output, "goose-boarding.png") });
  offset = heldTime - Date.now();
  heldTime = null;
  await view.waitForFunction(
    () =>
      window.cartView({ visuals: true }).state.goose.stage === "driving" &&
      window.cartView({ visuals: true }).gooseVisibility?.visibleSamples >= 1,
    {},
    { timeout: 20000 },
  );
  await view.screenshot({ path: join(output, "goose-driving.png") });
  await view.waitForFunction(
    () => window.cartView().state.gooseAchievement,
    {},
    { timeout: 45000 },
  );
  assert.equal(app.game.world.falls, 0);
  await view.waitForFunction(() => {
    const v = window.cartView({ visuals: true });
    return (
      v.gooseCoverVisibility?.visibleSamples >= 1 &&
      v.gooseCoverVisibility.heightPx >= 8
    );
  });
  assert.equal(await view.locator("#goose-achievement").isVisible(), true);
  await view.screenshot({ path: join(output, "goose-achievement.png") });
  app.game.admin("newRun");
  await view.waitForFunction(
    () =>
      window.cartView().state.level === 1 &&
      window.cartView().gooseCoverVisible,
  );
  const geometry = await view.evaluate(
    () => window.cartView({ visuals: true }).clubRoof,
  );
  assert.ok(
    geometry.clearance > 0.3,
    "all eight shortened clubs remain below the roof",
  );
  assert.equal(
    geometry.coverIntersectsRoof,
    false,
    "plush cover stays behind the roof",
  );
  app.game.admit({
    payload: {
      command: "forward",
      user: "Club clearance tester",
      distance: 20,
    },
  });
  for (let i = 0; i < 6; i++) {
    await view.waitForTimeout(100);
    const g = await view.evaluate(
      () => window.cartView({ visuals: true }).clubRoof,
    );
    assert.ok(g.clearance > 0.25, `Moving clubs retain >0.25 roof clearance; observed ${g.clearance} (highest ${g.highestClub}, roof ${g.roofUnderside})`);
    assert.equal(g.coverIntersectsRoof, false);
  }
  await view.locator("canvas").hover();
  await view.mouse.wheel(0, -1300);
  await view.waitForTimeout(400);
  await view.screenshot({
    path: join(output, "short-clubs-cover-closeup.png"),
  });
  await view.locator("#reset-view").click();
  await view.reload();
  await view.waitForFunction(
    () =>
      window.cartView({ visuals: true }).gooseCoverVisibility?.visibleSamples >=
      1,
  );
  assert.equal(await view.locator("#goose-achievement").isVisible(), true);
  // Depletion is server authoritative; test clock accelerates only the wait to empty.
  app.game.world.battery = { remainingMs: 1, started: true };
  app.game.world.lights = true;
  app.game.step();
  // Sample the actual rendered tilt and phase together. A software-rendered
  // screenshot can outlast the two-second recharge and must not move the check
  // into the next ACTIVE phase, where a level cart is correct.
  const chargingFrame = await view.waitForFunction(() => {
    const v = window.cartView();
    return v.state.phase === "RECHARGING" && Math.abs(v.rechargeTilt) > 0
      ? { phase: v.state.phase, tilt: v.rechargeTilt } : false;
  });
  const chargingPose = await chargingFrame.jsonValue();
  assert.equal(chargingPose.phase, "RECHARGING");
  assert.ok(Math.abs(chargingPose.tilt) > 0);
  await view.screenshot({ path: join(output, "battery-empty.png") });
  await view.waitForFunction(() => window.cartView().state.phase === "ACTIVE");
  assert.equal(app.game.world.falls, 0);
  app.game.world.falls++;
  app.game.transition("FALLING");
  await view.waitForFunction(() => window.cartView().bagsDetached);
  await view.screenshot({ path: join(output, "loose-bags.png") });
  await view.waitForFunction(
    () =>
      window.cartView().state.phase === "ACTIVE" &&
      !window.cartView().bagsDetached,
  );
  assert.equal(
    await view.evaluate(() => window.cartView().gooseCoverVisible),
    true,
  );
  for (let i = 1; i < 4; i++) app.game.admin("skip");
  await view.waitForFunction(() => window.cartView().state.level === 4);
  app.game.summonGoose();
  heldTime = app.game.world.goose.since + 750;
  await view.waitForFunction(() => {
    const v = window.cartView({ visuals: true });
    return (
      v.gooseVisibility?.visibleSamples >= 2 &&
      v.gooseCoverVisibility?.visibleSamples >= 1
    );
  });
  await view.screenshot({ path: join(output, "goose-night.png") });
  app.game.admin("stop");
  offset = heldTime - Date.now();
  heldTime = null;
  assert.deepEqual(errors, []);
  console.log(
    "Playtest browsers passed: dark HUD, authenticated admin exemption, mobile reactions during cooldown, walking/boarding/driving goose, safe finish, permanent head cover, depletion shake/flicker, detached/recovered bags.",
  );
} finally {
  await browser.close();
  await app.close();
}
