import {applyFactoryGameDefaults} from './config.mjs';
import {Store} from './store.mjs';
import {Crane,CRANE_DEFAULTS,craneRules,craneParameters,CRANE_COMMANDS} from './crane.mjs';
import {randomUUID} from 'node:crypto';
import {Game,ApiError,validate,batteryCapacity} from './game.mjs';
import {Competition} from './competition.mjs';
import {CompetitionMembers} from './competition-members.mjs';
import {applyControls,validatePolicy,controlSettings} from './control-policy.mjs';
import {terrainAt} from './course.mjs';
const fail=(s,e,m,x)=>{throw new ApiError(s,e,m,x)};
export class Runtime {
  constructor(store,config,options={}) {
    if(store.setting('factoryDefaults',false) === true)applyFactoryGameDefaults(config);
    this.store=store; this.config=config; this.now=options.now??(()=>Date.now()); this.onEvent=options.onEvent??(()=>{});
    this.coop=new Game(store,config,{...options,now:this.now});
    this.mode=store.setting('mode','coop');this.modeEpoch=randomUUID();
    this.modePolicy=store.setting('modePolicy',{available:['coop','vs','crane'],allowHostSelection:false});
    this.crane=new Crane({saved:store.setting('crane'),policy:store.setting('cranePolicy',CRANE_DEFAULTS),now:this.now,recordContext:()=>({cooldownMs:this.config.cooldownMs}),persist:s=>{try{return store.saveCrane(s)}catch{this.ready=false;fail(503,'STORAGE_UNAVAILABLE','Crane storage failed; recover the volume before restarting.')}}});
    this.engine=new Competition({saved:store.setting('competition'),now:this.now,
      persist:s=>{try{store.saveSetting('competition',s)}catch{this.ready=false;fail(503,'STORAGE_UNAVAILABLE','Storage failed; recover the data volume before restarting.')}},onEvent:this.onEvent,
      hasTeams:()=>this.members?.hasTeams()??false,
      gooseAchievement:()=>{this.coop.gooseAchievement=true;store.saveSetting('gooseAchievement',true)}});
    this.members=this.createMembers();
    if(!store.setting('competition')) { this.engine.world.setupRules={...this.engine.world.setupRules,moveDistance:this.policy.moveDistance,steering:this.policy.steering}; }
    if(this.mode==='vs'||this.mode==='crane')this.members.enable();
  }
  createMembers(){
    return new CompetitionMembers({store:this.store,now:this.now,onChange:()=>{},
      onCancel:(id,reason,key)=>{this.cancelPendingOwners(new Set([id??key]));},
      context:()=>this.mode==='crane'?{matchId:this.crane.epoch,roundId:this.crane.w.roundId}:this.mode==='coop'?{matchId:this.modeEpoch,roundId:this.coop.world.levelInstanceId}:({matchId:this.engine.world.matchId,roundId:this.engine.world.roundId}),
      phase:()=>this.mode==='crane'?this.crane.w.phase:this.mode==='coop'?'LOBBY':this.engine.world.phase,
      setupPhase:()=>this.engine.world.phase==='PAUSED'?this.engine.world.pausedPhase:this.engine.world.phase});
  }
  get world(){return this.coop.world}
  get active(){return this.coop.active}
  get queue(){return this.coop.queue}
  get gooseAchievement(){return this.coop.gooseAchievement}
  set gooseAchievement(value){this.coop.gooseAchievement=value}
  transition(phase){return this.coop.transition(phase)}
  respawn(){return this.coop.respawn()}
  summonGoose(){return this.coop.summonGoose()}
  get players(){return this.coop.players}
  get results(){return this.coop.results}
  get retries(){return this.coop.retries}
  get ready(){return this.coop.ready}
  set ready(v){this.coop.ready=v}
  get policy(){return this.coop.policy}
  get feed(){return this.coop.feed}
  ensureReady(){this.coop.ensureReady()}
  cleanup(){this.coop.cleanup();if(this.members.active)this.members.tick()}
  persist(){this.coop.persist();this.store.saveSetting('competition',this.engine.world);this.crane.persist()}
  settings(){
    const settings=this.coop.settings();
    if(this.mode==='vs'){const capacity=batteryCapacity(this.engine.world.round||1);settings.battery={...settings.battery,capacitySeconds:capacity/1000,headlightsSeconds:capacity/1250};}
    return {...settings,...controlSettings(this.effectivePolicy()),mode:this.mode,cranePolicy:this.crane.policy,craneRules:this.crane.w.rules,modePolicy:this.modePolicy};
  }
  playerList(){return this.coop.playerList()}
  effectivePolicy(){return this.mode==='vs'&&this.engine.world.rulesFrozen?this.engine.world.rules:this.policy}
  craneMembership(){const m=this.members.state();return {...m,roster:m.roster.map(p=>({...p,teamId:null,cartId:'crane'})),host:m.host?{...m.host,teamId:null,cartId:'crane'}:null};}
  state(){
    if(this.mode==='crane'){this.cleanup();return {...this.crane.state(),serverControlPolicy:this.policy,feed:this.feed,membership:this.craneMembership(),modePolicy:this.modePolicy,reviewLabel:this.config.reviewLabel??null};}
    if(this.mode!=='vs')return {...this.coop.state(),schemaVersion:2,mode:'coop',modeEpoch:this.modeEpoch,modePolicy:this.modePolicy,reviewLabel:this.config.reviewLabel??null,controlPolicy:this.policy,serverControlPolicy:this.policy};
    this.cleanup();const s=this.engine.state(),m=this.members.state();
    if(!this.ready)s.phase="ERROR";
    const {course,carts,events,serverTime,...match}=s;
    return {...s,schemaVersion:2,mode:'vs',modeEpoch:this.modeEpoch,modePolicy:this.modePolicy,reviewLabel:this.config.reviewLabel??null,serverTime:this.now(),level:s.round||1,levelInstanceId:s.roundId,
      runId:s.matchId,gooseAchievement:this.coop.gooseAchievement,controlPolicy:this.effectivePolicy(),serverControlPolicy:this.policy,
      feed:this.feed,competition:{...match,hostName:m.host?.name??null,serverGooseLockedOff:this.policy.gooseLockedOff},membership:m};
  }
  guest(s){return {key:this.config.useUserGuid?`guid:${s.identity.guid}`:`name:${s.identity.key}`,name:s.identity.name,kind:'mobile',sessionId:s.id,joinedAt:s.joinedAt,joinedSequence:s.joinedSequence,lastSeen:s.lastSeen,expiresAt:s.expiresAt}}
  guestJoined(s){if(this.members.active)this.members.join(this.guest(s))}
  guestTouch(s){if(this.members.active){if(!this.members.memberForSession(s.id))this.guestJoined(s);this.members.touch(s.id)}}
  guestLeft(s,reason='left'){if(this.members.active)this.members.removeSession(s.id,reason)}
  controller(s){
    this.guestTouch(s);
    if(this.mode==='crane'){const snap=this.crane.state({geometry:false}),m=this.members.memberForSession(s.id),p=this.players.get(this.guest(s).key);return {...snap,name:s.identity.name,isHost:this.members.hostSessionId===s.id,membership:this.craneMembership(),memberId:m.id,phase:snap.phase==='LOADING'?'ACTIVE':snap.phase,level:snap.job.index,runId:this.world.runId,levelInstanceId:snap.roundId,battery:{remainingSeconds:Math.ceil(snap.remainingMs/1000)},steering:0,nextAllowedAt:p?.nextAllowedAt??0,cooldownMs:this.config.cooldownMs,lastRequestId:s.lastRequestId??null,lastCommand:this.results.get(s.lastId)??null,settings:this.settings(),modePolicy:this.modePolicy};}
    if(this.mode!=='vs')return null;
    const m=this.members.memberForSession(s.id),snapshot=this.state(),c=snapshot.carts.find(c=>c.id===m.teamId),p=this.players.get(this.guest(s).key),result=this.results.get(s.lastId);
    return {mode:'vs',modeEpoch:this.modeEpoch,modePolicy:this.modePolicy,reviewLabel:this.config.reviewLabel??null,serverTime:this.now(),name:s.identity.name,teamId:m.teamId,memberId:m.id,
      isHost:snapshot.membership.host?.id===m.id,membership:snapshot.membership,competition:snapshot.competition,
      nextAllowedAt:p?.nextAllowedAt??0,cooldownMs:this.config.cooldownMs,acceptedCount:p?.acceptedCount??0,
      phase:snapshot.phase==='RACING'?c.phase:snapshot.phase,gooseDriving:c.goose.stage!=='idle',goose:c.goose,level:snapshot.level,
      lights:c.lights,steering:c.cart.steering,battery:c.battery,terrain:terrainAt(snapshot.course,c.cart),
      runId:this.world.runId,levelInstanceId:snapshot.roundId,attemptId:c.attemptId,
      expectedMatchId:snapshot.matchId,expectedRoundId:snapshot.roundId,expectedCartId:c.id,
      expectedMembershipRevision:snapshot.membership.revision,
      lastRequestId:s.lastRequestId??null,lastCommand:result??null,settings:this.settings()};
  }
  enroll(body){
    this.ensureReady();
    if(!['vs','crane'].includes(this.mode))fail(409,'VS_REQUIRED','Enrollment is used in VS or Crane.');
    if(!body||Object.keys(body).some(k=>!['user','userGuid'].includes(k)))fail(400,'INVALID_JOIN','Supply user and optional userGuid.');
    const {key,name}=validate({payload:{...body,command:'stop'}},this.config);
    this.members.join({key,name,kind:'integration'});return this.integrationState(key);
  }
  integrationState(key){const m=this.members.memberForKey(key);return {member:this.mode==='crane'?{...this.members.publicMember(m),teamId:null,cartId:'crane'}:this.members.publicMember(m),context:this.mode==='crane'?this.crane.context():{...this.engine.context(m.teamId),expectedMode:'vs',expectedModeEpoch:this.modeEpoch},membershipRevision:this.members.state().revision}}
  admit(body,owner=null,options={}){
    this.ensureReady();const validated=validate(body,this.config,true);this.cleanup();
    const earlier=body.requestId&&this.retries.get(`${validated.key}:${body.requestId}`);
    if(earlier){if(earlier.fingerprint!==validated.fingerprint)fail(409,'REQUEST_ID_CONFLICT','requestId was already used with different content.');return earlier.receipt}
    if(this.mode==='crane')return this.admitCrane(body,owner,options,validated);
    if(body.expectedMode!==undefined&&body.expectedMode!==this.mode||body.expectedModeEpoch!==undefined&&body.expectedModeEpoch!==this.modeEpoch)fail(409,'STALE_CONTEXT','The active game changed. Refresh.');

    if(this.mode!=='vs')return this.coop.admit(body,owner,options);
    this.ensureReady();const {p:raw,name,key,fingerprint}=validate(body,this.config);this.cleanup();
    const retryKey=body.requestId?`${key}:${body.requestId}`:null,prior=this.retries.get(retryKey);
    if(prior){if(prior.fingerprint!==fingerprint)fail(409,'REQUEST_ID_CONFLICT','requestId was already used with different content.');return prior.receipt}
    let m=owner?this.members.memberForSession(owner):this.members.memberForKey(key);
    const diagnostic=options.adminCartId;
    if((!m||(!owner&&!m.integration))&&!diagnostic)fail(409,'ENROLLMENT_REQUIRED','Enroll this integration through /api/v1/players/join before driving.');
    const cartId=diagnostic??m.teamId,ctx=this.engine.context(cartId);
    for(const [field,value] of Object.entries({expectedMatchId:ctx.expectedMatchId??ctx.matchId,expectedRoundId:ctx.expectedRoundId??ctx.roundId,expectedCartId:cartId,expectedAttemptId:ctx.expectedAttemptId??ctx.attemptId}))
      if(body[field]!==value)fail(409,'STALE_CONTEXT','Refresh the current match, round, cart and attempt context.');
    if(body.expectedMembershipRevision!==undefined&&body.expectedMembershipRevision!==this.members.state().revision)fail(409,'STALE_CONTEXT','Membership changed; refresh before driving.');
    const p=applyControls(raw,this.effectivePolicy()),cart=this.engine.world.carts.find(c=>c.id===cartId);
    if(this.engine.world.phase!=='RACING'||cart.phase!=='ACTIVE')fail(409,'WORLD_NOT_ACTIVE','The cart is not racing.');
    if(cart.goose.stage!=='idle'&&p.command!=='stop')fail(409,'GOOSE_DRIVING','The goose is taking the wheel.');
    this.engine.checkAdmission(cartId,p);
    const drive=!['honk','lights','stop'].includes(p.command);
    if(drive&&(cart.queue?.length??this.engine.queueDepth?.(cartId)??0)>=5)fail(429,'QUEUE_BUSY','Five drive actions are pending.',{retryAfterMs:250});
    const now=this.now(),old=this.players.get(key),wait=(old?.nextAllowedAt??0)-now;
    if(wait>0&&!options.bypassCooldown)fail(429,'USER_COOLDOWN','Wait before your next command.',{retryAfterMs:wait});
    if(this.results.size>=10000)fail(429,'SERVER_BUSY','Recent command capacity reached.',{retryAfterMs:1000});
    const player={...old,key,name,mode:this.config.useUserGuid?'guid':'name',guid:this.config.useUserGuid?p.userGuid.toLowerCase():undefined,
      acceptedCount:(old?.acceptedCount??0)+1,lastCommand:p.command,lastSeen:now,nextAllowedAt:options.bypassCooldown?Math.max(now,old?.nextAllowedAt??0):now+this.config.cooldownMs};
    this.coop.persist(player);this.players.set(key,player);
    const receipt={id:randomUUID(),status:'accepted',acceptedAt:now,nextAllowedAt:player.nextAllowedAt,matchId:this.engine.world.matchId,roundId:this.engine.world.roundId,cartId,teamId:cartId,attemptId:cart.attemptId,settingsRevision:this.effectivePolicy().revision??this.effectivePolicy().settingsRevision};
    const r={...receipt,user:name,command:p.command,parameters:Object.fromEntries(['distance','angleDeg','durationMs','enabled'].filter(k=>p[k]!==undefined).map(k=>[k,p[k]])),sequence:++this.coop.sequence,actualDistance:0,diagnostic:!!diagnostic};
    this.results.set(r.id,r);this.feed.push(r);
    this.engine.enqueue(cartId,p,{r,owner:owner??key,onOutcome:(status,reason)=>{r.status=status;if(reason)r.reason=reason;this.onEvent({type:'result',command:r})}});
    if(retryKey)this.retries.set(retryKey,{fingerprint,receipt,acceptedAt:now});
    if(!owner&&!diagnostic)this.members.integrationActivity(key);
    this.onEvent({type:'accepted',command:r});return receipt;
  }
  cancelPendingOwners(owners){this.coop.cancelPendingOwners(owners);for(const id of owners){this.engine.cancelOwner(id);this.crane.cancelOwner(id)}}
  step(dt){if(!this.ready)return;this.cleanup();if(this.mode==='crane'){this.crane.step(dt);if(['LOADING','COUNTDOWN'].includes(this.crane.w.phase)&&!this.members.hasActivity())this.crane.pause('inactivity');}else if(this.mode==='vs'){
    this.engine.step(dt);
    if(this.engine.world.phase==='RACING'&&!this.members.hasActivity())this.engine.pause('inactivity');
  }else this.coop.step(dt)}
  setMode(mode,guests=[],authority='admin'){
    this.ensureReady();
    if(!['coop','vs','crane'].includes(mode)||!this.modePolicy.available.includes(mode))fail(400,'INVALID_MODE','Choose an available game.');
    if(mode===this.mode)return this.state();
    if(authority!=='admin'&&!this.modePolicy.allowHostSelection)fail(403,'ADMIN_REQUIRED','Server admin has not permitted host game selection.');
    if(this.mode==='crane'&&!['LOBBY','SUCCESS','TIMEOUT','ABORTED',...(authority==='admin'?['PAUSED']:[])].includes(this.crane.w.phase))fail(409,'ROUND_ACTIVE','Pause the round as server admin before switching.');
    if(this.mode==='vs'&&!['LOBBY','MATCH_RESULT',...(authority==='admin'?['PAUSED']:[])].includes(this.engine.world.phase))fail(409,'MATCH_ACTIVE','End or operator-pause the match before switching.');
    this.coop.cancel('mode_changed');this.coop.endGoose();this.engine.cancelAll('mode_changed');this.crane.cancel('mode_changed');this.persist();
    const previous=this.mode;this.mode=mode;this.modeEpoch=randomUUID();this.store.saveSetting('mode',mode);
    if(mode==='crane')this.crane.activate();
    if(mode==='vs')for(const c of this.engine.world.carts)c.attemptId=randomUUID();
    if(mode==='coop'){this.coop.respawn();this.coop.persist();}
    else if(!this.members.active)this.members.enable(guests.map(s=>this.guest(s)));
    return this.state();
  }
  setModePolicy(input){
    if(!input||Object.keys(input).some(k=>!['available','allowHostSelection'].includes(k))||!Array.isArray(input.available)||!input.available.length||input.available.some(m=>!['coop','vs','crane'].includes(m))||!input.available.includes(this.mode)||typeof input.allowHostSelection!=='boolean')fail(400,'INVALID_POLICY','Supply available games including the current game and allowHostSelection.');
    this.modePolicy={available:[...new Set(input.available)],allowHostSelection:input.allowHostSelection};this.store.saveSetting('modePolicy',this.modePolicy);return this.modePolicy;
  }
  setCranePolicy(input){if(['LOADING','COUNTDOWN','PAUSED'].includes(this.crane.w.phase))fail(409,'ROUND_RULES_FROZEN','End the Crane round before changing units.');const p=craneRules({...this.crane.policy,...input},CRANE_DEFAULTS);p.revision=this.crane.policy.revision+1;const setup=this.crane.w.setupRules,snapshot=this.crane.snapshot();snapshot.setupRules={...p,target:setup.target,minutes:setup.minutes,automatic:setup.automatic};if(snapshot.returnSetup){const original=snapshot.returnSetup;snapshot.returnSetup={...p,target:original.target,minutes:original.minutes,automatic:original.automatic};}this.store.saveSettings({cranePolicy:p,crane:snapshot});this.crane.policy=p;this.crane.w.setupRules=snapshot.setupRules;if(snapshot.returnSetup)this.crane.w.returnSetup=snapshot.returnSetup;return p;}
  admitCrane(body,owner,options,{p:raw,name,key,fingerprint}){
    if(!CRANE_COMMANDS.includes(raw.command))fail(409,'WRONG_MODE','Use Crane commands in Crane.');
    this.crane.assertContext(body);
    const member=owner?this.members.memberForSession(owner):this.members.memberForKey(key);
    if((!member||(!owner&&!member.integration))&&!options.diagnostic)fail(409,'ENROLLMENT_REQUIRED','Enroll before operating Crane.');
    const p=craneParameters(raw,this.crane.w.rules);this.crane.checkAdmission(p);
    const now=this.now(),old=this.players.get(key),wait=(old?.nextAllowedAt??0)-now;
    if(wait>0&&!options.bypassCooldown)fail(429,'USER_COOLDOWN','Wait before your next command.',{retryAfterMs:wait});
    if(this.results.size>=10000)fail(429,'SERVER_BUSY','Recent command capacity reached.',{retryAfterMs:1000});
    if(options.diagnostic||options.bypassCooldown||(this.crane.w.runInfo?.kind==='normal'&&this.crane.w.runInfo.cooldownMs!==this.config.cooldownMs))this.crane.markAdminTest();
    const player={...old,key,name,mode:this.config.useUserGuid?'guid':'name',guid:this.config.useUserGuid?p.userGuid.toLowerCase():undefined,acceptedCount:(old?.acceptedCount??0)+1,lastCommand:p.command,lastSeen:now,nextAllowedAt:options.bypassCooldown?Math.max(now,old?.nextAllowedAt??0):now+this.config.cooldownMs};
    this.coop.persist(player);this.players.set(key,player);
    const receipt={id:randomUUID(),status:'accepted',acceptedAt:now,nextAllowedAt:player.nextAllowedAt,mode:'crane',modeEpoch:this.crane.epoch,roundId:this.crane.w.roundId,attemptId:this.crane.w.attemptId};
    const r={...receipt,user:name,command:p.command,parameters:Object.fromEntries(['distance','angleDeg','durationMs','enabled'].filter(k=>p[k]!==undefined).map(k=>[k,p[k]])),sequence:++this.coop.sequence,actualDistance:0};this.results.set(r.id,r);this.feed.push(r);
    this.crane.enqueue(p,{owner:owner??key,name,finish:(status,reason,details={})=>{r.status=status;Object.assign(r,details);if(reason)r.reason=reason;this.onEvent({type:'result',command:r})}});
    if(body.requestId)this.retries.set(`${key}:${body.requestId}`,{fingerprint,receipt,acceptedAt:now});
    if(!owner&&!options.diagnostic)this.members.integrationActivity(key);this.onEvent({type:'accepted',command:r});return receipt;
  }
  setPolicy(input){
    this.ensureReady();
    const policy=validatePolicy(input,this.policy);
    const active=this.mode==='vs'&&this.engine.world.rulesFrozen;
    if(active&&['moveDistance','steering','moveLocked','steeringLocked'].some(k=>policy[k]!==this.policy[k]))fail(409,'MATCH_RULES_FROZEN','End the match before changing control units.');
    this.store.saveSetting('controlPolicy',policy);this.coop.policy=policy;
    if(this.mode!=='vs'||!this.engine.world.rulesFrozen){
      const setup=this.engine.world.setupRules;
      if(policy.moveLocked){setup.moveDistance=policy.moveDistance;setup.moveLocked=true}
      if(policy.steeringLocked){setup.steering=policy.steering;setup.steeringLocked=true}
    }
    if(policy.gooseLockedOff){this.engine.world.setupRules.gooseEnabled=false;this.engine.forceGooseOff();}
    for(const list of [this.coop.queue,this.coop.instant])for(const a of list){try{applyControls(a.p,policy)}catch{this.coop.outcome(a,'cancelled','control_policy_changed')}}
    this.coop.queue=this.coop.queue.filter(a=>a.r.status==='accepted');this.coop.instant=this.coop.instant.filter(a=>a.r.status==='accepted');
    return policy;
  }
  matchRules(input={}){
    const keys=['rounds','roundMinutes','moveDistance','steering','moveLocked','steeringLocked','gooseEnabled'];
    if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(k=>!keys.includes(k)))fail(400,'INVALID_RULES','Supply documented match rules.');
    const p=this.policy,r={rounds:5,roundMinutes:8,moveDistance:p.moveDistance,steering:p.steering,moveLocked:false,steeringLocked:false,gooseEnabled:false,...input};
    for(const [key,locked]of [['moveDistance','moveLocked'],['steering','steeringLocked']]){
      if(p[locked]&&((input[key]!==undefined&&input[key]!==p[key])||input[locked]===false))fail(409,'CONTROL_VALUE_LOCKED',`${key} is locked by server admin.`);
      if(p[locked]){r[key]=p[key];r[locked]=true;r[key==='steering'?'steeringLockSource':'moveLockSource']='server'}
    }
    if(p.gooseLockedOff&&r.gooseEnabled)fail(409,'GOOSE_DISABLED','Server admin locked VS saves off.');
    if(r.moveLocked&&!r.moveLockSource)r.moveLockSource='host';
    if(r.steeringLocked&&!r.steeringLockSource)r.steeringLockSource='host';
    return {...r,revision:p.revision};
  }
  hostAction(s,body){
    if(!this.members.active)fail(409,'HOST_REQUIRED','Join a hosted game.');
    if(!body||typeof body!=='object')fail(400,'INVALID_ACTION','Supply action and current context.');
    this.members.assertHost(s.id,body.context);
    if(body.action==='mode')return this.setMode(body.mode,[],'host');
    if(this.mode==='coop')fail(409,'HOST_ACTION_UNAVAILABLE','Use server admin for Cart Cooperative controls.');
    return this.management(body,s.id,'host');
  }
  management(body,sessionId=null,authority='admin'){
    this.ensureReady();
    if(!body||typeof body!=='object'||Array.isArray(body))fail(400,'INVALID_ACTION','Supply action and documented management fields.');
    const {action}=body;
    if(authority==='admin'&&!body.context)body={...body,context:this.members.context()};
    if(action==='transfer')return authority==='admin'?this.members.assignHost(body.targetId):this.members.transfer(sessionId,body.targetId,body.context);
    if(this.mode==='crane'&&['team','shuffle'].includes(action))fail(409,'WRONG_MODE','Crane is cooperative; all players share one machine.');
    if(action==='team')return this.members.setTeam(sessionId,body.targetId,body.teamId,body.context,{admin:authority==='admin'});
    if(action==='shuffle')return this.members.shuffle(sessionId,body.context,{admin:authority==='admin'});
    if(this.mode==='crane'){
      const c=this.crane;if(action==='configure')c.configure(body.rules);else if(action==='start'||action==='retry'||action==='next'||action==='practice')c.start({admin:authority==='admin',participants:this.members.members.size,retry:action==='retry',next:action==='next',practice:action==='practice'});else if(action==='pause'||action==='resume')c[action](authority);else if(action==='endRound'){if(!['COUNTDOWN','LOADING','PAUSED'].includes(c.w.phase))fail(409,'INVALID_PHASE','End a countdown, loading or paused Crane round.');c.result('aborted');}else fail(400,'INVALID_ACTION','Unknown Crane action.');return this.state();
    }
    if(action==='configure')this.engine.configure(this.matchRules(body.rules));
    else if(action==='start'){
      const saved=this.engine.world.setupRules;
      const rules=body.rules??Object.fromEntries(['rounds','roundMinutes','moveDistance','steering','moveLocked','steeringLocked','gooseEnabled'].map(k=>[k,saved[k]]));
      this.engine.start(this.matchRules(rules));
    }
    else if(action==='pause'||action==='resume')this.engine[action](authority);
    else if(action==='endRound')this.engine.endRound();
    else if(action==='endMatch')this.engine.endMatch();
    else if(!['transfer','team','shuffle'].includes(action))fail(400,'INVALID_ACTION','Unknown match action.');
    return this.state();
  }
  resetGameState(confirmation) {
    this.ensureReady();
    if (confirmation !== 'RESET GAME STATE') fail(400,'RESET_CONFIRMATION_REQUIRED','Type RESET GAME STATE exactly to confirm factory reset and disconnect all guests.');
    const nextConfig=applyFactoryGameDefaults({...this.config});
    const scratch=new Store(':memory:');
    let coop,crane,engine;
    const audit={id:randomUUID(),type:'gameReset',user:'Server admin',command:'resetGameState',parameters:{},status:'completed',sequence:1,acceptedAt:this.now()};
    try {
      coop=new Game(scratch,nextConfig,{now:this.now});
      crane=new Crane({policy:CRANE_DEFAULTS,now:this.now,recordContext:()=>({cooldownMs:this.config.cooldownMs})});
      engine=new Competition({now:this.now});
      this.store.resetGameState({world:coop.world,crane:crane.snapshot(),competition:engine.snapshot(),audit});
    } finally { scratch.close(); }
    // Do not run old callbacks: they could checkpoint the state just erased.
    Object.assign(this.config,nextConfig);
    coop.store=this.store;coop.config=this.config;coop.onEvent=this.onEvent;coop.feed=[audit];coop.sequence=1;
    crane.save=this.crane.save;
    engine.save=this.engine.save;engine.onEvent=this.engine.onEvent;
    engine.hasTeams=this.engine.hasTeams;engine.awardGoose=this.engine.awardGoose;
    this.coop=coop;this.crane=crane;this.engine=engine;
    this.mode='coop';this.modeEpoch=randomUUID();
    this.modePolicy={available:['coop','vs','crane'],allowHostSelection:false};
    this.members=this.createMembers();
    return this.state();
  }
  admin(action,seed){if(this.mode==='crane'){if(['pause','resume'].includes(action)){this.crane[action]('admin');return this.state()}if(action==='stop'){this.crane.cancel('admin_stop');return this.state()}if(action==='restart'){this.crane.result('aborted');this.crane.start({admin:true,retry:true,test:true});return this.state()}fail(409,'CRANE_ACTION_REQUIRED','Use Crane round controls.')}if(this.mode!=='vs')return this.coop.admin(action,seed);
    if(action==='stop'||action==='pause'){this.engine.pause('admin');return this.state()}
    if(action==='resume'){this.engine.resume('admin');return this.state()}
    fail(409,'VS_ACTION_REQUIRED','Use the competitive match controls.');
  }
}
