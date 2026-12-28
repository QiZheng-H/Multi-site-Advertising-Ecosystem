import {
  MERCHANT_USERS,
  PRODUCTS,
  READERS,
  SEED_CAMPAIGN_PLAN,
  SHOP_ADMIN_USERS,
  SLOTS,
  TOPICS,
} from '../demo-data/seed-data.js';
import { hashPassword, normalizeEmail } from '../core/security.js';
import { transaction } from './db.js';
import { addDaysToDate, businessDateOf, endOfBeijingDay, startOfBeijingDay } from '../core/time.js';

const SITE_META = {
  id: 'taobaobao',
  name: '淘宝宝',
  fullName: '淘宝宝 · 电商',
  tagline: '把喜欢的商品，带进生活',
  description: '淘宝宝是电商会员站：消费者浏览商品、商家管理商品并提交商品广告。',
  accentColor: '#e05b2a',
};

function randomProductId() {
  const bytes = Math.floor(Math.random() * 0xffffff).toString(16).padStart(6, '0');
  return `tb_${Date.now().toString(36)}${bytes}`;
}

/**
 * Seed Taobaobao local data. local_user_id 1..3 are readers (matching the
 * identity_map rows in ads.sqlite); the merchant operator is local user 4 and
 * never receives a global advertising identity.
 */
export function seedDatabase(db, { now = new Date(), reset = false } = {}) {
  if (reset) clearAllData(db);
  if (db.prepare('SELECT COUNT(*) AS c FROM users').get().c > 0) {
    // Databases created before the e-commerce admin role existed are migrated
    // in place and receive the demo administrator on the next seed check.
    const ensuredAdmins = ensureShopAdminAccounts(db, { now });
    const ensuredCampaigns = ensureMerchantCampaigns(db, { now });
    return {
      seeded: false,
      reason: 'already-seeded',
      ensured: { admins: ensuredAdmins, campaigns: ensuredCampaigns },
    };
  }
  const nowIso = now.toISOString();
  const passwordCache = new Map();
  let productCount = 0;
  let userCount = 0;
  transaction(db, () => {
    db.prepare(
      `INSERT INTO site_meta (id, name, full_name, tagline, description, accent_color, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run(SITE_META.id, SITE_META.name, SITE_META.fullName, SITE_META.tagline, SITE_META.description, SITE_META.accentColor, nowIso);
    for (const topic of TOPICS) {
      db.prepare('INSERT INTO topics (topic_id, label, description, sort_order) VALUES (?, ?, ?, ?)').run(
        topic.id,
        topic.label,
        topic.description,
        topic.sortOrder,
      );
    }
    const insertProduct = db.prepare(
      `INSERT INTO products (product_id, name, category, topic_id, description, price_cents, image_url,
                             detail_path, status, sync_status, sync_error, synced_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', 'synced', NULL, ?, ?, ?)`,
    );
    for (const product of PRODUCTS) {
      const createdAt = new Date(now.getTime() - (product.createdDaysAgo ?? 1) * 24 * 60 * 60 * 1000).toISOString();
      insertProduct.run(
        product.productId,
        product.name,
        product.category,
        product.topicId,
        product.description,
        product.priceCents,
        product.imagePath,
        `/products/${product.productId}`,
        nowIso,
        createdAt,
        nowIso,
      );
      productCount += 1;
    }
    const insertUser = db.prepare(
      `INSERT INTO users (email, password_hash, display_name, role, global_uid, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    );
    READERS.forEach((user, index) => {
      let hash = passwordCache.get(user.password);
      if (!hash) {
        hash = hashPassword(user.password);
        passwordCache.set(user.password, hash);
      }
      insertUser.run(normalizeEmail(user.email), hash, user.displayName, 'reader', index + 1, nowIso);
      userCount += 1;
    });
    for (const user of MERCHANT_USERS) {
      let hash = passwordCache.get(user.password);
      if (!hash) {
        hash = hashPassword(user.password);
        passwordCache.set(user.password, hash);
      }
      insertUser.run(normalizeEmail(user.email), hash, user.displayName, 'merchant', null, nowIso);
      userCount += 1;
    }
    for (const user of SHOP_ADMIN_USERS) {
      let hash = passwordCache.get(user.password);
      if (!hash) {
        hash = hashPassword(user.password);
        passwordCache.set(user.password, hash);
      }
      insertUser.run(normalizeEmail(user.email), hash, user.displayName, 'admin', null, nowIso);
      userCount += 1;
    }
    // Seed products belong to the demo merchant. Products created by a
    // merchant account record that account as their owner.
    const owner = db
      .prepare("SELECT local_user_id FROM users WHERE role = 'merchant' ORDER BY local_user_id LIMIT 1")
      .get();
    if (owner) {
      db.prepare('UPDATE products SET owner_user_id = ? WHERE owner_user_id IS NULL').run(owner.local_user_id);
    }
    ensureMerchantCampaigns(db, { now, ownerUserId: owner?.local_user_id });
  });
  return {
    seeded: true,
    summary: { users: userCount, products: productCount, topics: TOPICS.length, admins: SHOP_ADMIN_USERS.length },
  };
}

/** Add the local demo administrator to an existing Taobaobao database if absent. */
export function ensureShopAdminAccounts(db, { now = new Date() } = {}) {
  let inserted = 0;
  const nowIso = now.toISOString();
  for (const user of SHOP_ADMIN_USERS) {
    const email = normalizeEmail(user.email);
    if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(email)) continue;
    db.prepare(
      `INSERT INTO users (email, password_hash, display_name, role, global_uid, status, created_at)
       VALUES (?, ?, ?, 'admin', NULL, 'active', ?)`,
    ).run(email, hashPassword(user.password), user.displayName, nowIso);
    inserted += 1;
  }
  return inserted;
}

/**
 * Backfill the ecommerce-side ledger for the seeded plans. This runs only
 * when the local ledger is empty, so existing databases can migrate from the
 * old "ads directly owns the only copy" implementation without losing the 30
 * demo plans. Platform ids align with the deterministic seed order.
 */
export function ensureMerchantCampaigns(db, { now = new Date(), ownerUserId = null } = {}) {
  const existing = db.prepare('SELECT COUNT(*) AS c FROM merchant_campaigns').get().c;
  if (existing > 0) return 0;
  const owner =
    ownerUserId ??
    db.prepare("SELECT local_user_id FROM users WHERE role = 'merchant' ORDER BY local_user_id LIMIT 1").get()
      ?.local_user_id;
  if (!owner) return 0;
  const productById = new Map(PRODUCTS.map((product) => [product.productId, product]));
  const nowIso = now.toISOString();
  const today = businessDateOf(now);
  const startAt = startOfBeijingDay(today).toISOString();
  const endAt = endOfBeijingDay(addDaysToDate(today, 30)).toISOString();
  const insert = db.prepare(
    `INSERT INTO merchant_campaigns
      (owner_user_id, platform_campaign_id, name, product_id, topic_id, start_at, end_at,
       total_budget_cents, frequency_per_day, priority, creatives_json, review_status,
       submitted_at, approved_at, platform_updated_at, platform_review_revision, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
  );
  let inserted = 0;
  for (const [index, plan] of SEED_CAMPAIGN_PLAN.entries()) {
    const product = productById.get(plan.productId);
    if (!product) continue;
    const creatives = SLOTS.map((slot) => ({
      slotId: slot.id,
      title: product.name,
      body: product.description.slice(0, 140),
      ctaText: '去淘宝宝看看',
      imageUrl: product.imagePath,
    }));
    insert.run(
      owner,
      index + 1,
      `${product.name} · 商品推广`,
      product.productId,
      product.topicId,
      startAt,
      endAt,
      plan.totalBudgetCents,
      plan.frequencyPerDay,
      plan.priority,
      JSON.stringify(creatives),
      plan.reviewStatus,
      plan.reviewStatus === 'DRAFT' ? null : nowIso,
      plan.reviewStatus === 'APPROVED' ? nowIso : null,
      nowIso,
      nowIso,
      nowIso,
    );
    inserted += 1;
  }
  return inserted;
}

export function clearAllData(db) {
  db.exec('PRAGMA foreign_keys = OFF;');
  try {
    db.exec('BEGIN IMMEDIATE;');
    for (const table of ['merchant_campaigns', 'admin_audit_logs', 'sessions', 'products', 'users', 'topics', 'site_meta']) {
      try {
        db.exec(`DELETE FROM ${table};`);
      } catch {
        // Allow switching from an old schema.
      }
    }
    try {
      db.exec('DELETE FROM sqlite_sequence;');
    } catch {
      // sqlite_sequence is absent before the first AUTOINCREMENT insert.
    }
    db.exec('COMMIT;');
  } catch (error) {
    db.exec('ROLLBACK;');
    throw error;
  } finally {
    db.exec('PRAGMA foreign_keys = ON;');
  }
}

export { randomProductId };
