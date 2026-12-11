import {craneRecordKey,CRANE_RECORD_PROFILE} from "./crane-records.mjs";
import * as C from "cannon-es";
import { randomUUID } from "node:crypto";
import { ApiError } from "./game.mjs";
export const CRANE_COMMANDS = [
  "moveLeft",
  "moveRight",
  "moveTowardShip",
  "moveTowardDock",
  "raise",
  "lower",
  "rotateLeft",
  "rotateRight",
  "grab",
  "release",
  "stop",
  "honk",
  "lights",
];
export const CRANE_DEFAULTS = {
  target: 10,
  minutes: 8,
  automatic: false,
  horizontal: 5,
  hoist: 2,
  yaw: 15,
  horizontalLocked: false,
  hoistLocked: false,
  yawLocked: false,
  revision: 1,
};
export const CRANE_RANGES = {
  horizontal: [1, 10],
  hoist: [1, 5],
  yaw: [1, 90],
  target: [1, 20],
  minutes: [2, 20],
};
const fail = (code, message, status = 409, extra = {}) => {
  throw new ApiError(status, code, message, extra);
};
const copy = (x) => JSON.parse(JSON.stringify(x));
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const uuid = () => randomUUID();
export function craneRules(input = {}, server = CRANE_DEFAULTS) {
  if (
    !input ||
    typeof input !== "object" ||
    Array.isArray(input) ||
    Object.keys(input).some((k) => !Object.keys(CRANE_DEFAULTS).includes(k))
  )
    fail("INVALID_RULES", "Supply documented Crane rules.", 400);
  const r = { ...server, ...input };
  for (const [k, [a, b]] of Object.entries(CRANE_RANGES))
    if (
      !Number.isFinite(r[k]) ||
      r[k] < a ||
      r[k] > b ||
      (["target", "minutes"].includes(k) && !Number.isInteger(r[k]))
    )
      fail("INVALID_RULES", `${k} must be from ${a} through ${b}.`, 400);
  for (const k of ["automatic", "horizontalLocked", "hoistLocked", "yawLocked"])
    if (typeof r[k] !== "boolean")
      fail("INVALID_RULES", `${k} must be boolean.`, 400);
  for (const k of ["horizontal", "hoist", "yaw"])
    if (server[k + "Locked"]) {
      if (
        (input[k] !== undefined && input[k] !== server[k]) ||
        input[k + "Locked"] === false
      )
        fail("CONTROL_VALUE_LOCKED", `${k} is locked by server admin.`);
      r[k] = server[k];
      r[k + "Locked"] = true;
    }
  return r;
}
export function craneParameters(p, r) {
  const k = p.command.startsWith("rotate")
    ? "yaw"
    : ["raise", "lower"].includes(p.command)
      ? "hoist"
      : p.command.startsWith("move")
        ? "horizontal"
        : null;
  if (!k) return { ...p };
  const f = k === "yaw" ? "angleDeg" : "distance",
    v = p[f] ?? r[k],
    [min, max] = CRANE_RANGES[k];
  if (!Number.isFinite(v) || v < min || v > max)
    fail("INVALID_PARAMETER", `${f} must be from ${min} through ${max}.`, 400);
  if (r[k + "Locked"] && v !== r[k])
    fail("CONTROL_VALUE_LOCKED", `${k} is fixed at ${r[k]}.`, 409, {
      effectiveValue: r[k],
    });
  return { ...p, [f]: v };
}
export function validShip(job, rules) {
  const lattice = (v) =>
    Math.abs(v / rules.horizontal - Math.round(v / rules.horizontal)) < 1e-7;
  if (
    job.manifest.length < 1 ||
    job.manifest.length > 20 ||
    job.reference.length !== job.manifest.length
  )
    return false;
  for (const p of job.reference)
    if (
      !lattice(p.x - job.pads[0].x) ||
      !lattice(p.z - job.pads[0].z) ||
      p.x - 4 < job.deck.minX ||
      p.x + 4 > job.deck.maxX ||
      p.z - 1.5 < job.deck.minZ ||
      p.z + 1.5 > job.deck.maxZ
    )
      return false;
  for (let i = 0; i < job.reference.length; i++)
    for (let j = 0; j < i; j++) {
      const a = job.reference[i],
        b = job.reference[j];
      if (Math.abs(a.x - b.x) < 10 && Math.abs(a.z - b.z) < 5) return false;
    }
  return (
    3 + Math.ceil(4 / rules.hoist) * rules.hoist <= 19 &&
    job.pads.every((p) => p.z - 4 >= job.dock.minZ && p.z + 4 <= job.dock.maxZ)
  );
}
export function generateShip(seed, index, rules, { fallback = false } = {}) {
  let h = 2166136261;
  for (const c of String(seed))
    h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  const rand = () => {
    h = (Math.imul(h, 1664525) + 1013904223) >>> 0;
    return h / 4294967296;
  };
  const n = rules.automatic ? 8 + (index % 5) : rules.target,
    step = rules.horizontal;
  const variation = () =>
    index === 1 || fallback ? 0 : Math.floor(rand() * 5);
  // Reference centers lie on the actual control lattice, including exact locks.
  const stride =
      Math.ceil((fallback ? 12 : 9 + Math.min(4, index) + variation()) / step) *
      step,
    depth =
      Math.ceil(
        (fallback ? 8 : 5 + Math.min(3, index - 1) + variation()) / step,
      ) * step;
  const xs = Array.from({ length: 5 }, (_, i) => (i - 2) * stride),
    zs = Array.from({ length: 4 }, (_, i) => -depth * (i + 1));
  const manifest = Array.from({ length: n }, (_, i) => ({
    id: `job-${i + 1}`,
    size:
      i > 1 && rand() < Math.min(0.6, 0.15 + index * 0.04) ? "long" : "short",
  }));
  const transfer =
    Math.ceil((20 + Math.min(10, index - 1)) / step) * step +
    variation() * step;
  const pads = [
    { x: xs[0], z: transfer },
    { x: xs[1], z: transfer },
  ];
  const job = {
    seed,
    index,
    dark: index % 4 === 0,
    deck: { minX: xs[0] - 8, maxX: xs[4] + 8, minZ: zs[3] - depth, maxZ: 0 },
    dock: { minX: xs[0] - 8, maxX: xs[4] + 8, minZ: 12, maxZ: pads[0].z + 8 },
    pads,
    manifest,
    reference: manifest.map((j, i) => ({
      jobId: j.id,
      x: xs[i % 5],
      z: zs[Math.floor(i / 5)],
      yaw: 0,
    })),
    initialYaw:
      index === 1
        ? 0
        : (Math.floor(90 / rules.yaw) * rules.yaw * Math.PI) / 180,
  };
  if (!validShip(job, rules)) {
    if (!fallback) return generateShip(seed, index, rules, { fallback: true });
    fail(
      "INVALID_JOB",
      "No feasible Crane template for the effective controls.",
      503,
    );
  }
  return job;
}
export class Crane {
  constructor({
    saved,
    policy = CRANE_DEFAULTS,
    now = () => Date.now(),
    persist = () => {},
    recordContext = () => ({cooldownMs:5000}),
  } = {}) {
    this.now = now;
    this.recordContext=recordContext;
    this.save = persist;
    this.policy = { ...CRANE_DEFAULTS, ...policy };
    this.events = [];
    this.eventSeq = 0;
    this.queue = [];
    this.active = null;
    this.epoch = uuid();
    this.checkpoint = 0;
    if (saved) {
      this.w = copy(saved);
      this.w.runInfo ??= {profile:CRANE_RECORD_PROFILE,kind:'legacy',cooldownMs:null};
      this.validateSnapshot();
      this.w.attemptId = uuid();
      if (["LOADING", "COUNTDOWN", "PAUSED"].includes(this.w.phase)) {
        this.w.pausedPhase =
          this.w.phase === "PAUSED" ? this.w.pausedPhase : this.w.phase;
        this.w.phase = "PAUSED";
        if (this.w.pausedPhase === "COUNTDOWN") this.w.countdownMs = 3000;
        this.w.pauseAuthority ??= "recovery";
      }
    } else this.fresh("harbor-1", 1, this.policy);
    this.install();
  }
  validateSnapshot() {
    const w = this.w;
    let valid = false;
    try {
      const manifest = w.job.manifest,
        ids = new Map(manifest.map((j) => [j.id, j.size]));
      const obligations = [
        ...w.cargo.map((c) => c.jobId),
        ...w.pending.map((p) => p.jobId),
      ];
      const vector = (v, n) =>
        Array.isArray(v) && v.length === n && v.every(Number.isFinite);
      valid =
        w.schema === 1 &&
        manifest.length >= 1 &&
        manifest.length <= 20 &&
        ids.size === manifest.length &&
        [...ids.values()].every((s) => ["short", "long"].includes(s)) &&
        [
          "LOBBY",
          "COUNTDOWN",
          "LOADING",
          "PAUSED",
          "SUCCESS",
          "TIMEOUT",
          "ABORTED",
        ].includes(w.phase) &&
        obligations.length === manifest.length &&
        new Set(obligations).size === manifest.length &&
        obligations.every((id) => ids.has(id)) &&
        new Set(w.cargo.map((c) => c.id)).size === w.cargo.length &&
        w.cargo.every(
          (c) =>
            typeof c.id === "string" &&
            c.id &&
            ids.get(c.jobId) === c.size &&
            vector(c.position, 3) &&
            vector(c.velocity, 3) &&
            vector(c.quaternion, 4) &&
            vector(c.angularVelocity, 3) &&
            Math.abs(Math.hypot(...c.quaternion) - 1) < 0.05 &&
            Number.isFinite(c.stableMs) &&
            c.stableMs >= 0,
        ) &&
        w.pending.every((p) => Number.isFinite(p.readyAt) && p.readyAt >= 0) &&
        (!w.holding || w.cargo.some((c) => c.id === w.holding)) &&
        ["x", "y", "z", "yaw"].every((k) => Number.isFinite(w.crane[k])) &&
        w.crane.y >= 3 &&
        w.crane.y <= 19 &&
        Number.isFinite(w.remainingMs) &&
        w.remainingMs >= 0 &&
        Number.isFinite(w.elapsedMs) &&
        w.elapsedMs >= 0 &&
        Number.isFinite(w.countdownMs) &&
        w.countdownMs >= 0 &&
        validShip(w.job, craneRules({}, w.rules));
    } catch {
      valid = false;
    }
    if (!valid)
      fail(
        "INVALID_CRANE_SAVE",
        "Crane snapshot is invalid; retain data and explicitly restart the round.",
        503,
      );
  }
  fresh(seed, index, rules) {
    this.lastContact = -Infinity;
    this.lastHonk = -Infinity;
    this.waitingForPad = false;
    const job = generateShip(seed, index, rules);
    this.w = {
      schema: 1,
      roundId: uuid(),
      attemptId: uuid(),
      phase: "LOBBY",
      job,
      rules: copy(rules),
      setupRules: copy(rules),
      remainingMs: rules.minutes * 60000,
      countdownMs: 3000,
      crane: { x: job.pads[0].x, y: 3, z: job.pads[0].z, yaw: 0 },
      cargo: [],
      pending: job.manifest.map((j) => ({ jobId: j.id, readyAt: 0 })),
      elapsedMs: 0,
      holding: null,
      lost: 0,
      lights: true,
      result: null,
      pauseAuthority: null,
    };
  }
  install() {
    this.constraint=null; // A new scene must never retain the prior round's attachment.
    this.physics = new C.World({
      gravity: new C.Vec3(0, -12, 0),
      allowSleep: true,
    });
    this.physics.solver.iterations = 15;
    // Viscous drag arrests resting cargo without Coulomb stiction making a
    // counted load an effectively immovable wall. Contact remains fully dynamic.
    this.physics.defaultContactMaterial.friction = 0;
    this.physics.defaultContactMaterial.restitution = 0.03;
    this.bodies = new Map();
    this.staticBodies = [];
    for (const rect of [this.w.job.deck, this.w.job.dock]) {
      const b = new C.Body({
        mass: 0,
        shape: new C.Box(
          new C.Vec3(
            (rect.maxX - rect.minX) / 2,
            2,
            (rect.maxZ - rect.minZ) / 2,
          ),
        ),
        position: new C.Vec3(
          (rect.minX + rect.maxX) / 2,
          -2,
          (rect.minZ + rect.maxZ) / 2,
        ),
      });
      this.physics.addBody(b);
      this.staticBodies.push(b);
    }
    this.anchor = new C.Body({
      mass: 0,
      type: C.Body.KINEMATIC,
      position: new C.Vec3(this.w.crane.x, 24, this.w.crane.z),
    });
    this.physics.addBody(this.anchor);
    for (const c of this.w.cargo) this.addBody(c);
    if (this.w.holding) this.attach(this.bodies.get(this.w.holding));
    this.supply();
    for (const b of this.bodies.values()) {
      if (b.cargo.id === this.w.holding || !this.support(b))
        b.cargo.stableMs = 0;
      b.cargo.loaded = b.cargo.stableMs >= 1000;
    }
    this.sync();
  }
  dimensions(size) {
    return [size === "long" ? 8 : 4, 2, 3];
  }
  addBody(c) {
    const d = this.dimensions(c.size),
      b = new C.Body({
        mass: c.size === "long" ? 2 : 1,
        shape: new C.Box(new C.Vec3(...d.map((v) => v / 2))),
        linearDamping: 0.65,
        angularDamping: 0.65,
        allowSleep: false,
        sleepSpeedLimit: 0.08,
        sleepTimeLimit: 1,
      });
    b.position.set(...c.position);
    b.quaternion.set(...c.quaternion);
    b.velocity.set(...c.velocity);
    b.angularVelocity.set(...c.angularVelocity);
    b.cargo = c;
    b.addEventListener("collide", (e) => {
      if (
        Math.abs(e.contact.getImpactVelocityAlongNormal()) > 1 &&
        this.w.elapsedMs - (this.lastContact ?? -1000) > 180
      ) {
        this.lastContact = this.w.elapsedMs;
        const position=e.contact.bi.position.vadd(e.contact.ri);
        this.event("contact",{position:position.toArray(),strength:Math.min(12,Math.abs(e.contact.getImpactVelocityAlongNormal())),simAt:this.w.elapsedMs});
      }
    });
    this.physics.addBody(b);
    this.bodies.set(c.id, b);
    return b;
  }
  attach(b) {
    if (!b) return;
    if (
      this.w.holding !== b.cargo.id ||
      !Number.isFinite(this.w.holdingYawOffset)
    ) {
      const axis = b.quaternion.vmult(new C.Vec3(1, 0, 0)),
        yaw = Math.atan2(-axis.z, axis.x);
      this.w.holdingYawOffset =
        Math.round((yaw - this.w.crane.yaw) / Math.PI) * Math.PI;
    }
    const length = 24 - this.w.crane.y + 2;
    this.constraint = new C.DistanceConstraint(this.anchor, b, length, 150);
    this.physics.addConstraint(this.constraint);
    b.wakeUp();
    this.w.holding = b.cargo.id;
    b.cargo.stableMs = 0;
  }
  detach() {
    if (this.constraint) this.physics.removeConstraint(this.constraint);
    this.constraint = null;
    this.w.holding = null;
    this.w.holdingYawOffset = null;
  }
  event(type, extra = {}) {
    this.events.push({
      id: `${this.epoch}:${++this.eventSeq}`,
      type,
      at: this.now(),
      roundId: this.w.roundId,
      ...extra,
    });
    if (this.events.length > 64) this.events.shift();
  }
  snapshot() {
    this.sync();
    return copy(this.w);
  }
  persist() {
    const committed=this.save(this.snapshot());
    if(committed && this.w.result && committed.id===this.w.result.id)this.w.result=copy(committed);
    this.checkpoint = 0;
  }
  sync() {
    for (const b of this.bodies.values())
      Object.assign(b.cargo, {
        position: b.position.toArray(),
        quaternion: b.quaternion.toArray(),
        velocity: b.velocity.toArray(),
        angularVelocity: b.angularVelocity.toArray(),
      });
  }
  corners(b) {
    const [x, y, z] = this.dimensions(b.cargo.size).map((v) => v / 2),
      out = [];
    for (const a of [-x, x])
      for (const v of [-y, y])
        for (const c of [-z, z])
          out.push(b.pointToWorldFrame(new C.Vec3(a, v, c)));
    return out;
  }
  support(b, seen = new Set()) {
    if (seen.has(b.id)) return false;
    seen.add(b.id);
    const corners = this.corners(b),
      bottom = Math.min(...corners.map((p) => p.y)),
      deck = this.w.job.deck;
    if (
      bottom < -0.12 ||
      corners.some(
        (p) =>
          p.x < deck.minX + 0.1 ||
          p.x > deck.maxX - 0.1 ||
          p.z < deck.minZ + 0.1 ||
          p.z > deck.maxZ - 0.1,
      )
    )
      return false;
    if (bottom < 0.12) return true;
    for (const other of this.bodies.values()) {
      if (
        other === b ||
        other.cargo.id === this.w.holding ||
        other.position.y >= b.position.y - 0.5 ||
        other.velocity.length() > 0.22 ||
        other.angularVelocity.length() > 0.18 ||
        other.quaternion.vmult(new C.Vec3(0, 1, 0)).y < 0.92
      )
        continue;
      const [ox, oy, oz] = this.dimensions(other.cargo.size).map((v) => v / 2),
        low = corners.filter((p) => p.y < bottom + 0.15);
      if (
        low.length >= 4 &&
        low.every((p) => {
          const local = other.pointToLocalFrame(p);
          return (
            Math.abs(local.x) <= ox + 0.03 &&
            Math.abs(local.z) <= oz + 0.03 &&
            Math.abs(local.y - oy) < 0.15
          );
        }) &&
        this.support(other, new Set(seen))
      )
        return true;
    }
    return false;
  }
  aligned(b) {
    const up = b.quaternion.vmult(new C.Vec3(0, 1, 0));
    if (up.y < 0.8) return true; // Exposed-face recovery of tipped/inverted loads.
    const axis = b.quaternion.vmult(new C.Vec3(1, 0, 0)),
      yaw = Math.atan2(-axis.z, axis.x),
      delta = yaw - this.w.crane.yaw;
    const tolerance =
      (Math.max(15, this.w.rules.yawLocked ? this.w.rules.yaw / 2 + 5 : 15) *
        Math.PI) /
      180;
    return (
      Math.abs(Math.atan2(Math.sin(2 * delta), Math.cos(2 * delta)) / 2) <=
      tolerance + 1e-6
    );
  }
  candidate() {
    if (this.w.holding) return null;
    const h = this.w.crane;
    return (
      [...this.bodies.values()]
        .filter((b) => {
          const top = Math.max(...this.corners(b).map((p) => p.y));
          return (
            Math.hypot(b.position.x - h.x, b.position.z - h.z) <= 1.8 &&
            Math.abs(h.y - (top + 1)) <= 1.4 &&
            b.velocity.length() < 2 &&
            this.aligned(b) && this.exposed(b)
          );
        })
        .sort(
          (a, b) =>
            a.position.distanceTo(new C.Vec3(h.x, h.y, h.z)) -
              b.position.distanceTo(new C.Vec3(h.x, h.y, h.z)) ||
            a.cargo.id.localeCompare(b.cargo.id),
        )[0]?.cargo.id ?? null
    );
  }
  pickupReadiness() {
    if (this.w.holding) return { holding: true, ready: false };
    const h=this.w.crane, eligible=this.candidate();
    const bodies=[...this.bodies.values()].sort((a,b)=>Math.hypot(a.position.x-h.x,a.position.z-h.z)-Math.hypot(b.position.x-h.x,b.position.z-h.z)||a.cargo.id.localeCompare(b.cargo.id));
    const b=(eligible && this.bodies.get(eligible)) || bodies[0];
    if(!b)return {ready:false,targetId:null};
    const top=Math.max(...this.corners(b).map(p=>p.y)), distance=Math.hypot(b.position.x-h.x,b.position.z-h.z), offset=h.y-(top+1);
    const axis=b.quaternion.vmult(new C.Vec3(1,0,0)),delta=Math.atan2(-axis.z,axis.x)-h.yaw;
    const yawOffset=Math.abs(Math.atan2(Math.sin(2*delta),Math.cos(2*delta))/2)*180/Math.PI;
    return {targetId:b.cargo.id,ready:b.cargo.id===eligible,
      horizontal:{ok:distance<=1.8,distance,limit:1.8},height:{ok:Math.abs(offset)<=1.4,offset,limit:1.4},
      yaw:{ok:this.aligned(b),offsetDeg:yawOffset,limitDeg:Math.max(15,this.w.rules.yawLocked?this.w.rules.yaw/2+5:15),recovery:b.quaternion.vmult(new C.Vec3(0,1,0)).y<.8},
      clear:{ok:this.exposed(b)},motion:{ok:b.velocity.length()<2}};
  }
  exposed(b) {
    const h = this.w.crane,
      result = new C.RaycastResult();
    this.physics.raycastClosest(
      new C.Vec3(h.x, h.y, h.z),
      new C.Vec3(b.position.x, b.position.y, b.position.z),
      {},
      result,
    );
    return !result.hasHit || result.body === b;
  }
  supply() {
    let changed = false;
    for (const pad of this.w.job.pads) {
      const pending = this.w.pending.find((p) => p.readyAt <= this.w.elapsedMs);
      if (!pending) break;
      // Conservative clear spawn volume; never shove a body to make space.
      if (
        [...this.bodies.values()].some((b) => {
          b.updateAABB();
          const a = b.aabb;
          return (
            a.lowerBound.x < pad.x + 5 &&
            a.upperBound.x > pad.x - 5 &&
            a.lowerBound.z < pad.z + 5 &&
            a.upperBound.z > pad.z - 5 &&
            a.lowerBound.y < 4 &&
            a.upperBound.y > 0
          );
        })
      )
        continue;
      const job = this.w.job.manifest.find((j) => j.id === pending.jobId),
        c = {
          id: uuid(),
          jobId: job.id,
          size: job.size,
          position: [pad.x, 1.02, pad.z],
          quaternion: [
            0,
            Math.sin(this.w.job.initialYaw / 2),
            0,
            Math.cos(this.w.job.initialYaw / 2),
          ],
          velocity: [0, 0, 0],
          angularVelocity: [0, 0, 0],
          stableMs: 0,
          loaded: false,
        };
      this.w.pending.splice(this.w.pending.indexOf(pending), 1);
      this.w.cargo.push(c);
      this.addBody(c);
      this.event("supply");
      changed = true;
    }
    this.waitingForPad =
      this.w.pending.some((p) => p.readyAt <= this.w.elapsedMs) && !changed;
    return changed;
  }
  context() {
    return {
      expectedMode: "crane",
      expectedModeEpoch: this.epoch,
      expectedRoundId: this.w.roundId,
      expectedAttemptId: this.w.attemptId,
    };
  }
  assertContext(body) {
    if (Object.entries(this.context()).some(([k, v]) => body[k] !== v))
      fail("STALE_CONTEXT", "Refresh Crane mode, epoch, round and attempt.");
  }
  state({ geometry = true } = {}) {
    this.sync();
    const w = this.w;
    return {
      mode: "crane",
      schemaVersion: 3,
      modeEpoch: this.epoch,
      ...this.context(),
      phase: w.phase,
      roundId: w.roundId,
      attemptId: w.attemptId,
      serverTime: this.now(),
      crane: {
        ...w.crane,
        holding: w.holding,
        loadObstructed:
          !!w.holding &&
          this.bodies.get(w.holding).quaternion.vmult(new C.Vec3(0, 1, 0)).y <
            0.92 &&
          this.physics.contacts.some(
            (c) =>
              c.bi === this.bodies.get(w.holding) ||
              c.bj === this.bodies.get(w.holding),
          ),
        holdingJobId: w.cargo.find((c) => c.id === w.holding)?.jobId ?? null,
        candidate: this.candidate(),
        moving: !!this.active,
        activeCommand: this.active?.p.command ?? null,
        queueDepth: this.queue.length,
        readiness: this.pickupReadiness(),
        work: {active:this.active?{user:this.active.name??'Crew',command:this.active.p.command}:null,
          queued:this.queue.slice(0,5).map(a=>({user:a.name??'Crew',command:a.p.command}))},
      },
      job: geometry ? copy(w.job) : { index: w.job.index, dark: w.job.dark },
      cargo: geometry ? copy(w.cargo) : undefined,
      pendingSupply: geometry
        ? w.pending.map((p) => ({
            jobId: p.jobId,
            remainingDelayMs: Math.max(0, p.readyAt - w.elapsedMs),
          }))
        : undefined,
      pendingCount: w.pending.length,
      waitingForPad: !!this.waitingForPad,
      activeElapsedMs: w.elapsedMs,
      practice: !!w.practice,
      runKind:w.runInfo?.kind??(w.practice?"practice":"legacy"),
      holdMs: !w.holding && w.cargo.length===w.job.manifest.length ? Math.min(2000,...w.cargo.map(c=>c.stableMs??0)) : 0,
      target: w.job.manifest.length,
      loaded: w.cargo.filter((c) => c.loaded).length,
      settling: w.cargo.filter((c) => c.stableMs > 0 && !c.loaded).length,
      lost: w.lost,
      remainingMs: w.remainingMs,
      countdownMs: w.countdownMs,
      lights: w.lights,
      result: w.result,
      pauseAuthority: w.pauseAuthority,
      rules: w.rules,
      setupRules: w.setupRules,
      events: geometry ? this.events : undefined,
    };
  }
  checkAdmission(p) {
    if (this.w.phase !== "LOADING" || this.w.remainingMs <= 0)
      fail("WORLD_NOT_ACTIVE", "Crane is not loading.");
    if (
      !["stop", "honk", "lights"].includes(p.command) &&
      this.queue.length >= 5
    )
      fail("QUEUE_BUSY", "Five Crane actions are pending.", 429, {
        retryAfterMs: 250,
      });
  }
  enqueue(p, a) {
    if (p.command === "stop") {
      this.cancel("stopped");
      a.finish("completed");
      this.event("stop");
      return;
    }
    if (p.command === "honk" || p.command === "lights") {
      if (p.command === "lights") {
        this.w.lights = p.enabled ?? !this.w.lights;
        this.event("lights");
      } else if (this.w.elapsedMs - (this.lastHonk ?? -2000) >= 1200) {
        this.lastHonk = this.w.elapsedMs;
        this.event("honk", { durationMs: p.durationMs ?? 300 });
      } else {
        a.finish("suppressed");
        return;
      }
      a.finish("completed");
      return;
    }
    this.queue.push({ ...a, p, context: this.context() });
  }
  cancel(reason) {
    for (const a of [this.active, ...this.queue].filter(Boolean))
      a.finish("cancelled", reason);
    this.active = null;
    this.queue = [];
  }
  cancelOwner(owner) {
    this.queue = this.queue.filter((a) => {
      if (a.owner !== owner) return true;
      a.finish("cancelled", "participant_left");
      return false;
    });
  }
  begin() {
    this.active = this.queue.shift();
    const a = this.active;
    if (!a) return;
    if (Object.entries(a.context).some(([k, v]) => this.context()[k] !== v)) {
      a.finish("cancelled", "stale_context");
      this.active = null;
      return;
    }
    const p = a.p,
      h = this.w.crane;
    if (p.command === "grab") {
      const id = this.candidate();
      if (this.w.holding) a.finish("blocked", "already_holding");
      else if (!id) a.finish("blocked", "no_target");
      else {
        this.attach(this.bodies.get(id));
        this.event("grab");
        a.finish("completed");
        this.persist();
      }
      this.active = null;
      return;
    }
    if (p.command === "release") {
      if (!this.w.holding) a.finish("blocked", "no_load");
      else {
        this.detach();
        this.event("release");
        a.finish("completed");
        this.persist();
      }
      this.active = null;
      return;
    }
    const axes = {
      moveLeft: ["x", -1],
      moveRight: ["x", 1],
      moveTowardShip: ["z", -1],
      moveTowardDock: ["z", 1],
      raise: ["y", 1],
      lower: ["y", -1],
      rotateLeft: ["yaw", 1],
      rotateRight: ["yaw", -1],
    };
    const [axis, sign] = axes[p.command];
    a.axis = axis;
    a.start = h[axis];
    a.target =
      h[axis] +
      sign * (axis === "yaw" ? (p.angleDeg * Math.PI) / 180 : p.distance);
    a.speed = axis === "yaw" ? Math.PI / 3 : axis === "y" ? 4 : 10;
    const requestedTarget = a.target;
    if (axis === "x")
      a.target = clamp(
        a.target,
        this.w.job.deck.minX - 2,
        this.w.job.deck.maxX + 2,
      );
    if (axis === "z")
      a.target = clamp(
        a.target,
        this.w.job.deck.minZ - 2,
        this.w.job.dock.maxZ + 2,
      );
    if (axis === "y") a.target = clamp(a.target, 3, 19);
    a.hitLimit = a.target !== requestedTarget;
    a.elapsed = 0;
  }
  step(dt) {
    if (this.w.phase === "LOADING" && this.w.remainingMs <= 0) {
      const full =
        this.w.cargo.length === this.w.job.manifest.length &&
        this.w.cargo.every((c) => c.stableMs >= 2000 && c.loaded);
      this.result(full ? "success" : "timeout");
      return;
    }
    if (!(dt > 0)) return;
    if (!["COUNTDOWN", "LOADING"].includes(this.w.phase)) return;
    if (this.w.phase === "COUNTDOWN") {
      this.w.countdownMs = Math.max(0, this.w.countdownMs - dt * 1000);
      if (this.w.countdownMs === 0) {
        this.w.phase = "LOADING";
        this.persist();
      }
      return;
    }
    dt = Math.min(dt, this.w.remainingMs / 1000);
    const sub = Math.max(1, Math.ceil(dt * 240)),
      s = dt / sub;
    for (let i = 0; i < sub; i++) this.physical(s);
    this.w.remainingMs = Math.max(0, this.w.remainingMs - dt * 1000);
    this.w.elapsedMs += dt * 1000;
    if (this.supply()) this.persist();
    const stable =
      this.w.cargo.length === this.w.job.manifest.length &&
      this.w.cargo.every((c) => c.stableMs >= 2000);
    if (stable) this.result("success");
    else if (this.w.remainingMs <= 0.001) this.result("timeout");
    this.checkpoint += dt;
    if (this.checkpoint >= 2) this.persist();
  }
  physical(dt) {
    if (!this.active && this.queue.length) this.begin();
    const h = this.w.crane,
      a = this.active;
    if (a) {
      const d = a.target - h[a.axis],
        move = clamp(d, -a.speed * dt, a.speed * dt);
      h[a.axis] += move;
      a.elapsed += dt;
      if (Math.abs(d) < 0.002 || a.elapsed > 5) {
        a.finish(
          a.hitLimit ? "blocked" : "completed",
          a.hitLimit ? "mechanical_limit" : undefined,
          {
            actualDistance:
              a.axis === "yaw" ? 0 : Math.abs(h[a.axis] - a.start),
            ...(a.axis === "yaw"
              ? { actualAngleDeg: (Math.abs(h.yaw - a.start) * 180) / Math.PI }
              : {}),
          },
        );
        this.active = null;
      }
    }
    this.anchor.velocity.set(
      (h.x - this.anchor.position.x) / dt,
      0,
      (h.z - this.anchor.position.z) / dt,
    );
    if (this.constraint) {
      this.constraint.distance = 24 - h.y + 2;
      const b = this.bodies.get(this.w.holding);
      b.wakeUp();
      const target = new C.Quaternion();
      target.setFromEuler(0, h.yaw + (this.w.holdingYawOffset ?? 0), 0);
      const inverse = b.quaternion.conjugate(),
        delta = target.mult(inverse);
      const direction = delta.w < 0 ? -1 : 1;
      b.torque.set(
        delta.x * direction * 14 - b.angularVelocity.x * 5,
        (delta.y * direction * 18 - b.angularVelocity.y * 8) * b.inertia.y,
        delta.z * direction * 14 - b.angularVelocity.z * 5,
      );
    }
    this.physics.step(dt);
    this.anchor.position.set(h.x, 24, h.z);
    let changed = false;
    for (const b of [...this.bodies.values()]) {
      if (
        !Number.isFinite(b.position.y) ||
        b.position.y < -4 ||
        Math.abs(b.position.x) > 120 ||
        Math.abs(b.position.z) > 120
      ) {
        if (this.w.holding === b.cargo.id) this.detach();
        this.physics.removeBody(b);
        this.bodies.delete(b.cargo.id);
        this.w.cargo = this.w.cargo.filter((c) => c !== b.cargo);
        this.w.pending.unshift({
          jobId: b.cargo.jobId,
          readyAt: this.w.elapsedMs + 2000,
        });
        this.w.lost++;
        this.event("splash", {
          instanceId: b.cargo.id,
          position: b.position.toArray(),
        });
        changed = true;
        continue;
      }
      const upright = b.quaternion.vmult(new C.Vec3(0, 1, 0)).y > 0.92,
        valid =
          b.cargo.id !== this.w.holding &&
          upright &&
          b.velocity.length() < 0.22 &&
          b.angularVelocity.length() < 0.18 &&
          this.support(b);
      const was = b.cargo.loaded;
      b.cargo.stableMs = valid ? (b.cargo.stableMs ?? 0) + dt * 1000 : 0;
      b.cargo.loaded = b.cargo.stableMs >= 1000;
      if (!was && b.cargo.loaded)
        this.event("settled", { instanceId: b.cargo.id });
      // Numerical safety caps; motor forces and substeps are bounded separately.
      if (b.velocity.length() > 30)
        b.velocity.scale(30 / b.velocity.length(), b.velocity);
      if (b.angularVelocity.length() > 8)
        b.angularVelocity.scale(
          8 / b.angularVelocity.length(),
          b.angularVelocity,
        );
    }
    if (changed) this.persist();
  }
  result(kind) {
    if(this.w.result)return this.w.result;
    this.cancel("round_result");
    this.w.phase = kind.toUpperCase();
    this.w.result = {
      id: uuid(),
      kind,
      elapsedMs:this.w.elapsedMs,
      remainingMs: this.w.remainingMs,
      lost: this.w.lost,
      loaded: this.w.cargo.filter((c) => c.loaded).length,
      target: this.w.job.manifest.length,
    };
    this.persist();
    this.event(kind === "success" ? "win" : "draw");
  }
  configure(input) {
    if (!["LOBBY", "SUCCESS", "TIMEOUT", "ABORTED"].includes(this.w.phase))
      fail("ROUND_RULES_FROZEN", "End the round before changing Crane rules.");
    this.w.setupRules = craneRules(input, this.policy);
    if(this.w.practice)this.w.returnSetup=copy(this.w.setupRules);
    this.persist();
  }
  start({ admin = false, participants = 0, retry = false, next = false, practice = false, test = false } = {}) {
    if (!["LOBBY", "SUCCESS", "TIMEOUT", "ABORTED"].includes(this.w.phase))
      fail("INVALID_PHASE", "Start from setup or a result.");
    if (!admin && !participants)
      fail("PARTICIPANTS_REQUIRED", "Join before starting.");
    if (this.w.operatorPause && !admin)
      fail(
        "ADMIN_PAUSE",
        "Only server admin can clear the operator pause.",
        403,
      );
    const old = this.w,
      seed = retry ? old.job.seed : next ? `harbor-${uuid()}` : old.job.seed,
      index = next ? old.job.index + 1 : old.job.index,
      r = retry ? craneRules(old.rules, this.policy) : craneRules(practice ? {...old.setupRules,target:2,minutes:12,automatic:false} : old.practice && old.returnSetup ? old.returnSetup : old.setupRules, this.policy);
    this.cancel("new_round");
    this.fresh(seed, index, r);
    this.w.practice=practice || (retry && !!old.practice);
    if(this.w.practice)this.w.returnSetup=copy(old.returnSetup??old.setupRules);
    const {cooldownMs}=this.recordContext();
    this.w.runInfo={profile:CRANE_RECORD_PROFILE,kind:this.w.practice?'practice':test?'admin-test':'normal',cooldownMs,key:craneRecordKey(this.w.job,this.w.rules,cooldownMs)};
    this.install();
    this.w.phase = "COUNTDOWN";
    this.events = [];
    this.persist();
  }
  markAdminTest() {
    if(!this.w.runInfo || this.w.runInfo.kind==='admin-test' || this.w.runInfo.kind==='practice')return;
    this.w.runInfo.kind='admin-test';this.persist();
  }
  pause(authority = "host") {
    if (!["LOADING", "COUNTDOWN", "PAUSED"].includes(this.w.phase))
      fail("INVALID_PHASE", "Pause a loading round.");
    if (this.w.phase !== "PAUSED") {
      this.w.pausedPhase = this.w.phase;
      this.w.phase = "PAUSED";
      this.w.attemptId = uuid();
    }
    if (authority === "admin" || this.w.pauseAuthority !== "admin")
      this.w.pauseAuthority = authority;
    if (authority === "admin") this.w.operatorPause = true;
    this.cancel("paused");
    this.persist();
  }
  resume(authority = "host") {
    if (this.w.phase !== "PAUSED")
      fail("INVALID_PHASE", "Crane is not paused.");
    if (this.w.pauseAuthority === "admin" && authority !== "admin")
      fail("ADMIN_PAUSE", "Only server admin can resume this pause.", 403);
    this.w.phase = this.w.pausedPhase ?? "LOADING";
    this.w.pauseAuthority = null;
    this.w.operatorPause = false;
    if (this.w.phase === "COUNTDOWN") this.w.countdownMs = 3000;
    if (this.w.phase === "LOADING" && this.w.remainingMs <= 0) this.step(0);
    this.persist();
  }
  activate() {
    this.epoch = uuid();
    this.w.attemptId = uuid();
    this.cancel("mode_changed");
    if (["LOADING", "COUNTDOWN"].includes(this.w.phase))
      this.pause("mode_return");
  }
}
