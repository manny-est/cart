import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, devices } from "playwright";
import jsQR from "jsqr";
import { createApp } from "../src/server.mjs";
import { Store } from "../src/store.mjs";
import { readConfig } from "../src/config.mjs";
const external = process.env.CART_TEST_URL;
if (external && process.env.CART_TEST_ISOLATED !== "1")
  throw Error(
    "External mobile acceptance requires CART_TEST_ISOLATED=1 and independent test credentials",
  );
const password = external
  ? process.env.ADMIN_PASSWORD
  : randomBytes(24).toString("hex");
const token = external
  ? process.env.API_TOKEN
  : randomBytes(24).toString("hex");
assert.ok(password && token);
let app,
  offset = 0;
if (!external) {
  app = await createApp(
    readConfig({ ADMIN_PASSWORD: password, API_TOKEN: token }),
    { store: new Store(":memory:"), clock: () => Date.now() + offset },
  );
  await app.listen({ host: "0.0.0.0", port: 0 });
}
const base = external ?? `http://127.0.0.1:${app.server.address().port}`;
const screenURL = new URL(base);
screenURL.hostname = "cart.test";
const url = screenURL.origin;
const output =
  process.env.CART_MOBILE_TEST_OUTPUT ?? join(tmpdir(), "cart-mobile-browser");
await mkdir(output, { recursive: true });
const browser = await chromium.launch({
  headless: true,
  args: [
    "--no-sandbox",
    "--enable-unsafe-swiftshader",
    "--no-proxy-server",
    "--host-resolver-rules=MAP cart.test 127.0.0.1",
  ],
});
const errors = [],
  requests = [],
  posts = [];
async function screenshot(page, name) {
  await page.screenshot({ path: join(output, name) });
}
async function untilReady(page) {
  await page
    .getByRole("heading", { name: "Ready to drive", exact: true })
    .waitFor({ timeout: 15000 });
}
try {
  const tv = await browser.newContext({
      viewport: { width: 1920, height: 1080 },
    }),
    adminContext = await browser.newContext({
      viewport: { width: 1200, height: 1000 },
    });
  const viewer = await tv.newPage(),
    admin = await adminContext.newPage();
  for (const p of [viewer, admin])
    p.on("pageerror", (e) => errors.push(e.message));
  await viewer.goto(url);
  await viewer.waitForFunction(() => window.cartView?.().connected);
  assert.equal(await viewer.locator("#join-panel").isVisible(), false);
  await admin.goto(url + "/admin");
  await admin.locator("#password").fill(password);
  await admin.getByRole("button", { name: "Sign in", exact: true }).click();
  await admin.locator("#dashboard").waitFor({ state: "visible" });
  await admin.getByRole("tab", { name: "Mobile", exact: true }).click();
  await admin.locator("#mobile-enabled").check();
  await viewer.locator("#join-panel").waitFor({ state: "visible" });
  const expected = url + "/join";
  assert.equal(
    await viewer.locator("[data-join-link]").getAttribute("href"),
    expected,
  );
  const qr = await viewer.locator("[data-join-qr]").evaluate(async (img) => {
    await img.decode();
    const c = document.createElement("canvas");
    c.width = img.naturalWidth;
    c.height = img.naturalHeight;
    const ctx = c.getContext("2d");
    ctx.drawImage(img, 0, 0);
    return {
      data: Array.from(ctx.getImageData(0, 0, c.width, c.height).data),
      width: c.width,
      height: c.height,
    };
  });
  assert.equal(
    jsQR(new Uint8ClampedArray(qr.data), qr.width, qr.height)?.data,
    expected,
    "Independent QR decoder reads the real custom-port join URL",
  );
  await screenshot(viewer, "game-qr.png");
  const boxes = await viewer.evaluate(() =>
    [
      "#join-panel",
      ".hud",
      ".activity-panel",
      "#message-banner",
      ".brand",
      ".game-footer",
    ].map((selector) => {
      const n = document.querySelector(selector),
        r = n.getBoundingClientRect();
      return {
        selector,
        hidden: n.hidden,
        x: r.x,
        y: r.y,
        right: r.right,
        bottom: r.bottom,
      };
    }),
  );
  const q = boxes[0];
  for (const b of boxes.slice(1).filter((b) => !b.hidden))
    assert.ok(
      q.right <= b.x || q.x >= b.right || q.bottom <= b.y || q.y >= b.bottom,
      `QR clears ${b.selector}`,
    );
  await admin.getByRole("tab", { name: "Appearance", exact: true }).click();
  await admin.locator("#banner-text").fill("Scan to join the shared drive.");
  await admin.locator("#banner-enabled").check();
  await admin.getByRole("button", { name: "Save banner", exact: true }).click();
  await viewer.locator("#message-banner").waitFor({ state: "visible" });
  for (const [width, height] of [
    [1000, 800],
    [390, 844],
    [360, 800],
  ]) {
    await viewer.setViewportSize({ width, height });
    const layout = await viewer.evaluate(() =>
      [
        "#join-panel",
        ".hud",
        ".activity-panel",
        "#message-banner",
        ".brand",
        ".game-footer",
      ].map((selector) => {
        const n = document.querySelector(selector),
          r = n.getBoundingClientRect();
        return { selector, x: r.x, y: r.y, right: r.right, bottom: r.bottom };
      }),
    );
    const panel = layout[0];
    for (const item of layout.slice(1))
      assert.ok(
        panel.right <= item.x ||
          panel.x >= item.right ||
          panel.bottom <= item.y ||
          panel.y >= item.bottom,
        `Responsive QR clears ${item.selector} at ${width}: ${JSON.stringify({panel,item})}`,
      );
  }
  await viewer.setViewportSize({ width: 1920, height: 1080 });
  // LINK-only removes QR nodes in both presentations, including after QR was shown.
  await admin.getByRole("tab", { name: "Mobile", exact: true }).click();
  await admin.locator("#mobile-join-mode").selectOption("link");
  await viewer.waitForFunction(() => document.querySelector('#join-panel').dataset.joinMode === 'link');
  assert.equal(await viewer.locator('[data-join-qr]').count(), 0);
  assert.equal(await admin.locator('[data-join-qr]').count(), 0);
  assert.equal(await viewer.locator('[data-join-link]').evaluate(el => getComputedStyle(el).userSelect), 'text');
  // Exercise the HTTP LAN fallback, where navigator.clipboard is unavailable.
  await viewer.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {configurable:true,value:undefined});
    document.execCommand = command => {
      if (command !== 'copy') return false;
      window.copiedJoinLink = window.getSelection().toString();
      return true;
    };
  });
  await viewer.locator('[data-join-copy]').click();
  assert.equal(await viewer.evaluate(() => window.copiedJoinLink), expected);
  await viewer.locator('[data-join-copy-status]').filter({hasText:'Join link copied.'}).waitFor();
  // Both clipboard rejection and absent APIs leave a safe manual-copy path.
  await viewer.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {configurable:true,value:{writeText:async()=>{throw Error('denied')}}});
    document.execCommand = () => false;
  });
  await viewer.locator('[data-join-copy]').click();
  await viewer.locator('[data-join-copy-status]').filter({hasText:'Select and copy'}).waitFor();
  assert.equal(await viewer.evaluate(()=>window.getSelection().toString()),expected);
  await viewer.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {configurable:true,value:{writeText:async text=>{window.copiedJoinLink=text}}});
  });
  await viewer.locator('[data-join-copy]').click();
  await viewer.locator('[data-join-copy-status]').filter({hasText:'Join link copied.'}).waitFor();
  assert.equal(await viewer.evaluate(()=>window.copiedJoinLink),expected);
  const sharedJoinURL = await viewer.locator('[data-join-link]').getAttribute('href');
  await screenshot(viewer, 'game-link-only.png');
  await viewer.reload();
  await viewer.waitForFunction(() => window.cartView?.().connected && document.querySelector('#join-panel').dataset.joinMode === 'link');
  assert.equal(await viewer.locator('[data-join-qr]').count(),0,'A fresh link-only viewer never renders a QR');
  const phones = [];
  for (const profile of ["iPhone 13", "Pixel 7"]) {
    const context = await browser.newContext({ ...devices[profile] });
    const page = await context.newPage();
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("request", (r) => {
      requests.push(r.url());
      if (r.method() === "POST" && r.url().endsWith("/mobile/commands"))
        posts.push(JSON.parse(r.postData()));
    });
    page.on("response", async (r) => {
      if (r.url().endsWith("/mobile/state") && r.ok()) {
        const d = await r.json().catch(() => null);
        if (d) {
          assert.ok(!("course" in d));
          assert.ok(!("feed" in d));
          assert.ok(!JSON.stringify(d).includes(token));
          assert.ok(!JSON.stringify(d).includes(password));
        }
      }
    });
    await page.goto(sharedJoinURL);
    await page.locator("#guest-join").waitFor();
    await page.waitForFunction(
      () => !document.querySelector("#guest-join").disabled,
    );
    phones.push({ context, page });
  }
  const first = phones[0].page,
    second = phones[1].page;
  await screenshot(first, "mobile-registration.png");
  await first.locator("#guest-name").fill("Avery");
  await first.getByRole("button", { name: "Join game", exact: true }).click();
  await untilReady(first);
  await first.evaluate(() => window.scrollTo(0, 0));
  await screenshot(first, "mobile-ready.png");
  const controls = await first.locator(".phone-effects").boundingBox();
  assert.ok(
    controls.y + controls.height <= first.viewportSize().height,
    "All effects/stop controls fit the portrait viewport",
  );
  await second.locator("#guest-name").fill("ＡＶＥＲＹ");
  await second.getByRole("button", { name: "Join game", exact: true }).click();
  await second
    .locator("#join-feedback")
    .filter({ hasText: "already in use" })
    .waitFor();
  await second.locator("#guest-name").fill("Jordan");
  await second.getByRole("button", { name: "Join game", exact: true }).click();
  await untilReady(second);
  await viewer.waitForFunction(() =>
    document.querySelector("[data-join-count]").textContent.startsWith("2 /"),
  );
  await first.getByRole("button", { name: "Forward", exact: true }).click();
  await first.getByRole("heading", { name: /Next move in/ }).waitFor();
  await screenshot(first, "mobile-cooldown.png");
  assert.equal(
    await first.getByRole("button", { name: "Stop", exact: true }).isDisabled(),
    true,
  );
  await untilReady(second);
  await second.getByRole("button", { name: "Honk", exact: true }).click();
  await viewer.locator("#feed").filter({ hasText: "Avery" }).waitFor();
  await admin.locator("#mobile-join-mode").selectOption("qr");
  await viewer.locator('[data-join-qr]').waitFor();
  assert.equal(await viewer.locator('[data-join-link]').getAttribute('href'), expected);
  await first.reload();
  await first.getByRole("heading", { name: /Next move in/ }).waitFor();
  const tab = await phones[0].context.newPage();
  await tab.goto(url + "/join");
  await tab.getByRole("heading", { name: /Next move in/ }).waitFor();
  assert.equal(await tab.locator("#guest-player").textContent(), "Avery");
  await tab.close();
  await phones[0].context.setOffline(true);
  await first
    .getByRole("heading", { name: "Connection lost", exact: true })
    .waitFor({ timeout: 10000 });
  await screenshot(first, "mobile-disconnected.png");
  const count = posts.length;
  await phones[0].context.setOffline(false);
  await untilReady(first);
  assert.equal(posts.length, count, "Reconnection never replays a press");
  await untilReady(second);
  const holdCount = posts.length;
  const hornButton = await second
    .getByRole("button", { name: "Honk", exact: true })
    .boundingBox();
  await second.mouse.move(
    hornButton.x + hornButton.width / 2,
    hornButton.y + hornButton.height / 2,
  );
  await second.mouse.down();
  await second.waitForTimeout(900);
  assert.equal(posts.length, holdCount, "Holding does not continuously submit");
  await second.mouse.up();
  await second.getByRole("heading", { name: /Next move in/ }).waitFor();
  assert.equal(
    posts.length,
    holdCount + 1,
    "One release submits one discrete press",
  );
  let failOnce = true;
  await first.route("**/api/v1/mobile/commands", async (route) => {
    if (failOnce) {
      failOnce = false;
      await route.abort("failed");
    } else await route.continue();
  });
  await first.getByRole("button", { name: "Lights", exact: true }).click();
  await first.locator("#guest-retry").waitFor({ state: "visible" });
  await first.waitForFunction(
    () => !document.querySelector("#guest-retry").disabled,
  );
  const beforeRetry = posts.length;
  await first.waitForTimeout(500);
  assert.equal(
    posts.length,
    beforeRetry,
    "Uncertain presses require explicit retry",
  );
  await first
    .getByRole("button", { name: "Retry last press", exact: true })
    .click();
  assert.equal(
    posts.at(-1).requestId,
    posts.at(-2).requestId,
    "Explicit retry reuses intention ID",
  );
  await first.unroute("**/api/v1/mobile/commands");
  await first.locator("#guest-lights").filter({ hasText: "on" }).waitFor();
  await first.locator("#guest-distance").selectOption("10");
  await first.locator("#guest-angle").selectOption("5");
  for (const command of [
    "steerLeft",
    "steerRight",
    "steerCenter",
    "reverse",
    "honk",
    "stop",
  ]) {
    if (app) offset += 5100;
    await untilReady(first);
    await first.locator(`[data-guest-command="${command}"]`).click();
    await first.waitForFunction(
      () =>
        !document
          .querySelector("#guest-ready")
          .textContent.startsWith("Sending"),
    );
    await first.waitForTimeout(150);
  }
  assert.ok(
    posts.some(
      (x) => x.payload.command === "reverse" && x.payload.distance === 10,
    ),
  );
  assert.ok(
    posts.some(
      (x) => x.payload.command === "steerLeft" && x.payload.angleDeg === 5,
    ),
  );
  assert.ok(
    posts.every(
      (x) =>
        !("user" in x.payload) &&
        !("userGuid" in x.payload) &&
        x.expectedAttemptId &&
        x.expectedLevelInstanceId,
    ),
  );
  await admin.getByRole("tab", { name: "Game", exact: true }).click();
  await admin
    .getByRole("button", { name: "Restart level", exact: true })
    .click();
  await first.locator("#guest-distance").selectOption("20");
  for (let i = 0; i < 2; i++) {
    if (app) offset += 5100;
    await untilReady(first);
    const falling =
      i === 1
        ? viewer.waitForFunction(
            () => window.cartView().state.phase === "FALLING",
            null,
            { polling: 100 },
          )
        : null;
    await first.getByRole("button", { name: "Reverse", exact: true }).click();
    if (falling) await falling;
    else await first.waitForTimeout(1100);
  }
  assert.equal(
    await viewer.locator("#join-panel").isVisible(),
    true,
    "QR remains visible during an actual API-driven fall",
  );
  await viewer.waitForFunction(
    () =>
      window.cartView().state.phase === "ACTIVE" &&
      window.cartView().state.falls === 1,
    null,
    { polling: 100, timeout: 10000 },
  );
  assert.equal(
    await viewer.locator("#join-panel").isVisible(),
    true,
    "QR remains visible after respawn",
  );
  await admin.getByRole("button", { name: "Pause", exact: true }).click();
  await viewer.waitForFunction(
    () => window.cartView().state.phase === "PAUSED",
  );
  assert.equal(await viewer.locator("#join-panel").isVisible(), true);
  await admin.getByRole("button", { name: "Resume", exact: true }).click();
  for (let i = 0; i < 3; i++) {
    await admin
      .getByRole("button", { name: "Next level", exact: true })
      .click();
    await viewer.waitForFunction(
      (n) => window.cartView().state.level === n,
      i + 2,
      { polling: 100 },
    );
  }
  await viewer.waitForFunction(() => window.cartView().state.level === 4);
  assert.equal(await viewer.locator("#join-panel").isVisible(), true);
  await screenshot(viewer, "game-dark-qr.png");
  if (app) {
    for (const phase of [
      "FALLING",
      "RECHARGING",
      "SUCCESS",
      "PAUSED",
      "ACTIVE",
    ]) {
      app.game.world.phase = phase;
      app.game.world.phaseSince = Date.now() + offset;
      await viewer.waitForFunction(
        (p) => window.cartView().state.phase === p,
        phase,
        { polling: 100 },
      );
      assert.equal(
        await viewer.locator("#join-panel").isVisible(),
        true,
        phase,
      );
    }
  }
  const beforeResetRun = await viewer.evaluate(()=>window.cartView().state.runId);
  admin.once('dialog', d=>d.dismiss());
  await admin.getByRole('button',{name:'RESET GAME STATE',exact:true}).click();
  assert.equal(await viewer.evaluate(()=>window.cartView().state.runId),beforeResetRun);
  admin.once('dialog', d=>d.accept('wrong phrase'));
  await admin.getByRole('button',{name:'RESET GAME STATE',exact:true}).click();
  await admin.locator('#admin-feedback').filter({hasText:'Reset cancelled'}).waitFor();
  assert.equal(await viewer.evaluate(()=>window.cartView().state.runId),beforeResetRun);
  admin.once("dialog", (d) => d.accept("RESET GAME STATE"));
  await admin.getByRole("button", { name: "RESET GAME STATE", exact: true }).click();
  await viewer.waitForFunction(old=>window.cartView?.().state?.runId!==old&&window.cartView?.().state?.factoryResetId,beforeResetRun);
  await first.locator('#join-screen').waitFor();await second.locator('#join-screen').waitFor();
  await admin.locator('#dashboard').waitFor();
  await admin.locator('#last-game-reset').filter({hasText:'Server admin'}).waitFor();
  await viewer.locator('#feed').filter({hasText:'resetGameState'}).waitFor();
  assert.equal(await viewer.locator('#feed .feed-entry').count(),1);
  assert.equal(await viewer.locator('#join-panel').isVisible(),false);
  await admin.getByRole('tab',{name:'Mobile',exact:true}).click();
  assert.equal(await admin.locator('#mobile-enabled').isChecked(),false);
  assert.equal(await admin.locator('#mobile-join-mode').inputValue(),'qr');
  await admin.locator('#mobile-enabled').check();
  // The old names are free, but both players must establish fresh sessions.
  for(const [page,name] of [[first,'Avery'],[second,'Jordan']]){
    await page.locator('#guest-name').fill(name);
    await page.locator('#guest-join').click();await untilReady(page);
  }
  await admin
    .getByRole("button", { name: "Kick Jordan", exact: true })
    .waitFor();
  await admin
    .getByRole("button", { name: "Copy join link", exact: true })
    .click();
  await admin
    .locator("[data-join-copy-status]")
    .filter({ hasText: "copied" })
    .waitFor();
  await admin.screenshot({
    path: join(output, "admin-mobile.png"),
    fullPage: true,
    scale: "css",
  });
  await admin.getByRole("button", { name: "Kick Jordan", exact: true }).click();
  await second.locator("#join-screen").waitFor({ state: "visible" });
  await admin.locator("#mobile-enabled").uncheck();
  await viewer.locator("#join-panel").waitFor({ state: "hidden" });
  await first.locator("#join-screen").waitFor({ state: "visible" });
  await first
    .locator("#join-feedback")
    .filter({ hasText: "disabled" })
    .waitFor();
  await screenshot(first, "mobile-disabled.png");
  const api = await fetch(base + "/api/v1/commands", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + token,
    },
    body: JSON.stringify({ payload: { command: "honk", user: "Integration" } }),
  });
  assert.equal(api.status, 202);
  assert.ok(
    !requests.some(
      (r) =>
        r.includes("/assets/viewer") ||
        r.includes("three") ||
        r.endsWith("/ws") ||
        r.endsWith("/api/v1/state") ||
        r.endsWith("/api/v1/level"),
    ),
    "Mobile loads no 3D bundle, course or viewer state",
  );
  assert.deepEqual(errors, []);
  console.log(
    "Mobile browser acceptance passed: QR/link-only switch and fresh viewer; selectable URL; clipboard success/rejection/HTTP fallback; link enrollment/play; actual QR decode/custom port; iPhone/Android-sized independent sessions; duplicate names; all controls; independent cooldown/reload/tab protection; explicit retry/no replay; minimal state/no 3D; shared feed; dark/phase QR; factory reset/cancel/confirmation/feed/guest revocation and fresh join, kick/disable and API coexistence. Physical devices were not tested.",
  );
  console.log("Screenshots: " + output);
} finally {
  await browser.close();
  if (app) await app.close();
}
