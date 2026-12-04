import test from "node:test";
import assert from "node:assert/strict";
import { reactionAnimation, REACTION_LIFETIME_MS } from "../src/reactions.mjs";
test("reaction grows, rises and fades over its authoritative four-second lifetime", () => {
  const start = reactionAnimation("test-emoji", 0),
    middle = reactionAnimation("test-emoji", 2000),
    end = reactionAnimation("test-emoji", REACTION_LIFETIME_MS);
  assert.equal(start.scale, 1);
  assert.equal(start.opacity, 1);
  assert.equal(start.rise, 0);
  assert.ok(middle.scale > start.scale && middle.scale < 1.3);
  assert.ok(middle.rise > start.rise);
  assert.ok(middle.opacity < start.opacity);
  assert.equal(middle.offsetX, start.offsetX);
  assert.equal(end.expired, true);
  assert.equal(end.opacity, 0);
  assert.deepEqual(reactionAnimation("test-emoji", -200), start);
});
test("reduced motion preserves visibility/expiry without spatial animation or growth", () => {
  const r = reactionAnimation("reaction", 2000, true);
  assert.equal(r.rise, 0);
  assert.equal(r.scale, 1);
  assert.equal(r.offsetX, 0);
  assert.equal(r.opacity, 0.5);
  assert.equal(reactionAnimation("reaction", 4001, true).expired, true);
});
