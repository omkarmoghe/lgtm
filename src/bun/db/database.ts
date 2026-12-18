import Database, { type Database as SQLiteDatabase } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

export type Migration = {
  version: number;
  name: string;
  sql: string;
};

function userVersion(db: SQLiteDatabase): number {
  const row = db.prepare("PRAGMA user_version").get() as { user_version?: number } | null;
  return typeof row?.user_version === "number" ? row.user_version : 0;
}

function migrate(db: SQLiteDatabase, migrations: Migration[]): void {
  const ordered = [...migrations].sort((a, b) => a.version - b.version);
  for (let index = 0; index < ordered.length; index += 1) {
    if (ordered[index].version !== index + 1) {
      throw new Error("SQLite migrations must use contiguous versions starting at 1");
    }
  }

  let currentVersion = userVersion(db);
  const latestVersion = ordered.length;
  if (currentVersion > latestVersion) {
    throw new Error(`SQLite database version ${currentVersion} is newer than this app supports`);
  }

  for (const migration of ordered.slice(currentVersion)) {
    db.exec("BEGIN IMMEDIATE");
    try {
      db.exec(migration.sql);
      db.exec(`PRAGMA user_version = ${migration.version}`);
      db.exec("COMMIT");
      currentVersion = migration.version;
    } catch (error) {
      db.exec("ROLLBACK");
      throw new Error(
        `SQLite migration ${migration.version} (${migration.name}) failed: ${(error as Error).message}`,
      );
    }
  }
}

export class AppDatabase {
  readonly path: string;
  private readonly db: SQLiteDatabase;
  private closed = false;

  constructor(userDataDirectory: string, migrations: Migration[]) {
    mkdirSync(userDataDirectory, { recursive: true });
    this.path = join(userDataDirectory, "lgtm.db");
    this.db = new Database(this.path, {
      create: true,
      readwrite: true,
      strict: true,
    });
    this.db.exec("PRAGMA journal_mode = WAL");
    this.db.exec("PRAGMA foreign_keys = ON");
    this.db.exec("PRAGMA busy_timeout = 5000");
    migrate(this.db, migrations);
  }

  get schemaVersion(): number {
    return userVersion(this.db);
  }

  close(): void {
    if (this.closed) return;
    this.db.close();
    this.closed = true;
  }
}
