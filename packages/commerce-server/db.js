import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

const MIGRATIONS = [
  {
    id: 'commerce_001_v2',
    sql: `
      DROP TABLE IF EXISTS sessions;
      DROP TABLE IF EXISTS products;
      DROP TABLE IF EXISTS users;
      DROP TABLE IF EXISTS topics;
      DROP TABLE IF EXISTS site_meta;

      CREATE TABLE site_meta (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        full_name TEXT NOT NULL,
        tagline TEXT NOT NULL,
        description TEXT NOT NULL,
        accent_color TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE topics (
        topic_id TEXT PRIMARY KEY,
        label TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        sort_order INTEGER NOT NULL DEFAULT 0
      );

      CREATE TABLE users (
        local_user_id INTEGER PRIMARY KEY AUTOINCREMENT,
        email TEXT NOT NULL UNIQUE COLLATE NOCASE,
        password_hash TEXT NOT NULL,
        display_name TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'reader' CHECK (role IN ('reader', 'merchant')),
        global_uid INTEGER,
        created_at TEXT NOT NULL
      );
      CREATE UNIQUE INDEX idx_users_global_uid ON users (global_uid) WHERE global_uid IS NOT NULL;

      CREATE TABLE sessions (
        session_id TEXT PRIMARY KEY,
        token_hash TEXT NOT NULL UNIQUE,
        local_user_id INTEGER REFERENCES users(local_user_id) ON DELETE CASCADE,
        kind TEXT NOT NULL CHECK (kind IN ('guest', 'user')),
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        CHECK ((kind = 'guest' AND local_user_id IS NULL) OR (kind = 'user' AND local_user_id IS NOT NULL))
      );
      CREATE INDEX idx_sessions_local_user ON sessions (local_user_id);
      CREATE INDEX idx_sessions_expiry ON sessions (expires_at);

      CREATE TABLE products (
        product_id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        category TEXT NOT NULL DEFAULT '',
        topic_id TEXT NOT NULL REFERENCES topics(topic_id),
        description TEXT NOT NULL DEFAULT '',
        price_cents INTEGER NOT NULL CHECK (price_cents >= 0),
        image_url TEXT NOT NULL DEFAULT '',
        detail_path TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
        sync_status TEXT NOT NULL DEFAULT 'pending' CHECK (sync_status IN ('synced', 'failed')),
        sync_error TEXT,
        synced_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX idx_products_topic ON products (topic_id);
      CREATE INDEX idx_products_status ON products (status);
    `,
  },
];

export function openDatabase(filename) {
  if (filename !== ':memory:') fs.mkdirSync(path.dirname(filename), { recursive: true });
  const db = new DatabaseSync(filename);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');
  migrate(db);
  return db;
}

export function migrate(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL
    );
  `);
  const applied = new Set(db.prepare('SELECT id FROM schema_migrations').all().map((row) => row.id));
  for (const migration of MIGRATIONS) {
    if (applied.has(migration.id)) continue;
    db.exec('BEGIN IMMEDIATE');
    try {
      db.exec(migration.sql);
      db.prepare('INSERT INTO schema_migrations (id, applied_at) VALUES (?, ?)').run(
        migration.id,
        new Date().toISOString(),
      );
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
}

export function transaction(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // Keep the original error.
    }
    throw error;
  }
}
