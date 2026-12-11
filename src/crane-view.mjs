import { buildDockGantry } from "./crane-gantry.mjs";
import { buildHarbor } from "./crane-harbor.mjs";
import * as THREE from "three";
// Presentation only: interpolate consecutive authoritative poses, without predicting physics.
export class CraneView {
  constructor(scene, camera, controls, { reducedMotion = false, steadyOutline = false, highContrast = false } = {}) {
    this.reducedMotion = reducedMotion;
    this.steadyOutline=steadyOutline;this.highContrast=highContrast;
    this.scene = scene;
    this.camera = camera;
    this.controls = controls;
    this.cargo = new Map();
    this.seen = new Set();
    this.splashes = [];
    this.dust = [];
    this.live = false;
    this.materials = [];
    this.geometries = [];
    this.root = new THREE.Group();
    scene.add(this.root);
  }
  material(color, extra = {}) {
    const m = new THREE.MeshStandardMaterial({
      color,
      roughness: 0.75,
      ...extra,
    });
    this.materials.push(m);
    return m;
  }
  box(size, pos, color, parent = this.root) {
    const g = new THREE.BoxGeometry(...size);
    this.geometries.push(g);
    const m = new THREE.Mesh(
      g,
      typeof color === "string" ? this.material(color) : color,
    );
    m.position.set(...pos);
    m.castShadow = true;
    m.receiveShadow = true;
    parent.add(m);
    return m;
  }
  build(s) {
    this.roundId = s.roundId;
    this.harbor = buildHarbor(this, s.job);
    this.gantry = buildDockGantry(this, s.job, s.crane);
    this.bridge = this.gantry.bridge;
    this.trolley = this.box(
      [4, 1.2, 3],
      [s.crane.x, 23.2, s.crane.z],
      "#374c53",
    );
    this.grabber = this.box(
      [4, 0.4, 2],
      [s.crane.x, s.crane.y, s.crane.z],
      "#f2cb57",
    );
    this.twistlocks=[];
    for(const x of [-1.6,1.6])for(const z of [-.6,.6]){
      const pivot=new THREE.Group();pivot.position.set(x,-.22,z);this.grabber.add(pivot);
      this.box([.6,.16,.22],[0,-.15,0],'#354b50',pivot);this.twistlocks.push(pivot);
    }
    this.winchDrums=[];
    for(const x of [-1,1]){
      const pivot=new THREE.Group();pivot.position.set(x,.9,0);this.trolley.add(pivot);
      const geometry=new THREE.CylinderGeometry(.55,.55,1.25,10);geometry.rotateX(Math.PI/2);this.geometries.push(geometry);
      const drum=new THREE.Mesh(geometry,this.material('#748589'));pivot.add(drum);
      this.box([.15,1.1,1.28],[0,0,0],'#e1b650',pivot);this.winchDrums.push(pivot);
    }
    this.mechanismBaseline=null;this.lockAngle=null;this.drumAngle=0;
    const g = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(),
      new THREE.Vector3(),
    ]);
    this.geometries.push(g);
    const m = new THREE.LineBasicMaterial({ color: "#293b41" });
    this.materials.push(m);
    this.cable = new THREE.Line(g, m);
    this.root.add(this.cable);
    this.shadow = this.box(
      [4, 0.08, 3],
      [0, 0.08, 0],
      this.material("#f6e08b", { transparent: true, opacity: 0.5 }),
    );
    const targetGeometry = new THREE.RingGeometry(1.4, 1.65, 24);
    this.geometries.push(targetGeometry);
    this.targetRing = new THREE.Mesh(targetGeometry, this.material('#376e83', { transparent: true, opacity: .85, depthWrite: false, side: THREE.DoubleSide }));
    this.targetRing.rotation.x = -Math.PI / 2;
    this.root.add(this.targetRing);
    this.light = new THREE.PointLight("#fff1ce", 0, 140, 1);
    this.light.position.set(0, 22, 0);
    this.root.add(this.light);
    if(!this.cameraInitialized){this.reset();this.cameraInitialized=true;}
  }
  reset() {
    const d = this.deck;
    if (!d) return;
    const z = (d.minZ + this.dockMax) / 2;
    this.controls.target.set(0, 1, z);
    this.camera.position.set(65, 85, 85 + z);
    this.controls.minZoom = 0.25;
    this.controls.minPolarAngle=.03;
    this.camera.zoom = Math.min(
      0.8,
      80 / (Math.max(d.maxX - d.minX, this.dockMax - d.minZ) + 40),
    );
    this.camera.updateProjectionMatrix();
    this.controls.update();
  }
  cameraPreset(kind) {
    if(!this.deck)return;
    if(kind==='overview'){this.reset();return;}
    const h=this.poseNext?.crane, held=h&&this.cargo.get(h.holding??h.candidate);
    const center=kind==='focus'?(held?.position.clone()??new THREE.Vector3(h?.x??0,0,h?.z??0)):new THREE.Vector3((this.deck.minX+this.deck.maxX)/2,0,(this.deck.minZ+this.dockMax)/2);
    this.controls.target.copy(center);
    const offset=kind==='overhead'?new THREE.Vector3(0,130,.1):kind==='quay'?new THREE.Vector3(65,40,65):new THREE.Vector3(28,38,34);
    this.camera.position.copy(center).add(offset);this.camera.zoom=kind==='focus'?1.6:Math.min(.9,80/(Math.max(this.deck.maxX-this.deck.minX,this.dockMax-this.deck.minZ)+30));
    this.camera.updateProjectionMatrix();this.controls.update();
  }
  clearDust(){for(const p of this.dust){this.root.remove(p.mesh);p.mesh.geometry.dispose();p.mesh.material.dispose();}this.dust=[];}
  disconnect(){this.live=false;this.lastSettled=null;this.seen.clear();this.mechanismBaseline=null;this.clearDust();}
  settledCue(){return this.lastSettled && this.poseNext?.serverTime-this.lastSettled.at<1800?this.lastSettled:null;}
  update(s) {
    const previous = this.poseNext;
    this.poseFrom = previous?.roundId === s.roundId && previous?.attemptId === s.attemptId && previous?.modeEpoch === s.modeEpoch && previous.phase === 'LOADING' && s.phase === 'LOADING' && s.serverTime - previous.serverTime <= 250 ? previous : null;
    this.poseNext = s;
    this.poseAt = performance.now();
    this.poseMs = this.poseFrom ? Math.max(1, Math.min(120, s.serverTime - previous.serverTime)) : 0;
    this.deck = s.job.deck;
    this.dockMax = s.job.dock.maxZ;
    if (this.roundId !== s.roundId) {
      if (this.roundId) {
        this.dispose();
        this.root = new THREE.Group();
        this.scene.add(this.root);
        this.geometries = [];
        this.materials = [];
        this.seen.clear();
        this.live = false;
      }
      this.build(s);
    }
    for (const e of s.events ?? []) {
      if (this.seen.has(e.id)) continue;
      this.seen.add(e.id);
      if(this.live && e.type==='settled' && s.serverTime-e.at<1500 && s.cargo.some(c=>c.id===e.instanceId&&c.loaded))this.lastSettled={instanceId:e.instanceId,at:e.at};
      if(this.live && this.effectsEnabled!==false && !this.reducedMotion && s.phase==='LOADING' && e.type==='contact' && e.position && e.strength>1 && s.serverTime-e.at<1000){
        while(this.dust.length>=4){const old=this.dust.shift();this.root.remove(old.mesh);old.mesh.geometry.dispose();old.mesh.material.dispose();}
        const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.Float32BufferAttribute(new Float32Array(18),3));
        const mesh=new THREE.Points(geometry,new THREE.PointsMaterial({color:'#d9d1af',size:.2,transparent:true,opacity:.5,depthWrite:false}));
        mesh.position.set(...e.position);this.root.add(mesh);this.dust.push({mesh,age:Math.max(0,((s.activeElapsedMs??0)-(e.simAt??s.activeElapsedMs??0))/1000),strength:Math.min(2,e.strength/4)});
      }

      if (
        this.live && this.effectsEnabled!==false &&
        e.type === "splash" &&
        e.position &&
        s.serverTime - e.at < 1500 &&
        !matchMedia("(prefers-reduced-motion: reduce)").matches
      ) {
        const geometry = new THREE.TorusGeometry(1, 0.1, 4, 16),
          material = new THREE.MeshBasicMaterial({
            color: "#e2f1de",
            transparent: true,
            opacity: 0.6,
          }),
          mesh = new THREE.Mesh(geometry, material);
        mesh.rotation.x = -Math.PI / 2;
        mesh.position.set(e.position[0], -3.65, e.position[2]);
        this.root.add(mesh);
        this.splashes.push({ mesh, at: e.at });
      }
    }
    while (this.seen.size > 128)
      this.seen.delete(this.seen.values().next().value);
    this.live = true;
    this.splashes = this.splashes.filter((p, i) => {
      const age = (s.serverTime - p.at) / 900;
      if (age >= 1 || i < this.splashes.length - 12) {
        this.root.remove(p.mesh);
        p.mesh.geometry.dispose();
        p.mesh.material.dispose();
        return false;
      }
      p.mesh.scale.setScalar(1 + age * 3);
      p.mesh.material.opacity = 0.6 * (1 - age);
      return true;
    });
    if(this.lastSettled && (!s.cargo.some(c=>c.id===this.lastSettled.instanceId&&c.loaded)||s.phase!=='LOADING'))this.lastSettled=null;
    const h = s.crane;
    const ids = new Set(s.cargo.map((c) => c.id));
    for (const [id, g] of this.cargo)
      if (!ids.has(id)) {
        this.root.remove(g);
        g.traverse((o) => {
          o.geometry?.dispose();
          this.geometries = this.geometries.filter((g) => g !== o.geometry);
          if (o.material) {
            o.material.dispose();
            this.materials = this.materials.filter((m) => m !== o.material);
          }
        });
        this.cargo.delete(id);
      }
    for (const c of s.cargo) {
      let g = this.cargo.get(c.id);
      if (!g) {
        g = new THREE.Group();
        const length = c.size === "long" ? 8 : 4,
          color = ["#bd5b43", "#4382a0", "#629071", "#d5a548", "#9a697c"][
            Number(c.jobId.split("-")[1]) % 5
          ];
        const body = this.box([length, 2, 3], [0, 0, 0], color, g);
        const edges = new THREE.EdgesGeometry(body.geometry);
        const halo = new THREE.BoxGeometry(length+.22,2.2,3.22);
        const lineMaterial = new THREE.LineBasicMaterial({color:'#efdba2',transparent:true,opacity:.4,depthWrite:false,toneMapped:false});
        const haloMaterial = new THREE.MeshBasicMaterial({color:'#efdba2',transparent:true,opacity:.05,side:THREE.BackSide,depthWrite:false,toneMapped:false});
        this.geometries.push(edges,halo); this.materials.push(lineMaterial,haloMaterial);
        const outline = new THREE.Group(); outline.name='cargo-availability-outline';
        const lines = new THREE.LineSegments(edges,lineMaterial); lines.scale.setScalar(1.035);
        outline.add(lines,new THREE.Mesh(halo,haloMaterial)); g.add(outline);
        g.userData.availability = {outline,lineMaterial,haloMaterial};
        const meter=new THREE.Group();meter.name='cargo-stability-meter';
        const track=this.box([length,.035,.16],[0,-.94,1.63],'#34484b',meter);
        const fill=this.box([1,.045,.18],[0,-.93,1.63],'#e7dc8b',meter);
        g.add(meter);g.userData.stability={meter,track,fill,length};
        for (let x = -length / 2 + 0.5; x < length / 2; x += 0.7)
          this.box([0.09, 1.7, 3.04], [x, 0, 0], color, g);
        this.box([0.08, 1.5, 2.5], [length / 2 + 0.04, 0, 0], "#c6c5ad", g);
        this.root.add(g);
        this.cargo.set(c.id, g);
      }

      g.children[0].material.emissive.set(
        c.loaded ? "#143d23" : "#000000",
      );
      g.children[0].material.emissiveIntensity = 0.5;
    }
    this.light.intensity = s.lights && s.job.dark ? 110 : 0;
    this.frame(performance.now());
  }
  // All load/claw/cable poses share the same short interpolation interval.
  // Snap on pause, round/attempt change or a transport gap; never extrapolate.
  frame(now) {
    const s = this.poseNext;
    if (!s || !this.grabber) return;
    const from = this.poseFrom, t = from ? Math.min(1, Math.max(0, (now - this.poseAt) / this.poseMs)) : 1;
    const blend = (a, b) => a + (b - a) * t;
    const h = {...s.crane};
    if (from) {
      for (const key of ['x', 'y', 'z']) h[key] = blend(from.crane[key], h[key]);
      const angle = Math.atan2(Math.sin(h.yaw - from.crane.yaw), Math.cos(h.yaw - from.crane.yaw));
      h.yaw = from.crane.yaw + angle * t;
    }
    this.newPosition ??= new THREE.Vector3();
    this.oldRotation ??= new THREE.Quaternion();
    this.newRotation ??= new THREE.Quaternion();
    for (const c of s.cargo) {
      const g = this.cargo.get(c.id), old = from?.cargo.find(p => p.id === c.id);
      if (!g) continue;
      const cue=g.userData.availability;
      if(cue) {
        cue.outline.visible = !s.crane.holding && !c.loaded && s.phase === 'LOADING';
        const breath=(this.reducedMotion || this.steadyOutline) ? .5 : .5+.5*Math.sin(now*Math.PI*2/2800);
        cue.lineMaterial.opacity=.28+.24*breath;
        cue.haloMaterial.opacity=.035+.045*breath;
        cue.lineMaterial.color.set(this.highContrast?'#ffffff':'#efdba2');cue.haloMaterial.color.copy(cue.lineMaterial.color);
      }
      const stability=g.userData.stability;
      if(stability){
        const progress=Math.max(0,Math.min(1,(c.stableMs??0)/1000));
        stability.meter.visible=c.id!==s.crane.holding && progress>0;
        stability.fill.scale.x=stability.length*progress;
        stability.fill.position.x=-stability.length/2+stability.length*progress/2;
        stability.fill.material.color.set(this.highContrast?'#ffffff':c.loaded?'#84c5a1':'#e7dc8b');
      }
      g.position.set(...c.position);
      g.quaternion.set(...c.quaternion);
      if (old) {
        g.position.set(...old.position).lerp(this.newPosition.fromArray(c.position), t);
        g.quaternion.slerpQuaternions(this.oldRotation.fromArray(old.quaternion), this.newRotation.fromArray(c.quaternion), t);
      }
    }
    const elapsed=Math.max(0,Math.min(.05,(now-(this.cosmeticAt??now))/1000));this.cosmeticAt=now;
    const context=`${s.modeEpoch}:${s.roundId}:${s.attemptId}`;
    const baseline=this.mechanismBaseline;
    const target=h.holding?Math.PI/2:0;
    if(!baseline || (baseline.context!==context && s.phase!=='PAUSED')){this.lockAngle=target;}
    if(s.phase==='LOADING' && this.effectsEnabled!==false){
      this.lockAngle=this.reducedMotion?target:THREE.MathUtils.damp(this.lockAngle??target,target,14,elapsed);
      if(!this.reducedMotion && baseline?.context===context)this.drumAngle=(this.drumAngle??0)+(h.y-baseline.y)*.8;
    }
    for(const pivot of this.twistlocks??[])pivot.rotation.y=this.lockAngle??target;
    for(const drum of this.winchDrums??[])drum.rotation.z=this.reducedMotion?0:this.drumAngle??0;
    this.mechanismBaseline=this.effectsEnabled===false?null:{context,y:h.y};
    this.dust=this.dust.filter(p=>{
      if(s.phase==='LOADING' && this.effectsEnabled!==false)p.age+=elapsed;
      if(p.age>.6){this.root.remove(p.mesh);p.mesh.geometry.dispose();p.mesh.material.dispose();return false;}
      const positions=p.mesh.geometry.attributes.position;
      for(let i=0;i<6;i++){const angle=i*Math.PI/3;positions.setXYZ(i,Math.cos(angle)*p.age*p.strength,p.age*.9-p.age*p.age,Math.sin(angle)*p.age*p.strength);}
      positions.needsUpdate=true;p.mesh.geometry.computeBoundingSphere();p.mesh.material.opacity=.45*(1-p.age/.6);return true;
    });
    this.bridge.position.z = h.z;
    this.trolley.position.set(h.x, 23.2, h.z);
    this.grabber.position.set(h.x, h.y, h.z);
    this.grabber.rotation.set(0, h.yaw, 0);
    const held = this.cargo.get(h.holding), grip = s.cargo.find(c => c.id === (h.holding ?? h.candidate));
    this.grabber.scale.x = grip?.size === 'long' ? 2 : 1;
    if (held) {
      this.grabber.position.copy(held.position);
      this.grabber.position.y += 1.2;
      this.grabber.quaternion.copy(held.quaternion);
    }
    const points = this.cable.geometry.attributes.position;
    points.setXYZ(0, h.x, 23, h.z);
    points.setXYZ(1, ...this.grabber.position);
    points.needsUpdate = true;
    this.cable.geometry.computeBoundingSphere();
    if (this.targetRing) {
      this.targetRing.visible = !held;
      this.targetRing.position.set(h.x, .12, h.z);
      this.targetRing.material.color.set(h.candidate ? '#3f9c62' : '#376e83');
      this.targetRing.material.emissive.set(h.candidate ? '#245c32' : '#142b38');
      this.targetRing.material.emissiveIntensity = .6;
    }
    this.shadow.visible = !!held;
    this.shadow.position.set(held?.position.x ?? h.x, .08, held?.position.z ?? h.z);
    this.shadow.scale.x = grip?.size === 'long' ? 2 : 1;
    this.shadow.rotation.y = h.yaw;
  }
  dispose() {
    this.clearDust();
    for (const p of this.splashes) {
      p.mesh.geometry.dispose();
      p.mesh.material.dispose();
    }
    this.splashes = [];
    this.scene.remove(this.root);
    this.root.traverse((o) => { o.material?.map?.dispose(); if (o.isInstancedMesh) o.dispose(); });
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
    this.cargo.clear();
  }
}
