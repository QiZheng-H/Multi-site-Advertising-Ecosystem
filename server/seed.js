import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ADVERTISER_ORGS,
  CAMPAIGNS,
  CATEGORY_MAP,
  CONTENT,
  SEED_BEHAVIOR,
  SITES,
  SLOTS,
  TOPICS,
  USERS,
} from './seed-data.js';
import { openDatabase, transaction } from './db.js';
import { hashPassword, normalizeEmail } from './lib/security.js';
import {
  addDaysToDate,
  businessDateOf,
  endOfBeijingDay,
  startOfBeijingDay,
} from './lib/time.js';
import { loadConfig } from './config.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const AUDIO_MANIFEST_PATH = path.resolve(HERE, '..', 'web', 'public', 'media', 'audio', 'manifest.json');

function readAudioManifest() {
  try {
    return JSON.parse(fs.readFileSync(AUDIO_MANIFEST_PATH, 'utf8'));
  } catch {
    return {};
  }
}

function contentMeta(definition, now, audioManifest) {
  if (definition.type === 'book') {
    return {
      author: definition.author,
      pages: definition.pages,
      publisher: definition.publisher,
      year: definition.year,
      trialSeconds: 20,
    };
  }
  const publishedAt = new Date(now.getTime() - (definition.publishedDaysAgo ?? 0) * 24 * 60 * 60 * 1000).toISOString();
  if (definition.type === 'article') {
    return {
      author: definition.author,
      role: definition.role,
      readingMinutes: definition.readingMinutes,
      publishedAt,
    };
  }
  const audio = audioManifest[definition.id] || {};
  return {
    showName: definition.showName,
    host: definition.host,
    audioUrl: `/media/audio/${definition.id}.m4a`,
    durationSeconds: Number(audio.durationSeconds || 22),
    publishedAt,
  };
}

export function seedDatabase(db, { now = new Date(), reset = false } = {}) {
  if (reset) clearAllData(db);
  const existing = db.prepare('SELECT COUNT(*) AS count FROM users').get();
  if (existing.count > 0) return { seeded: false, reason: 'already-seeded' };

  const audioManifest = readAudioManifest();
  const today = businessDateOf(now);
  const nowIso = now.toISOString();
  const passwordCache = new Map();

  transaction(db, () => {
    // 1. Orgs, sites, topics, slots, mappings and content.
    for (const org of ADVERTISER_ORGS) {
      db.prepare('INSERT INTO advertiser_orgs (id, name, contact, created_at) VALUES (?, ?, ?, ?)').run(
        org.id,
        org.name,
        org.contact,
        nowIso,
      );
    }
    for (const site of SITES) {
      db.prepare(
        'INSERT INTO sites (id, name, full_name, tagline, description, accent_color, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      ).run(site.id, site.name, site.fullName, site.tagline, site.description, site.accentColor, nowIso);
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
        `INSERT INTO slots (id, site_id, name, page_type, placement, spec, width, height, enabled, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
      ).run(
        slot.id,
        slot.siteId,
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
    const mappingStatement = db.prepare(
      'INSERT INTO topic_mappings (site_id, category, topic_id, updated_at) VALUES (?, ?, ?, ?)',
    );
    for (const [topicId, bySite] of Object.entries(CATEGORY_MAP)) {
      for (const [siteId, categories] of Object.entries(bySite)) {
        for (const category of categories) {
          mappingStatement.run(siteId, category, topicId, nowIso);
        }
      }
    }
    const contentStatement = db.prepare(
      `INSERT INTO content (id, site_id, type, title, subtitle, category, topic_id, summary, body, cover_url, meta_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const item of CONTENT) {
      contentStatement.run(
        item.id,
        item.siteId,
        item.type,
        item.title,
        item.subtitle || '',
        item.category,
        item.topicId,
        item.summary,
        item.body,
        `/media/covers/${item.id}.svg`,
        JSON.stringify(contentMeta(item, now, audioManifest)),
        nowIso,
      );
    }

    // 2. Accounts. Demo accounts share one published password; the scrypt output is
    // cached per distinct password to keep test setup and first boot fast. This is
    // a course fixture, not a recommendation for real account provisioning.
    const passwordHashes = new Map();
    const userIds = {};
    const insertUser = db.prepare(
      `INSERT INTO users (username, email, password_hash, display_name, role, organization_id, site_id,
                          personalization_enabled, consent_version, preferences_updated_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
    );
    for (const user of USERS) {
      let passwordHash = passwordHashes.get(user.password);
      if (!passwordHash) {
        passwordHash = hashPassword(user.password);
        passwordHashes.set(user.password, passwordHash);
      }
      const result = insertUser.run(
        user.username,
        normalizeEmail(user.email),
        passwordHash,
        user.displayName,
        user.role,
        user.organizationId || null,
        user.siteId || null,
        user.personalizationEnabled ? 1 : 0,
        user.personalizationEnabled ? nowIso : null,
        nowIso,
      );
      userIds[user.username] = Number(result.lastInsertRowid);
    }
    const adminId = userIds.admin;

    // 3. Seeded behavior history: two finance readings + one favorite, and one tech listen.
    const contentById = new Map(CONTENT.map((item) => [item.id, item]));
    const insertEvent = db.prepare(
      `INSERT INTO behavior_events (event_id, user_id, consent_version, context, site_id, content_id, topic_id,
                                    action, amount, counted, reason, business_date, meta_json, created_at)
       VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)`,
    );
    const insertContribution = db.prepare(
      `INSERT INTO interest_contributions (user_id, consent_version, site_id, content_id, topic_id, action, amount,
                                           business_date, dedupe_key, created_at)
       VALUES (?, 1, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const insertFavorite = db.prepare('INSERT OR IGNORE INTO favorites (user_id, content_id, created_at) VALUES (?, ?, ?)');
    for (const [username, behaviors] of Object.entries(SEED_BEHAVIOR)) {
      const userId = userIds[username];
      for (const behavior of behaviors) {
        const item = contentById.get(behavior.contentId);
        if (!item) continue;
        const createdAt = new Date(now.getTime() - behavior.hoursAgo * 60 * 60 * 1000).toISOString();
        const eventId = `seed-${username}-${behavior.contentId}-${behavior.action}`;
        const dedupeKey =
          behavior.action === 'favorite'
            ? `favorite:1:user:${userId}:content:${behavior.contentId}`
            : `${behavior.action}:1:user:${userId}:content:${behavior.contentId}:date:${today}`;
        insertEvent.run(
          eventId,
          userId,
          item.siteId,
          item.siteId,
          item.id,
          item.topicId,
          behavior.action,
          behavior.amount,
          '演示种子画像',
          today,
          JSON.stringify({ seeded: true }),
          createdAt,
        );
        insertContribution.run(
          userId,
          item.siteId,
          item.id,
          item.topicId,
          behavior.action,
          behavior.amount,
          today,
          dedupeKey,
          createdAt,
        );
        if (behavior.action === 'favorite') {
          insertFavorite.run(userId, item.id, createdAt);
        }
      }
    }

    // 4. Campaigns, creatives and a readable review history.
    const ownerForOrg = new Map(
      USERS.filter((user) => user.role === 'advertiser').map((user) => [user.organizationId, userIds[user.username]]),
    );
    const insertCampaign = db.prepare(
      `INSERT INTO campaigns (name, advertiser_org_id, topic_id, review_status, paused, start_at, end_at,
                              total_budget_cents, spent_cents, reserved_cents, frequency_per_day, priority,
                              creative_version, rejection_note, submitted_at, approved_at, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?, 1, ?, ?, ?, ?, ?, ?)`,
    );
    const insertCreative = db.prepare(
      `INSERT INTO campaign_creatives (campaign_id, slot_id, title, body, cta_text, landing_url, image_url, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const insertReview = db.prepare(
      `INSERT INTO campaign_reviews (campaign_id, actor_id, actor_role, action, note, creative_version, created_at)
       VALUES (?, ?, ?, ?, ?, 1, ?)`,
    );
    const startAt = startOfBeijingDay(today).toISOString();
    const endAt = endOfBeijingDay(addDaysToDate(today, 30)).toISOString();
    let campaignCount = 0;
    let creativeCount = 0;

    for (const campaign of CAMPAIGNS) {
      const ownerId = ownerForOrg.get(campaign.advertiserOrgId);
      const submittedAt = campaign.submittedDaysAgo !== undefined
        ? new Date(now.getTime() - campaign.submittedDaysAgo * 24 * 60 * 60 * 1000).toISOString()
        : null;
      const createdAt = submittedAt
        ? new Date(Date.parse(submittedAt) - 24 * 60 * 60 * 1000).toISOString()
        : nowIso;
      const approvedAt = campaign.approvedDaysAgo !== undefined
        ? new Date(now.getTime() - campaign.approvedDaysAgo * 24 * 60 * 60 * 1000).toISOString()
        : null;
      const result = insertCampaign.run(
        campaign.name,
        campaign.advertiserOrgId,
        campaign.topicId,
        campaign.reviewStatus,
        campaign.paused ? 1 : 0,
        startAt,
        endAt,
        campaign.totalBudgetCents,
        campaign.frequencyPerDay,
        campaign.priority,
        campaign.rejectionNote || null,
        submittedAt,
        approvedAt,
        ownerId,
        createdAt,
        nowIso,
      );
      const campaignId = Number(result.lastInsertRowid);
      campaignCount += 1;

      for (const creative of campaign.creatives) {
        insertCreative.run(
          campaignId,
          creative.slotId,
          creative.title,
          creative.body,
          creative.ctaText,
          campaign.landingUrl,
          campaign.imageUrl || '',
          nowIso,
          nowIso,
        );
        creativeCount += 1;
      }

      if (submittedAt) {
        insertReview.run(campaignId, ownerId, 'advertiser', 'SUBMITTED', '提交审核', submittedAt);
      }
      if (campaign.reviewStatus === 'APPROVED') {
        insertReview.run(
          campaignId,
          adminId,
          'admin',
          'APPROVED',
          '素材、落地页与投放范围检查通过。',
          approvedAt || nowIso,
        );
        if (campaign.paused) {
          const pausedAt = new Date(now.getTime() - (campaign.pausedDaysAgo ?? 1) * 24 * 60 * 60 * 1000).toISOString();
          insertReview.run(campaignId, adminId, 'admin', 'PAUSED', '平台例行巡检后暂停，等待广告主确认。', pausedAt);
        }
      } else if (campaign.reviewStatus === 'REJECTED') {
        const rejectedAt = new Date(now.getTime() - (campaign.rejectedDaysAgo ?? 1) * 24 * 60 * 60 * 1000).toISOString();
        insertReview.run(
          campaignId,
          adminId,
          'admin',
          'REJECTED',
          campaign.rejectionNote || '素材不符合投放规范。',
          rejectedAt,
        );
      }
    }

    return { campaignCount, creativeCount };
  });

  return {
    seeded: true,
    summary: {
      today,
      users: USERS.length,
      content: CONTENT.length,
      campaigns: CAMPAIGNS.length,
      slots: SLOTS.length,
      campaignsStartAt: startOfBeijingDay(today).toISOString(),
    },
  };
}

export function clearAllData(db) {
  db.exec('PRAGMA foreign_keys = OFF;');
  try {
    db.exec('BEGIN IMMEDIATE;');
    const tables = [
      'billing_ledger',
      'ad_requests',
      'ad_deliveries',
      'campaign_frequency',
      'ad_feedback',
      'campaign_reviews',
      'campaign_creatives',
      'campaigns',
      'favorites',
      'interest_contributions',
      'behavior_events',
      'sessions',
      'content',
      'topic_mappings',
      'slots',
      'users',
      'topics',
      'sites',
      'advertiser_orgs',
    ];
    for (const table of tables) db.exec(`DELETE FROM ${table};`);
    try {
      db.exec('DELETE FROM sqlite_sequence;');
    } catch {
      // sqlite_sequence exists only after an AUTOINCREMENT insert.
    }
    db.exec('COMMIT;');
  } catch (error) {
    db.exec('ROLLBACK;');
    throw error;
  } finally {
    db.exec('PRAGMA foreign_keys = ON;');
  }
}

export function ensureSeeded(db, now = new Date()) {
  return seedDatabase(db, { now });
}

const isCli = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isCli) {
  const config = loadConfig();
  const reset = process.argv.includes('--reset');
  const db = openDatabase(config.databasePath);
  try {
    if (reset) {
      // Delete the file's contents in-place so an already-running process sees a consistent schema.
      clearAllData(db);
    }
    const result = seedDatabase(db, { now: new Date() });
    if (!result.seeded) {
      console.log('数据库已有数据，跳过初始化。使用 npm run reset-demo 可清空并重新载入演示数据。');
    } else {
      console.log('演示数据初始化完成：');
      console.log(JSON.stringify(result.summary, null, 2));
      console.log('注意：曝光、点击、花费与流水的初始值均为 0，报表数据只来自真实接口操作。');
    }
  } finally {
    db.close();
  }
}
