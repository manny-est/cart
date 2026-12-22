import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createApp} from '../src/server.mjs';
import {readConfig} from '../src/config.mjs';
import {Store} from '../src/store.mjs';
import {ApiInspector} from '../src/inspector.mjs';
import {factoryResetObserver} from '../src/factory-preferences.mjs';
const cookies=r=>[].concat(r.headers['set-cookie']??[]).map(c=>c.split(';')[0]);
const reset={action:'resetGameState',confirmation:'RESET GAME STATE'};
async function fixture(t,mode='coop'){
 const dir=mkdtempSync(join(tmpdir(),'cart-complete-reset-')),file=join(dir,'cart.sqlite');
 const config={...readConfig({ADMIN_PASSWORD:randomBytes(24).toString('hex'),API_TOKEN:randomBytes(24).toString('hex'),MOBILE_JOIN_ENABLED:'true'}),publicOrigin:'http://cart.test',mobileMaxPlayers:17,mobileSessionMs:2*3600000,cooldownMs:7000,reviewLabel:'CUSTOM REVIEW',logoEnabled:true,useUserGuid:true};
 const bootConfig={...config};
 const store=new Store(file),app=await createApp(config,{store,loop:false,clock:()=>100000,mobileClock:()=>100000});
 await app.ready();
 t.after(async()=>{await app.close();rmSync(dir,{recursive:true,force:true})});
 const post=(path,body,headers={})=>app.inject({method:'POST',url:'/api/v1/'+path,payload:body,headers});
 const login=await post('admin/login',{password:config.adminPassword});
 const cookie=cookies(login)[0],adminState=await app.inject({url:'/api/v1/admin/state',headers:{cookie}});
 const admin={cookie,'x-csrf-token':adminState.json().csrfToken};
 if(mode!=='coop')assert.equal((await post('admin/mode',{mode},admin)).statusCode,200);
 async function guest(name){
  const b=await app.inject({url:'/api/v1/mobile/session'});
  const r=await post('mobile/join',{name},{cookie:cookies(b).find(c=>c.startsWith('cart_join=')),'x-csrf-token':b.json().csrfToken});
  assert.equal(r.statusCode,200,r.body);
  return {cookie:cookies(r).find(c=>c.startsWith('cart_guest=')),'x-csrf-token':r.json().csrfToken};
 }
 const state=g=>app.inject({url:'/api/v1/mobile/state',headers:g});
 return {app,store,config,bootConfig,file,post,admin,guest,state};
}
function accumulated(f){
 const {app,store}=f,g=app.game;
 for(let i=0;i<6;i++)g.coop.nextLevel(false);
 g.world.falls=9;g.world.completions=6;g.gooseAchievement=true;
 store.saveSetting('gooseAchievement',true);g.coop.persist();
 const player={key:'name:previous player',name:'Previous player',acceptedCount:14,nextAllowedAt:200000,lastSeen:100000};
 g.coop.persist(player);g.players.set(player.key,player);
 g.crane.w.job.index=7;g.crane.w.lost=3;g.crane.w.elapsedMs=42000;g.crane.persist();
 g.engine.world.scores={red:3,blue:2};g.engine.persist();
 store.db.prepare('INSERT INTO crane_records VALUES(?,?)').run('old-job',JSON.stringify({bestTimeMs:12000,fewestLosses:0,wins:5}));
 store.db.prepare('INSERT INTO crane_record_results VALUES(?,?)').run('old-result','{"eligible":true}');
 g.coop.feed.push({id:'old-feed',user:'Previous player',command:'honk',status:'completed',parameters:{},acceptedAt:100000});
}
for(const mode of ['coop','crane','vs'])test(`factory reset from ${mode}: durable defaults, revoked guests, all-mode progress/records/history cleared`,async t=>{
 const f=await fixture(t,mode),{app,store,post,admin,guest,state}=f;
 const first=await guest('First guest'),second=await guest('Second guest');
 await post('admin/mobile',{joinMode:'link'},admin);
 await post('admin/banner',{enabled:true,text:'Erase this banner'},admin);
 await post('admin/cooldown',{disabled:true},admin);
 assert.equal((await post('admin/control-policy',{moveDistance:7,moveLocked:true,steering:4,steeringLocked:true,gooseLockedOff:true},admin)).statusCode,200);
 assert.equal((await post('admin/crane-policy',{horizontal:7,horizontalLocked:true},admin)).statusCode,200);
 app.game.modePolicy.allowHostSelection=true;store.saveSetting('modePolicy',app.game.modePolicy);
 store.saveSetting('futureCustomSetting',{erase:true});
 accumulated(f);
 const oldRun=app.game.world.runId;
 const r=await post('admin/actions',reset,admin);
 assert.equal(r.statusCode,200,r.body);
 const g=app.game,publicState=r.json();
 assert.equal(g.mode,'coop');assert.equal(g.world.level,1);assert.equal(g.world.falls,0);assert.equal(g.world.completions,0);assert.equal(g.gooseAchievement,false);
 assert.notEqual(g.world.runId,oldRun);assert.equal(g.world.seed,'department');assert.equal(g.world.goose.used,false);assert.equal(g.world.battery.started,false);
 assert.equal(g.crane.w.job.index,1);assert.equal(g.crane.w.phase,'LOBBY');assert.equal(g.crane.w.lost,0);assert.equal(g.crane.w.elapsedMs,0);assert.equal(g.crane.w.result,null);
 assert.deepEqual(g.engine.world.scores,{red:0,blue:0});assert.equal(g.engine.world.round,0);
 assert.equal(g.players.size,0);assert.equal(store.players().length,0);assert.equal(g.results.size,0);assert.equal(g.retries.size,0);
 for(const table of ['crane_records','crane_record_results','mobile_identities'])assert.equal(store.db.prepare(`SELECT count(*) AS n FROM ${table}`).get().n,0);
 assert.equal(g.policy.moveDistance,5);assert.equal(g.policy.steering,10);assert.equal(g.policy.moveLocked,false);assert.equal(g.policy.steeringLocked,false);assert.equal(g.policy.gooseLockedOff,false);
 assert.equal(g.crane.policy.horizontal,5);assert.equal(g.crane.policy.horizontalLocked,false);assert.equal(g.crane.w.setupRules.target,10);assert.equal(g.crane.w.setupRules.minutes,8);
 assert.deepEqual(g.modePolicy,{available:['coop','vs','crane'],allowHostSelection:false});
 assert.equal(store.setting('mobileJoinMode'),null);assert.deepEqual(store.banner(),{enabled:false,text:''});assert.equal(store.setting('futureCustomSetting'),null);
 assert.equal(publicState.mobile.enabled,false);assert.equal(publicState.mobile.capacity,50);assert.equal(publicState.mobile.joinMode,'qr');assert.equal(publicState.reviewLabel,'');
 assert.equal(publicState.presentation.logo.enabled,false);assert.equal((await app.inject({url:'/branding/roof-logo'})).statusCode,404);
 assert.equal(g.config.cooldownMs,5000);assert.equal(g.config.useUserGuid,false);assert.equal(g.config.mobileSessionMs,8*3600000);
 assert.equal(g.members.hostSessionId,null);assert.equal(g.members.members.size,0);assert.equal(g.members.history.size,0);
 assert.equal((await state(first)).statusCode,403);assert.equal((await state(second)).statusCode,403);
 const closed=await app.inject({url:'/api/v1/mobile/session',headers:first});assert.equal(closed.json().joined,false);assert.ok([].concat(closed.headers['set-cookie']??[]).some(c=>c.startsWith('cart_guest=;')&&c.includes('Max-Age=0')));
 const a=(await app.inject({url:'/api/v1/admin/state',headers:admin})).json();assert.equal(a.manualControls.cooldownDisabled,false);assert.equal(a.mobile.sessionHours,8);
 // The admin session/access remains usable, but enabling joining cannot revive guests.
 assert.equal((await post('admin/mobile',{enabled:true},admin)).statusCode,200);
 assert.equal((await state(first)).statusCode,401);assert.equal((await state(second)).statusCode,401);
 assert.equal(g.feed.length,1);assert.equal(g.feed[0].command,'resetGameState');assert.equal(g.feed[0].user,'Server admin');
 const audit=store.setting('lastGameReset');assert.equal(audit.id,g.feed[0].id);assert.equal(publicState.factoryResetId,audit.id);
 const inspector=(await post('admin/api-inspector',{revealToken:false},admin)).json();assert.deepEqual(inspector.activity,[]);
 await app.close();
 // Reuse the original custom environment configuration: it must not undo factory reset.
 const restartedStore=new Store(f.file),restarted=await createApp({...f.bootConfig},{store:restartedStore,loop:false,clock:()=>100000,mobileClock:()=>100000});
 try{
  const persisted=(await restarted.inject({url:'/api/v1/state'})).json();
  assert.equal(restarted.game.mode,'coop');assert.equal(restarted.game.world.level,1);assert.equal(restarted.game.gooseAchievement,false);assert.equal(restartedStore.players().length,0);
  assert.equal(restarted.game.crane.w.job.index,1);assert.equal(restartedStore.craneRecord('old-job'),null);assert.equal(restartedStore.setting('lastGameReset').id,audit.id);
  assert.equal(restarted.game.feed[0].id,audit.id);assert.equal(persisted.mobile.joinMode,'qr');assert.equal(persisted.mobile.enabled,false);assert.equal(persisted.mobile.capacity,50);
  assert.equal(restarted.game.config.mobileSessionMs,8*3600000);assert.equal(restarted.game.config.cooldownMs,5000);assert.equal(restarted.game.config.reviewLabel,'');
  assert.deepEqual(restartedStore.mobileIdentities(restarted.game.world.runId),[]);
 }finally{await restarted.close()}
});
test('complete reset requires admin session, CSRF/origin and exact typed confirmation; failures are non-destructive',async t=>{
 const f=await fixture(t),{app,store,post,admin,guest}=f;accumulated(f);
 const g=await guest('Guest cannot reset'),before=JSON.stringify(store.load());
 for(const headers of [{},{authorization:'Bearer '+f.config.apiToken},g])assert.equal((await post('admin/actions',reset,headers)).statusCode,401);
 assert.equal((await post('admin/actions',reset,{cookie:admin.cookie})).statusCode,403);
 assert.equal((await post('admin/actions',reset,{...admin,origin:'http://evil.test'})).statusCode,403);
 for(const confirmation of [undefined,true,'reset game state','RESET GAME STATE ',''])assert.equal((await post('admin/actions',{action:'resetGameState',confirmation},admin)).statusCode,400);
 assert.equal((await post('admin/actions',{...reset,seed:'custom-not-factory'},admin)).statusCode,400);
 assert.equal(JSON.stringify(store.load()),before);assert.equal(store.setting('gooseAchievement'),true);assert.ok(store.craneRecord('old-job'));
});
test('reset transaction rollback keeps persistent and live state, queues, guest sessions and audit intact',async t=>{
 const f=await fixture(t),{app,store,post,admin,guest,state}=f;const h=await guest('Rollback guest');accumulated(f);
 const before=JSON.stringify(store.load()),world=app.game.world,engine=app.game.crane;
 store.db.exec("CREATE TRIGGER reject_reset BEFORE DELETE ON crane_record_results BEGIN SELECT RAISE(ABORT,'reset failure fixture'); END;");
 assert.equal((await post('admin/actions',reset,admin)).statusCode,500);
 assert.equal(app.game.world,world);assert.equal(app.game.crane,engine);assert.equal(JSON.stringify(store.load()),before);
 assert.ok(store.craneRecord('old-job'));assert.equal(store.players().length,1);assert.equal(store.setting('gooseAchievement'),true);assert.equal(store.setting('lastGameReset'),null);
 assert.equal((await state(h)).statusCode,200);
 store.db.exec('DROP TRIGGER reject_reset');
 assert.equal((await post('admin/actions',reset,admin)).statusCode,200);
});

test('factory reset revokes working crew, cooldown/retry receipts and held/queued work; fresh enrollment is required',async t=>{
 const f=await fixture(t,'crane'),{app,post,admin,guest,state}=f;
 const h=await guest('Working crew');
 app.game.management({action:'start'});
 for(let i=0;i<190;i++)app.game.crane.step(1/60);
 const body={requestId:randomUUID(),...app.game.crane.context(),payload:{command:'grab'}};
 assert.equal((await post('mobile/commands',body,h)).statusCode,202);
 app.game.crane.step(1/60);
 assert.ok(app.game.crane.w.holding);
 assert.ok((await state(h)).json().nextAllowedAt>100000);
 assert.equal((await post('mobile/commands',{...body,requestId:randomUUID(),payload:{command:'honk'}},h)).statusCode,429);
 assert.equal((await post('admin/actions',reset,admin)).statusCode,200);
 assert.equal((await state(h)).statusCode,403);
 assert.equal(app.game.crane.w.holding,null);assert.equal(app.game.crane.queue.length,0);assert.equal(app.game.crane.active,null);
 await post('admin/mobile',{enabled:true},admin);
 assert.equal((await post('mobile/commands',body,h)).statusCode,401,'Old session is revoked, including retry requests');
 const fresh=await guest('Working crew');
 assert.notEqual(fresh.cookie,h.cookie);assert.equal((await state(fresh)).json().nextAllowedAt,0);
 assert.equal((await post('mobile/commands',{requestId:randomUUID(),payload:{command:'honk'}},fresh)).statusCode,202);

});


test('API requests begun before a reset cannot repopulate cleared inspector history',()=>{
 const inspector=new ApiInspector({apiToken:randomBytes(24).toString('hex'),adminPassword:randomBytes(24).toString('hex')});
 const old={url:'/api/v1/commands',method:'POST',headers:{}};
 inspector.start(old,true);inspector.reset();inspector.complete(old,202);
 assert.deepEqual(inspector.recent(false),[]);
 const current={url:'/api/v1/state',method:'GET',headers:{}};
 inspector.start(current,false);inspector.complete(current,200);
 assert.equal(inspector.recent(false).length,1);
});


test('factory reset preference epochs clear app settings in every tab and on reconnect without reload loops',()=>{
 const values=new Map([['cart-crane-view','{"quality":"low","contrast":true}'],['cart-volume','.8'],['cart-music-volume','.6'],['other-app','keep']]);
 const storage={getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)};
 const tabA=factoryResetObserver(storage),tabB=factoryResetObserver(storage);
 assert.equal(tabA(null),false);assert.equal(tabA('reset1'),true);assert.equal(tabB('reset1'),true);
 assert.equal(values.has('cart-crane-view'),false);assert.equal(values.has('cart-volume'),false);assert.equal(values.has('cart-music-volume'),false);assert.equal(values.get('other-app'),'keep');
 assert.equal(tabA('reset1'),false);assert.equal(factoryResetObserver(storage)('reset1'),false);
 const offline=factoryResetObserver(storage);assert.equal(tabA('reset2'),true);assert.equal(offline('reset2'),true);
});

test('factory reset can repeat after fresh enrollment and reconfiguration without reviving old authority or settings',async t=>{
 const {app,post,admin,guest,state}=await fixture(t,'crane');
 assert.equal((await post('admin/actions',reset,admin)).statusCode,200);
 const firstAudit=app.game.store.setting('lastGameReset').id;
 await post('admin/mobile',{enabled:true},admin);
 const h=await guest('Second era');
 assert.equal((await post('admin/mode',{mode:'crane'},admin)).statusCode,200);
 const context=(await state(h)).json().membership.context;
 assert.equal(context.matchId,app.game.crane.epoch);
 assert.equal((await post('mobile/host',{action:'joinPresentation',joinMode:'link',context},h)).statusCode,200);
 assert.equal((await post('admin/banner',{enabled:true,text:'Second-era banner'},admin)).statusCode,200);
 assert.equal((await post('admin/actions',reset,admin)).statusCode,200);
 assert.notEqual(app.game.store.setting('lastGameReset').id,firstAudit);
 assert.equal(app.game.feed.length,1);assert.equal(app.game.mode,'coop');assert.equal(app.game.members.hostSessionId,null);
 assert.deepEqual(app.game.store.banner(),{enabled:false,text:''});
 assert.equal((await state(h)).statusCode,403);
 await post('admin/mobile',{enabled:true},admin);
 assert.equal((await state(h)).statusCode,401);
});
