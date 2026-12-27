import {
  badRequest,
  conflict,
  forbidden,
  notFound,
  requireInt,
  requireString,
} from '../../../../packages/core/errors.js';
import { transaction } from '../db.js';

const CONTENT_TYPES = new Set(['video', 'post']);
const MEDIA_CONTENT_TYPES = { bilili: 'video', weibobo: 'post' };

/**
 * Content sites push only the metadata ads needs (never body/password/session).
 * The site id always comes from authenticated headers, not from the payload.
 */
export function createContentRefService({ db, now }) {
  function sync(siteId, input = {}) {
    const member = db.prepare('SELECT id, kind FROM members WHERE id = ?').get(siteId);
    if (!member) throw notFound('会员不存在');
    if (member.kind !== 'media') throw forbidden('只有媒体会员可以同步内容上下文');
    if (!Array.isArray(input.items)) throw badRequest('INVALID_INPUT', 'items 必须为数组');
    if (input.items.length > 500) throw badRequest('INVALID_INPUT', '单次最多同步 500 条内容');
    const nowIso = now().toISOString();
    let synced = 0;
    transaction(db, () => {
      for (const raw of input.items) {
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
          throw badRequest('INVALID_INPUT', 'content_ref 条目格式无效');
        }
        const contentId = requireString(raw.contentId ?? raw.id, 'contentId', { min: 1, max: 160 });
        const type = requireString(raw.type, 'type', { min: 1, max: 20 });
        if (!CONTENT_TYPES.has(type)) throw badRequest('INVALID_CONTENT_TYPE', '媒体内容类型只能是 video 或 post');
        if (MEDIA_CONTENT_TYPES[siteId] && type !== MEDIA_CONTENT_TYPES[siteId]) {
          throw badRequest('INVALID_CONTENT_TYPE', `${siteId} 只能同步 ${MEDIA_CONTENT_TYPES[siteId]} 类型内容`);
        }
        const suppliedTopicId = requireString(raw.topicId, 'topicId', { min: 1, max: 40 });
        const category = typeof raw.category === 'string' ? raw.category : '';
        const mapping = category
          ? db
              .prepare('SELECT topic_id FROM topic_mappings WHERE member_id = ? AND category = ?')
              .get(siteId, category)
          : null;
        const topicId = mapping?.topic_id || suppliedTopicId;
        if (!db.prepare('SELECT 1 FROM topics WHERE id = ?').get(topicId)) {
          throw badRequest('INVALID_TOPIC', `主题 ${topicId} 不存在`);
        }
        const durationRaw =
          raw.durationSeconds === undefined || raw.durationSeconds === null
            ? Number(raw.meta?.durationSeconds || 0)
            : Number(raw.durationSeconds);
        const durationSeconds = requireInt(Math.round(durationRaw), 'durationSeconds', {
          min: 0,
          max: 86400,
        });
        const title = requireString(raw.title, 'title', { min: 1, max: 200 });
        const existing = db.prepare('SELECT member_id FROM content_ref WHERE content_id = ?').get(contentId);
        if (existing && existing.member_id !== siteId) {
          throw conflict('CONTENT_ID_CONFLICT', 'contentId 已属于其他站点');
        }
        db.prepare(
          `INSERT INTO content_ref
            (content_id, member_id, topic_id, content_type, duration_seconds, title, subtitle, category,
             summary, cover_url, meta_json, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(content_id) DO UPDATE SET
             topic_id = excluded.topic_id,
             content_type = excluded.content_type,
             duration_seconds = excluded.duration_seconds,
             title = excluded.title,
             subtitle = excluded.subtitle,
             category = excluded.category,
             summary = excluded.summary,
             cover_url = excluded.cover_url,
             meta_json = excluded.meta_json,
             updated_at = excluded.updated_at`,
        ).run(
          contentId,
          siteId,
          topicId,
          type,
          durationSeconds,
          title,
          typeof raw.subtitle === 'string' ? raw.subtitle : '',
          category,
          typeof raw.summary === 'string' ? raw.summary : '',
          typeof raw.coverUrl === 'string' ? raw.coverUrl : '',
          JSON.stringify(raw.meta && typeof raw.meta === 'object' ? raw.meta : {}),
          nowIso,
          nowIso,
        );
        synced += 1;
      }
    });
    return {
      synced,
      siteId,
      contentCount: db.prepare('SELECT COUNT(*) AS c FROM content_ref WHERE member_id = ?').get(siteId).c,
      refs: db
        .prepare('SELECT content_id AS contentId, topic_id AS topicId FROM content_ref WHERE member_id = ?')
        .all(siteId),
    };
  }

  return { sync };
}
