import test from "node:test";
import assert from "node:assert/strict";
import {
  generateCourse,
  CART,
  blocked,
  intersects,
  footprintSupported,
  hasStraightDrive,
  pointInPolygon,
  polygonIntersectsRect,
  terrainAt,
} from "../src/course.mjs";
test("seeded hazard variety preserves a solid-free grass route and platform support", () => {
  let sandCount = 0;
  for (const seed of ["department", "alpha", "hazards"])
    for (let level = 1; level <= 15; level++) {
      const c = generateCourse(seed, level);
      assert.deepEqual(c, generateCourse(seed, level));
      if (c.obstacles.length >= 3)
        assert.deepEqual(
          new Set(c.obstacles.map((o) => o.kind)),
          new Set(["box", "bush", "hole"]),
        );
      for (let i = 0; i < c.route.length; i++) {
        const p = c.route[i],
          a = c.route[Math.max(0, i - 1)],
          b = c.route[Math.min(c.route.length - 1, i + 1)],
          pose = { ...p, heading: Math.atan2(b.z - a.z, b.x - a.x) };
        assert.ok(footprintSupported(c, pose));
        assert.equal(blocked(c, pose), false);
        assert.equal(terrainAt(c, pose).kind, "grass");
      }
      for (const s of c.surfaces) {
        sandCount++;
        assert.equal(s.points.length, 16);
        assert.ok(s.forwardMultiplier < s.reverseMultiplier);
      }
      if (level > 5) assert.equal(hasStraightDrive(c), false);
    }
  assert.ok(sandCount > 35);
});
test("circle marker collision is precise for rotated carts; rectangle legacy collision remains supported", () => {
  const circle = {
    kind: "hole",
    shape: "circle",
    radius: 2,
    x: 0,
    z: 0,
    length: 4,
    width: 4,
  };
  const c = { obstacles: [circle] };
  assert.equal(blocked(c, { x: 5.6, z: 0, heading: 0 }), false);
  assert.equal(blocked(c, { x: 5.4, z: 0, heading: 0 }), true);
  assert.equal(blocked(c, { x: 0, z: 5.6, heading: Math.PI / 2 }), false);
  assert.equal(blocked(c, { x: 0, z: 5.4, heading: Math.PI / 2 }), true);
  assert.equal(
    intersects(
      { x: 0, z: 0, heading: 0, ...CART },
      { x: 0, z: 0, length: 3, width: 3, heading: 0 },
    ),
    true,
  );
});
test("concave irregular sand boundaries and footprint grazing are handled without solid collision", () => {
  const points = [
    { x: 0, z: 0 },
    { x: 10, z: 0 },
    { x: 10, z: 3 },
    { x: 4, z: 3 },
    { x: 4, z: 10 },
    { x: 0, z: 10 },
  ];
  assert.equal(pointInPolygon(points, { x: 2, z: 8 }), true);
  assert.equal(pointInPolygon(points, { x: 8, z: 8 }), false);
  assert.equal(
    polygonIntersectsRect(points, {
      x: 8,
      z: 8,
      length: 2,
      width: 2,
      heading: 0,
    }),
    false,
  );
  assert.equal(
    polygonIntersectsRect(points, {
      x: 9,
      z: 4,
      length: 3,
      width: 3,
      heading: 0,
    }),
    true,
  );
  const c = {
    obstacles: [],
    surfaces: [
      {
        kind: "sand",
        x: 5,
        z: 5,
        rx: 5,
        rz: 5,
        points,
        forwardMultiplier: 0.25,
        reverseMultiplier: 0.5,
      },
    ],
  };
  assert.equal(blocked(c, { x: 2, z: 2, heading: 0 }), false);
  assert.equal(terrainAt(c, { x: 2, z: 2, heading: 0 }).kind, "sand");
  assert.equal(terrainAt(c, { x: 40, z: 40, heading: 0 }).kind, "grass");
});
