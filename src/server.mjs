import Fastify from "fastify";
import websocket from "@fastify/websocket";
import staticFiles from "@fastify/static";
import { randomBytes, timingSafeEqual, createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { readConfig, applyFactoryGameDefaults } from "./config.mjs";
import { Store } from "./store.mjs";
import { ApiError } from "./game.mjs";
import { Runtime } from "./runtime.mjs";
import { openapi } from "./api-schema.mjs";
import { ApiInspector, instanceExamples } from "./inspector.mjs";
import { loadRoofLogo } from "./branding.mjs";
import { registerMobile } from "./mobile.mjs";
const manualDriver = Object.freeze({
  user: "Admin test driver",
  userGuid: "90bf9f39-9e0f-4ce4-99fb-445e710a714e",
});
const equal = (a, b) =>
  typeof a === "string" &&
  timingSafeEqual(
    createHash("sha256").update(a).digest(),
    createHash("sha256").update(b).digest(),
  );
export async function createApp(
  config,
  { store = new Store(config.dataPath), clock, mobileClock, loop = true } = {},
) {
  if (store.setting('factoryDefaults',false) === true) applyFactoryGameDefaults(config);
  config.factoryResetId=store.setting('factoryResetId',null);
  const adminCookie=`${config.cookieNamespace??"cart"}_session`;
  const app = Fastify({
    logger: false,
    bodyLimit: 8192,
    trustProxy: config.trustedProxyCidrs?.length
      ? config.trustedProxyCidrs
      : false,
    requestTimeout: 10000,
  });
  const inspector = new ApiInspector(config);
  let roofLogo = loadRoofLogo(config);
  let logoUrl = roofLogo
    ? "/branding/roof-logo?v=" +
      createHash("sha256").update(roofLogo.data).digest("hex").slice(0, 16)
    : null;
  let banner = store.banner();
  let adminCooldownDisabled = store.setting("adminCooldownDisabled", false);
  const state = () => ({
    ...game.state(),
    factoryResetId:config.factoryResetId,
    mobile: mobile.publicState(),
    presentation: {
      banner,
      logo: {
        enabled: !!roofLogo,
        url: logoUrl,
      },
    },
  });
  const instanceOrigin = (req) =>
    config.publicOrigin ?? `${req.protocol}://${req.host}`;
  app.decorateRequest("apiActivity", null);
  app.addHook("onRequest", async (req) =>
    inspector.start(
      req,
      equal(req.headers.authorization, `Bearer ${config.apiToken}`),
    ),
  );
  app.addHook("preParsing", async (req, reply, payload) =>
    inspector.capture(req, payload),
  );
  app.addHook("onResponse", async (req, reply) =>
    inspector.complete(req, reply.statusCode),
  );
  const craneJobs=new WeakMap();
  const viewers = new Set(),
    slowViewers = new WeakMap(),
    sessions = new Map(),
    limits = new Map(),
    loginLimits = new Map();
  const game = new Runtime(store, config, {
    now: clock,
    onEvent: (event) => broadcast(event),
  });
  function broadcast(event) {
    const json = JSON.stringify(event);
    for (const ws of viewers)
      if (ws.readyState === 1) {
        if (ws.bufferedAmount > 0) {
          const since = slowViewers.get(ws) ?? Date.now();
          slowViewers.set(ws, since);
          if (Date.now() - since >= 15000) {
            ws.close(1013, "Slow viewer");
            continue;
          }
          // Snapshots are replaceable: don't stack stale world copies behind an
          // in-flight frame. The next tick sends the current authoritative state.
          if (event.type === "state" || ws.bufferedAmount > 256000) continue;
        } else slowViewers.delete(ws);
        if(event.type==='state'&&event.state.mode==='crane'){
          const s=event.state,job=craneJobs.get(ws)===`${s.modeEpoch}:${s.roundId}`?{index:s.job.index,dark:s.job.dark}:s.job;craneJobs.set(ws,`${s.modeEpoch}:${s.roundId}`);ws.send(JSON.stringify({...event,state:{...s,job}}));
        }else ws.send(json);
      }
  }
  function origin(req) {
    if (req.headers["sec-fetch-site"] === "cross-site")
      throw new ApiError(403, "CROSS_SITE", "Cross-site submission rejected.");
    if (
      req.headers.origin &&
      req.headers.origin !==
        (config.publicOrigin ?? `${req.protocol}://${req.host}`)
    )
      throw new ApiError(403, "CROSS_SITE", "Same-origin requests required.");
  }
  function session(req, csrf = false) {
    const sid = req.headers.cookie
        ?.split(";")
        .map((x) => x.trim())
        .find((x) => x.startsWith(adminCookie+"="))
        ?.slice(adminCookie.length+1),
      s = sessions.get(sid);
    if (!s || s.expiresAt < Date.now()) {
      sessions.delete(sid);
      throw new ApiError(401, "ADMIN_REQUIRED", "Sign in at /admin.");
    }
    if (csrf) {
      origin(req);
      if (!equal(req.headers["x-csrf-token"], s.csrf))
        throw new ApiError(
          403,
          "CSRF_REQUIRED",
          "Refresh the admin page and retry.",
        );
    }
    return { sid, ...s };
  }
  app.addHook("onRequest", async (req, reply) => {
    reply
      .header("X-Content-Type-Options", "nosniff")
      .header("Referrer-Policy", "same-origin")
      .header(
        "Content-Security-Policy",
        "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; media-src 'self' blob:; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
      );
    const now = Date.now(),
      key = req.ip,
      old = limits.get(key);
    if (!old || now - old.at >= 1000) limits.set(key, { at: now, n: 1 });
    else if (++old.n > 160)
      throw new ApiError(429, "GLOBAL_LIMIT", "Request burst exceeded.", {
        retryAfterMs: 1000,
      });
    if (limits.size > 10000)
      for (const [k, v] of limits) if (now - v.at > 60000) limits.delete(k);
    if (req.url.startsWith("/api/")) reply.header("Cache-Control", "no-store");
  });
  app.setErrorHandler((err, req, reply) => {
    const status =
      err instanceof ApiError
        ? err.status
        : err.statusCode && err.statusCode < 500
          ? err.statusCode
          : 500;
    if (status === 429)
      reply.header(
        "Retry-After",
        Math.max(1, Math.ceil((err.extra?.retryAfterMs ?? 1000) / 1000)),
      );
    reply.code(status).send({
      error:
        err.error ??
        { 400: "INVALID_JSON", 413: "BODY_TOO_LARGE", 415: "JSON_REQUIRED" }[
          status
        ] ??
        "REQUEST_FAILED",
      message:
        err instanceof ApiError
          ? err.message
          : status < 500
            ? "Invalid request."
            : "An internal error occurred.",
      ...err.extra,
    });
  });
  const mobile = registerMobile(app, {
    game,
    store,
    config,
    origin,
    adminSession: session,
    now: mobileClock,
    changed: () => broadcast({ type: "state", state: state() }),
  });
  inspector.guestSecrets = mobile.protectedSecrets;
  await app.register(websocket, { options: { maxPayload: 1024 } });
  // Check before upgrade: a 101 must mean an admitted viewer, not an origin rejection.
  app.get(
    "/ws",
    { websocket: true, preValidation: async (req) => origin(req) },
    (ws) => {
      if (viewers.size >= 64) {
        ws.close(1013, "Viewer capacity reached");
        return;
      }
      viewers.add(ws);
      const initial=state();if(initial.mode==='crane')craneJobs.set(ws,`${initial.modeEpoch}:${initial.roundId}`);ws.send(JSON.stringify({ type: "state", state: initial }));
      ws.on("close", () => viewers.delete(ws));
      ws.on("error", () => viewers.delete(ws));
      ws.on("message", () => ws.close(1008, "View-only channel"));
    },
  );
  app.get("/healthz", () => ({ ok: true }));
  app.get("/readyz", (req, reply) =>
    reply.code(game.ready ? 200 : 503).send({
      ready: game.ready,
      ...(!game.ready
        ? { message: "Check writable SQLite volume; restart after recovery." }
        : {}),
    }),
  );
  app.get("/api/v1/state", () => state());
  app.get("/api/v1/level", () => game.mode === "crane" ? game.crane.w.job : game.mode === "vs" ? game.engine.world.course : game.world.course);
  app.get("/api/v1/config", () => game.settings());
  app.get("/api/v1/openapi.json", (req) => ({
    ...openapi,
    servers: [{ url: instanceOrigin(req) }],
  }));
  app.post("/api/v1/commands", async (req, reply) => {
    if (!equal(req.headers.authorization, `Bearer ${config.apiToken}`))
      throw new ApiError(
        401,
        "CONTROLLER_REQUIRED",
        "A valid Bearer token is required.",
      );
    return reply.code(202).send(game.admit(req.body));
  });
  app.post("/api/v1/players/join", (req) => {
    if (!equal(req.headers.authorization, `Bearer ${config.apiToken}`))
      throw new ApiError(401, "CONTROLLER_REQUIRED", "A valid Bearer token is required.");
    return game.enroll(req.body);
  });
  app.get("/api/v1/commands/:id", (req, reply) => {
    game.cleanup();
    const r = game.results.get(req.params.id);
    if (!r)
      return reply.code(404).send({
        error: "RESULT_NOT_FOUND",
        message: "Unknown or expired command; results are not durable.",
      });
    return r;
  });
  app.post("/api/v1/admin/login", (req, reply) => {
    origin(req);
    const now = Date.now(),
      key = req.ip;
    let l = loginLimits.get(key);
    if (l && l.until > now)
      throw new ApiError(429, "LOGIN_THROTTLED", "Wait before trying again.", {
        retryAfterMs: l.until - now,
      });
    if (
      !req.body ||
      Object.keys(req.body).some((k) => k !== "password") ||
      typeof req.body.password !== "string"
    )
      throw new ApiError(400, "INVALID_LOGIN", "Supply a password.");
    if (!equal(req.body.password, config.adminPassword)) {
      if (!l || now - l.started > 60000) l = { n: 0, started: now, until: 0 };
      l.n++;
      if (l.n >= 5) l.until = now + 60000;
      loginLimits.set(key, l);
      throw new ApiError(401, "INVALID_PASSWORD", "Incorrect password.");
    }
    loginLimits.delete(key);
    for (const [k, s] of sessions) if (s.expiresAt < now) sessions.delete(k);
    if (sessions.size >= 64) sessions.delete(sessions.keys().next().value);
    const sid = randomBytes(32).toString("hex");
    sessions.set(sid, {
      csrf: randomBytes(24).toString("hex"),
      expiresAt: now + 8 * 3600000,
    });
    reply.header(
      "Set-Cookie",
      `${adminCookie}=${sid}; Path=/; HttpOnly; SameSite=Strict; Max-Age=28800${(config.publicOrigin ? config.publicOrigin.startsWith("https:") : req.protocol === "https") ? "; Secure" : ""}`,
    );
    return { ok: true };
  });
  app.get("/api/v1/admin/state", (req) => {
    const s = session(req);
    return {
      presentation: { banner },
      mobile: mobile.adminState(),
      state: state(),
      players: game.playerList(),
      settings: game.settings(),
      connectedViewers: viewers.size,
      csrfToken: s.csrf,
      lastGameReset: store.setting("lastGameReset"),
      manualControls: {
        identity: manualDriver,
        cooldownDisabled: adminCooldownDisabled,
        nextAllowedAt: adminCooldownDisabled
          ? 0
          : (game.players.get(
              config.useUserGuid
                ? `guid:${manualDriver.userGuid}`
                : `name:${manualDriver.user.toLowerCase()}`,
            )?.nextAllowedAt ?? 0),
      },
    };
  });
  app.post("/api/v1/admin/banner", (req) => {
    session(req, true);
    const body = req.body;
    if (
      !body ||
      Object.keys(body).some((k) => !["enabled", "text"].includes(k)) ||
      typeof body.enabled !== "boolean" ||
      typeof body.text !== "string" ||
      body.text.length > 500 ||
      (body.enabled && !body.text.trim()) ||
      /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(body.text) ||
      [
        config.apiToken,
        config.adminPassword,
        ...mobile.protectedSecrets(),
      ].some((secret) => body.text.includes(secret))
    )
      throw new ApiError(
        400,
        "INVALID_BANNER",
        "Supply enabled and plain text up to 500 characters; do not include credentials.",
      );
    const updated = { enabled: body.enabled, text: body.text.trim() };
    store.saveBanner(updated);
    banner = updated;
    broadcast({ type: "state", state: state() });
    return { banner };
  });
  app.post("/api/v1/admin/api-inspector", (req) => {
    session(req, true);
    if (
      !req.body ||
      typeof req.body.revealToken !== "boolean" ||
      Object.keys(req.body).some((k) => k !== "revealToken")
    )
      throw new ApiError(
        400,
        "INVALID_INSPECTOR",
        "Supply revealToken as a boolean.",
      );
    const baseUrl = instanceOrigin(req),
      reveal = req.body.revealToken;
    return {
      baseUrl,
      mode: game.mode,
      settingsRevision: game.settings().settingsRevision,
      redacted: !reveal,
      activity: inspector.recent(reveal),
      examples: instanceExamples(baseUrl, config, reveal, game.settings(), game.mode==='crane'?{...game.crane.context(),expectedModeEpoch:'FROM_ENROLLMENT',expectedRoundId:'FROM_ENROLLMENT',expectedAttemptId:'FROM_ENROLLMENT'}: game.mode === 'vs' ? {expectedMatchId:'FROM_ENROLLMENT',expectedRoundId:'FROM_ENROLLMENT',expectedCartId:'FROM_ENROLLMENT',expectedAttemptId:'FROM_ENROLLMENT'} : null),
      enrollment: ['vs','crane'].includes(game.mode) ? {path:'/api/v1/players/join',method:'POST',body:{user:'Example player',...(config.useUserGuid?{userGuid:'7f41180a-72a7-46ec-bc47-804c0cc0f142'}:{})},instruction:'Enroll with the controller bearer token, then replace FROM_ENROLLMENT guards with the returned context. Membership chooses your cart.'} : null,
      openapi: { ...openapi, servers: [{ url: baseUrl }] },
      useUserGuid: config.useUserGuid,
      cooldownSeconds: config.cooldownMs / 1000,
    };
  });
  app.get("/branding/roof-logo", (req, reply) => {
    if (!roofLogo) return reply.code(404).send({ error: "LOGO_DISABLED" });
    return reply
      .type(roofLogo.type)
      .header("Cache-Control", "no-cache")
      .send(roofLogo.data);
  });
  app.post("/api/v1/admin/logout", (req, reply) => {
    const s = session(req, true);
    sessions.delete(s.sid);
    reply.header(
      "Set-Cookie",
      `${adminCookie}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0`,
    );
    return { ok: true };
  });
  // The browser authenticates with its admin session; the shared API token stays server-side.
  // Both entry points use the exact same admission, ordering and simulation code.
  app.post("/api/v1/admin/commands", (req, reply) => {
    session(req, true);
    const isManual =
      req.body?.payload?.user === manualDriver.user &&
      (!config.useUserGuid ||
        req.body?.payload?.userGuid === manualDriver.userGuid);
    return reply
      .code(202)
      .send(
        game.admit(req.body, null, {
          bypassCooldown: adminCooldownDisabled && isManual,
          diagnostic: true,
          adminCartId: game.mode === "vs" ? req.body?.expectedCartId : undefined,
        }),
      );
  });
  app.post("/api/v1/admin/cooldown", (req) => {
    session(req, true);
    if (
      !req.body ||
      Object.keys(req.body).length !== 1 ||
      typeof req.body.disabled !== "boolean"
    )
      throw new ApiError(
        400,
        "INVALID_SETTING",
        "Supply disabled as a boolean.",
      );
    store.saveSetting("adminCooldownDisabled", req.body.disabled);
    adminCooldownDisabled = req.body.disabled;
    return { disabled: adminCooldownDisabled };
  });
  app.post("/api/v1/admin/mode", (req) => {
    session(req, true);
    if (!req.body || Object.keys(req.body).some(k => k !== 'mode')) throw new ApiError(400,'INVALID_MODE','Supply mode.');
    const result = game.setMode(req.body.mode, mobile.activeSessions());
    broadcast({type:'state',state:state()}); return result;
  });
  app.post('/api/v1/admin/crane',req=>{session(req,true);if(game.mode!=='crane')throw new ApiError(409,'CRANE_REQUIRED','Select Crane first.');const r=game.management(req.body);broadcast({type:'state',state:state()});return r});
  app.post('/api/v1/admin/crane-policy',req=>{session(req,true);return game.setCranePolicy(req.body)});
  app.post('/api/v1/admin/mode-policy',req=>{session(req,true);return game.setModePolicy(req.body)});
  app.post("/api/v1/admin/control-policy", (req) => {
    session(req, true); const result=game.setPolicy(req.body);
    broadcast({type:'state',state:state()}); return result;
  });
  app.post("/api/v1/admin/competition", (req) => {
    session(req,true);
    if (game.mode !== 'vs') throw new ApiError(409,'VS_REQUIRED','Enable VS first.');
    const result=req.body?.action==='remove'?mobile.removeParticipant(req.body.targetId):game.management(req.body); broadcast({type:'state',state:state()}); return result;
  });
  app.post("/api/v1/admin/actions", (req) => {
    session(req, true);
    if (
      !req.body ||
      Object.keys(req.body).some((k) => !["action", "seed", "confirmation"].includes(k))
    )
      throw new ApiError(
        400,
        "INVALID_ACTION",
        "Supply action and optional seed.",
      );
    const completeReset = req.body.action === "resetGameState";
    if (completeReset && Object.keys(req.body).some(key=>!['action','confirmation'].includes(key)))
      throw new ApiError(400,'INVALID_RESET','Factory reset accepts only action and typed confirmation.');
    let result = completeReset
      ? game.resetGameState(req.body.confirmation)
      : game.admin(req.body.action, req.body.seed);
    if (completeReset) {
      config.factoryResetId=store.setting('factoryResetId');
      banner=store.banner();adminCooldownDisabled=false;roofLogo=null;logoUrl=null;
      mobile.factoryReset();
      inspector.reset();
      result=state();
      broadcast({type:"state",state:state()});
    }
    mobile.cleanup();
    return result;
  });
  await app.register(staticFiles, {
    root: fileURLToPath(new URL("../dist/", import.meta.url)),
    index: "index.html",
  });
  app.get("/admin", (req, reply) => reply.sendFile("admin.html"));
  app.get("/docs", (req, reply) => reply.sendFile("docs.html"));
  app.get("/join", (req, reply) =>
    reply.header("Cache-Control", "no-store").sendFile("join.html"),
  );
  let tick, snapshot;
  if (loop) {
    let last = performance.now(),
      accumulator = 0;
    tick = setInterval(() => {
      const now = performance.now();
      accumulator += Math.min(0.25, (now - last) / 1000);
      last = now;
      try {
        while (accumulator >= 1 / 60) {
          game.step(1 / 60);
          accumulator -= 1 / 60;
        }
      } catch {
        accumulator = 0;
        game.ready = false;
        game.world.phase = "ERROR";
        broadcast({
          type: "storageError",
          message: "Storage unavailable; check /readyz.",
        });
      }
    }, 8);
    snapshot = setInterval(
      () => broadcast({ type: "state", state: state() }),
      50,
    );
  }
  app.addHook("onClose", async () => {
    clearInterval(tick);
    clearInterval(snapshot);
    for (const ws of viewers) ws.close();
    try {
      if (game.ready) game.persist();
    } finally {
      store.close();
    }
  });
  app.game = game;
  return app;
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const config = readConfig(),
      app = await createApp(config);
    await app.listen({ port: config.port, host: "0.0.0.0" });
    console.log(`Cart listening on port ${config.port}`);
    for (const signal of ["SIGTERM", "SIGINT"])
      process.on(signal, async () => {
        await app.close();
        process.exit(0);
      });
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
