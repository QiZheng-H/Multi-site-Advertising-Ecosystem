import { MEDIA_CONTENT, READERS, TOPICS } from '../demo-data/seed-data.js';
import { hashPassword, normalizeEmail } from '../core/security.js';
import { transaction } from './db.js';

const SITE_META = {
  bilili: {
    id: 'bilili',
    name: 'bilili',
    fullName: 'bilili · 视频',
    tagline: '刷到有趣，也看见所需',
    description: 'bilili 是视频媒体站：推荐流与播放页展示经过审核的商品广告。',
    accentColor: '#19a89b',
  },
  weibobo: {
    id: 'weibobo',
    name: '微博博',
    fullName: '微博博 · 图文',
    tagline: '此刻发生，值得一刷',
    description: '微博博是图文信息流媒体站：首页与正文详情页展示经过审核的商品广告。',
    accentColor: '#c8432f',
  },
};

/**
 * Seed only media-site-owned data: local reader accounts (with local password
 * hashes), sessions schema, topics and video/post content. Ads tables and
 * budget/interest data are never copied here. local_user_id 1..N matches the
 * identity_map rows seeded by ads.sqlite.
 */
export function seedDatabase(db, { siteId, now = new Date(), reset = false } = {}) {
  const site = SITE_META[siteId];
  if (!site) throw new Error(`未知媒体站：${siteId}`);
  if (reset) clearAllData(db);
  if (db.prepare('SELECT COUNT(*) AS c FROM users').get().c > 0) {
    return { seeded: false, reason: 'already-seeded' };
  }
  const nowIso = now.toISOString();
  const passwordCache = new Map();
  let contentCount = 0;
  let userCount = 0;
  transaction(db, () => {
    db.prepare(
      `INSERT INTO site_meta (id, name, full_name, tagline, description, accent_color, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run(site.id, site.name, site.fullName, site.tagline, site.description, site.accentColor, nowIso);
    for (const topic of TOPICS) {
      db.prepare('INSERT INTO topics (topic_id, label, description, sort_order) VALUES (?, ?, ?, ?)').run(
        topic.id,
        topic.label,
        topic.description,
        topic.sortOrder,
      );
    }
    const insertContent = db.prepare(
      `INSERT INTO content
        (content_id, type, title, subtitle, category, topic_id, summary, body, cover_url, meta_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const item of MEDIA_CONTENT.filter((entry) => entry.memberId === siteId)) {
      const publishedAt = new Date(now.getTime() - (item.publishedDaysAgo ?? 0) * 24 * 60 * 60 * 1000).toISOString();
      const meta = {
        author: item.author,
        publishedAt,
        ...(item.type === 'video' ? { durationSeconds: item.durationSeconds || 0, uploader: item.author } : {}),
      };
      const coverUrl = item.coverPath || `/media/covers/${item.id}.svg`;
      insertContent.run(
        item.id,
        item.type,
        item.title,
        item.subtitle || '',
        item.category,
        item.topicId,
        item.summary,
        item.body,
        coverUrl,
        JSON.stringify(meta),
        nowIso,
      );
      contentCount += 1;
    }
    const insertUser = db.prepare(
      `INSERT INTO users (email, password_hash, display_name, role, global_uid, created_at)
       VALUES (?, ?, ?, 'reader', ?, ?)`,
    );
    READERS.forEach((user, index) => {
      let hash = passwordCache.get(user.password);
      if (!hash) {
        hash = hashPassword(user.password);
        passwordCache.set(user.password, hash);
      }
      insertUser.run(normalizeEmail(user.email), hash, user.displayName, index + 1, nowIso);
      userCount += 1;
    });
  });
  return {
    seeded: true,
    summary: { siteId, users: userCount, content: contentCount, topics: TOPICS.length },
  };
}

export function clearAllData(db) {
  db.exec('PRAGMA foreign_keys = OFF;');
  try {
    db.exec('BEGIN IMMEDIATE;');
    for (const table of ['sessions', 'users', 'content', 'topics', 'site_meta']) {
      try {
        db.exec(`DELETE FROM ${table};`);
      } catch {
        // Allow switching from an old schema.
      }
    }
    try {
      db.exec('DELETE FROM sqlite_sequence;');
    } catch {
      // sqlite_sequence exists only after AUTOINCREMENT inserts.
    }
    db.exec('COMMIT;');
  } catch (error) {
    db.exec('ROLLBACK;');
    throw error;
  } finally {
    db.exec('PRAGMA foreign_keys = ON;');
  }
}
