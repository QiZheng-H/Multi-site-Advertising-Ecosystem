import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

const MIGRATIONS = [
  {
    id: '001_init',
    sql: `
      CREATE TABLE IF NOT EXISTS advertiser_orgs (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        contact TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS sites (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        full_name TEXT NOT NULL,
        tagline TEXT NOT NULL,
        description TEXT NOT NULL,
        accent_color TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        display_name TEXT NOT NULL,
        role TEXT NOT NULL CHECK (role IN ('reader', 'advertiser', 'publisher', 'admin')),
        organization_id TEXT REFERENCES advertiser_orgs(id),
        site_id TEXT REFERENCES sites(id),
        personalization_enabled INTEGER NOT NULL DEFAULT 0 CHECK (personalization_enabled IN (0, 1)),
        consent_version INTEGER NOT NULL DEFAULT 1,
        preferences_updated_at TEXT,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS topics (
        id TEXT PRIMARY KEY,
        label TEXT NOT NULL,
        description TEXT NOT NULL,
        sort_order INTEGER NOT NULL DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS slots (
        id TEXT PRIMARY KEY,
        site_id TEXT NOT NULL REFERENCES sites(id),
        name TEXT NOT NULL,
        page_type TEXT NOT NULL,
        placement TEXT NOT NULL,
        spec TEXT NOT NULL,
        width INTEGER NOT NULL,
        height INTEGER NOT NULL,
        enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS topic_mappings (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        site_id TEXT NOT NULL REFERENCES sites(id),
        category TEXT NOT NULL,
        topic_id TEXT NOT NULL REFERENCES topics(id),
        updated_at TEXT NOT NULL,
        UNIQUE (site_id, category)
      );

      CREATE TABLE IF NOT EXISTS content (
        id TEXT PRIMARY KEY,
        site_id TEXT NOT NULL REFERENCES sites(id),
        type TEXT NOT NULL CHECK (type IN ('book', 'article', 'podcast')),
        title TEXT NOT NULL,
        subtitle TEXT NOT NULL DEFAULT '',
        category TEXT NOT NULL,
        topic_id TEXT NOT NULL REFERENCES topics(id),
        summary TEXT NOT NULL,
        body TEXT NOT NULL,
        cover_url TEXT NOT NULL DEFAULT '',
        meta_json TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_content_site_topic ON content (site_id, topic_id);
      CREATE INDEX IF NOT EXISTS idx_content_category ON content (site_id, category);

      CREATE TABLE IF NOT EXISTS favorites (
        user_id INTEGER NOT NULL REFERENCES users(id),
        content_id TEXT NOT NULL REFERENCES content(id),
        created_at TEXT NOT NULL,
        PRIMARY KEY (user_id, content_id)
      );

      CREATE TABLE IF NOT EXISTS sessions (
        id TEXT PRIMARY KEY,
        token_hash TEXT NOT NULL UNIQUE,
        context TEXT NOT NULL,
        kind TEXT NOT NULL CHECK (kind IN ('guest', 'user')),
        user_id INTEGER REFERENCES users(id),
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions (user_id);

      CREATE TABLE IF NOT EXISTS behavior_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        event_id TEXT NOT NULL UNIQUE,
        user_id INTEGER NOT NULL REFERENCES users(id),
        consent_version INTEGER NOT NULL,
        context TEXT NOT NULL,
        site_id TEXT NOT NULL REFERENCES sites(id),
        content_id TEXT NOT NULL REFERENCES content(id),
        topic_id TEXT NOT NULL REFERENCES topics(id),
        action TEXT NOT NULL,
        amount INTEGER NOT NULL DEFAULT 0,
        counted INTEGER NOT NULL DEFAULT 0 CHECK (counted IN (0, 1)),
        reason TEXT,
        business_date TEXT NOT NULL,
        meta_json TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_behavior_user_time ON behavior_events (user_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_behavior_user_version ON behavior_events (user_id, consent_version);

      CREATE TABLE IF NOT EXISTS interest_contributions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL REFERENCES users(id),
        consent_version INTEGER NOT NULL,
        site_id TEXT NOT NULL REFERENCES sites(id),
        content_id TEXT NOT NULL REFERENCES content(id),
        topic_id TEXT NOT NULL REFERENCES topics(id),
        action TEXT NOT NULL,
        amount INTEGER NOT NULL CHECK (amount > 0),
        business_date TEXT NOT NULL,
        dedupe_key TEXT NOT NULL UNIQUE,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_interest_user_version_date ON interest_contributions (user_id, consent_version, business_date);
      CREATE INDEX IF NOT EXISTS idx_interest_user_topic ON interest_contributions (user_id, topic_id);

      CREATE TABLE IF NOT EXISTS campaigns (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        advertiser_org_id TEXT NOT NULL REFERENCES advertiser_orgs(id),
        topic_id TEXT NOT NULL REFERENCES topics(id),
        review_status TEXT NOT NULL CHECK (review_status IN ('DRAFT', 'PENDING_REVIEW', 'APPROVED', 'REJECTED')),
        paused INTEGER NOT NULL DEFAULT 0 CHECK (paused IN (0, 1)),
        start_at TEXT NOT NULL,
        end_at TEXT NOT NULL,
        total_budget_cents INTEGER NOT NULL CHECK (total_budget_cents >= 0),
        spent_cents INTEGER NOT NULL DEFAULT 0 CHECK (spent_cents >= 0),
        reserved_cents INTEGER NOT NULL DEFAULT 0 CHECK (reserved_cents >= 0),
        frequency_per_day INTEGER NOT NULL DEFAULT 3 CHECK (frequency_per_day >= 1),
        priority REAL NOT NULL DEFAULT 0.5 CHECK (priority >= 0 AND priority <= 1),
        creative_version INTEGER NOT NULL DEFAULT 1,
        rejection_note TEXT,
        submitted_at TEXT,
        approved_at TEXT,
        created_by INTEGER REFERENCES users(id),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        CHECK (spent_cents + reserved_cents <= total_budget_cents),
        CHECK (end_at > start_at)
      );
      CREATE INDEX IF NOT EXISTS idx_campaigns_org ON campaigns (advertiser_org_id);
      CREATE INDEX IF NOT EXISTS idx_campaigns_status ON campaigns (review_status, paused);

      CREATE TABLE IF NOT EXISTS campaign_creatives (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        campaign_id INTEGER NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
        slot_id TEXT NOT NULL REFERENCES slots(id),
        title TEXT NOT NULL,
        body TEXT NOT NULL,
        cta_text TEXT NOT NULL,
        landing_url TEXT NOT NULL,
        image_url TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE (campaign_id, slot_id)
      );
      CREATE INDEX IF NOT EXISTS idx_creatives_slot ON campaign_creatives (slot_id);

      CREATE TABLE IF NOT EXISTS campaign_reviews (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        campaign_id INTEGER NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
        actor_id INTEGER,
        actor_role TEXT NOT NULL,
        action TEXT NOT NULL,
        note TEXT NOT NULL DEFAULT '',
        creative_version INTEGER NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_reviews_campaign ON campaign_reviews (campaign_id, created_at);

      CREATE TABLE IF NOT EXISTS ad_feedback (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        campaign_id INTEGER NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
        subject_type TEXT NOT NULL CHECK (subject_type IN ('user', 'session')),
        subject_key TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        created_at TEXT NOT NULL,
        UNIQUE (campaign_id, subject_type, subject_key)
      );
      CREATE INDEX IF NOT EXISTS idx_feedback_subject ON ad_feedback (subject_type, subject_key, expires_at);

      CREATE TABLE IF NOT EXISTS campaign_frequency (
        campaign_id INTEGER NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
        frequency_key TEXT NOT NULL,
        business_date TEXT NOT NULL,
        reserved_count INTEGER NOT NULL DEFAULT 0 CHECK (reserved_count >= 0),
        impression_count INTEGER NOT NULL DEFAULT 0 CHECK (impression_count >= 0),
        PRIMARY KEY (campaign_id, frequency_key, business_date)
      );

      CREATE TABLE IF NOT EXISTS ad_requests (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        decision_no TEXT NOT NULL UNIQUE,
        request_key TEXT NOT NULL UNIQUE,
        status TEXT NOT NULL CHECK (status IN ('FILLED', 'NO_FILL')),
        delivery_id INTEGER,
        context TEXT NOT NULL,
        session_id TEXT NOT NULL,
        user_id INTEGER,
        request_id TEXT NOT NULL,
        slot_id TEXT NOT NULL,
        content_id TEXT NOT NULL,
        page_topic TEXT NOT NULL,
        rule_version TEXT NOT NULL,
        frequency_key TEXT,
        candidates_json TEXT NOT NULL DEFAULT '[]',
        winner_json TEXT,
        response_json TEXT NOT NULL,
        business_date TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_ad_requests_site_time ON ad_requests (context, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_ad_requests_session ON ad_requests (session_id, request_id);

      CREATE TABLE IF NOT EXISTS ad_deliveries (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        delivery_token TEXT NOT NULL UNIQUE,
        request_key TEXT NOT NULL UNIQUE,
        campaign_id INTEGER NOT NULL REFERENCES campaigns(id),
        creative_id INTEGER NOT NULL,
        creative_version INTEGER NOT NULL,
        site_id TEXT NOT NULL REFERENCES sites(id),
        slot_id TEXT NOT NULL REFERENCES slots(id),
        content_id TEXT NOT NULL REFERENCES content(id),
        page_topic TEXT NOT NULL,
        user_id INTEGER,
        session_id TEXT NOT NULL,
        frequency_key TEXT NOT NULL,
        business_date TEXT NOT NULL,
        price_cents INTEGER NOT NULL CHECK (price_cents > 0),
        status TEXT NOT NULL CHECK (status IN ('PENDING', 'IMPRESSED', 'RELEASED')),
        creative_json TEXT NOT NULL,
        landing_url TEXT NOT NULL,
        interest_source_json TEXT NOT NULL DEFAULT '[]',
        expires_at TEXT NOT NULL,
        impression_at TEXT,
        impression_business_date TEXT,
        first_click_at TEXT,
        released_at TEXT,
        created_at TEXT NOT NULL
      );
      CREATE UNIQUE INDEX IF NOT EXISTS idx_deliveries_impression ON ad_deliveries (id) WHERE status = 'IMPRESSED';
      CREATE INDEX IF NOT EXISTS idx_deliveries_pending ON ad_deliveries (status, expires_at);
      CREATE INDEX IF NOT EXISTS idx_deliveries_campaign ON ad_deliveries (campaign_id);
      CREATE INDEX IF NOT EXISTS idx_deliveries_site_impression ON ad_deliveries (site_id, impression_business_date);
      CREATE INDEX IF NOT EXISTS idx_deliveries_session ON ad_deliveries (session_id);

      CREATE TABLE IF NOT EXISTS billing_ledger (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        delivery_id INTEGER NOT NULL UNIQUE REFERENCES ad_deliveries(id),
        campaign_id INTEGER NOT NULL,
        site_id TEXT NOT NULL,
        slot_id TEXT NOT NULL,
        content_id TEXT NOT NULL,
        creative_id INTEGER NOT NULL,
        creative_version INTEGER NOT NULL,
        amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
        business_date TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_ledger_campaign ON billing_ledger (campaign_id);
      CREATE INDEX IF NOT EXISTS idx_ledger_site_date ON billing_ledger (site_id, business_date);
    `,
  },
  {
    id: '002_email_login',
    sql: `
      ALTER TABLE users ADD COLUMN email TEXT;
      UPDATE users
         SET email = lower(username) || '@zhitou.test'
       WHERE email IS NULL OR trim(email) = '';
      CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email_unique ON users (lower(email));
      CREATE TRIGGER IF NOT EXISTS users_email_required_insert
      BEFORE INSERT ON users
      WHEN NEW.email IS NULL OR trim(NEW.email) = ''
      BEGIN
        SELECT RAISE(ABORT, 'email is required');
      END;
      CREATE TRIGGER IF NOT EXISTS users_email_required_update
      BEFORE UPDATE OF email ON users
      WHEN NEW.email IS NULL OR trim(NEW.email) = ''
      BEGIN
        SELECT RAISE(ABORT, 'email is required');
      END;
    `,
  },
];

export function openDatabase(filename) {
  if (filename !== ':memory:') {
    fs.mkdirSync(path.dirname(filename), { recursive: true });
  }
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
      db.prepare('INSERT INTO schema_migrations (id, applied_at) VALUES (?, ?)').run(migration.id, new Date().toISOString());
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
      // The original error is more useful.
    }
    throw error;
  }
}

export function getMigrations(db) {
  return db.prepare('SELECT id, applied_at FROM schema_migrations ORDER BY id').all();
}
