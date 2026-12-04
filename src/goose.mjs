export const gooseBand = (level) =>
  Math.floor((Math.max(1, level) - 1) / 10) * 10 + 1;
export const GOOSE_TIMING = Object.freeze({ walkMs: 4500, boardMs: 2000 });
import { CART, blocked, footprintSupported, crossedFinish } from "./course.mjs";
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
// Bounded hybrid A*: the same bicycle arcs, footprint and solid obstacles as play.
// Yield regularly so planning never monopolizes the Node event loop.
export function* gooseRoute(course, start) {
  const heap = [],
    best = new Map();
  const score = (p) =>
    Math.hypot(course.finish.x + 4 - p.x, course.finish.z - p.z);
  const key = (p) =>
    `${Math.round(p.x / 1.5)},${Math.round(p.z / 1.5)},${Math.round(wrap(p.heading) / (Math.PI / 24))}`;
  const push = (n) => {
    heap.push(n);
    let i = heap.length - 1;
    while (i) {
      const j = (i - 1) >> 1;
      if (heap[j].f <= n.f) break;
      heap[i] = heap[j];
      i = j;
    }
    heap[i] = n;
  };
  const pop = () => {
    const top = heap[0],
      n = heap.pop();
    if (heap.length) {
      let i = 0;
      while (i * 2 + 1 < heap.length) {
        let j = i * 2 + 1;
        if (j + 1 < heap.length && heap[j + 1].f < heap[j].f) j++;
        if (heap[j].f >= n.f) break;
        heap[i] = heap[j];
        i = j;
      }
      heap[i] = n;
    }
    return top;
  };
  const root = {
    p: { ...start },
    g: 0,
    f: score(start),
    parent: null,
    arc: [],
  };
  push(root);
  best.set(key(start), 0);
  for (let count = 0; heap.length && count < 60000; count++) {
    if (count % 20 === 0) yield null;
    const node = pop();
    if (node.g > (best.get(key(node.p)) ?? Infinity) + 1e-7) continue;
    for (const sign of [1, -1])
      for (const steering of [0, -30, 30]) {
        let p = { ...node.p },
          arc = [],
          done = false;
        for (let i = 0; i < 8; i++) {
          const d = sign * 0.5,
            dh = (d / CART.wheelbase) * Math.tan((steering * Math.PI) / 180);
          const next = {
            x: p.x + d * Math.cos(p.heading + dh / 2),
            z: p.z + d * Math.sin(p.heading + dh / 2),
            heading: p.heading + dh,
            steering,
            travel: d,
          };
          if (!footprintSupported(course, next) || blocked(course, next)) {
            arc = [];
            break;
          }
          arc.push(next);
          if (crossedFinish(course, p, next)) {
            done = true;
            break;
          }
          p = next;
        }
        if (!arc.length) continue;
        const child = {
          p: arc.at(-1),
          g: node.g + arc.length * 0.5 * (sign < 0 ? 1.25 : 1),
          parent: node,
          arc,
        };
        if (done) {
          const parts = [];
          for (let n = child; n.parent; n = n.parent) parts.push(n.arc);
          return parts.reverse().flat();
        }
        const k = key(child.p);
        if (best.size >= 60000 && !best.has(k)) continue;
        if (child.g >= (best.get(k) ?? Infinity)) continue;
        best.set(k, child.g);
        child.f = child.g + score(child.p);
        push(child);
      }
  }
  return [];
}
