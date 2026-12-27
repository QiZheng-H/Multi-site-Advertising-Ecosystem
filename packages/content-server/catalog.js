import { badRequest, notFound } from '../core/errors.js';
import { transaction } from './db.js';

function parseMeta(metaJson) {
  try {
    return JSON.parse(metaJson || '{}');
  } catch {
    return {};
  }
}

/**
 * Content-site-owned catalogue and local body. This module never reads the ads
 * database; the BFF only sends it local content/session facts.
 */
export function createCatalogService({ db, config }) {
  function siteRow() {
    const row = db.prepare('SELECT * FROM site_meta WHERE id = ?').get(config.siteId);
    if (!row) throw notFound('站点尚未初始化');
    return row;
  }

  function serializeSite(row = siteRow()) {
    return {
      id: row.id,
      name: row.name,
      fullName: row.full_name,
      tagline: row.tagline,
      description: row.description,
      accentColor: row.accent_color,
    };
  }

  function listTopics() {
    return db
      .prepare('SELECT topic_id AS id, label, description, sort_order FROM topics ORDER BY sort_order')
      .all()
      .map((row) => ({
        id: row.id,
        label: row.label,
        description: row.description,
        sortOrder: row.sort_order,
      }));
  }

  function contentSummary(row) {
    if (!row) return null;
    return {
      id: row.content_id,
      siteId: config.siteId,
      memberId: config.siteId,
      siteName: row.site_name || siteRow().name,
      type: row.type,
      title: row.title,
      subtitle: row.subtitle || '',
      category: row.category || '',
      topicId: row.topic_id,
      topicLabel: row.topic_label || undefined,
      topicSort: row.topic_sort,
      summary: row.summary || '',
      coverUrl: row.cover_url || '',
      meta: parseMeta(row.meta_json),
    };
  }

  function contentRowsSql(extraWhere = '', order = 't.sort_order, c.content_id') {
    return `SELECT c.*, t.label AS topic_label, t.sort_order AS topic_sort, m.name AS site_name
            FROM content c
            JOIN topics t ON t.topic_id = c.topic_id
            JOIN site_meta m ON m.id = ?
            ${extraWhere ? `WHERE ${extraWhere}` : ''}
            ORDER BY ${order}`;
  }

  function getContentList(filters = {}) {
    const clauses = [];
    const params = [config.siteId];
    if (filters.topicId) {
      clauses.push('c.topic_id = ?');
      params.push(String(filters.topicId));
    }
    if (filters.type) {
      clauses.push('c.type = ?');
      params.push(String(filters.type));
    }
    if (filters.q) {
      clauses.push('(c.title LIKE ? OR c.summary LIKE ?)');
      const q = `%${filters.q}%`;
      params.push(q, q);
    }
    const sql = contentRowsSql(clauses.join(' AND '));
    return {
      site: serializeSite(),
      topics: listTopics(),
      content: db.prepare(sql).all(...params).map(contentSummary),
    };
  }

  function getContentRow(contentId) {
    return db
      .prepare(
        `SELECT c.*, t.label AS topic_label, t.sort_order AS topic_sort, m.name AS site_name
         FROM content c
         JOIN topics t ON t.topic_id = c.topic_id
         JOIN site_meta m ON m.id = ?
         WHERE c.content_id = ?`,
      )
      .get(config.siteId, contentId);
  }

  function getContentDetail(contentId, session, favorite = false) {
    const row = getContentRow(contentId);
    if (!row) throw notFound('内容不存在');
    const related = db
      .prepare(
        `SELECT c.*, t.label AS topic_label, t.sort_order AS topic_sort, m.name AS site_name
         FROM content c
         JOIN topics t ON t.topic_id = c.topic_id
         JOIN site_meta m ON m.id = ?
         WHERE c.topic_id = ? AND c.content_id <> ?
         ORDER BY c.content_id LIMIT 3`,
      )
      .all(config.siteId, row.topic_id, row.content_id)
      .map(contentSummary);
    return {
      content: {
        ...contentSummary(row),
        body: row.body,
        createdAt: row.created_at,
        favorite: Boolean(favorite),
      },
      site: { id: config.siteId, name: siteRow().name },
      topics: listTopics(),
      related,
      behavior: {
        personalizationEnabled: Boolean(session?.user?.personalizationEnabled),
        consentVersion: session?.user?.consentVersion || null,
      },
    };
  }

  function getFallback(contentId) {
    const current = getContentRow(contentId);
    if (!current) return null;
    let row = db
      .prepare(
        `SELECT c.*, t.label AS topic_label, t.sort_order AS topic_sort, m.name AS site_name
         FROM content c
         JOIN topics t ON t.topic_id = c.topic_id
         JOIN site_meta m ON m.id = ?
         WHERE c.topic_id = ? AND c.content_id <> ?
         ORDER BY CASE WHEN c.type = ? THEN 0 ELSE 1 END, c.content_id
         LIMIT 1`,
      )
      .get(config.siteId, current.topic_id, current.content_id, current.type);
    if (!row) {
      row = db
        .prepare(contentRowsSql('c.content_id <> ?', 'c.content_id'))
        .get(config.siteId, current.content_id);
    }
    if (!row) return null;
    return {
      label: current.type === 'video' ? '推荐视频' : '推荐图文',
      kind: 'inhouse',
      content: contentSummary(row),
      note: '站内自有推荐，不扣广告主预算',
    };
  }

  function contentRefItems() {
    const rows = db.prepare('SELECT c.* FROM content c WHERE c.type IS NOT NULL').all();
    return rows.map((row) => {
      const meta = parseMeta(row.meta_json);
      return {
        contentId: row.content_id,
        type: row.type,
        topicId: row.topic_id,
        durationSeconds: Number(meta.durationSeconds || 0),
        title: row.title,
        subtitle: row.subtitle || '',
        category: row.category,
        summary: row.summary,
        coverUrl: row.cover_url,
        meta,
      };
    });
  }

  /** Apply admin topic_mappings changes returned by ads to the local catalogue metadata. */
  function applyTopicOverrides(refs) {
    if (!Array.isArray(refs) || refs.length === 0) return 0;
    let changed = 0;
    transaction(db, () => {
      const update = db.prepare(
        'UPDATE content SET topic_id = ? WHERE content_id = ? AND topic_id <> ?',
      );
      for (const ref of refs) {
        if (typeof ref?.contentId !== 'string' || typeof ref?.topicId !== 'string') continue;
        changed += Number(update.run(ref.topicId, ref.contentId, ref.topicId).changes);
      }
    });
    return changed;
  }

  function localMeta() {
    return {
      productName: '知投 · 四站广告生态',
      site: serializeSite(),
      topics: listTopics(),
      generatedAt: new Date().toISOString(),
    };
  }

  function requireOwnContent(contentId) {
    const row = getContentRow(contentId);
    if (!row) throw notFound('内容不存在');
    return row;
  }

  return {
    siteRow,
    serializeSite,
    listTopics,
    contentSummary,
    getContentList,
    getContentRow,
    getContentDetail,
    getFallback,
    contentRefItems,
    applyTopicOverrides,
    localMeta,
    requireOwnContent,
  };
}
