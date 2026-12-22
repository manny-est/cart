import {factoryResetObserver} from "./factory-preferences.mjs";
const observeFactoryReset=factoryResetObserver(localStorage);
import {loadCraneOptions,saveCraneOptions} from "./crane-options.mjs";
import {readinessText} from "./crane-debrief.mjs";
import {CRANE_LABELS} from "./crane-feedback.mjs";
import { craneFeedback } from "./crane-feedback.mjs";
import {CraneView} from "./crane-view.mjs";
import { reactionAnimation, REACTION_LIFETIME_MS } from "./reactions.mjs";
import { GOOSE_TIMING } from "./goose.mjs";
import { CartSound } from "./sound.mjs";
import { CartMusic } from "./music.mjs";
import { Celebration } from "./celebration.mjs";
import { RenderQuality } from "./render-quality.mjs";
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
const craneOptions=loadCraneOptions(localStorage);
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
  gooseModel,
  gooseCover,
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
const cartVisuals = new Map();
const renderQuality = new RenderQuality();
const basePixelRatio = Math.min(devicePixelRatio, 2);
const renderTiming = { frames: 0, elapsedMs: 0, maxFrameMs: 0, lastFrameMs: 0, submitMs: 0 };
let primaryVisual = null;
let craneView=null;
const teamColors = { red: "#df4d45", blue: "#438de8" };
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
  bushBed: mat("#4d6140"),
  bush: mat("#3e703d"),
  bushLight: mat("#5c8245"),
  puttingGreen: mat("#77a957"),
  holeRim: mat("#d7d4a3"),
  hole: mat("#16251a"),
  flag: mat("#e57448", {
    side: THREE.DoubleSide,
    emissive: "#e57448",
    emissiveIntensity: 0.15,
  }),
  sand: mat("#d5ba7c"),
  sandEdge: new THREE.LineBasicMaterial({ color: "#a98c52" }),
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
function makeCart(parts = {}) {
  const { wheels = [], wheelPivots = [], bags = [], clubs = [], headlights = [] } = parts;
  const g = new THREE.Group();
  scene.add(g);
  box(g, [7, 1, 4], [0, 1.8, 0], materials.body);
  box(g, [2.1, 1.15, 3.7], [2.3, 2.7, 0], materials.body);
  box(g, [2.6, 0.6, 3.2], [-0.8, 2.75, 0], materials.seat);
  box(g, [0.45, 1.6, 3.2], [-1.9, 3.5, 0], materials.seat);
  const roof = box(g, [6.6, 0.35, 4.8], [0, 6, 0], materials.roof.clone());
  g.userData.roof = roof;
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
        // At maximum bob/sway, mounted club geometry stays at least .28
        // below the roof (.31 in the full animation-phase sweep).
        1.6,
        (Math.floor(j / 2) - 0.5) * 0.5,
      );
      bag.add(club);
      clubs.push({ g: club, phase: i * 4 + j });
      const h = 1.15 + (j % 3) * 0.15;
      mesh(
        new THREE.CylinderGeometry(0.055, 0.055, h, 6),
        materials.metal,
        club,
        0,
        h / 2,
        0,
      );
      clubs.at(-1).head = box(
        club,
        [0.55, 0.22, 0.27],
        [0.2, h, 0],
        materials.hub,
      );
      clubs.at(-1).height = h;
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
function createCartVisual(id) {
  const view = {
    id, wheels: [], wheelPivots: [], bags: [], clubs: [], headlights: [],
    display: { x: 0, z: 0, heading: 0, wheelTravel: 0 }, energy: 0, lastSpeed: 0,
  };
  view.cart = makeCart(view);
  view.gooseModel = makeGoose(scene);
  view.gooseModel.visible = false;
  view.gooseCover = makeGooseCover(view.clubs[6].g);
  view.gooseCover.position.set(-0.9, view.clubs[6].height - 0.1, 0);
  view.gooseCover.visible = false;
  const canvas = document.createElement("canvas");
  canvas.width = 256; canvas.height = 96;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#122324"; ctx.fillRect(0, 0, 256, 96);
  ctx.fillStyle = "#fff9e5"; ctx.font = "bold 54px sans-serif";
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillText(id.toUpperCase(), 128, 48);
  const texture = new THREE.CanvasTexture(canvas);
  view.label = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, depthTest: false, toneMapped: false }));
  view.label.scale.set(8, 3, 1); view.label.position.set(0, 9, 0);
  view.label.visible = id !== "coop";
  view.cart.add(view.label);
  cartVisuals.set(id, view);
  return view;
}
function primaryCart(view) {
  primaryVisual = view;
  ({ cart, gooseModel, gooseCover, wheels, wheelPivots, bags, clubs, headlights, display } = view);
}
function normalizeSnapshot(next) {
  if (next.mode !== "vs") return next;
  const match = next.competition ?? next;
  const first = next.carts?.[0] ?? match.carts?.[0];
  if (!first) return { ...next, competition: match };
  return {
    ...next, ...first,
    mode: "vs", competition: match,
    course: next.course ?? match.course,
    carts: next.carts ?? match.carts,
    level: match.round ?? 1,
    levelInstanceId: match.roundId ?? next.levelInstanceId,
    phase: match.phase === "PAUSED" ? "PAUSED" : first.phase,
    feed: next.feed ?? match.feed ?? [],
    gooseAchievement: next.gooseAchievement ?? false,
    serverTime: next.serverTime ?? match.serverTime,
  };
}
function syncCartVisuals() {
  if (!renderer || !state) return;
  controls.minZoom = state.mode === "vs" ? .2 : .55;
  const active = state.mode === "vs" ? state.carts : [{ ...state, id: "coop" }];
  const ids = new Set(active.map(c => c.id ?? c.teamId));
  for (const [id, view] of cartVisuals) {
    const visible = ids.has(id);
    view.cart.visible = visible;
    view.gooseModel.visible = visible && view.gooseModel.visible;
    for (const b of view.bags) if (b.parent === scene) b.visible = visible;
  }
  active.forEach((c, i) => {
    const id = c.id ?? c.teamId, view = cartVisuals.get(id) ?? createCartVisual(id);
    view.cart.visible = true;
    view.label.visible = state.mode === "vs";
    const roof = view.cart.userData.roof.material;
    const color = state.mode === "vs" ? (teamColors[c.teamId ?? id] ?? teamColors[id] ?? "#fff7dd") : "#fff7dd";
    roof.color.set(color); roof.emissive.set(state.mode === "vs" ? color : "#000000"); roof.emissiveIntensity = .25;
    if (view.attemptId !== c.attemptId) {
      Object.assign(view.display, c.cart); view.attemptId = c.attemptId;
    }
    if (i === 0) primaryCart(view);
    for (const b of view.bags) b.visible = true;
    if (roofLogo?.material.map && view.cart !== roofLogo.parent && !view.logo) {
      view.logo = roofLogo.clone(); view.cart.add(view.logo);
    }
    if (view.logo && (!state.presentation?.logo?.enabled || view.logo.material !== roofLogo?.material)) {
      view.cart.remove(view.logo); view.logo = null;
    }
  });
}
function renderCompetition() {
  let panel = $("competition-hud");
  if (!panel) {
    panel = document.createElement("section"); panel.id = "competition-hud";
    panel.setAttribute("aria-label", "Competitive match");
    panel.style.cssText = "background:#142c27;color:#fff7dd;padding:12px;border-radius:8px;margin-bottom:10px;max-width:310px;font:14px/1.5 system-ui";
    document.querySelector(".hud").prepend(panel);
  }
  panel.hidden = state.mode !== "vs";
  document.querySelector(".battery-status").hidden = state.mode === "vs";
  document.querySelector(".counters").hidden = state.mode === "vs";
  document.querySelector(".course-label p").textContent = state.mode === "vs" ? "Two teams. One shared course." : "One cart. Everyone drives.";
  if (state.mode !== "vs") return;
  const m = state.competition, seconds = Math.max(0, Math.ceil((m.phase === "COUNTDOWN" ? m.countdownRemainingMs : m.phase === "ROUND_RESULT" ? m.resultRemainingMs : m.remainingMs ?? 0) / 1000));
  const signature = JSON.stringify([m.phase, m.round, m.rules, m.scores, m.result, m.winner, m.aborted, seconds, m.hostName, m.pauseReason, state.carts.map(c => [c.id,c.falls,c.roundFalls,c.phase,Math.ceil((c.battery?.remainingMs ?? 0) / 1000)])]);
  if (panel.dataset.signature === signature) return;
  panel.dataset.signature = signature;
  panel.replaceChildren();
  const title = document.createElement("strong");
  title.textContent = `ROUND ${m.round || 1} / ${m.rules?.rounds ?? m.rounds ?? 5} · ${m.phase.replaceAll("_", " ")}`;
  panel.append(title);
  for (const c of state.carts) {
    const row = document.createElement("div"), id = c.teamId ?? c.id;
    const charge = Math.ceil((c.battery?.remainingMs ?? 0) / 1000 / (c.lights ? 1.25 : 1));
    const time = `${Math.floor(charge / 60)}:${String(charge % 60).padStart(2, "0")}`;
    row.style.borderLeft = `5px solid ${teamColors[id] ?? "#fff"}`;
    row.style.paddingLeft = "8px"; row.style.fontSize = "13px";
    row.title = `Falls this round / match; battery time at the current headlight draw`;
    row.textContent = `${id.toUpperCase()} ${m.scores?.[id] ?? 0} pts · falls ${c.roundFalls ?? c.falls ?? 0}/${c.falls ?? 0} · ${time}${c.phase === "RESPAWNING" ? " · Waiting for safe spawn" : ""}`;
    panel.append(row);
  }
  const timer = document.createElement("div");
  timer.textContent = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")} · Host: ${m.hostName ?? state.hostName ?? "Waiting for a player"}`;
  panel.append(timer);
  if (m.pauseReason) { const reason = document.createElement("small"); reason.textContent = m.pauseReason; panel.append(reason); }
  const message = {
    LOBBY: m.aborted ? "Match ended. Partial scores retained." : "Join a team. The host will start the match.",
    COUNTDOWN: `Ready… ${Math.max(1, seconds)}`,
    ROUND_RESULT: "",
    MATCH_RESULT: "",
    PAUSED: "Match paused.",
    INTERMISSION: "Waiting for both teams before the next round.",
    ABORTED: "Match ended. Partial scores retained.",
  };
  writeText($("announcement"), message[m.phase] ?? "");
}
function gooseMaterials() {
  return {
    white: mat("#fff9e5", { emissive: "#fff9e5", emissiveIntensity: 0.24 }),
    orange: mat("#efa12f", { emissive: "#efa12f", emissiveIntensity: 0.18 }),
  };
}
function makeGoose(parent) {
  const g = new THREE.Group();
  parent.add(g);
  g.scale.setScalar(1.3);
  const { white, orange } = gooseMaterials();
  const body = mesh(new THREE.SphereGeometry(0.9, 16, 12), white, g, 0, 1.2, 0);
  body.scale.set(1.35, 0.8, 0.7);
  const wings = [];
  for (const z of [-0.65, 0.65]) {
    const wing = mesh(
      new THREE.SphereGeometry(0.6, 12, 8),
      white,
      g,
      -0.1,
      1.35,
      z,
    );
    wing.scale.set(1, 0.5, 0.22);
    wings.push(wing);
  }
  const neck = new THREE.Group();
  neck.position.set(0.7, 1.6, 0);
  g.add(neck);
  box(neck, [0.42, 1.5, 0.42], [0, 0.4, 0], white);
  const head = mesh(
    new THREE.SphereGeometry(0.5, 16, 12),
    white,
    neck,
    0.1,
    1.3,
    0,
  );
  const beak = box(neck, [0.8, 0.27, 0.38], [0.7, 1.25, 0], orange);
  for (const z of [-0.4, 0.4])
    mesh(
      new THREE.SphereGeometry(0.075, 8, 8),
      materials.tire,
      neck,
      0.27,
      1.44,
      z,
    );
  const feet = [];
  for (const z of [-0.35, 0.35]) {
    const foot = new THREE.Group();
    foot.position.set(0, 0, z);
    g.add(foot);
    box(foot, [0.13, 0.65, 0.13], [0, 0.4, 0], orange);
    box(foot, [0.6, 0.12, 0.34], [0.18, 0.08, 0], orange);
    feet.push(foot);
  }
  g.userData = { neck, feet, wings, visibilityTargets: [body, head, beak] };
  return g;
}
function makeGooseCover(parent) {
  // A plush head on the short, near-side rear club, entirely behind the roof.
  const g = new THREE.Group();
  parent.add(g);
  const { white, orange } = gooseMaterials();
  const sleeve = box(g, [0.32, 1, 0.4], [0.45, 0.25, 0], white);
  sleeve.rotation.z = 0.8;
  const head = mesh(new THREE.SphereGeometry(0.6, 16, 12), white, g, 0, 0.8, 0);
  const beak = box(g, [0.8, 0.28, 0.42], [-0.7, 0.7, 0], orange);
  for (const z of [-0.48, 0.48])
    mesh(
      new THREE.SphereGeometry(0.09, 8, 8),
      materials.tire,
      g,
      -0.16,
      0.98,
      z,
    );
  g.userData.visibilityTargets = [head, beak];
  return g;
}
// Competitive profiles contain many overlapping deck rectangles. Submit the
// unchanged boxes as two static instance batches instead of one draw per tile.
// Their exact dimensions, rotations, materials and shadow participation remain
// identical to the collision/support course; moving cart parts stay independent.
function makeInstancedDeck(platforms) {
  const rectangles = platforms.filter(p => p.shape !== "circle");
  if (!rectangles.length) return;
  const rotation = new THREE.Quaternion(), matrix = new THREE.Matrix4();
  for (const [layer, material, height, y] of [
    ["side", materials.side, 2.5, -1.35],
    ["grass", materials.grass, .22, 0],
  ]) {
    const deck = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), material, rectangles.length);
    deck.userData.platformLayer = layer;
    deck.castShadow = true; deck.receiveShadow = true;
    deck.instanceMatrix.setUsage(THREE.StaticDrawUsage);
    rectangles.forEach((p, i) => {
      rotation.setFromAxisAngle(new THREE.Vector3(0, 1, 0), -p.heading);
      matrix.compose(new THREE.Vector3(p.x, y, p.z), rotation, new THREE.Vector3(p.length, height, p.width));
      deck.setMatrixAt(i, matrix);
    });
    deck.instanceMatrix.needsUpdate = true;
    deck.computeBoundingSphere();
    courseGroup.add(deck);
  }
}
function deckGeometry() {
  if (!courseGroup) return [];
  return courseGroup.children.filter(o => o.isInstancedMesh && o.userData.platformLayer).map(deck => {
    deck.updateWorldMatrix(true, false);
    deck.geometry.computeBoundingBox();
    const b = deck.geometry.boundingBox, matrix = new THREE.Matrix4(), world = new THREE.Matrix4();
    const surfaces = [];
    for (let i = 0; i < deck.count; i++) {
      deck.getMatrixAt(i, matrix); world.multiplyMatrices(deck.matrixWorld, matrix);
      surfaces.push([[b.min.x,b.min.z],[b.min.x,b.max.z],[b.max.x,b.max.z],[b.max.x,b.min.z]].map(([x,z]) =>
        new THREE.Vector3(x, b.max.y, z).applyMatrix4(world).toArray()));
    }
    return { layer: deck.userData.platformLayer, count: deck.count, surfaces };
  });
}
function makeCourse() {
  if (courseGroup) {
    scene.remove(courseGroup);
    courseGroup.traverse((o) => { o.geometry?.dispose(); if (o.isInstancedMesh) o.dispose(); });
  }
  courseGroup = new THREE.Group();
  scene.add(courseGroup);
  const c = state.course;
  if (state.mode === "vs") makeInstancedDeck(c.platforms);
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
    if (state.mode === "vs") continue;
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
  for (const surface of c.surfaces ?? []) {
    const shape = new THREE.Shape();
    shape.moveTo(surface.points[0].x, -surface.points[0].z);
    for (const point of surface.points.slice(1))
      shape.lineTo(point.x, -point.z);
    shape.closePath();
    const sand = mesh(
      new THREE.ShapeGeometry(shape),
      materials.sand,
      courseGroup,
    );
    sand.rotation.x = -Math.PI / 2;
    sand.position.y = 0.135;
    sand.castShadow = false;
    sand.userData.hazard = "sand";
    const edge = new THREE.LineLoop(
      new THREE.BufferGeometry().setFromPoints(
        surface.points.map((p) => new THREE.Vector3(p.x, 0.145, p.z)),
      ),
      materials.sandEdge,
    );
    courseGroup.add(edge);
  }
  for (const o of c.obstacles) {
    const g = new THREE.Group();
    g.position.set(o.x, 0, o.z);
    g.rotation.y = -o.heading;
    g.userData.hazard = o.kind ?? "box";
    courseGroup.add(g);
    if (o.kind === "bush") {
      // The visible raised planting bed matches the entire solid footprint.
      box(g, [o.length, 0.55, o.width], [0, 0.38, 0], materials.bushBed);
      const main = mesh(
        new THREE.SphereGeometry(1, 12, 8),
        materials.bush,
        g,
        0,
        1.3,
        0,
      );
      main.scale.set(o.length * 0.44, 1.3, o.width * 0.44);
      for (const side of [-1, 1]) {
        const leaf = mesh(
          new THREE.SphereGeometry(1, 10, 8),
          materials.bushLight,
          g,
          side * o.length * 0.21,
          1.15,
          side * o.width * 0.18,
        );
        leaf.scale.set(o.length * 0.23, 0.9, o.width * 0.25);
      }
    } else if (o.kind === "hole") {
      const green = mesh(
        new THREE.CircleGeometry(o.greenRadius ?? o.radius * 1.5, 48),
        materials.puttingGreen,
        g,
        0,
        0.14,
        0,
      );
      green.rotation.x = -Math.PI / 2;
      green.castShadow = false;
      mesh(
        new THREE.CylinderGeometry(o.radius, o.radius, 0.32, 48),
        materials.holeRim,
        g,
        0,
        0.27,
        0,
      );
      const cup = mesh(
        new THREE.CircleGeometry(o.radius * 0.55, 32),
        materials.hole,
        g,
        0,
        0.435,
        0,
      );
      cup.rotation.x = -Math.PI / 2;
      mesh(
        new THREE.CylinderGeometry(0.1, 0.12, 5.5, 8),
        materials.roof,
        g,
        0,
        3.1,
        0,
      );
      const flagGeometry = new THREE.BufferGeometry();
      flagGeometry.setAttribute(
        "position",
        new THREE.Float32BufferAttribute(
          [0, 0, 0, o.radius * 0.8, -0.5, 0, 0, -1, 0],
          3,
        ),
      );
      flagGeometry.computeVertexNormals();
      mesh(flagGeometry, materials.flag, g, 0, 5.7, 0);
    } else {
      box(g, [o.length, 3.4, o.width], [0, 1.8, 0], materials.obstacle);
      box(g, [o.length, 0.25, o.width], [0, 3.55, 0], materials.roof);
    }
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
  ambient.intensity = c.dark ? (state.mode === "vs" ? .5 : .16) : 2.1;
  sun.intensity = c.dark ? (state.mode === "vs" ? .3 : .12) : 3.0;
  $("course-label").textContent =
    `${c.template.replaceAll("-", " ").toUpperCase()} / ${c.dark ? "NIGHT SHIFT" : "DAYLIGHT"}`;
  resetView(true);
}
function resetView(force = false) {
  if(craneView){craneView.reset();return;}
  if (!camera || !state) return;
  const poses = state.mode === "vs" ? state.carts.map(c => c.cart) : [state.cart];
  const x = poses.reduce((a, c) => a + c.x, 0) / poses.length, z = poses.reduce((a, c) => a + c.z, 0) / poses.length;
  controls.target.set(x + 18, 0, z);
  camera.position.set(x - 43, 58, z + 63);
  camera.zoom = 1;
  camera.updateProjectionMatrix();
  controls.update();
}
function setup() {
  scene = new THREE.Scene();
  renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
  renderer.setPixelRatio(basePixelRatio);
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
  primaryCart(createCartVisual("coop"));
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
  if (observeFactoryReset(next.factoryResetId)) { location.reload(); return; }
  if(next.mode==='crane'&&!next.job?.deck&&state?.roundId===next.roundId)next={...next,job:{...state.job,...next.job}};
  next = normalizeSnapshot(next);
  renderJoinPanel(
    $("join-panel"),
    next.mobile ?? { enabled: false, count: 0, capacity: 50 },
  );
  previous = state;
  if(previous?.mode!==next.mode){soundEffects.disconnect();music.disconnect();celebration.disconnect();$('reactions').replaceChildren();$('horn').hidden=true;}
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
  if(state.reviewLabel){let label=$('review-build');if(!label){label=document.createElement('p');label.id='review-build';label.className='review-build';document.body.append(label)}label.textContent=state.reviewLabel;}
  if(state.mode==='crane'){
    if(!craneView){if(courseGroup){scene.remove(courseGroup);courseGroup.traverse(o=>{o.geometry?.dispose();for(const m of (Array.isArray(o.material)?o.material:[o.material]).filter(Boolean))if(!Object.values(materials).includes(m))m.dispose();if(o.isInstancedMesh)o.dispose()});courseGroup=null;courseId=null}for(const view of cartVisuals.values()){view.cart.visible=false;view.gooseModel.visible=false;for(const bag of view.bags)bag.visible=false}craneView=new CraneView(scene,camera,controls,{reducedMotion:reduced,steadyOutline:craneOptions.steady,highContrast:craneOptions.contrast});soundEffects.disconnect();celebration.disconnect();}
    craneView.effectsEnabled=!document.hidden;craneView.update(state);scene.background=new THREE.Color(state.job.dark?'#142939':'#bdd9d5');ambient.intensity=state.job.dark?.65:2.1;sun.intensity=state.job.dark?.4:3;
    document.querySelector('.battery-status').hidden=true;document.querySelector('.counters').hidden=true;if($('competition-hud'))$('competition-hud').hidden=true;
    document.body.classList.toggle('dark',state.job.dark);document.body.classList.add('crane-mode');
    document.querySelector('.course-label p').textContent='Crane · Load the ship';writeText($('course-label'),'THE SHARED HARBOR');writeText($('phase'),state.phase);
    let hud=$('crane-hud');
    if (!hud) {
      hud = document.createElement('section'); hud.id = 'crane-hud'; hud.className = 'crane-hud';
      hud.innerHTML = '<p class="crane-hud-title"></p><p class="crane-hud-counts"></p><p id="crane-view-status" class="crane-view-status"></p><p class="crane-view-hint"></p><p class="crane-view-host"></p><p class="crane-readiness"></p><p class="crane-loaded-cue" role="status"></p><label class="crane-hold" hidden>Full shipment hold <progress max="2000" value="0"></progress></label><p class="crane-work"></p><p class="crane-practice"></p>';
      document.querySelector('.hud').append(hud);
    }
    hud.hidden = false;
    $('crane-view-options').hidden=false;hud.classList.toggle('high-contrast',craneOptions.contrast);
    const feedback = craneFeedback(state);
    hud.dataset.state = feedback.kind;
    writeText(hud.querySelector('.crane-hud-title'), `SHIP ${state.job.index} · ${state.loaded}/${state.target} LOADED`);
    const seconds = Math.max(0, Math.ceil(state.remainingMs / 1000));
    writeText(hud.querySelector('.crane-hud-counts'), `${state.settling} settling · ${state.lost} lost · ${Math.floor(seconds/60)}:${String(seconds%60).padStart(2,'0')} left`);
    writeText($('crane-view-status'), `${{ready:'◇',blocked:'!',holding:'⬢',moving:'→',paused:'Ⅱ',idle:'○'}[feedback.kind]??'○'} ${feedback.label}`);
    writeText(hud.querySelector('.crane-view-hint'), feedback.hint + (state.waitingForPad ? ' Clear a pickup pad for more cargo.' : ''));
    writeText(hud.querySelector('.crane-view-host'), `Host: ${state.membership.host?.name??'Join to host'}${state.crane.queueDepth ? ` · ${state.crane.queueDepth} queued` : ''}`);
    writeText(hud.querySelector('.crane-readiness'),state.phase==='LOADING'&&!state.crane.holding?readinessText(state.crane.readiness):'');
    writeText(hud.querySelector('.crane-loaded-cue'),craneView.settledCue()?`✓ Cargo counted · ${state.loaded}/${state.target} loaded`:'');
    const hold=hud.querySelector('.crane-hold');hold.hidden=!(state.holdMs>0);hold.querySelector('progress').value=state.holdMs??0;
    const work=state.crane.work;
    writeText(hud.querySelector('.crane-work'),work?`${work.active?`Executing: ${work.active.user} · ${CRANE_LABELS[work.active.command]??work.active.command}`:'Crane idle'}${work.queued.length?' · Queued: '+work.queued.slice(0,3).map(a=>`${a.user.length>18?a.user.slice(0,17)+'…':a.user}: ${CRANE_LABELS[a.command]??a.command}`).join(' → ')+(work.queued.length>3?` · +${work.queued.length-3} more`:''):''}`:'');
    writeText(hud.querySelector('.crane-practice'),state.practice?'Practice · Grab → Raise → Travel → Lower → Drop':'');
    writeText($('announcement'),state.phase==='COUNTDOWN' ?`START ${Math.ceil(state.countdownMs/1000)}`:state.phase==='PAUSED'?'Crane paused':state.phase==='LOBBY'?'Join from your phone. Host starts the ship.':'');
    $('goose-achievement').hidden=true;syncReactions();syncFeed();soundEffects.update(state,true,!document.hidden);music.update(state,true,!document.hidden);celebration.update(state);return;
  }
  $('crane-view-options').hidden=true;
  if(craneView){craneView.dispose();craneView=null;controls.minPolarAngle=.3;courseId=null;$('crane-hud').hidden=true;document.body.classList.remove('crane-mode');soundEffects.disconnect();celebration.disconnect();}
  if (
    roofLogo &&
    (!next.presentation?.logo?.enabled ||
      next.presentation.logo.url !== roofLogoUrl)
  ) {
    roofLogo.parent?.remove(roofLogo);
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
    writeText(
      $("battery-hint"),
      batteryHint +
        (state.terrain?.kind === "sand"
          ? " · Sand: reverse escapes faster"
          : ""),
    );
  }
  writeText($("phase"), state.mode === "vs" ? state.competition.phase : state.phase);
  $("goose-achievement").hidden = !state.gooseAchievement;
  if (renderer && (!courseGroup || courseId !== state.levelInstanceId)) {
    courseId = state.levelInstanceId;
    makeCourse();
    Object.assign(display, state.cart);
  }
  syncCartVisuals();
  renderCompetition();
  soundEffects.update(state, true, !document.hidden);
  music.update(state, true, !document.hidden);
  celebration.update(state);
  const changedAttempt = previous && previous.attemptId !== state.attemptId;
  if (changedAttempt) Object.assign(display, state.cart);
  const messages = {
    FALLING: "Taking the scenic route…",
    RECHARGING: "Battery empty. Back to the charger…",
    SUCCESS: "Nice work. Next fairway…",
    PAUSED: "Parked for a moment.",
    ERROR: "Storage unavailable. Ask the operator.",
  };
  const gooseMessage =
    state.goose?.stage !== "idle" && state.goose?.stage
      ? {
          walking: "You rang? A goose approaches…",
          boarding: "The goose takes the wheel…",
          driving: "Honk if you trust the goose.",
        }[state.goose.stage]
      : "";
  if (state.mode !== "vs") writeText($("announcement"), messages[state.phase] ?? gooseMessage);
  syncReactions();
  syncFeed();
}
function syncReactions(){
  const reactions = (state.mobile?.reactions ?? [])
    .filter(
      (r) =>
        state.serverTime - r.at < REACTION_LIFETIME_MS &&
        (!r.levelInstanceId || r.levelInstanceId === (state.mode==='crane'?state.roundId:state.levelInstanceId)),
    )
    .slice(-12);
  const holder = $("reactions");
  for (const old of [...holder.children])
    if (!reactions.some((r) => r.id === old.dataset.id)) old.remove();
  for (const r of reactions)
    if (![...holder.children].some((n) => n.dataset.id === r.id)) {
      const bubble = document.createElement("div"),
        name = document.createElement("small");
      bubble.className = "reaction-bubble";
      bubble.dataset.id = r.id;
      bubble.reaction = r;
      bubble.append(document.createTextNode(r.emoji));
      name.textContent = r.name;
      bubble.append(name);
      holder.append(bubble);
    }
}
function syncFeed(){
  const currentIds = new Set(state.feed.map(r => r.id));
  for (const [id,node] of feedNodes) if (!currentIds.has(id)) { node.remove(); feedNodes.delete(id); }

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
    writeText(node.firstChild, r.user + (r.teamId || r.team ? ` · ${r.teamId ?? r.team}` : ""));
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

const celebration = new Celebration($("celebration"), { reduced });
const music = new CartMusic({ volume: localStorage.getItem("cart-music-volume") ?? .1 });
const soundEffects = new CartSound({ volume: localStorage.getItem("cart-volume") ?? .25 });
$("sound").onclick = async () => {
  try {
    if (soundEffects.enabled) soundEffects.mute();
    else await soundEffects.enable();
    $("sound").textContent = soundEffects.enabled ? "Mute sound" : "Enable sound";
  } catch { $("sound").textContent = "Audio unavailable"; }
};
$("volume").value = soundEffects.volume;
$("volume").setAttribute("aria-label", "Local sound effects volume");
$("volume").oninput = (e) => {
  localStorage.setItem("cart-volume", e.target.value);
  soundEffects.setVolume(e.target.value);
};
$("music").onclick = async () => {
  try {
    if (music.enabled) music.mute(); else await music.enable();
    $("music").textContent = music.enabled ? "Mute music" : "Enable music";
    $("music").setAttribute("aria-pressed", String(music.enabled));
  } catch { $("music").textContent = "Music unavailable"; }
};
$("music-volume").value = music.volume;
$("music-volume").oninput = (e) => {
  localStorage.setItem("cart-music-volume", e.target.value);
  music.setVolume(e.target.value);
};
$('crane-quality').value=craneOptions.quality;
$('crane-steady').checked=craneOptions.steady;$('crane-contrast').checked=craneOptions.contrast;
renderQuality.setPreference(craneOptions.quality);
$('crane-quality').onchange=e=>{craneOptions.quality=e.target.value;saveCraneOptions(localStorage,craneOptions);if(renderer)applyRenderQuality(renderQuality.setPreference(craneOptions.quality));};
for(const [id,key] of [['crane-steady','steady'],['crane-contrast','contrast']])$(id).onchange=e=>{craneOptions[key]=e.target.checked;saveCraneOptions(localStorage,craneOptions);if(craneView){craneView.steadyOutline=craneOptions.steady;craneView.highContrast=craneOptions.contrast;}};
for(const button of document.querySelectorAll('[data-crane-camera]'))button.onclick=()=>craneView?.cameraPreset(button.dataset.craneCamera);
addEventListener("visibilitychange", () => {
  if (document.hidden) { soundEffects.disconnect(); music.disconnect(); craneView?.disconnect(); }
  else {craneView?.disconnect();music.update(state, connected, true);}
});
function honk(e) {
  $("horn").hidden = false;
  setTimeout(() => ($("horn").hidden = true), e.durationMs ?? 300);
  soundEffects.event(e, state);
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
    else if (e.type !== "state") soundEffects.event(e, state);
  };
  ws.onclose = () => {
    connected = false;
    soundEffects.disconnect();
    music.disconnect(); celebration.disconnect();if(craneView){craneView.effectsEnabled=false;craneView.disconnect();}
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
function updateReactions() {
  if (!camera || !renderer) return;
  camera.updateMatrixWorld();
  for (const node of [...$("reactions").children]) {
    const r = node.reaction,
      motion = reactionAnimation(
        r.id,
        Date.now() + serverOffset - r.at,
        reduced,
      );
    if (motion.expired) {
      node.remove();
      continue;
    }
    const position = r.position ?? { x: display.x, y: 6.5, z: display.z };
    const point = new THREE.Vector3(position.x, position.y, position.z).project(
      camera,
    );
    node.hidden = point.z < -1 || point.z > 1;
    node.style.left = `${(point.x * 0.5 + 0.5) * innerWidth + motion.offsetX}px`;
    node.style.top = `${(-point.y * 0.5 + 0.5) * innerHeight - motion.rise}px`;
    node.style.opacity = String(motion.opacity);
    node.style.transform = `translate(-50%, -100%) scale(${motion.scale})`;
  }
}
function updateCartVisual(view, state, dt, now) {
    const { cart, gooseModel, gooseCover, wheels, wheelPivots, bags, clubs, headlights, display } = view;
    let { energy, lastSpeed } = view;
    const visualTime = state.paused ? state.serverTime : Date.now() + serverOffset;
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
      const elapsed = (visualTime - state.phaseSince) / 1000;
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
      if (state.phase === "FALLING") {
        scene.add(b);
        const t = Math.max(
            0,
            (visualTime - state.phaseSince) / 1000,
          ),
          side = i ? 1 : -1;
        const localX = -3.65 - t * 2,
          localZ = side * (1.05 + t * 3);
        b.position.set(
          c.x + localX * Math.cos(c.heading) - localZ * Math.sin(c.heading),
          2.1 + t * 5 - t * t * 9,
          c.z + localX * Math.sin(c.heading) + localZ * Math.cos(c.heading),
        );
        b.rotation.set(
          reduced ? 0 : t * 2 * side,
          -c.heading,
          reduced ? 0 : t * 1.6,
        );
        return;
      }
      if (b.parent !== cart) cart.add(b);
      b.position.x = -3.65;
      b.position.z = (i ? 1 : -1) * 1.05;
      b.rotation.set(0, 0, 0);
      b.position.y =
        2.1 + (reduced ? 0.15 : 1) * energy * Math.sin(now * 0.012 + i) * 0.14;
      b.rotation.x = (reduced ? 0.15 : 1) * energy * Math.sin(now * 0.009 + i) * 0.06;
    });
    clubs.forEach(({ g, phase }) => {
      g.rotation.z =
        (reduced ? 0.15 : 1) * energy * Math.sin(now * 0.011 + phase) * 0.16;
      g.rotation.x = (reduced ? 0.15 : 1) * energy * Math.cos(now * 0.009 + phase) * 0.12;
    });
    const rechargeElapsed = Math.max(
      0,
      (visualTime - state.phaseSince) / 1000,
    );
    if (state.phase === "RECHARGING" && !reduced) {
      const strength = Math.max(0, 1 - rechargeElapsed / 2);
      cart.position.x += Math.sin(rechargeElapsed * 46) * 0.16 * strength;
      cart.rotation.z = Math.sin(rechargeElapsed * 37) * 0.035 * strength;
    }
    for (const light of headlights)
      light.intensity =
        state.lights &&
        (state.phase !== "RECHARGING" ||
          (rechargeElapsed < 1.6 && Math.sin(rechargeElapsed * 27) > -0.2))
          ? 160
          : 0;
    gooseCover.visible = !!state.gooseAchievement;
    const stage = state.goose?.stage ?? "idle";
    gooseModel.visible = stage !== "idle";
    if (gooseModel.visible) {
      const elapsed = state.goose.elapsedMs !== undefined
        ? (state.goose.elapsedMs + (state.paused ? 0 : Math.min(150, Math.max(0, Date.now() + serverOffset - state.serverTime)))) / 1000
        : Math.max(
        0,
        ((state.paused || state.phase === "PAUSED"
          ? (state.goose.pausedAt ?? state.serverTime)
          : visualTime) -
          state.goose.since) /
          1000,
      );
      const walking = stage === "walking";
      const approach = walking
        ? Math.max(0, 1 - elapsed / (GOOSE_TIMING.walkMs / 1000))
        : 0;
      const board =
        stage === "boarding"
          ? Math.min(1, elapsed / (GOOSE_TIMING.boardMs / 1000))
          : stage === "driving"
            ? 1
            : 0;
      const smooth = board * board * (3 - 2 * board);
      const local = new THREE.Vector3(
        -0.2 - approach * 8,
        smooth * 2.2 +
          (reduced ? 0 : Math.sin(elapsed * 13) * 0.09 * (1 - smooth)),
        3.2 + approach * 5 - smooth * 1.8,
      ).applyAxisAngle(new THREE.Vector3(0, 1, 0), -display.heading);
      gooseModel.position.copy(cart.position).add(local);
      gooseModel.rotation.y =
        -display.heading + (1 - smooth) * Math.atan2(5, 8);
      gooseModel.userData.neck.rotation.x = smooth * 0.9;
      gooseModel.userData.feet.forEach((foot, i) => {
        foot.rotation.z = reduced
          ? 0
          : Math.sin(elapsed * 13 + i * Math.PI) * 0.45 * (1 - smooth);
      });
      gooseModel.userData.wings.forEach((wing, i) => {
        wing.rotation.x = reduced
          ? 0
          : (i ? 1 : -1) *
            Math.sin(elapsed * 16) *
            0.45 *
            (stage === "boarding" ? 1 : 0.1);
      });
    }
    clubs[6].head.visible = !state.gooseAchievement;
    view.energy = energy; view.lastSpeed = lastSpeed;
}
function labelBounds(view) {
  if (!view.label.visible || !view.cart.visible || !camera) return null;
  camera.updateMatrixWorld();
  const point = view.label.getWorldPosition(new THREE.Vector3()).project(camera);
  const width = view.label.scale.x * camera.zoom * innerWidth / (camera.right - camera.left);
  const height = view.label.scale.y * camera.zoom * innerHeight / (camera.top - camera.bottom);
  const x = (point.x * .5 + .5) * innerWidth, y = (-point.y * .5 + .5) * innerHeight;
  return { left: x - width / 2, right: x + width / 2, top: y - height / 2, bottom: y + height / 2 };
}
function separateTeamLabels() {
  if (state.mode !== "vs") return;
  const views = state.carts.map(c => cartVisuals.get(c.id ?? c.teamId));
  for (const v of views) v.label.position.y = 9;
  if (views.length !== 2) return;
  camera.updateMatrixWorld();
  const [a, b] = views.map(view => ({ view, bounds: labelBounds(view) }));
  if (!a.bounds || !b.bounds || a.bounds.right <= b.bounds.left || b.bounds.right <= a.bounds.left || a.bounds.bottom <= b.bounds.top || b.bounds.bottom <= a.bounds.top) return;
  // Lift the label already higher on screen, with a stable ID tie break. This
  // changes only the label and resets every frame, never cart/camera positions.
  const [upper, lower] = a.bounds.top < b.bounds.top || (a.bounds.top === b.bounds.top && a.view.id < b.view.id) ? [a, b] : [b, a];
  const world = upper.view.label.getWorldPosition(new THREE.Vector3());
  const up = new THREE.Vector3(0, 1, 0).applyQuaternion(upper.view.cart.getWorldQuaternion(new THREE.Quaternion()));
  const rise = (world.clone().add(up).project(camera).y - world.clone().project(camera).y) * innerHeight / 2;
  if (rise > .01) upper.view.label.position.y += (upper.bounds.bottom - lower.bounds.top + 4) / rise;
}
function applyRenderQuality(settings) {
  renderer.setPixelRatio(basePixelRatio * settings.qualityScale);
  const filter = settings.shadowFilter === "basic" ? THREE.BasicShadowMap : THREE.PCFSoftShadowMap;
  if (renderer.shadowMap.type !== filter) {
    renderer.shadowMap.type = filter;
    // Shadow filtering is compiled into material programs. Refresh all existing
    // materials, including the inactive co-op cart, so restoration is immediate.
    const dirty = new Set();
    scene.traverse(o => { for (const m of [].concat(o.material ?? [])) dirty.add(m); });
    for (const m of dirty) m.needsUpdate = true;
    sun.shadow.needsUpdate = true;
  }
  if (sun.shadow.mapSize.x !== settings.shadowSize) {
    sun.shadow.map?.dispose(); sun.shadow.map = null;
    sun.shadow.mapSize.set(settings.shadowSize, settings.shadowSize);
    sun.shadow.needsUpdate = true;
  }
}
function animate() {
  requestAnimationFrame(animate);
  const now = performance.now(),
    dt = Math.min(0.1, (now - last) / 1000);
  renderTiming.lastFrameMs = now - last;
  renderTiming.maxFrameMs = Math.max(renderTiming.maxFrameMs, now - last);
  renderTiming.elapsedMs += now - last; renderTiming.frames++;
  const quality = renderQuality.sample(now - last, state?.mode ?? "coop", !document.hidden, connected);
  if (quality) applyRenderQuality(quality);
  last = now;
  updateFeed();
  if(craneView){craneView.frame(now);controls.update();}
  if (state && state.mode!=="crane") {
    const snapshots = state.mode === "vs" ? state.carts : [{ ...state, id: "coop" }];
    for (const snapshot of snapshots) {
      const view = cartVisuals.get(snapshot.id ?? snapshot.teamId);
      if (view) updateCartVisual(view, { ...state, ...snapshot, paused: state.competition?.phase === "PAUSED" || state.phase === "PAUSED", phase: snapshot.phase }, dt, now);
    }
    // Follow both carts at platform height. Falls never affect framing depth.
    const poses = state.mode === "vs" ? state.carts.map(c => cartVisuals.get(c.id ?? c.teamId).display) : [display];
    const center = poses.reduce((p, c) => ({ x: p.x + c.x / poses.length, z: p.z + c.z / poses.length }), { x: 0, z: 0 });
    const target = new THREE.Vector3(center.x + (state.mode === "vs" ? 6 : 18), 0, center.z),
      delta = target.clone().sub(controls.target).multiplyScalar(1 - Math.exp(-dt * (reduced ? 10 : 2)));
    controls.target.add(delta); camera.position.add(delta);
    if (state.mode === "vs") {
      const span = Math.max(1, ...poses.map(p => Math.hypot(p.x - center.x, p.z - center.z)));
      const desired = Math.min(1, 44 / (span + 24));
      camera.zoom += (desired - camera.zoom) * (1 - Math.exp(-dt * 2));
      camera.updateProjectionMatrix();
    }
    controls.update();
    separateTeamLabels();
  }
  const submitted = performance.now();
  renderer.render(scene, camera);
  renderTiming.submitMs = performance.now() - submitted;
  updateReactions();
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
function visualVisibility(object) {
  if (!object?.visible || !camera || !renderer) return null;
  object.updateWorldMatrix(true, true);
  camera.updateWorldMatrix(true, false);
  const bounds = new THREE.Box3().setFromObject(object),
    points = [];
  for (const x of [bounds.min.x, bounds.max.x])
    for (const y of [bounds.min.y, bounds.max.y])
      for (const z of [bounds.min.z, bounds.max.z])
        points.push(new THREE.Vector3(x, y, z).project(camera));
  const ray = new THREE.Raycaster();
  let visibleSamples = 0,
    onScreenSamples = 0;
  for (const target of object.userData.visibilityTargets ?? []) {
    const point = target.getWorldPosition(new THREE.Vector3()).project(camera);
    if (Math.abs(point.x) > 1 || Math.abs(point.y) > 1 || Math.abs(point.z) > 1)
      continue;
    onScreenSamples++;
    ray.setFromCamera(new THREE.Vector2(point.x, point.y), camera);
    const hit = ray.intersectObjects(scene.children, true).find((h) => {
      let p = h.object;
      while (p) {
        if (!p.visible) return false;
        p = p.parent;
      }
      return true;
    });
    let p = hit?.object;
    while (p && p !== object) p = p.parent;
    if (p === object) visibleSamples++;
  }
  return {
    visibleSamples,
    onScreenSamples,
    widthPx:
      ((Math.max(...points.map((p) => p.x)) -
        Math.min(...points.map((p) => p.x))) *
        innerWidth) /
      2,
    heightPx:
      ((Math.max(...points.map((p) => p.y)) -
        Math.min(...points.map((p) => p.y))) *
        innerHeight) /
      2,
  };
}
function clubRoofClearance() {
  if (!cart) return null;
  cart.updateWorldMatrix(true, true);
  // Transform each real shaft/head bounding box into cart coordinates, including sway.
  const inverse = cart.matrixWorld.clone().invert();
  let top = -Infinity;
  for (const c of clubs)
    for (const node of c.g.children) {
      if (node === gooseCover) continue;
      if (!node.geometry) continue;
      node.geometry.computeBoundingBox();
      const box = node.geometry.boundingBox;
      const matrix = new THREE.Matrix4().multiplyMatrices(
        inverse,
        node.matrixWorld,
      );
      for (const x of [box.min.x, box.max.x])
        for (const y of [box.min.y, box.max.y])
          for (const z of [box.min.z, box.max.z])
            top = Math.max(
              top,
              new THREE.Vector3(x, y, z).applyMatrix4(matrix).y,
            );
    }
  const roofBox = new THREE.Box3(
    new THREE.Vector3(-3.3, 5.825, -2.4),
    new THREE.Vector3(3.3, 6.175, 2.4),
  );
  let coverIntersectsRoof = false;
  if (gooseCover?.visible)
    gooseCover.traverse((node) => {
      if (!node.geometry) return;
      node.geometry.computeBoundingBox();
      const local = node.geometry.boundingBox,
        box = new THREE.Box3();
      const m = new THREE.Matrix4().multiplyMatrices(inverse, node.matrixWorld);
      for (const x of [local.min.x, local.max.x])
        for (const y of [local.min.y, local.max.y])
          for (const z of [local.min.z, local.max.z])
            box.expandByPoint(new THREE.Vector3(x, y, z).applyMatrix4(m));
      if (box.intersectsBox(roofBox)) coverIntersectsRoof = true;
    });
  return {
    highestClub: top,
    roofUnderside: 5.825,
    clearance: 5.825 - top,
    coverIntersectsRoof,
  };
}
// Read-only diagnostic snapshot used by the small browser acceptance walkthrough.
window.cartView = (options = {}) => ({
  connected,
  cartArtifactsVisible:[...cartVisuals.values()].some(v=>v.cart.visible||v.gooseModel.visible||v.bags.some(b=>b.parent===scene&&b.visible)),
  cranePresentation: craneView ? {
    camera: {position:camera.position.toArray(),target:controls.target.toArray(),zoom:camera.zoom},
    outlines:[...craneView.cargo.values()].filter(g=>g.userData.availability?.outline.visible).length,
    steady:craneView.steadyOutline,contrast:craneView.highContrast,
    mechanism:{lockAngle:craneView.lockAngle,drumAngle:craneView.drumAngle,dust:craneView.dust.length},
    meters:[...craneView.cargo.values()].filter(g=>g.userData.stability?.meter.visible).length
  } : null,
  audio: soundEffects.diagnostics(),
  music: music.diagnostics(),
  reducedMotion: reduced,
  renderPerformance: {
    ...renderTiming,
    ...renderQuality.settings(),
    shadowFilter: renderer?.shadowMap.type === THREE.BasicShadowMap ? "basic" : "pcf-soft",
    shadowsEnabled: !!renderer?.shadowMap.enabled && !!sun?.castShadow,
    pixelRatio: renderer?.getPixelRatio() ?? null,
    drawingBuffer: renderer ? [renderer.domElement.width, renderer.domElement.height] : null,
    averageFrameMs: renderTiming.frames ? renderTiming.elapsedMs / renderTiming.frames : null,
    drawCalls: renderer?.info.render.calls ?? null,
    triangles: renderer?.info.render.triangles ?? null,
    geometries: renderer?.info.memory.geometries ?? null,
    staticDeckMeshes: courseGroup?.children.filter(o => o.isInstancedMesh && o.userData.platformLayer).length ?? 0,
  },
  deckGeometry: options.visuals ? deckGeometry() : null,
  carts: [...cartVisuals.values()].filter(v => v.cart.visible).map(v => ({
    id: v.id, rendered: { ...v.display }, bagCount: v.bags.length, clubCount: v.clubs.length,
    roofColor: v.cart.userData.roof.material.color.getHexString(), labelVisible: v.label.visible,
    labelBounds: labelBounds(v), labelLift: v.label.position.y - 9,
    bagsDetached: v.bags.every(b => b.parent === scene),
    bagPositions: v.bags.map(b => b.position.toArray()),
    bagRotations: v.bags.map(b => b.rotation.toArray().slice(0, 3)),
    clubRotations: v.clubs.map(c => c.g.rotation.toArray().slice(0, 3)),
    gooseCoverVisible: v.gooseCover.visible,
    logoVisible: !!((v.logo?.parent === v.cart && v.logo?.material.map) || (roofLogo?.parent === v.cart && roofLogo?.material.map)),
    position: v.cart.position.toArray(),
    screen: (() => { const p = new THREE.Vector3(v.display.x, 6.5, v.display.z).project(camera); return { x: (p.x * .5 + .5) * innerWidth, y: (-p.y * .5 + .5) * innerHeight }; })(),
  })),
  logoLoaded: !!roofLogo?.material.map,
  logoVisible: !!roofLogo?.visible && !!roofLogo?.material.map,
  state,
  rendered: display,
  hazardCounts: courseGroup
    ? courseGroup.children.reduce((counts, o) => {
        const kind = o.userData.hazard;
        if (kind) counts[kind] = (counts[kind] ?? 0) + 1;
        return counts;
      }, {})
    : {},
  bagCount: bags.length,
  bagsDetached: bags.every((b) => b.parent === scene),
  bagPositions: bags.map((b) => b.position.toArray()),
  gooseVisible: !!gooseModel?.visible,
  goosePosition: gooseModel?.position.toArray(),
  gooseCoverVisible: !!gooseCover?.visible,
  gooseVisibility: options.visuals ? visualVisibility(gooseModel) : null,
  gooseCoverVisibility: options.visuals ? visualVisibility(gooseCover) : null,
  clubRoof: options.visuals ? clubRoofClearance() : null,
  cartScreen: camera
    ? (() => {
        const p = new THREE.Vector3(display.x, 6.5, display.z).project(camera);
        return {
          x: (p.x * 0.5 + 0.5) * innerWidth,
          y: (-p.y * 0.5 + 0.5) * innerHeight,
        };
      })()
    : null,
  rechargeTilt: cart?.rotation.z,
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
