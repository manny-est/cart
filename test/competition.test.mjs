import test from 'node:test';
import assert from 'node:assert/strict';
import { Competition, generateCompetitiveCourse, validateCompetitiveCourse, contactTranslation } from '../src/competition.mjs';
import { CART, intersects, footprintSupported, blocked } from '../src/course.mjs';

const rules = { rounds: 5, roundMinutes: 8, moveDistance: 5, steering: 10, moveLocked: false, steeringLocked: false, gooseEnabled: false };
function fixture(overrides = {}) {
  let now = 100000, saved, sequence = 0;
  const events = [], outcomes = [];
  const e = new Competition({ now: () => now, persist: (s) => { saved = structuredClone(s); }, onEvent: (v) => events.push(v), ...overrides });
  const step = (seconds, dt = 1 / 60) => { for (let t = 0; t < seconds - 1e-8; t += dt) { now += dt * 1000; e.step(dt); } };
  const command = (id, command, parameters = {}, owner = id) => { const r = { id: Math.random().toString(), sequence: ++sequence, actualDistance: 0 }; e.enqueue(id, { command, ...parameters }, { r, owner, onOutcome: (status, reason) => outcomes.push({ id, status, reason, r }) }); return r; };
  const start = (extra = {}) => { e.start({ ...rules, ...extra }); step(3); assert.equal(e.world.phase, 'RACING'); };
  const flat = (width = 80) => { e.world.course = { ...e.world.course, platforms: [{ x: 60, z: 0, length: 200, width, heading: 0 }], obstacles: [], surfaces: [], finish: { x: 130, z: 0, width: 50, heading: 0 } }; };
  return { e, step, command, start, flat, events, outcomes, get saved() { return saved; } };
}
const body = (c) => ({ ...c.cart, ...CART });

test('competitive seed corpus has supported equal spawns, valid bounded-steering routes, shared neck and wide finish', () => {
  for (let seed = 0; seed < 30; seed++) {
    const course = generateCompetitiveCourse(`corpus-${seed}`, seed + 1);
    assert.ok(validateCompetitiveCourse(course));
    assert.equal(course.spawns.red.x, course.spawns.blue.x);
    assert.equal(course.spawns.red.z, -course.spawns.blue.z);
    assert.ok(!intersects({ ...course.spawns.red, ...CART }, { ...course.spawns.blue, ...CART }));
    assert.ok(course.platforms.some((p) => p.width === 14)); assert.ok(course.platforms.some((p) => p.width === 34));
    assert.equal(course.finish.width, 28); assert.equal(course.dark, (seed + 1) % 4 === 0);
    assert.equal(course.obstacles.length, 4); assert.ok(course.obstacles.some((p) => p.kind === 'hole'));
  }
});

test('scheduled 1, 5 and 20 round matches play all rounds, preserve results and reset independent round state', () => {
  for (const rounds of [1, 5, 20]) {
    const f = fixture(); f.start({ rounds });
    for (let round = 1; round <= rounds; round++) {
      assert.equal(f.e.world.round, round); const previous = f.e.world.roundId;
      f.e.world.carts[0].lights = true; f.e.world.carts[0].roundFalls = 2;
      f.e.finishRound(round % 2 ? 'red' : 'blue');
      if (round < rounds) { assert.equal(f.e.world.phase, 'ROUND_RESULT'); f.step(10); assert.equal(f.e.world.phase, 'COUNTDOWN'); assert.notEqual(f.e.world.roundId, previous); assert.ok(f.e.world.carts.every((c) => !c.lights && !c.roundFalls)); f.step(3); }
    }
    assert.equal(f.e.world.phase, 'MATCH_RESULT'); assert.equal(f.e.world.scores.red + f.e.world.scores.blue, rounds);
    assert.equal(f.e.world.winner, rounds % 2 ? 'red' : null);
    f.step(20); assert.equal(f.e.world.phase, 'MATCH_RESULT');
    f.e.start({ ...rules, rounds }); assert.equal(f.e.world.round, 1); assert.deepEqual(f.e.world.scores, { red: 0, blue: 0 });
  }
});

test('countdown rejects early driving and pauses freeze simulation timers', () => {
  const f = fixture(); f.e.start(rules); assert.throws(() => f.command('red', 'forward'), { error: 'INVALID_PHASE' });
  f.step(1); f.e.pause('host'); const snapshot = f.e.snapshot(); f.step(10); assert.deepEqual(f.e.snapshot(), snapshot);
  f.e.resume('host'); f.step(2); assert.equal(f.e.world.phase, 'RACING');
  f.command('red', 'forward'); f.step(.1); f.e.pause('host'); const r = f.e.world.remainingMs, b = f.e.world.carts[0].battery.remainingMs;
  f.step(10); assert.equal(f.e.world.remainingMs, r); assert.equal(f.e.world.carts[0].battery.remainingMs, b); assert.equal(f.e.queueDepth('red'), 0);
});

test('equal head-on carts block symmetrically at maximum command speed without tunneling', () => {
  const f = fixture(); f.start(); f.flat(); const [a, b] = f.e.world.carts;
  Object.assign(a.cart, { x: 20, z: 0, heading: 0 }); Object.assign(b.cart, { x: 36, z: 0, heading: Math.PI });
  f.command('red', 'forward', { distance: 20 }); f.command('blue', 'forward', { distance: 20 }); f.step(2);
  assert.ok(!intersects(body(a), body(b))); assert.ok(Math.abs((a.cart.x - 20) - (36 - b.cart.x)) < 1e-5); assert.ok(a.cart.x < b.cart.x);
  assert.ok(f.outcomes.every((r) => r.status === 'blocked')); assert.ok(f.events.some((e) => e.type === 'contact'));
});

test('rear pushing starts the stationary cart battery and respects static obstacles', () => {
  const f = fixture(); f.start(); f.flat(); const [a, b] = f.e.world.carts;
  Object.assign(a.cart, { x: 20, z: 0, heading: 0 }); Object.assign(b.cart, { x: 29, z: 0, heading: 0 });
  f.command('red', 'forward', { distance: 20 }); f.step(1);
  assert.ok(b.cart.x > 29); assert.equal(b.battery.started, true); assert.ok(!intersects(body(a), body(b)));
  f.e.world.course.obstacles = [{ x: b.cart.x + 7, z: 0, length: 4, width: 10, heading: 0 }];
  f.step(3); assert.ok(!blocked(f.e.world.course, a.cart)); assert.ok(!blocked(f.e.world.course, b.cart)); assert.ok(!intersects(body(a), body(b)));
});

test('side push knocks the opponent off the same edge, counts once, and opponent continues', () => {
  const f = fixture(); f.start(); f.flat(20); const [a, b] = f.e.world.carts;
  Object.assign(a.cart, { x: 20, z: 0, heading: Math.PI / 2 }); Object.assign(b.cart, { x: 20, z: 7, heading: Math.PI / 2 });
  f.command('red', 'forward', { distance: 20 }); f.step(1.1);
  assert.equal(b.phase, 'FALLING'); assert.equal(b.falls, 1); assert.equal(b.roundFalls, 1); assert.equal(f.e.world.phase, 'RACING');
  f.step(.2); assert.equal(b.falls, 1);
});

test('mirrored rear/side/reverse scenes and reversed cart iteration give identical physics', () => {
  for (const [heading, command] of [[0, 'forward'], [Math.PI / 2, 'forward'], [Math.PI, 'reverse']]) {
    const outcomes = [];
    for (const reversed of [false, true]) for (const mirror of [1, -1]) {
      const f = fixture(); f.start(); f.flat(); const [a, b] = f.e.world.carts;
      const h = heading * mirror;
      Object.assign(a.cart, { x: 20, z: 0, heading: h });
      const direction = command === 'reverse' ? -1 : 1;
      Object.assign(b.cart, { x: 20 + Math.cos(h) * 8 * direction, z: Math.sin(h) * 8 * direction, heading: h });
      if (reversed) f.e.world.carts.reverse(); f.command('red', command, { distance: 20 }); f.step(1);
      outcomes.push([a.cart.x, a.cart.z * mirror, b.cart.x, b.cart.z * mirror]);
      assert.ok(!intersects(body(a), body(b)));
    }
    for (const actual of outcomes) actual.forEach((value, i) => assert.ok(Math.abs(value - outcomes[0][i]) < 1e-5));
  }
});

test('per-cart stop, horn suppression and five-slot queues are independent', () => {
  const f = fixture(); f.start(); f.flat();
  for (let i = 0; i < 5; i++) f.command('red', 'forward');
  assert.throws(() => f.command('red', 'forward'), { error: 'QUEUE_BUSY' }); f.command('blue', 'forward');
  f.command('red', 'stop'); f.command('red', 'honk'); f.command('red', 'honk'); f.command('blue', 'honk'); f.step(.1);
  assert.equal(f.e.queueDepth('red'), 0); assert.ok(f.e.getCart('blue').cart.x > 0);
  assert.equal(f.outcomes.filter((v) => v.status === 'suppressed').length, 1);
  assert.equal(f.events.filter((v) => v.type === 'honk').length, 2);
});

test('cancelOwner removes only unstarted work and never redirects already executing movement', () => {
  const f = fixture(); f.start(); f.flat(); const r = f.command('red', 'forward', { distance: 20 }, 'guest'); f.step(.1);
  f.command('red', 'forward', {}, 'guest'); f.command('red', 'forward', {}, 'other'); f.e.cancelOwner('guest'); f.step(2);
  assert.equal(r.status, 'completed'); assert.equal(f.outcomes.filter((v) => v.reason === 'membership_changed').length, 1);
  assert.ok(f.e.getCart('red').cart.x >= 24.9);
});

test('safe respawn preserves charge and waits when all finite spawn positions are occupied', () => {
  const f = fixture(); f.start(); const a = f.e.getCart('red'), b = f.e.getCart('blue');
  const p = f.e.world.course.spawns.red; f.e.world.course.respawns.red = [p]; Object.assign(b.cart, p);
  a.phase = 'RESPAWNING'; a.battery.remainingMs = 123000; const attempt = a.attemptId;
  assert.equal(f.e.tryRespawn(a), false); assert.equal(a.phase, 'RESPAWNING'); assert.equal(a.attemptId, attempt);
  b.cart.x += 15; assert.equal(f.e.tryRespawn(a), true); assert.notEqual(a.attemptId, attempt); assert.equal(a.battery.remainingMs, 123000); assert.ok(!intersects(body(a), body(b))); assert.ok(footprintSupported(f.e.world.course, a.cart));
});

test('depletion recharges only one cart and the depleted cart remains physical', () => {
  const f = fixture(); f.start(); f.flat(); const [a, b] = f.e.world.carts;
  a.battery = { started: true, remainingMs: 1 }; f.command('blue', 'forward', { distance: 20 }); f.step(.1);
  assert.equal(a.phase, 'RECHARGING'); assert.equal(a.falls, 0); assert.ok(b.cart.x > 0);
  f.step(2); assert.equal(a.phase, 'ACTIVE'); assert.ok(a.battery.remainingMs > 290000); assert.equal(b.phase, 'ACTIVE'); assert.equal(a.falls, 0);
});

test('lights increase drain equally and host pause freezes both batteries', () => {
  const f = fixture(); f.start(); for (const c of f.e.world.carts) c.battery.started = true;
  f.e.world.carts[0].lights = true; const start = f.e.world.carts.map((c) => c.battery.remainingMs); f.step(1);
  assert.ok(Math.abs((start[0] - f.e.world.carts[0].battery.remainingMs) / (start[1] - f.e.world.carts[1].battery.remainingMs) - 1.25) < 1e-8);
  f.e.pause(); const saved = f.e.world.carts.map((c) => c.battery.remainingMs); f.step(5); assert.deepEqual(f.e.world.carts.map((c) => c.battery.remainingMs), saved);
});

test('same-tick finishes draw, sole finish wins once, final allowed step beats timeout', () => {
  for (const both of [false, true]) {
    const f = fixture(); f.start({ rounds: 1 }); f.flat();
    for (const c of f.e.world.carts) Object.assign(c.cart, { x: c.id === 'blue' && !both ? 20 : 129.9, z: c.id === 'red' ? -5 : 5, heading: 0 });
    f.e.world.remainingMs = 1; f.command('red', 'forward'); if (both) f.command('blue', 'forward'); f.step(1 / 60);
    assert.equal(f.e.world.phase, 'MATCH_RESULT'); assert.equal(f.e.world.result.winner, both ? null : 'red'); assert.equal(f.e.world.scores.red, both ? 0 : 1);
    f.step(1); assert.equal(f.e.world.scores.red, both ? 0 : 1);
  }
});

test('timeout draws and aborted match has no winner, empty-team intermission waits', () => {
  let teams = true; const f = fixture({ hasTeams: () => teams }); f.start(); f.e.world.remainingMs = 1; f.step(1 / 60);
  assert.equal(f.e.world.result.reason, 'timeout'); assert.deepEqual(f.e.world.scores, { red: 0, blue: 0 });
  teams = false; f.step(10); assert.equal(f.e.world.phase, 'INTERMISSION'); f.step(10); assert.equal(f.e.world.round, 1);
  teams = true; f.step(.1); assert.equal(f.e.world.phase, 'COUNTDOWN'); f.e.endMatch(); assert.equal(f.e.world.aborted, true); assert.equal(f.e.world.winner, null);
});

test('default goose disabled is authoritative; enabling reserves each team budget durably and forcing off preserves consumption', () => {
  const f = fixture(); f.start(); const red = f.e.getCart('red'); red.goose.honks = 19;
  assert.equal(f.e.summonGoose(red), false); assert.equal(red.goose.used, false);
  f.command('red', 'honk'); f.step(.1); assert.equal(red.goose.stage, 'idle'); assert.equal(red.goose.honks, 19);
  f.e.endMatch(); f.start({ gooseEnabled: true }); const a = f.e.getCart('red'), b = f.e.getCart('blue'); a.goose.honks = 19;
  f.command('red', 'honk'); f.step(.1); assert.equal(a.goose.used, true); assert.equal(b.goose.used, false); assert.equal(f.saved.carts.find((c) => c.id === 'red').goose.used, true);
  assert.equal(f.e.summonGoose(a), false); f.e.forceGooseOff(); assert.equal(a.goose.stage, 'idle'); assert.equal(a.goose.used, true); assert.equal(f.e.summonGoose(b), false);
});

test('enabled goose allowances persist through rounds and renew independently at ten-round bands', () => {
  const f = fixture(); f.start({ rounds: 20, gooseEnabled: true }); const a = f.e.getCart('red'); a.goose.used = true;
  for (let i = 1; i <= 10; i++) { assert.equal(f.e.getCart('red').goose.used, true); f.e.finishRound(null); f.step(10); f.step(3); }
  assert.equal(f.e.world.round, 11); assert.equal(f.e.getCart('red').goose.used, false); assert.equal(f.e.getCart('red').goose.bandStart, 11);
});

test('rescue driving remains physical and stalled rescue terminates consumed after five simulation seconds', () => {
  const f = fixture(); f.start({ gooseEnabled: true }); f.flat(); const c = f.e.getCart('red');
  c.goose = { used: true, stage: 'driving', bandStart: 1, honks: 20, elapsedMs: 0, stallMs: 0, moved: true, drivingStarted: true };
  f.e.paths.set('red', [{ ...c.cart, x: c.cart.x + .5, travel: .5, steering: 0 }]);
  f.e.world.course.obstacles = [{ x: c.cart.x + 5.5, z: c.cart.z, length: 4, width: 6, heading: 0 }];
  f.step(5.2); assert.equal(c.goose.stage, 'idle'); assert.equal(c.goose.used, true); assert.ok(f.events.some((e) => e.type === 'gooseStalled'));
});

test('restart recovery preserves score/timer/battery/budgets with fresh attempts and paused phase', () => {
  for (const phase of ['RACING', 'COUNTDOWN', 'PAUSED', 'ROUND_RESULT', 'MATCH_RESULT']) {
    const f = fixture(); f.start({ gooseEnabled: true }); f.e.world.carts[0].goose.used = true; f.e.world.carts[0].battery.remainingMs = 123456;
    f.e.world.remainingMs = 100000;
    if (phase === 'COUNTDOWN') { f.e.world.phase = phase; f.e.world.countdownRemainingMs = 555; }
    if (phase === 'PAUSED') f.e.pause('host');
    if (phase === 'ROUND_RESULT') f.e.finishRound('red');
    if (phase === 'MATCH_RESULT') { f.e.world.round = 5; f.e.finishRound('red'); }
    const original = f.e.snapshot(), restored = new Competition({ saved: original });
    assert.deepEqual(restored.world.scores, original.scores); assert.equal(restored.world.remainingMs, original.remainingMs); assert.equal(restored.world.carts[0].battery.remainingMs, 123456); assert.equal(restored.world.carts[0].goose.used, true); assert.notEqual(restored.world.carts[0].attemptId, original.carts[0].attemptId);
    assert.equal(restored.world.phase, phase === 'MATCH_RESULT' ? 'MATCH_RESULT' : 'PAUSED');
    if (phase === 'COUNTDOWN') assert.equal(restored.world.countdownRemainingMs, 3000);
    if (phase === 'ROUND_RESULT') { restored.resume(); restored.step(.1); assert.equal(restored.world.scores.red, 1); }
  }
});

test('admin pause survives end/restart and host cannot clear or start around it', () => {
  const f = fixture(); f.start(); f.e.pause('admin'); assert.throws(() => f.e.resume('host'), { error: 'ADMIN_PAUSED' }); f.e.endMatch(); assert.throws(() => f.e.start(rules), { error: 'ADMIN_PAUSED' });
  const restored = new Competition({ saved: f.e.snapshot() }); assert.equal(restored.world.pauseAuthority, 'admin'); assert.throws(() => restored.resume('host'), { error: 'ADMIN_PAUSED' }); restored.resume('admin'); assert.equal(restored.world.phase, 'LOBBY'); restored.start(rules);
});

test('frozen rules reject configuration while paused and old attempts do not execute in new rounds', () => {
  const f = fixture(); f.start(); f.command('red', 'forward'); f.e.pause(); assert.throws(() => f.e.configure({ moveDistance: 10 }), { error: 'RULES_FROZEN' }); f.e.resume(); f.e.endRound(); f.step(10); f.step(3); f.step(1); assert.equal(f.e.getCart('red').cart.x, 0); assert.equal(f.e.world.rules.moveDistance, 5);
});
