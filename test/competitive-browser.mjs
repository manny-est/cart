// End-to-end competitive journey against a real isolated application and server
// simulation. Browser phones are emulated; this makes no physical-device claim.
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {chromium,devices} from 'playwright';
import {createApp} from '../src/server.mjs';
import {Store} from '../src/store.mjs';
import {readConfig} from '../src/config.mjs';
const external=process.env.CART_TEST_URL;
if(external&&process.env.CART_TEST_ISOLATED!=='1')throw Error('External competitive acceptance requires CART_TEST_ISOLATED=1 and independent test credentials');
const password=external?process.env.ADMIN_PASSWORD:randomBytes(24).toString('hex'),
  token=external?process.env.API_TOKEN:randomBytes(24).toString('hex');
assert.ok(password&&token,'Independent ADMIN_PASSWORD and API_TOKEN are required');
let app;
if(!external){
  app=await createApp(readConfig({ADMIN_PASSWORD:password,API_TOKEN:token,MOBILE_JOIN_ENABLED:'true'}),{store:new Store(':memory:')});
  await app.listen({host:'127.0.0.1',port:0});
}
const serverURL=external??`http://127.0.0.1:${app.server.address().port}`;
const screenURL=new URL(serverURL);
if(['127.0.0.1','localhost','[::1]'].includes(screenURL.hostname))screenURL.hostname='cart.test';
const base=screenURL.origin;
const output=process.env.CART_COMPETITIVE_TEST_OUTPUT??join(tmpdir(),'cart-competitive-browser');
await mkdir(output,{recursive:true});
const browser=await chromium.launch({headless:true,args:['--no-sandbox','--enable-unsafe-swiftshader','--no-proxy-server','--host-resolver-rules=MAP cart.test 127.0.0.1']});
const errors=[],phoneRequests=[],controllerResponses=[];
let viewer,admin,red,blue;
const controller=page=>page.evaluate(()=>fetch('/api/v1/mobile/state').then(r=>r.json()));
const publicState=()=>fetch(serverURL+'/api/v1/state').then(r=>r.json());
async function until(check,message){for(let i=0;i<100;i++){if(await check())return;await new Promise(r=>setTimeout(r,100));}throw Error(message);}
async function phone(name,profile){
  const context=await browser.newContext({...devices[profile]});
  const page=await context.newPage();
  page.on('pageerror',e=>errors.push(e.message));
  page.on('request',r=>phoneRequests.push(r.url()));
  page.on('response',async r=>{
    if(r.url().endsWith('/mobile/state')&&r.ok()){
      const data=await r.json().catch(()=>null);
      if(data)controllerResponses.push(data);
    }
  });
  await page.goto(base+'/join');
  await page.locator('#guest-name').fill(name);
  await page.waitForFunction(()=>!document.querySelector('#guest-join').disabled);
  await page.locator('#guest-join').click();
  await page.locator('#controller').waitFor({state:'visible'});
  return page;
}
async function hostClick(page,action){
  if(!await page.locator('#host-panel').evaluate(n=>n.open))await page.locator('#host-panel summary').click();
  await page.locator(`[data-host-action="${action}"]`).click();
}
try{
  const context=await browser.newContext({viewport:{width:1440,height:960}});
  context.on('page',p=>{
    p.on('pageerror',e=>errors.push(e.message));
    p.on('crash',()=>errors.push('Browser page crashed'));
  });
  await context.addInitScript(()=>{
    const Native=window.WebSocket;
    window.cartCompetitiveTransport={states:0,closes:[]};
    window.WebSocket=class extends Native {
      constructor(...args){
        super(...args);
        this.addEventListener('message',event=>{try{if(JSON.parse(event.data).type==='state')window.cartCompetitiveTransport.states++;}catch{}});
        this.addEventListener('close',event=>{window.cartCompetitiveTransport.closes.push({code:event.code,reason:event.reason});window.cartCompetitiveTransport.closes=window.cartCompetitiveTransport.closes.slice(-4);});
      }
    };
  });
  viewer=await context.newPage();await viewer.goto(base);
  await viewer.waitForFunction(()=>window.cartView?.().connected&&window.cartView().renderer);
  const coop=await publicState();assert.equal(coop.mode,'coop');
  admin=await context.newPage();await admin.goto(base+'/admin');
  await admin.locator('#password').fill(password);await admin.locator('#login-form button').click();
  await admin.locator('#dashboard').waitFor({state:'visible'});
  // An external gate shares disposable state with preceding image tests. Clear
  // their transient enrollment using normal admin disable/enable protections.
  const mobileReset=await admin.evaluate(async()=>{
    const session=await fetch('/api/v1/admin/state').then(r=>r.json());
    const statuses=[];
    for(const enabled of [false,true]){
      const r=await fetch('/api/v1/admin/mobile',{method:'POST',headers:{'content-type':'application/json','x-csrf-token':session.csrfToken},body:JSON.stringify({enabled})});
      statuses.push(r.status);
    }
    return statuses;
  });
  assert.deepEqual(mobileReset,[200,200]);
  await admin.locator('#competition-admin summary').click();
  // Operator locks apply to Host choices and ordinary driving alike.
  await admin.locator('#policy-distance').fill('5');
  await admin.locator('#policy-angle').fill('10');
  await admin.locator('#policy-move-lock').check();
  await admin.locator('#policy-goose-lock').check();
  await admin.locator('#policy-form button[type="submit"]').click();
  await until(async()=>(await publicState()).controlPolicy.moveLocked,'Server policy was not saved');
  await admin.locator('#admin-mode').selectOption('vs');await admin.locator('#save-mode').click();
  await viewer.waitForFunction(()=>window.cartView().state.mode==='vs'&&window.cartView().carts.length===2);
  assert.equal((await publicState()).membership.host,null,'A viewer and password admin cannot claim hosting');
  red=await phone('Alex','iPhone 13');blue=await phone('Blair','Pixel 7');
  const a=await controller(red), b=await controller(blue);
  assert.equal(a.teamId,'red');assert.equal(b.teamId,'blue');assert.equal(a.isHost,true);assert.equal(b.isHost,false);
  await red.locator('#host-panel').waitFor({state:'visible'});
  assert.equal(await blue.locator('#host-panel').isVisible(),false);
  assert.equal(await red.locator('#guest-distance').isDisabled(),true);
  await red.locator('#guest-locks').filter({hasText:'server admin'}).waitFor();
  for(const phonePage of [red,blue])assert.ok(await phonePage.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Visible rules must fit the phone width');
  await red.locator('#host-panel summary').click();
  assert.equal(await red.locator('#host-distance').isDisabled(),true);
  assert.equal(await red.locator('#host-goose').isDisabled(),true);
  await red.locator('#host-rounds').fill('1');await red.locator('#host-minutes').fill('2');
  await red.locator('#host-rules button[type="submit"]').click();
  await until(async()=>(await publicState()).rules.rounds===1,'Host match configuration was not saved');
  await red.screenshot({path:join(output,'host-setup.png'),fullPage:true});
  await hostClick(red,'start');
  await until(async()=>(await publicState()).phase==='COUNTDOWN','Start did not enter countdown');
  await until(async()=>(await publicState()).phase==='RACING','Three-second countdown did not open the race');
  await red.waitForFunction(()=>!document.querySelector('[data-guest-command="forward"]').disabled);
  await blue.waitForFunction(()=>!document.querySelector('[data-guest-command="forward"]').disabled);
  const start=await publicState();
  await viewer.getByRole('button',{name:'Enable sound',exact:true}).click();
  await Promise.all([red.locator('[data-guest-command="forward"]').click(),blue.locator('[data-guest-command="forward"]').click()]);
  await until(async()=>{
    const s=await publicState();
    return s.carts.every(c=>c.cart.x>start.carts.find(v=>v.id===c.id).cart.x+4);
  },'Both phone presses must move their independently assigned carts');
  assert.equal((await controller(red)).acceptedCount,a.acceptedCount+1);
  assert.equal((await controller(blue)).acceptedCount,b.acceptedCount+1);
  await viewer.bringToFront();
  await Promise.all([
    viewer.waitForFunction(()=>window.cartView().state.feed.some(r=>r.user==='Alex')&&window.cartView().state.feed.some(r=>r.user==='Blair')),
    viewer.locator('#feed .feed-entry').filter({hasText:'Alex'}).waitFor(),
    viewer.locator('#feed .feed-entry').filter({hasText:'Blair'}).waitFor(),
  ]);
  assert.ok((await viewer.locator('#feed').textContent()).includes('red'));
  assert.ok((await viewer.locator('#feed').textContent()).includes('blue'));
  const accepted=await viewer.locator('#feed .feed-entry').evaluateAll(nodes=>nodes.map(n=>Number(n.dataset.acceptedAt)));
  assert.ok(accepted.every(t=>t<=Date.now()&&Date.now()-t<30000),'Activity keeps original acceptance timestamps');
  await viewer.screenshot({path:join(output,'shared-match.png')});
  // Transfer is management authority only; cooldown and teams remain unchanged.
  const beforeTransfer=await controller(red);
  await red.locator('#host-participant').selectOption(b.memberId);
  await hostClick(red,'transfer');
  await red.locator('#host-panel').waitFor({state:'hidden'});
  await blue.locator('#host-panel').waitFor({state:'visible'});
  const afterTransfer=await controller(red);
  assert.equal(afterTransfer.teamId,beforeTransfer.teamId);
  assert.equal(afterTransfer.nextAllowedAt,beforeTransfer.nextAllowedAt);
  const forbidden=await red.evaluate(async old=>{
    const session=await fetch('/api/v1/mobile/session').then(r=>r.json());
    const r=await fetch('/api/v1/mobile/host',{method:'POST',headers:{'content-type':'application/json','x-csrf-token':session.csrfToken},body:JSON.stringify({action:'pause',context:old.membership.context})});
    return r.status;
  },beforeTransfer);
  assert.equal(forbidden,403,'Transferred host loses server authority immediately');
  // Server admin pause remains an operator lock on the phone Host Resume.
  await admin.locator('[data-match-action="pause"]').click();
  await until(async()=>(await publicState()).phase==='PAUSED','Server pause did not reach simulation');
  const paused=await publicState();
  await blue.locator('#guest-team').filter({hasText:'PAUSED'}).waitFor();
  await hostClick(blue,'resume');
  await blue.locator('#host-feedback').filter({hasText:'Only server admin'}).waitFor();
  assert.equal((await publicState()).phase,'PAUSED');
  assert.equal((await publicState()).remainingMs,paused.remainingMs);
  await admin.locator('[data-match-action="resume"]').click();
  await until(async()=>(await publicState()).phase==='RACING','Server resume did not clear the lock');
  await blue.locator('#guest-team').filter({hasText:'RACING'}).waitFor();
  await hostClick(blue,'endRound');
  await until(async()=>(await publicState()).phase==='MATCH_RESULT','One scheduled round did not finish the match');
  const final=await publicState();assert.deepEqual(final.scores,{red:0,blue:0});assert.equal(final.winner,null);
  await viewer.locator('#announcement').filter({hasText:'Match draw'}).waitFor();
  await viewer.waitForFunction(()=>window.cartView().audio.played.draw>=1);
  await blue.screenshot({path:join(output,'blue-host-result.png'),fullPage:true});
  await viewer.screenshot({path:join(output,'match-draw.png')});
  assert.equal(await viewer.locator('[data-join-qr]').isVisible(),true);
  // Ordinary completion retains all guest sessions; switching restores co-op.
  assert.equal((await controller(red)).name,'Alex');assert.equal((await controller(blue)).name,'Blair');
  await admin.locator('#admin-mode').selectOption('coop');await admin.locator('#save-mode').click();
  await viewer.waitForFunction(()=>window.cartView().state.mode==='coop');
  const restored=await publicState();
  for(const key of ['runId','level','falls','completions'])assert.equal(restored[key],coop[key]);
  assert.deepEqual(restored.course,coop.course);
  const policyRestore=await admin.evaluate(async policy=>{
    const session=await fetch('/api/v1/admin/state').then(r=>r.json());
    const r=await fetch('/api/v1/admin/control-policy',{method:'POST',headers:{'content-type':'application/json','x-csrf-token':session.csrfToken},body:JSON.stringify(policy)});
    return r.status;
  },Object.fromEntries(['moveDistance','steering','moveLocked','steeringLocked','gooseLockedOff'].map(key=>[key,coop.controlPolicy[key]??false])));
  assert.equal(policyRestore,200);
  assert.ok(controllerResponses.length>0);
  for(const data of controllerResponses){
    assert.ok(!('course' in data));assert.ok(!('course' in (data.competition??{})));
    assert.ok(!JSON.stringify(data).includes(token));assert.ok(!JSON.stringify(data).includes(password));
  }
  assert.ok(!phoneRequests.some(url=>/viewer\.js|three/i.test(url)),'Phone must load no cart renderer');
  assert.deepEqual(errors,[]);
  console.log('Actual competitive app: password admin policies/mode, viewer, two emulated phones, routing, host setup/start/transfer/revocation, preserved cooldown, operator pause, draw completion, QR, lightweight phones and co-op restoration passed. Screenshots:',output);
 }catch(error){
  const diagnostic=viewer&&!viewer.isClosed()?await viewer.evaluate(()=>({
    transport:window.cartCompetitiveTransport,
    feed:window.cartView?.().state.feed.map(({user,teamId,acceptedAt,status})=>({user,teamId,acceptedAt,status})),
    domFeed:document.getElementById('feed')?.textContent,
  })).catch(()=>null):null;
  console.log('Competitive browser failure diagnostics:',JSON.stringify({errors,diagnostic}));
  throw error;
}finally{await browser.close();if(app)await app.close();}
