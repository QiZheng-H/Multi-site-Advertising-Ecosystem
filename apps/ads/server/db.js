import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

const MIGRATIONS = [
  {
    id: 'ads_002_four_site_ecosystem',
    sql: `
      -- The four-site v2 line starts from fresh schemas. Old-direction tables
      -- are dropped (no data migration), matching DEVELOPMENT.md section 8.3.
      DROP TABLE IF EXISTS billing_ledger;
      DROP TABLE IF EXISTS ad_deliveries;
      DROP TABLE IF EXISTS ad_feedback;
      DROP TABLE IF EXISTS campaign_frequency;
      DROP TABLE IF EXISTS ad_requests;
      DROP TABLE IF EXISTS campaign_reviews;
      DROP TABLE IF EXISTS campaign_creatives;
      DROP TABLE IF EXISTS campaigns;
      DROP TABLE IF EXISTS interest_admin_log;
      DROP TABLE IF EXISTS interest_manual_adjustments;
      DROP TABLE IF EXISTS interest_contributions;
      DROP TABLE IF EXISTS product_view_events;
      DROP TABLE IF EXISTS product_ref;
      DROP TABLE IF EXISTS favorites;
      DROP TABLE IF EXISTS behavior_events;
      DROP TABLE IF EXISTS identity_map;
      DROP TABLE IF EXISTS user_prefs;
      DROP TABLE IF EXISTS sessions;
      DROP TABLE IF EXISTS admin_users;
      DROP TABLE IF EXISTS global_users;
      DROP TABLE IF EXISTS content_ref;
      DROP TABLE IF EXISTS topic_mappings;
      DROP TABLE IF EXISTS slots;
      DROP TABLE IF EXISTS topics;
      DROP TABLE IF EXISTS sites;
      DROP TABLE IF EXISTS members;
      DROP TABLE IF EXISTS advertiser_orgs;

      CREATE TABLE members (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        full_name TEXT NOT NULL DEFAULT '',
        kind TEXT NOT NULL CHECK (kind IN ('ecommerce', 'media')),
        tagline TEXT NOT NULL DEFAULT '',
        description TEXT NOT NULL DEFAULT '',
        accent_color TEXT NOT NULL DEFAULT '#333333',
        site_key_hash TEXT NOT NULL,
        base_url TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled')),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE topics (
        id TEXT PRIMARY KEY,
        label TEXT NOT NULL,
        description TEXT NOT NULL,
        sort_order INTEGER NOT NULL DEFAULT 0
      );

      CREATE TABLE admin_users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT NOT NULL UNIQUE,
        display_name TEXT NOT NULL,
        role TEXT NOT NULL CHECK (role IN ('advertiser', 'publisher', 'admin')),
        member_id TEXT REFERENCES members(id),
        email_hash TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_admin_users_member ON admin_users (member_id);

      CREATE TABLE sessions (
        id TEXT PRIMARY KEY,
        token_hash TEXT NOT NULL UNIQUE,
        admin_user_id INTEGER NOT NULL REFERENCES admin_users(id),
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_sessions_admin_user ON sessions (admin_user_id);

      CREATE TABLE global_users (
        uid INTEGER PRIMARY KEY AUTOINCREMENT,
        email_hash TEXT NOT NULL UNIQUE,
        created_at TEXT NOT NULL
      );

      CREATE TABLE identity_map (
        member_id TEXT NOT NULL REFERENCES members(id),
        local_user_id INTEGER NOT NULL,
        uid INTEGER NOT NULL REFERENCES global_users(uid),
        linked_at TEXT NOT NULL,
        PRIMARY KEY (member_id, local_user_id),
        UNIQUE (member_id, uid)
      );
      CREATE INDEX IF NOT EXISTS idx_identity_map_uid ON identity_map (uid);

      CREATE TABLE user_prefs (
        uid INTEGER PRIMARY KEY REFERENCES global_users(uid),
        personalization_enabled INTEGER NOT NULL DEFAULT 0 CHECK (personalization_enabled IN (0, 1)),
        consent_version INTEGER NOT NULL DEFAULT 1 CHECK (consent_version >= 1),
        updated_at TEXT NOT NULL
      );

      CREATE TABLE content_ref (
        content_id TEXT PRIMARY KEY,
        member_id TEXT NOT NULL REFERENCES members(id),
        topic_id TEXT NOT NULL REFERENCES topics(id),
        content_type TEXT NOT NULL CHECK (content_type IN ('video', 'post')),
        duration_seconds REAL NOT NULL DEFAULT 0,
        title TEXT NOT NULL,
        subtitle TEXT NOT NULL DEFAULT '',
        category TEXT NOT NULL DEFAULT '',
        summary TEXT NOT NULL DEFAULT '',
        cover_url TEXT NOT NULL DEFAULT '',
        meta_json TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_content_ref_member_topic ON content_ref (member_id, topic_id);
      CREATE INDEX IF NOT EXISTS idx_content_ref_member_category ON content_ref (member_id, category);

      CREATE TABLE topic_mappings (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        member_id TEXT NOT NULL REFERENCES members(id),
        category TEXT NOT NULL,
        topic_id TEXT NOT NULL REFERENCES topics(id),
        updated_at TEXT NOT NULL,
        UNIQUE (member_id, category)
      );

      CREATE TABLE slots (
        id TEXT PRIMARY KEY,
        member_id TEXT NOT NULL REFERENCES members(id),
        name TEXT NOT NULL,
        page_type TEXT NOT NULL CHECK (page_type IN ('video_feed', 'video_detail', 'post_feed', 'post_detail')),
        placement TEXT NOT NULL,
        spec TEXT NOT NULL,
        width INTEGER NOT NULL,
        height INTEGER NOT NULL,
        enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_slots_member ON slots (member_id);

      CREATE TABLE product_ref (
        product_id TEXT PRIMARY KEY,
        member_id TEXT NOT NULL REFERENCES members(id),
        name TEXT NOT NULL,
        category TEXT NOT NULL DEFAULT '',
        topic_id TEXT NOT NULL REFERENCES topics(id),
        description TEXT NOT NULL DEFAULT '',
        price_cents INTEGER NOT NULL CHECK (price_cents >= 0),
        image_url TEXT NOT NULL DEFAULT '',
        landing_url TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
        synced_at TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_product_ref_member_topic ON product_ref (member_id, topic_id);

      CREATE TABLE product_view_events (
        event_id TEXT PRIMARY KEY,
        uid INTEGER NOT NULL REFERENCES global_users(uid),
        member_id TEXT NOT NULL REFERENCES members(id),
        consent_version INTEGER NOT NULL,
        product_id TEXT NOT NULL REFERENCES product_ref(product_id),
        topic_id TEXT NOT NULL REFERENCES topics(id),
        action TEXT NOT NULL CHECK (action = 'view'),
        occurred_at TEXT NOT NULL,
        business_date TEXT NOT NULL,
        counted INTEGER NOT NULL DEFAULT 0 CHECK (counted IN (0, 1)),
        reason TEXT,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_product_view_uid_time ON product_view_events (uid, occurred_at DESC);
      CREATE INDEX IF NOT EXISTS idx_product_view_uid_product_date ON product_view_events (uid, product_id, business_date);

      CREATE TABLE interest_contributions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        dedupe_key TEXT NOT NULL UNIQUE,
        uid INTEGER NOT NULL REFERENCES global_users(uid),
        consent_version INTEGER NOT NULL,
        member_id TEXT NOT NULL REFERENCES members(id),
        product_id TEXT NOT NULL REFERENCES product_ref(product_id),
        topic_id TEXT NOT NULL REFERENCES topics(id),
        amount INTEGER NOT NULL CHECK (amount > 0),
        business_date TEXT NOT NULL,
        occurred_at TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_interest_uid_version ON interest_contributions (uid, consent_version);
      CREATE INDEX IF NOT EXISTS idx_interest_uid_topic ON interest_contributions (uid, topic_id);
      CREATE INDEX IF NOT EXISTS idx_interest_uid_time ON interest_contributions (uid, occurred_at);

      CREATE TABLE interest_manual_adjustments (
        uid INTEGER NOT NULL REFERENCES global_users(uid),
        topic_id TEXT NOT NULL REFERENCES topics(id),
        manual_weight REAL NOT NULL DEFAULT 0,
        note TEXT NOT NULL DEFAULT '',
        updated_by INTEGER REFERENCES admin_users(id),
        updated_at TEXT NOT NULL,
        PRIMARY KEY (uid, topic_id)
      );

      CREATE TABLE interest_admin_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        uid INTEGER NOT NULL REFERENCES global_users(uid),
        topic_id TEXT,
        action TEXT NOT NULL,
        before_weight REAL,
        after_weight REAL,
        note TEXT NOT NULL DEFAULT '',
        actor_id INTEGER REFERENCES admin_users(id),
        actor_name TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_interest_log_uid ON interest_admin_log (uid, created_at DESC);

      CREATE TABLE campaigns (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        member_id TEXT NOT NULL REFERENCES members(id),
        product_id TEXT NOT NULL REFERENCES product_ref(product_id),
        topic_id TEXT NOT NULL REFERENCES topics(id),
        review_status TEXT NOT NULL CHECK (review_status IN ('DRAFT', 'PENDING_REVIEW', 'APPROVED', 'REJECTED')),
        paused INTEGER NOT NULL DEFAULT 0 CHECK (paused IN (0, 1)),
        start_at TEXT NOT NULL,
        end_at TEXT NOT NULL,
        total_budget_cents INTEGER NOT NULL CHECK (total_budget_cents >= 0),
        spent_cents INTEGER NOT NULL DEFAULT 0 CHECK (spent_cents >= 0),
        impression_reserved_cents INTEGER NOT NULL DEFAULT 0 CHECK (impression_reserved_cents >= 0),
        click_reserved_cents INTEGER NOT NULL DEFAULT 0 CHECK (click_reserved_cents >= 0),
        frequency_per_day INTEGER NOT NULL DEFAULT 3 CHECK (frequency_per_day >= 1),
        priority REAL NOT NULL DEFAULT 0.5 CHECK (priority >= 0 AND priority <= 1),
        creative_version INTEGER NOT NULL DEFAULT 1,
        rejection_note TEXT,
        submitted_at TEXT,
        approved_at TEXT,
        created_by INTEGER REFERENCES admin_users(id),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        CHECK (spent_cents + impression_reserved_cents + click_reserved_cents <= total_budget_cents),
        CHECK (end_at > start_at)
      );
      CREATE INDEX IF NOT EXISTS idx_campaigns_member ON campaigns (member_id);
      CREATE INDEX IF NOT EXISTS idx_campaigns_status ON campaigns (review_status, paused);
      CREATE INDEX IF NOT EXISTS idx_campaigns_product ON campaigns (product_id);

      CREATE TABLE campaign_creatives (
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

      CREATE TABLE campaign_reviews (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        campaign_id INTEGER NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
        actor_id INTEGER REFERENCES admin_users(id),
        actor_role TEXT NOT NULL,
        action TEXT NOT NULL,
        note TEXT NOT NULL DEFAULT '',
        creative_version INTEGER NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_reviews_campaign ON campaign_reviews (campaign_id, created_at);

      CREATE TABLE ad_feedback (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        campaign_id INTEGER NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
        subject_type TEXT NOT NULL CHECK (subject_type IN ('user', 'session')),
        subject_key TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        created_at TEXT NOT NULL,
        UNIQUE (campaign_id, subject_type, subject_key)
      );
      CREATE INDEX IF NOT EXISTS idx_feedback_subject ON ad_feedback (subject_type, subject_key, expires_at);

      CREATE TABLE campaign_frequency (
        campaign_id INTEGER NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
        frequency_key TEXT NOT NULL,
        business_date TEXT NOT NULL,
        reserved_count INTEGER NOT NULL DEFAULT 0 CHECK (reserved_count >= 0),
        impression_count INTEGER NOT NULL DEFAULT 0 CHECK (impression_count >= 0),
        PRIMARY KEY (campaign_id, frequency_key, business_date)
      );

      CREATE TABLE ad_requests (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        decision_no TEXT NOT NULL UNIQUE,
        request_key TEXT NOT NULL UNIQUE,
        status TEXT NOT NULL CHECK (status IN ('FILLED', 'NO_FILL')),
        delivery_id INTEGER,
        member_id TEXT NOT NULL REFERENCES members(id),
        site_session_id TEXT NOT NULL,
        uid INTEGER REFERENCES global_users(uid),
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
      CREATE INDEX IF NOT EXISTS idx_ad_requests_member_time ON ad_requests (member_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_ad_requests_session ON ad_requests (site_session_id, request_id);

      CREATE TABLE ad_deliveries (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        delivery_token TEXT NOT NULL UNIQUE,
        request_key TEXT NOT NULL UNIQUE,
        campaign_id INTEGER NOT NULL REFERENCES campaigns(id),
        creative_id INTEGER NOT NULL,
        creative_version INTEGER NOT NULL,
        member_id TEXT NOT NULL REFERENCES members(id),
        slot_id TEXT NOT NULL REFERENCES slots(id),
        content_id TEXT NOT NULL REFERENCES content_ref(content_id),
        product_id TEXT NOT NULL REFERENCES product_ref(product_id),
        page_topic TEXT NOT NULL,
        uid INTEGER REFERENCES global_users(uid),
        site_session_id TEXT NOT NULL,
        frequency_key TEXT NOT NULL,
        business_date TEXT NOT NULL,
        impression_price_cents INTEGER NOT NULL CHECK (impression_price_cents > 0),
        click_price_cents INTEGER NOT NULL CHECK (click_price_cents > 0),
        status TEXT NOT NULL CHECK (status IN ('PENDING', 'IMPRESSED', 'CLICKED', 'RELEASED')),
        creative_json TEXT NOT NULL,
        landing_url TEXT NOT NULL,
        interest_source_json TEXT NOT NULL DEFAULT '[]',
        personalized INTEGER NOT NULL DEFAULT 0 CHECK (personalized IN (0, 1)),
        expires_at TEXT NOT NULL,
        impression_at TEXT,
        impression_business_date TEXT,
        click_expires_at TEXT,
        first_click_at TEXT,
        click_business_date TEXT,
        click_released_at TEXT,
        released_at TEXT,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_deliveries_pending ON ad_deliveries (status, expires_at);
      CREATE INDEX IF NOT EXISTS idx_deliveries_click_pending ON ad_deliveries (status, click_expires_at);
      CREATE INDEX IF NOT EXISTS idx_deliveries_campaign ON ad_deliveries (campaign_id);
      CREATE INDEX IF NOT EXISTS idx_deliveries_member_impression ON ad_deliveries (member_id, impression_business_date);
      CREATE INDEX IF NOT EXISTS idx_deliveries_session ON ad_deliveries (site_session_id);

      CREATE TABLE billing_ledger (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        delivery_id INTEGER NOT NULL REFERENCES ad_deliveries(id),
        campaign_id INTEGER NOT NULL,
        member_id TEXT NOT NULL,
        slot_id TEXT NOT NULL,
        content_id TEXT NOT NULL,
        creative_id INTEGER NOT NULL,
        creative_version INTEGER NOT NULL,
        kind TEXT NOT NULL CHECK (kind IN ('impression', 'click')),
        unit_price_cents INTEGER NOT NULL CHECK (unit_price_cents > 0),
        amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
        business_date TEXT NOT NULL,
        created_at TEXT NOT NULL,
        UNIQUE (delivery_id, kind)
      );
      CREATE INDEX IF NOT EXISTS idx_ledger_campaign ON billing_ledger (campaign_id);
      CREATE INDEX IF NOT EXISTS idx_ledger_member_date ON billing_ledger (member_id, business_date);
      CREATE INDEX IF NOT EXISTS idx_ledger_kind_date ON billing_ledger (kind, business_date);
    `,
  },
  {
    id: 'ads_003_product_type_interest',
    sql: `
      -- Same-type recommendations: snapshot a product's fine-grained category
      -- (商品类型 / 品类, e.g. 锅具) next to the broad topic on every counted
      -- view. Existing rows are backfilled from product_ref so old profiles
      -- immediately gain type interest.
      ALTER TABLE product_view_events ADD COLUMN category TEXT NOT NULL DEFAULT '';
      ALTER TABLE interest_contributions ADD COLUMN category TEXT NOT NULL DEFAULT '';

      UPDATE product_view_events
      SET category = COALESCE(
        (SELECT p.category FROM product_ref p WHERE p.product_id = product_view_events.product_id), ''
      );
      UPDATE interest_contributions
      SET category = COALESCE(
        (SELECT p.category FROM product_ref p WHERE p.product_id = interest_contributions.product_id), ''
      );

      CREATE INDEX IF NOT EXISTS idx_interest_uid_category
        ON interest_contributions (uid, category);
      CREATE INDEX IF NOT EXISTS idx_product_view_uid_category
        ON product_view_events (uid, category, occurred_at DESC);
    `,
  },
  {
    id: 'ads_004_ecommerce_campaign_submission',
    sql: `
      -- The ecommerce site is the only campaign creation/submission entry.
      -- source_ref makes a retried push idempotent, and review_revision orders
      -- review callbacks so a delayed event cannot overwrite a newer state.
      ALTER TABLE campaigns ADD COLUMN source_ref TEXT;
      ALTER TABLE campaigns ADD COLUMN review_revision INTEGER NOT NULL DEFAULT 1
        CHECK (review_revision >= 1);

      CREATE UNIQUE INDEX IF NOT EXISTS idx_campaigns_source_ref
        ON campaigns (member_id, source_ref)
        WHERE source_ref IS NOT NULL;

      -- Transactional-review outbox: the review decision is committed first,
      -- then the result is delivered to the ecommerce system with retries.
      CREATE TABLE campaign_review_callbacks (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        campaign_id INTEGER NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
        review_revision INTEGER NOT NULL,
        payload_json TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'FAILED', 'DELIVERED')),
        attempts INTEGER NOT NULL DEFAULT 0,
        last_error TEXT,
        next_attempt_at TEXT NOT NULL,
        created_at TEXT NOT NULL,
        delivered_at TEXT,
        UNIQUE (campaign_id, review_revision)
      );
      CREATE INDEX IF NOT EXISTS idx_review_callbacks_due
        ON campaign_review_callbacks (status, next_attempt_at);

      UPDATE admin_users
      SET display_name = '淘宝宝广告会员（只读）'
      WHERE username = 'advertiser' AND display_name = '淘宝宝广告投放商';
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

export function getMigrations(db) {
  return db.prepare('SELECT id, applied_at FROM schema_migrations ORDER BY id').all();
}
