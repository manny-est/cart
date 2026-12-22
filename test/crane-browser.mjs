import { chromium, devices } from "playwright";
import { createApp } from "../src/server.mjs";
import { Store } from "../src/store.mjs";
import { readConfig } from "../src/config.mjs";
import { randomBytes } from "node:crypto";
import { mkdir } from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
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
  process.env.CART_CRANE_TEST_OUTPUT ?? join(tmpdir(),"cart-crane-browser");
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
  await a.locator('#host-join-presentation').waitFor();
  assert.equal(await b.locator('#host-join-presentation').isVisible(), false);
  await a.locator('#host-join-mode').selectOption('link');
  await a.locator('#host-save-join-mode').focus();
  // A blurred draft must survive normal server polls before its explicit Save.
  for(let i=0;i<2;i++) await a.waitForResponse(r=>r.url().endsWith('/api/v1/mobile/state')&&r.ok());
  assert.equal(await a.locator('#host-join-mode').inputValue(),'link','Polling preserves an unsaved Host presentation choice');
  await a.locator('#host-save-join-mode').click();
  await a.locator('#host-join-feedback').filter({hasText:'saved'}).waitFor();
  await viewer.waitForFunction(()=>document.querySelector('#join-panel').dataset.joinMode==='link');
  assert.equal(await viewer.locator('[data-join-qr]').count(),0);
  assert.equal(await viewer.locator('[data-join-link]').getAttribute('href'),url+'/join');
  await a.locator("#crane-host summary").click();
  await a.locator("#crane-host-target").fill("1");
  await a.locator("#crane-host-rules button").click();
  await a.locator('[data-crane-action="start"]').click();
  await a.waitForFunction(
    () =>
      document.querySelector("#guest-ready").textContent === "Ready to load",
  );
  assert.equal(await a.locator('#crane-operation').textContent(), 'Ready to grab');
  await viewer.waitForFunction(() => window.cartView().state.phase === 'LOADING' && !window.cartView().state.crane.holding);
  assert.ok(await viewer.evaluate(()=>document.querySelector('#crane-view-options summary').getBoundingClientRect().top>=document.querySelector('.activity-panel').getBoundingClientRect().bottom),'View options do not overlap the desktop command feed');
  await viewer.locator('#crane-view-options summary').click();
  await viewer.locator('#crane-quality').selectOption('low');
  await viewer.waitForFunction(()=>window.cartView().renderPerformance.qualityScale===.6);
  await viewer.locator('#crane-quality').selectOption('high');
  await viewer.waitForFunction(()=>window.cartView().renderPerformance.qualityScale===1);
  await viewer.locator('#crane-steady').check();await viewer.locator('#crane-contrast').check();
  await viewer.waitForFunction(()=>window.cartView().cranePresentation.steady&&document.querySelector('#crane-hud').classList.contains('high-contrast'));
  await viewer.locator('[data-crane-camera="overhead"]').click();
  assert.ok(await viewer.evaluate(()=>window.cartView().cranePresentation.camera.position[1]>100));
  await viewer.locator('[data-crane-camera="focus"]').click();
  assert.equal(await viewer.evaluate(()=>window.cartView().cranePresentation.camera.zoom),1.6);
  await viewer.locator('[data-crane-camera="overview"]').click();
  await viewer.locator('#crane-steady').uncheck();await viewer.locator('#crane-contrast').uncheck();
  await viewer.locator('#crane-view-options summary').click();
  await viewer.screenshot({path:output+'/available.png'});
  assert.equal(await a.locator('#phone-step-settings').getAttribute('open'), null);
  assert.equal(await a.locator('.phone-effects').evaluate(e => getComputedStyle(e).position), 'static', 'Effects never cover Grab/Drop on short phones');
  await a.setViewportSize({width:320,height:700});
  assert.ok(await a.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Narrow controls do not overflow');
  assert.ok(await a.locator('[data-guest-command="moveLeft"]').evaluate(b => b.getBoundingClientRect().width >= 44));
  await a.setViewportSize({width:390,height:844});
  assert.equal(await a.locator('[data-guest-command="release"]').isDisabled(), true);
  let grabRequests = 0;
  await a.route('**/api/v1/mobile/commands', async route => {
    grabRequests++;
    await new Promise(resolve => setTimeout(resolve, 350));
    await route.continue();
  });
  await a.evaluate(() => { const b = document.querySelector('[data-guest-command="grab"]'); b.click(); b.click(); });
  await a.locator('[data-guest-command="grab"][aria-busy="true"]').waitFor();
  assert.ok((await a.locator('#guest-outcome').textContent()).includes('sending'));

  await a.waitForFunction(() =>
    document.querySelector("#crane-operation").textContent.includes("Holding cargo"),
  );
  await a.waitForFunction(() => document.querySelector('#guest-outcome').textContent.includes('Cargo attached'));
  assert.equal(grabRequests, 1, 'Rapid repeated taps submit one intention');
  await a.unroute('**/api/v1/mobile/commands');
  assert.equal(await a.locator('[data-guest-command="grab"]').isDisabled(), true);
  await b.locator('[data-guest-command="raise"]').click();
  await a.locator('[data-reaction="😂"]').click();
  await viewer.locator(".reaction-bubble").filter({hasText:"Harbor One"}).waitFor();
  await viewer.locator("#sound").click();
  await viewer.locator("#music").click();
  await a.screenshot({ path: output + "/phone.png" });
  await a.locator('#host-join-mode').selectOption('qr');
  await a.locator('#host-save-join-mode').click();
  await viewer.locator('[data-join-qr]').waitFor();
  const verifyQr = async () => {
    const qr = viewer.locator("[data-join-qr]");
    await qr.evaluate(async (image) => {
      await image.decode();
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    });
    assert.equal(await viewer.locator("[data-join-link]").getAttribute("href"), url + "/join");
    assert.ok(await qr.evaluate((image) => {
      const canvas = document.createElement("canvas");
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(image, 0, 0);
      return ctx.getImageData(0, 0, canvas.width, canvas.height).data.some((value, i) => i % 4 === 0 && value < 128);
    }), "QR retains its dark modules across lighting changes");
  };
  await verifyQr();
  await viewer.screenshot({ path: output + "/viewer.png" });
  app.game.crane.w.job.dark = true;
  await viewer.waitForFunction(() => document.body.classList.contains("dark"));
  await verifyQr();
  await viewer.screenshot({ path: output + "/night.png" });
  app.game.crane.w.job.dark = false;
  await a.locator("#crane-host-guest").selectOption({ label: "Harbor Two" });
  await a.locator("#crane-host-transfer").click();
  await b.locator("#crane-host").waitFor();
  await a.waitForFunction(() => document.querySelector("#crane-host").hidden);
  assert.equal(await a.locator('#host-join-presentation').isVisible(),false);
  await b.locator('#host-join-mode').selectOption('link');
  await b.locator('#host-save-join-mode').click();
  await viewer.waitForFunction(()=>document.querySelector('#join-panel').dataset.joinMode==='link');
  await b.locator('#host-join-mode').selectOption('qr');
  await b.locator('#host-save-join-mode').click();
  await viewer.locator('[data-join-qr]').waitFor();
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
  assert.ok((await admin.locator("#competition-status").textContent()).includes("Crane"));assert.ok(!(await admin.locator("#status").textContent()).includes("undefined"));
  await admin.locator('[data-crane-admin="pause"]').click();
  await admin.waitForFunction(() =>
    document
      .querySelector("#crane-admin-status")
      .textContent.includes("PAUSED"),
  );
  await admin.screenshot({ path: output + "/admin.png" });
  const call = async (path, body) =>
    admin.evaluate(
      async ({ path, body }) => {
        const token = (await (await fetch("/api/v1/admin/state")).json())
          .csrfToken;
        const r = await fetch("/api/v1/" + path, {
          method: body ? "POST" : "GET",
          headers: {
            "content-type": "application/json",
            "x-csrf-token": token,
          },
          ...(body ? { body: JSON.stringify(body) } : {}),
        });
        return { status: r.status, data: await r.json() };
      },
      { path, body },
    );
  const operator = async (path, body) => {
    const response = await call("admin/" + path, body);
    assert.equal(response.status, 200, response.data.error);
    return response.data;
  };
  await operator("cooldown", { disabled: true });
  await operator("crane", { action: "resume" });
  const diagnostic = async (command, parameters = {}) => {
    const { data: state } = await call("state");
    const response = await call("admin/commands", {
      requestId: `review-diag-${Date.now()}`,
      expectedMode: "crane",
      expectedModeEpoch: state.modeEpoch,
      expectedRoundId: state.roundId,
      expectedAttemptId: state.attemptId,
      payload: { command, user: "Admin test driver", ...parameters },
    });
    assert.equal(response.status, 202, response.data.error);
    const receipt = response.data;
    for (let i = 0; i < 100; i++) {
      const { data: result } = await call("commands/" + receipt.id);
      if (result.status !== "accepted") {
        assert.equal(result.status, "completed", result.reason);
        return;
      }
      await new Promise((r) => setTimeout(r, 100));
    }
    throw Error("Diagnostic action did not finish");
  };
  await diagnostic("raise", { distance: 2 });
  for (const distance of [10, 10, 5])
    await diagnostic("moveTowardShip", { distance });
  await viewer.waitForFunction(()=>{const s=window.cartView().state,b=s.cargo.find(c=>c.id===s.crane.holding);return b&&Math.hypot(b.position[0]+20,b.position[2]+5)<.7&&Math.hypot(...b.velocity)<.4});
  await diagnostic("lower", { distance: 4 });
  await diagnostic("release");
  await viewer.waitForFunction(
    () => window.cartView().state.phase === "SUCCESS",
  );
  await viewer.locator("#celebration").getByText("SHIP LOADED!").waitFor();
  await viewer.waitForFunction(()=>window.cartView().audio.played.shipWin===1);
  await viewer.locator('.crane-zero-loss').waitFor();
  assert.match(await viewer.locator('.crane-records').textContent(),/Admin-test/);
  await viewer.screenshot({ path: output + "/success.png" });
  const geometries = await viewer.evaluate(
    () => window.cartView().renderPerformance.geometries,
  );
  await viewer.reload();
  await viewer.waitForFunction(
    () => window.cartView?.().state?.phase === "SUCCESS",
  );
  assert.equal(await viewer.locator(".confetti i").count(), 0);
  for (let i = 0; i < 3; i++) {
    await operator("crane", { action: i ? "retry" : "next" });
    await viewer.waitForFunction(
      () => window.cartView().state.phase === "COUNTDOWN",
    );
    await operator("crane", { action: "endRound" });
    await viewer.waitForFunction(
      () => window.cartView().state.phase === "ABORTED",
    );
  }
  assert.ok(
    (await viewer.evaluate(
      () => window.cartView().renderPerformance.geometries,
    )) <=
      geometries + 12,
    "Repeated rounds dispose outgoing geometry",
  );
  await operator('crane-policy',{horizontal:7,horizontalLocked:true});await operator('crane',{action:'start'});
  await b.waitForFunction(()=>document.querySelector('#guest-locks').textContent.includes('Horizontal fixed at 7 units by server admin'));
  await operator('crane',{action:'endRound'});await operator('crane-policy',{horizontal:5,horizontalLocked:false});
  await b.locator('#crane-host').evaluate(n=>n.open=true);await b.waitForFunction(()=>!document.querySelector('#crane-host-horizontalLocked').disabled);await b.locator('#crane-host-horizontalLocked').check();await b.locator('#crane-host-rules button').click();await b.locator('[data-crane-action="start"]').click();
  await b.waitForFunction(()=>document.querySelector('#guest-locks').textContent.includes('Host round rules'));await operator('crane',{action:'endRound'});
  await b.locator('[data-crane-action="practice"]').click();
  await viewer.waitForFunction(()=>window.cartView().state.practice&&window.cartView().state.target===2);
  assert.equal(await viewer.evaluate(()=>window.cartView().state.rules.minutes),12);
  assert.match(await viewer.locator('.crane-practice').textContent(),/Grab → Raise/);
  await operator('crane',{action:'endRound'});
  await viewer.waitForFunction(()=>document.querySelector('.crane-records')?.textContent.includes('Practice'));
  await operator("mode", { mode: "coop" });
  await viewer.waitForFunction(() => window.cartView().state.mode === "coop");
  app.game.coop.world.phase='FALLING';app.game.coop.world.phaseSince=Date.now();
  await viewer.waitForFunction(()=>window.cartView().bagsDetached);
  await operator("mode", { mode: "crane" });
  await viewer.waitForFunction(() => window.cartView().state.mode === "crane");
  assert.equal(await viewer.evaluate(()=>window.cartView().cartArtifactsVisible),false,'No detached Cart bag survives the game switch');
  // Factory reset from Crane returns to co-op, revokes the crew and clears local preferences.
  await viewer.evaluate(()=>{localStorage.setItem('cart-crane-view','{"quality":"low","contrast":true}');localStorage.setItem('cart-volume','.8');localStorage.setItem('cart-music-volume','.6')});
  app.game.store.db.prepare('INSERT INTO crane_records VALUES(?,?)').run('browser-old-record','{"bestTimeMs":12000,"fewestLosses":0,"wins":1}');
  await admin.getByRole('tab',{name:'Game',exact:true}).click();
  admin.once('dialog', d=>d.accept('RESET GAME STATE'));
  await admin.getByRole('button',{name:'RESET GAME STATE',exact:true}).click();
  await viewer.waitForFunction(()=>window.cartView?.().state?.mode==='coop'&&window.cartView?.().state?.factoryResetId);
  await viewer.locator('#feed').filter({hasText:'resetGameState'}).waitFor();
  assert.equal(await viewer.locator('#feed .feed-entry').count(),1);
  assert.equal(app.game.store.craneRecord('browser-old-record'),null);
  await a.locator('#join-screen').waitFor();await b.locator('#join-screen').waitFor();
  assert.equal(await viewer.evaluate(()=>localStorage.getItem('cart-crane-view')),null);
  assert.equal(await viewer.locator('#volume').inputValue(),'0.25');
  assert.equal(await viewer.locator('#music-volume').inputValue(),'0.1');
  assert.equal(await viewer.locator('#review-build').count(),0);
  await admin.locator('#dashboard').waitFor();
  await admin.getByRole('tab',{name:'Mobile',exact:true}).click();
  assert.equal(await admin.locator('#mobile-enabled').isChecked(),false);
  await admin.locator('#mobile-enabled').check();
  await operator('mode',{mode:'crane'});
  await b.locator('#guest-name').fill('Harbor Two');await b.locator('#guest-join').click();
  await b.locator('#crane-host').waitFor();await b.locator('#crane-host').evaluate(n=>n.open=true);
  assert.equal(app.game.crane.policy.horizontalLocked,false);
  assert.equal(app.game.crane.w.setupRules.target,10);
  await b.locator('[data-crane-action="start"]').click();
  await viewer.waitForFunction(()=>window.cartView().state.phase==='COUNTDOWN');
  await operator('crane',{action:'endRound'});
  assert.deepEqual(errors, []);
  assert.ok(await viewer.locator("[data-join-qr]").isVisible());
  console.log(
    "Crane viewer/two phones/Host join presentation/host transfer/password admin/music/effects/QR/factory reset with crew revocation and preference defaults browser flow passed. No physical device/speaker claim.",
  );
} finally {
  await browser.close();
  await app.close();
}
