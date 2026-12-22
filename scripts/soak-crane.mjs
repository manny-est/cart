// Mutating disposable owner-preview test. Never load production credentials/data.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { setTimeout as delay } from "node:timers/promises";
import { cpus, totalmem } from "node:os";
assert.equal(process.env.CART_TEST_ISOLATED, "1");
const base = process.env.CART_TEST_URL,
  headers = { authorization: `Bearer ${process.env.API_TOKEN}` };
assert.ok(base && process.env.API_TOKEN && process.env.ADMIN_PASSWORD);
const metrics = {
  participants: 50,
  viewers: 2,
  durationMs: 300000,
  accepted: 0,
  rejected: {},
  maxBodies: 0,
  maxPending: 0,
  maxQueue: 0,
  maxEvents: 0,
  errors: [],
  latencies: [],
  memory: [],
  hardware: {
    cpu: cpus()[0].model,
    cpus: cpus().length,
    memoryMiB: Math.round(totalmem() / 1048576),
  },
};
let adminHeaders, browser;
async function request(path, body, extra = {}) {
  const t = performance.now(),
    r = await fetch(base + path, {
      method: body ? "POST" : "GET",
      headers: { "content-type": "application/json", ...extra },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(5000),
    }),
    data = await r.json();
  if (metrics.latencies.length < 10000)
    metrics.latencies.push(performance.now() - t);
  return { r, data };
}
async function admin(path, body) {
  const { r, data } = await request(
    "/api/v1/admin/" + path,
    body,
    adminHeaders,
  );
  assert.equal(r.status, 200, JSON.stringify(data));
  return data;
}
try {
  const login = await request("/api/v1/admin/login", {
    password: process.env.ADMIN_PASSWORD,
  });
  assert.equal(login.r.status, 200);
  const cookie = login.r.headers
    .getSetCookie()
    .find((v) =>
      v.startsWith((process.env.COOKIE_NAMESPACE ?? "cart") + "_session="),
    )
    .split(";")[0];
  const state = await request("/api/v1/admin/state", null, { cookie });
  adminHeaders = { cookie, "x-csrf-token": state.data.csrfToken };
  assert.equal(state.data.players.length, 0, "Use fresh synthetic state.");
  await admin("mode", { mode: "crane" });
  await admin("crane", {
    action: "configure",
    rules: { target: 20, minutes: 20 },
  });
  const players = [];
  for (let n = 0; n < 50; n++) {
    const user = `Crane soak ${n + 1}`,
      j = await request("/api/v1/players/join", { user }, headers);
    assert.equal(j.r.status, 200);
    players.push({ user, next: 0, accepted: 0, sent: 0 });
  }
  await admin("crane", { action: "start" });
  browser = await chromium.launch({
    headless: true,
    args: ["--no-sandbox", "--enable-unsafe-swiftshader"],
  });
  const pages = [];
  for (let n = 0; n < 2; n++) {
    const page = await browser.newPage({
      viewport: { width: 1280, height: 800 },
    });
    page.on("pageerror", (e) => metrics.errors.push(e.message));
    await page.addInitScript(() => {
      const Native = WebSocket;
      window.craneTransport = { states: 0, closes: 0, maxGap: 0, last: null };
      window.WebSocket = class extends Native {
        constructor(...args) {
          super(...args);
          this.addEventListener("message", (e) => {
            const d = JSON.parse(e.data);
            if (d.type !== "state") return;
            const m = window.craneTransport,
              t = performance.now();
            if (m.last) m.maxGap = Math.max(m.maxGap, t - m.last);
            m.last = t;
            m.states++;
          });
          this.addEventListener("close", () => window.craneTransport.closes++);
        }
      };
    });
    await page.goto(base);
    await page.waitForFunction(
      () => window.cartView?.().state?.mode === "crane",
    );
    await page.locator("#sound").click();
    await page.locator("#music").click();
    pages.push(page);
  }
  const start = Date.now();
  players.forEach((p, i) => (p.next = start + i * 102));
  let serial = 0;
  const actions = [
    { command: "moveLeft", distance: 5 },
    { command: "raise", distance: 2 },
    { command: "rotateLeft", angleDeg: 90 },
    { command: "grab" },
    { command: "moveTowardShip", distance: 5 },
    { command: "release" },
    { command: "honk", durationMs: 100 },
    { command: "lights" },
    { command: "lower", distance: 2 },
    { command: "moveRight", distance: 5 },
    { command: "rotateRight", angleDeg: 90 },
    { command: "moveTowardDock", distance: 5 },
    { command: "stop" },
  ];
  while (Date.now() - start < metrics.durationMs) {
    const { data: s, r } = await request("/api/v1/state");
    assert.equal(r.status, 200);
    assert.equal(s.mode, "crane");
    metrics.maxBodies = Math.max(metrics.maxBodies, s.cargo.length);
    metrics.maxPending = Math.max(
      metrics.maxPending,
      s.pendingSupply?.length ?? 0,
    );
    metrics.maxQueue = Math.max(metrics.maxQueue, s.crane.queueDepth);
    metrics.maxEvents = Math.max(metrics.maxEvents, s.events.length);
    assert.ok(
      s.cargo.length <= 20 && s.crane.queueDepth <= 5 && s.events.length <= 64,
    );
    if (s.phase === "LOADING")
      for (const [i, p] of players.entries()) {
        if (p.next > Date.now()) continue;
        const b = {
          requestId: `crane-soak-${++serial}`,
          expectedMode: "crane",
          expectedModeEpoch: s.modeEpoch,
          expectedRoundId: s.roundId,
          expectedAttemptId: s.attemptId,
          payload: { user: p.user, ...actions[(p.sent + i) % actions.length] },
        };
        const { r, data } = await request("/api/v1/commands", b, headers);
        p.sent++;
        p.next = Date.now() + 5100;
        if (r.status === 202) {
          p.accepted++;
          metrics.accepted++;
        } else {
          metrics.rejected[data.error] =
            (metrics.rejected[data.error] ?? 0) + 1;
          assert.ok(
            ["QUEUE_BUSY", "STALE_CONTEXT", "WORLD_NOT_ACTIVE"].includes(
              data.error,
            ),
            JSON.stringify(data),
          );
        }
      }
    await delay(100);
  }
  metrics.actualDurationMs = Date.now() - start;
  metrics.viewers = await Promise.all(
    pages.map((p) =>
      p.evaluate(() => ({
        transport: window.craneTransport,
        audio: window.cartView().audio,
        music: window.cartView().music,
        render: window.cartView().renderPerformance,
      })),
    ),
  );
  metrics.participantsActive = players.filter((p) => p.accepted > 0).length;
  assert.equal(metrics.participantsActive, 50);
  assert.ok(metrics.accepted >= 500);
  for (const v of metrics.viewers) {
    assert.equal(v.transport.closes, 0);
    assert.ok(v.transport.states >= 1500 && v.transport.maxGap <= 3000);
    assert.ok(
      v.audio.voices <= 12 && v.audio.motors <= 1 && v.music.sources <= 1,
    );
  }
  assert.deepEqual(metrics.errors, []);
  metrics.latencies.sort((a, b) => a - b);
  metrics.p95Ms = Math.round(
    metrics.latencies[Math.floor(metrics.latencies.length * 0.95)],
  );
  metrics.maxMs = Math.round(metrics.latencies.at(-1));
  delete metrics.latencies;
  assert.ok(metrics.p95Ms <= 1000);
  console.log(JSON.stringify({ result: "passed", ...metrics }, null, 2));
} finally {
  await browser?.close();
  if (adminHeaders)
    await admin("crane", { action: "endRound" }).catch(() => {});
}
