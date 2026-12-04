import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";
import { createApp } from "../src/server.mjs";
import { readConfig } from "../src/config.mjs";
import { Store } from "../src/store.mjs";
const external = process.env.CART_TEST_URL;
const password = external
  ? process.env.ADMIN_PASSWORD
  : randomBytes(24).toString("hex");
const token = external
  ? process.env.API_TOKEN
  : randomBytes(24).toString("hex");
if (!password || !token)
  throw Error("External feature checks require independent test credentials");
let app;
if (!external) {
  app = await createApp(
    readConfig({
      ADMIN_PASSWORD: password,
      API_TOKEN: token,
      LOGO_ENABLED: "true",
      USER_COMMAND_COOLDOWN_SECONDS: "0",
    }),
    { store: new Store(":memory:") },
  );
  await app.listen({ host: "127.0.0.1", port: 0 });
}
const base = external ?? `http://127.0.0.1:${app.server.address().port}`;
const output =
  process.env.CART_FEATURE_TEST_OUTPUT ?? join(tmpdir(), "cart-features");
await mkdir(output, { recursive: true });
const browser = await chromium.launch({
  headless: true,
  args: ["--no-sandbox", "--enable-unsafe-swiftshader"],
});
const errors = [];
try {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 960 },
  });
  context.on("page", (page) =>
    page.on("pageerror", (e) => errors.push(e.message)),
  );
  const viewer = await context.newPage(),
    second = await context.newPage();
  for (const page of [viewer, second]) {
    await page.goto(base);
    await page.waitForFunction(
      () => window.cartView?.().connected && window.cartView().logoLoaded,
    );
  }
  assert.equal(await viewer.locator("#battery-time").textContent(), "10:00");
  const start = await viewer.evaluate(() => {
    const view = window.cartView();
    return {
      radius: view.startPadRadius,
      pad: view.state.course.platforms.find((p) => p.shape === "circle"),
    };
  });
  assert.ok(start.radius > 0, "the circular start is actually rendered");
  assert.equal(start.radius, start.pad.radius);
  await viewer.screenshot({ path: join(output, "circular-start.png") });
  const move = await fetch(base + "/api/v1/commands", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      payload: {
        command: "forward",
        user: "Battery start tester",
        distance: 1,
      },
    }),
  });
  assert.equal(move.status, 202);
  await viewer.waitForFunction(() => window.cartView().state.battery.started);
  const lights = await fetch(base + "/api/v1/commands", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      payload: {
        command: "lights",
        user: "Battery light tester",
        enabled: true,
      },
    }),
  });
  assert.equal(lights.status, 202);
  await viewer.waitForFunction(
    () =>
      window.cartView().state.lights &&
      window.cartView().state.battery.remainingSeconds <= 510,
  );
  assert.ok(
    (await viewer.locator("#battery-hint").textContent()).includes(
      "Headlights",
    ),
  );
  const admin = await context.newPage();
  await admin.goto(base + "/admin");
  await admin.locator("#password").fill(password);
  await admin.getByRole("button", { name: "Sign in", exact: true }).click();
  await admin.locator("#dashboard").waitFor({ state: "visible" });
  await admin.getByRole("tab", { name: "Appearance", exact: true }).click();
  const message =
    'Want to play? Send the command "cart help" to your division chatbot for more information.';
  await admin.getByRole("switch", { name: "Show message banner" }).check();
  await admin.locator("#banner-text").fill(message);
  await admin.getByRole("button", { name: "Save banner", exact: true }).click();
  for (const page of [viewer, second]) {
    await page.locator("#message-banner").waitFor({ state: "visible" });
    assert.equal(await page.locator("#message-banner").textContent(), message);
    assert.equal(
      await page.evaluate(
        () =>
          getComputedStyle(document.querySelector("#message-banner"))
            .fontFamily === getComputedStyle(document.body).fontFamily,
      ),
      true,
    );
  }
  await admin.locator("#banner-text").fill("Unsaved draft");
  await admin.waitForTimeout(1200);
  assert.equal(
    await admin.locator("#banner-text").inputValue(),
    "Unsaved draft",
  );
  await admin.locator("#banner-text").fill(message);
  await admin.getByRole("switch", { name: "Show message banner" }).uncheck();
  await admin.getByRole("button", { name: "Save banner", exact: true }).click();
  for (const page of [viewer, second])
    await page.locator("#message-banner").waitFor({ state: "hidden" });
  await admin.getByRole("switch", { name: "Show message banner" }).check();
  await admin.getByRole("button", { name: "Save banner", exact: true }).click();
  await viewer.locator("#message-banner").waitFor({ state: "visible" });
  const command = await fetch(base + "/api/v1/commands", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      payload: { command: "honk", user: "API pane tester" },
    }),
  });
  assert.equal(command.status, 202);
  await admin.getByRole("tab", { name: "API", exact: true }).click();
  await admin.waitForFunction(() =>
    document.querySelector("#api-example").value.includes("curl -X POST"),
  );
  assert.equal(await admin.locator("#api-redact").isChecked(), true);
  assert.ok(
    (await admin.locator("#api-example").inputValue()).includes(
      base + "/api/v1/commands",
    ),
  );
  assert.ok(
    !(await admin.locator("#api-example").inputValue()).includes(token),
  );
  assert.ok(
    (await admin.locator("#api-activity").textContent()).includes(
      "API pane tester",
    ),
  );
  assert.ok(
    (await admin.locator("#api-activity").textContent()).includes("[REDACTED]"),
  );
  await context.grantPermissions(["clipboard-read", "clipboard-write"], {
    origin: base,
  });
  await admin
    .getByRole("button", { name: "Copy command", exact: true })
    .click();
  assert.equal(
    await admin.evaluate(() => navigator.clipboard.readText()),
    await admin.locator("#api-example").inputValue(),
  );
  await admin.locator("#api-redact").uncheck();
  await admin.waitForFunction(
    (value) => document.querySelector("#api-example").value.includes(value),
    token,
  );
  assert.ok(
    (await admin.locator("#api-activity").textContent()).includes(token),
  );
  assert.ok(!(await viewer.locator("body").textContent()).includes(token));
  await admin.getByRole("tab", { name: "Game", exact: true }).click();
  assert.equal(await admin.locator("#api-redact").isChecked(), true);
  assert.equal(await admin.locator("#api-example").inputValue(), "");
  await admin.getByRole("tab", { name: "API", exact: true }).click();
  await admin.waitForFunction(() =>
    document.querySelector("#api-example").value.includes("[REDACTED]"),
  );
  // Only capture screenshots after restoring redaction, never with a visible credential.
  await admin.screenshot({
    path: join(output, "admin-api.png"),
    fullPage: true,
  });
  for (const [width, height, filename] of [
    [1440, 960, "viewer-branding.png"],
    [390, 844, "viewer-mobile.png"],
  ]) {
    await viewer.setViewportSize({ width, height });
    await viewer.bringToFront();
    await viewer.waitForTimeout(150);
    const layout = await viewer.evaluate(() => {
      const rect = (s) => {
        const r = document.querySelector(s).getBoundingClientRect();
        return { top: r.top, bottom: r.bottom, left: r.left, right: r.right };
      };
      return {
        counters: rect(".hud"),
        activity: rect(".activity-panel"),
        controls: rect(".view-controls"),
        banner: rect("#message-banner"),
        color: getComputedStyle(document.querySelector(".activity-panel"))
          .backgroundColor,
      };
    });
    assert.ok(layout.counters.top < 40 && layout.counters.right > width - 40);
    assert.ok(
      layout.activity.top > height / 2,
      "activity lives in the lower right",
    );
    assert.ok(
      layout.activity.bottom < layout.controls.top,
      "activity clears view controls",
    );
    if (
      layout.banner.left < layout.counters.right &&
      layout.banner.right > layout.counters.left
    )
      assert.ok(
        layout.banner.top >= layout.counters.bottom + 8,
        "banner clears counters/battery on small screens",
      );
    assert.ok(
      layout.banner.bottom < layout.activity.top,
      "banner does not overlap activity",
    );
    assert.match(layout.color, /^rgb\(/, "activity panel is fully opaque");
    await viewer.screenshot({ path: join(output, filename) });
  }
  // Browser text is escaped, including when the operator pastes markup.
  await admin.getByRole("tab", { name: "Appearance", exact: true }).click();
  await admin
    .locator("#banner-text")
    .fill('<img src=x onerror="window.bannerInjected=true">');
  await admin.getByRole("button", { name: "Save banner", exact: true }).click();
  await viewer.waitForFunction(() =>
    document.querySelector("#message-banner").textContent.startsWith("<img"),
  );
  assert.equal(await viewer.evaluate(() => window.bannerInjected), undefined);
  assert.equal(await viewer.locator("#message-banner img").count(), 0);
  await admin.getByRole("switch", { name: "Show message banner" }).uncheck();
  await admin.getByRole("button", { name: "Save banner", exact: true }).click();
  if (app) {
    const falls = app.game.world.falls,
      attempt = app.game.world.attemptId;
    await viewer.bringToFront();
    app.game.world.battery.remainingMs = 20;
    await viewer.waitForFunction(
      () => window.cartView().state.phase === "RECHARGING",
    );
    assert.ok(
      (await viewer.locator("#announcement").textContent()).includes(
        "Battery empty",
      ),
    );
    await viewer.screenshot({ path: join(output, "battery-recharge.png") });
    await viewer.waitForFunction(
      () =>
        window.cartView().state.phase === "ACTIVE" &&
        !window.cartView().state.battery.started,
    );
    assert.equal(app.game.world.falls, falls);
    assert.notEqual(app.game.world.attemptId, attempt);
    assert.equal(app.game.world.cart.x, app.game.world.course.spawn.x);
    assert.equal(await viewer.locator("#battery-time").textContent(), "8:30");
  }
  await admin.getByRole("button", { name: "Log out", exact: true }).click();
  assert.equal(await admin.locator("#api-example").inputValue(), "");
  if (app) {
    const port = app.server.address().port;
    await app.close();
    app = await createApp(
      readConfig({ ADMIN_PASSWORD: password, API_TOKEN: token }),
      { store: new Store(":memory:") },
    );
    await app.listen({ host: "127.0.0.1", port });
    await viewer.waitForFunction(
      () =>
        window.cartView().connected &&
        !window.cartView().state.presentation.logo.enabled &&
        !window.cartView().logoVisible,
    );
  }
  assert.deepEqual(errors, []);
  console.log(
    "Feature browser checks passed: banner edit/toggle/synchronization/plain-text theme, default roof texture, battery countdown/headlight draw/recharge, protected API activity/redaction/reveal, clipboard examples, tab/logout cleanup, desktop/mobile counters and opaque lower-right activity layout.",
  );
} finally {
  await browser.close();
  if (app) await app.close();
}
