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
  {
    id: 'commerce_002_local_roles',
    // Rebuilding `users` changes its CHECK constraint, so foreign-key
    // enforcement must be disabled outside the migration transaction while
    // `sessions` keeps pointing at the table name `users`.
    disableForeignKeys: true,
    sql: `
      CREATE TABLE users_new (
        local_user_id INTEGER PRIMARY KEY AUTOINCREMENT,
        email TEXT NOT NULL UNIQUE COLLATE NOCASE,
        password_hash TEXT NOT NULL,
        display_name TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'reader'
          CHECK (role IN ('reader', 'merchant', 'admin')),
        global_uid INTEGER,
        status TEXT NOT NULL DEFAULT 'active'
          CHECK (status IN ('active', 'disabled')),
        created_at TEXT NOT NULL
      );

      INSERT INTO users_new
        (local_user_id, email, password_hash, display_name, role, global_uid, status, created_at)
      SELECT local_user_id, email, password_hash, display_name, role, global_uid, 'active', created_at
      FROM users;

      DROP TABLE users;
      ALTER TABLE users_new RENAME TO users;

      CREATE UNIQUE INDEX idx_users_global_uid ON users (global_uid) WHERE global_uid IS NOT NULL;
      CREATE INDEX idx_users_role_status ON users (role, status);

      ALTER TABLE products ADD COLUMN owner_user_id INTEGER;
      CREATE INDEX idx_products_owner ON products (owner_user_id);

      UPDATE products
      SET owner_user_id = (
        SELECT u.local_user_id FROM users u
        WHERE u.role = 'merchant'
        ORDER BY u.local_user_id
        LIMIT 1
      )
      WHERE owner_user_id IS NULL
        AND EXISTS (SELECT 1 FROM users WHERE role = 'merchant');

      CREATE TABLE admin_audit_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        actor_user_id INTEGER,
        actor_name TEXT NOT NULL,
        action TEXT NOT NULL,
        target_type TEXT NOT NULL,
        target_id TEXT NOT NULL,
        summary TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL
      );
      CREATE INDEX idx_admin_audit_created ON admin_audit_logs (created_at DESC, id DESC);
    `,
  },
  {
    id: 'commerce_003_merchant_campaigns',
    sql: `
      -- Taobaobao is the merchant-facing ad system and the only submission
      -- channel. Ads platform ids are linked after a successful unified push.
      CREATE TABLE merchant_campaigns (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        owner_user_id INTEGER NOT NULL REFERENCES users(local_user_id) ON DELETE CASCADE,
        platform_campaign_id INTEGER UNIQUE,
        name TEXT NOT NULL,
        product_id TEXT NOT NULL REFERENCES products(product_id),
        topic_id TEXT NOT NULL,
        start_at TEXT NOT NULL,
        end_at TEXT NOT NULL,
        total_budget_cents INTEGER NOT NULL CHECK (total_budget_cents >= 0),
        frequency_per_day INTEGER NOT NULL CHECK (frequency_per_day BETWEEN 1 AND 50),
        priority REAL NOT NULL CHECK (priority >= 0 AND priority <= 1),
        creatives_json TEXT NOT NULL,
        review_status TEXT NOT NULL CHECK (
          review_status IN ('DRAFT', 'PUSHING', 'PUSH_FAILED', 'PENDING_REVIEW', 'APPROVED', 'REJECTED')
        ),
        rejection_note TEXT,
        push_error TEXT,
        submitted_at TEXT,
        approved_at TEXT,
        platform_updated_at TEXT,
        platform_review_revision INTEGER NOT NULL DEFAULT 0,
        platform_snapshot_json TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        CHECK (end_at > start_at)
      );
      CREATE INDEX idx_merchant_campaigns_owner
        ON merchant_campaigns (owner_user_id, updated_at DESC, id DESC);
      CREATE INDEX idx_merchant_campaigns_status
        ON merchant_campaigns (review_status, updated_at DESC);
      CREATE INDEX idx_merchant_campaigns_product
        ON merchant_campaigns (product_id);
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
    let foreignKeysWereOn = false;
    if (migration.disableForeignKeys) {
      foreignKeysWereOn = Boolean(db.prepare('PRAGMA foreign_keys').get()?.foreign_keys);
      // SQLite ignores this PRAGMA inside a transaction, so it must run before BEGIN.
      db.exec('PRAGMA foreign_keys = OFF');
    }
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
    } finally {
      if (migration.disableForeignKeys) {
        db.exec(`PRAGMA foreign_keys = ${foreignKeysWereOn ? 'ON' : 'OFF'}`);
      }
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
