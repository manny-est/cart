import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CraneView } from '../src/crane-view.mjs';

test('Crane interpolation keeps cargo, claw and cable together, never extrapolates, and snaps across pause/attempt boundaries', () => {
  const v = new CraneView(new THREE.Scene(), new THREE.PerspectiveCamera(), {});
  v.roundId = 'round';
  for (const key of ['bridge', 'trolley', 'grabber', 'shadow']) v[key] = new THREE.Object3D();
  v.light = new THREE.PointLight();
  v.cable = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]));
  const cargo = new THREE.Group();
  cargo.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial()));
  v.cargo.set('cargo', cargo);
  const snapshot = (x, time, extra = {}) => ({
    modeEpoch: 'epoch', roundId: 'round', attemptId: 'attempt', phase: 'LOADING', serverTime: time,
    job: { deck: {}, dock: { maxZ: 10 } },
    crane: { x, y: 4, z: 0, yaw: 0, holding: 'cargo' },
    cargo: [{ id: 'cargo', jobId: 'job-1', size: 'short', position: [x, 3, 0], quaternion: [0,0,0,1] }],
    ...extra,
  });
  v.update(snapshot(0, 100));
  v.update(snapshot(10, 200));
  v.frame(v.poseAt + 50);
  assert.ok(Math.abs(v.trolley.position.x - 5) < 1e-6);
  assert.ok(Math.abs(cargo.position.x - 5) < 1e-6);
  assert.equal(v.grabber.position.x, cargo.position.x);
  assert.equal(v.grabber.position.y, cargo.position.y + 1.2);
  assert.ok(Math.abs(v.cable.geometry.attributes.position.getX(1) - v.grabber.position.x) < 1e-6);
  v.frame(v.poseAt + 1000);
  assert.equal(cargo.position.x, 10, 'No prediction beyond the latest authoritative pose');
  v.update(snapshot(20, 300, { phase: 'PAUSED' }));
  assert.equal(cargo.position.x, 20, 'Pause snaps to the exact frozen scene');
  v.update(snapshot(30, 400));
  v.update(snapshot(40, 500, { attemptId: 'new-attempt' }));
  assert.equal(cargo.position.x, 40, 'An old attempt is never interpolated into a new attempt');
  v.dispose();
});

test('Empty-crane cargo outlines breathe without world labels, stop while holding, and respect reduced motion', () => {
  const job={deck:{minX:-28,maxX:28,minZ:-25,maxZ:0},dock:{minX:-28,maxX:28,minZ:12,maxZ:28},pads:[{x:-20,z:20},{x:-10,z:20}]};
  const make=(reducedMotion=false)=>new CraneView(new THREE.Scene(),new THREE.PerspectiveCamera(),{target:new THREE.Vector3(),update(){}},{reducedMotion});
  const state={job,roundId:'r',attemptId:'a',modeEpoch:'e',phase:'LOADING',serverTime:100,
    crane:{x:-20,y:3,z:20,yaw:0,holding:null,candidate:'cargo'},
    cargo:[{id:'cargo',jobId:'job-1',size:'short',position:[-20,1,20],quaternion:[0,0,0,1],loaded:false}],events:[]};
  const v=make();v.update(state);
  let sprites=0;v.root.traverse(o=>{if(o.isSprite)sprites++});assert.equal(sprites,0,'No floating label boxes');
  const cue=v.cargo.get('cargo').userData.availability;
  v.frame(0);assert.equal(cue.outline.visible,true);const opacity=cue.lineMaterial.opacity;
  v.frame(700);assert.ok(cue.lineMaterial.opacity>opacity,'Outline breathes gently');
  v.update({...state,serverTime:200,crane:{...state.crane,holding:'cargo'}});
  assert.equal(cue.outline.visible,false,'No availability cue while cargo is held');
  v.update({...state,serverTime:300});assert.equal(cue.outline.visible,true);
  const reduced=make(true);reduced.update(state);const steady=reduced.cargo.get('cargo').userData.availability;
  reduced.frame(0);const base=steady.lineMaterial.opacity;reduced.frame(700);assert.equal(steady.lineMaterial.opacity,base);
  v.dispose();reduced.dispose();
});

test('All gantry feet stand on the land side, with booms reaching over the vessel', () => {
  const v=new CraneView(new THREE.Scene(),new THREE.PerspectiveCamera(),{target:new THREE.Vector3(),update(){}});
  const job={deck:{minX:-28,maxX:28,minZ:-25,maxZ:0},dock:{minX:-28,maxX:28,minZ:12,maxZ:28},pads:[{x:-20,z:20},{x:-10,z:20}]};
  v.build({job,roundId:'r',crane:{x:0,y:3,z:20}});v.root.updateMatrixWorld(true);
  const feet=[];v.gantry.root.traverse(o=>{if(o.userData.structuralFoot)feet.push(o)});assert.equal(feet.length,4);
  for(const foot of feet){const bounds=new THREE.Box3().setFromObject(foot);assert.ok(bounds.min.z>=job.dock.minZ,'No support foot on the ship or in the berth');}
  const boom=new THREE.Box3().setFromObject(v.gantry.root.getObjectByName('seaward-boom'));
  assert.ok(boom.min.z<job.deck.minZ && boom.max.z>job.dock.maxZ);
  v.dispose();
});

test('stability meters revoke immediately, settled HUD cues baseline/dedupe, and camera presets never auto-follow',()=>{
 const v=new CraneView(new THREE.Scene(),new THREE.PerspectiveCamera(),{target:new THREE.Vector3(),update(){}});
 const job={deck:{minX:-28,maxX:28,minZ:-25,maxZ:0},dock:{minX:-28,maxX:28,minZ:12,maxZ:28},pads:[{x:-20,z:20},{x:-10,z:20}]};
 const s={job,roundId:'r',attemptId:'a',modeEpoch:'e',phase:'LOADING',serverTime:100,crane:{x:-20,y:3,z:20,yaw:0,holding:null},cargo:[{id:'c',jobId:'job-1',size:'short',position:[-20,1,20],quaternion:[0,0,0,1],loaded:true,stableMs:1200}],events:[{id:'old',type:'settled',at:100,instanceId:'c'}]};
 v.update(s);assert.equal(v.settledCue(),null,'Reconnect does not replay old placements');
 const meter=v.cargo.get('c').userData.stability;assert.equal(meter.meter.visible,true);
 v.update({...s,serverTime:200,events:[...s.events,{id:'fresh',type:'settled',at:200,instanceId:'c'}]});assert.equal(v.settledCue().instanceId,'c');
 v.cameraPreset('focus');const camera=v.camera.position.toArray();
 v.update({...s,serverTime:300,cargo:[{...s.cargo[0],stableMs:0,loaded:false,position:[-10,1,20]}]});
 assert.equal(meter.meter.visible,false);assert.equal(v.settledCue(),null);assert.deepEqual(v.camera.position.toArray(),camera,'Load motion cannot take over the camera');
 v.update({...s,roundId:'new-round',serverTime:400});assert.deepEqual(v.camera.position.toArray(),camera,'New jobs retain the viewer camera');
 v.disconnect();assert.equal(v.settledCue(),null);v.dispose();
});

test('mechanisms follow actual hoist/attachment state, contact dust is bounded, paused and never replayed',()=>{
 const make=(reducedMotion=false)=>new CraneView(new THREE.Scene(),new THREE.PerspectiveCamera(),{target:new THREE.Vector3(),update(){}},{reducedMotion});
 const job={deck:{minX:-28,maxX:28,minZ:-25,maxZ:0},dock:{minX:-28,maxX:28,minZ:12,maxZ:28},pads:[{x:-20,z:20},{x:-10,z:20}]};
 const s={job,roundId:'r',attemptId:'a',modeEpoch:'e',phase:'LOADING',serverTime:100,activeElapsedMs:0,crane:{x:-20,y:3,z:20,yaw:0,holding:null},cargo:[{id:'c',jobId:'job-1',size:'short',position:[-20,1,20],quaternion:[0,0,0,1]}],events:[]};
 const v=make();v.update(s);v.update({...s,serverTime:200,crane:{...s.crane,y:5}});v.frame(v.poseAt+100);assert.notEqual(v.drumAngle,0);
 v.update({...s,serverTime:300,crane:{...s.crane,holding:'c'}});v.frame(v.poseAt+100);assert.ok(v.lockAngle>0);
 assert.deepEqual(v.cargo.get('c').position.toArray(),s.cargo[0].position,'Cosmetics do not move cargo');
 const angle=v.lockAngle;v.update({...s,serverTime:400,attemptId:'pause',phase:'PAUSED',crane:{...s.crane,holding:'c'}});v.frame(v.poseAt+1000);assert.equal(v.lockAngle,angle);
 const events=Array.from({length:10},(_,i)=>({id:`hit-${i}`,type:'contact',at:500,strength:3,position:[0,0,0],simAt:0}));
 v.update({...s,serverTime:500,events});assert.equal(v.dust.length,4);v.update({...s,serverTime:510,events});assert.equal(v.dust.length,4);
 v.disconnect();v.update({...s,serverTime:520,events});assert.equal(v.dust.length,0,'Reconnect establishes a baseline');
 const reduced=make(true);reduced.update(s);reduced.update({...s,serverTime:500,events,crane:{...s.crane,holding:'c',y:6}});
 assert.equal(reduced.dust.length,0);assert.equal(reduced.lockAngle,Math.PI/2);assert.equal(reduced.drumAngle,0);
 v.dispose();reduced.dispose();
});
