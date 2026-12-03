// Coordinates are game units: x forward at heading zero, z across the platform.
export const CART = Object.freeze({ length: 7, width: 4, wheelbase: 4.5 });
export function random(seed) {
  let a = 2166136261;
  for (const c of String(seed)) a = Math.imul(a ^ c.charCodeAt(0), 16777619);
  return () => {
    a += 0x6d2b79f5;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function corners(b) {
  const c = Math.cos(b.heading || 0),
    s = Math.sin(b.heading || 0);
  return [
    [-1, -1],
    [-1, 1],
    [1, 1],
    [1, -1],
  ].map(([x, z]) => ({
    x: b.x + ((x * b.length) / 2) * c - ((z * b.width) / 2) * s,
    z: b.z + ((x * b.length) / 2) * s + ((z * b.width) / 2) * c,
  }));
}
export function contains(b, p, margin = 0) {
  const c = Math.cos(b.heading || 0),
    s = Math.sin(b.heading || 0),
    x = p.x - b.x,
    z = p.z - b.z;
  return (
    Math.abs(x * c + z * s) <= b.length / 2 + margin &&
    Math.abs(-x * s + z * c) <= b.width / 2 + margin
  );
}
export function intersects(a, b) {
  const aa = corners(a),
    bb = corners(b);
  for (const angle of [
    a.heading || 0,
    (a.heading || 0) + Math.PI / 2,
    b.heading || 0,
    (b.heading || 0) + Math.PI / 2,
  ]) {
    const axis = { x: Math.cos(angle), z: Math.sin(angle) };
    const pa = aa.map((p) => p.x * axis.x + p.z * axis.z),
      pb = bb.map((p) => p.x * axis.x + p.z * axis.z);
    if (
      Math.max(...pa) <= Math.min(...pb) ||
      Math.max(...pb) <= Math.min(...pa)
    )
      return false;
  }
  return true;
}
export const supported = (course, p) =>
  course.platforms.some((b) => contains(b, p));
export const footprintSupported = (course, p) =>
  corners({ ...p, ...CART }).every((c) => supported(course, c));
export const blocked = (course, p) =>
  course.obstacles.some((o) => intersects({ ...p, ...CART }, o));
export function generateCourse(seed, level) {
  const rng = random(`${seed}:v1:${level}`),
    type = (level - 1) % 3;
  const length = [120, 160, 210][type] + Math.floor(rng() * 15),
    amplitude = [6, 17, 10][type],
    halfWidth = [18, 15, 19][type] - Math.min(2, Math.floor(level / 8));
  const points = [];
  for (let x = -12; x <= length + 12; x += 4)
    points.push({
      x,
      z:
        amplitude *
        Math.sin((Math.max(0, x) / length) * Math.PI * 2) *
        (type === 2 ? Math.sin((Math.max(0, x) / length) * Math.PI) : 1),
    });
  const platforms = [];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1],
      b = points[i];
    platforms.push({
      x: (a.x + b.x) / 2,
      z: (a.z + b.z) / 2,
      length: Math.hypot(b.x - a.x, b.z - a.z) + 1.5,
      width: halfWidth * 2,
      heading: Math.atan2(b.z - a.z, b.x - a.x),
    });
  }
  const obstacles = [];
  // Protected route: 9-unit half-width, then obstacle decorations on alternating sides.
  for (let i = 6; i < points.length - 5; i += 4) {
    const p = points[i],
      side = rng() < 0.5 ? -1 : 1;
    obstacles.push({
      x: p.x,
      z: p.z + side * (12 + rng() * (halfWidth - 14)),
      length: 3 + rng() * 2,
      width: 3 + rng() * 2,
      heading: 0,
    });
  }
  const finishZ =
    amplitude * Math.sin(Math.PI * 2) * (type === 2 ? Math.sin(Math.PI) : 1);
  const course = {
    seed,
    level,
    generator: "protected-templates-v1",
    template: ["slalom", "winding", "long-course"][type],
    dark: level % 4 === 0,
    platforms,
    obstacles,
    route: points.filter((p) => p.x >= 0 && p.x <= length),
    spawn: { x: 0, z: 0, heading: Math.atan2(points[4].z - points[3].z, 4) },
    finish: { x: length - 6, z: finishZ, width: 18, heading: 0 },
    length,
  };
  // Deterministic bounded validation, using the same footprint/collision rules as play.
  const valid = course.route.every((p, i, arr) => {
    const q = arr[Math.min(i + 1, arr.length - 1)],
      r = arr[Math.max(0, i - 1)];
    const pose = { ...p, heading: Math.atan2(q.z - r.z, q.x - r.x) };
    return footprintSupported(course, pose) && !blocked(course, pose);
  });
  if (!valid) {
    course.fallback = true;
    course.platforms = [
      { x: length / 2, z: 0, length: length + 32, width: 36, heading: 0 },
    ];
    course.obstacles = [];
    course.spawn = { x: 0, z: 0, heading: 0 };
    course.route = Array.from({ length: Math.ceil(length / 4) }, (_, i) => ({
      x: i * 4,
      z: 0,
    }));
    course.finish.z = 0;
  }
  return course;
}
export function crossedFinish(course, a, b) {
  const f = course.finish,
    c = Math.cos(f.heading),
    s = Math.sin(f.heading);
  const ax = (a.x - f.x) * c + (a.z - f.z) * s,
    bx = (b.x - f.x) * c + (b.z - f.z) * s;
  if (ax >= 0 || bx < 0 || bx === ax) return false;
  const t = -ax / (bx - ax),
    p = {
      x: a.x + (b.x - a.x) * t,
      z: a.z + (b.z - a.z) * t,
      heading: a.heading + (b.heading - a.heading) * t,
    };
  return (
    Math.abs(-(p.x - f.x) * s + (p.z - f.z) * c) <= f.width / 2 &&
    footprintSupported(course, p) &&
    footprintSupported(course, b)
  );
}
