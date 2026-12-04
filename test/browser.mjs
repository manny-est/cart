import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { chromium } from "playwright";
import { mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../src/server.mjs";
import { Store } from "../src/store.mjs";
import { readConfig } from "../src/config.mjs";
const external = process.env.CART_TEST_URL;
let app,
  offset = 0,
  visualNow = null,
  token = randomBytes(24).toString("hex"),
  password = randomBytes(24).toString("hex");
if (external) {
  if (!process.env.API_TOKEN || !process.env.ADMIN_PASSWORD)
    throw new Error(
      "External browser tests require independent ADMIN_PASSWORD and API_TOKEN environment values",
    );
  token = process.env.API_TOKEN;
  password = process.env.ADMIN_PASSWORD;
} else {
  app = await createApp(
    {
      ...readConfig({ API_TOKEN: token, ADMIN_PASSWORD: password }),
      cooldownMs: 0,
    },
    {
      store: new Store(":memory:"),
      clock: () => visualNow ?? Date.now() + offset,
    },
  );
  await app.listen({ host: "127.0.0.1", port: 0 });
}
const url = external ?? `http://127.0.0.1:${app.server.address().port}`,
  output = process.env.CART_TEST_OUTPUT ?? join(tmpdir(), "cart-browser");
await mkdir(output, { recursive: true });
const browser = await chromium.launch({
  headless: true,
  args: ["--no-sandbox", "--enable-unsafe-swiftshader"],
});
const errors = [],
  requests = [];
async function page(width = 1440, height = 960) {
  const p = await browser.newPage({
    viewport: { width, height },
    deviceScaleFactor: 1,
  });
  p.on("pageerror", (e) => errors.push(e.message));
  await p.addInitScript(() => {
    const Native = window.WebSocket;
    window.cartTransport = { closes: [], messages: 0 };
    window.WebSocket = class extends Native {
      constructor(...args) {
        super(...args);
        this.addEventListener("message", () => window.cartTransport.messages++);
        this.addEventListener("close", (event) => {
          window.cartTransport.closes.push({
            code: event.code,
            reason: event.reason,
          });
          window.cartTransport.closes = window.cartTransport.closes.slice(-4);
        });
      }
    };
  });
  p.on("request", (r) => requests.push(r.url()));
  return p;
}
let serial = 0;
async function command(command, params = {}, name) {
  const r = await fetch(url + "/api/v1/commands", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      requestId: `browser-${Date.now()}-${serial++}`,
      payload: { command, user: name ?? `Browser player ${serial}`, ...params },
    }),
  });
  assert.equal(r.status, 202, `${command} ${r.status}`);
  return r.json();
}
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
async function settled(id) {
  for (let i = 0; i < 80; i++) {
    const r = await fetch(url + "/api/v1/commands/" + id).then((r) => r.json());
    if (r.status !== "accepted") return r;
    await delay(50);
  }
  throw Error("Command did not finish");
}
async function state() {
  return fetch(url + "/api/v1/state").then((r) => r.json());
}
try {
  const a = await page(),
    b = await page(1000, 800);
  await Promise.all([a.goto(url), b.goto(url)]);
  await Promise.all([
    a.waitForFunction(
      () => window.cartView?.().renderer && window.cartView().state,
    ),
    b.waitForFunction(() => window.cartView?.().state),
  ]);
  assert.equal(await a.locator("#graphics-error").isVisible(), false);
  let v = await a.evaluate(() => window.cartView());
  assert.equal(v.bagCount, 2);
  assert.equal(v.clubCount, 8);
  await a.screenshot({ path: output + "/daylight.png" });
  const chassis = v.state.cart.heading;
  await settled((await command("steerRight")).id);
  await a.waitForFunction(
    () => Math.abs(window.cartView().wheelSteering[0]) > 0.1,
  );
  assert.equal((await state()).cart.heading, chassis);
  const moving = await command(
    "forward",
    { distance: 20 },
    "<b>Plain name</b>",
  );
  await a.waitForFunction(
    () => window.cartView().clubSway.some((n) => Math.abs(n) > 0.01),
    null,
    { timeout: 10000 },
  );
  v = await a.evaluate(() => window.cartView());
  assert.ok(v.clubSway.some((n) => Math.abs(n) > 0.01));
  await a.screenshot({ path: output + "/moving.png" });
  await settled(moving.id);
  await delay(350);
  const aa = await a.evaluate(() => window.cartView().state),
    bb = await b.evaluate(() => window.cartView().state);
  assert.equal(aa.level, bb.level);
  assert.ok(Math.hypot(aa.cart.x - bb.cart.x, aa.cart.z - bb.cart.z) < 0.01);
  assert.deepEqual(
    aa.feed.map((r) => r.id),
    bb.feed.map((r) => r.id),
  );
  assert.equal(await a.locator("#feed b").count(), 0);
  assert.ok(
    (await a.locator("#feed").innerText()).includes("<b>Plain name</b>"),
  );
  await a.getByRole("button", { name: "Enable sound", exact: true }).click();
  assert.equal(
    await a.getByRole("button", { name: "Mute sound", exact: true }).count(),
    1,
  );
  await command("honk", { durationMs: 1000 });
  await a.waitForFunction(() => !document.getElementById("horn").hidden);
  await a.screenshot({ path: output + "/horn.png" });
  await a.getByRole("button", { name: "Mute sound", exact: true }).click();
  const admin = await page();
  await admin.goto(url + "/admin");
  await admin.locator("#password").fill(password);
  await admin.getByRole("button", { name: "Sign in", exact: true }).click();
  await admin.locator("#dashboard").waitFor({ state: "visible" });
  await admin.getByRole("button", { name: "Pause", exact: true }).click();
  await a.waitForFunction(() => window.cartView().state.phase === "PAUSED");
  await admin.getByRole("button", { name: "Resume", exact: true }).click();
  await a.waitForFunction(() => window.cartView().state.phase === "ACTIVE");
  await admin
    .getByRole("button", { name: "Restart level", exact: true })
    .click();
  await delay(300);
  await settled((await command("reverse", { distance: 20 })).id);
  const fall = await command("reverse", { distance: 20 });
  await a.waitForFunction(() => window.cartView().state.phase === "FALLING");
  await a.screenshot({ path: output + "/fall.png" });
  await a.waitForFunction(
    () => window.cartView().state.phase === "ACTIVE",
    null,
    {
      timeout: 8000,
    },
  );
  assert.equal((await state()).falls, 1);
  // A separate cookie-based admin HTTP session allows deterministic sequencing of long visual checks.
  const login = await fetch(url + "/api/v1/admin/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ password }),
  });
  assert.equal(login.status, 200);
  const cookie = login.headers.get("set-cookie").split(";")[0];
  const adm = await fetch(url + "/api/v1/admin/state", {
    headers: { cookie },
  }).then((r) => r.json());
  async function action(action) {
    const r = await fetch(url + "/api/v1/admin/actions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        cookie,
        "X-CSRF-Token": adm.csrfToken,
      },
      body: JSON.stringify({ action }),
    });
    assert.equal(r.status, 200, action);
    return r.json();
  }
  // Drive the actual course entirely with API commands using a small lookahead controller.
  if (!external) {
    await a.bringToFront();
    while ((await state()).level < 4) await action("skip");
    await action("restart");
    await command("lights", { enabled: true });
    for (let i = 0; i < 120; i++) {
      const s = await state();
      if (s.phase === "SUCCESS") break;
      assert.equal(s.phase, "ACTIVE");
      // Hold only the fixture lifecycle clock near the finish so a slow software
      // renderer cannot consume the three-second completion screen mid-assertion.
      // Physics continues ticking; this never affects an external deployment.
      if (s.cart.x >= s.course.finish.x - 12) visualNow ??= Date.now() + offset;
      const target = s.course.route.find((p) => p.x > s.cart.x + 9) ?? {
        x: s.course.length,
        z: 0,
      };
      const desired = Math.atan2(target.z - s.cart.z, target.x - s.cart.x),
        error = Math.atan2(
          Math.sin(desired - s.cart.heading),
          Math.cos(desired - s.cart.heading),
        );
      const steer = Math.max(
        -30,
        Math.min(30, (Math.atan2(9 * Math.sin(error), 9) * 180) / Math.PI),
      );
      await settled((await command("steerCenter")).id);
      let remain = Math.abs(steer);
      while (remain >= 1) {
        const amount = Math.min(10, remain);
        await settled(
          (
            await command(steer < 0 ? "steerLeft" : "steerRight", {
              angleDeg: amount,
            })
          ).id,
        );
        remain -= amount;
      }
      await settled((await command("forward", { distance: 4 })).id);
    }
    assert.equal((await state()).phase, "SUCCESS");
    await a.waitForFunction(
      () => window.cartView().state.phase === "SUCCESS",
      null,
      { polling: 100 },
    );
    assert.equal((await state()).course.dark, true);
    const contrast = await a.locator("#announcement").evaluate((node) => {
      const style = getComputedStyle(node);
      const light = (color) => {
        const rgb = color
          .match(/[\d.]+/g)
          .slice(0, 3)
          .map((x) => {
            const v = Number(x) / 255;
            return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
          });
        return rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722;
      };
      const fg = light(style.color),
        bg = light(style.backgroundColor);
      return (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05);
    });
    assert.ok(contrast >= 7, "dark-level completion text has strong contrast");
    await a.screenshot({ path: output + "/success.png" });
    visualNow = null;
    offset += 3100;
    let advanced;
    for (let i = 0; i < 100; i++) {
      advanced = await state();
      if (advanced.level === 5) break;
      await delay(50);
    }
    assert.equal(advanced.level, 5, `server advancement: ${advanced.phase}`);
    try {
      // Match the bounded Playwright default: software GPU/WS processing can
      // trail the server after two viewers render the captured completion scene.
      // Require the exact instance; never reload/reconnect to satisfy this check.
      await a.waitForFunction(
        (id) => {
          const s = window.cartView().state;
          return s.level === 5 && s.levelInstanceId === id;
        },
        advanced.levelInstanceId,
        { polling: 100, timeout: 30000 },
      );
    } catch (error) {
      const viewer = await a.evaluate(() => ({
        connected: window.cartView().connected,
        level: window.cartView().state.level,
        phase: window.cartView().state.phase,
        hidden: document.hidden,
        transport: window.cartTransport,
      }));
      throw new Error(
        `Viewer advancement: ${JSON.stringify(viewer)}; server level ${advanced.level}; page errors ${JSON.stringify(errors)}`,
        { cause: error },
      );
    }
    assert.equal((await state()).lights, false);
    await a.waitForFunction(
      () => window.cartView().headlightIntensity.every((n) => n === 0),
      null,
      { polling: 100 },
    );
    await action("newRun");
  }
  while ((await state()).level < 4) await action("skip");
  await a.waitForFunction(() => window.cartView().state.level === 4, null, {
    polling: 100,
  });
  await delay(400);
  await command("lights", { enabled: false });
  await a.waitForFunction(() => !window.cartView().state.lights);
  await a.screenshot({ path: output + "/dark-off.png" });
  await command("lights", { enabled: true });
  await a.waitForFunction(() => window.cartView().headlightIntensity[0] > 0);
  await delay(300);
  await a.screenshot({ path: output + "/dark-on.png" });
  // Reconnection is a real viewer reload; it restores current state/feed and cannot replay horn audio.
  await b.reload();
  await b.waitForFunction(
    () =>
      window.cartView?.().state?.level === 4 && window.cartView().state.lights,
  );
  assert.equal(await b.locator("#horn").isVisible(), false);
  if (!external) {
    // Visual assertions need a foreground viewer, especially on software-rendered CI.
    await a.bringToFront();
    await command("honk", {}, "Age test");
    await a.waitForFunction(
      () =>
        [...document.querySelectorAll(".feed-entry")].some(
          (n) => n.firstChild.textContent === "Age test",
        ),
      null,
      { polling: 100 },
    );
    offset += 15000;
    await a.waitForFunction(
      () => {
        const row = [...document.querySelectorAll(".feed-entry")].find(
          (n) => n.firstChild.textContent === "Age test",
        );
        return (
          row &&
          Number(row.style.opacity) > 0.2 &&
          Number(row.style.opacity) < 0.6
        );
      },
      null,
      { timeout: 10000, polling: 100 },
    );
    offset += 16000;
    await a.waitForFunction(
      () =>
        ![...document.querySelectorAll(".feed-entry")].some(
          (n) => n.firstChild.textContent === "Age test",
        ),
      null,
      { timeout: 10000 },
    );
  }
  const mobile = await page(390, 844);
  await mobile.goto(url);
  await mobile.waitForFunction(
    () => window.cartView?.().renderer && window.cartView().state,
  );
  await mobile.screenshot({ path: output + "/mobile.png" });
  assert.ok((await mobile.locator(".hud").boundingBox()).x >= 0);
  await admin.screenshot({ path: output + "/admin.png" });
  admin.once("dialog", async (dialog) => {
    assert.match(
      dialog.message(),
      /resets level to 1, falls, headlights, player activity and all player cooldowns/,
    );
    await dialog.accept();
  });
  await admin.locator("#seed").fill("browser-reset");
  await admin.getByRole("button", { name: "New game…", exact: true }).click();
  await a.waitForFunction(
    () =>
      window.cartView().state.seed === "browser-reset" &&
      window.cartView().state.level === 1 &&
      window.cartView().state.falls === 0 &&
      !window.cartView().state.lights,
  );
  await admin.getByRole("button", { name: "Log out", exact: true }).click();
  await admin.locator("#login").waitFor({ state: "visible" });
  assert.deepEqual(
    await a.evaluate(() => window.cartTransport.closes),
    [],
    "main viewer stays connected throughout normal gameplay",
  );
  assert.deepEqual(errors, []);
  assert.ok(
    requests.every((r) => r.startsWith(url) || r.startsWith("ws://127.0.0.1:")),
    "All runtime requests stay local",
  );
  console.log(
    "Browser checks passed: rendered cart/bags/clubs, steering and sway, synchronized viewers, plain-text feed, horn enable/mute, admin controls, fall/finish, darkness/headlights, reconnect, fading, mobile, local assets.",
  );
  console.log(`Screenshots: ${output}`);
} finally {
  await browser.close();
  if (app) await app.close();
}
