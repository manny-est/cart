import test from 'node:test';
import assert from 'node:assert/strict';
import { CartSound } from '../src/sound.mjs';
const param = () => ({ value: 0, setValueAtTime(v) { this.value=v; }, linearRampToValueAtTime(v) { this.value=v; }, exponentialRampToValueAtTime(v) { this.value=v; }, setTargetAtTime(v) { this.value=v; } });
function context() {
  const node = () => ({ connect() {}, disconnect() {}, start() {}, stop() { this.stopped=true; }, frequency:param(), gain:param(), Q:param() });
  return { currentTime:0, destination:{}, sampleRate:8000, resume:async()=>{}, createGain:node, createOscillator:node, createBufferSource:node, createBiquadFilter:node,
    createBuffer:(_,n)=>({getChannelData:()=>new Float32Array(n)}) };
}
const cart = (id='red',x=0) => ({id,attemptId:`${id}-attempt`,phase:'ACTIVE',cart:{x,z:0,heading:0},battery:{remainingMs:420000,capacityMs:420000},goose:{stage:'idle'}});
const snapshot = (at=10000,carts=[cart()],events=[])=>({mode:'vs',serverTime:at,carts,competition:{matchId:'m',roundId:'r',phase:'RACING',events}});
test('audio baselines, duplicate snapshots and reconnects cannot replay one-shots',async()=>{
  const audio=new CartSound({context}); await audio.enable();
  const old={id:'old',type:'finish',at:9900,matchId:'m',roundId:'r'};
  audio.update(snapshot(10000,[cart()],[old])); assert.deepEqual(audio.played,{});
  const fresh={id:'new',type:'contact',at:10100,matchId:'m',roundId:'r'};
  audio.update(snapshot(10100,[cart()],[old,fresh])); assert.equal(audio.played.contact,1);
  audio.update(snapshot(10200,[cart()],[old,fresh])); assert.equal(audio.played.contact,1);
  audio.event({id:'wrong-round',type:'win',at:10200,matchId:'m',roundId:'old-round'},snapshot(10200));
  assert.equal(audio.played.win,undefined);
  audio.disconnect(); audio.update(snapshot(10300,[cart()],[{id:'while-away',type:'win',at:10250}]));
  assert.equal(audio.played.win,undefined);
  audio.event({type:'result',command:{id:'drive',status:'completed',command:'forward'}},snapshot(10300));
  assert.equal(audio.played.draw,undefined);
});
test('actual displacement starts at most two motors; pause, hidden, mute and disconnect stop them',async()=>{
  const audio=new CartSound({context}); await audio.enable();
  audio.update(snapshot(10000,[cart('red'),cart('blue')]));
  assert.equal(audio.motors.size,0);
  audio.update(snapshot(10100,[cart('red',1),cart('blue',1)])); assert.equal(audio.motors.size,2);
  audio.setVolume(.7); assert.equal(audio.volume,.7); assert.equal(audio.master.gain.value,.7);
  const paused=snapshot(10200,[cart('red',2),cart('blue',2)]); paused.competition.phase='PAUSED';
  audio.update(paused); assert.equal(audio.motors.size,0);
  audio.update(snapshot(10300,[cart('red',3),cart('blue',3)])); assert.equal(audio.motors.size,2);
  audio.update(snapshot(10400),true,false); assert.equal(audio.motors.size,0);
  audio.update(snapshot(10500,[cart('red',4)])); audio.update(snapshot(10600,[cart('red',5)]));
  audio.mute(); assert.equal(audio.motors.size,0); assert.equal(audio.master.gain.value,0);
  assert.ok([...audio.voices].every(v=>v.stopped));
});
test('effects and resting contacts have bounded voices and event memory',async()=>{
  const audio=new CartSound({context}); await audio.enable(); audio.update(snapshot());
  for(let i=0;i<100;i++) audio.event({id:`impact-${i}`,type:'contact',at:10100+i},snapshot(10200));
  assert.equal(audio.played.contact,1);
  for(let i=0;i<100;i++) audio.event({id:`horn-${i}`,type:'honk',at:10300+i},snapshot(10400));
  assert.ok(audio.voices.size<=12);
  for(let i=0;i<600;i++) audio.event({id:`event-${i}`,type:'lights',at:10500+i},snapshot(11100));
  assert.ok(audio.seen.size<=512);
  audio.disconnect(); assert.equal(audio.live,false);
});

test('new-round events arriving before the snapshot remain eligible once its context arrives',async()=>{
  const audio=new CartSound({context}); await audio.enable(); audio.update(snapshot());
  const event={id:'next-round-countdown',type:'countdown',at:10100,matchId:'m',roundId:'next'};
  audio.event(event,snapshot(10050)); assert.equal(audio.played.countdown,undefined);
  const next=snapshot(10100,[cart()],[event]); next.competition.roundId='next';
  audio.update(next); assert.equal(audio.played.countdown,1);
  audio.update(next); assert.equal(audio.played.countdown,1);
});

test('VS command receipts do not duplicate the engine effect event',async()=>{
  const audio=new CartSound({context});await audio.enable();audio.update(snapshot());
  audio.event({type:'result',command:{id:'lights-command',command:'lights',status:'completed'}},snapshot(10100));
  assert.equal(audio.played.lights,undefined);
  audio.event({type:'lights',id:'lights-effect',at:10100,matchId:'m',roundId:'r'},snapshot(10100));
  assert.equal(audio.played.lights,1);
});

 test('Crane countdown sounds 3 at phase entry, then 2/1 once; reconnect does not replay',()=>{const sound=new CartSound(),heard=[];sound.enabled=true;sound.cue=type=>heard.push(type);const state={mode:'crane',modeEpoch:'epoch',roundId:'round',phase:'LOBBY',serverTime:1000,countdownMs:3000,remainingMs:480000,events:[],crane:{x:0,y:3,z:20,yaw:0,moving:false}};sound.update(state);sound.update({...state,phase:'COUNTDOWN',serverTime:1050});sound.update({...state,phase:'COUNTDOWN',serverTime:1100});sound.update({...state,phase:'COUNTDOWN',countdownMs:2000,serverTime:2050});assert.deepEqual(heard,['countdown','countdown']);sound.disconnect();sound.update({...state,phase:'COUNTDOWN',countdownMs:2000,serverTime:2100});assert.equal(heard.length,2);sound.update({...state,phase:'COUNTDOWN',countdownMs:1000,serverTime:3050});assert.equal(heard.length,3)});

test('Crane travel, hoist and yaw motors have distinct profiles with one bounded loop',async()=>{
 const audio=new CartSound({context});await audio.enable();
 const pose={x:0,z:0,heading:0};const frequencies=[];
 for(const kind of ['travel','hoist','yaw']){audio.motor('crane',4,pose,pose,false,kind);assert.equal(audio.motors.size,1);frequencies.push(audio.motors.get('crane').osc.frequency.value);assert.equal(audio.diagnostics().motorStates[0].kind,kind)}
 assert.equal(new Set(frequencies).size,3);audio.mute();assert.equal(audio.motors.size,0);
});
