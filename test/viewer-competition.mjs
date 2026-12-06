// Renderer/audio acceptance with deterministic authoritative snapshots. Server
// collision, permission and lifecycle outcomes have separate engine/API checks.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,mkdir} from 'node:fs/promises';
import {resolve,extname,join} from 'node:path';
import {tmpdir} from 'node:os';
import {chromium} from 'playwright';
import {generateCompetitiveCourse} from '../src/competition.mjs';
import {batteryCapacity} from '../src/game.mjs';
import {corners} from '../src/course.mjs';
const root=resolve('dist');
const server=createServer(async(req,res)=>{
  try {
    const path=resolve(root,'.'+(req.url==='/'?'/index.html':req.url.split('?')[0]));
    if(!path.startsWith(root+'/'))throw Error();
    res.setHeader('content-type',({'.js':'application/javascript','.css':'text/css','.html':'text/html','.png':'image/png','.svg':'image/svg+xml'})[extname(path)]??'application/octet-stream');
    res.end(await readFile(path));
  }catch{res.statusCode=404;res.end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const browser=await chromium.launch({headless:true,args:['--no-sandbox','--enable-unsafe-swiftshader']});
const errors=[];
let page=await browser.newPage({viewport:{width:1440,height:960}});
async function instrument(target) {
target.on('pageerror',e=>errors.push(e.message));
await target.addInitScript(()=>{
  window.WebSocket=class{
    constructor(){window.cartTestSocket=this;setTimeout(()=>this.onopen?.(),0);}
    close(){this.onclose?.();}
  };
  window.cartTestSend=e=>window.cartTestSocket.onmessage({data:JSON.stringify(e)});
});
}
await instrument(page);
const course=generateCompetitiveCourse('viewer-shared-course',1);
const battery={remainingMs:420000,capacityMs:420000,remainingSeconds:420,started:false,running:false};
let at=Date.now();
const carts=['red','blue'].map((id,i)=>({id,teamId:id,team:id,attemptId:id+'-attempt',phase:'ACTIVE',phaseSince:at,
  cart:{...course.spawns[id],steering:0,wheelTravel:0},battery:{...battery},goose:{stage:'idle',used:false,honks:0},lights:false,falls:0,roundFalls:0}));
let state={mode:'vs',schemaVersion:2,matchId:'viewer-match',roundId:'viewer-round',round:1,rules:{rounds:5},scores:{red:1,blue:0},phase:'RACING',remainingMs:480000,course,carts,
  serverTime:at,feed:[],events:[],hostName:'Synthetic Host',gooseAchievement:true,
  mobile:{enabled:true,count:2,capacity:50,publicOrigin:'http://cart.example'},presentation:{banner:{enabled:false},logo:{enabled:false}}};
async function send(){state.serverTime=at;await page.evaluate(s=>window.cartTestSend({type:'state',state:s}),state);}
const output=process.env.CART_TEST_OUTPUT??join(tmpdir(),'cart-vs-viewer');
try{
  await mkdir(output,{recursive:true});
  await page.goto(`http://127.0.0.1:${server.address().port}`);
  await page.waitForFunction(()=>window.cartTestSocket&&window.cartView?.().renderer);
  const racingContext={matchId:state.matchId,roundId:state.roundId,round:state.round};
  Object.assign(state,{matchId:null,roundId:null,round:0,phase:'LOBBY'});
  await send();
  await page.waitForFunction(()=>window.cartView().carts.length===2);
  assert.ok(Object.keys(await page.evaluate(()=>window.cartView().hazardCounts)).length>0,'A fresh viewer in the initial null-round lobby renders its shared course');
  Object.assign(state,racingContext,{phase:'RACING'}); at+=100; await send();
  let view=await page.evaluate(()=>window.cartView());
  assert.deepEqual(view.carts.map(c=>c.id),['red','blue']);
  assert.deepEqual(view.carts.map(c=>c.roofColor),['df4d45','438de8']);
  assert.ok(view.carts.every(c=>c.bagCount===2&&c.clubCount===8&&c.labelVisible));
  const decks=await page.evaluate(()=>window.cartView({visuals:true}).deckGeometry);
  assert.equal(decks.length,2,'The same shared course uses two static deck draw batches');
  const rectangles=course.platforms.filter(p=>p.shape!=='circle');
  for(const deck of decks){
    assert.equal(deck.count,rectangles.length);
    for(let i=0;i<rectangles.length;i++){
      const expected=corners(rectangles[i]);
      deck.surfaces[i].forEach(([x,y,z],j)=>{
        assert.ok(Math.abs(x-expected[j].x)<.0001&&Math.abs(z-expected[j].z)<.0001,'Rendered deck corners agree with physical platform boundaries');
        assert.ok(Math.abs(y-(deck.layer==='grass'?.11:-.1))<.00001,'Instancing preserves the original visible deck heights');
      });
    }
  }
  console.log('Instanced shared deck:',JSON.stringify(await page.evaluate(()=>window.cartView().renderPerformance)));
  for(const [i,c] of carts.entries()){c.cart={x:0,z:i?2:-2,heading:0,steering:0,wheelTravel:0};c.attemptId+='-contact';}
  at+=100;await send();
  await page.waitForFunction(()=>window.cartView().carts.some(c=>c.labelLift>0));
  const labels=await page.evaluate(()=>window.cartView().carts.map(c=>c.labelBounds));
  const [redLabel,blueLabel]=labels;
  assert.ok(redLabel.right<=blueLabel.left||blueLabel.right<=redLabel.left||redLabel.bottom<=blueLabel.top||blueLabel.bottom<=redLabel.top,'Touching carts retain separate projected team labels');
  for(const c of carts){c.cart={...course.spawns[c.id],steering:0,wheelTravel:0};c.attemptId+='-reset';}
  at+=100;await send();

  assert.equal(await page.locator('[data-join-qr]').isVisible(),true);
  assert.equal(await page.locator('[data-join-link]').textContent(),'http://cart.example/join');
  assert.ok((await page.locator('#competition-hud').textContent()).includes('Synthetic Host'));
  await page.getByRole('button',{name:'Enable sound',exact:true}).click();
  assert.equal((await page.evaluate(()=>window.cartView().audio)).enabled,true);
  // Real Web Audio motor graphs start from actual authoritative displacement.
  at+=100; carts.forEach(c=>{c.cart.x+=1;c.cart.wheelTravel+=1;}); await send();
  await page.waitForFunction(()=>window.cartView().audio.motors===2);
  at+=100;carts.forEach(c=>{c.cart.x-=1;c.cart.wheelTravel-=1;});await send();
  assert.ok((await page.evaluate(()=>window.cartView().audio)).motorStates.every(m=>m.reverse),'Reverse displacement selects the reverse motor cue');
  const contact={id:'contact-one',type:'contact',at,matchId:state.matchId,roundId:state.roundId};
  state.events=[contact];await send();await send();
  assert.equal((await page.evaluate(()=>window.cartView().audio)).played.contact,1);
  await page.evaluate(e=>window.cartTestSend(e),contact);
  assert.equal((await page.evaluate(()=>window.cartView().audio)).played.contact,1);
  const before=await page.evaluate(()=>window.cartView().audio.played);
  at+=100;
  state.events.push({id:'finish-one',type:'finish',at,matchId:state.matchId,roundId:state.roundId});
  await send();
  await page.waitForFunction(()=>window.cartView().audio.played.finish===1);
  assert.equal(before.finish,undefined);
  for(const type of ['fall','respawn','goose','batteryLow','depleted','recharge','countdown','honk','lights','win','draw']) {
    const previousCount=(await page.evaluate(()=>window.cartView().audio)).played[type]??0;
    const e={id:`audio-${type}`,type,at,matchId:state.matchId,roundId:state.roundId,durationMs:100};
    const audio=await page.evaluate(event=>{window.cartTestSend(event);return window.cartView().audio;},e);
    assert.equal(audio.played[type],previousCount+1,`${type} must wire to synthesis`);
    assert.equal(audio.contextState,'running');
    assert.ok(audio.voices>0&&audio.voices<=12,`${type} creates bounded real Web Audio nodes`);
    state.events.push(e);at+=100;await send();
    assert.equal((await page.evaluate(()=>window.cartView().audio)).played[type],previousCount+1,'Snapshots cannot duplicate the live effect');
    await page.waitForTimeout(250);
  }
  // Both cart roofs retain branding without losing team color/text or earned covers.
  state.presentation.logo={enabled:true,url:'/roof-logo.svg'};at+=100;await send();
  await page.waitForFunction(()=>window.cartView().logoLoaded);await send();
  await page.waitForFunction(()=>window.cartView().carts.every(c=>c.logoVisible&&c.gooseCoverVisible));
  carts.forEach(c=>{c.cart.x+=2;c.cart.wheelTravel+=2;});at+=100;await send();
  await page.waitForFunction(()=>window.cartView().carts.every(c=>c.clubRotations.some(r=>r.some(angle=>Math.abs(angle)>.02))));
  assert.ok((await page.evaluate(()=>window.cartView({visuals:true}))).clubRoof.clearance>.25);
  assert.equal((await page.evaluate(()=>window.cartView({visuals:true}))).clubRoof.coverIntersectsRoof,false);
  await page.locator('#volume').fill('0.5');await page.locator('#volume').dispatchEvent('input');
  assert.equal((await page.evaluate(()=>window.cartView().audio)).volume,.5);
  state.phase='PAUSED';at+=100;await send();
  assert.equal((await page.evaluate(()=>window.cartView().audio)).motors,0);
  state.phase='RACING';state.events=[];at+=100;await send();
  await page.screenshot({path:join(output,'vs-day.png')});
  state.course=generateCompetitiveCourse('viewer-shared-course',4);state.roundId='viewer-night';state.round=4;
  for(const c of carts){c.cart={...state.course.spawns[c.id],steering:0,wheelTravel:0};c.attemptId+="-night";c.battery={...battery,remainingMs:batteryCapacity(4),capacityMs:batteryCapacity(4),remainingSeconds:Math.ceil(batteryCapacity(4)/1000)};}
  at+=100;await send();
  await page.waitForFunction(()=>document.body.classList.contains('dark'));
  assert.equal(await page.locator('[data-join-qr]').isVisible(),true);
  await page.screenshot({path:join(output,'vs-night.png')});
  // Music has its own activated loop/mix; muting effects leaves it playing.
  await page.locator('#music').click();
  await page.waitForFunction(()=>window.cartView().music.playing);
  let music=await page.evaluate(()=>window.cartView().music);
  assert.equal(music.volume,.1);assert.equal(music.sources,1);assert.ok(music.duration>16);
  await page.locator('#music-volume').fill('0.2');await page.locator('#music-volume').dispatchEvent('input');
  assert.equal((await page.evaluate(()=>window.cartView().music)).volume,.2);
  assert.equal((await page.evaluate(()=>window.cartView().audio)).volume,.5);
  const musicStarts=(await page.evaluate(()=>window.cartView().music)).starts;
  await send();await send();assert.equal((await page.evaluate(()=>window.cartView().music)).starts,musicStarts);
  state.phase='PAUSED';at+=100;await send();assert.equal((await page.evaluate(()=>window.cartView().music)).sources,0);
  state.phase='RACING';at+=100;await send();await page.waitForFunction(()=>window.cartView().music.playing);
  // Round burst is smaller; match winner comes from final scores, not last round.
  state.phase='ROUND_RESULT';state.result={winner:'blue'};state.scores={red:3,blue:1};at+=100;await send();
  assert.equal(await page.locator('#celebration .confetti i').count(),12);
  state.phase='MATCH_RESULT';state.winner='red';at+=100;await send();
  await page.locator('#celebration h1').filter({hasText:'RED WINS THE MATCH!'}).waitFor();
  assert.ok((await page.locator('#celebration').textContent()).includes('RED 3 — 1 BLUE'));
  assert.equal(await page.locator('#celebration .confetti i').count(),64);
  await page.screenshot({path:join(output,'match-victory.png')});
  await page.waitForTimeout(4100);assert.equal(await page.locator('#celebration .confetti i').count(),0);
  await send();assert.equal(await page.locator('#celebration .confetti i').count(),0,'Snapshots do not replay celebration');
  await page.evaluate(()=>window.cartTestSocket.onclose());await send();
  assert.equal(await page.locator('#celebration .confetti i').count(),0,'Reconnect result is static');
  assert.equal((await page.evaluate(()=>window.cartView().music)).sources,1);
  state.winner=null;state.matchId='drawn-match';at+=100;await send();
  assert.ok((await page.locator('#celebration').textContent()).includes('MATCH DRAW'));
  assert.equal(await page.locator('#celebration .confetti i').count(),0);
  state.phase='RACING';at+=100;await send();assert.equal(await page.locator('#celebration').isVisible(),false);
  await page.getByRole('button',{name:'Mute sound',exact:true}).click();
  assert.equal((await page.evaluate(()=>window.cartView().audio)).enabled,false);
  // Reconnecting with completed recent effects establishes a silent baseline.
  await page.evaluate(()=>window.cartTestSocket.close());
  await page.waitForFunction(()=>!window.cartView().connected);
  await page.waitForTimeout(1300);at+=1500;await send();
  assert.equal((await page.evaluate(()=>window.cartView().audio)).played.finish,1);
  const beforeRestore=await page.evaluate(()=>window.cartView().renderPerformance);
  if(beforeRestore.qualityScale===.6)assert.equal(beforeRestore.shadowFilter,'basic','Lowest quality uses the cheaper shadow filter while retaining shadows');
  assert.equal(beforeRestore.shadowsEnabled,true);
  const competitiveState=state;
  state={...state,...carts[0],mode:'coop',level:1,levelInstanceId:'first-coop-restore',phase:'ACTIVE',phaseSince:at,course,battery:{...battery},lights:false,goose:{stage:'idle',used:true,honks:0},feed:[],events:[]};
  at+=100;await send();
  await page.waitForFunction(()=>window.cartView().renderPerformance.qualityScale===1&&window.cartView().renderPerformance.shadowSize===2048&&window.cartView().renderPerformance.shadowFilter==='pcf-soft');
  console.log('Quality restored:',JSON.stringify({before:beforeRestore,after:await page.evaluate(()=>window.cartView().renderPerformance)}));
  state=competitiveState;
  // A separate viewer reads reduced-motion at startup. Inspect actual object
  // transforms during a fall, then its bag reattachment and a permitted goose.
  await page.close();
  page=await browser.newPage({viewport:{width:1440,height:960},reducedMotion:'reduce'});
  await instrument(page);await page.goto(`http://127.0.0.1:${server.address().port}`);
  await page.waitForFunction(()=>window.cartTestSocket&&window.cartView?.().renderer);
  state.events=[];state.phase='RACING';at+=100;await send();
  assert.equal(await page.evaluate(()=>window.cartView().reducedMotion),true);
  state.phase='MATCH_RESULT';state.winner='blue';at+=100;await send();
  assert.ok((await page.locator('#celebration').textContent()).includes('BLUE WINS THE MATCH!'));
  assert.equal(await page.locator('#celebration .confetti i').count(),0,'Reduced motion retains static winner and score');
  state.phase='RACING';at+=100;await send();

  await page.waitForFunction(()=>window.cartView().logoLoaded);await send();
  carts.forEach(c=>{c.cart.x+=2;c.cart.wheelTravel+=2;});at+=100;await send();
  await page.waitForTimeout(100);
  view=await page.evaluate(()=>window.cartView());
  assert.ok(view.carts.every(c=>c.clubRotations.every(r=>r.every(angle=>Math.abs(angle)<.034))),'Reduced-motion limits wobble on every club axis');
  assert.ok(view.carts.every(c=>c.logoVisible&&c.gooseCoverVisible));
  carts[0].phase='FALLING';carts[0].phaseSince=at-800;at+=100;await send();
  await page.waitForFunction(()=>window.cartView().carts[0].bagsDetached);
  view=await page.evaluate(()=>window.cartView());
  assert.equal(view.carts[1].bagsDetached,false,'The opponent retains its bags');
  assert.ok(view.carts[0].bagRotations.every(r=>r[0]===0&&r[2]===0),'Reduced-motion fall omits spinning bags');
  assert.ok(view.carts[0].position[1]<0,'Falling cart leaves the platform while shared framing stays at deck height');
  await page.screenshot({path:join(output,'vs-reduced-fall.png')});
  carts[0].phase='ACTIVE';carts[0].attemptId+='-respawn';carts[0].phaseSince=at;at+=100;await send();
  await page.waitForFunction(()=>window.cartView().carts.every(c=>!c.bagsDetached));
  carts[0].goose={stage:'walking',used:true,elapsedMs:1000,since:at-1000};at+=100;await send();
  await page.waitForFunction(()=>window.cartView().gooseVisible&&window.cartView().goosePosition.every(Number.isFinite));
  const goose=await page.evaluate(()=>window.cartView({visuals:true}).gooseVisibility);
  assert.ok(goose.onScreenSamples>0,'The rescue goose projects onto the shared view');
  state.phase='LOBBY';state.aborted=true;at+=100;await send();
  await page.locator('#announcement').filter({hasText:'Partial scores retained'}).waitFor();
  state={...state,...carts[0],mode:'coop',level:1,levelInstanceId:'synthetic-coop',phase:'ACTIVE',phaseSince:at,course,battery:{...battery},lights:false,goose:{stage:'idle',used:true,honks:0},feed:[],events:[]};
  at+=100;await send();
  await page.waitForFunction(()=>window.cartView().state.mode==='coop'&&window.cartView().renderPerformance.qualityScale===1&&window.cartView().renderPerformance.shadowSize===2048&&window.cartView().renderPerformance.shadowFilter==='pcf-soft');
  assert.equal((await page.evaluate(()=>window.cartView().renderPerformance)).shadowsEnabled,true,'Adaptive quality retains world shadows');
  assert.equal((await page.evaluate(()=>window.cartView().renderPerformance)).pixelRatio,1,'Returning to co-op restores its original drawing resolution');

  assert.deepEqual(errors,[]);
  console.log('Two-cart viewer, team roofs/branding, normal and reduced-motion bags/clubs/fall/respawn/goose, shared-course QR day/night, all Web Audio effects/reverse motor graphs, dedup, volume, pause, mute and reconnect passed. Synthetic screenshots:',output);
}finally{await browser.close();await new Promise(r=>server.close(r));}
