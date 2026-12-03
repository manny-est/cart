import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
export class Store {
  constructor(path) {
    if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec(
      "PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; CREATE TABLE IF NOT EXISTS world (id INTEGER PRIMARY KEY CHECK(id=1), value TEXT NOT NULL); CREATE TABLE IF NOT EXISTS players (key TEXT PRIMARY KEY, value TEXT NOT NULL);",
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
  close() {
    this.db.close();
  }
}
