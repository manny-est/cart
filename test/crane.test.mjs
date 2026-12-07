import { test } from "node:test";
import assert from "node:assert/strict";
import {
  Crane,
  CRANE_DEFAULTS,
  generateShip,
  validShip,
  craneParameters,
} from "../src/crane.mjs";
import * as C from "cannon-es";
const step = (c, s) => {
  for (let t = 0; t < s - 1e-8; t += 1 / 60) c.step(Math.min(1 / 60, s - t));
};
const start = (target = 1) => {
  const c = new Crane({ policy: { ...CRANE_DEFAULTS, target } });
  c.start({ admin: true });
  step(c, 3.1);
  return c;
};
const action = (c, command, extra = {}) => {
  let outcome;
  c.enqueue(
    { command, ...extra },
    { finish: (status, reason) => (outcome = { status, reason }) },
  );
  step(c, 2);
  return outcome;
};
function pose(c, id, pos, q = [0, 0, 0, 1]) {
  const b = c.bodies.get(id);
  b.position.set(...pos);
  b.quaternion.set(...q);
  b.velocity.setZero();
  b.angularVelocity.setZero();
  b.wakeUp();
  return b;
}
test("Crane dock manifest is fixed, bodies and pad supply are bounded", () => {
  const c = start(10);
  assert.equal(c.w.job.manifest.length, 10);
  assert.equal(c.state().pendingSupply.length, 8);
  assert.equal(c.bodies.size, 2);
  const id = c.w.cargo[0].id,
    job = c.w.cargo[0].jobId,
    size = c.w.cargo[0].size;
  pose(c, id, [0, -6, 8]);
  step(c, 0.1);
  assert.equal(c.w.lost, 1);
  step(c, 2.2);
  assert.equal(c.w.lost, 1);
  assert.ok(c.w.pending.some((p) => p.jobId === job));
  for (const b of [...c.bodies.values()])
    if (b.position.z > 12) pose(c, b.cargo.id, [b.position.x, 5, -20]);
  step(c, 0.2);
  assert.equal(c.w.cargo.find((b) => b.jobId === job).size, size);
  assert.equal(c.w.job.manifest.length, 10);
  assert.ok(c.w.cargo.length <= 10);
});
test("real grab, hoist, swing, yaw and release retain physical momentum", () => {
  const c = start();
  const id = c.candidate();
  assert.ok(id);
  assert.equal(action(c, "grab").status, "completed");
  assert.equal(c.w.holding, id);
  action(c, "raise", { distance: 4 });
  action(c, "moveRight", { distance: 10 });
  const b = c.bodies.get(id);
  assert.ok(Math.abs(b.position.x - c.w.crane.x) > 0.05);
  assert.equal(b.cargo.loaded, false);
  action(c, "rotateLeft", { angleDeg: 90 });
  assert.ok(Math.abs(b.quaternion.y) > 0.1);
  const v = b.velocity.length();
  c.enqueue({ command: "release" }, { finish: () => {} });
  step(c, 0.02);
  assert.equal(c.w.holding, null);
  assert.ok(b.velocity.length() > 0.01 || v > 0.01);
});
test("Stop cancels motors while gravity/time continue; pause holds complete scene", () => {
  const c = start();
  action(c, "grab");
  c.enqueue({ command: "moveRight", distance: 10 }, { finish: () => {} });
  step(c, 0.2);
  c.enqueue({ command: "stop" }, { finish: () => {} });
  const x = c.w.crane.x,
    remaining = c.w.remainingMs;
  step(c, 1);
  assert.equal(c.w.crane.x, x);
  assert.ok(c.w.remainingMs < remaining);
  c.pause();
  const before = c.snapshot();
  step(c, 4);
  assert.deepEqual(c.snapshot(), before);
  c.resume();
  assert.equal(c.active, null);
  assert.equal(c.queue.length, 0);
});
test("only supported released cargo settles; final hold overlaps qualification", () => {
  const c = start();
  const id = c.w.cargo[0].id;
  pose(c, id, [0, 1.01, -10]);
  step(c, 1.2);
  assert.equal(c.state().loaded, 1);
  assert.equal(c.w.phase, "LOADING");
  step(c, 1.2);
  assert.equal(c.w.phase, "SUCCESS");
  const snap = c.snapshot();
  step(c, 10);
  assert.deepEqual(c.snapshot(), snap);
});
test("hovering, tilted, held and overhanging cargo never count", () => {
  for (const [pos, q] of [
    [
      [0, 10, -10],
      [0, 0, 0, 1],
    ],
    [
      [0, 1, -10],
      [1, 0, 0, 0],
    ],
    [
      [29, 1, -10],
      [0, 0, 0, 1],
    ],
  ]) {
    const c = start();
    pose(c, c.w.cargo[0].id, pos, q);
    step(c, 0.1);
    assert.equal(c.state().loaded, 0);
  }
});
test("counted cargo stays dynamic, wakes on hit and can be knocked overboard", () => {
  const c = start(3),
    first = c.w.cargo[0],
    second = c.w.cargo[1];
  const a = pose(c, first.id, [0, 1, -10]);
  step(c, 1.5);
  assert.equal(first.loaded, true);
  assert.equal(a.type, C.Body.DYNAMIC);
  const b = pose(c, second.id, [-4.1, 1, -10]);
  b.velocity.set(15, 0, 0);
  let peak = 0,
    revoked = false;
  for (let n = 0; n < 48; n++) {
    step(c, 1 / 60);
    peak = Math.max(peak, Math.abs(a.position.x));
    revoked ||= !first.loaded;
  }
  assert.ok(peak > 0.05);
  assert.ok(revoked);
  pose(c, first.id, [0, -5, 6]);
  step(c, 0.1);
  assert.equal(c.w.lost, 1);
  assert.equal(c.state().target, 3);
});
test("coherent held recovery has fresh context, paused motors and one attached instance", () => {
  const c = start(4);
  action(c, "grab");
  action(c, "raise", { distance: 2 });
  const old = c.context(),
    saved = c.snapshot(),
    r = new Crane({ saved });
  assert.equal(r.w.phase, "PAUSED");
  assert.notEqual(r.epoch, old.expectedModeEpoch);
  assert.equal(r.w.holding, saved.holding);
  assert.equal(r.physics.constraints.length, 1);
  assert.equal(r.w.cargo.length, saved.cargo.length);
  assert.equal(r.queue.length, 0);
  assert.throws(() => r.assertContext(old), { error: "STALE_CONTEXT" });
  r.resume();
  step(r, 0.1);
  assert.equal(r.w.holding, saved.holding);
});
test("operator pause remains operator-only through recovery", () => {
  const c = start();
  c.pause("admin");
  const r = new Crane({ saved: c.snapshot() });
  assert.throws(() => r.resume("host"), { error: "ADMIN_PAUSE" });
  r.resume("admin");
  assert.equal(r.w.phase, "LOADING");
});
test("deadline resolves support and loss before success and cannot award twice", () => {
  const c = start();
  pose(c, c.w.cargo[0].id, [0, 1, -10]);
  c.w.remainingMs = 500;
  step(c, 1);
  assert.equal(c.w.phase, "TIMEOUT");
  assert.equal(c.w.result.kind, "timeout");
  const result = c.w.result;
  step(c, 10);
  assert.deepEqual(c.w.result, result);
});
test("motion locks are independent, omissions bind exact values and yaw allows 90", () => {
  const r = { ...CRANE_DEFAULTS, horizontalLocked: true };
  assert.equal(craneParameters({ command: "moveLeft" }, r).distance, 5);
  assert.throws(
    () => craneParameters({ command: "moveLeft", distance: 4 }, r),
    { error: "CONTROL_VALUE_LOCKED" },
  );
  assert.equal(
    craneParameters({ command: "rotateLeft", angleDeg: 90 }, r).angleDeg,
    90,
  );
});
test("seed corpus packs target without towers and on locked movement lattice", () => {
  for (let n = 1; n <= 20; n++)
    for (const horizontal of [1, 5, 7, 10]) {
      const j = generateShip(`seed-${n}`, n, {
        ...CRANE_DEFAULTS,
        target: n,
        horizontal,
      });
      assert.equal(j.manifest.length, n);
      assert.equal(new Set(j.reference.map((p) => `${p.x}:${p.z}`)).size, n);
      for (const p of j.reference) {
        assert.ok(p.x > j.deck.minX + 4 && p.x < j.deck.maxX - 4);
        assert.ok(p.z > j.deck.minZ + 1 && p.z < 0);
        assert.ok(
          Math.abs(
            (p.x - j.pads[0].x) / horizontal -
              Math.round((p.x - j.pads[0].x) / horizontal),
          ) < 1e-8,
        );
      }
    }
});
test("retry keeps seed and sizes, next ship changes layout and context", () => {
  const c = start(6),
    job = structuredClone(c.w.job),
    round = c.w.roundId;
  c.result("aborted");
  c.start({ admin: true, retry: true });
  assert.deepEqual(c.w.job, job);
  assert.notEqual(c.w.roundId, round);
  c.result("aborted");
  c.start({ admin: true, next: true });
  assert.notEqual(c.w.job.seed, job.seed);
  assert.equal(c.w.job.index, job.index + 1);
});

test("a supported stable cargo stack counts without latched deliveries", () => {
  const c = start(3);
  const [a, b] = c.w.cargo;
  pose(c, a.id, [0, 1.01, -10]);
  pose(c, b.id, [0, 3.02, -10]);
  step(c, 1.5);
  assert.equal(c.state().loaded, 2);
  pose(c, a.id, [15, 1.01, -10]);
  step(c, 0.1);
  assert.equal(c.w.cargo.find((x) => x.id === b.id).loaded, false);
});
test("two-second hold wins at deadline, last-step water loss invalidates it", () => {
  const c = start();
  const id = c.w.cargo[0].id;
  pose(c, id, [0, 1.01, -10]);
  step(c, 1.9);
  c.w.remainingMs = 150;
  step(c, 0.2);
  assert.equal(c.w.phase, "SUCCESS");
  const r = start();
  pose(r, r.w.cargo[0].id, [0, 1.01, -10]);
  step(r, 1.9);
  r.w.remainingMs = 100;
  pose(r, r.w.cargo[0].id, [0, -5, 5]);
  step(r, 0.2);
  assert.equal(r.w.phase, "TIMEOUT");
  assert.equal(r.w.lost, 1);
});
test("recover replacement obligation and committed result without duplicate instances", () => {
  const c = start(2),
    id = c.w.cargo[0].id;
  pose(c, id, [0, -5, 5]);
  step(c, 0.1);
  const saved = c.snapshot(),
    r = new Crane({ saved });
  assert.equal(r.w.lost, 1);
  assert.equal(r.w.pending.length, saved.pending.length);
  r.resume();
  step(r, 4);
  assert.equal(new Set(r.w.cargo.map((x) => x.jobId)).size, r.w.cargo.length);
  assert.equal(r.w.lost, 1);
  r.result("aborted");
  const result = r.w.result,
    restored = new Crane({ saved: r.snapshot() });
  assert.deepEqual(restored.w.result, result);
  assert.equal(restored.w.phase, "ABORTED");
});
test("accessible upside-down cargo is physically righted while hoisted in free space", () => {
  const c = start();
  const id = c.w.cargo[0].id,
    pad = c.w.job.pads[0];
  pose(c, id, [pad.x, 1.01, pad.z], [1, 0, 0, 0]);
  assert.ok(c.candidate());
  action(c, "grab");
  action(c, "raise", { distance: 5 });
  step(c, 6);
  const b = c.bodies.get(id);
  assert.ok(b.quaternion.vmult(new C.Vec3(0, 1, 0)).y > 0.8);
  assert.ok(b.position.y > 2);
  assert.equal(b.cargo.loaded, false);
});

test("target ten loaded seven loses exactly one eligibility per loaded loss; unplaced loss does not subtract loaded", () => {
  const c = start(10);
  for (let n = 0; n < 7; n++) {
    const job = c.w.job.manifest[n],
      ref = c.w.job.reference[n];
    let item = c.w.cargo.find((b) => b.jobId === job.id);
    if (!item) {
      item = {
        id: `fixture-${n}`,
        jobId: job.id,
        size: job.size,
        position: [ref.x, 1.01, ref.z],
        quaternion: [0, 0, 0, 1],
        velocity: [0, 0, 0],
        angularVelocity: [0, 0, 0],
        stableMs: 0,
        loaded: false,
      };
      c.w.pending = c.w.pending.filter((p) => p.jobId !== job.id);
      c.w.cargo.push(item);
      c.addBody(item);
    }
    pose(c, item.id, [ref.x, 1.01, ref.z]);
  }
  step(c, 1.3);
  assert.equal(c.state().loaded, 7);
  const loose = c.w.cargo.find((b) => !b.loaded);
  pose(c, loose.id, [0, -5, 5]);
  step(c, 0.1);
  assert.equal(c.state().loaded, 7);
  assert.equal(c.w.lost, 1);
  const loaded = c.w.cargo.find((b) => b.loaded);
  pose(c, loaded.id, [0, -5, 5]);
  step(c, 0.1);
  assert.equal(c.state().loaded, 6);
  assert.equal(c.state().target - c.state().loaded, 4);
  assert.equal(c.state().target, 10);
  assert.equal(c.w.lost, 2);
  step(c, 0.3);
  assert.equal(c.w.lost, 2);
});

test("long suspended cargo deflects on neighboring cargo during rotation with bounded energy", () => {
  const c = start(3),
    a = c.w.cargo[0],
    b = c.w.cargo[1],
    pad = c.w.job.pads[0];
  c.physics.removeBody(c.bodies.get(a.id));
  c.bodies.delete(a.id);
  a.size = "long";
  c.addBody(a);
  pose(c, a.id, [pad.x, 1.01, pad.z]);
  const neighbor = pose(c, b.id, [pad.x, 1.01, pad.z + 4]);
  action(c, "grab");
  action(c, "raise", { distance: 1 });
  const before = neighbor.position.clone();
  c.enqueue({ command: "rotateLeft", angleDeg: 90 }, { finish: () => {} });
  let maxSpeed = 0,
    maxRotation = 0;
  for (let n = 0; n < 180; n++) {
    step(c, 1 / 60);
    for (const body of c.bodies.values()) {
      maxSpeed = Math.max(maxSpeed, body.velocity.length());
      maxRotation = Math.max(maxRotation, body.angularVelocity.length());
    }
  }
  assert.ok(Math.abs(c.bodies.get(a.id).position.x - pad.x) > 0.1);
  assert.ok(c.events.some((e) => e.type === "contact"));
  assert.ok(maxSpeed <= 30.01 && maxRotation <= 8.01);
  assert.ok(c.bodies.get(a.id).quaternion.y !== 0);
  assert.equal(c.w.lost, 0);
});

test("a suspended load physically pushes already-counted cargo off the deck and revokes its delivery", () => {
  const c = start(3),
    [delivered, carried] = c.w.cargo;
  pose(c, delivered.id, [25.85, 1.01, -10]);
  pose(c, carried.id, [20, 1.01, -10]);
  Object.assign(c.w.crane, { x: 20, z: -10, y: 3 });
  c.anchor.position.set(20, 24, -10);
  step(c, 1.5);
  assert.equal(delivered.loaded, true);
  action(c, "grab");
  assert.equal(c.w.holding, carried.id);
  action(c, "moveRight", { distance: 10 });
  step(c, 12);
  assert.equal(c.bodies.has(delivered.id), false);
  assert.equal(c.w.lost, 1);
  assert.equal(c.state().target, 3);
  assert.ok(
    c.events.some((e) => e.type === "splash" && e.instanceId === delivered.id),
  );
});
test("repeated water losses retain one same-size job obligation with bounded bodies and event history", () => {
  const c = start(2),
    job = c.w.cargo[0].jobId,
    size = c.w.cargo[0].size;
  for (let n = 1; n <= 25; n++) {
    const body = c.w.cargo.find((x) => x.jobId === job);
    assert.ok(body);
    pose(c, body.id, [0, -5, 5]);
    step(c, 2.3);
    assert.equal(c.w.lost, n);
    assert.ok(
      c.bodies.size <= 2 && c.w.pending.length <= 2 && c.events.length <= 64,
    );
    const next = c.w.cargo.find((x) => x.jobId === job);
    assert.ok(next);
    assert.equal(next.size, size);
    assert.notEqual(next.id, body.id);
  }
});

test("constructive fallback is valid and deterministic at maximum target and locked steps", () => {
  const r = {
    ...CRANE_DEFAULTS,
    target: 20,
    horizontal: 7,
    hoist: 5,
    yaw: 90,
    horizontalLocked: true,
    hoistLocked: true,
    yawLocked: true,
  };
  const job = generateShip("fallback", 8, r, { fallback: true });
  assert.ok(validShip(job, r));
  assert.deepEqual(generateShip("fallback", 8, r, { fallback: true }), job);
});

test("fresh rounds reset horn suppression and contact timing without replaying old effects", () => {
  const c = start();
  action(c, "honk");
  assert.ok(c.events.some((e) => e.type === "honk"));
  c.w.elapsedMs = 100000;
  c.lastHonk = 100000;
  c.result("aborted");
  c.start({ admin: true, retry: true });
  step(c, 3.1);
  action(c, "honk");
  assert.equal(c.events.filter((e) => e.type === "honk").length, 1);
});

test("capped later jobs retain seeded geometry and transfer variation, including locked lattices", () => {
  const r = { ...CRANE_DEFAULTS, horizontal: 5, horizontalLocked: true };
  const jobs = Array.from({ length: 20 }, (_, i) =>
    generateShip(`later-${i}`, 30, r),
  );
  assert.ok(
    new Set(jobs.map((j) => JSON.stringify([j.deck, j.pads]))).size > 4,
  );
  for (const j of jobs) assert.ok(validShip(j, r));
});

test("rail and hoist limits report blocked execution with actual travel, without replay", () => {
  const c = start();
  c.w.crane.x = c.w.job.deck.maxX;
  let result;
  c.enqueue(
    { command: "moveRight", distance: 10 },
    {
      finish: (status, reason, details) =>
        (result = { status, reason, ...details }),
    },
  );
  step(c, 1);
  assert.equal(result.status, "blocked");
  assert.equal(result.reason, "mechanical_limit");
  assert.equal(result.actualDistance, 2);
  c.enqueue(
    { command: "lower", distance: 2 },
    {
      finish: (status, reason, details) =>
        (result = { status, reason, ...details }),
    },
  );
  step(c, 0.1);
  assert.equal(result.status, "blocked");
  assert.equal(result.actualDistance, 0);
  assert.equal(c.queue.length, 0);
});

test("invalid duplicate or missing cargo obligations fail closed without saving or mutating the snapshot", () => {
  const c = start(4),
    saved = c.snapshot();
  for (const change of [
    (w) => w.pending.push({ ...w.pending[0] }),
    (w) => w.pending.pop(),
    (w) => (w.cargo[0].quaternion = [0, 0, 0, 0]),
  ]) {
    const bad = structuredClone(saved);
    change(bad);
    const original = structuredClone(bad);
    let saves = 0;
    assert.throws(() => new Crane({ saved: bad, persist: () => saves++ }), {
      error: "INVALID_CRANE_SAVE",
      status: 503,
    });
    assert.equal(saves, 0);
    assert.deepEqual(bad, original);
  }
});

 test('replacement spawn checks the complete rotated long-container volume before choosing a pad',()=>{const c=start(2),[a,b]=c.w.cargo,first=c.w.job.pads[0],second=c.w.job.pads[1];c.w.job.manifest[0].size='long';a.size='long';c.w.job.initialYaw=Math.PI/2;pose(c,b.id,[first.x,1.01,first.z+5]);pose(c,a.id,[0,-5,5]);step(c,2.2);const replacement=c.w.cargo.find(x=>x.jobId===a.jobId);assert.ok(replacement);assert.equal(replacement.size,'long');assert.ok(Math.abs(replacement.position[0]-second.x)<.1);assert.ok(c.w.lost===1)});

 test('recovering an uncommitted zero-time boundary resolves once before any new input or zero physics step',()=>{const c=start(2);c.w.remainingMs=0;const saved=c.snapshot(),r=new Crane({saved});assert.equal(r.w.phase,'PAUSED');r.resume();assert.equal(r.w.phase,'TIMEOUT');assert.equal(r.w.lost,0);assert.ok(r.w.cargo.every(c=>c.position.every(Number.isFinite)));assert.throws(()=>r.checkAdmission({command:'grab'}),{error:'WORLD_NOT_ACTIVE'});const id=r.w.result.id;step(r,1);assert.equal(r.w.result.id,id)});

 test('upright pickup requires yaw alignment, accepts end-for-end alignment and preserves that attachment through recovery',()=>{const c=start(2),id=c.w.cargo[0].id;c.w.crane.yaw=Math.PI/2;assert.equal(c.candidate(),null);assert.equal(action(c,'grab').reason,'no_target');const b=c.bodies.get(id);b.quaternion.setFromEuler(0,Math.PI/2,0);assert.equal(c.candidate(),id);action(c,'grab');action(c,'raise',{distance:2});const saved=c.snapshot(),r=new Crane({saved});assert.equal(r.w.holdingYawOffset,saved.holdingYawOffset);assert.equal(r.w.holding,id);const other=start();other.bodies.get(other.w.cargo[0].id).quaternion.setFromEuler(0,Math.PI,0);assert.ok(other.candidate());action(other,'grab');assert.ok(Math.abs(other.w.holdingYawOffset)>=Math.PI-.01)});

 test('Retry and Next Ship discard a held prior-round constraint before fresh physics starts',()=>{const c=start(2);for(const actionName of ['retry','next']){action(c,'grab');assert.ok(c.constraint);c.result('aborted');c.start({admin:true,[actionName]:true});assert.equal(c.w.holding,null);assert.equal(c.constraint,null);assert.equal(c.physics.constraints.length,0);step(c,3.1);assert.equal(c.w.phase,'LOADING');assert.equal(c.bodies.size,2);if(actionName==='retry')c.w.crane.yaw=c.w.job.initialYaw}});
