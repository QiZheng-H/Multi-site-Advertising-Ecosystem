import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ADMIN_USERS,
  MEDIA_CONTENT,
  MEMBERS,
  PRODUCTS,
  READERS,
  SEED_CAMPAIGN_PLAN,
  SLOTS,
  TOPICS,
} from '../../../packages/demo-data/seed-data.js';
import { openDatabase, transaction } from './db.js';
import { hashPassword, hmacSha256, normalizeEmail } from '../../../packages/core/security.js';
import { addDaysToDate, businessDateOf, endOfBeijingDay, startOfBeijingDay } from '../../../packages/core/time.js';
import { loadConfig } from './config.js';
import { siteKeyHash } from './services/site-auth.js';

/**
 * Seed the ads authority. Reader passwords and plaintext emails live only in
 * each member site; here a reader is just an HMAC email hash plus a uid.
 */
export function seedDatabase(db, { now = new Date(), config, reset = false } = {}) {
  if (reset) clearAllData(db);
  if (db.prepare('SELECT COUNT(*) AS c FROM global_users').get().c > 0) {
    return { seeded: false, reason: 'already-seeded' };
  }
  const nowIso = now.toISOString();
  const today = businessDateOf(now);
  const passwordCache = new Map();
  const baseUrls = config.memberBaseUrls || {};
  const memberBase = Object.fromEntries(MEMBERS.map((member) => [member.id, baseUrls[member.id] || '']));
  for (const [id, value] of Object.entries(memberBase)) {
    if (!value) throw new Error(`种子缺少会员 ${id} 的 base_url`);
  }
  let summary = null;

  transaction(db, () => {
    for (const member of MEMBERS) {
      db.prepare(
        `INSERT INTO members (id, name, full_name, kind, tagline, description, accent_color,
                              site_key_hash, base_url, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)`,
      ).run(
        member.id,
        member.name,
        member.fullName,
        member.kind,
        member.tagline,
        member.description,
        member.accentColor,
        siteKeyHash(config.siteKeys[member.id]),
        memberBase[member.id],
        nowIso,
        nowIso,
      );
    }
    for (const topic of TOPICS) {
      db.prepare('INSERT INTO topics (id, label, description, sort_order) VALUES (?, ?, ?, ?)').run(
        topic.id,
        topic.label,
        topic.description,
        topic.sortOrder,
      );
    }
    for (const slot of SLOTS) {
      db.prepare(
        `INSERT INTO slots (id, member_id, name, page_type, placement, spec, width, height, enabled, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
      ).run(
        slot.id,
        slot.memberId,
        slot.name,
        slot.pageType,
        slot.placement,
        slot.spec,
        slot.width,
        slot.height,
        nowIso,
        nowIso,
      );
    }

    // Product snapshots mirrored from Taobaobao (seed-time direct insert).
    const insertProduct = db.prepare(
      `INSERT INTO product_ref (product_id, member_id, name, category, topic_id, description, price_cents,
                                image_url, landing_url, status, synced_at, created_at, updated_at)
       VALUES (?, 'taobaobao', ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?)`,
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
        `${memberBase.taobaobao}${product.imagePath}`,
        `${memberBase.taobaobao}/products/${product.productId}`,
        nowIso,
        createdAt,
        nowIso,
      );
    }

    const insertContentRef = db.prepare(
      `INSERT INTO content_ref
        (content_id, member_id, topic_id, content_type, duration_seconds, title, subtitle, category,
         summary, cover_url, meta_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const item of MEDIA_CONTENT) {
      const publishedAt = new Date(now.getTime() - (item.publishedDaysAgo ?? 0) * 24 * 60 * 60 * 1000).toISOString();
      const meta = {
        author: item.author,
        publishedAt,
        ...(item.type === 'video' ? { durationSeconds: item.durationSeconds || 0, uploader: item.author } : {}),
      };
      const coverUrl = item.coverPath || `/media/covers/${item.id}.svg`;
      insertContentRef.run(
        item.id,
        item.memberId,
        item.topicId,
        item.type,
        item.durationSeconds || 0,
        item.title,
        item.subtitle || '',
        item.category,
        item.summary,
        coverUrl,
        JSON.stringify(meta),
        nowIso,
        nowIso,
      );
    }

    const adminIds = new Map();
    let adminCount = 0;
    for (const user of ADMIN_USERS) {
      const emailHash = hmacSha256(config.emailHashSecret, normalizeEmail(user.email));
      let hash = passwordCache.get(user.password);
      if (!hash) {
        hash = hashPassword(user.password);
        passwordCache.set(user.password, hash);
      }
      const inserted = db
        .prepare(
          `INSERT INTO admin_users (username, display_name, role, member_id, email_hash, password_hash, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(user.username, user.displayName, user.role, user.memberId || null, emailHash, hash, nowIso);
      adminIds.set(user.username, Number(inserted.lastInsertRowid));
      adminCount += 1;
    }
    const adminId = adminIds.get('admin');

    // Seeded readers get prefs + a consistent identity_map so the demo starts
    // with the same global uid across taobaobao, bilili and weibobo.
    let readerCount = 0;
    READERS.forEach((reader, index) => {
      const uid = index + 1;
      const emailHash = hmacSha256(config.emailHashSecret, normalizeEmail(reader.email));
      db.prepare('INSERT INTO global_users (uid, email_hash, created_at) VALUES (?, ?, ?)').run(uid, emailHash, nowIso);
      db.prepare(
        `INSERT INTO user_prefs (uid, personalization_enabled, consent_version, updated_at)
         VALUES (?, ?, 1, ?)`,
      ).run(uid, reader.personalizationEnabled ? 1 : 0, nowIso);
      for (const member of MEMBERS) {
        db.prepare(
          'INSERT INTO identity_map (member_id, local_user_id, uid, linked_at) VALUES (?, ?, ?, ?)',
        ).run(member.id, uid, uid, nowIso);
      }
      readerCount += 1;
    });

    const productById = new Map(PRODUCTS.map((product) => [product.productId, product]));
    const startAt = startOfBeijingDay(today).toISOString();
    const endAt = endOfBeijingDay(addDaysToDate(today, 30)).toISOString();
    const insertCampaign = db.prepare(
      `INSERT INTO campaigns (name, member_id, product_id, topic_id, review_status, paused, start_at, end_at,
                              total_budget_cents, spent_cents, impression_reserved_cents, click_reserved_cents,
                              frequency_per_day, priority, creative_version, rejection_note, submitted_at,
                              approved_at, created_by, created_at, updated_at)
       VALUES (?, 'taobaobao', ?, ?, ?, ?, ?, ?, ?, 0, 0, 0, ?, ?, 1, NULL, ?, ?, ?, ?, ?)`,
    );
    const insertCreative = db.prepare(
      `INSERT INTO campaign_creatives (campaign_id, slot_id, title, body, cta_text, landing_url, image_url, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const insertReview = db.prepare(
      `INSERT INTO campaign_reviews (campaign_id, actor_id, actor_role, action, note, creative_version, created_at)
       VALUES (?, ?, ?, ?, ?, 1, ?)`,
    );
    let creativeCount = 0;
    let campaignCount = 0;
    for (const plan of SEED_CAMPAIGN_PLAN) {
      const product = productById.get(plan.productId);
      if (!product) continue;
      const submittedAt = plan.reviewStatus === 'DRAFT' ? null : nowIso;
      const approvedAt = plan.reviewStatus === 'APPROVED' ? nowIso : null;
      const inserted = insertCampaign.run(
        `${product.name} · 商品推广`,
        plan.productId,
        product.topicId,
        plan.reviewStatus,
        plan.paused ? 1 : 0,
        startAt,
        endAt,
        plan.totalBudgetCents,
        plan.frequencyPerDay,
        plan.priority,
        submittedAt,
        approvedAt,
        adminIds.get('advertiser') || null,
        nowIso,
        nowIso,
      );
      const campaignId = Number(inserted.lastInsertRowid);
      campaignCount += 1;
      for (const slot of SLOTS) {
        insertCreative.run(
          campaignId,
          slot.id,
          product.name,
          product.description.slice(0, 140),
          '去淘宝宝看看',
          `${memberBase.taobaobao}/products/${product.productId}`,
          `${memberBase.taobaobao}${product.imagePath}`,
          nowIso,
          nowIso,
        );
        creativeCount += 1;
      }
      if (submittedAt) insertReview.run(campaignId, adminIds.get('advertiser'), 'advertiser', 'SUBMITTED', '提交审核', nowIso);
      if (plan.reviewStatus === 'APPROVED') {
        insertReview.run(campaignId, adminId, 'admin', 'APPROVED', '商品、素材、落地页与投放范围检查通过。', approvedAt || nowIso);
        if (plan.paused) {
          insertReview.run(campaignId, adminId, 'admin', 'PAUSED', '平台巡检后暂停，等待投放商确认。', nowIso);
        }
      }
    }
    summary = {
      today,
      admins: adminCount,
      readers: readerCount,
      productRefs: PRODUCTS.length,
      contentRefs: MEDIA_CONTENT.length,
      campaigns: campaignCount,
      slots: SLOTS.length,
      creatives: creativeCount,
      campaignsStartAt: startAt,
    };
  });
  return { seeded: true, summary };
}

export function clearAllData(db) {
  db.exec('PRAGMA foreign_keys = OFF;');
  try {
    db.exec('BEGIN IMMEDIATE;');
    for (const table of [
      'billing_ledger',
      'ad_feedback',
      'campaign_frequency',
      'ad_requests',
      'ad_deliveries',
      'campaign_reviews',
      'campaign_creatives',
      'campaigns',
      'interest_admin_log',
      'interest_manual_adjustments',
      'interest_contributions',
      'product_view_events',
      'identity_map',
      'user_prefs',
      'sessions',
      'admin_users',
      'global_users',
      'content_ref',
      'topic_mappings',
      'slots',
      'product_ref',
      'topics',
      'members',
    ]) {
      try {
        db.exec(`DELETE FROM ${table};`);
      } catch {
        // Allow switching from an old schema during local reset.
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

const isCli = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isCli) {
  const config = loadConfig();
  const reset = process.argv.includes('--reset');
  const db = openDatabase(config.databasePath);
  try {
    if (reset) clearAllData(db);
    const result = seedDatabase(db, { now: new Date(), config });
    console.log(result.seeded ? JSON.stringify(result.summary, null, 2) : '广告库已有数据，已跳过种子。');
  } finally {
    db.close();
  }
}
