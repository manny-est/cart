import { randomUUID } from "node:crypto";
import { ApiError, displayName } from "./game.mjs";

export const MEMBER_TIMING = Object.freeze({
  heartbeatMs: 15000,
  connectedMs: 30000,
  hostGraceMs: 90000,
  integrationActivityMs: 90000,
});
const fail = (status, error, message) => {
  throw new ApiError(status, error, message);
};
const TEAMS = ["red", "blue"];
const setupPhases = new Set(["LOBBY", "ROUND_RESULT", "INTERMISSION", "MATCH_RESULT"]);

// Identity keys and session IDs enter here only after the caller authenticates them.
// Neither is exposed in the public roster. Authority belongs to a live session,
// not its display name, persistent team assignment, or integration identity.
export class CompetitionMembers {
  constructor({
    store,
    now = () => Date.now(),
    onChange = () => {},
    onCancel = () => {},
    context = () => ({ matchId: null, roundId: null }),
    phase = () => "LOBBY",
    setupPhase = phase,
    limit = 1000,
  } = {}) {
    this.store = store;
    this.now = now;
    this.onChange = onChange;
    this.onCancel = onCancel;
    this.getContext = context;
    this.getPhase = phase;
    this.getSetupPhase = setupPhase;
    this.limit = limit;
    const savedAssignments = store?.setting("competitionAssignments", []);
    this.history = new Map(
      (Array.isArray(savedAssignments) ? savedAssignments : []).filter(
        (entry) => Array.isArray(entry) && typeof entry[0] === "string" && TEAMS.includes(entry[1]),
      ),
    );
    this.members = new Map();
    this.sessions = new Map();
    this.active = false;
    this.generation = randomUUID();
    this.revision = 0;
    this.joinSequence = 0;
    this.nextTie = "red";
    this.hostSessionId = null;
    this.hostAbsentSince = null;
    this.idleSince = null;
  }
  changed() {
    this.revision++;
    this.onChange();
  }
  persist() {
    // Assignment history is bounded and carries no active enrollment/authority.
    while (this.history.size > this.limit) this.history.delete(this.history.keys().next().value);
    this.store?.saveSetting("competitionAssignments", [...this.history]);
  }
  enable(guests = []) {
    if (this.active) return this.state();
    this.active = true;
    this.generation = randomUUID();
    this.joinSequence = 0;
    this.nextTie = "red";
    this.hostSessionId = null;
    this.hostAbsentSince = null;
    this.idleSince = null;
    for (const guest of [...guests].sort((a, b) => (a.joinedSequence ?? Infinity) - (b.joinedSequence ?? Infinity) || (a.joinedAt ?? 0) - (b.joinedAt ?? 0) || String(a.sessionId).localeCompare(String(b.sessionId)))) {
      if ((guest.expiresAt ?? Infinity) <= this.now()) continue;
      this.join({ ...guest, kind: "mobile" }, { preserveActivity: true });
    }
    this.changed();
    return this.state();
  }
  disable() {
    for (const s of this.sessions.values()) this.onCancel(s.id, "mode_changed", s.key);
    for (const m of this.members.values()) if (m.integration) this.onCancel(null, "mode_changed", m.key);
    this.active = false;
    this.members.clear();
    this.sessions.clear();
    this.hostSessionId = null;
    this.hostAbsentSince = null;
    this.idleSince = null;
    this.generation = randomUUID();
    this.changed();
  }
  ensureActive() {
    if (!this.active) fail(409, "VS_DISABLED", "Competitive mode is not active.");
  }
  counts() {
    const counts = { red: 0, blue: 0 };
    for (const member of this.members.values()) counts[member.teamId]++;
    return counts;
  }
  hasTeams() {
    const counts = this.counts();
    return counts.red > 0 && counts.blue > 0;
  }
  chooseTeam() {
    const counts = this.counts();
    if (counts.red !== counts.blue) return counts.red < counts.blue ? "red" : "blue";
    const team = this.nextTie;
    this.nextTie = team === "red" ? "blue" : "red";
    return team;
  }
  join({ key, name, kind = "mobile", sessionId, joinedAt, lastSeen, expiresAt = Infinity }, { preserveActivity = false } = {}) {
    this.ensureActive();
    this.tick();
    if (typeof key !== "string" || !key || !["mobile", "integration"].includes(kind) ||
        (kind === "mobile" && (typeof sessionId !== "string" || !sessionId)))
      fail(400, "INVALID_MEMBERSHIP", "Supply a server-authenticated player identity and session.");
    if (kind === "mobile" && expiresAt <= this.now())
      fail(401, "GUEST_REQUIRED", "That guest session expired. Join again to play.");
    const cleanName = displayName(name).name;
    const existingSession = sessionId && this.sessions.get(sessionId);
    if (existingSession && existingSession.key !== key)
      fail(409, "SESSION_IDENTITY_CONFLICT", "The session is already bound to another player.");
    if (kind === "mobile" && !existingSession && this.sessions.size >= this.limit)
      fail(409, "PARTICIPANTS_FULL", "The competitive session limit has been reached.");
    let member = this.members.get(key);
    if (!member) {
      if (this.members.size >= this.limit)
        fail(409, "PARTICIPANTS_FULL", "The competitive participant limit has been reached.");
      member = {
        id: randomUUID(), key, name: cleanName,
        teamId: this.history.get(key) ?? this.chooseTeam(),
        joinedSequence: ++this.joinSequence,
        joinedAt: joinedAt ?? this.now(),
        sessions: new Set(), integration: false, lastIntegrationAt: -Infinity,
        revision: 1,
      };
      this.members.set(key, member);
      this.history.delete(key);
      this.history.set(key, member.teamId);
      this.persist();
    }
    member.name = cleanName;
    if (kind === "mobile") {
      if (!existingSession) {
        this.sessions.set(sessionId, {
          id: sessionId, key, sequence: ++this.joinSequence,
          joinedAt: joinedAt ?? this.now(),
          lastSeen: preserveActivity && Number.isFinite(lastSeen) ? Math.min(lastSeen, this.now()) : this.now(),
          expiresAt,
          connections: new Map(), explicitDisconnectedAt: null,
        });
        member.sessions.add(sessionId);
      }
      if (!preserveActivity) this.touch(sessionId);
    } else {
      member.integration = true;
      member.lastIntegrationAt = this.now();
    }
    this.elect();
    this.idleSince = null;
    this.changed();
    return this.publicMember(member);
  }
  // HTTP polling needs only sessionId. Socket-backed callers can pass a tab's
  // connection ID so closing one tab does not disconnect the shared session.
  touch(sessionId, connectionId = null) {
    this.tick();
    const session = this.sessions.get(sessionId);
    if (!session || session.expiresAt <= this.now()) return false;
    session.lastSeen = this.now();
    session.explicitDisconnectedAt = null;
    if (connectionId !== null) session.connections.set(connectionId, this.now());
    if (sessionId === this.hostSessionId) this.hostAbsentSince = null;
    this.idleSince = null;
    const previousHost = this.hostSessionId;
    this.elect();
    if (previousHost !== this.hostSessionId) this.changed();
    return true;
  }
  disconnect(sessionId, connectionId = null) {
    const session = this.sessions.get(sessionId);
    if (!session) return;
    if (connectionId !== null) session.connections.delete(connectionId);
    else session.connections.clear();
    const otherTabConnected = [...session.connections.values()].some((at) => this.now() - at <= MEMBER_TIMING.connectedMs);
    if (!otherTabConnected) {
      session.explicitDisconnectedAt = this.now();
      if (sessionId === this.hostSessionId) this.hostAbsentSince ??= this.now();
    }
    this.changed();
  }
  connected(session) {
    return session && session.expiresAt > this.now() && session.explicitDisconnectedAt === null &&
      this.now() - session.lastSeen <= MEMBER_TIMING.connectedMs;
  }
  memberConnected(member) {
    return [...member.sessions].some((id) => this.connected(this.sessions.get(id))) ||
      (member.integration && this.now() - member.lastIntegrationAt <= MEMBER_TIMING.integrationActivityMs);
  }
  integrationActivity(key) {
    const member = this.members.get(key);
    if (!member?.integration) return false;
    member.lastIntegrationAt = this.now();
    this.idleSince = null;
    return true;
  }
  candidates() {
    return [...this.sessions.values()].filter((s) => this.connected(s))
      .sort((a, b) => a.sequence - b.sequence || a.id.localeCompare(b.id));
  }
  elect() {
    if (!this.active || this.hostSessionId) return;
    this.hostSessionId = this.candidates()[0]?.id ?? null;
    this.hostAbsentSince = null;
  }
  tick() {
    if (!this.active) return;
    for (const session of [...this.sessions.values()])
      if (session.expiresAt <= this.now()) this.removeSession(session.id, "session_expired");
    const host = this.sessions.get(this.hostSessionId);
    if (host && !this.connected(host)) {
      this.hostAbsentSince ??= host.explicitDisconnectedAt ?? host.lastSeen;
      if (this.now() - this.hostAbsentSince >= MEMBER_TIMING.hostGraceMs) {
        this.hostSessionId = null;
        this.elect();
        this.changed();
      }
    } else if (!host) {
      const previous = this.hostSessionId;
      this.hostSessionId = null;
      this.elect();
      if (previous !== this.hostSessionId) this.changed();
    }
    if ([...this.members.values()].some((m) => this.memberConnected(m))) this.idleSince = null;
    else this.idleSince ??= this.now();
  }
  idleExpired() {
    this.tick();
    return this.idleSince !== null && this.now() - this.idleSince >= MEMBER_TIMING.hostGraceMs;
  }
  hasActivity() {
    return !this.idleExpired();
  }
  removeSession(sessionId, reason = "participant_left") {
    const session = this.sessions.get(sessionId);
    if (!session) return false;
    this.onCancel(sessionId, reason, session.key);
    this.sessions.delete(sessionId);
    const member = this.members.get(session.key);
    member?.sessions.delete(sessionId);
    if (member && !member.sessions.size && !member.integration) this.members.delete(session.key);
    if (this.hostSessionId === sessionId) {
      this.hostSessionId = null;
      this.hostAbsentSince = null;
      this.elect();
    }
    this.changed();
    return true;
  }
  removeMember(id, reason = "participant_removed") {
    const member = this.find(id);
    const sessionIds = [...member.sessions];
    for (const sessionId of sessionIds) this.removeSession(sessionId, reason);
    if (member.integration) this.onCancel(null, reason, member.key);
    this.members.delete(member.key);
    this.changed();
    return { id: member.id, sessionIds };
  }
  find(id) {
    const member = [...this.members.values()].find((m) => m.id === id);
    if (!member) fail(404, "PARTICIPANT_NOT_FOUND", "That participant has left or belongs to an earlier lobby.");
    return member;
  }
  memberForSession(sessionId) {
    const session = this.sessions.get(sessionId);
    if (!session || session.expiresAt <= this.now()) return null;
    return this.members.get(session.key) ?? null;
  }
  memberForKey(key) {
    return this.members.get(key) ?? null;
  }
  context() {
    const current = this.getContext() ?? {};
    return { generation: this.generation, matchId: current.matchId ?? null, roundId: current.roundId ?? null, phase: this.getPhase() };
  }
  assertContext(expected) {
    this.ensureActive();
    const current = this.context();
    if (!expected || ["generation", "matchId", "roundId", "phase"].some((key) => expected[key] !== current[key]))
      fail(409, "STALE_HOST_CONTEXT", "The lobby, match or round changed. Refresh before trying again.");
  }
  assertHost(sessionId, expected) {
    this.tick();
    this.assertContext(expected);
    if (!sessionId || sessionId !== this.hostSessionId || !this.connected(this.sessions.get(sessionId)))
      fail(403, "HOST_REQUIRED", "Only the current connected Host can do that.");
    return this.memberForSession(sessionId);
  }
  transfer(sessionId, targetId, expected) {
    this.assertHost(sessionId, expected);
    return this.assignHost(targetId);
  }
  assignHost(targetId) {
    this.ensureActive();
    const member = this.find(targetId);
    const target = this.candidates().find((s) => s.key === member.key);
    if (!target) fail(409, "HOST_TARGET_UNAVAILABLE", "Choose a connected mobile guest in the current lobby.");
    this.hostSessionId = target.id;
    this.hostAbsentSince = null;
    this.changed();
    return this.publicMember(member);
  }
  assertSetup() {
    if (!setupPhases.has(this.getSetupPhase()))
      fail(409, "TEAMS_FROZEN", "Teams can change only in the lobby or a result intermission.");
  }
  setTeam(sessionId, targetId, teamId, expected, { admin = false } = {}) {
    if (admin) this.assertContext(expected);
    else this.assertHost(sessionId, expected);
    this.assertSetup();
    if (!TEAMS.includes(teamId)) fail(400, "INVALID_TEAM", "Choose Red or Blue.");
    const member = this.find(targetId);
    if (member.teamId === teamId) return this.publicMember(member);
    member.teamId = teamId;
    member.revision++;
    this.history.delete(member.key);
    this.history.set(member.key, teamId);
    this.persist();
    for (const id of member.sessions) this.onCancel(id, "team_changed", member.key);
    if (member.integration) this.onCancel(null, "team_changed", member.key);
    this.changed();
    return this.publicMember(member);
  }
  shuffle(sessionId, expected, { admin = false, random = Math.random } = {}) {
    if (admin) this.assertContext(expected);
    else this.assertHost(sessionId, expected);
    this.assertSetup();
    const members = [...this.members.values()];
    for (let i = members.length - 1; i > 0; i--) {
      const j = Math.min(i, Math.max(0, Math.floor(random() * (i + 1))));
      [members[i], members[j]] = [members[j], members[i]];
    }
    const first = this.nextTie;
    this.nextTie = first === "red" ? "blue" : "red";
    for (let i = 0; i < members.length; i++)
      this.setTeam(sessionId, members[i].id, i % 2 ? (first === "red" ? "blue" : "red") : first, expected, { admin });
    return this.state();
  }
  publicMember(member) {
    if (!member) return null;
    const host = this.sessions.get(this.hostSessionId);
    return {
      id: member.id, name: member.name, teamId: member.teamId,
      cartId: member.teamId, joinedAt: member.joinedAt,
      connected: this.memberConnected(member), host: host?.key === member.key,
      mobile: member.sessions.size > 0, integration: member.integration,
      revision: member.revision,
    };
  }
  state() {
    const host = this.sessions.get(this.hostSessionId);
    return {
      active: this.active, generation: this.generation, revision: this.revision,
      context: this.context(),
      host: this.publicMember(host && this.members.get(host.key)),
      hostGraceRemainingMs: this.hostAbsentSince === null ? null : Math.max(0, MEMBER_TIMING.hostGraceMs - (this.now() - this.hostAbsentSince)),
      counts: this.counts(),
      roster: [...this.members.values()].sort((a, b) => a.joinedSequence - b.joinedSequence).map((m) => this.publicMember(m)),
    };
  }
}
