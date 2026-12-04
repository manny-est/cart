import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Game, validate, batteryCapacity } from "../src/game.mjs";
import { Store } from "../src/store.mjs";
import {
  CART,
  contains,
  installCircularStart,
  generateCourse,
  hasStraightDrive,
  footprintSupported,
  supported,
  blocked,
  crossedFinish,
} from "../src/course.mjs";
import { readConfig } from "../src/config.mjs";
const config = (extra = {}) => ({
  ...readConfig({
    ADMIN_PASSWORD: "test-password",
    API_TOKEN: "test-api-token",
  }),
  ...extra,
});
function fixture(extra = {}) {
  let time = 100000;
  const store = new Store(":memory:"),
    events = [],
    g = new Game(store, config({ cooldownMs: 0, ...extra }), {
      now: () => time,
      onEvent: (e) => events.push(e),
    });
  return {
    g,
    store,
    events,
    advance: (ms) => {
      time += ms;
    },
    ticks: (n = 60) => {
      for (let i = 0; i < n; i++) {
        time += 1000 / 60;
        g.step();
      }
    },
  };
}
const body = (
  command = "forward",
  user = "Manny",
  params = {},
  envelope = {},
) => ({ ...envelope, payload: { command, user, ...params } });
function flat(g) {
  g.world.course = {
    ...g.world.course,
    platforms: [{ x: 0, z: 0, length: 1000, width: 1000, heading: 0 }],
    obstacles: [],
    surfaces: [],
    finish: { x: 400, z: 0, width: 20, heading: 0 },
  };
  g.world.cart = { x: 0, z: 0, heading: 0, steering: 0, wheelTravel: 0 };
}
const err = (fn, status, code) =>
  assert.throws(fn, (e) => e.status === status && e.error === code);

test("configuration requires distinct secrets and validates GUID/cooldown", () => {
  assert.throws(() => readConfig({}), /ADMIN_PASSWORD/);
  assert.throws(() => readConfig({ ADMIN_PASSWORD: "x" }), /API_TOKEN/);
  assert.throws(
    () => readConfig({ ADMIN_PASSWORD: "x", API_TOKEN: "x" }),
    /different/,
  );
  for (const value of ["", " ", "Infinity", "NaN", "1e308"]) {
    assert.throws(
      () =>
        readConfig({
          ADMIN_PASSWORD: "a",
          API_TOKEN: "b",
          USER_COMMAND_COOLDOWN_SECONDS: value,
        }),
      /COOLDOWN/,
    );
  }
  assert.equal(
    readConfig({
      ADMIN_PASSWORD: "a",
      API_TOKEN: "b",
      USER_COMMAND_COOLDOWN_SECONDS: "172800",
    }).cooldownMs,
    172800000,
  );
  assert.equal(
    readConfig({
      ADMIN_PASSWORD: "a",
      API_TOKEN: "b",
      USER_COMMAND_COOLDOWN_SECONDS: "0",
    }).cooldownMs,
    0,
  );
  assert.equal(config().cooldownMs, 5000);
  assert.equal(config().useUserGuid, false);
  assert.throws(
    () =>
      readConfig({ ADMIN_PASSWORD: "a", API_TOKEN: "b", USE_USER_GUID: "yes" }),
    /USE_USER_GUID/,
  );
  assert.throws(
    () =>
      readConfig({
        ADMIN_PASSWORD: "a",
        API_TOKEN: "b",
        USER_COMMAND_COOLDOWN_SECONDS: "-1",
      }),
    /COOLDOWN/,
  );
});

test("strict envelope, finite ranges, names and per-command allowlists", () => {
  const c = config();
  for (const b of [
    null,
    [],
    {},
    body("warp"),
    body("forward", " "),
    body("forward", "a".repeat(49)),
    body("forward", "x", { distance: 21 }),
    body("forward", "x", { distance: NaN }),
    body("honk", "x", { durationMs: 99 }),
    body("steerLeft", "x", { angleDeg: 11 }),
    body("stop", "x", { distance: 5 }),
    body("lights", "x", { enabled: 1 }),
    { ...body(), extra: 1 },
  ])
    err(
      () => validate(b, c),
      400,
      !b || Array.isArray(b) || b?.extra
        ? "INVALID_BODY"
        : b?.payload?.command === "warp" || !b?.payload
          ? "INVALID_COMMAND"
          : b?.extra
            ? "INVALID_BODY"
            : b.payload?.user === " " || b.payload?.user?.length === 49
              ? "INVALID_USER"
              : ["stop"].includes(b.payload?.command)
                ? "INVALID_BODY"
                : "INVALID_PARAMETER",
    );
  assert.equal(validate(body("forward", " Manny "), c).key, "name:manny");
});

test("bounded default motion is five units at 20/s, independent of browser; reverse retraces", () => {
  const { g, ticks } = fixture();
  flat(g);
  const r = g.admit(body());
  ticks(6);
  assert.ok(Math.abs(g.world.cart.x - 2) < 1e-6);
  ticks(9);
  assert.ok(Math.abs(g.world.cart.x - 5) < 1e-6);
  assert.equal(g.results.get(r.id).status, "completed");
  g.admit(body("reverse"));
  ticks(15);
  assert.ok(Math.abs(g.world.cart.x) < 1e-6);
});
test("stationary persistent steering clamps and produces opposite reverse arc", () => {
  const { g, ticks } = fixture();
  flat(g);
  for (let i = 0; i < 4; i++) {
    g.admit(body("steerRight"));
    ticks(1);
  }
  assert.equal(g.world.cart.steering, 30);
  assert.equal(g.world.cart.heading, 0);
  g.admit(body("forward"));
  ticks(15);
  const end = { ...g.world.cart };
  assert.ok(end.z > 0 && end.heading > 0);
  g.admit(body("reverse"));
  ticks(15);
  assert.ok(Math.hypot(g.world.cart.x, g.world.cart.z) < 0.001);
  assert.ok(Math.abs(g.world.cart.heading) < 1e-6);
  g.admit(body("steerCenter"));
  ticks(1);
  assert.equal(g.world.cart.steering, 0);
});
test("FIFO, five pending drive actions, busy without statistics, next-tick effects and priority stop", () => {
  const { g, ticks } = fixture();
  flat(g);
  const move = g.admit(body("forward", "one", { distance: 20 }));
  ticks(1);
  const steer = g.admit(body("steerRight", "two"));
  g.admit(body("forward", "three"));
  const light = g.admit(body("lights", "four"));
  assert.equal(g.world.lights, false);
  ticks(1);
  assert.equal(g.world.lights, true);
  assert.equal(g.world.cart.steering, 0);
  const stop = g.admit(body("stop", "five"));
  const later = g.admit(body("steerLeft", "six"));
  ticks(1);
  assert.equal(g.results.get(move.id).status, "cancelled");
  assert.equal(g.results.get(steer.id).status, "cancelled");
  assert.equal(g.results.get(stop.id).status, "completed");
  assert.equal(g.results.get(later.id).status, "completed");
  assert.equal(g.world.cart.steering, -10);
  assert.equal(g.results.get(light.id).status, "completed");
  for (let i = 0; i < 5; i++) g.admit(body("forward", `q${i}`));
  err(() => g.admit(body("forward", "overflow")), 429, "QUEUE_BUSY");
  assert.ok(!g.players.has("name:overflow"));
});
test("swept footprint stops at a thin visible obstacle; no fall or tunneling", () => {
  const { g, ticks } = fixture();
  flat(g);
  g.world.course.obstacles = [
    { x: 10, z: 0, length: 0.2, width: 10, heading: 0 },
  ];
  const r = g.admit(body("forward", "Manny", { distance: 20 }));
  ticks(60);
  assert.equal(g.results.get(r.id).status, "blocked");
  assert.ok(g.world.cart.x <= 6.41 && g.world.cart.x > 6.2);
  assert.equal(g.world.falls, 0);
  assert.ok(!blocked(g.world.course, g.world.cart));
  assert.ok(
    Math.abs(g.results.get(r.id).actualDistance - g.world.cart.x) < 1e-6,
  );
});
test("fall counts once, cancels attempt work, preserves layout/lights, returns after 2s", () => {
  const { g, ticks, advance } = fixture();
  flat(g);
  g.world.course.platforms = [
    { x: 0, z: 0, length: 10, width: 20, heading: 0 },
  ];
  g.world.lights = true;
  const layout = JSON.stringify(g.world.course),
    attempt = g.world.attemptId;
  g.admit(body("forward", "one", { distance: 20 }));
  const queued = g.admit(body("forward", "two"));
  ticks(20);
  assert.equal(g.world.phase, "FALLING");
  assert.equal(g.world.falls, 1);
  assert.equal(g.results.get(queued.id).status, "cancelled");
  ticks(20);
  assert.equal(g.world.falls, 1);
  err(() => g.admit(body("lights", "x")), 409, "WORLD_NOT_ACTIVE");
  g.admit(body("stop", "x"));
  ticks(1);
  assert.equal(g.world.phase, "FALLING");
  advance(2100);
  ticks(1);
  assert.equal(g.world.phase, "ACTIVE");
  assert.equal(g.world.falls, 1);
  assert.notEqual(g.world.attemptId, attempt);
  assert.equal(g.world.lights, true);
  assert.equal(g.world.cart.steering, 0);
  assert.equal(JSON.stringify(g.world.course), layout);
});
test("directed finite supported finish crossing and one advancement after 3s", () => {
  const { g, ticks, advance } = fixture();
  flat(g);
  g.world.course.finish = { x: 8, z: 0, width: 12, heading: 0 };
  g.world.lights = true;
  assert.equal(
    crossedFinish(
      g.world.course,
      { x: 9, z: 0, heading: 0 },
      { x: 7, z: 0, heading: 0 },
    ),
    false,
  );
  assert.equal(
    crossedFinish(
      g.world.course,
      { x: 7, z: 20, heading: 0 },
      { x: 9, z: 20, heading: 0 },
    ),
    false,
  );
  assert.equal(
    crossedFinish(
      g.world.course,
      { x: 7, z: 0, heading: Math.PI },
      { x: 9, z: 0, heading: Math.PI },
    ),
    true,
  );
  g.admit(body("forward", "one", { distance: 20 }));
  const q = g.admit(body("forward", "two"));
  ticks(30);
  assert.equal(g.world.phase, "SUCCESS");
  assert.equal(g.results.get(q.id).status, "cancelled");
  advance(3100);
  ticks(1);
  assert.equal(g.world.level, 2);
  assert.equal(g.world.completions, 1);
  assert.equal(g.world.lights, false);
  ticks(120);
  assert.equal(g.world.level, 2);
});
test("name identities normalize Unicode/case, GUID ignored, independent cooldowns and no rejection mutation", () => {
  const { g, advance } = fixture({ cooldownMs: 5000 });
  const one = g.admit(body("honk", " Manny ", { userGuid: "ignored" }));
  err(
    () => g.admit(body("lights", "MANNY", { userGuid: "different" })),
    429,
    "USER_COOLDOWN",
  );
  assert.equal(g.playerList()[0].acceptedCount, 1);
  assert.equal(g.playerList()[0].nextAllowedAt, one.nextAllowedAt);
  const two = g.admit(body("lights", "Alex"));
  assert.equal(two.acceptedAt, one.acceptedAt);
  assert.equal(g.playerList().length, 2);
  advance(1400);
  try {
    g.admit(body("stop", "manny"));
    assert.fail();
  } catch (e) {
    assert.equal(e.extra.retryAfterMs, 3600);
  }
  advance(3600);
  g.admit(body("stop", "manny"));
  assert.equal(g.players.get("name:manny").acceptedCount, 2);
});
test("GUID mode requires UUID, normalizes case, renames without bypass, namespaces never merge", () => {
  const { g, advance } = fixture({ useUserGuid: true, cooldownMs: 5000 });
  const guid = "7F41180A-72A7-46EC-BC47-804C0CC0F142";
  err(() => g.admit(body()), 400, "INVALID_GUID");
  err(
    () => g.admit(body("stop", "a", { userGuid: "bad" })),
    400,
    "INVALID_GUID",
  );
  g.admit(body("honk", "Manny", { userGuid: guid }));
  err(
    () => g.admit(body("stop", "New name", { userGuid: guid.toLowerCase() })),
    429,
    "USER_COOLDOWN",
  );
  advance(5000);
  g.admit(body("stop", "New name", { userGuid: guid.toLowerCase() }));
  assert.equal(g.playerList().length, 1);
  assert.equal(g.playerList()[0].name, "New name");
  assert.equal(g.playerList()[0].acceptedCount, 2);
  g.config.useUserGuid = false;
  assert.equal(g.playerList().length, 0);
  g.admit(body("stop", "New name"));
  assert.equal(g.players.size, 2);
});
test("identical retry precedes cooldown, phase and stale context; conflict, TTL and bounded feed", () => {
  const { g, ticks, advance } = fixture({ cooldownMs: 5000 });
  const b = body(
    "honk",
    "Manny",
    {},
    { requestId: "retry", expectedAttemptId: g.world.attemptId },
  );
  const r = g.admit(b);
  ticks(1);
  g.admin("restart");
  g.admin("pause");
  assert.deepEqual(g.admit(b), r);
  assert.equal(g.playerList()[0].acceptedCount, 1);
  assert.equal(g.feed.length, 1);
  err(
    () => g.admit({ ...b, payload: { command: "lights", user: "Manny" } }),
    409,
    "REQUEST_ID_CONFLICT",
  );
  advance(30001);
  assert.equal(g.state().feed.length, 0);
  assert.ok(g.results.has(r.id));
  advance(600001);
  g.cleanup();
  assert.equal(g.results.size, 0);
  assert.equal(g.retries.size, 0);
});
test("shared horn suppression still consumes command and preserves participation", () => {
  const { g, ticks, events } = fixture();
  const a = g.admit(body("honk", "a")),
    b = g.admit(body("honk", "b"));
  ticks(1);
  assert.equal(g.results.get(a.id).status, "completed");
  assert.equal(g.results.get(b.id).status, "suppressed");
  assert.equal(events.filter((e) => e.type === "honk").length, 1);
  assert.equal(g.playerList().length, 2);
});
test("admin pause/stop/restart/skip/new run preserve/reset exact intended fields", () => {
  const { g, ticks } = fixture({ cooldownMs: 5000 });
  g.world.falls = 7;
  g.world.lights = true;
  g.admit(body("forward"));
  ticks(2);
  g.admin("pause");
  const x = g.world.cart.x;
  ticks(10);
  assert.equal(g.world.cart.x, x);
  assert.equal(g.queue.length, 0);
  g.admin("resume");
  const geometry = JSON.stringify(g.world.course);
  g.admin("restart");
  assert.equal(JSON.stringify(g.world.course), geometry);
  assert.equal(g.world.falls, 7);
  g.admin("skip");
  assert.equal(g.world.level, 2);
  assert.equal(g.world.completions, 0);
  g.admin("newRun", "fresh-seed");
  assert.equal(g.world.level, 1);
  assert.equal(g.world.falls, 0);
  assert.equal(g.world.lights, false);
  assert.equal(g.players.size, 0);
  assert.equal(g.world.seed, "fresh-seed");
});
test("SQLite restart preserves geometry, statistics and cooldown, safely respawns without queue/retry/feed", () => {
  const dir = mkdtempSync(join(tmpdir(), "cart-test-")),
    path = join(dir, "cart.sqlite");
  let time = 100000;
  const a = new Game(new Store(path), config(), { now: () => time });
  a.admin("skip");
  a.world.falls = 3;
  a.world.lights = true;
  a.admit(body("forward", "Manny", {}, { requestId: "prior" }));
  a.step();
  const layout = JSON.stringify(a.world.course),
    attempt = a.world.attemptId;
  a.store.close();
  time += 1000;
  const b = new Game(new Store(path), config(), { now: () => time });
  assert.equal(b.world.level, 2);
  assert.equal(b.world.falls, 3);
  assert.equal(b.world.lights, true);
  assert.equal(JSON.stringify(b.world.course), layout);
  assert.notEqual(b.world.attemptId, attempt);
  assert.equal(b.world.cart.steering, 0);
  assert.equal(b.world.cart.x, b.world.course.spawn.x);
  assert.equal(b.results.size, 0);
  assert.equal(b.queue.length, 0);
  assert.equal(b.feed.length, 0);
  assert.equal(b.playerList()[0].acceptedCount, 1);
  err(() => b.admit(body("stop")), 429, "USER_COOLDOWN");
  b.store.close();
  rmSync(dir, { recursive: true });
});
test("storage failure stops all mutation admissions and exposes readiness failure", () => {
  const { g } = fixture();
  g.store.save = () => {
    throw Error("disk full");
  };
  err(() => g.admit(body()), 503, "STORAGE_UNAVAILABLE");
  assert.equal(g.ready, false);
  assert.equal(g.players.size, 0);
  err(() => g.admit(body("stop", "other")), 503, "STORAGE_UNAVAILABLE");
});
test("all templates reproduce seeded geometry, protect supported route and include dark variants", () => {
  for (const seed of ["department", "alpha", "night-shift", "8080"])
    for (let level = 1; level <= 12; level++) {
      const c = generateCourse(seed, level);
      assert.deepEqual(c, generateCourse(seed, level));
      assert.equal(c.dark, level % 4 === 0);
      assert.ok(footprintSupported(c, c.spawn));
      assert.ok(!blocked(c, c.spawn));
      // Follow the route with a bicycle-model controller (bounded steering, no teleports).
      let p = { ...c.spawn },
        lastSteering = 0,
        finished = false;
      for (let i = 0; i < 2000 && p.x < c.finish.x + 0.5; i++) {
        const target = c.route.find((q) => q.x > p.x + 7) ?? {
          x: c.length,
          z: 0,
        };
        const desired = Math.atan2(target.z - p.z, target.x - p.x),
          error = Math.atan2(
            Math.sin(desired - p.heading),
            Math.cos(desired - p.heading),
          );
        const steer = Math.max(
          -Math.PI / 6,
          Math.min(Math.PI / 6, Math.atan2(2 * 4.5 * Math.sin(error), 7)),
        );
        assert.ok(Math.abs(steer) <= Math.PI / 6 + 1e-8);
        lastSteering = steer;
        const h = (0.2 / 4.5) * Math.tan(steer),
          q = {
            x: p.x + 0.2 * Math.cos(p.heading + h / 2),
            z: p.z + 0.2 * Math.sin(p.heading + h / 2),
            heading: p.heading + h,
          };
        assert.ok(
          footprintSupported(c, q),
          `${seed}/${level} support at ${q.x}`,
        );
        assert.ok(!blocked(c, q), `${seed}/${level} obstacle`);
        if (crossedFinish(c, p, q)) finished = true;
        p = q;
      }
      assert.ok(finished, `drivable finish ${seed}/${level}`);
    }
});

test("unobstructed maximum/minimum distances stop exactly, and stop cancels earlier next-tick effects", () => {
  const { g, ticks, events } = fixture();
  flat(g);
  const long = g.admit(body("forward", "long", { distance: 20 }));
  ticks(60);
  assert.ok(Math.abs(g.world.cart.x - 20) < 1e-6);
  assert.equal(g.results.get(long.id).status, "completed");
  ticks(20);
  assert.ok(Math.abs(g.world.cart.x - 20) < 1e-6);
  const short = g.admit(body("reverse", "short", { distance: 1 }));
  ticks(3);
  assert.ok(Math.abs(g.world.cart.x - 19) < 1e-6);
  assert.equal(g.results.get(short.id).status, "completed");
  const light = g.admit(body("lights", "light")),
    horn = g.admit(body("honk", "horn"));
  g.admit(body("stop", "stop"));
  ticks(1);
  assert.equal(g.world.lights, false);
  assert.equal(g.results.get(light.id).status, "cancelled");
  assert.equal(g.results.get(horn.id).status, "cancelled");
  assert.equal(events.filter((e) => e.type === "honk").length, 0);
});
test("finish rejects a crossing whose center is supported but footprint overhangs an edge", () => {
  const { g } = fixture();
  flat(g);
  g.world.course.platforms = [
    { x: 0, z: 0, length: 12, width: 20, heading: 0 },
  ];
  g.world.course.finish = { x: 4, z: 0, width: 10, heading: 0 };
  assert.equal(
    crossedFinish(
      g.world.course,
      { x: 3.9, z: 0, heading: 0 },
      { x: 4.1, z: 0, heading: 0 },
    ),
    false,
  );
});

test("varied obstacles include the center, reserve 1.5-cart clearance and retain all three driveable templates", () => {
  for (const seed of ["department", "alpha", "night-shift", "8080"])
    for (let level = 1; level <= 12; level++) {
      const c = generateCourse(seed, level);
      assert.ok(!c.fallback, `${seed}/${level}: no empty fallback`);
      assert.ok(c.obstacles.length >= 3);
      assert.ok(
        c.obstacles.some((o) => {
          const platform = c.platforms.reduce((best, p) =>
            Math.abs(p.x - o.x) < Math.abs(best.x - o.x) ? p : best,
          );
          return Math.abs(o.z - platform.z) < 2;
        }),
        `${seed}/${level}: center obstacle`,
      );
      for (let i = 0; i < c.obstacles.length; i++)
        for (let j = i + 1; j < c.obstacles.length; j++) {
          const a = c.obstacles[i],
            b = c.obstacles[j];
          const gap = Math.hypot(
            Math.max(0, Math.abs(a.x - b.x) - (a.length + b.length) / 2),
            Math.max(0, Math.abs(a.z - b.z) - (a.width + b.width) / 2),
          );
          assert.ok(
            gap >= CART.length * 1.5 - 1e-8,
            `${seed}/${level}: obstacle edge gap`,
          );
        }
    }
});

test("advancing a level turns headlights off; same-level restart/fall and process restart preserve them", () => {
  const { g } = fixture();
  g.world.lights = true;
  g.admin("restart");
  assert.equal(g.world.lights, true);
  g.admin("skip");
  assert.equal(g.world.lights, false);
  g.world.lights = true;
  g.nextLevel(true);
  assert.equal(g.world.lights, false);
});

test("battery starts only on actual movement, drains while stopped, and pauses with the administrator", () => {
  const { g, ticks } = fixture();
  flat(g);
  g.world.lights = true;
  g.step(600);
  assert.equal(g.world.battery.remainingMs, 420000);
  assert.equal(g.world.battery.started, false);
  g.admit(body("steerLeft"));
  ticks(1);
  assert.equal(g.world.battery.started, false);
  g.admit(body("forward", "driver", { distance: 1 }));
  ticks(4);
  assert.equal(g.world.battery.started, true);
  const before = g.world.battery.remainingMs;
  g.step(60);
  assert.ok(
    Math.abs(before - g.world.battery.remainingMs - 60000 * 1.25) < 0.001,
  );
  const paused = g.world.battery.remainingMs;
  g.admin("pause");
  g.step(600);
  assert.equal(g.world.battery.remainingMs, paused);
  g.admin("resume");
  g.world.lights = false;
  g.step(1);
  assert.equal(g.world.battery.remainingMs, paused - 1000);
});

test("battery provides seven minutes or 5.6 with lights, then recharges/respawns without a fall or stale drive", () => {
  for (const [lights, seconds] of [
    [false, 420],
    [true, 336],
  ]) {
    const { g, advance, ticks } = fixture();
    flat(g);
    g.world.lights = lights;
    g.world.battery.started = true;
    const falls = g.world.falls,
      level = g.world.level,
      attempt = g.world.attemptId;
    g.step(seconds - 1);
    assert.equal(g.world.phase, "ACTIVE");
    const pending = g.admit(body("forward", "waiting", { distance: 20 }));
    g.step(1.01);
    assert.equal(g.world.phase, "RECHARGING");
    assert.equal(g.results.get(pending.id).status, "cancelled");
    assert.equal(g.world.battery.remainingMs, 0);
    err(() => g.admin("skip"), 409, "TRANSITION_IN_PROGRESS");
    advance(2001);
    ticks(1);
    assert.equal(g.world.phase, "ACTIVE");
    assert.equal(g.world.level, level);
    assert.equal(g.world.falls, falls);
    assert.notEqual(g.world.attemptId, attempt);
    assert.equal(g.world.cart.x, g.world.course.spawn.x);
    assert.deepEqual(g.world.battery, { started: false, remainingMs: 420000 });
  }
});

test("blocked movement does not start the battery; level advancement recharges it", () => {
  const { g, ticks } = fixture();
  flat(g);
  g.world.course.obstacles = [
    { x: 3.6, z: 0, heading: 0, length: 0.2, width: 10 },
  ];
  g.admit(body("forward"));
  ticks(1);
  assert.equal(g.world.battery.started, false);
  g.world.battery = { started: true, remainingMs: 120000 };
  g.admin("skip");
  assert.deepEqual(g.world.battery, {
    started: false,
    remainingMs: batteryCapacity(2),
  });
});

test("battery checkpoints and process replacement preserve remaining charge; old saved worlds upgrade safely", () => {
  const { g, store, advance } = fixture();
  flat(g);
  g.world.battery.started = true;
  advance(5001);
  g.step(5);
  assert.equal(store.load().battery.remainingMs, 415000);
  const restored = new Game(store, config());
  assert.equal(restored.world.battery.started, true);
  assert.equal(restored.world.battery.remainingMs, 415000);
  delete restored.world.battery;
  restored.persist();
  const legacy = new Game(store, config());
  assert.deepEqual(legacy.world.battery, {
    started: false,
    remainingMs: 420000,
  });
});

test("after level five, no supported collision-free straight drive connects spawn and finish", () => {
  for (const seed of ["department", "alpha", "night-shift", "8080"])
    for (let level = 6; level <= 18; level++) {
      const course = generateCourse(seed, level);
      assert.equal(
        hasStraightDrive(course),
        false,
        `${seed}/${level}: direct finish lane`,
      );
      assert.ok(
        !course.fallback,
        `${seed}/${level}: generated challenge rather than fallback`,
      );
    }
});

test("platform joins cover the full usable cross-section without an unintended slit at the starting bend", () => {
  for (const seed of ["department", "alpha", "night-shift"])
    for (let level = 1; level <= 6; level++) {
      const c = generateCourse(seed, level);
      for (let i = 1; i < c.platforms.length; i++) {
        const a = c.platforms[i - 1],
          b = c.platforms[i];
        if (a.shape === "circle" || b.shape === "circle") continue;
        const delta = b.heading - a.heading;
        let joint;
        if (Math.abs(Math.sin(delta)) < 1e-8)
          joint = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
        else {
          const t =
            ((b.x - a.x) * Math.sin(b.heading) -
              (b.z - a.z) * Math.cos(b.heading)) /
            Math.sin(delta);
          joint = {
            x: a.x + t * Math.cos(a.heading),
            z: a.z + t * Math.sin(a.heading),
          };
        }
        const angle = a.heading + delta / 2,
          half = a.width * 0.49;
        for (let offset = -half; offset <= half; offset += 0.5)
          for (const along of [-0.5, 0, 0.5]) {
            const point = {
              x: joint.x - Math.sin(angle) * offset + Math.cos(angle) * along,
              z: joint.z + Math.cos(angle) * offset + Math.sin(angle) * along,
            };
            assert.ok(
              supported(c, point),
              `${seed}/${level}: seam at ${joint.x}`,
            );
          }
      }
    }
});

test("circular start pad repairs saved entrance gaps with matching polygon support and no progress reset", () => {
  const store = new Store(":memory:"),
    initial = new Game(store, config());
  const legacy = structuredClone(initial.world);
  delete legacy.course.startPadVersion;
  legacy.course.platforms = [
    { x: -6, z: 0, length: 12, width: 40, heading: 0 },
    { x: 6, z: 2, length: 12, width: 40, heading: 0.4 },
    ...legacy.course.platforms.filter((p) => !p.shape && p.x > 10),
  ];
  const slit = { x: 0.5, z: -19 };
  assert.equal(supported(legacy.course, slit), false);
  legacy.level = 7;
  legacy.falls = 3;
  legacy.battery = { started: true, remainingMs: 123456 };
  store.save(legacy, { key: "name:driver", name: "Driver", acceptedCount: 8 });
  const restored = new Game(store, config());
  const pad = restored.world.course.platforms[0];
  assert.equal(pad.shape, "circle");
  assert.equal(supported(restored.world.course, slit), true);
  assert.equal(restored.world.runId, legacy.runId);
  assert.equal(restored.world.levelInstanceId, legacy.levelInstanceId);
  assert.equal(restored.world.level, 7);
  assert.equal(restored.world.falls, 3);
  assert.deepEqual(restored.world.battery, legacy.battery);
  assert.deepEqual(restored.world.course.obstacles, legacy.course.obstacles);
  assert.deepEqual(restored.world.course.route, legacy.course.route);
  assert.deepEqual(restored.world.course.finish, legacy.course.finish);
  assert.equal(restored.players.get("name:driver").acceptedCount, 8);
  // Check vertices and edge midpoints of the exact 64-sided rendered polygon.
  const step = (2 * Math.PI) / pad.segments;
  for (let i = 0; i < pad.segments; i++) {
    for (const fraction of [0, 0.5]) {
      const angle = (i + fraction) * step;
      const radius = fraction ? pad.radius * Math.cos(step / 2) : pad.radius;
      const point = (scale) => ({
        x: pad.x + radius * scale * Math.cos(angle),
        z: pad.z + radius * scale * Math.sin(angle),
      });
      assert.equal(contains(pad, point(0.99999)), true);
      assert.equal(contains(pad, point(1.00001)), false);
    }
  }
  const repaired = structuredClone(restored.world.course);
  assert.equal(installCircularStart(restored.world.course), false);
  assert.deepEqual(restored.world.course, repaired);
  const restarted = new Game(store, config());
  assert.deepEqual(restarted.world.course, repaired);
  store.close();
});

test("battery decreases by level to a five-minute floor, four minutes with lights", () => {
  assert.equal(batteryCapacity(1), 420000);
  assert.equal(batteryCapacity(10), 300000);
  assert.equal(batteryCapacity(100), 300000);
  const { g, advance } = fixture();
  g.world.level = 10;
  g.world.battery = { remainingMs: 300000, started: true };
  g.world.lights = true;
  g.step(239);
  assert.equal(g.world.phase, "ACTIVE");
  g.step(1);
  assert.equal(g.world.phase, "RECHARGING");
  advance(2001);
  g.step();
  assert.equal(g.world.battery.remainingMs, 300000);
});

test("goose counts executed honks per level, survives restarts as consumed, and remains once per run", () => {
  const { g, advance, ticks, store } = fixture();
  for (let i = 0; i < 19; i++) {
    g.admit(body("honk"));
    ticks(1);
    advance(1100);
  }
  assert.equal(g.world.goose.honks, 19);
  const retry = body("honk");
  retry.requestId = "twentieth-honk";
  g.admit(retry);
  g.admit(retry);
  ticks(1);
  assert.equal(g.world.goose.used, true);
  assert.equal(g.world.goose.stage, "walking");
  assert.equal(g.world.goose.honks, 20);
  err(() => g.admit(body("forward")), 409, "GOOSE_DRIVING");
  const restored = new Game(store, config());
  assert.equal(restored.world.goose.used, true);
  assert.equal(restored.world.goose.stage, "idle");
  g.admin("stop");
  g.admin("skip");
  assert.equal(g.world.goose.honks, 0);
  assert.equal(g.world.goose.used, true);
  g.admin("newRun");
  assert.equal(g.world.goose.used, false);
});

test("goose rescue drives the real cart safely through obstacle courses and persists its award across new games", () => {
  for (const level of [1, 4, 6, 10, 12]) {
    const { g, advance, store } = fixture();
    g.world.level = level;
    g.world.course = generateCourse("department", level);
    g.respawn();
    g.summonGoose();
    const start = g.world.cart.x;
    for (let i = 0; i < 6000 && g.world.phase !== "SUCCESS"; i++) {
      advance(1000 / 60);
      g.step();
      assert.equal(g.world.falls, 0);
      assert.equal(blocked(g.world.course, g.world.cart), false);
    }
    assert.equal(g.world.phase, "SUCCESS", `goose finishes level ${level}`);
    assert.ok(g.world.cart.x > start);
    assert.equal(g.state().gooseAchievement, true);
    g.admin("newRun");
    assert.equal(g.world.goose.used, false);
    assert.equal(g.state().gooseAchievement, true);
    const restored = new Game(store, config());
    assert.equal(restored.state().gooseAchievement, true);
  }
});

test("goose backs up from a reversed heading, pauses safely, and respects emergency stop", async () => {
  const { gooseRoute } = await import("../src/goose.mjs");
  const course = generateCourse("alpha", 6),
    gen = gooseRoute(course, { ...course.spawn, heading: Math.PI });
  let result;
  do {
    result = gen.next();
  } while (!result.done);
  assert.ok(result.value.length);
  assert.ok(result.value.some((p) => p.travel < 0));
  assert.ok(
    result.value.every(
      (p) => footprintSupported(course, p) && !blocked(course, p),
    ),
  );
  const { g, advance } = fixture();
  g.summonGoose();
  g.admin("pause");
  advance(60000);
  g.step();
  assert.equal(g.world.goose.stage, "walking");
  g.admin("resume");
  g.admin("stop");
  assert.equal(g.world.goose.stage, "idle");
  assert.equal(g.world.goose.used, true);
});

test("suppressed horns and cancelled horn presses do not advance the goose counter", () => {
  const { g, ticks, store } = fixture();
  const a = g.admit(body("honk", "A")),
    b = g.admit(body("honk", "B"));
  ticks(1);
  assert.equal(g.results.get(a.id).status, "completed");
  assert.equal(g.results.get(b.id).status, "suppressed");
  assert.equal(g.world.goose.honks, 1);
  assert.equal(store.load().goose.honks, 1);
  g.admit(body("honk", "C"));
  g.admit(body("stop", "D"));
  ticks(1);
  assert.equal(g.world.goose.honks, 1);
});

test("goose availability renews per ten-level band without carryover and admin reset preserves play", () => {
  const { g, store } = fixture();
  const run = g.world.runId,
    attempt = g.world.attemptId;
  g.gooseAchievement = true;
  store.saveSetting("gooseAchievement", true);
  g.world.goose.used = true;
  g.world.goose.honks = 20;
  for (let i = 1; i < 10; i++) g.admin("skip");
  assert.equal(g.world.level, 10);
  assert.equal(g.state().goose.available, false);
  assert.equal(g.state().goose.bandStart, 1);
  g.admin("skip");
  assert.equal(g.world.level, 11);
  assert.equal(g.state().goose.available, true);
  assert.equal(g.state().goose.bandEnd, 20);
  assert.equal(g.world.goose.honks, 0);
  g.world.goose.used = true;
  g.world.goose.honks = 19;
  const before = {
    level: g.world.level,
    attempt: g.world.attemptId,
    falls: g.world.falls,
  };
  g.admin("resetGoose");
  assert.equal(g.state().goose.available, true);
  assert.equal(g.world.goose.honks, 0);
  assert.equal(g.world.level, before.level);
  assert.equal(g.world.attemptId, before.attempt);
  assert.equal(g.world.falls, before.falls);
  assert.equal(g.world.runId, run);
  assert.equal(g.state().gooseAchievement, true);
  for (let i = 11; i < 21; i++) g.admin("skip");
  assert.equal(g.world.level, 21);
  assert.equal(g.state().goose.bandStart, 21);
  assert.equal(g.world.goose.used, false);
  g.summonGoose();
  err(() => g.admin("resetGoose"), 409, "GOOSE_ACTIVE");
  g.admin("stop");
  g.admin("resetGoose");
  const restored = new Game(store, config());
  assert.equal(restored.world.goose.bandStart, 21);
  assert.equal(restored.world.goose.used, false);
  assert.equal(restored.state().gooseAchievement, true);
});

test("sand slows forward more than reverse without changing distance, cooldown, steering or falls", () => {
  const make = () => {
    const f = fixture({ cooldownMs: 5000 });
    flat(f.g);
    f.g.world.course.surfaces = [
      {
        kind: "sand",
        x: 0,
        z: 0,
        rx: 40,
        rz: 40,
        points: [
          { x: -40, z: -40 },
          { x: 40, z: -40 },
          { x: 40, z: 40 },
          { x: -40, z: 40 },
        ],
        forwardMultiplier: 0.25,
        reverseMultiplier: 0.5,
      },
    ];
    return f;
  };
  const f = make(),
    r = make();
  const a = f.g.admit(body("forward", "driver", { distance: 20 })),
    b = r.g.admit(body("reverse", "driver", { distance: 20 }));
  f.ticks(60);
  r.ticks(60);
  assert.ok(Math.abs(f.g.world.cart.x - 5) < 1e-6);
  assert.ok(Math.abs(r.g.world.cart.x + 10) < 1e-6);
  assert.equal(f.g.state().terrain.kind, "sand");
  assert.equal(f.g.world.falls, 0);
  assert.equal(r.g.world.falls, 0);
  err(() => f.g.admit(body("forward", "driver")), 429, "USER_COOLDOWN");
  f.ticks(180);
  r.ticks(60);
  assert.equal(f.g.results.get(a.id).status, "completed");
  assert.equal(r.g.results.get(b.id).status, "completed");
  assert.ok(Math.abs(f.g.world.cart.x - 20) < 1e-6);
  assert.ok(Math.abs(r.g.world.cart.x + 20) < 1e-6);
});

test("earned finish renews the next goose band; unused allowance does not accumulate", () => {
  const { g, advance } = fixture();
  for (let i = 1; i < 10; i++) g.admin("skip");
  g.world.goose.used = false;
  g.world.goose.honks = 19;
  g.transition("SUCCESS");
  advance(3001);
  g.step();
  assert.equal(g.world.level, 11);
  assert.equal(g.world.completions, 1);
  assert.equal(g.world.goose.honks, 0);
  assert.equal(g.world.goose.used, false);
  g.summonGoose();
  g.admin("stop");
  assert.equal(g.world.goose.used, true);
  for (let i = 11; i < 20; i++) g.admin("skip");
  assert.equal(g.world.level, 20);
  assert.equal(g.world.goose.used, true);
  g.admin("skip");
  assert.equal(g.world.level, 21);
  assert.equal(g.world.goose.used, false);
});
test("solid cup markers block actual admitted movement without a fall", () => {
  const { g, ticks } = fixture();
  flat(g);
  g.world.course.obstacles = [
    {
      kind: "hole",
      shape: "circle",
      radius: 2,
      x: 10,
      z: 0,
      length: 4,
      width: 4,
      segments: 64,
    },
  ];
  const c = g.admit(body("forward", "Cup test", { distance: 20 }));
  ticks(120);
  assert.equal(g.results.get(c.id).status, "blocked");
  assert.ok(
    g.results.get(c.id).actualDistance >= 4.4 &&
      g.results.get(c.id).actualDistance < 4.6,
  );
  assert.equal(g.world.falls, 0);
});

test("goose pause freezes stage time and resumes without restarting the approach", () => {
  const { g, advance } = fixture();
  g.summonGoose();
  advance(1200);
  g.step();
  g.admin("pause");
  const pausedAt = g.world.goose.pausedAt;
  assert.equal(pausedAt - g.world.goose.since, 1200);
  advance(60000);
  g.step();
  assert.equal(g.world.goose.stage, "walking");
  g.admin("resume");
  assert.equal(g.now() - g.world.goose.since, 1200);
  assert.equal(g.world.goose.pausedAt, undefined);
  advance(3200);
  g.step();
  assert.equal(g.world.goose.stage, "walking");
  advance(101);
  g.step();
  assert.equal(g.world.goose.stage, "boarding");
  g.admin("pause");
  g.admin("stop");
  assert.equal(g.world.goose.pausedAt, undefined);
});
