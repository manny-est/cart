// Run only against a disposable image deployment with independently generated
// credentials. This script never loads .env and never starts a detached process.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { cpus, totalmem } from "node:os";
import { setTimeout as delay } from "node:timers/promises";
import { performance } from "node:perf_hooks";
import { chromium } from "playwright";

const base = process.env.CART_TEST_URL;
assert.equal(process.env.CART_TEST_ISOLATED, "1", "Set CART_TEST_ISOLATED=1 for this mutating disposable-data test.");
assert.ok(base && process.env.ADMIN_PASSWORD && process.env.API_TOKEN,
  "Supply CART_TEST_URL and independent ADMIN_PASSWORD/API_TOKEN; never use deployment .env.");
const target = new URL(base);
assert.ok(["http:", "https:"].includes(target.protocol) && !target.username && !target.password);
const durationMs = Number(process.env.CART_SOAK_DURATION_MS ?? 300000);
assert.ok(Number.isInteger(durationMs) && durationMs >= 300000 && durationMs <= 600000,
  "Soak duration must be five to ten minutes.");
const metrics = {
  hardware: { cpu: cpus()[0]?.model, logicalCpus: cpus().length, totalMemoryMiB: Math.round(totalmem() / 1048576) },
  declaredApplicationLimits: process.env.CART_SOAK_LIMITS ?? "Record application container limits separately",
  participants: 50, viewers: 2, durationMs,
  requests: 0, accepted: 0, outcomes: {}, rejected: {},
  roundsObserved: 0, maxQueueDepth: 0, maxRecentEvents: 0, maxRecentFeed: 0,
  maximumResponseMs: 0, responseP95Ms: 0, viewerSamples: [], errors: [],
};
let adminHeaders, browser, priorMobile, modeChanged = false, serial = 0;
const responseSamples = [], commandIds = new Map(), seenRounds = new Set();
function recordError(message) {
  if (metrics.errors.length < 20) metrics.errors.push(String(message).slice(0, 240));
}
async function request(path, body, headers = {}) {
  const started = performance.now();
  const response = await fetch(target.origin + path, {
    ...(body === undefined ? {} : { method: "POST", body: JSON.stringify(body) }),
    headers: { "content-type": "application/json", ...headers },
    signal: AbortSignal.timeout(5000),
  });
  const data = await response.json();
  const latency = performance.now() - started;
  metrics.requests++;
  metrics.maximumResponseMs = Math.max(metrics.maximumResponseMs, latency);
  if (responseSamples.length < 10000) responseSamples.push(latency);
  return { response, data };
}
async function admin(path, body) {
  const result = await request("/api/v1/admin/" + path, body, adminHeaders);
  assert.equal(result.response.status, 200, `Admin ${path} failed: ${result.data.error}`);
  return result.data;
}
const integrationHeaders = { authorization: `Bearer ${process.env.API_TOKEN}` };
try {
  const login = await request("/api/v1/admin/login", { password: process.env.ADMIN_PASSWORD });
  assert.equal(login.response.status, 200, "Independent fixture administrator login failed.");
  const cookie = login.response.headers.getSetCookie().find((value) => value.startsWith("cart_session="))?.split(";")[0];
  assert.ok(cookie, "Administrator session cookie missing.");
  const initial = await request("/api/v1/admin/state", undefined, { cookie });
  assert.equal(initial.response.status, 200);
  adminHeaders = { cookie, "x-csrf-token": initial.data.csrfToken };
  assert.equal(initial.data.state.mode, "coop", "Use a fresh disposable co-op fixture.");
  assert.equal(initial.data.players.length, 0, "Use disposable data with no preexisting players.");
  priorMobile = initial.data.mobile.enabled;
  await admin("mobile", { enabled: true });
  await admin("mode", { mode: "vs" });
  modeChanged = true;
  const integrations = [];
  for (let i = 0; i < 50; i++) {
    const identity = { user: `Soak participant ${i + 1}`, userGuid: randomUUID() };
    const joined = await request("/api/v1/players/join", identity, integrationHeaders);
    assert.equal(joined.response.status, 200, `Participant ${i + 1} enrollment failed.`);
    integrations.push({ ...identity, teamId: joined.data.member.teamId, sent: 0, accepted: 0, due: 0 });
  }
  assert.equal(integrations.filter((player) => player.teamId === "red").length, 25);
  await admin("competition", { action: "start", rules: { rounds: 20, roundMinutes: 20, gooseEnabled: false } });
  const config = await request("/api/v1/config");
  assert.equal(config.data.userCommandCooldownSeconds, 5, "The acceptance soak must use the normal five-second cooldown.");
  browser = await chromium.launch({ headless: true, args: ["--no-sandbox", "--enable-unsafe-swiftshader"] });
  const pages = [];
  for (let i = 0; i < 2; i++) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    page.on("pageerror", (error) => recordError(`Viewer ${i + 1}: ${error.message}`));
    await page.addInitScript(() => {
      const Native = window.WebSocket;
      window.cartSoakTransport = { states: 0, closes: 0, closeDetails: [], maxGapMs: 0, lastAt: null, maxCarts: 0 };
      window.WebSocket = class extends Native {
        constructor(...args) {
          super(...args);
          this.addEventListener("message", (event) => {
            try {
              const data = JSON.parse(event.data);
              if (data.type !== "state") return;
              const metrics = window.cartSoakTransport, now = performance.now();
              if (metrics.lastAt !== null) metrics.maxGapMs = Math.max(metrics.maxGapMs, now - metrics.lastAt);
              metrics.lastAt = now;
              metrics.states++;
              metrics.maxCarts = Math.max(metrics.maxCarts, data.state.carts?.length ?? 0);
            } catch {}
          });
          this.addEventListener("close", event => { window.cartSoakTransport.closes++; if(window.cartSoakTransport.closeDetails.length<8)window.cartSoakTransport.closeDetails.push({code:event.code,reason:event.reason}); });
        }
      };
    });
    await page.goto(target.origin);
    await page.waitForFunction(() => window.cartView?.().connected && window.cartView().carts?.length === 2);
    await page.getByRole("button", { name: "Enable sound", exact: true }).click();
    await page.getByRole("button", { name: "Enable music", exact: true }).click();
    pages.push(page);
  }
  // Start the measured window only after both viewers have loaded/unlocked audio.
  for(const page of pages)await page.evaluate(()=>{Object.assign(window.cartSoakTransport,{states:0,closes:0,closeDetails:[],maxGapMs:0,lastAt:null,maxCarts:0})});
  const started = performance.now(), startedWall = Date.now();
  integrations.forEach((player, i) => player.due = startedWall + i * 102);
  let nextViewerSample = started;
  let latestState;
  const motions = [
    { command: "forward", distance: 5 }, { command: "steerLeft", angleDeg: 5 },
    { command: "forward", distance: 5 }, { command: "steerRight", angleDeg: 5 },
    { command: "reverse", distance: 2 }, { command: "lights" },
    { command: "honk", durationMs: 100 }, { command: "steerCenter" },
  ];
  while (performance.now() - started < durationMs) {
    const loopStart = performance.now();
    const snapshot = await request("/api/v1/state");
    assert.equal(snapshot.response.status, 200);
    latestState = snapshot.data;
    assert.equal(latestState.carts.length, 2);
    seenRounds.add(latestState.roundId);
    metrics.roundsObserved = seenRounds.size;
    metrics.maxRecentEvents = Math.max(metrics.maxRecentEvents, latestState.events?.length ?? 0);
    metrics.maxRecentFeed = Math.max(metrics.maxRecentFeed, latestState.feed?.length ?? 0);
    for (const cart of latestState.carts) metrics.maxQueueDepth = Math.max(metrics.maxQueueDepth, cart.queueDepth);
    for (const item of latestState.feed ?? []) {
      if (item.status === "accepted" || !commandIds.has(item.id)) continue;
      commandIds.delete(item.id);
      metrics.outcomes[item.status] = (metrics.outcomes[item.status] ?? 0) + 1;
    }
    if (latestState.phase === "RACING") {
      for (let i = 0; i < integrations.length; i++) {
        const player = integrations[i];
        if (player.due > Date.now()) continue;
        const cart = latestState.carts.find((value) => value.id === player.teamId);
        if (cart.phase !== "ACTIVE" || cart.goose.stage !== "idle") continue;
        const result = await request("/api/v1/commands", {
          requestId: `soak-${++serial}`,
          expectedMatchId: latestState.matchId, expectedRoundId: latestState.roundId,
          expectedCartId: cart.id, expectedAttemptId: cart.attemptId,
          payload: { ...motions[(player.sent + i) % motions.length], user: player.user, userGuid: player.userGuid },
        }, integrationHeaders);
        player.sent++;
        player.due = Math.max(Date.now() + 5100, result.data.nextAllowedAt ?? 0);
        if (result.response.status === 202) {
          metrics.accepted++;
          player.accepted++;
          commandIds.set(result.data.id, true);
          if (commandIds.size > 1000) commandIds.delete(commandIds.keys().next().value);
        } else {
          const code = result.data.error ?? `HTTP_${result.response.status}`;
          metrics.rejected[code] = (metrics.rejected[code] ?? 0) + 1;
          if (!["QUEUE_BUSY", "STALE_CONTEXT", "WORLD_NOT_ACTIVE", "GOOSE_DRIVING"].includes(code))
            recordError(`Unexpected admission response: ${result.response.status} ${code}`);
        }
      }
    }
    if (performance.now() >= nextViewerSample) {
      for (const [index, page] of pages.entries()) {
        const sample = await page.evaluate(() => ({ ...window.cartSoakTransport, audio: window.cartView().audio, music: window.cartView().music, renderPerformance: window.cartView().renderPerformance }));
        assert.ok(sample.audio.motors <= 2 && sample.audio.voices <= 12, "Audio graphs must remain bounded.");
        assert.ok(sample.music.enabled && sample.music.sources <= 1, "Music remains independently enabled and bounded.");
        metrics.viewerSamples[index] = sample;
      }
      nextViewerSample = performance.now() + 10000;
    }
    await delay(Math.max(1, 100 - (performance.now() - loopStart)));
  }
  metrics.actualDurationMs = Math.round(performance.now() - started);
  metrics.participantsWithAcceptedActivity = integrations.filter((player) => player.accepted > 0).length;
  metrics.viewerSamples = await Promise.all(pages.map((page) => page.evaluate(() => ({ ...window.cartSoakTransport, audio: window.cartView().audio, music: window.cartView().music, renderPerformance: window.cartView().renderPerformance }))));
  responseSamples.sort((a, b) => a - b);
  metrics.responseP95Ms = Math.round(responseSamples[Math.floor(responseSamples.length * .95)] ?? 0);
  metrics.maximumResponseMs = Math.round(metrics.maximumResponseMs);
  assert.equal(metrics.participantsWithAcceptedActivity, 50);
  assert.ok(metrics.accepted >= 500, "The soak must exercise sustained input from the enrolled participants.");
  assert.ok(metrics.maxQueueDepth <= 5 && metrics.maxRecentEvents <= 128 && metrics.maxRecentFeed <= 1000);
  assert.ok(metrics.responseP95Ms <= 1000, "95th percentile API latency exceeded one second.");
  for (const viewer of metrics.viewerSamples) {
    assert.equal(viewer.maxCarts, 2);
    assert.equal(viewer.closes, 0, "Viewer disconnected during the soak.");
    assert.ok(viewer.states >= durationMs / 1000 * 5, "Viewer update rate fell below five per second.");
    assert.ok(viewer.maxGapMs <= 3000, "Viewer state gap exceeded three seconds.");
  }
  assert.deepEqual(metrics.errors, []);
  console.log(JSON.stringify({ result: "passed", ...metrics }, null, 2));
} catch (error) {
  recordError(error.message);
  console.log(JSON.stringify({ result: "failed", ...metrics }, null, 2));
  throw error;
} finally {
  await browser?.close();
  if (adminHeaders) {
    if (modeChanged) {
      await admin("competition", { action: "endMatch" }).catch(() => {});
      await admin("mode", { mode: "coop" }).catch(() => {});
    }
    if (priorMobile !== undefined) await admin("mobile", { enabled: priorMobile }).catch(() => {});
  }
}
