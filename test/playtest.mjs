import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, devices } from "playwright";
import { createApp } from "../src/server.mjs";
import { Store } from "../src/store.mjs";
import { readConfig } from "../src/config.mjs";
const password = randomBytes(24).toString("hex"),
  token = randomBytes(24).toString("hex");
let offset = 0;
const app = await createApp(
  readConfig({
    ADMIN_PASSWORD: password,
    API_TOKEN: token,
    MOBILE_JOIN_ENABLED: "true",
  }),
  { store: new Store(":memory:"), clock: () => Date.now() + offset },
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
  await phone.locator('[data-reaction="🤬"]').click();
  await view.bringToFront();
  await view.locator(".reaction-bubble").filter({ hasText: "🤬" }).waitFor();
  assert.ok(
    await view
      .locator("#reactions")
      .textContent()
      .then((t) => t.includes("Party tester")),
  );
  await phone.screenshot({
    path: join(output, "mobile-reactions.png"),
    fullPage: true,
  });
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
  await view.locator("canvas").hover();
  await view.mouse.wheel(0, -500);
  // Twenty distinct, executed horn commands in one level, never bypassing gameplay admission.
  for (let i = 0; i < 20; i++) {
    offset += 5100;
    app.game.admit({ payload: { command: "honk", user: "Goose tester" } });
    app.game.step();
  }
  await view.waitForFunction(() => window.cartView().gooseVisible);
  await view.screenshot({ path: join(output, "goose-approaches.png") });
  await view.waitForFunction(
    () => window.cartView().state.goose.stage === "driving",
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
  await view.screenshot({ path: join(output, "goose-achievement.png") });
  app.game.admin("newRun");
  await view.waitForFunction(
    () =>
      window.cartView().state.level === 1 &&
      window.cartView().gooseCoverVisible,
  );
  // Depletion is server authoritative; test clock accelerates only the wait to empty.
  app.game.world.battery = { remainingMs: 1, started: true };
  app.game.world.lights = true;
  app.game.step();
  await view.waitForFunction(
    () => window.cartView().state.phase === "RECHARGING",
  );
  await view.screenshot({ path: join(output, "battery-empty.png") });
  assert.ok(
    await view.evaluate(() => Math.abs(window.cartView().rechargeTilt) > 0),
  );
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
  assert.deepEqual(errors, []);
  console.log(
    "Playtest browsers passed: dark HUD, authenticated admin exemption, mobile reactions during cooldown, walking/boarding/driving goose, safe finish, permanent head cover, depletion shake/flicker, detached/recovered bags.",
  );
} finally {
  await browser.close();
  await app.close();
}
