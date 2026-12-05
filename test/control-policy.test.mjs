import test from 'node:test';
import assert from 'node:assert/strict';
import {Game} from '../src/game.mjs';
import {Store} from '../src/store.mjs';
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
