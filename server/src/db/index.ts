import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';

// Resolves to server/db/schema.sql from both src/db (tsx) and dist/db (compiled).
const SCHEMA_URL = new URL('../../db/schema.sql', import.meta.url);

/** Opens (creating if needed) the SQLite database and applies the schema. Use ":memory:" in tests. */
export function openDatabase(path: string): DatabaseSync {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec(readFileSync(SCHEMA_URL, 'utf8'));
  return db;
}
