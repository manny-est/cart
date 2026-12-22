import {recordEligibility} from "./crane-records.mjs";
import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
export class Store {
  constructor(path) {
    if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec(
      "PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; CREATE TABLE IF NOT EXISTS world (id INTEGER PRIMARY KEY CHECK(id=1), value TEXT NOT NULL); CREATE TABLE IF NOT EXISTS players (key TEXT PRIMARY KEY, value TEXT NOT NULL); CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);",
    );
    this.db.exec("CREATE TABLE IF NOT EXISTS crane_records (record_key TEXT PRIMARY KEY, value TEXT NOT NULL); CREATE TABLE IF NOT EXISTS crane_record_results (id TEXT PRIMARY KEY, value TEXT NOT NULL);");
    this.db.exec(
      "CREATE TABLE IF NOT EXISTS mobile_identities (name_key TEXT PRIMARY KEY, name TEXT NOT NULL, guid TEXT NOT NULL UNIQUE, run_id TEXT NOT NULL)",
    );
  }
  load() {
    const r = this.db.prepare("SELECT value FROM world WHERE id=1").get();
    return r ? JSON.parse(r.value) : null;
  }
  players() {
    return this.db
      .prepare("SELECT value FROM players")
      .all()
      .map((r) => JSON.parse(r.value));
  }
  save(world, player = null, reset = false) {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      this.db
        .prepare(
          "INSERT INTO world(id,value) VALUES(1,?) ON CONFLICT(id) DO UPDATE SET value=excluded.value",
        )
        .run(JSON.stringify(world));
      if (reset) this.db.exec("DELETE FROM players");
      if (player)
        this.db
          .prepare(
            "INSERT INTO players(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
          )
          .run(player.key, JSON.stringify(player));
      this.db.exec("COMMIT");
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
  }
  banner() {
    const row = this.db
      .prepare("SELECT value FROM settings WHERE key='banner'")
      .get();
    return row ? JSON.parse(row.value) : { enabled: false, text: "" };
  }
  saveBanner(banner) {
    this.db
      .prepare(
        "INSERT INTO settings(key,value) VALUES('banner',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
      )
      .run(JSON.stringify(banner));
  }
  setting(key, fallback = null) {
    const row = this.db
      .prepare("SELECT value FROM settings WHERE key=?")
      .get(key);
    return row ? JSON.parse(row.value) : fallback;
  }
  saveSetting(key, value) {
    this.db
      .prepare(
        "INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
      )
      .run(key, JSON.stringify(value));
  }
  saveSettings(values) {
    this.db.exec('BEGIN IMMEDIATE');
    try{for(const [key,value] of Object.entries(values))this.saveSetting(key,value);this.db.exec('COMMIT')}
    catch(error){this.db.exec('ROLLBACK');throw error}
  }
  craneRecord(key) {
    const row=this.db.prepare('SELECT value FROM crane_records WHERE record_key=?').get(key);
    return row?JSON.parse(row.value):null;
  }
  saveCrane(scene) {
    // Only result boundaries need the aggregate/receipt/scene transaction.
    if(!scene.result || scene.result.records){this.saveSetting('crane',scene);return scene.result;}
    const snapshot=JSON.parse(JSON.stringify(scene)), result=snapshot.result;
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const receipt=this.db.prepare('SELECT value FROM crane_record_results WHERE id=?').get(result.id);
      let comparison=receipt?JSON.parse(receipt.value):null;
      if(!comparison){
        const reason=recordEligibility(snapshot);
        comparison={eligible:false,reason};
        if(reason==='eligible'){
          const key=snapshot.runInfo.key, previous=this.craneRecord(key), elapsedMs=Math.round(snapshot.elapsedMs),losses=result.lost;
          const best={bestTimeMs:Math.min(previous?.bestTimeMs??Infinity,elapsedMs),fewestLosses:Math.min(previous?.fewestLosses??Infinity,losses),wins:(previous?.wins??0)+1};
          comparison={eligible:true,key,previous,best,elapsedMs,losses,newBestTime:!previous||elapsedMs<previous.bestTimeMs,newFewestLosses:!previous||losses<previous.fewestLosses};
          this.db.prepare('INSERT INTO crane_records(record_key,value) VALUES(?,?) ON CONFLICT(record_key) DO UPDATE SET value=excluded.value').run(key,JSON.stringify(best));
        }
        this.db.prepare('INSERT INTO crane_record_results(id,value) VALUES(?,?)').run(result.id,JSON.stringify(comparison));
      }
      result.records=comparison;
      this.saveSetting('crane',snapshot);
      this.db.exec('COMMIT');return result;
    }catch(error){this.db.exec('ROLLBACK');throw error;}
  }
  resetGameState({ world, crane, competition, audit }) {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      this.db.exec("DELETE FROM players; DELETE FROM crane_records; DELETE FROM crane_record_results; DELETE FROM mobile_identities; DELETE FROM settings; DELETE FROM world;");
      this.db.prepare("INSERT INTO world(id,value) VALUES(1,?)").run(JSON.stringify(world));
      // Audit is inserted only after history/configuration have been cleared.
      for (const [key, value] of Object.entries({crane, competition, mode:'coop', gooseAchievement:false, factoryDefaults:true, factoryResetId:audit.id, lastGameReset:audit}))
        this.saveSetting(key, value);
      this.db.exec("COMMIT");
    } catch (error) { this.db.exec("ROLLBACK"); throw error; }
  }
  close() {
    this.db.close();
  }
  mobileIdentities(runId) {
    this.db
      .prepare("DELETE FROM mobile_identities WHERE run_id != ?")
      .run(runId);
    return this.db
      .prepare("SELECT name_key AS key, name, guid FROM mobile_identities")
      .all();
  }
  saveMobileIdentity(identity, runId) {
    this.db
      .prepare(
        "INSERT INTO mobile_identities(name_key,name,guid,run_id) VALUES(?,?,?,?) ON CONFLICT(name_key) DO UPDATE SET name=excluded.name,run_id=excluded.run_id",
      )
      .run(identity.key, identity.name, identity.guid, runId);
  }
  resetMobileIdentities(identities, runId) {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      this.db.exec("DELETE FROM mobile_identities");
      for (const identity of identities)
        this.saveMobileIdentity(identity, runId);
      this.db.exec("COMMIT");
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
  }
}
