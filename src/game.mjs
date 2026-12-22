import { applyControls, controlSettings, defaultPolicy } from "./control-policy.mjs";
import { randomUUID } from "node:crypto";
import {
  generateCourse,
  supported,
  blocked,
  crossedFinish,
  CART,
  installCircularStart,
  terrainAt,
} from "./course.mjs";
import { gooseRoute, GOOSE_TIMING, gooseBand } from "./goose.mjs";
export const BATTERY = Object.freeze({
  capacityMs: 420000,
  headlightRate: 1.25,
});
export const batteryCapacity = (level = 1) =>
  420000 - Math.min(9, Math.max(0, level - 1)) * (120000 / 9);
const freshBattery = (level = 1) => ({
  remainingMs: batteryCapacity(level),
  started: false,
});
export class ApiError extends Error {
  constructor(status, error, message, extra = {}) {
    super(message);
    this.status = status;
    this.error = error;
    this.extra = extra;
  }
}
const fail = (s, e, m, x) => {
  throw new ApiError(s, e, m, x);
};
export const COMMANDS = [
  "forward",
  "reverse",
  "steerLeft",
  "steerRight",
  "steerCenter",
  "stop",
  "honk",
  "lights",
];
const allowed = {
  forward: ["distance"],
  reverse: ["distance"],
  steerLeft: ["angleDeg"],
  steerRight: ["angleDeg"],
  steerCenter: [],
  stop: [],
  honk: ["durationMs"],
  lights: ["enabled"],
};
const plain = (v) => v && typeof v === "object" && !Array.isArray(v);
export function displayName(value) {
  if (typeof value !== "string")
    fail(400, "INVALID_USER", "Supply a display name of 1–48 characters.");
  const name = value.trim().normalize("NFKC");
  if (
    !name.length ||
    name.length > 48 ||
    /[\p{Cc}\p{Cs}]/u.test(value) ||
    /[\p{Cc}\p{Cs}]/u.test(name)
  )
    fail(
      400,
      "INVALID_USER",
      "Supply a display name of 1–48 characters without control characters.",
    );
  return { name, key: name.toLocaleLowerCase("en-US") };
}
function canonical(v) {
  if (Array.isArray(v)) return v.map(canonical);
  if (plain(v))
    return Object.fromEntries(
      Object.keys(v)
        .sort()
        .map((k) => [k, canonical(v[k])]),
    );
  return v;
}
export function validate(body, config, crane = false) {
  const craneAllowed={moveLeft:["distance"],moveRight:["distance"],moveTowardShip:["distance"],moveTowardDock:["distance"],raise:["distance"],lower:["distance"],rotateLeft:["angleDeg"],rotateRight:["angleDeg"],grab:[],release:[]};
  const parameters=crane?{...allowed,...craneAllowed}:allowed;
  if (
    !plain(body) ||
    Object.keys(body).some(
      (k) =>
        ![
          "requestId",
          "payload",
          "expectedLevelInstanceId",
          "expectedAttemptId",
          "expectedMatchId", "expectedRoundId", "expectedCartId", "expectedMembershipRevision", "expectedMode", "expectedModeEpoch",
        ].includes(k),
    )
  )
    fail(400, "INVALID_BODY", "Use the documented JSON envelope.");
  for (const k of ["requestId", "expectedLevelInstanceId", "expectedAttemptId"])
    if (
      body[k] !== undefined &&
      (typeof body[k] !== "string" ||
        body[k].length < 1 ||
        body[k].length > 128)
    )
      fail(400, "INVALID_BODY", `${k} must be a string of 1–128 characters.`);
  const p = body.payload;
  if (!plain(p) || !Object.hasOwn(parameters,p.command))
    fail(400, "INVALID_COMMAND", "Unknown or missing payload.command.");
  if (
    Object.keys(p).some(
      (k) =>
        !["command", "user", "userGuid", ...parameters[p.command]].includes(k),
    )
  )
    fail(400, "INVALID_BODY", "Unknown field or parameter for command.");
  if (
    typeof p.user !== "string" ||
    p.user.trim().length < 1 ||
    p.user.trim().length > 48 ||
    /[\u0000-\u001f\u007f]/u.test(p.user)
  )
    fail(
      400,
      "INVALID_USER",
      "payload.user must be a display name of 1–48 characters.",
    );
  if (p.userGuid !== undefined && typeof p.userGuid !== "string")
    fail(400, "INVALID_GUID", "userGuid must be a string.");
  if (
    config.useUserGuid &&
    !/^(?:[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$/i.test(
      p.userGuid ?? "",
    )
  )
    fail(400, "INVALID_GUID", "A stable UUID in payload.userGuid is required.");
  for (const [k, min, max] of [
    ["distance", 1, 20],
    ["angleDeg", 1, crane ? 90 : 10],
    ["durationMs", 100, 1000],
  ])
    if (
      p[k] !== undefined &&
      (typeof p[k] !== "number" ||
        !Number.isFinite(p[k]) ||
        p[k] < min ||
        p[k] > max)
    )
      fail(
        400,
        "INVALID_PARAMETER",
        `${k} must be a finite number from ${min} through ${max}.`,
      );
  if (p.enabled !== undefined && typeof p.enabled !== "boolean")
    fail(400, "INVALID_PARAMETER", "enabled must be a boolean.");
  const { name } = displayName(p.user);
  const key = config.useUserGuid
    ? `guid:${p.userGuid.toLowerCase()}`
    : `name:${name.toLocaleLowerCase("en-US")}`;
  return { p, name, key, fingerprint: JSON.stringify(canonical(body)) };
}
export class Game {
  constructor(
    store,
    config,
    { now = () => Date.now(), onEvent = () => {} } = {},
  ) {
    this.store = store;
    this.config = config;
    this.policy = store.setting("controlPolicy", defaultPolicy());
    this.now = now;
    this.onEvent = onEvent;
    this.players = new Map(store.players().map((p) => [p.key, p]));
    this.world = store.load() ?? this.fresh("department");
    this.world.schemaVersion = 2;
    installCircularStart(this.world.course);
    this.world.battery ??= freshBattery(this.world.level);
    this.world.battery.remainingMs = Math.min(
      this.world.battery.remainingMs,
      batteryCapacity(this.world.level),
    );
    this.gooseAchievement = store.setting("gooseAchievement", false);
    this.world.goose ??= { used: false, honks: 0, stage: "idle" };
    this.world.goose.bandStart ??= gooseBand(this.world.level);
    this.world.goose.stage = "idle";
    delete this.world.goose.pausedAt;
    this.goosePath = [];
    this.goosePlanner = null;
    this.lastBatterySave = this.now();
    this.queue = [];
    this.instant = [];
    this.active = null;
    const resetAudit = store.setting("lastGameReset");
    this.feed = resetAudit && this.now() - resetAudit.acceptedAt < 30000 ? [resetAudit] : [];
    this.results = new Map();
    this.retries = new Map();
    this.sequence = resetAudit?.sequence ?? 0;
    this.lastHorn = -Infinity;
    this.ready = true;
    this.respawn();
    this.persist();
  }
  fresh(seed) {
    return {
      runId: randomUUID(),
      seed,
      level: 1,
      falls: 0,
      completions: 0,
      lights: false,
      battery: freshBattery(),
      goose: { used: false, honks: 0, stage: "idle", bandStart: 1 },
      levelInstanceId: randomUUID(),
      course: generateCourse(seed, 1),
    };
  }
  respawn() {
    this.world.cart = {
      ...this.world.course.spawn,
      steering: 0,
      wheelTravel: 0,
    };
    this.world.attemptId = randomUUID();
    this.world.phase = "ACTIVE";
    this.world.phaseSince = this.now();
  }
  persist(player = null, reset = false) {
    try {
      this.store.save(this.world, player, reset);
    } catch {
      this.ready = false;
      this.world.phase = "ERROR";
      fail(
        503,
        "STORAGE_UNAVAILABLE",
        "Storage failed; check the data volume and restart after recovery.",
      );
    }
  }
  ensureReady() {
    if (!this.ready)
      fail(
        503,
        "STORAGE_UNAVAILABLE",
        "Storage unavailable; operator intervention is required.",
      );
  }
  cleanup() {
    const now = this.now();
    this.feed = this.feed.filter((r) => now - r.acceptedAt < 30000);
    for (const [id, r] of this.results)
      if (now - r.acceptedAt >= 600000) this.results.delete(id);
    for (const [k, r] of this.retries)
      if (now - r.acceptedAt >= 600000) this.retries.delete(k);
  }
  admit(body, owner = null, { bypassCooldown = false } = {}) {
    this.ensureReady();
    const { p: rawPayload, name, key, fingerprint } = validate(body, this.config);
    this.cleanup();
    const retryKey = body.requestId ? `${key}:${body.requestId}` : null;
    if (retryKey && this.retries.has(retryKey)) {
      const old = this.retries.get(retryKey);
      if (old.fingerprint !== fingerprint)
        fail(
          409,
          "REQUEST_ID_CONFLICT",
          "requestId was already used with different content.",
        );
      return old.receipt;
    }
    const p = applyControls(rawPayload, this.policy);
    const now = this.now(),
      old = this.players.get(key),
      wait = (old?.nextAllowedAt ?? 0) - now;
    if (wait > 0 && !bypassCooldown)
      fail(
        429,
        "USER_COOLDOWN",
        `${name} can send another command in ${Math.ceil(wait / 1000)} seconds.`,
        { retryAfterMs: wait },
      );
    if (this.world.goose.stage !== "idle" && p.command !== "stop")
      fail(409, "GOOSE_DRIVING", "The goose is taking the wheel.");
    if (this.world.phase !== "ACTIVE" && p.command !== "stop")
      fail(409, "WORLD_NOT_ACTIVE", `World is ${this.world.phase}.`);
    if (
      (body.expectedLevelInstanceId &&
        body.expectedLevelInstanceId !== this.world.levelInstanceId) ||
      (body.expectedAttemptId &&
        body.expectedAttemptId !== this.world.attemptId)
    )
      fail(409, "STALE_CONTEXT", "The level or attempt has changed.");
    const drive = !["honk", "lights", "stop"].includes(p.command);
    if (drive && this.queue.length >= 5)
      fail(
        429,
        "QUEUE_BUSY",
        "Five drive actions are pending; retry shortly.",
        { retryAfterMs: 250 },
      );
    if (this.results.size >= 10000)
      fail(
        429,
        "SERVER_BUSY",
        "Recent command capacity reached; retry later.",
        { retryAfterMs: 1000 },
      );
    const player = {
      key,
      mode: this.config.useUserGuid ? "guid" : "name",
      name,
      guid: this.config.useUserGuid ? p.userGuid.toLowerCase() : undefined,
      acceptedCount: (old?.acceptedCount ?? 0) + 1,
      lastCommand: p.command,
      lastSeen: now,
      nextAllowedAt: bypassCooldown
        ? Math.max(now, old?.nextAllowedAt ?? 0)
        : now + this.config.cooldownMs,
    };
    // Synchronous admission: persistence and cooldown reservation finish before another request runs.
    this.persist(player);
    this.players.set(key, player);
    const id = randomUUID(),
      receipt = {
        id,
        status: "accepted",
        acceptedAt: now,
        nextAllowedAt: player.nextAllowedAt,
        runId: this.world.runId,
        levelInstanceId: this.world.levelInstanceId,
        attemptId: this.world.attemptId,
      };
    const r = {
      ...receipt,
      user: name,
      command: p.command,
      parameters: Object.fromEntries(
        allowed[p.command]
          .filter((k) => p[k] !== undefined)
          .map((k) => [k, p[k]]),
      ),
      sequence: ++this.sequence,
      actualDistance: 0,
    };
    this.results.set(id, r);
    this.feed.push(r);
    const action = {
      owner,
      r,
      p,
      attemptId: this.world.attemptId,
      levelInstanceId: this.world.levelInstanceId,
    };
    (drive ? this.queue : this.instant).push(action);
    if (retryKey)
      this.retries.set(retryKey, { fingerprint, receipt, acceptedAt: now });
    this.onEvent({ type: "accepted", command: r });
    return receipt;
  }
  outcome(a, status, reason) {
    a.r.status = status;
    if (reason) a.r.reason = reason;
    this.onEvent({ type: "result", command: a.r });
  }
  cancelPendingOwners(owners) {
    for (const list of [this.queue, this.instant])
      for (const a of list)
        if (owners.has(a.owner) && a.r.status === "accepted")
          this.outcome(a, "cancelled", "mobile_session_revoked");
    this.queue = this.queue.filter((a) => a.r.status === "accepted");
    this.instant = this.instant.filter((a) => a.r.status === "accepted");
  }
  cancel(reason, before = Infinity) {
    if (this.active && this.active.r.sequence < before) {
      this.outcome(this.active, "cancelled", reason);
      this.active = null;
    }
    for (const list of [this.queue, this.instant])
      for (const a of list)
        if (a.r.status === "accepted" && a.r.sequence < before)
          this.outcome(a, "cancelled", reason);
    this.queue = this.queue.filter((a) => a.r.status === "accepted");
    this.instant = this.instant.filter((a) => a.r.status === "accepted");
  }
  transition(phase) {
    this.cancel(phase.toLowerCase());
    this.world.phase = phase;
    this.world.phaseSince = this.now();
    this.persist();
    this.onEvent({ type: "lifecycle", phase });
  }
  nextLevel(earned = false) {
    this.cancel("level_changed");
    this.world.level++;
    this.endGoose();
    this.world.goose.honks = 0;
    if (this.world.goose.bandStart !== gooseBand(this.world.level)) {
      this.world.goose.bandStart = gooseBand(this.world.level);
      this.world.goose.used = false;
    }
    this.world.lights = false;
    this.world.battery = freshBattery(this.world.level);
    if (earned) this.world.completions++;
    this.world.course = generateCourse(this.world.seed, this.world.level);
    this.world.levelInstanceId = randomUUID();
    this.respawn();
    this.persist();
  }
  step(dt = 1 / 60) {
    if (!this.ready) return;
    this.cleanup();
    // Stops take priority over all earlier unfinished work, including effects not yet applied.
    for (const a of [...this.instant])
      if (a.p.command === "stop" && a.r.status === "accepted") {
        this.cancel("player_stop", a.r.sequence);
        if (this.world.goose.stage !== "idle") {
          this.endGoose();
          this.persist();
        }
        this.outcome(a, "completed");
      }
    for (const a of this.instant) {
      if (a.r.status !== "accepted") continue;
      if (a.attemptId !== this.world.attemptId) {
        this.outcome(a, "cancelled", "attempt_changed");
        continue;
      }
      if (a.p.command === "lights") {
        this.world.lights = a.p.enabled ?? !this.world.lights;
        this.persist();
        this.outcome(a, "completed");
      }
      if (a.p.command === "honk") {
        if (this.now() - this.lastHorn < 1000)
          this.outcome(a, "suppressed", "shared_horn_cooldown");
        else {
          this.lastHorn = this.now();
          if (!this.world.goose.used) {
            this.world.goose.honks++;
            if (this.world.goose.honks >= 20) this.summonGoose();
            else this.persist();
          }
          this.outcome(a, "completed");
          this.onEvent({
            type: "honk",
            id: a.r.id,
            at: this.now(),
            durationMs: a.p.durationMs ?? 300,
          });
        }
      }
    }
    this.instant = [];
    const battery = this.world.battery;
    if (
      battery.started &&
      this.world.goose.stage === "idle" &&
      ["ACTIVE", "FALLING"].includes(this.world.phase)
    ) {
      battery.remainingMs = Math.max(
        0,
        battery.remainingMs -
          dt * 1000 * (this.world.lights ? BATTERY.headlightRate : 1),
      );
      if (battery.remainingMs <= 0 && this.world.phase === "ACTIVE")
        this.transition("RECHARGING");
      else if (this.now() - this.lastBatterySave >= 5000) {
        this.persist();
        this.lastBatterySave = this.now();
      }
    }
    if (this.world.phase === "RECHARGING") {
      if (this.now() - this.world.phaseSince >= 2000) {
        this.world.battery = freshBattery(this.world.level);
        this.respawn();
        this.persist();
      }
      return;
    }
    if (this.world.phase === "FALLING") {
      if (this.now() - this.world.phaseSince >= 2000) {
        this.respawn();
        this.persist();
      }
      return;
    }
    if (this.world.phase === "SUCCESS") {
      if (this.now() - this.world.phaseSince >= 3000) this.nextLevel(true);
      return;
    }
    if (this.world.phase !== "ACTIVE") return;
    if (this.world.goose.stage !== "idle") {
      this.stepGoose(dt);
      return;
    }
    if (!this.active) {
      while (this.queue.length) {
        const a = this.queue.shift();
        if (a.attemptId !== this.world.attemptId) {
          this.outcome(a, "cancelled", "attempt_changed");
          continue;
        }
        if (a.p.command.startsWith("steer")) {
          if (a.p.command === "steerCenter") this.world.cart.steering = 0;
          else
            this.world.cart.steering = Math.max(
              -30,
              Math.min(
                30,
                this.world.cart.steering +
                  (a.p.command === "steerLeft" ? -1 : 1) * (a.p.angleDeg ?? 10),
              ),
            );
          this.outcome(a, "completed");
          continue;
        }
        this.active = a;
        a.remaining = a.p.distance ?? 5;
        break;
      }
    }
    if (!this.active) return;
    const a = this.active,
      cart = this.world.cart,
      sign = a.p.command === "reverse" ? -1 : 1,
      initialTime = dt;
    let timeLeft = initialTime;
    while (timeLeft > 1e-10 && a.remaining > 1e-7) {
      const surface = terrainAt(this.world.course, cart);
      const speed =
        20 * (sign < 0 ? surface.reverseMultiplier : surface.forwardMultiplier);
      const d = Math.min(0.1, a.remaining, speed * timeLeft);
      timeLeft -= d / speed;
      const dh =
        ((sign * d) / CART.wheelbase) *
        Math.tan((cart.steering * Math.PI) / 180);
      const next = {
        ...cart,
        x: cart.x + sign * d * Math.cos(cart.heading + dh / 2),
        z: cart.z + sign * d * Math.sin(cart.heading + dh / 2),
        heading: cart.heading + dh,
      };
      if (blocked(this.world.course, next)) {
        this.outcome(a, "blocked", "obstacle");
        this.active = null;
        return;
      }
      const prev = { ...cart };
      Object.assign(cart, next);
      if (!this.world.battery.started) {
        this.world.battery.started = true;
        this.persist();
        this.lastBatterySave = this.now();
      }
      cart.wheelTravel += sign * d;
      a.r.actualDistance += d;
      a.remaining -= d;
      if (!supported(this.world.course, cart)) {
        this.world.falls++;
        this.transition("FALLING");
        return;
      }
      if (crossedFinish(this.world.course, prev, cart)) {
        this.outcome(a, "completed", "finish");
        this.active = null;
        this.transition("SUCCESS");
        return;
      }
    }
    if (a.remaining < 1e-7) {
      this.outcome(a, "completed");
      this.active = null;
    }
  }
  admin(action, seed) {
    this.ensureReady();
    if (
      ![
        "stop",
        "pause",
        "resume",
        "restart",
        "skip",
        "newRun",
        "resetGoose",
      ].includes(action)
    )
      fail(400, "INVALID_ACTION", "Unknown administrator action.");
    if (
      ["FALLING", "SUCCESS", "RECHARGING"].includes(this.world.phase) &&
      ["pause", "resume", "restart", "skip", "resetGoose"].includes(action)
    )
      fail(
        409,
        "TRANSITION_IN_PROGRESS",
        "Wait for the current fall/success transition.",
      );
    if (action === "stop") {
      this.cancel("admin_stop");
      this.endGoose();
    }
    if (action === "pause") {
      if (this.world.phase !== "ACTIVE")
        fail(409, "INVALID_PHASE", "Only an active game can pause.");
      this.cancel("admin_pause");
      this.world.phase = "PAUSED";
      if (this.world.goose.stage !== "idle")
        this.world.goose.pausedAt = this.now();
    }
    if (action === "resume") {
      if (this.world.phase !== "PAUSED")
        fail(409, "INVALID_PHASE", "Game is not paused.");
      this.world.phase = "ACTIVE";
      if (this.world.goose.pausedAt !== undefined) {
        this.world.goose.since += this.now() - this.world.goose.pausedAt;
        delete this.world.goose.pausedAt;
      }
    }
    if (action === "restart") {
      this.cancel("admin_restart");
      this.endGoose();
      this.respawn();
    }
    if (action === "skip") this.nextLevel(false);
    if (action === "resetGoose") {
      if (this.world.goose.stage !== "idle")
        fail(
          409,
          "GOOSE_ACTIVE",
          "Stop the active goose rescue before resetting its availability.",
        );
      this.world.goose = {
        used: false,
        honks: 0,
        stage: "idle",
        bandStart: gooseBand(this.world.level),
      };
    }
    if (action === "newRun") {
      if (seed !== undefined && (typeof seed !== "string" || seed.length > 128))
        fail(
          400,
          "INVALID_SEED",
          "Seed must be a string of at most 128 characters.",
        );
      this.cancel("new_run");
      this.endGoose();
      this.world = this.fresh(seed || randomUUID());
      this.respawn();
      this.persist(null, true);
      this.players.clear();
      this.feed = [];
      this.lastHorn = -Infinity;
    }
    this.persist();
    return this.state();
  }
  endGoose() {
    this.world.goose.stage = "idle";
    delete this.world.goose.pausedAt;
    this.goosePath = [];
    this.goosePlanner = null;
  }
  summonGoose() {
    this.cancel("goose_rescue");
    Object.assign(this.world.goose, {
      used: true,
      stage: "walking",
      since: this.now(),
    });
    this.goosePlanner = gooseRoute(this.world.course, this.world.cart);
    this.persist();
  }
  stepGoose(dt) {
    const goose = this.world.goose;
    if (this.goosePlanner) {
      const result = this.goosePlanner.next();
      if (result.done) {
        this.goosePath = result.value;
        this.goosePlanner = null;
        if (!this.goosePath.length) {
          this.endGoose();
          goose.used = false;
          goose.honks = 19;
          goose.lastRefund = { at: this.now(), reason: "unrouteable_before_driving" };
          this.onEvent({type:"gooseRefund", at:this.now(), reason:"unrouteable_before_driving"});
          this.persist();
          return;
        }
      }
    }
    if (
      goose.stage === "walking" &&
      this.now() - goose.since >= GOOSE_TIMING.walkMs
    ) {
      goose.stage = "boarding";
      goose.since = this.now();
    }
    if (
      goose.stage === "boarding" &&
      !this.goosePlanner &&
      this.now() - goose.since >= GOOSE_TIMING.boardMs
    ) {
      goose.stage = "driving";
      this.gooseDistance = 0;
    }
    if (goose.stage !== "driving") return;
    const surface = terrainAt(this.world.course, this.world.cart);
    const reverse = (this.goosePath[0]?.travel ?? 1) < 0;
    this.gooseDistance +=
      dt *
      12 *
      (reverse ? surface.reverseMultiplier : surface.forwardMultiplier);
    while (this.gooseDistance >= 0.5 && this.goosePath.length) {
      this.gooseDistance -= 0.5;
      const next = this.goosePath.shift(),
        prev = { ...this.world.cart };
      if (
        blocked(this.world.course, next) ||
        !supported(this.world.course, next)
      ) {
        this.endGoose();
        this.persist();
        return;
      }
      Object.assign(this.world.cart, next, {
        wheelTravel: prev.wheelTravel + next.travel,
      });
      if (crossedFinish(this.world.course, prev, next)) {
        this.store.saveSetting("gooseAchievement", true);
        this.gooseAchievement = true;
        this.endGoose();
        this.transition("SUCCESS");
        return;
      }
    }
  }
  state() {
    this.cleanup();
    return {
      ...this.world,
      gooseAchievement: this.gooseAchievement,
      goose: {
        ...this.world.goose,
        bandEnd: this.world.goose.bandStart + 9,
        available: !this.world.goose.used,
        requiredHonks: 20,
      },
      terrain: terrainAt(this.world.course, this.world.cart),
      battery: {
        ...this.world.battery,
        capacityMs: batteryCapacity(this.world.level),
        remainingSeconds: Math.ceil(
          Math.max(
            0,
            this.world.battery.remainingMs /
              1000 /
              (this.world.lights ? BATTERY.headlightRate : 1) -
              1e-8,
          ),
        ),
        running:
          this.world.battery.started &&
          ["ACTIVE", "FALLING"].includes(this.world.phase),
      },
      serverTime: this.now(),
      queueDepth: this.queue.length,
      activeCommandId: this.active?.r.id ?? null,
      feed: this.feed,
    };
  }
  settings() {
    return {
      battery: {
        capacitySeconds: batteryCapacity(this.world.level) / 1000,
        headlightsSeconds: batteryCapacity(this.world.level) / 1250,
        minimumSeconds: 300,
      },
      useUserGuid: this.config.useUserGuid,
      userCommandCooldownSeconds: this.config.cooldownMs / 1000,
      moveDistance: { default: 5, min: 1, max: 20 },
      speed: 20,
      terrain: { sandForwardMultiplier: 0.25, sandReverseMultiplier: 0.5 },
      goose: { bandSize: 10, requiredHonks: 20 },
      steering: { default: 10, min: 1, max: 10, clamp: 30 },
      honkDurationMs: { default: 300, min: 100, max: 1000 },
      queueCapacity: 5,
      feedLifetimeMs: 30000,
      retryCacheMs: 600000,
      ...controlSettings(this.policy),
    };
  }
  playerList() {
    const prefix = this.config.useUserGuid ? "guid:" : "name:";
    return [...this.players.values()]
      .filter((p) => p.key.startsWith(prefix))
      .map((p) => ({
        ...p,
        retryAfterMs: Math.max(0, p.nextAllowedAt - this.now()),
      }));
  }
}
