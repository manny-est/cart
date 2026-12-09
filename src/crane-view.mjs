import * as THREE from "three";
// Presentation only: interpolate consecutive authoritative poses, without predicting physics.
export class CraneView {
  constructor(scene, camera, controls) {
    this.scene = scene;
    this.camera = camera;
    this.controls = controls;
    this.cargo = new Map();
    this.seen = new Set();
    this.splashes = [];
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
  label(text, pos) {
    const canvas = document.createElement("canvas");
    canvas.width = 512;
    canvas.height = 64;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#132a32";
    ctx.fillRect(0, 0, 512, 64);
    ctx.fillStyle = "#fff7df";
    ctx.font = "bold 26px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(text, 256, 43);
    const map = new THREE.CanvasTexture(canvas),
      mat = new THREE.SpriteMaterial({ map, depthTest: false });
    this.materials.push(mat);
    const s = new THREE.Sprite(mat);
    s.position.set(...pos);
    s.scale.set(16, 2, 1);
    this.root.add(s);
  }
  build(s) {
    this.roundId = s.roundId;
    const j = s.job,
      d = j.deck,
      k = j.dock,
      cx = (d.minX + d.maxX) / 2,
      cz = (d.minZ + d.maxZ) / 2,
      w = d.maxX - d.minX,
      l = d.maxZ - d.minZ;
    this.box([w + 90, 1, l + 100], [0, -5, -5], "#448e9b");
    this.box(
      [w, 4, k.maxZ - k.minZ],
      [cx, -2, (k.minZ + k.maxZ) / 2],
      "#a49c82",
    );
    this.box([w + 1, 3, l + 1], [cx, -2.1, cz], "#244b61");
    this.box([w, 1, l], [cx, -0.5, cz], "#ceb987");
    // Hull bow/stern, bridge and stacks sit outside all loading/collision regions.
    this.box([6, 7, 7], [d.maxX + 4, 1, cz], "#ebead4");
    this.box([7, 2, 8], [d.maxX + 4, 5, cz], "#e4a145");
    this.box([1, 2, 6], [d.maxX + 7, 4, cz], "#5b8793");
    this.box([2, 4, 2], [d.maxX + 4, 8, cz], "#37454b");
    for (const x of [d.minX - 2, d.maxX + 2]) {
      this.box(
        [1, 1, k.maxZ - d.minZ],
        [x, 0.3, (k.maxZ + d.minZ) / 2],
        "#575e59",
      );
      for (const z of [d.minZ, k.maxZ])
        this.box([2, 25, 2], [x, 12.5, z], "#d7a94a");
      this.box(
        [2, 2, k.maxZ - d.minZ + 3],
        [x, 25, (k.maxZ + d.minZ) / 2],
        "#e4b750",
      );
    }
    for (const p of j.pads) {
      this.box([10, 0.06, 10], [p.x, 0.03, p.z], "#e5d397");
      this.label("PICKUP", [p.x, 0.8, p.z + 4]);
    }
    this.label("← LEFT · SHIP LENGTH · RIGHT →", [cx, 0.5, d.minZ - 4]);
    this.label("TOWARD SHIP ↑", [d.minX - 7, 1, 4]);
    this.label("DOCK ↓", [d.maxX - 2, 1, k.maxZ + 3]);
    this.bridge = this.box([w + 5, 1.8, 2], [0, 24, s.crane.z], "#e5b954");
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
    this.reset();
  }
  reset() {
    const d = this.deck;
    if (!d) return;
    const z = (d.minZ + this.dockMax) / 2;
    this.controls.target.set(0, 1, z);
    this.camera.position.set(65, 85, 85 + z);
    this.controls.minZoom = 0.25;
    this.camera.zoom = Math.min(
      0.8,
      80 / (Math.max(d.maxX - d.minX, this.dockMax - d.minZ) + 40),
    );
    this.camera.updateProjectionMatrix();
    this.controls.update();
  }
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
      if (
        this.live &&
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
        this.box([length, 2, 3], [0, 0, 0], color, g);
        for (let x = -length / 2 + 0.5; x < length / 2; x += 0.7)
          this.box([0.09, 1.7, 3.04], [x, 0, 0], color, g);
        this.box([0.08, 1.5, 2.5], [length / 2 + 0.04, 0, 0], "#c6c5ad", g);
        this.root.add(g);
        this.cargo.set(c.id, g);
      }

      g.children[0].material.emissive.set(
        c.id === h.candidate ? "#806d21" : c.loaded ? "#143d23" : "#000000",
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
      g.position.set(...c.position);
      g.quaternion.set(...c.quaternion);
      if (old) {
        g.position.set(...old.position).lerp(this.newPosition.fromArray(c.position), t);
        g.quaternion.slerpQuaternions(this.oldRotation.fromArray(old.quaternion), this.newRotation.fromArray(c.quaternion), t);
      }
    }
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
    for (const p of this.splashes) {
      p.mesh.geometry.dispose();
      p.mesh.material.dispose();
    }
    this.splashes = [];
    this.scene.remove(this.root);
    this.root.traverse((o) => o.material?.map?.dispose());
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
    this.cargo.clear();
  }
}
