// Renderer/audio acceptance with deterministic authoritative snapshots. Server
// collision, permission and lifecycle outcomes have separate engine/API checks.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,mkdir} from 'node:fs/promises';
import {resolve,extname,join} from 'node:path';
import {tmpdir} from 'node:os';
import {chromium} from 'playwright';
import {generateCourse} from '../src/course.mjs';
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
const errors=[], page=await browser.newPage({viewport:{width:1440,height:960}});
page.on('pageerror',e=>errors.push(e.message));
await page.addInitScript(()=>{
  window.WebSocket=class{
    constructor(){window.cartTestSocket=this;setTimeout(()=>this.onopen?.(),0);}
    close(){this.onclose?.();}
  };
  window.cartTestSend=e=>window.cartTestSocket.onmessage({data:JSON.stringify(e)});
});
const course=generateCourse('viewer-shared-course',1);
const battery={remainingMs:420000,capacityMs:420000,remainingSeconds:420,started:false,running:false};
let at=Date.now();
const carts=['red','blue'].map((id,i)=>({id,teamId:id,team:id,attemptId:id+'-attempt',phase:'ACTIVE',phaseSince:at,
  cart:{...course.spawn,z:course.spawn.z+(i?4:-4),steering:0,wheelTravel:0},battery:{...battery},goose:{stage:'idle',used:false,honks:0},lights:false,falls:0,roundFalls:0}));
let state={mode:'vs',schemaVersion:2,matchId:'viewer-match',roundId:'viewer-round',round:1,rules:{rounds:5},scores:{red:1,blue:0},phase:'RACING',remainingMs:480000,course,carts,
  serverTime:at,feed:[],events:[],hostName:'Synthetic Host',gooseAchievement:true,
  mobile:{enabled:true,count:2,capacity:50,publicOrigin:'http://cart.example'},presentation:{banner:{enabled:false},logo:{enabled:false}}};
async function send(){state.serverTime=at;await page.evaluate(s=>window.cartTestSend({type:'state',state:s}),state);}
const output=process.env.CART_TEST_OUTPUT??join(tmpdir(),'cart-vs-viewer');
try{
  await mkdir(output,{recursive:true});
  await page.goto(`http://127.0.0.1:${server.address().port}`);
  await page.waitForFunction(()=>window.cartTestSocket&&window.cartView?.().renderer);
  await send();
  await page.waitForFunction(()=>window.cartView().carts.length===2);
  let view=await page.evaluate(()=>window.cartView());
  assert.deepEqual(view.carts.map(c=>c.id),['red','blue']);
  assert.deepEqual(view.carts.map(c=>c.roofColor),['df4d45','438de8']);
  assert.ok(view.carts.every(c=>c.bagCount===2&&c.clubCount===8&&c.labelVisible));
  assert.equal(await page.locator('[data-join-qr]').isVisible(),true);
  assert.equal(await page.locator('[data-join-link]').textContent(),'http://cart.example/join');
  assert.ok((await page.locator('#competition-hud').textContent()).includes('Synthetic Host'));
  await page.getByRole('button',{name:'Enable sound',exact:true}).click();
  assert.equal((await page.evaluate(()=>window.cartView().audio)).enabled,true);
  // Real Web Audio motor graphs start from actual authoritative displacement.
  at+=100; carts.forEach(c=>{c.cart.x+=1;c.cart.wheelTravel+=1;}); await send();
  await page.waitForFunction(()=>window.cartView().audio.motors===2);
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
  await page.locator('#volume').fill('0.5');await page.locator('#volume').dispatchEvent('input');
  assert.equal((await page.evaluate(()=>window.cartView().audio)).volume,.5);
  state.phase='PAUSED';at+=100;await send();
  assert.equal((await page.evaluate(()=>window.cartView().audio)).motors,0);
  state.phase='RACING';state.events=[];at+=100;await send();
  await page.screenshot({path:join(output,'vs-day.png')});
  state.course={...course,dark:true};state.roundId='viewer-night';state.round=4;at+=100;await send();
  await page.waitForFunction(()=>document.body.classList.contains('dark'));
  assert.equal(await page.locator('[data-join-qr]').isVisible(),true);
  await page.screenshot({path:join(output,'vs-night.png')});
  await page.getByRole('button',{name:'Mute sound',exact:true}).click();
  assert.equal((await page.evaluate(()=>window.cartView().audio)).enabled,false);
  // Reconnecting with completed recent effects establishes a silent baseline.
  await page.evaluate(()=>window.cartTestSocket.close());
  await page.waitForFunction(()=>!window.cartView().connected);
  await page.waitForTimeout(1300);at+=1500;await send();
  assert.equal((await page.evaluate(()=>window.cartView().audio)).played.finish,1);
  assert.deepEqual(errors,[]);
  console.log('Two-cart viewer, roof/team identity, bags/clubs, QR day/night, Web Audio graphs, actual-motion motors, effects, dedup, volume, pause, mute and reconnect passed. Synthetic screenshots:',output);
}finally{await browser.close();await new Promise(r=>server.close(r));}
