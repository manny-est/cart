import test from 'node:test';
import assert from 'node:assert/strict';
import {Game} from '../src/game.mjs';
import {Store} from '../src/store.mjs';
import {Runtime} from '../src/runtime.mjs';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {defaultPolicy,validatePolicy} from '../src/control-policy.mjs';
const body=(command,params={},id)=>({requestId:id,payload:{command,user:'Guest',...params}});
test('exact unit locks reject conflict before charging cooldown and omitted values bind at admission',()=>{
 const store=new Store(':memory:'),g=new Game(store,{cooldownMs:5000,useUserGuid:false});
 g.policy=validatePolicy({moveDistance:7,moveLocked:true,steering:3,steeringLocked:true});
 assert.throws(()=>g.admit(body('forward',{distance:5})),e=>e.error==='CONTROL_VALUE_LOCKED');
 assert.equal(g.players.size,0);
 const r=g.admit(body('forward',{},'x'));assert.equal(g.queue[0].p.distance,7);
 assert.equal(g.admit(body('forward',{},'x')),r);
 store.close();
});
test('steering centering remains zero under a locked increment',()=>{
 const store=new Store(':memory:'),g=new Game(store,{cooldownMs:0,useUserGuid:false});
 g.policy={...defaultPolicy(),steering:3,steeringLocked:true};
 g.world.cart.steering=20;g.admit(body('steerCenter'));g.step();assert.equal(g.world.cart.steering,0);
 store.close();
});
test('consumed co-op rescue survives levels 2 through 10 and repeated safe process replacement; next band grants once',()=>{
 const store=new Store(':memory:');let g=new Game(store,{cooldownMs:0,useUserGuid:false});
 g.nextLevel();g.summonGoose();g.endGoose();
 for(let level=2;level<=10;level++){
  assert.equal(g.world.level,level);assert.equal(g.world.goose.used,true);
  g.admin('restart');assert.equal(g.world.goose.used,true);
  g=new Game(store,{cooldownMs:0,useUserGuid:false});assert.equal(g.world.goose.used,true);
  if(level<10)g.nextLevel();
 }
 g.nextLevel();assert.equal(g.world.level,11);assert.equal(g.world.goose.used,false);assert.equal(g.world.goose.honks,0);
 for(let i=0;i<10;i++)g.nextLevel();assert.equal(g.world.goose.bandStart,21);assert.equal(g.world.goose.used,false);
 store.close();
});

test('co-op policy transition completes the original move, cancels incompatible pending work and preserves spent cooldown durably', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'cart-policy-transition-'));
  let store = new Store(join(dir, 'cart.sqlite')), now = 100000;
  t.after(() => { store.close(); rmSync(dir, { recursive: true, force: true }); });
  const config = { cooldownMs: 5000, useUserGuid: false }, runtime = new Runtime(store, config, { now: () => now });
  const tick = (count) => { for (let i = 0; i < count; i++) { now += 1000 / 60; runtime.step(); } };
  runtime.world.course = { ...runtime.world.course, platforms: [{ x: 0, z: 0, length: 1000, width: 1000, heading: 0 }], obstacles: [], surfaces: [], spawn: { x: 0, z: 0, heading: 0 }, finish: { x: 400, z: 0, width: 20, heading: 0 } };
  Object.assign(runtime.world.cart, { x: 0, z: 0, heading: 0, steering: 0 });
  const moving = runtime.admit({ payload: { command: 'forward', user: 'Moving player', distance: 12 } });
  const queued = runtime.admit({ payload: { command: 'forward', user: 'Queued player', distance: 9 } });
  tick(6);
  assert.ok(runtime.world.cart.x > 1 && runtime.world.cart.x < 3);
  const movingNext = runtime.players.get('name:moving player').nextAllowedAt, queuedNext = runtime.players.get('name:queued player').nextAllowedAt;
  runtime.setPolicy({ moveDistance: 7, moveLocked: true });
  assert.equal(runtime.results.get(queued.id).status, 'cancelled');
  assert.equal(runtime.results.get(queued.id).reason, 'control_policy_changed');
  tick(90);
  assert.equal(runtime.results.get(moving.id).status, 'completed');
  assert.ok(Math.abs(runtime.results.get(moving.id).actualDistance - 12) < 1e-7);
  assert.ok(Math.abs(runtime.world.cart.x - 12) < 1e-7, 'The cancelled nine-unit movement must never execute');
  assert.equal(runtime.results.get(queued.id).actualDistance, 0);
  assert.equal(runtime.players.get('name:moving player').nextAllowedAt, movingNext);
  assert.equal(runtime.players.get('name:queued player').nextAllowedAt, queuedNext);
  assert.throws(() => runtime.admit({ payload: { command: 'forward', user: 'Queued player' } }), (e) => e.error === 'USER_COOLDOWN');
  const next = runtime.admit({ payload: { command: 'forward', user: 'New player' } }); tick(30);
  assert.equal(runtime.results.get(next.id).status, 'completed');
  assert.ok(Math.abs(runtime.world.cart.x - 19) < 1e-7, 'New omitted distance must use the new seven-unit lock');
  runtime.persist(); store.close(); store = new Store(join(dir, 'cart.sqlite'));
  const restored = new Runtime(store, config, { now: () => now });
  assert.equal(restored.policy.moveDistance, 7); assert.equal(restored.policy.moveLocked, true);
  assert.equal(restored.players.get('name:moving player').nextAllowedAt, movingNext);
  assert.equal(restored.players.get('name:queued player').nextAllowedAt, queuedNext);
  assert.equal(restored.players.get('name:queued player').acceptedCount, 1);
});

test('consumed co-op allowance survives actual fall and earned same-band finish before safe replacement', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'cart-consumed-band-'));
  let store = new Store(join(dir, 'cart.sqlite')), now = 100000;
  t.after(() => { store.close(); rmSync(dir, { recursive: true, force: true }); });
  const config = { cooldownMs: 0, useUserGuid: false }; let runtime = new Runtime(store, config, { now: () => now });
  const tick = (count) => { for (let i = 0; i < count; i++) { now += 1000 / 60; runtime.step(); } };
  runtime.admin('skip'); assert.equal(runtime.world.level, 2);
  for (let i = 0; i < 20; i++) { runtime.admit(body('honk', {}, `band-horn-${i}`)); tick(1); now += 1100; }
  assert.equal(runtime.world.goose.used, true); assert.equal(runtime.world.goose.honks, 20); runtime.admin('stop');
  runtime.world.course = { ...runtime.world.course, platforms: [{ x: 0, z: 0, length: 10, width: 20, heading: 0 }], obstacles: [], surfaces: [], spawn: { x: 0, z: 0, heading: 0 }, finish: { x: 80, z: 0, width: 20, heading: 0 } };
  Object.assign(runtime.world.cart, { x: 0, z: 0, heading: 0, steering: 0 });
  const attempt = runtime.world.attemptId;
  runtime.admit(body('forward', { distance: 20 })); tick(30);
  assert.equal(runtime.world.phase, 'FALLING'); assert.equal(runtime.world.falls, 1); assert.equal(runtime.state().goose.available, false);
  now += 2100; tick(1); assert.equal(runtime.world.phase, 'ACTIVE'); assert.notEqual(runtime.world.attemptId, attempt); assert.equal(runtime.world.goose.used, true);
  runtime.world.course.platforms = [{ x: 0, z: 0, length: 1000, width: 1000, heading: 0 }];
  runtime.world.course.finish = { x: 8, z: 0, width: 20, heading: 0 };
  Object.assign(runtime.world.cart, { x: 0, z: 0, heading: 0, steering: 0 });
  runtime.admit(body('forward', { distance: 20 })); tick(30);
  assert.equal(runtime.world.phase, 'SUCCESS'); assert.equal(runtime.world.goose.used, true);
  now += 3100; tick(1);
  assert.equal(runtime.world.level, 3); assert.equal(runtime.world.completions, 1); assert.equal(runtime.world.falls, 1); assert.equal(runtime.world.goose.honks, 0); assert.equal(runtime.state().goose.available, false);
  runtime.persist(); store.close(); store = new Store(join(dir, 'cart.sqlite')); runtime = new Runtime(store, config, { now: () => now });
  assert.equal(runtime.world.level, 3); assert.equal(runtime.world.goose.used, true); assert.equal(runtime.world.goose.bandStart, 1); assert.equal(runtime.world.completions, 1); assert.equal(runtime.world.falls, 1);
});

test('co-op genuinely unrouteable pre-drive pose refunds once with an explicit durable reason; stop never refunds', (t) => {
  const store = new Store(':memory:'); t.after(() => store.close());
  let now = 100000; const runtime = new Runtime(store, { cooldownMs: 0, useUserGuid: false }, { now: () => now });
  // An isolated platform cannot reach the distant finish using real support and
  // collision rules. The real bounded planner must establish the failure.
  runtime.world.course = { ...runtime.world.course, platforms: [{ x: 0, z: 0, length: 8, width: 5, heading: 0 }], obstacles: [], surfaces: [], spawn: { x: 0, z: 0, heading: 0 }, finish: { x: 100, z: 0, width: 20, heading: 0 } };
  Object.assign(runtime.world.cart, { x: 0, z: 0, heading: 0, steering: 0 });
  for (let i = 0; i < 20; i++) { runtime.admit(body('honk', {}, `refund-horn-${i}`)); now += 1100; runtime.step(); }
  for (let i = 0; i < 4000 && runtime.world.goose.stage !== 'idle'; i++) { now += 1000 / 60; runtime.step(); }
  assert.equal(runtime.world.goose.stage, 'idle'); assert.equal(runtime.world.goose.used, false); assert.equal(runtime.world.goose.honks, 19);
  assert.equal(runtime.world.goose.lastRefund.reason, 'unrouteable_before_driving'); assert.equal(store.load().goose.lastRefund.reason, 'unrouteable_before_driving');
  runtime.admit(body('honk', {}, 'summon-after-refund')); now += 1100; runtime.step();
  runtime.admin('stop'); assert.equal(runtime.world.goose.used, true); assert.equal(store.load().goose.used, true);
});
