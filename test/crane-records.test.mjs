import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Store} from '../src/store.mjs';
import {Crane,CRANE_DEFAULTS} from '../src/crane.mjs';
import {craneRecordKey} from '../src/crane-records.mjs';
const tick=(c,s)=>{for(let i=0;i<s*60;i++)c.step(1/60)};
function completed(){
 const c=new Crane({policy:{...CRANE_DEFAULTS,target:1}});c.start({participants:1});tick(c,3.2);
 const b=[...c.bodies.values()][0],p=c.w.job.reference[0];b.position.set(p.x,1,p.z);b.velocity.setZero();b.angularVelocity.setZero();
 tick(c,2.2);assert.equal(c.w.phase,'SUCCESS');return c.snapshot();
}
const clone=s=>JSON.parse(JSON.stringify(s));

test('crew record identity binds gameplay geometry, effective rules and cooldown, ignoring revision metadata',()=>{
 const s=completed(),key=craneRecordKey(s.job,s.rules,5000);
 assert.equal(key,craneRecordKey(s.job,{...s.rules,revision:999},5000));
 assert.notEqual(key,craneRecordKey(s.job,s.rules,0));
 assert.notEqual(key,craneRecordKey(s.job,{...s.rules,horizontalLocked:!s.rules.horizontalLocked},5000));
 assert.notEqual(key,craneRecordKey({...s.job,seed:'different-job'},s.rules,5000));
 assert.notEqual(key,craneRecordKey({...s.job,deck:{...s.job.deck,maxX:s.job.deck.maxX+1}},s.rules,5000));
});
test('time and low-loss bests update independently and a result receipt can never count twice',()=>{
 const store=new Store(':memory:');try{
 const first=completed();first.elapsedMs=5000;first.result.lost=1;first.lost=1;
 let r=store.saveCrane(first);assert.equal(r.records.eligible,true);assert.equal(r.records.previous,null);
 store.saveCrane(first);assert.equal(store.craneRecord(first.runInfo.key).wins,1);
 const second=completed();second.elapsedMs=4000;second.result.lost=2;second.lost=2;r=store.saveCrane(second);
 assert.equal(r.records.newBestTime,true);assert.equal(r.records.newFewestLosses,false);
 const third=completed();third.elapsedMs=6000;third.result.lost=0;r=store.saveCrane(third);
 assert.equal(r.records.newBestTime,false);assert.equal(r.records.newFewestLosses,true);
 assert.deepEqual(r.records.best,{bestTimeMs:4000,fewestLosses:0,wins:3});
 store.saveCrane(first);assert.equal(store.craneRecord(first.runInfo.key).wins,3,'Even an older receipt is idempotent');
 }finally{store.close()}
});
test('practice, admin-test, legacy, incomplete and unverified completions are excluded',()=>{
 const store=new Store(':memory:');try{
 for(const reason of ['practice','admin-test','legacy','unfinished','unverified']){
  const s=completed();
  if(reason==='practice')s.practice=true;
  if(reason==='admin-test')s.runInfo.kind='admin-test';
  if(reason==='legacy')delete s.runInfo;
  if(reason==='unfinished')s.result.kind='timeout';
  if(reason==='unverified')s.cargo[0].stableMs=0;
  const result=store.saveCrane(s);assert.deepEqual(result.records,{eligible:false,reason});
 }
 assert.equal(store.db.prepare('SELECT COUNT(*) AS n FROM crane_records').get().n,0);
 }finally{store.close()}
});
test('record, receipt and scene are one transaction; failed result writes roll back and retry safely',()=>{
 const store=new Store(':memory:');try{
 store.saveSetting('crane',{previous:true});const s=completed(),save=store.saveSetting;
 store.saveSetting=function(key,value){if(key==='crane')throw Error('injected disk failure');return save.call(this,key,value)};
 assert.throws(()=>store.saveCrane(s),/injected/);
 assert.equal(store.craneRecord(s.runInfo.key),null);assert.equal(store.db.prepare('SELECT COUNT(*) AS n FROM crane_record_results').get().n,0);
 assert.deepEqual(store.setting('crane'),{previous:true});
 store.saveSetting=save;store.saveCrane(s);assert.equal(store.craneRecord(s.runInfo.key).wins,1);
 assert.equal(store.setting('crane').result.records.eligible,true);
 }finally{store.close()}
});
test('file-backed migration and result recovery preserve comparison without replaying record updates',()=>{
 const dir=mkdtempSync(join(tmpdir(),'cart-crane-record-')),path=join(dir,'game.sqlite');let store;
 try{
  store=new Store(path);store.saveSetting('gooseAchievement',true);const s=completed();store.saveCrane(s);const key=s.runInfo.key,comparison=store.setting('crane').result.records;store.close();
  store=new Store(path);const c=new Crane({saved:store.setting('crane'),persist:s=>store.saveCrane(s)});c.persist();c.result('success');
  assert.deepEqual(c.w.result.records,comparison);assert.equal(store.craneRecord(key).wins,1);assert.equal(store.setting('gooseAchievement'),true);
 }finally{store?.close();rmSync(dir,{recursive:true,force:true})}
});
test('admin-test classification is durable before test movement and survives replacement',()=>{
 const store=new Store(':memory:');try{
 const c=new Crane({policy:{...CRANE_DEFAULTS,target:1},persist:s=>store.saveCrane(s)});c.start({participants:1});c.markAdminTest();
 assert.equal(store.setting('crane').runInfo.kind,'admin-test');
 const restored=new Crane({saved:store.setting('crane')});assert.equal(restored.w.runInfo.kind,'admin-test');
 }finally{store.close()}
});
