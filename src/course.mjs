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
  if (b.shape === "circle") {
    // Match the renderer's regular polygon exactly, including its flat edges.
    const step = (2 * Math.PI) / b.segments,
      x = p.x - b.x,
      z = p.z - b.z,
      angle = Math.atan2(z, x),
      delta = angle - (Math.floor(angle / step) + 0.5) * step;
    return (
      Math.hypot(x, z) * Math.cos(delta) <=
      b.radius * Math.cos(step / 2) + margin
    );
  }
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

// Additive repair for saved layouts as well as new courses: retain the route,
// obstacles and identity, and replace only the short sections at the spawn pad.
export function installCircularStart(course) {
  if (course.startPadVersion === 1) return false;
  const spawn = course.spawn;
  const entrance = course.platforms.filter(
    (p) => !p.shape && p.x <= spawn.x + 6,
  );
  const first = entrance[0] ?? course.platforms[0];
  const radius = Math.max(
    CART.length * 2,
    ...entrance.flatMap((p) => corners(p)).map((p) =>
      Math.hypot(p.x - spawn.x, p.z - spawn.z),
    ),
    ...corners(first).map((p) =>
      Math.hypot(Math.min(6, p.x - spawn.x), p.z - spawn.z),
    ),
  ) + 1;
  course.platforms = [
    { shape: "circle", x: spawn.x, z: spawn.z, radius, segments: 64 },
    ...course.platforms.filter((p) => !entrance.includes(p)),
  ];
  course.startPadVersion = 1;
  return true;
}
export function generateCourse(seed, level) {
  const rng = random(`${seed}:v2:${level}`),
    type = (level - 1) % 3;
  const length = [120, 160, 210][type] + Math.floor(rng() * 15),
    amplitude = [6, 17, 10][type],
    halfWidth = [20, 20, 22][type] - Math.min(2, Math.floor(level / 8));
  const mirror = rng() < 0.5 ? -1 : 1;
  const centerAt = (x) =>
    mirror *
    amplitude *
    Math.sin((Math.max(0, x) / length) * Math.PI * 2) *
    (type === 2 ? Math.sin((Math.max(0, x) / length) * Math.PI) : 1);
  const weave = mirror * (9.5 + rng() * 1.5);
  const routeAt = (x) => {
    const u = Math.max(0, Math.min(1, x / length));
    return (
      centerAt(x) + weave * Math.sin(2 * Math.PI * u) * Math.sin(Math.PI * u)
    );
  };
  const points = [];
  for (let x = -12; x <= length + 12; x += 4)
    points.push({ x, z: centerAt(x) });
  // Dense protected poses reserve 1.5 cart footprints along a gentle steering route.
  const protectedRoute = Array.from(
    { length: Math.ceil(length) + 1 },
    (_, x) => ({
      x,
      z: routeAt(x),
      heading: Math.atan2(routeAt(x + 0.1) - routeAt(x - 0.1), 0.2),
      length: CART.length * 1.5,
      width: CART.width * 1.5,
    }),
  );
  const platforms = [];
  const segmentHeading = (i) =>
    Math.atan2(points[i + 1].z - points[i].z, points[i + 1].x - points[i].x);
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1],
      b = points[i];
    const heading = segmentHeading(i - 1);
    const turn = Math.max(
      Math.abs(heading - segmentHeading(Math.max(0, i - 2))),
      Math.abs(heading - segmentHeading(Math.min(points.length - 2, i))),
    );
    // Wide decks need enough longitudinal overlap to cover the outside of a bend.
    // Use the same overlapping sections for rendering and collision support.
    const overlap = 1.5 + 2 * halfWidth * Math.tan(turn / 2);
    platforms.push({
      x: (a.x + b.x) / 2,
      z: (a.z + b.z) / 2,
      length: Math.hypot(b.x - a.x, b.z - a.z) + overlap,
      width: halfWidth * 2,
      heading,
    });
  }
  const obstacles = [],
    minGap = CART.length * 1.5;
  const gap = (a, b) =>
    Math.hypot(
      Math.max(0, Math.abs(a.x - b.x) - (a.length + b.length) / 2),
      Math.max(0, Math.abs(a.z - b.z) - (a.width + b.width) / 2),
    );
  function place(x, offset) {
    const candidate = {
      x,
      z: centerAt(x) + offset,
      length: 3 + rng() * 2,
      width: 3 + rng() * 2,
      heading: 0,
    };
    if (
      !corners(candidate).every((p) => platforms.some((b) => contains(b, p))) ||
      protectedRoute.some((pose) => intersects(pose, candidate)) ||
      obstacles.some((other) => gap(other, candidate) < minGap)
    )
      return;
    obstacles.push(candidate);
  }
  // Later levels must interrupt the direct spawn-to-finish lane, without
  // obstructing the protected weaving route. Prioritize this before other props.
  if (level > 5)
    for (let i = 0; i < 24 && !obstacles.length; i++) {
      const x = length * (0.2 + rng() * 0.18);
      place(x, -centerAt(x));
    }
  // Try center obstacles first where the protected route gently bends around them.
  for (const section of [0.23, 0.65]) {
    const before = obstacles.length;
    for (let i = 0; i < 12 && obstacles.length === before; i++)
      place(length * (section + rng() * 0.12), 0);
  }
  const target = Math.min(12, Math.floor(length / 20));
  for (let i = 0; i < 120 && obstacles.length < target; i++)
    place(24 + rng() * (length - 48), (rng() * 2 - 1) * (halfWidth - 3));
  const finishZ =
    amplitude * Math.sin(Math.PI * 2) * (type === 2 ? Math.sin(Math.PI) : 1);
  const course = {
    seed,
    level,
    generator: "protected-templates-v2",
    clearance: { cartScale: 1.5, minimumObstacleGap: minGap },
    template: ["slalom", "winding", "long-course"][type],
    dark: level % 4 === 0,
    platforms,
    obstacles,
    route: points
      .filter((p) => p.x >= 0 && p.x <= length)
      .map((p) => ({ x: p.x, z: routeAt(p.x) })),
    spawn: {
      x: 0,
      z: 0,
      heading: Math.atan2(routeAt(0.1) - routeAt(-0.1), 0.2),
    },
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
  if (
    !valid ||
    !protectedRoute.every((pose) =>
      corners(pose).every((p) => supported(course, p)),
    ) ||
    (level > 5 && hasStraightDrive(course))
  ) {
    course.fallback = true;
    course.platforms = [
      { x: length / 2, z: 0, length: length + 32, width: 36, heading: 0 },
    ];
    course.obstacles =
      level > 5
        ? [{ x: length * 0.25, z: 0, length: 3, width: 3, heading: 0 }]
        : [];
    course.spawn = { x: 0, z: 0, heading: 0 };
    course.route = Array.from({ length: Math.ceil(length / 4) }, (_, i) => ({
      x: i * 4,
      z:
        level > 5
          ? 12 *
            Math.sin((2 * Math.PI * i * 4) / length) *
            Math.sin((Math.PI * i * 4) / length)
          : 0,
    }));
    course.finish.z = 0;
  }
  installCircularStart(course);
  return course;
}
// Validate the actual cart footprint along a straight drive toward the finish.
export function hasStraightDrive(course) {
  const a = course.spawn,
    b = course.finish;
  const distance = Math.hypot(b.x - a.x, b.z - a.z);
  const heading = Math.atan2(b.z - a.z, b.x - a.x);
  for (let d = 0; d <= distance; d += 0.25) {
    const pose = {
      x: a.x + Math.cos(heading) * d,
      z: a.z + Math.sin(heading) * d,
      heading,
    };
    if (!footprintSupported(course, pose) || blocked(course, pose))
      return false;
  }
  return true;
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
