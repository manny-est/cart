import { renderJoinPanel } from "./join-qr.mjs";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
const $ = (id) => document.getElementById(id),
  reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
// Most snapshot fields are unchanged. Avoid rebuilding text nodes on every tick,
// especially the 30-second command history on lower-powered viewing devices.
function writeText(node, value) {
  if (node && node.textContent !== String(value))
    node.textContent = String(value);
}
let state = null,
  previous = null,
  received = performance.now(),
  serverOffset = 0,
  ws,
  connected = false,
  courseId = null,
  roofLogo = null,
  roofLogoUrl = null;
let scene,
  renderer,
  camera,
  controls,
  cart,
  courseGroup,
  ambient,
  sun,
  headlights = [],
  wheelPivots = [],
  wheels = [],
  bags = [],
  clubs = [],
  display = { x: 0, z: 0, heading: 0, wheelTravel: 0 },
  energy = 0,
  lastSpeed = 0;
const feedNodes = new Map();
const mat = (color, extra = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness: 0.8, ...extra });
const materials = {
  body: mat("#e5b555"),
  roof: mat("#fff7dd"),
  seat: mat("#265443"),
  tire: mat("#23352c"),
  hub: mat("#b9c7b3", { metalness: 0.5 }),
  metal: mat("#a1ac9e", { metalness: 0.7 }),
  grass: mat("#769b5b"),
  side: mat("#b8b392"),
  obstacle: mat("#c66a43"),
  bag1: mat("#bd553d"),
  bag2: mat("#365c82"),
};
function mesh(geometry, material, parent, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geometry, material);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}
function box(parent, size, pos, material) {
  return mesh(new THREE.BoxGeometry(...size), material, parent, ...pos);
}
function makeCart() {
  const g = new THREE.Group();
  scene.add(g);
  box(g, [7, 1, 4], [0, 1.8, 0], materials.body);
  box(g, [2.1, 1.15, 3.7], [2.3, 2.7, 0], materials.body);
  box(g, [2.6, 0.6, 3.2], [-0.8, 2.75, 0], materials.seat);
  box(g, [0.45, 1.6, 3.2], [-1.9, 3.5, 0], materials.seat);
  box(g, [6.6, 0.35, 4.8], [0, 6, 0], materials.roof);
  for (const x of [-2.7, 2.5])
    for (const z of [-1.9, 1.9])
      box(g, [0.16, 3.8, 0.16], [x, 4, z], materials.metal);
  // Simple open windshield frame and visible steering wheel.
  box(g, [0.13, 0.13, 3.7], [2.5, 4.8, 0], materials.metal);
  const steeringWheel = mesh(
    new THREE.TorusGeometry(0.52, 0.08, 6, 16),
    materials.tire,
    g,
    0.8,
    3.7,
    -0.8,
  );
  steeringWheel.rotation.y = Math.PI / 2;
  steeringWheel.rotation.z = 0.4;
  for (const x of [-2.3, 2.3])
    for (const z of [-2, 2]) {
      const pivot = new THREE.Group();
      pivot.position.set(x, 1, z);
      g.add(pivot);
      if (x > 0) wheelPivots.push(pivot);
      const spin = new THREE.Group();
      pivot.add(spin);
      wheels.push(spin);
      const tire = mesh(
        new THREE.CylinderGeometry(1, 1, 0.7, 16),
        materials.tire,
        spin,
      );
      tire.rotation.x = Math.PI / 2;
      const hub = mesh(
        new THREE.CylinderGeometry(0.5, 0.5, 0.73, 12),
        materials.hub,
        spin,
      );
      hub.rotation.x = Math.PI / 2;
      box(spin, [0.13, 1.2, 0.76], [0, 0, 0], materials.metal);
    }
  box(g, [1.5, 0.2, 4], [-3.9, 1.9, 0], materials.metal);
  for (let i = 0; i < 2; i++) {
    const bag = new THREE.Group();
    bag.position.set(-3.65, 2.1, (i ? 1 : -1) * 1.05);
    g.add(bag);
    bags.push(bag);
    mesh(
      new THREE.CylinderGeometry(0.72, 0.6, 2.25, 12),
      i ? materials.bag2 : materials.bag1,
      bag,
      0,
      1.1,
      0,
    );
    box(bag, [0.3, 1.4, 0.9], [-0.7, 1.1, 0], materials.seat);
    for (let j = 0; j < 4; j++) {
      const club = new THREE.Group();
      club.position.set(
        ((j % 2) - 0.5) * 0.5,
        1.7,
        (Math.floor(j / 2) - 0.5) * 0.5,
      );
      bag.add(club);
      clubs.push({ g: club, phase: i * 4 + j });
      const h = 2.0 + (j % 3) * 0.3;
      mesh(
        new THREE.CylinderGeometry(0.055, 0.055, h, 6),
        materials.metal,
        club,
        0,
        h / 2,
        0,
      );
      box(club, [0.55, 0.22, 0.27], [0.2, h, 0], materials.hub);
    }
  }
  for (const z of [-1.25, 1.25]) {
    const bulb = mat("#fff5bd", {
      emissive: "#ffdf89",
      emissiveIntensity: 0.2,
    });
    box(g, [0.16, 0.55, 0.7], [3.41, 2.7, z], bulb);
    const light = new THREE.SpotLight("#fff0bf", 0, 75, Math.PI / 6, 0.5, 1);
    light.position.set(3.6, 3, z);
    light.target.position.set(40, 0.1, z);
    g.add(light, light.target);
    headlights.push(light);
  }
  return g;
}
function makeCourse() {
  if (courseGroup) {
    scene.remove(courseGroup);
    courseGroup.traverse((o) => o.geometry?.dispose());
  }
  courseGroup = new THREE.Group();
  scene.add(courseGroup);
  const c = state.course;
  for (const p of c.platforms) {
    if (p.shape === "circle") {
      // A slightly raised cap avoids coplanar flicker over the joining deck.
      // Cylinder vertices match contains()'s regular-polygon support boundary.
      mesh(
        new THREE.CylinderGeometry(p.radius, p.radius, 2.72, p.segments),
        [materials.side, materials.grass, materials.side],
        courseGroup,
        p.x,
        -1.24,
        p.z,
      );
      continue;
    }
    const g = new THREE.Group();
    g.position.set(p.x, 0, p.z);
    g.rotation.y = -p.heading;
    courseGroup.add(g);
    box(g, [p.length, 2.5, p.width], [0, -1.35, 0], materials.side);
    box(g, [p.length, 0.22, p.width], [0, 0, 0], materials.grass);
  }
  // Route dots and edge posts are decorative and never collide.
  const dotMaterial = mat("#d9dfb4");
  c.route.forEach((p, i) => {
    if (i % 3 === 0) {
      const dot = mesh(
        new THREE.CylinderGeometry(0.22, 0.22, 0.03, 8),
        dotMaterial,
        courseGroup,
        p.x,
        0.14,
        p.z,
      );
      dot.castShadow = false;
    }
  });
  for (const o of c.obstacles) {
    const ob = box(
      courseGroup,
      [o.length, 3.4, o.width],
      [o.x, 1.8, o.z],
      materials.obstacle,
    );
    ob.rotation.y = -o.heading;
    box(
      courseGroup,
      [o.length, 0.25, o.width],
      [o.x, 3.55, o.z],
      materials.roof,
    );
  }
  const f = c.finish;
  for (const z of [-f.width / 2, f.width / 2]) {
    box(courseGroup, [0.5, 8, 0.5], [f.x, 4, f.z + z], materials.roof);
  }
  box(courseGroup, [0.6, 1.5, f.width + 0.5], [f.x, 7.5, f.z], materials.seat);
  for (let i = 0; i < 12; i++)
    for (let j = 0; j < 2; j++)
      box(
        courseGroup,
        [1, 0.03, f.width / 12],
        [f.x + (j - 0.5), 0.15, f.z - f.width / 2 + ((i + 0.5) * f.width) / 12],
        (i + j) % 2 ? materials.seat : materials.roof,
      );
  // Start marking is visually distinct from the finish gate.
  box(
    courseGroup,
    [0.3, 0.03, 10],
    [c.spawn.x - 4, 0.15, c.spawn.z],
    materials.roof,
  );
  document.body.classList.toggle("dark", c.dark);
  scene.background = new THREE.Color(c.dark ? "#142326" : "#c8d8c8");
  scene.fog = new THREE.Fog(c.dark ? "#142326" : "#c8d8c8", 120, 350);
  ambient.intensity = c.dark ? 0.16 : 2.1;
  sun.intensity = c.dark ? 0.12 : 3.0;
  $("course-label").textContent =
    `${c.template.replaceAll("-", " ").toUpperCase()} / ${c.dark ? "NIGHT SHIFT" : "DAYLIGHT"}`;
  resetView(true);
}
function resetView(force = false) {
  if (!camera || !state) return;
  const { x, z } = state.cart;
  controls.target.set(x + 18, 0, z);
  camera.position.set(x - 43, 58, z + 63);
  camera.zoom = 1;
  camera.updateProjectionMatrix();
  controls.update();
}
function setup() {
  scene = new THREE.Scene();
  renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setSize(innerWidth, innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  $("scene").append(renderer.domElement);
  const ratio = innerWidth / innerHeight;
  camera = new THREE.OrthographicCamera(
    -52 * ratio,
    52 * ratio,
    52,
    -52,
    0.1,
    600,
  );
  controls = new OrbitControls(camera, renderer.domElement);
  controls.enablePan = false;
  controls.minZoom = 0.55;
  controls.maxZoom = 2.7;
  controls.minPolarAngle = 0.3;
  controls.maxPolarAngle = 1.25;
  controls.minAzimuthAngle = -2.8;
  controls.maxAzimuthAngle = 2.8;
  controls.enableDamping = !reduced;
  ambient = new THREE.HemisphereLight("#e7f4d8", "#466344", 2);
  scene.add(ambient);
  sun = new THREE.DirectionalLight("#fff1cb", 3);
  sun.position.set(-30, 65, 30);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, {
    left: -100,
    right: 240,
    top: 100,
    bottom: -100,
    far: 200,
  });
  sun.shadow.bias = -0.0005;
  scene.add(sun);
  cart = makeCart();
  addEventListener("resize", () => {
    renderer.setSize(innerWidth, innerHeight);
    const r = innerWidth / innerHeight;
    camera.left = -52 * r;
    camera.right = 52 * r;
    camera.updateProjectionMatrix();
  });
  $("reset-view").onclick = () => resetView();
  animate();
}
function receive(next) {
  renderJoinPanel(
    $("join-panel"),
    next.mobile ?? { enabled: false, count: 0, capacity: 50 },
  );
  previous = state;
  state = next;
  serverOffset = next.serverTime - Date.now();
  received = performance.now();
  const banner = next.presentation?.banner;
  writeText($("message-banner"), banner?.text ?? "");
  if ($("message-banner")) {
    const hidden = !banner?.enabled || !banner.text;
    if ($("message-banner").hidden !== hidden)
      $("message-banner").hidden = hidden;
  }
  if (
    roofLogo &&
    (!next.presentation?.logo?.enabled ||
      next.presentation.logo.url !== roofLogoUrl)
  ) {
    cart.remove(roofLogo);
    roofLogo.geometry.dispose();
    roofLogo.material.map?.dispose();
    roofLogo.material.dispose();
    roofLogo = null;
    roofLogoUrl = null;
  }
  if (renderer && next.presentation?.logo?.enabled && !roofLogo) {
    roofLogo = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({
        transparent: true,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    const currentLogo = roofLogo;
    roofLogoUrl = next.presentation.logo.url;
    roofLogo.position.set(0, 6.19, 0);
    roofLogo.rotation.x = -Math.PI / 2;
    cart.add(roofLogo);
    new THREE.TextureLoader().load(
      next.presentation.logo.url,
      (texture) => {
        if (roofLogo !== currentLogo) {
          texture.dispose();
          return;
        }
        texture.colorSpace = THREE.SRGBColorSpace;
        const ratio = texture.image.width / texture.image.height;
        const width = Math.min(5.6, 3.8 * ratio);
        roofLogo.scale.set(width, width / ratio, 1);
        roofLogo.material.map = texture;
        roofLogo.material.needsUpdate = true;
      },
      undefined,
      () => {
        currentLogo.visible = false;
      },
    );
  }
  writeText($("level"), String(state.level).padStart(2, "0"));
  writeText($("falls"), state.falls);
  if (state.battery && $("battery-time")) {
    const seconds = state.battery.remainingSeconds;
    writeText(
      $("battery-time"),
      `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`,
    );
    const percent = Math.round(
      (100 * state.battery.remainingMs) / state.battery.capacityMs,
    );
    if ($("battery-charge").getAttribute("aria-valuenow") !== String(percent))
      $("battery-charge").setAttribute("aria-valuenow", percent);
    $("battery-fill").style.width = `${percent}%`;
    $("battery-charge").classList.toggle("battery-low", percent <= 20);
    const batteryHint =
      state.phase === "RECHARGING"
        ? "Recharging…"
        : !state.battery.started
          ? "Starts when the cart moves"
          : !state.battery.running
            ? "Timer paused"
            : state.lights
              ? "Headlights draw extra power"
              : "Time at current power draw";
    writeText($("battery-hint"), batteryHint);
  }
  writeText($("phase"), state.phase);
  if (renderer && courseId !== state.levelInstanceId) {
    courseId = state.levelInstanceId;
    makeCourse();
    display = { ...state.cart };
  }
  const changedAttempt = previous && previous.attemptId !== state.attemptId;
  if (changedAttempt) display = { ...state.cart };
  const messages = {
    FALLING: "Taking the scenic route…",
    RECHARGING: "Battery empty. Back to the charger…",
    SUCCESS: "Nice work. Next fairway…",
    PAUSED: "Parked for a moment.",
    ERROR: "Storage unavailable. Ask the operator.",
  };
  writeText($("announcement"), messages[state.phase] ?? "");
  for (const r of state.feed) {
    let node = feedNodes.get(r.id);
    if (!node) {
      node = document.createElement("div");
      node.className = "feed-entry";
      node.dataset.id = r.id;
      node.append(
        document.createElement("strong"),
        document.createElement("span"),
      );
      $("feed").prepend(node);
      feedNodes.set(r.id, node);
    }
    writeText(node.firstChild, r.user);
    const description = `${r.command}${
      Object.keys(r.parameters).length
        ? " · " +
          Object.values(r.parameters)
            .map((v) => (typeof v === "number" ? Number(v.toFixed(2)) : v))
            .join(", ")
        : ""
    } · ${r.status}`;
    writeText(node.lastChild, description);
    if (node.dataset.acceptedAt !== String(r.acceptedAt))
      node.dataset.acceptedAt = r.acceptedAt;
  }
}
let audio = null,
  sound = false;
$("sound").onclick = async () => {
  try {
    if (!audio) {
      audio = new AudioContext();
    }
    await audio.resume();
    sound = !sound;
    $("sound").textContent = sound ? "Mute sound" : "Enable sound";
  } catch {
    $("sound").textContent = "Audio unavailable";
  }
};
$("volume").value = localStorage.getItem("cart-volume") ?? ".25";
$("volume").oninput = (e) =>
  localStorage.setItem("cart-volume", e.target.value);
function honk(e) {
  $("horn").hidden = false;
  setTimeout(() => ($("horn").hidden = true), e.durationMs);
  if (!sound || !audio) return;
  const t = audio.currentTime,
    g = audio.createGain();
  g.connect(audio.destination);
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(Number($("volume").value) * 0.18, t + 0.02);
  g.gain.setValueAtTime(
    Number($("volume").value) * 0.18,
    t + e.durationMs / 1000 - 0.04,
  );
  g.gain.linearRampToValueAtTime(0, t + e.durationMs / 1000);
  for (const f of [330, 415]) {
    const o = audio.createOscillator();
    o.type = "triangle";
    o.frequency.value = f;
    o.connect(g);
    o.start(t);
    o.stop(t + e.durationMs / 1000 + 0.02);
  }
}
function connect() {
  ws = new WebSocket(
    `${location.protocol === "https:" ? "wss:" : "ws:"}//${location.host}/ws`,
  );
  ws.onopen = () => {
    $("connection").textContent = "Waiting for shared world…";
  };
  ws.onmessage = (event) => {
    const e = JSON.parse(event.data);
    if (e.type === "state") {
      receive(e.state);
      if (!connected) {
        connected = true;
        writeText($("connection"), "Live shared world");
        $("connection").className = "";
      }
    }
    if (e.type === "honk") honk(e);
  };
  ws.onclose = () => {
    connected = false;
    $("connection").textContent = "Reconnecting…";
    $("connection").className = "offline";
    setTimeout(connect, 1200);
  };
  ws.onerror = () => ws.close();
}
let last = performance.now();
function updateFeed() {
  const now = Date.now() + serverOffset;
  for (const [id, node] of feedNodes) {
    const age = now - Number(node.dataset.acceptedAt);
    if (age >= 30000) {
      node.remove();
      feedNodes.delete(id);
    } else
      node.style.opacity = reduced ? "1" : String(Math.max(0, 1 - age / 30000));
  }
  $("feed-empty").hidden = feedNodes.size > 0;
}
function animate() {
  requestAnimationFrame(animate);
  const now = performance.now(),
    dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  updateFeed();
  if (state) {
    const c = state.cart,
      oldX = display.x,
      oldZ = display.z,
      lerp = 1 - Math.exp(-dt * 22);
    display.x += (c.x - display.x) * lerp;
    display.z += (c.z - display.z) * lerp;
    display.heading += (c.heading - display.heading) * lerp;
    display.wheelTravel += (c.wheelTravel - display.wheelTravel) * lerp;
    cart.position.set(display.x, 0, display.z);
    cart.rotation.set(0, -display.heading, 0);
    if (state.phase === "FALLING") {
      const elapsed = (Date.now() + serverOffset - state.phaseSince) / 1000;
      cart.position.y = -Math.min(28, elapsed * elapsed * 12);
      cart.rotation.z = reduced ? 0 : elapsed * 0.5;
    }
    for (const w of wheels) w.rotation.z = -display.wheelTravel;
    for (const w of wheelPivots) w.rotation.y = (-c.steering * Math.PI) / 180;
    const speed =
        Math.hypot(display.x - oldX, display.z - oldZ) / Math.max(dt, 0.001),
      impulse = Math.abs(speed - lastSpeed) * 0.018;
    lastSpeed = speed;
    energy +=
      (Math.min(1.3, speed / 20 + impulse) - energy) * (1 - Math.exp(-dt * 7));
    bags.forEach((b, i) => {
      b.position.y =
        2.1 + (reduced ? 0.15 : 1) * energy * Math.sin(now * 0.012 + i) * 0.14;
      b.rotation.x = energy * Math.sin(now * 0.009 + i) * 0.06;
    });
    clubs.forEach(({ g, phase }) => {
      g.rotation.z =
        (reduced ? 0.15 : 1) * energy * Math.sin(now * 0.011 + phase) * 0.16;
      g.rotation.x = energy * Math.cos(now * 0.009 + phase) * 0.12;
    });
    for (const light of headlights) light.intensity = state.lights ? 160 : 0;
    // Follow gently without affecting the local viewing angle.
    const target = new THREE.Vector3(display.x + 18, 0, display.z),
      delta = target
        .clone()
        .sub(controls.target)
        .multiplyScalar(1 - Math.exp(-dt * (reduced ? 10 : 2)));
    controls.target.add(delta);
    camera.position.add(delta);
    controls.update();
  }
  renderer.render(scene, camera);
}
try {
  setup();
} catch (e) {
  $("graphics-error").hidden = false;
}
connect();
setInterval(() => {
  if (!renderer) updateFeed();
}, 200);
// Read-only diagnostic snapshot used by the small browser acceptance walkthrough.
window.cartView = () => ({
  connected,
  logoLoaded: !!roofLogo?.material.map,
  logoVisible: !!roofLogo?.visible && !!roofLogo?.material.map,
  state,
  rendered: display,
  bagCount: bags.length,
  clubCount: clubs.length,
  clubSway: clubs.map((c) => c.g.rotation.z),
  wheelSteering: wheelPivots.map((w) => w.rotation.y),
  headlightIntensity: headlights.map((l) => l.intensity),
  renderer: !!renderer,
  startPadRadius:
    courseGroup?.children.find(
      (o) =>
        o.geometry?.type === "CylinderGeometry" &&
        o.geometry.parameters.radialSegments === 64,
    )?.geometry.parameters.radiusTop ?? null,
});
