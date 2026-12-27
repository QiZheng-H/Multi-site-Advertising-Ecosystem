import { MERCHANT_USERS, PRODUCTS, READERS, TOPICS } from '../demo-data/seed-data.js';
import { hashPassword, normalizeEmail } from '../core/security.js';
import { transaction } from './db.js';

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
    return { seeded: false, reason: 'already-seeded' };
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
        nowIso,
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
  });
  return { seeded: true, summary: { users: userCount, products: productCount, topics: TOPICS.length } };
}

export function clearAllData(db) {
  db.exec('PRAGMA foreign_keys = OFF;');
  try {
    db.exec('BEGIN IMMEDIATE;');
    for (const table of ['sessions', 'products', 'users', 'topics', 'site_meta']) {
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
