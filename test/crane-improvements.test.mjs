import test from 'node:test';
import assert from 'node:assert/strict';
import {Crane,CRANE_DEFAULTS} from '../src/crane.mjs';
import {RenderQuality} from '../src/render-quality.mjs';
import {loadCraneOptions,saveCraneOptions} from '../src/crane-options.mjs';
import {craneDebrief,readinessText} from '../src/crane-debrief.mjs';
import {CartSound} from '../src/sound.mjs';
const tick=(c,s)=>{for(let i=0;i<s*60;i++)c.step(1/60)};

test('practice keeps exact server locks, ordinary configuration and retry identity while normal progression restores setup',()=>{
 const c=new Crane({policy:{...CRANE_DEFAULTS,horizontal:7,horizontalLocked:true,target:10}});
 c.start({participants:2,practice:true});assert.equal(c.w.practice,true);assert.equal(c.w.rules.target,2);assert.equal(c.w.rules.minutes,12);assert.equal(c.w.rules.horizontal,7);assert.equal(c.w.rules.horizontalLocked,true);
 c.result('aborted');c.start({participants:2,retry:true});assert.equal(c.w.practice,true);assert.equal(c.w.job.manifest.length,2);
 c.result('aborted');c.start({participants:2,next:true});assert.equal(c.w.practice,false);assert.equal(c.w.rules.target,10);
 c.pause('admin');c.result('aborted');assert.throws(()=>c.start({participants:2,practice:true}),e=>e.code==='ADMIN_PAUSE'||e.error==='ADMIN_PAUSE');
});
test('pickup diagnostics mirror unchanged candidate checks and identify bad height, yaw, motion and alignment',()=>{
 const c=new Crane({policy:{...CRANE_DEFAULTS,target:1}});c.start({participants:1});tick(c,3.2);
 let r=c.state().crane.readiness;assert.equal(r.ready,true);assert.equal(r.targetId,c.candidate());
 c.w.crane.y=15;r=c.pickupReadiness();assert.equal(r.height.ok,false);assert.equal(r.ready,false);assert.match(readinessText(r),/Lower/);
 c.w.crane.y=3;c.w.crane.yaw=Math.PI/2;r=c.pickupReadiness();assert.equal(r.yaw.ok,false);
 c.w.crane.yaw=0;c.w.crane.x+=5;r=c.pickupReadiness();assert.equal(r.horizontal.ok,false);
 c.w.crane.x-=5;c.bodies.values().next().value.velocity.x=3;assert.equal(c.pickupReadiness().motion.ok,false);
});
test('authoritative full shipment hold and named work clear immediately when interrupted',()=>{
 const c=new Crane({policy:{...CRANE_DEFAULTS,target:2}});c.start({participants:1});tick(c,3.2);
 c.w.cargo.forEach(x=>x.stableMs=1300);assert.equal(c.state().holdMs,1300);c.w.cargo[0].stableMs=0;assert.equal(c.state().holdMs,0);
 c.enqueue({command:'raise',distance:2},{owner:'a',name:'Alice',finish(){}});c.enqueue({command:'lower',distance:1},{owner:'b',name:'Bob',finish(){}});
 c.step(1/60);let work=c.state().crane.work;assert.equal(work.active.user,'Alice');assert.equal(work.queued[0].user,'Bob');
 c.pause();work=c.state().crane.work;assert.equal(work.active,null);assert.deepEqual(work.queued,[]);
});
test('Crane graphics has bounded auto quality and local manual settings without changing co-op/VS policy',()=>{
 const q=new RenderQuality();for(let i=0;i<80;i++)q.sample(200,'crane');assert.equal(q.settings().qualityScale,.6);
 q.setPreference('high');for(let i=0;i<80;i++)q.sample(200,'crane');assert.equal(q.level,0);
 q.setPreference('low');assert.equal(q.level,2);q.sample(16,'coop');assert.equal(q.level,0);q.sample(16,'crane');assert.equal(q.level,2);
 const storage={value:'broken',getItem(){return this.value},setItem(k,v){this.value=v}};assert.equal(loadCraneOptions(storage).quality,'auto');
 saveCraneOptions(storage,{quality:'balanced',steady:true,contrast:true});assert.deepEqual(loadCraneOptions(storage),{quality:'balanced',steady:true,contrast:true});
});
test('Crane debrief gives contextual verdicts and preserves a meaningful zero-loss distinction',()=>{
 assert.equal(craneDebrief({kind:'success',lost:0,target:2,loaded:2}).zeroLoss,true);
 assert.equal(craneDebrief({kind:'timeout',lost:0,target:2,loaded:1}).zeroLoss,false);
 assert.match(craneDebrief({kind:'timeout',target:2,loaded:1}).verdict,/One load short/);
});
test('grab and release use distinct existing bounded synthesis paths',()=>{
 const audio=new CartSound();audio.enabled=true;audio.live=true;const tones=[];audio.tone=(...args)=>tones.push(args);
 audio.cue('grab');const grab=JSON.stringify(tones);tones.length=0;audio.cue('release');assert.notEqual(JSON.stringify(tones),grab);
});
