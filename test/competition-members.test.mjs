import test from "node:test";
import assert from "node:assert/strict";
import { CompetitionMembers, MEMBER_TIMING } from "../src/competition-members.mjs";
import { Store } from "../src/store.mjs";

function fixture(t) {
  let time = 100000, phase = "LOBBY", matchId = null, roundId = null;
  const store = new Store(":memory:"), cancellations = [];
  t.after(() => store.close());
  const create = () => new CompetitionMembers({
    store, now: () => time, phase: () => phase,
    context: () => ({ matchId, roundId }),
    onCancel: (...args) => cancellations.push(args),
  });
  const members = create();
  members.enable();
  return {
    members, create, store, cancellations,
    advance(ms) { time += ms; },
    context(match, round, nextPhase) { matchId = match; roundId = round; phase = nextPhase; },
    guest(name, extra = {}) {
      return members.join({ key: `name:${name.toLowerCase()}`, name, sessionId: name, ...extra });
    },
  };
}
const errorIs = (code) => (error) => error.error === code;

test("simultaneous first guests elect one host; integrations never claim it", async (t) => {
  const f = fixture(t), m = f.members;
  m.join({ key: "name:bot", name: "Bot", kind: "integration" });
  assert.equal(m.state().host, null);
  await Promise.all(["Alex", "Blair", "Casey"].map((name) => Promise.resolve().then(() => f.guest(name))));
  assert.equal(m.state().roster.filter((p) => p.host).length, 1);
  assert.equal(m.state().host.name, "Alex");
  assert.equal(m.state().roster.length, 4);
  assert.deepEqual(m.counts(), { red: 2, blue: 2 });
  assert.throws(() => m.assertHost("name:bot", m.context()), errorIs("HOST_REQUIRED"));
});

test("assignments balance current members with alternating ties and survive rejoin", (t) => {
  const f = fixture(t), m = f.members;
  const a = f.guest("Alex"), b = f.guest("Blair"), c = f.guest("Casey"), d = f.guest("Drew");
  assert.deepEqual([a.teamId, b.teamId, c.teamId, d.teamId], ["red", "blue", "blue", "red"]);
  m.removeSession("Blair");
  assert.equal(m.memberForSession("Casey").teamId, "blue");
  assert.equal(f.guest("Blair").teamId, b.teamId);
  assert.equal(m.state().roster.length, 4);
  const revived = f.create();
  revived.enable();
  assert.equal(revived.state().roster.length, 0);
  assert.equal(revived.state().host, null);
  assert.equal(revived.join({ key: "name:casey", name: "Casey", sessionId: "fresh" }).teamId, c.teamId);
  assert.equal(revived.state().host.name, "Casey");
});

test("duplicate session/tabs remain one roster entry and one team", (t) => {
  const f = fixture(t), m = f.members;
  const a = f.guest("Alex");
  const again = f.guest("Alex");
  assert.equal(again.id, a.id);
  assert.equal(again.teamId, a.teamId);
  assert.equal(m.state().roster.length, 1);
  m.touch("Alex", "tab-one");
  m.touch("Alex", "tab-two");
  m.disconnect("Alex", "tab-one");
  assert.equal(m.state().host.connected, true);
  f.advance(10000);
  m.touch("Alex", "tab-two");
  assert.equal(m.state().host.name, "Alex");
  assert.throws(() => m.join({ key: "name:forged", name: "Forged", sessionId: "Alex" }), errorIs("SESSION_IDENTITY_CONFLICT"));
});

test("host transfer immediately revokes old session without touching routing or cooldown state", (t) => {
  const f = fixture(t), m = f.members;
  const a = f.guest("Alex"), b = f.guest("Blair");
  const before = m.state().roster.map(({ id, teamId, revision }) => ({ id, teamId, revision }));
  m.transfer("Alex", b.id, m.context());
  assert.equal(m.state().host.id, b.id);
  assert.throws(() => m.assertHost("Alex", m.context()), errorIs("HOST_REQUIRED"));
  assert.equal(m.assertHost("Blair", m.context()).id, b.id);
  assert.deepEqual(m.state().roster.map(({ id, teamId, revision }) => ({ id, teamId, revision })), before);
  assert.equal(f.cancellations.length, 0);
  m.removeSession("Alex");
  assert.throws(() => m.transfer("Blair", a.id, m.context()), errorIs("PARTICIPANT_NOT_FOUND"));
});

test("refresh within disconnect grace preserves host; expiry transfers once", (t) => {
  const f = fixture(t), m = f.members;
  f.guest("Alex");
  f.guest("Blair");
  m.disconnect("Alex");
  f.advance(89000);
  m.touch("Blair");
  m.tick();
  assert.equal(m.state().host.name, "Alex");
  m.touch("Alex");
  assert.equal(m.state().host.name, "Alex");
  m.disconnect("Alex");
  f.advance(90000);
  m.touch("Blair");
  m.tick();
  assert.equal(m.state().host.name, "Blair");
  m.touch("Alex");
  assert.equal(m.state().host.name, "Blair");
});

test("silent heartbeat loss expires host 90 seconds after its last heartbeat", (t) => {
  const f = fixture(t), m = f.members;
  f.guest("Alex");
  f.guest("Blair");
  f.advance(MEMBER_TIMING.hostGraceMs - 1);
  m.touch("Blair");
  assert.equal(m.state().host.name, "Alex");
  f.advance(1);
  m.tick();
  assert.equal(m.state().host.name, "Blair");
  m.touch("Alex");
  assert.equal(m.state().host.name, "Blair");
});

test("late returning expired host cannot reclaim authority before cleanup", (t) => {
  const f = fixture(t), m = f.members;
  f.guest("Alex");
  f.guest("Blair");
  m.disconnect("Alex");
  f.advance(89000);
  m.touch("Blair");
  f.advance(1001);
  m.touch("Alex");
  assert.equal(m.state().host.name, "Blair");
});

test("leave, session expiry and kick transfer immediately and cancel only removed owners", (t) => {
  const f = fixture(t), m = f.members;
  f.guest("Alex", { expiresAt: 105000 });
  f.guest("Blair");
  const c = f.guest("Casey");
  f.advance(5000);
  m.tick();
  assert.equal(m.state().host.name, "Blair");
  assert.equal(m.memberForSession("Alex"), null);
  assert.deepEqual(f.cancellations[0], ["Alex", "session_expired", "name:alex"]);
  const removed = m.removeMember(m.state().host.id);
  assert.deepEqual(removed.sessionIds, ["Blair"]);
  assert.equal(m.state().host.id, c.id);
});

test("stale lobby/match/round/phase host actions fail before changing membership", (t) => {
  const f = fixture(t), m = f.members;
  f.guest("Alex");
  const b = f.guest("Blair"), old = m.context();
  f.context("match-one", "round-one", "RACING");
  assert.throws(() => m.setTeam("Alex", b.id, "red", old), errorIs("STALE_HOST_CONTEXT"));
  assert.throws(() => m.setTeam("Alex", b.id, "red", m.context()), errorIs("TEAMS_FROZEN"));
  const race = m.context();
  f.context("match-one", "round-one", "ROUND_RESULT");
  assert.throws(() => m.transfer("Alex", b.id, race), errorIs("STALE_HOST_CONTEXT"));
  m.setTeam("Alex", b.id, "red", m.context());
  assert.equal(m.memberForSession("Blair").teamId, "red");
  assert.deepEqual(f.cancellations, [["Blair", "team_changed", "name:blair"]]);
  assert.equal(m.memberForSession("Blair").revision, 2);
});

test("admin can replace host but integrations and disconnected targets are ineligible", (t) => {
  const f = fixture(t), m = f.members;
  const a = f.guest("Alex"), b = f.guest("Blair");
  const bot = m.join({ key: "guid:private-guid", name: "Bot", kind: "integration" });
  assert.throws(() => m.assignHost(bot.id), errorIs("HOST_TARGET_UNAVAILABLE"));
  m.disconnect("Blair");
  assert.throws(() => m.assignHost(b.id), errorIs("HOST_TARGET_UNAVAILABLE"));
  m.touch("Blair");
  m.assignHost(b.id);
  assert.equal(m.state().host.id, b.id);
  assert.equal(m.memberForSession("Alex").id, a.id);
  const publicJson = JSON.stringify(m.state());
  assert.ok(!publicJson.includes("private-guid"));
  assert.ok(!publicJson.includes('"key"'));
  assert.ok(!publicJson.includes('"sessionId"'));
});

test("shuffle balances without racing changes or canceling unchanged assignments", (t) => {
  const f = fixture(t), m = f.members;
  for (const name of ["Alex", "Blair", "Casey", "Drew", "Emery"]) f.guest(name);
  m.shuffle("Alex", m.context(), { random: () => 0.5 });
  assert.equal(Math.abs(m.counts().red - m.counts().blue), 1);
  const keys = new Set(f.cancellations.map(([, , key]) => key));
  assert.equal(keys.size, f.cancellations.length);
  f.context("match", "round", "RACING");
  assert.throws(() => m.shuffle("Alex", m.context()), errorIs("TEAMS_FROZEN"));
});

test("idle detection counts integrations within bounded activity window", (t) => {
  const f = fixture(t), m = f.members;
  const bot = m.join({ key: "name:bot", name: "Bot", kind: "integration" });
  assert.equal(bot.host, false);
  f.advance(90000);
  assert.equal(m.idleExpired(), false);
  f.advance(1);
  assert.equal(m.idleExpired(), false);
  f.advance(89999);
  assert.equal(m.idleExpired(), false);
  f.advance(1);
  assert.equal(m.idleExpired(), true);
  m.integrationActivity("name:bot");
  assert.equal(m.idleExpired(), false);
});

test("mode change invalidates prior authority and enrollment but retains assignment history", (t) => {
  const f = fixture(t), m = f.members;
  const a = f.guest("Alex"), oldContext = m.context();
  f.guest("Blair");
  m.disable();
  assert.equal(m.state().host, null);
  assert.equal(m.state().roster.length, 0);
  assert.throws(() => m.assertHost("Alex", oldContext), errorIs("VS_DISABLED"));
  m.enable();
  f.guest("Alex");
  assert.notEqual(m.context().generation, oldContext.generation);
  assert.throws(() => m.assertHost("Alex", oldContext), errorIs("STALE_HOST_CONTEXT"));
  assert.equal(m.state().host.teamId, a.teamId);
});

test("enabling VS enrolls existing guests by server join order", (t) => {
  const f = fixture(t), m = f.members;
  m.disable();
  m.enable([
    { key: "name:late", name: "Late", sessionId: "late", joinedAt: 200 },
    { key: "name:early", name: "Early", sessionId: "early", joinedAt: 100 },
  ]);
  assert.equal(m.state().host.name, "Early");
  assert.equal(m.state().roster[0].name, "Early");
});

test("enabling preserves disconnected guest rosters but only connected guests elect a host", (t) => {
  const f = fixture(t), m = f.members;
  m.disable();
  m.enable([
    { key: "name:early", name: "Early", sessionId: "early", joinedAt: 1, lastSeen: 1 },
    { key: "name:connected", name: "Connected", sessionId: "connected", joinedAt: 2, lastSeen: 100000 },
    { key: "name:expired", name: "Expired", sessionId: "expired", joinedAt: 0, lastSeen: 100000, expiresAt: 99999 },
  ]);
  assert.equal(m.state().roster.length, 2);
  assert.equal(m.state().roster[0].name, "Early");
  assert.equal(m.state().roster[0].connected, false);
  assert.equal(m.state().host.name, "Connected");
  m.touch("early");
  assert.equal(m.state().host.name, "Connected");
});

test("a lobby enabled with only absent guests stays hostless until a fresh heartbeat", (t) => {
  const f = fixture(t), m = f.members;
  m.disable();
  m.enable([
    { key: "name:early", name: "Early", sessionId: "early", joinedAt: 1, lastSeen: 1 },
    { key: "name:later", name: "Later", sessionId: "later", joinedAt: 2, lastSeen: 2 },
  ]);
  assert.equal(m.state().host, null);
  m.touch("later");
  assert.equal(m.state().host.name, "Later");
  m.touch("early");
  assert.equal(m.state().host.name, "Later");
});


test("existing guest host order uses recorded successful joins when timestamps tie", (t)=>{
  const f=fixture(t),m=f.members;m.disable();
  m.enable([
    {key:'name:second',name:'Second',sessionId:'a-second',joinedAt:100000,joinedSequence:2},
    {key:'name:first',name:'First',sessionId:'z-first',joinedAt:100000,joinedSequence:1},
  ]);
  assert.equal(m.state().host.name,'First');
  assert.deepEqual(m.state().roster.map(p=>p.name),['First','Second']);
});
