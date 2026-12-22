import { REACTION_LIFETIME_MS } from "./reactions.mjs";
import {
  randomBytes,
  randomUUID,
  timingSafeEqual,
  createHash,
} from "node:crypto";
import { ApiError, displayName } from "./game.mjs";

const token = () => randomBytes(32).toString("hex");
const same = (a, b) =>
  typeof a === "string" &&
  timingSafeEqual(
    createHash("sha256").update(a).digest(),
    createHash("sha256").update(b).digest(),
  );
const cookie = (req, name) =>
  req.headers.cookie
    ?.split(";")
    .map((x) => x.trim())
    .find((x) => x.startsWith(name + "="))
    ?.slice(name.length + 1);
const object = (x) => x && typeof x === "object" && !Array.isArray(x);
const exact = (body, keys) =>
  object(body) && Object.keys(body).every((k) => keys.includes(k));
const fail = (status, error, message, extra) => {
  throw new ApiError(status, error, message, extra);
};

export function registerMobile(
  app,
  {
    game,
    store,
    config,
    origin,
    adminSession,
    changed,
    now = () => Date.now(),
  },
) {
  const cookieName=name=>`${config.cookieNamespace??"cart"}_${name}`;
  let enabled = config.mobileEnabled ?? false;
  let joinMode = store.setting("mobileJoinMode", "qr");
  if (!["qr", "link"].includes(joinMode)) joinMode = "qr";
  function saveJoinMode(mode) {
    store.saveSetting("mobileJoinMode", mode);
    joinMode = mode;
  }
  let runId = game.world.runId;
  let joinSequence = 0;
  const identities = new Map(
    store.mobileIdentities(runId).map((x) => [x.key, x]),
  );
  const sessions = new Map(),
    bootstraps = new Map(),
    attempts = new Map();
  let limit = config.mobileMaxPlayers ?? 50,
    lifetime = config.mobileSessionMs ?? 8 * 3600000;
  function expire(ids) {
    if (!ids.length) return;
    game.cancelPendingOwners(new Set(ids.map((s) => s.id)));
    for (const s of ids) { game.guestLeft?.(s); sessions.delete(s.sid); }
  }
  function cleanup() {
    expire([...sessions.values()].filter((s) => s.expiresAt <= now()));
    for (const [id, b] of bootstraps)
      if (b.expiresAt <= now()) bootstraps.delete(id);
    for (const [ip, a] of attempts)
      if (now() - a.at >= 60000) attempts.delete(ip);
    if (runId !== game.world.runId) {
      const active = [...sessions.values()].map((s) => s.identity);
      store.resetMobileIdentities(active, game.world.runId);
      identities.clear();
      for (const identity of active) identities.set(identity.key, identity);
      for (const s of sessions.values()) {
        s.lastId = null;
        s.lastRequestId = null;
      }
      runId = game.world.runId;
    }
  }
  function publicState() {
    cleanup();
    return {
      enabled,
      factoryResetId: config.factoryResetId ?? null,
      joinMode,
      count: sessions.size,
      capacity: limit,
      reactions: reactions.filter(
        (r) =>
          game.now() - r.at < REACTION_LIFETIME_MS &&
          r.levelInstanceId === (game.mode === "crane" ? game.crane.w.roundId : game.mode === "vs" ? game.engine.world.roundId : game.world.levelInstanceId),
      ),
      publicOrigin: config.publicOrigin ?? null,
    };
  }
  function setCookie(req, reply, name, value, seconds) {
    const secure = config.publicOrigin
      ? config.publicOrigin.startsWith("https:")
      : req.protocol === "https";
    const entry = `${name}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${Math.max(0, Math.floor(seconds))}${secure ? "; Secure" : ""}`;
    const old = reply.getHeader("set-cookie");
    reply.header("Set-Cookie", [
      ...(old ? (Array.isArray(old) ? old : [old]) : []),
      entry,
    ]);
  }
  function assertEnabled() {
    if (!enabled)
      fail(
        403,
        "MOBILE_DISABLED",
        "Mobile participation is disabled. Ask the operator to enable it.",
      );
  }
  function authenticate(req, csrf = false) {
    cleanup();
    assertEnabled();
    const s = sessions.get(cookie(req, cookieName("guest")));
    if (!s)
      fail(
        401,
        "GUEST_REQUIRED",
        "Your guest session ended. Join again to play.",
      );
    origin(req);
    if (csrf && !same(req.headers["x-csrf-token"], s.csrf))
      fail(403, "CSRF_REQUIRED", "Refresh the controller and try again.");
    s.lastSeen = now();
    game.guestTouch?.(s);
    return s;
  }
  function player(s) {
    return game.players.get(
      config.useUserGuid ? `guid:${s.identity.guid}` : `name:${s.identity.key}`,
    );
  }
  const reactions = [];
  function controllerState(s) {
    const competitive = game.controller?.(s);
    if (competitive) return { ...competitive, joinMode, factoryResetId:config.factoryResetId ?? null };
    const snapshot = game.state();
    const p = player(s),
      result = game.results.get(s.lastId);
    return {
      serverTime: snapshot.serverTime,
      name: s.identity.name,
      nextAllowedAt: p?.nextAllowedAt ?? 0,
      cooldownMs: config.cooldownMs,
      acceptedCount: p?.acceptedCount ?? 0,
      phase: game.world.phase,
      gooseDriving: game.world.goose.stage !== "idle",
      goose: snapshot.goose,
      level: game.world.level,
      lights: game.world.lights,
      steering: game.world.cart.steering,
      battery: snapshot.battery,
      terrain: snapshot.terrain,
      runId: game.world.runId,
      levelInstanceId: game.world.levelInstanceId,
      attemptId: game.world.attemptId,
      lastRequestId: s.lastRequestId ?? null,
      lastCommand: result
        ? {
            id: result.id,
            command: result.command,
            status: result.status,
            reason: result.reason,
            actualDistance: result.actualDistance,
          }
        : null,
      joinMode,
      factoryResetId:config.factoryResetId ?? null,
      mode: "coop",modeEpoch:snapshot.modeEpoch,modePolicy:game.modePolicy,isHost:game.members.hostSessionId===s.id,membership:game.members.state(),
      settings: {
        moveDistance: game.settings().moveDistance,
        steering: game.settings().steering,
      },
    };
  }
  function challenge(req, reply) {
    let id = cookie(req, cookieName("join")),
      b = bootstraps.get(id);
    if (!b) {
      if (bootstraps.size >= 1000)
        fail(429, "JOIN_BUSY", "Joining is busy; try again shortly.", {
          retryAfterMs: 10000,
        });
      id = token();
      b = { csrf: token(), expiresAt: now() + 15 * 60000 };
      bootstraps.set(id, b);
      setCookie(req, reply, cookieName("join"), id, 900);
    }
    return b.csrf;
  }
  app.get("/api/v1/mobile/session", (req, reply) => {
    cleanup();
    origin(req);
    const s = enabled && sessions.get(cookie(req, cookieName("guest")));
    if (s)
      return {
        joined: true,
        enabled,
        csrfToken: s.csrf,
        state: controllerState(s),
      };
    if (cookie(req, cookieName("guest"))) setCookie(req, reply, cookieName("guest"), "", 0);
    if (!enabled && cookie(req, cookieName("join"))) setCookie(req, reply, cookieName("join"), "", 0);
    return {
      joined: false,
      ...publicState(),
      ...(enabled ? { csrfToken: challenge(req, reply) } : {}),
    };
  });
  app.get("/api/v1/mobile/state", (req) => controllerState(authenticate(req)));
  app.post("/api/v1/mobile/join", (req, reply) => {
    cleanup();
    assertEnabled();
    origin(req);
    game.ensureReady();
    if (!exact(req.body, ["name"]))
      fail(400, "INVALID_JOIN", "Supply one display name.");
    const existing = sessions.get(cookie(req, cookieName("guest")));
    if (existing) {
      authenticate(req, true);
      if (displayName(req.body.name).key !== existing.identity.key)
        fail(
          409,
          "ALREADY_JOINED",
          "Leave your current session before choosing a name.",
        );
      return {
        joined: true,
        csrfToken: existing.csrf,
        state: controllerState(existing),
      };
    }
    const b = bootstraps.get(cookie(req, cookieName("join")));
    if (!b || !same(req.headers["x-csrf-token"], b.csrf))
      fail(403, "CSRF_REQUIRED", "Open the join page before registering.");
    const a = attempts.get(req.ip) ?? { at: now(), n: 0 };
    attempts.set(req.ip, a);
    if (++a.n > 90)
      fail(
        429,
        "JOIN_THROTTLED",
        "Too many registration attempts. Try again shortly.",
        { retryAfterMs: Math.max(1, a.at + 60000 - now()) },
      );
    const name = displayName(req.body.name);
    if (
      [
        "admin",
        "administrator",
        "admin test driver",
        "system",
        "cart",
      ].includes(name.key)
    )
      fail(
        409,
        "NAME_UNAVAILABLE",
        "That name is reserved. Choose another display name.",
      );
    if (
      [config.apiToken, config.adminPassword].some((secret) =>
        name.name.includes(secret),
      )
    )
      fail(400, "INVALID_USER", "Choose a display name without credentials.");
    let identity = identities.get(name.key);
    const conflict = [...game.players.values()].some(
      (p) =>
        String(p.name ?? "")
          .trim()
          .normalize("NFKC")
          .toLocaleLowerCase("en-US") === name.key &&
        (!identity ||
          ![`name:${identity.key}`, `guid:${identity.guid}`].includes(p.key)),
    );
    if (
      conflict ||
      [...sessions.values()].some((s) => s.identity.key === name.key)
    )
      fail(
        409,
        "NAME_UNAVAILABLE",
        "That display name is already in use. Choose another.",
      );
    if (sessions.size >= limit)
      fail(
        409,
        "MOBILE_FULL",
        "The mobile player limit has been reached. Try again when someone leaves.",
      );
    if (!identity && identities.size >= 1000)
      fail(
        409,
        "REGISTRY_FULL",
        "This run's guest name registry is full. Ask the operator to start a new game.",
      );
    identity ??= { ...name, guid: randomUUID() };
    store.saveMobileIdentity(identity, runId);
    identities.set(identity.key, identity);
    const s = {
      sid: token(),
      csrf: token(),
      id: randomUUID(),
      identity,
      joinedAt: now(),
      joinedSequence: ++joinSequence,
      lastSeen: now(),
      expiresAt: now() + lifetime,
      lastId: null,
    };
    sessions.set(s.sid, s);
    game.guestJoined?.(s);
    bootstraps.delete(cookie(req, cookieName("join")));
    setCookie(req, reply, cookieName("join"), "", 0);
    setCookie(req, reply, cookieName("guest"), s.sid, lifetime / 1000);
    changed();
    return { joined: true, csrfToken: s.csrf, state: controllerState(s) };
  });
  app.post("/api/v1/mobile/commands", (req, reply) => {
    const s = authenticate(req, true),
      b = req.body;
    if (
      !exact(b, [
        "requestId",
        "expectedLevelInstanceId",
        "expectedAttemptId",
        "expectedMatchId", "expectedRoundId", "expectedCartId", "expectedMembershipRevision", "expectedMode", "expectedModeEpoch",
        "payload",
      ]) ||
      typeof b.requestId !== "string" ||
      !b.requestId ||
      !object(b.payload) ||
      Object.keys(b.payload).some((k) => ["user", "userGuid"].includes(k))
    )
      fail(
        400,
        "INVALID_BODY",
        "Supply requestId and command parameters; the server owns your identity.",
      );
    const receipt = game.admit(
      {
        ...b,
        payload: {
          ...b.payload,
          user: s.identity.name,
          userGuid: s.identity.guid,
        },
      },
      s.id,
    );
    s.lastId = receipt.id;
    s.lastRequestId = b.requestId;
    return reply.code(202).send(receipt);
  });
  app.post("/api/v1/mobile/reactions", (req) => {
    const s = authenticate(req, true);
    if (
      !exact(req.body, ["reaction"]) ||
      !["👍", "🤬", "😂", "🪿"].includes(req.body.reaction)
    )
      fail(400, "INVALID_REACTION", "Choose one of the available reactions.");
    if (game.now() < (s.nextReactionAt ?? 0))
      fail(429, "REACTION_COOLDOWN", "Wait two seconds between reactions.", {
        retryAfterMs: s.nextReactionAt - game.now(),
      });
    s.nextReactionAt = game.now() + 2000;
    const current = game.mode === "crane" ? {cart:game.crane.w.crane} : game.mode === "vs" ? game.engine.world.carts.find(c => c.id === game.members.memberForSession(s.id)?.teamId) : game.world;
    const reaction = {
      name: s.identity.name,
      emoji: req.body.reaction,
      position: {
        x: current.cart.x,
        y:
          game.mode==='crane'?game.crane.w.crane.y+3:6.5 -
          (current.phase === "FALLING"
            ? Math.min(
                28,
                ((current.phaseElapsedMs ?? (game.now() - current.phaseSince)) / 1000) ** 2 * 12,
              )
            : 0),
        z: current.cart.z,
      },
      levelInstanceId: game.mode === "crane" ? game.crane.w.roundId : game.mode === "vs" ? game.engine.world.roundId : game.world.levelInstanceId,
      at: game.now(),
      id: randomUUID(),
    };
    reactions.push(reaction);
    if (reactions.length > 100) reactions.shift();
    changed({ type: "reaction", ...reaction });
    return { ok: true, nextAllowedAt: s.nextReactionAt };
  });
  function removeParticipant(id) {
    if(!['vs','crane'].includes(game.mode))fail(409,'VS_REQUIRED','Select a hosted game.');
    if(game.mode==='vs'&&!['LOBBY','ROUND_RESULT','INTERMISSION','MATCH_RESULT'].includes(game.engine.world.phase==='PAUSED'?game.engine.world.pausedPhase:game.engine.world.phase))fail(409,'INVALID_PHASE','Remove participants in lobby or intermission.');
    if(game.mode==='crane'&&!['LOBBY','SUCCESS','TIMEOUT','ABORTED'].includes(game.crane.w.phase))fail(409,'INVALID_PHASE','Remove guests in setup or results.');
    const member=game.members.find(id);
    const targets=[...sessions.values()].filter(s=>game.members.memberForSession(s.id)?.id===member.id);
    expire(targets);
    if(member.integration)game.members.removeMember(member.id);
    changed();return {ok:true};
  }
  app.post("/api/v1/mobile/host", (req) => {
    const s=authenticate(req,true);
    if (req.body?.action === "joinPresentation") {
      game.members.assertHost(s.id, req.body.context);
      if (!exact(req.body, ["action", "context", "joinMode"]) || !["qr", "link"].includes(req.body.joinMode))
        fail(400, "INVALID_JOIN_MODE", "Choose qr or link for joinMode.");
      saveJoinMode(req.body.joinMode);
      changed();
      return controllerState(s);
    }
    if(req.body?.action==='remove'){
      game.members.assertHost(s.id,req.body.context);
      return removeParticipant(req.body.targetId);
    }
    const result=game.hostAction(s,req.body);changed();return result;
  });
  app.post("/api/v1/mobile/leave", (req, reply) => {
    const s = authenticate(req, true);
    if (!exact(req.body, []))
      fail(400, "INVALID_BODY", "Supply an empty object.");
    expire([s]);
    setCookie(req, reply, cookieName("guest"), "", 0);
    changed();
    return { ok: true };
  });
  function adminState() {
    return {
      ...publicState(),
      sessionHours: lifetime / 3600000,
      players: [...sessions.values()].map((s) => ({
        id: s.id,
        name: s.identity.name,
        joinedAt: s.joinedAt,
        lastSeen: s.lastSeen,
        acceptedCount: player(s)?.acceptedCount ?? 0,
        retryAfterMs: Math.max(0, (player(s)?.nextAllowedAt ?? 0) - game.now()),
      })),
    };
  }
  app.post("/api/v1/admin/mobile", (req) => {
    adminSession(req, true);
    if (!exact(req.body, ["enabled", "joinMode"]) || !Object.keys(req.body).length ||
        ("enabled" in req.body && typeof req.body.enabled !== "boolean") ||
        ("joinMode" in req.body && !["qr", "link"].includes(req.body.joinMode)))
      fail(400, "INVALID_MOBILE", "Supply enabled as a boolean and/or joinMode as qr or link.");
    if ("joinMode" in req.body) saveJoinMode(req.body.joinMode);
    if (req.body.enabled === false) {
      expire([...sessions.values()]);
      bootstraps.clear();
    }
    if ("enabled" in req.body) enabled = req.body.enabled;
    changed();
    return adminState();
  });
  app.post("/api/v1/admin/mobile/kick", (req) => {
    adminSession(req, true);
    cleanup();
    if (!exact(req.body, ["id"]) || typeof req.body.id !== "string")
      fail(400, "INVALID_MOBILE", "Supply a mobile participant id.");
    const s = [...sessions.values()].find((s) => s.id === req.body.id);
    if (!s)
      fail(
        404,
        "PARTICIPANT_NOT_FOUND",
        "That guest session has already ended.",
      );
    expire([s]);
    changed();
    return { ok: true };
  });
  function factoryReset() {
    sessions.clear(); bootstraps.clear(); attempts.clear(); identities.clear();
    reactions.length=0;joinSequence=0;runId=game.world.runId;
    enabled=config.mobileEnabled;limit=config.mobileMaxPlayers;lifetime=config.mobileSessionMs;joinMode='qr';
  }
  const protectedSecrets = () => [
    ...[...sessions.values()].flatMap((s) => [s.sid, s.csrf]),
    ...[...bootstraps.entries()].flatMap(([sid, b]) => [sid, b.csrf]),
  ];
  return { publicState, adminState, cleanup, factoryReset, protectedSecrets, activeSessions: () => [...sessions.values()], removeParticipant };
}
