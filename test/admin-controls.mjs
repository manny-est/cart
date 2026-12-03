import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
const fixturePassword = randomBytes(24).toString("hex"),
  fixtureToken = randomBytes(24).toString("hex");
import { chromium } from "playwright";
import { mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
const output =
  process.env.CART_ADMIN_TEST_OUTPUT ?? join(tmpdir(), "cart-admin");
await mkdir(output, { recursive: true });
import { createApp } from "../src/server.mjs";
import { Store } from "../src/store.mjs";
import { readConfig } from "../src/config.mjs";
const apps = [],
  errors = [];
const browser = await chromium.launch({
  headless: true,
  args: ["--no-sandbox", "--enable-unsafe-swiftshader"],
});
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
async function fixture(cooldownMs = 0, useUserGuid = false) {
  const app = await createApp(
    {
      ...readConfig({
        ADMIN_PASSWORD: fixturePassword,
        API_TOKEN: fixtureToken,
      }),
      cooldownMs,
      useUserGuid,
    },
    { store: new Store(":memory:") },
  );
  await app.listen({ host: "127.0.0.1", port: 0 });
  apps.push(app);
  const url = `http://127.0.0.1:${app.server.address().port}`;
  async function login(width = 1280, height = 1000) {
    const page = await browser.newPage({ viewport: { width, height } });
    page.on("pageerror", (e) => errors.push(e.message));
    await page.addInitScript(() =>
      Object.defineProperty(crypto, "randomUUID", {
        value: undefined,
        configurable: true,
      }),
    );
    await page.goto(url + "/admin");
    await page.locator("#password").fill(fixturePassword);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.locator("#dashboard").waitFor({ state: "visible" });
    return page;
  }
  return { app, url, login };
}
async function until(fn) {
  for (let i = 0; i < 150; i++) {
    if (await fn()) return;
    await delay(30);
  }
  throw Error("Timed out waiting for game result");
}
try {
  const { app, url, login } = await fixture(),
    page = await login();
  const requests = [];
  page.on("request", (r) => {
    if (r.url().endsWith("/api/v1/admin/commands")) requests.push(r);
  });
  async function click(label) {
    const response = page.waitForResponse(
      (r) =>
        r.url().endsWith("/api/v1/admin/commands") &&
        r.request().method() === "POST",
    );
    await page.getByRole("button", { name: label, exact: true }).click();
    const r = await response;
    assert.equal(r.status(), 202);
    const receipt = await r.json();
    await until(() => app.game.results.get(receipt.id)?.status !== "accepted");
    return app.game.results.get(receipt.id);
  }
  await page.locator("#steer-angle").fill("5");
  await page.locator("#move-distance").fill("3");
  await click("Steer left");
  assert.equal(app.game.world.cart.steering, -5);
  await click("Steer right");
  assert.equal(app.game.world.cart.steering, 0);
  await click("Steer right");
  assert.equal(app.game.world.cart.steering, 5);
  await click("Center steering");
  assert.equal(app.game.world.cart.steering, 0);
  const start = { ...app.game.world.cart };
  const forward = await click("Forward");
  assert.ok(Math.abs(forward.actualDistance - 3) < 1e-6);
  const reverse = await click("Reverse");
  assert.ok(Math.abs(reverse.actualDistance - 3) < 1e-6);
  assert.ok(
    Math.hypot(
      app.game.world.cart.x - start.x,
      app.game.world.cart.z - start.z,
    ) < 0.001,
  );
  assert.equal((await click("Honk")).status, "completed");
  await click("Toggle headlights");
  assert.equal(app.game.world.lights, true);
  await click("Stop command");
  await page.waitForFunction(
    () =>
      document.querySelector("#manual-lights").getAttribute("aria-pressed") ===
      "true",
  );
  assert.ok(requests.length >= 9);
  for (const r of requests) {
    const headers = await r.allHeaders();
    assert.ok(!headers.authorization);
    assert.ok(headers["x-csrf-token"]);
    assert.equal(r.postDataJSON().payload.user, "Admin test driver");
    assert.ok(r.postDataJSON().requestId);
  }
  const assets = await fetch(url + "/assets/admin.js").then((r) => r.text());
  assert.ok(!assets.includes(fixtureToken));
  assert.ok(!assets.includes(fixturePassword));
  await page.screenshot({
    path: output + "/admin-controls-desktop.png",
    fullPage: true,
  });
  await page
    .locator('[aria-labelledby="manual-title"]')
    .screenshot({ path: output + "/admin-controls-panel.png" });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({
    path: output + "/admin-controls-mobile.png",
    fullPage: true,
  });
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  // Default cooldown, both browser sessions share one driver; operator stop stays usable.
  const second = await fixture(5000),
    a = await second.login();
  await a.getByRole("button", { name: "Forward", exact: true }).click();
  await until(() => second.app.game.playerList().length === 1);
  await a.waitForFunction(() =>
    document
      .querySelector("#manual-status")
      .textContent.includes("Next command in"),
  );
  assert.ok(
    await a.getByRole("button", { name: "Honk", exact: true }).isDisabled(),
  );
  assert.ok(
    await a
      .getByRole("button", { name: "Emergency stop", exact: true })
      .isEnabled(),
  );
  await a.getByRole("button", { name: "Emergency stop", exact: true }).click();
  assert.equal(second.app.game.playerList()[0].acceptedCount, 1);
  const b = await second.login();
  assert.ok(
    await b.getByRole("button", { name: "Forward", exact: true }).isDisabled(),
  );
  await b.waitForFunction(
    () => !document.querySelector('[data-command="honk"]').disabled,
    null,
    { timeout: 10000 },
  );
  await b.getByRole("button", { name: "Honk", exact: true }).click();
  await until(() => second.app.game.playerList()[0].acceptedCount === 2);
  assert.equal(second.app.game.playerList().length, 1);
  const guid = await fixture(0, true),
    g = await guid.login();
  await g
    .getByRole("button", { name: "Toggle headlights", exact: true })
    .click();
  await until(() => guid.app.game.world.lights);
  assert.equal(
    guid.app.game.playerList()[0].guid,
    "90bf9f39-9e0f-4ce4-99fb-445e710a714e",
  );
  const noJs = await browser.newPage({ javaScriptEnabled: false });
  await noJs.goto(url + "/admin");
  await noJs.locator("#password").fill("no-js-synthetic-password");
  const nativePost = noJs.waitForRequest((r) =>
    r.url().includes("/api/v1/admin/login"),
  );
  await noJs.getByRole("button", { name: "Sign in", exact: true }).click();
  const submitted = await nativePost;
  assert.equal(submitted.method(), "POST");
  assert.ok(!submitted.url().includes("no-js-synthetic-password"));
  assert.deepEqual(errors, []);
  console.log(
    "Admin browser checks passed: all command buttons, distance/steering parameters, outcomes, shared five-second cooldown across sessions, immediate operator stop, GUID mode, no frontend token, HTTP-compatible request IDs, responsive layout.",
  );
} finally {
  await browser.close();
  for (const app of apps) await app.close();
}
