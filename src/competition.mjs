import { randomUUID } from 'node:crypto';
import { CART, corners, intersects, blocked, supported, footprintSupported, crossedFinish, terrainAt, random } from './course.mjs';
import { gooseBand, gooseRoute, GOOSE_TIMING } from './goose.mjs';
import { ApiError, batteryCapacity, BATTERY } from './game.mjs';

const TEAMS = ['red', 'blue'];
const DEFAULT_RULES = Object.freeze({ rounds: 5, roundMinutes: 8, moveDistance: 5, steering: 10, moveLocked: false, steeringLocked: false, gooseEnabled: false, settingsRevision: 1 });
const fail = (error, message) => { throw new ApiError(409, error, message); };
const battery = (round) => ({ remainingMs: batteryCapacity(round), started: false });
const pose = (cart) => ({ ...cart, ...CART });
const ordered = (carts) => [...carts].sort((a, b) => a.id.localeCompare(b.id));
const smooth = (t) => { const u = Math.max(0, Math.min(1, t)); return u * u * (3 - 2 * u); };
const LIVE = new Set(['COUNTDOWN', 'RACING', 'ROUND_RESULT', 'INTERMISSION', 'PAUSED']);

// Separate competitive profile: two equal spawn routes merge into one shared neck,
// with room to pass on both sides. All render geometry is collision geometry.
export function generateCompetitiveCourse(seed, round = 1) {
  const rng = random(`${seed}:competitive-v2:${round}`);
  const progression = Math.min(6, Math.max(0, round - 1));
  // A seeded rotation guarantees different silhouettes in consecutive rounds,
  // including rounds three and five, rather than tiny changes to one template.
  const profiles = ['sweeping-arc', 's-bends', 'dogleg', 'double-bends', 'chicane'];
  const profile = (Math.floor(random(`${seed}:profiles`)() * profiles.length) + round - 1) % profiles.length;
  for (let attempt = 0; attempt < 4; attempt++) {
    const length = 174 + progression * 14 + Math.floor(rng() * 16);
    const amplitude = attempt === 3 ? 0 : (18 + progression * 2 + rng() * 4) * (1 - attempt * .2);
    const mirror = rng() < .5 ? -1 : 1;
    const center = (x) => {
      const t = smooth((x - 30) / (length - 60));
      const shapes = [Math.sin(Math.PI * t), Math.sin(2 * Math.PI * t),
        smooth(t / .35) - smooth((t - .65) / .35),
        Math.sin(3 * Math.PI * t), Math.sin(2 * Math.PI * t) + .3 * Math.sin(4 * Math.PI * t)];
      return mirror * amplitude * (profile === 3 ? .55 : 1) * shapes[profile];
    };
    const bridges = progression < 2 ? [.5] : progression < 6 ? [.32, .68] : [.25, .5, .75];
    const width = (x) => bridges.some(t => Math.abs(x / length - t) < .035) ? 14 : 34;
    const platforms = [];
    for (let x = -12; x < length + 12; x += 2) {
      const z = center(x), nextZ = center(x + 2);
      platforms.push({ x: x + 1, z: (z + nextZ) / 2, length: 3.5, width: width(x), heading: Math.atan2(nextZ - z, 2) });
    }
    platforms.push({ x: 0, z: 0, length: 28, width: 34, heading: 0 }, { x: length - 3, z: 0, length: 30, width: 34, heading: 0 });
    const finish = { x: length - 6, z: 0, width: 28, heading: 0 };
    const spawnSide = round % 2 ? 1 : -1;
    const spawns = { red: { x: 0, z: -5 * spawnSide, heading: 0 }, blue: { x: 0, z: 5 * spawnSide, heading: 0 } };
    const route = Array.from({ length: Math.ceil(length) + 1 }, (_, x) => ({ x, z: center(x) }));
    const course = { seed, level: round, generator: 'shared-competition-v2', template: profiles[profile], complexity: progression + 1, bridges: bridges.length, length, dark: round % 4 === 0, platforms, obstacles: [], surfaces: [], spawn: { x: 0, z: 0, heading: 0 }, spawns, finish, route, startPadVersion: 1, clearance: { cartScale: 1.5, minimumObstacleGap: 10.5 } };
    // Mixed hazards lie outside the validated central route. The neck itself stays
    // shared and unsegregated; the broader sections permit overtaking.
    const hazardCount = 4 + 2 * Math.floor(progression / 2);
    for (let i = 0; i < hazardCount; i++) {
      const fraction = .18 + .64 * i / (hazardCount - 1);
      if (bridges.some(t => Math.abs(t - fraction) < .065)) continue;
      const cx = length * fraction, heading = Math.atan2(center(cx + .1) - center(cx - .1), .2);
      const offset = (i % 2 ? -1 : 1) * (11 + rng());
      const x = cx - Math.sin(heading) * offset, z = center(cx) + Math.cos(heading) * offset;
      const o = { x, z, length: 3.5, width: 3.5, heading, kind: ['box', 'bush', 'hole'][course.obstacles.length % 3] };
      if (o.kind === 'hole') Object.assign(o, { shape: 'circle', radius: 1.75, segments: 64, greenRadius: 2.5 });
      course.obstacles.push(o);
    }
    if (attempt !== 3) {
      const x = length * .72, z = center(x) - 10;
      course.surfaces.push({ kind: 'sand', x, z, rx: 5, rz: 3, points: Array.from({ length: 12 }, (_, i) => { const a = i * Math.PI / 6, r = .8 + rng() * .2; return { x: x + 5 * r * Math.cos(a), z: z + 3 * r * Math.sin(a) }; }), forwardMultiplier: .25, reverseMultiplier: .5 });
    }
    // A finite, mirrored set of legal alternative placements; never ghost or shove.
    course.respawns = Object.fromEntries(TEAMS.map((team) => [team, [spawns[team], { ...spawns[team], x: -8 }, { ...spawns[team], z: -spawns[team].z }, { ...spawns[team], x: -8, z: -spawns[team].z }]]));
    if (validateCompetitiveCourse(course)) { if (attempt === 3) course.fallback = true; return course; }
  }
  throw new Error('Competitive fallback route failed validation');
}

export function validateCompetitiveCourse(course) {
  if (intersects(pose(course.spawns.red), pose(course.spawns.blue))) return false;
  for (const team of TEAMS) {
    const offset = course.spawns[team].z;
    let previous = null, previousHeading = 0;
    for (let x = 0; x <= course.finish.x + 4; x += .5) {
      const at = (v) => {
        const i = Math.max(0, Math.min(course.route.length - 1, Math.floor(v))), t = v - i;
        const p = course.route[i], q = course.route[Math.min(i + 1, course.route.length - 1)];
        return p.z + (q.z - p.z) * t + offset * (1 - smooth(v / 30));
      };
      const p = { x, z: at(x), heading: Math.atan2(at(x + .05) - at(x - .05), .1) };
      if (!footprintSupported(course, p) || blocked(course, p)) return false;
      if (previous) {
        const ds = Math.hypot(p.x - previous.x, p.z - previous.z);
        if (Math.abs(Math.atan(CART.wheelbase * (p.heading - previousHeading) / ds)) > Math.PI / 6 + .01) return false;
      }
      previous = p; previousHeading = p.heading;
    }
  }
  return true;
}

// SAT minimum translation, computed from both proposed poses. The response uses
// equal masses. Stable geometric tie breaks make entity iteration irrelevant.
export function contactTranslation(a, b) {
  const aa = corners(pose(a)), bb = corners(pose(b));
  let best = null;
  const axes = [a.heading, a.heading + Math.PI / 2, b.heading, b.heading + Math.PI / 2]
    .map((angle) => ((angle % Math.PI) + Math.PI) % Math.PI).sort((x, y) => x - y);
  for (const angle of axes) {
    let x = Math.cos(angle), z = Math.sin(angle);
    const ap = aa.map((p) => p.x * x + p.z * z), bp = bb.map((p) => p.x * x + p.z * z);
    const depth = Math.min(Math.max(...ap), Math.max(...bp)) - Math.max(Math.min(...ap), Math.min(...bp));
    if (depth <= 0) return null;
    if (!best || depth < best.depth - 1e-9) {
      if ((b.x - a.x) * x + (b.z - a.z) * z < 0) { x = -x; z = -z; }
      best = { x, z, depth };
    }
  }
  return best;
}

export class Competition {
  constructor({ saved = null, now = () => Date.now(), persist = () => {}, onEvent = () => {}, hasTeams = () => true, gooseAchievement = () => {} } = {}) {
    this.now = now; this.save = persist; this.onEvent = onEvent; this.hasTeams = hasTeams; this.awardGoose = gooseAchievement;
    this.events = []; this.sequence = 0; this.simTime = 0; this.checkpoint = 0; this.lastContact = -Infinity; this.queues = new Map(); this.instants = new Map(); this.active = new Map(); this.planners = new Map(); this.paths = new Map();
    this.world = saved ? structuredClone(saved) : { schemaVersion: 2, mode: 'vs', phase: 'LOBBY', phaseSince: this.now(), matchId: null, roundId: null, round: 0, rules: { ...DEFAULT_RULES }, scores: { red: 0, blue: 0 }, carts: [], course: null, remainingMs: 0, result: null, pauseAuthority: null, pauseReason: null };
    this.world.setupRules ??= { ...this.world.rules };
    this.world.rulesFrozen ??= LIVE.has(this.world.phase);
    if (!this.world.course) {
      this.world.course = generateCompetitiveCourse('lobby', 1);
      this.world.carts = TEAMS.map((team) => ({ id: team, teamId: team, team, cart: { ...this.world.course.spawns[team], steering: 0, wheelTravel: 0 }, phase: 'ACTIVE', phaseSince: this.now(), attemptId: randomUUID(), battery: battery(1), lights: false, falls: 0, roundFalls: 0, goose: { used: false, bandStart: 1, honks: 0, stage: 'idle' }, lastHornAt: null }));
    }
    if (saved) this.recover();
  }
  persist() { this.save(this.snapshot()); }
  snapshot() { return structuredClone(this.world); }
  event(type, cart = null, extra = {}) {
    const e = { type, id: randomUUID(), sequence: ++this.sequence, at: this.now(), matchId: this.world.matchId, roundId: this.world.roundId, cartId: cart?.id, attemptId: cart?.attemptId, ...extra };
    this.events.push(e); this.events = this.events.filter((v) => this.now() - v.at < 30000).slice(-128); this.onEvent(e); return e;
  }
  getCart(id) { const c = this.world.carts.find((v) => v.id === id); if (!c) fail('INVALID_CART', 'Choose an existing team cart.'); return c; }
  context(id) { const c = this.getCart(id); return { expectedMatchId: this.world.matchId, expectedRoundId: this.world.roundId, expectedCartId: c.id, expectedAttemptId: c.attemptId }; }
  configure(rules = {}) {
    if (LIVE.has(this.world.phase)) fail('RULES_FROZEN', 'End the match before changing its rules.');
    this.world.setupRules = this.validateRules({ ...this.world.setupRules, ...rules }); this.world.rules = { ...this.world.setupRules }; this.persist();
  }
  validateRules(rules) {
    if (!Number.isInteger(rules.rounds) || rules.rounds < 1 || rules.rounds > 20 || !Number.isFinite(rules.roundMinutes) || rules.roundMinutes < 2 || rules.roundMinutes > 20 || !Number.isFinite(rules.moveDistance) || rules.moveDistance < 1 || rules.moveDistance > 20 || !Number.isFinite(rules.steering) || rules.steering < 1 || rules.steering > 10 || typeof rules.gooseEnabled !== 'boolean' || typeof rules.moveLocked !== 'boolean' || typeof rules.steeringLocked !== 'boolean') throw new ApiError(400, 'INVALID_RULES', 'Use 1–20 rounds, 2–20 minutes, movement 1–20 and steering 1–10.');
    return structuredClone(rules);
  }
  start(rules = this.world.setupRules) {
    if (this.world.pauseAuthority === 'admin') fail('ADMIN_PAUSED', 'Only server admin can clear the server pause.');
    if (LIVE.has(this.world.phase)) fail('MATCH_ACTIVE', 'End the current match before starting another.');
    if (!this.hasTeams()) fail('EMPTY_TEAM', 'Both teams need an enrolled participant.');
    this.world.rules = this.validateRules({ ...DEFAULT_RULES, ...rules }); this.world.setupRules = { ...this.world.rules }; this.world.rulesFrozen = true; this.world.carts = []; this.world.matchId = randomUUID(); this.world.round = 0; this.world.scores = { red: 0, blue: 0 }; this.world.result = null; this.world.winner = null; this.world.aborted = false; this.world.pauseReason = null;
    this.newRound();
  }
  newRound() {
    this.cancelAll('round_changed'); this.world.round++; this.world.roundId = randomUUID();
    this.world.course = generateCompetitiveCourse(this.world.matchId, this.world.round);
    const oldCarts = this.world.carts;
    this.world.carts = TEAMS.map((team) => {
      const old = oldCarts.find((c) => c.id === team), bandStart = gooseBand(this.world.round);
      return { id: team, teamId: team, team, cart: { ...this.world.course.spawns[team], steering: 0, wheelTravel: 0 }, phase: 'ACTIVE', phaseSince: this.now(), attemptId: randomUUID(), battery: battery(this.world.round), lights: false, falls: old?.falls ?? 0, roundFalls: 0, goose: { used: old?.goose.bandStart === bandStart ? old.goose.used : false, bandStart, honks: 0, stage: 'idle' }, lastHornAt: null };
    });
    this.world.remainingMs = this.world.rules.roundMinutes * 60000; this.world.countdownRemainingMs = 3000; this.world.resultRemainingMs = 10000; this.world.result = null;
    this.setPhase('COUNTDOWN'); this.event('countdown', null, { count: 3 }); this.persist();
  }
  setPhase(phase) { this.world.phase = phase; this.world.phaseSince = this.now(); }
  pause(authority = 'host', reason = authority === 'admin' ? 'server_admin' : 'host') {
    if (this.world.phase === 'PAUSED') {
      if (authority === 'admin') { this.world.pauseAuthority = 'admin'; this.world.pauseReason = reason; this.persist(); }
      return;
    }
    if (!LIVE.has(this.world.phase)) {
      if (authority !== 'admin') fail('INVALID_PHASE', 'There is no active match to pause.');
    }
    this.world.pausedPhase = this.world.phase; this.cancelAll('paused', { rescues: false }); this.world.pauseAuthority = authority; this.world.pauseReason = reason; this.setPhase('PAUSED'); this.persist(); this.event('pause');
  }
  resume(authority = 'host') {
    if (this.world.phase !== 'PAUSED') fail('INVALID_PHASE', 'The match is not paused.');
    if (this.world.pauseAuthority === 'admin' && authority !== 'admin') fail('ADMIN_PAUSED', 'Only server admin can clear the server pause.');
    const phase = this.world.pausedPhase ?? 'RACING';
    if (['RACING', 'COUNTDOWN', 'INTERMISSION'].includes(phase) && !this.hasTeams()) fail('EMPTY_TEAM', 'Both teams need an enrolled participant before resuming.');
    this.world.pauseAuthority = null; this.world.pauseReason = null; this.setPhase(phase); delete this.world.pausedPhase; this.persist(); this.event('resume');
  }
  endRound() {
    const phase = this.world.phase === 'PAUSED' ? this.world.pausedPhase : this.world.phase;
    if (!['RACING', 'COUNTDOWN'].includes(phase)) fail('INVALID_PHASE', 'Only a live round can end as a draw.');
    const pause = this.world.phase === 'PAUSED' ? { authority: this.world.pauseAuthority, reason: this.world.pauseReason } : null;
    if (pause) { this.setPhase(phase); this.world.pauseAuthority = null; this.world.pauseReason = null; delete this.world.pausedPhase; }
    this.finishRound(null, 'host_ended');
    if (pause && (this.world.phase !== 'MATCH_RESULT' || pause.authority === 'admin')) this.pause(pause.authority, pause.reason);
  }
  endMatch() {
    const adminPause = this.world.pauseAuthority === 'admin';
    this.cancelAll('match_aborted'); this.world.rulesFrozen = false; this.world.aborted = true; this.world.winner = null; this.world.result = { winner: null, reason: 'aborted', scores: { ...this.world.scores } }; this.setPhase('LOBBY');
    if (adminPause) this.pause('admin', this.world.pauseReason); else { this.world.pauseAuthority = null; this.world.pauseReason = null; }
    this.persist(); this.event('matchAborted');
  }
  finishRound(winner, reason = 'finish') {
    if (this.world.phase !== 'RACING' && this.world.phase !== 'COUNTDOWN') return;
    this.cancelAll('round_result');
    if (winner) this.world.scores[winner]++;
    this.world.result = { roundId: this.world.roundId, round: this.world.round, winner, reason, scores: { ...this.world.scores } };
    if (this.world.round >= this.world.rules.rounds) {
      this.world.rulesFrozen = false; this.world.winner = this.world.scores.red === this.world.scores.blue ? null : this.world.scores.red > this.world.scores.blue ? 'red' : 'blue'; this.setPhase('MATCH_RESULT');
    } else { this.world.resultRemainingMs = 10000; this.setPhase('ROUND_RESULT'); }
    // Scores and committed phase are persisted together before publishing effects.
    this.persist(); this.event(winner ? 'win' : 'draw', winner ? this.getCart(winner) : null, { winner, result: this.world.result });
  }
  recover() {
    const w = this.world;
    const prior = w.phase === 'PAUSED' ? w.pausedPhase : w.phase;
    for (const c of ordered(w.carts)) {
      c.goose.stage = 'idle'; c.cart = { ...w.course.spawns[c.id], steering: 0, wheelTravel: 0 }; c.attemptId = randomUUID(); c.phase = 'ACTIVE'; c.phaseSince = this.now(); c.lastHornAt = null;
    }
    if (w.pauseAuthority !== 'admin' && (prior === 'MATCH_RESULT' || (w.result && w.round >= w.rules.rounds && ['ROUND_RESULT', 'INTERMISSION'].includes(prior)))) this.setPhase('MATCH_RESULT');
    else if (prior === 'LOBBY') { if (w.pauseAuthority !== 'admin') this.setPhase('LOBBY'); }
    else {
      if (prior === 'COUNTDOWN') w.countdownRemainingMs = 3000;
      w.pausedPhase = prior; w.pauseReason = w.pauseAuthority === 'admin' ? w.pauseReason : 'restart_recovery'; w.pauseAuthority = w.pauseAuthority === 'admin' ? 'admin' : 'recovery'; this.setPhase('PAUSED');
    }
    this.persist();
  }
  enqueue(id, p, { r = {}, owner = null, onOutcome = () => {} } = {}) {
    const c = this.getCart(id);
    if (this.world.phase !== 'RACING') fail('INVALID_PHASE', 'Driving is available only while racing.');
    if (c.phase !== 'ACTIVE') fail('CART_UNAVAILABLE', `The ${id} cart is ${c.phase.toLowerCase()}.`);
    if (c.goose.stage !== 'idle' && p.command !== 'stop') fail('GOOSE_ACTIVE', 'The goose is driving this cart; stop remains available.');
    const instant = ['honk', 'lights', 'stop'].includes(p.command), list = (instant ? this.instants : this.queues);
    const q = list.get(id) ?? [];
    if (!instant && q.length >= 5) throw new ApiError(429, 'QUEUE_BUSY', 'Five drive actions are pending for this cart.', { retryAfterMs: 250 });
    if (instant && q.length >= 100) throw new ApiError(429, 'QUEUE_BUSY', 'Instant command capacity reached.', { retryAfterMs: 250 });
    const action = { p: { ...p }, r, owner, onOutcome, attemptId: c.attemptId, matchId: this.world.matchId, roundId: this.world.roundId, remaining: p.distance ?? this.world.rules.moveDistance };
    q.push(action); list.set(id, q);
  }
  queueDepth(id) { return this.queues.get(id)?.length ?? 0; }
  checkAdmission(id, p) {
    const c = this.getCart(id);
    if (this.world.phase !== 'RACING') fail('INVALID_PHASE', 'Driving is available only while racing.');
    if (c.phase !== 'ACTIVE') fail('CART_UNAVAILABLE', `The ${id} cart is ${c.phase.toLowerCase()}.`);
    if (c.goose.stage !== 'idle' && p.command !== 'stop') fail('GOOSE_ACTIVE', 'The goose is driving this cart; stop remains available.');
    if (['honk', 'lights', 'stop'].includes(p.command) && (this.instants.get(id)?.length ?? 0) >= 100) throw new ApiError(429, 'QUEUE_BUSY', 'Instant command capacity reached.', { retryAfterMs: 250 });
    if (!['honk', 'lights', 'stop'].includes(p.command) && (this.queues.get(id)?.length ?? 0) >= 5) throw new ApiError(429, 'QUEUE_BUSY', 'Five drive actions are pending for this cart.', { retryAfterMs: 250 });
  }
  outcome(a, status, reason) { a.r.status = status; if (reason) a.r.reason = reason; a.onOutcome(status, reason, a.r); }
  cancelOwner(owner) { for (const lists of [this.queues, this.instants]) for (const [id, q] of lists) { for (const a of q) if (a.owner === owner) this.outcome(a, 'cancelled', 'membership_changed'); lists.set(id, q.filter((a) => a.owner !== owner)); } }
  cancelPending(reason = 'settings_changed') { for (const lists of [this.queues, this.instants]) { for (const q of lists.values()) for (const a of q) this.outcome(a, 'cancelled', reason); lists.clear(); } }
  cancelCart(id, reason, before = Infinity) {
    const a = this.active.get(id); if (a && (a.r.sequence ?? 0) < before) { this.outcome(a, 'cancelled', reason); this.active.delete(id); }
    for (const lists of [this.queues, this.instants]) { const q = lists.get(id) ?? []; for (const a of q) if ((a.r.sequence ?? 0) < before) this.outcome(a, 'cancelled', reason); lists.set(id, q.filter((a) => (a.r.sequence ?? 0) >= before)); }
  }
  cancelAll(reason, { rescues = true } = {}) { for (const c of this.world.carts) { this.cancelCart(c.id, reason); if (rescues) this.endGoose(c); } }
  stop(id) { const c = this.getCart(id); this.cancelCart(id, 'admin_stop'); this.endGoose(c); this.persist(); }
  forceGooseOff() { this.world.rules.gooseEnabled = false; for (const c of this.world.carts) { if (c.goose.stage !== 'idle') { this.cancelCart(c.id, 'goose_disabled'); this.endGoose(c); } } this.persist(); this.event('gooseDisabled'); }
  endGoose(c) { c.goose.stage = 'idle'; this.planners.delete(c.id); this.paths.delete(c.id); }
  summonGoose(c) {
    if (!this.world.rules.gooseEnabled || c.goose.used || c.phase !== 'ACTIVE' || this.world.phase !== 'RACING') return false;
    this.cancelCart(c.id, 'goose_rescue'); Object.assign(c.goose, { used: true, stage: 'walking', elapsedMs: 0, stallMs: 0, moved: false, drivingStarted: false, contacted: false, planningSteps: 0, rescueElapsedMs: 0, planningWaitMs: 0, progressDistance: 0 }); this.planners.set(c.id, gooseRoute(this.world.course, c.cart)); this.persist(); this.event('goose', c); return true;
  }
  stepGoose(c, ms) {
    const g = c.goose; if (g.stage === 'idle') return;
    g.elapsedMs += ms;
    g.rescueElapsedMs = (g.rescueElapsedMs ?? 0) + ms;
    // The visible approach/boarding sequence is intentional waiting. Once that
    // ends, initial planning gets at most five further simulation seconds.
    if (!g.drivingStarted && this.planners.has(c.id) && g.rescueElapsedMs >= GOOSE_TIMING.walkMs + GOOSE_TIMING.boardMs) {
      g.planningWaitMs = (g.planningWaitMs ?? 0) + ms;
      if (g.planningWaitMs >= 5000) { this.endGoose(c); this.persist(); this.event('gooseStalled', c); return; }
    }
    if (g.drivingStarted) {
      g.stallMs += ms;
      if (g.stallMs >= 5000) { this.endGoose(c); this.persist(); this.event('gooseStalled', c); return; }
    }
    const planner = this.planners.get(c.id);
    if (planner) {
      const result = planner.next(); g.planningSteps++;
      if (result.done || g.planningSteps >= 3500) {
        this.planners.delete(c.id);
        if (result.done && result.value.length) this.paths.set(c.id, result.value);
        else {
          // Only a genuine bounded search failure before driving can refund.
          // An opponent never enters planning geometry and can never force this path.
          this.endGoose(c); if (result.done && !g.moved && !g.drivingStarted && !g.contacted) { g.used = false; g.honks = 19; g.refundReason = 'unrouteable_before_drive'; this.event('gooseRefund', c); }
          this.persist(); return;
        }
      }
    }
    if (g.stage === 'walking' && g.elapsedMs >= GOOSE_TIMING.walkMs) { g.stage = 'boarding'; g.elapsedMs = 0; }
    if (g.stage === 'boarding' && !this.planners.has(c.id) && g.elapsedMs >= GOOSE_TIMING.boardMs) { g.stage = 'driving'; g.drivingStarted = true; g.elapsedMs = 0; }

  }
  executeInstant(c) {
    const list = this.instants.get(c.id) ?? []; this.instants.set(c.id, []);
    const pending = (a) => !['completed', 'cancelled', 'suppressed', 'blocked'].includes(a.r.status);
    const current = (a) => a.attemptId === c.attemptId && a.roundId === this.world.roundId && a.matchId === this.world.matchId;
    // Stop precedes all older unfinished work, including effects already pulled
    // from the instant queue for this tick. Later intentions remain independent.
    for (const stop of list.filter((a) => a.p.command === 'stop')) {
      if (!current(stop)) { this.outcome(stop, 'cancelled', 'context_changed'); continue; }
      const sequence = stop.r.sequence ?? Infinity;
      this.cancelCart(c.id, 'player_stop', sequence);
      for (const earlier of list) if (earlier !== stop && pending(earlier) && (earlier.r.sequence ?? 0) < sequence) this.outcome(earlier, 'cancelled', 'player_stop');
      this.endGoose(c); this.outcome(stop, 'completed'); this.persist();
    }
    for (const a of list) {
      if (!pending(a)) continue;
      if (!current(a)) { this.outcome(a, 'cancelled', 'context_changed'); continue; }
      if (a.p.command === 'lights') { c.lights = a.p.enabled ?? !c.lights; this.outcome(a, 'completed'); this.persist(); this.event('lights', c); }
      else if (a.p.command === 'honk') {
        if (c.lastHornAt !== null && this.simTime - c.lastHornAt < 1000) this.outcome(a, 'suppressed', 'shared_horn_cooldown');
        else { c.lastHornAt = this.simTime; if (this.world.rules.gooseEnabled && !c.goose.used) { c.goose.honks++; if (c.goose.honks >= 20) this.summonGoose(c); else this.persist(); } this.outcome(a, 'completed'); this.event('honk', c, { durationMs: a.p.durationMs ?? 300 }); }
      }
    }
  }
  prepare(c) {
    if (c.phase !== 'ACTIVE' || c.goose.stage !== 'idle' || this.active.has(c.id)) return;
    const q = this.queues.get(c.id) ?? [];
    while (q.length) {
      const a = q.shift();
      if (a.attemptId !== c.attemptId || a.roundId !== this.world.roundId || a.matchId !== this.world.matchId) { this.outcome(a, 'cancelled', 'context_changed'); continue; }
      if (a.p.command.startsWith('steer')) {
        c.cart.steering = a.p.command === 'steerCenter' ? 0 : Math.max(-30, Math.min(30, c.cart.steering + (a.p.command === 'steerLeft' ? -1 : 1) * (a.p.angleDeg ?? this.world.rules.steering))); this.outcome(a, 'completed');
      } else { this.active.set(c.id, a); break; }
    }
  }
  tryRespawn(c) {
    for (const p of this.world.course.respawns[c.id]) {
      if (!footprintSupported(this.world.course, p) || blocked(this.world.course, p) || this.world.carts.some((o) => o.id !== c.id && ['ACTIVE', 'RECHARGING'].includes(o.phase) && intersects(pose(p), pose(o.cart)))) continue;
      c.cart = { ...p, steering: 0, wheelTravel: 0 }; c.attemptId = randomUUID(); c.phase = 'ACTIVE'; c.phaseSince = this.now(); c.phaseElapsedMs = 0; this.endGoose(c); this.persist(); this.event('respawn', c); return true;
    }
    c.phase = 'RESPAWNING'; return false;
  }
  step(dt = 1 / 60) {
    if (!Number.isFinite(dt) || dt <= 0) return;
    const ms = Math.min(.25, dt) * 1000; if (this.world.phase === 'PAUSED') return;
    this.simTime += ms; this.checkpoint += ms;
    if (this.world.phase === 'COUNTDOWN') {
      const before = Math.ceil(this.world.countdownRemainingMs / 1000); this.world.countdownRemainingMs = Math.max(0, this.world.countdownRemainingMs - ms);
      const count = Math.ceil(this.world.countdownRemainingMs / 1000); if (count !== before && count > 0) this.event('countdown', null, { count });
      if (this.world.countdownRemainingMs <= 1e-7) { this.setPhase('RACING'); this.persist(); this.event('raceStart'); } return;
    }
    if (this.world.phase === 'ROUND_RESULT') {
      this.world.resultRemainingMs = Math.max(0, this.world.resultRemainingMs - ms);
      if (this.world.resultRemainingMs <= 1e-7) { if (this.hasTeams()) this.newRound(); else { this.setPhase('INTERMISSION'); this.persist(); } }
    } else if (this.world.phase === 'INTERMISSION') { if (this.hasTeams()) this.newRound(); }
    else if (this.world.phase === 'RACING') {
      const carts = ordered(this.world.carts);
      for (const c of carts) {
        c.speed = 0; this.executeInstant(c);
        if (c.phase === 'FALLING' || c.phase === 'RECHARGING') { c.phaseElapsedMs = (c.phaseElapsedMs ?? 0) + ms; if (c.phaseElapsedMs >= 2000) { if (c.phase === 'RECHARGING') { c.battery = battery(this.world.round); this.event('recharge', c); } c.phase = 'RESPAWNING'; } }
        if (c.phase === 'RESPAWNING') this.tryRespawn(c);
        this.stepGoose(c, ms); this.prepare(c);
        if (c.battery.started && c.goose.stage === 'idle' && ['ACTIVE', 'FALLING'].includes(c.phase)) {
          const before = c.battery.remainingMs; c.battery.remainingMs = Math.max(0, before - ms * (c.lights ? BATTERY.headlightRate : 1));
          if (before > 30000 && c.battery.remainingMs <= 30000) this.event('batteryLow', c);
          if (c.battery.remainingMs <= 0 && c.phase === 'ACTIVE') { this.cancelCart(c.id, 'recharging'); this.endGoose(c); c.phase = 'RECHARGING'; c.phaseElapsedMs = 0; c.phaseSince = this.now(); this.persist(); this.event('depleted', c); }
        }
      }
      const winners = new Set();
      // <= 0.1-unit intentions prevent tunneling at the maximum 20-unit/sec speed.
      const steps = Math.max(1, Math.ceil((ms / 1000) * 20 / .1)), sub = ms / steps / 1000;
      for (let i = 0; i < steps; i++) this.moveTogether(carts, sub, winners);
      this.world.remainingMs = Math.max(0, this.world.remainingMs - ms);
      if (winners.size) this.finishRound(winners.size === 1 ? [...winners][0] : null, winners.size === 1 ? 'finish' : 'same_tick_finish');
      else if (this.world.remainingMs <= 1e-7) this.finishRound(null, 'timeout');
    }
    if (this.checkpoint >= 5000) { this.checkpoint = 0; this.persist(); }
  }
  intended(c, dt) {
    const from = c.cart, a = this.active.get(c.id), path = this.paths.get(c.id);
    if (c.phase !== 'ACTIVE') return { ...from };
    let sign, steering, maxDistance;
    if (c.goose.stage === 'driving' && path?.length) {
      const waypoint = path[0];
      if (Math.hypot(waypoint.x - from.x, waypoint.z - from.z) > 2) {
        this.planners.set(c.id, gooseRoute(this.world.course, c.cart)); this.paths.delete(c.id); c.goose.stage = 'boarding'; c.goose.elapsedMs = GOOSE_TIMING.boardMs; c.goose.planningSteps = 0; return { ...from };
      }
      if (Math.hypot(waypoint.x - from.x, waypoint.z - from.z) < .13) path.shift();
      const target = path[0]; if (!target) { this.endGoose(c); this.persist(); return { ...from }; }
      // Use the planner's bicycle control, never teleport to stored waypoints.
      sign = target.travel < 0 ? -1 : 1; steering = target.steering; maxDistance = .1;
    } else if (c.goose.stage !== 'idle' || !a) return { ...from };
    else { sign = a.p.command === 'reverse' ? -1 : 1; steering = from.steering; maxDistance = a.remaining; }
    const surface = terrainAt(this.world.course, from), speed = (c.goose.stage === 'driving' ? 12 : 20) * (sign < 0 ? surface.reverseMultiplier : surface.forwardMultiplier), d = Math.min(.1, maxDistance, speed * dt), dh = sign * d / CART.wheelbase * Math.tan(steering * Math.PI / 180);
    return { ...from, x: from.x + sign * d * Math.cos(from.heading + dh / 2), z: from.z + sign * d * Math.sin(from.heading + dh / 2), heading: from.heading + dh, steering };
  }
  moveTogether(carts, dt, winners) {
    const physical = carts.filter((c) => ['ACTIVE', 'RECHARGING'].includes(c.phase));
    const before = new Map(physical.map((c) => [c.id, { ...c.cart }])), proposed = new Map(); const obstacleHits = new Set();
    for (const c of physical) { const p = this.intended(c, dt); if (blocked(this.world.course, p)) { proposed.set(c.id, { ...c.cart }); obstacleHits.add(c.id); } else proposed.set(c.id, p); }
    let contact = false;
    if (physical.length === 2) {
      const [a, b] = physical;
      for (let iter = 0; iter < 8; iter++) {
        const ap = proposed.get(a.id), bp = proposed.get(b.id), mtv = contactTranslation(ap, bp); if (!mtv) break;
        contact = true; if (a.goose.stage !== 'idle') a.goose.contacted = true; if (b.goose.stage !== 'idle') b.goose.contacted = true;
        const distance = mtv.depth + 1e-7;
        const shift = (p, sign, scale) => ({ ...p, x: p.x + sign * mtv.x * distance * scale, z: p.z + sign * mtv.z * distance * scale });
        const halfA = shift(ap, -1, .5), halfB = shift(bp, 1, .5), aBlocked = blocked(this.world.course, halfA), bBlocked = blocked(this.world.course, halfB);
        if (!aBlocked && !bBlocked) { proposed.set(a.id, halfA); proposed.set(b.id, halfB); }
        else if (aBlocked && !bBlocked && !blocked(this.world.course, shift(bp, 1, 1))) proposed.set(b.id, shift(bp, 1, 1));
        else if (bBlocked && !aBlocked && !blocked(this.world.course, shift(ap, -1, 1))) proposed.set(a.id, shift(ap, -1, 1));
        else { proposed.set(a.id, before.get(a.id)); proposed.set(b.id, before.get(b.id)); break; }
      }
      if (intersects(pose(proposed.get(a.id)), pose(proposed.get(b.id)))) { proposed.set(a.id, before.get(a.id)); proposed.set(b.id, before.get(b.id)); }
      if (contact && this.simTime - this.lastContact >= 250) { this.lastContact = this.simTime; this.event('contact', null, { carts: [a.id, b.id] }); }
    }
    for (const c of physical) {
      const previous = before.get(c.id), next = proposed.get(c.id), distance = Math.hypot(next.x - previous.x, next.z - previous.z), a = this.active.get(c.id);
      Object.assign(c.cart, next); c.speed = distance / dt;
      if (obstacleHits.has(c.id) && this.active.has(c.id)) this.event('contact', c, { kind: 'obstacle' });
      if (distance > 1e-8) {
        const first = !c.battery.started; c.battery.started = true;
        c.cart.wheelTravel = previous.wheelTravel + distance * ((a?.p.command === 'reverse' || (this.paths.get(c.id)?.[0]?.travel ?? 1) < 0) ? -1 : 1);
        if (c.goose.stage === 'driving') {
          c.goose.moved = true;
          c.goose.progressDistance = (c.goose.progressDistance ?? 0) + distance;
          // Penetration tolerances or resting contact jitter are not progress.
          if (c.goose.progressDistance >= .25) { c.goose.stallMs = 0; c.goose.progressDistance = 0; }
        }
        if (first) this.persist();
      }
      if (a) {
        a.r.actualDistance = (a.r.actualDistance ?? 0) + distance; a.remaining = Math.max(0, a.remaining - distance);
        if (obstacleHits.has(c.id) || (contact && distance < 1e-8)) { this.outcome(a, 'blocked', obstacleHits.has(c.id) ? 'obstacle' : 'cart_contact'); this.active.delete(c.id); }
        else if (a.remaining <= 1e-7) { this.outcome(a, 'completed'); this.active.delete(c.id); }
      }
      if (!supported(this.world.course, c.cart)) { c.falls++; c.roundFalls++; this.cancelCart(c.id, 'falling'); this.endGoose(c); c.phase = 'FALLING'; c.phaseSince = this.now(); c.phaseElapsedMs = 0; this.persist(); this.event('fall', c); }
      else if (['ACTIVE', 'RECHARGING'].includes(c.phase) && crossedFinish(this.world.course, previous, c.cart)) { winners.add(c.id); this.event('finish', c); if (c.goose.stage === 'driving') this.awardGoose(); }
    }
  }
  state() {
    return { ...this.snapshot(), serverTime: this.now(), events: this.events.filter((e) => this.now() - e.at < 30000), carts: this.world.carts.map((c) => ({ ...structuredClone(c), phaseSince: ['FALLING', 'RECHARGING'].includes(c.phase) ? this.now() - (c.phaseElapsedMs ?? 0) : c.phaseSince, queueDepth: this.queues.get(c.id)?.length ?? 0, activeCommandId: this.active.get(c.id)?.r.id ?? null, terrain: terrainAt(this.world.course, c.cart), goose: { ...c.goose, since: this.now() - (c.goose.elapsedMs ?? 0), bandEnd: c.goose.bandStart + 9, available: this.world.rules.gooseEnabled && !c.goose.used, requiredHonks: 20, disabledReason: this.world.rules.gooseEnabled ? null : 'VS goose saves are disabled' }, battery: { ...c.battery, capacityMs: batteryCapacity(this.world.round), remainingSeconds: Math.ceil(Math.max(0, c.battery.remainingMs / 1000 / (c.lights ? BATTERY.headlightRate : 1) - 1e-8)), running: c.battery.started && this.world.phase === 'RACING' && c.goose.stage === 'idle' && ['ACTIVE', 'FALLING'].includes(c.phase) } })) };
  }
}
