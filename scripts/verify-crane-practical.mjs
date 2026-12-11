// Real admission and physical commands; two enrolled users, ordinary five-second turns.
import assert from "node:assert/strict";
import { Runtime } from "../src/runtime.mjs";
import { Store } from "../src/store.mjs";
const store = new Store(":memory:");
let now = 10000,
  elapsed = 0,
  count = 0;
const runtime = new Runtime(
  store,
  { useUserGuid: false, cooldownMs: 5000 },
  { now: () => now },
);
runtime.setMode("crane");
for (const user of ["Loader A", "Loader B"]) runtime.enroll({ user });
runtime.management({ action: "start" });
const c = runtime.crane;
const step = (seconds) => {
  for (let t = 0; t < seconds - 1e-8; ) {
    const dt = Math.min(1 / 60, seconds - t);
    now += dt * 1000;
    elapsed += dt;
    t += dt;
    runtime.step(dt);
  }
};
step(3.1);
const act = (command, parameters = {}) => {
  const user = count % 2 ? "Loader B" : "Loader A";
  const receipt = runtime.admit({
    ...c.context(),
    requestId: `load-${++count}`,
    payload: { command, user, ...parameters },
  });
  step(2.501);
  assert.equal(
    runtime.results.get(receipt.id).status,
    "completed",
    JSON.stringify(runtime.results.get(receipt.id)),
  );
};
const move = (axis, value) => {
  while (Math.abs(c.w.crane[axis] - value) > 0.05) {
    const difference = value - c.w.crane[axis],
      distance = Math.min(10, Math.abs(difference)),
      command =
        axis === "x"
          ? difference > 0
            ? "moveRight"
            : "moveLeft"
          : difference > 0
            ? "moveTowardDock"
            : "moveTowardShip";
    act(command, { distance });
  }
};
for (let i = 0; i < 10; i++) {
  const cargo = c.w.cargo.find((b) => !b.loaded && b.position[2] > 12);
  assert.ok(cargo, "Supply available");
  // Requested positions come from the actual two pad centers (not drifting solver noise).
  const pad = c.w.job.pads.reduce(
    (best, p) =>
      Math.hypot(p.x - cargo.position[0], p.z - cargo.position[2]) <
      Math.hypot(best.x - cargo.position[0], best.z - cargo.position[2])
        ? p
        : best,
    c.w.job.pads[0],
  );
  move("x", pad.x);
  move("z", pad.z);
  assert.ok(c.candidate(), "Pickup is reachable");
  act("grab");
  act("raise", { distance: 4 });
  const ref = c.w.job.reference.find((r) => r.jobId === cargo.jobId);
  move("x", ref.x);
  move("z", ref.z);
  step(3); // Let the suspended load settle over its landing region before lowering.
  act("lower", { distance: 4 });
  act("release");
  step(2.501);
}
assert.equal(c.w.phase, "SUCCESS");
assert.equal(c.state().loaded, 10);
assert.ok(elapsed < 483);
for (const p of runtime.players.values()) assert.ok(p.acceptedCount > 0);
console.log(
  JSON.stringify({
    status: "passed",
    commands: count,
    participants: 2,
    cooldownSeconds: 5,
    elapsedSeconds: +elapsed.toFixed(2),
    remainingSeconds: +(c.w.remainingMs / 1000).toFixed(2),
    loaded: c.state().loaded,
    target: 10,
  }),
);
store.close();
