import test from 'node:test';
import assert from 'node:assert/strict';
import {RenderQuality} from '../src/render-quality.mjs';
function advance(q,ms,frame=200,mode='vs',visible=true,connected=true){let result;for(let elapsed=0;elapsed<ms;elapsed+=frame)result=q.sample(frame,mode,visible,connected)??result;return result;}
test('sustained renderer pressure lowers resolution in bounded stages without changing co-op defaults',()=>{
 const q=new RenderQuality();
 advance(q,3000);assert.equal(q.settings().qualityScale,1,'A brief startup spike must not lower quality');
 advance(q,3000);assert.equal(q.settings().qualityScale,.75);assert.equal(q.settings().shadowSize,1024);assert.equal(q.settings().shadowFilter,'pcf-soft');
 advance(q,6000);assert.equal(q.settings().qualityScale,.6);assert.equal(q.settings().shadowFilter,'basic');
 advance(q,60000);assert.equal(q.settings().qualityScale,.6);assert.equal(q.changes,2);
 const restored=q.sample(16,'coop');assert.equal(restored.qualityScale,1);assert.equal(restored.shadowSize,2048);assert.equal(restored.shadowFilter,'pcf-soft');
 advance(q,60000,200,'coop');assert.equal(q.settings().qualityScale,1);
});
test('hidden, disconnected or suspended viewers do not mistake missing frames for GPU pressure',()=>{
 const q=new RenderQuality();
 advance(q,20000,500,'vs',false);advance(q,20000,500,'vs',true,false);
 for(let n=0;n<20;n++)q.sample(10000,'vs');
 assert.equal(q.settings().qualityScale,1);
 advance(q,20000,16);assert.equal(q.settings().qualityScale,1);
});
test('quality restores gradually with sustained headroom and does not oscillate near thresholds',()=>{
 const q=new RenderQuality();advance(q,12000);assert.equal(q.settings().qualityScale,.6);
 advance(q,20000,16);assert.equal(q.settings().qualityScale,.6);
 advance(q,15000,16);assert.equal(q.settings().qualityScale,.75);
 advance(q,10000,16);assert.equal(q.settings().qualityScale,.75);
 advance(q,25000,16);assert.equal(q.settings().qualityScale,1);assert.equal(q.settings().shadowSize,2048);assert.equal(q.settings().shadowFilter,'pcf-soft');
 advance(q,60000,60);assert.equal(q.settings().qualityScale,1,'A stable usable frame rate preserves full quality');
});
