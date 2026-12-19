import {
  badRequest,
  conflict,
  forbidden,
  notFound,
  requireInt,
  requireString,
} from '../lib/errors.js';
import { randomId } from '../lib/security.js';
import {
  contentSummary,
  getContentRow,
  getUserRow,
  parseJson,
  requireBackoffice,
  requireContentRow,
  requireSlotRow,
} from './helpers.js';

const PAGE_TYPES = new Set(['book_detail', 'channel_feed', 'article_detail', 'episode_detail']);

/**
 * Public content, site metadata, landing-page metadata and the small admin
 * surface for registering slots, toggling slots and maintaining category →
 * theme mappings.
 */
export function createCatalogService({ db, config, now, interest }) {
  function listSitesBasic() {
    return db
      .prepare(
        `SELECT id, name, full_name, tagline, description, accent_color
         FROM sites ORDER BY CASE id WHEN 'shiyue' THEN 1 WHEN 'zhoubao' THEN 2 WHEN 'shengyu' THEN 3 ELSE 9 END`,
      )
      .all()
      .map((row) => ({
        id: row.id,
        name: row.name,
        fullName: row.full_name,
        tagline: row.tagline,
        description: row.description,
        accentColor: row.accent_color,
      }));
  }

  function serializeSlot(row) {
    return {
      id: row.id,
      siteId: row.site_id,
      name: row.name,
      pageType: row.page_type,
      placement: row.placement,
      spec: row.spec,
      width: row.width,
      height: row.height,
      enabled: Boolean(row.enabled),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  function listSlots(options = {}) {
    const rows = options.includeDisabled
      ? db.prepare('SELECT * FROM slots ORDER BY site_id, id').all()
      : db.prepare('SELECT * FROM slots WHERE enabled = 1 ORDER BY site_id, id').all();
    return rows.map(serializeSlot);
  }

  function listTopics() {
    return db.prepare('SELECT id, label, description, sort_order FROM topics ORDER BY sort_order').all().map((row) => ({
      id: row.id,
      label: row.label,
      description: row.description,
    }));
  }

  function meta() {
    return {
      productName: '知投 · 三站广告联盟',
      sites: listSitesBasic(),
      slots: listSlots(),
      topics: listTopics(),
      pricing: {
        cpmCents: config.cpmCents,
        impressionPriceCents: config.impressionPriceCents,
        reservationSeconds: config.reservationSeconds,
        mediaSharePercent: config.mediaSharePercent,
      },
      ruleVersion: config.ruleVersion,
      interest: {
        windowDays: config.interestWindowDays,
        halfLifeDays: config.interestHalfLifeDays,
        threshold: config.interestThreshold,
        base: 4,
      },
      weights: config.weights,
      generatedAt: now().toISOString(),
    };
  }

  function getSiteContent(siteId, filters = {}) {
    const site = db
      .prepare('SELECT id, name, full_name, tagline, description, accent_color FROM sites WHERE id = ?')
      .get(siteId);
    if (!site) throw notFound('站点不存在');
    const topics = listTopics();
    const clauses = ['c.site_id = ?'];
    const params = [siteId];
    if (filters.topicId) {
      clauses.push('c.topic_id = ?');
      params.push(filters.topicId);
    }
    if (filters.type) {
      clauses.push('c.type = ?');
      params.push(filters.type);
    }
    if (filters.q) {
      clauses.push('(c.title LIKE ? OR c.summary LIKE ?)');
      const q = `%${filters.q}%`;
      params.push(q, q);
    }
    const rows = db
      .prepare(
        `SELECT c.*, t.label AS topic_label, s.name AS site_name, t.sort_order AS topic_sort
         FROM content c JOIN topics t ON t.id = c.topic_id JOIN sites s ON s.id = c.site_id
         WHERE ${clauses.join(' AND ')}
         ORDER BY t.sort_order, c.id`,
      )
      .all(...params);
    return {
      site: {
        id: site.id,
        name: site.name,
        fullName: site.full_name,
        tagline: site.tagline,
        description: site.description,
        accentColor: site.accent_color,
      },
      topics,
      content: rows.map((row) => ({ ...contentSummary(row), topicSort: row.topic_sort })),
    };
  }

  function favoriteContentIds(userId) {
    return new Set(
      db.prepare('SELECT content_id FROM favorites WHERE user_id = ?').all(userId).map((row) => row.content_id),
    );
  }

  function getContentDetail(contentId, session) {
    const row = getContentRow(db, contentId);
    if (!row) throw notFound('内容不存在');
    const topics = listTopics();
    const related = db
      .prepare(
        `SELECT c.*, t.label AS topic_label, s.name AS site_name
         FROM content c JOIN topics t ON t.id = c.topic_id JOIN sites s ON s.id = c.site_id
         WHERE c.site_id = ? AND c.topic_id = ? AND c.id <> ?
         ORDER BY c.id LIMIT 3`,
      )
      .all(row.site_id, row.topic_id, row.id);
    const isFavorite =
      session?.kind === 'user' && session.user?.id
        ? Boolean(
            db.prepare('SELECT 1 FROM favorites WHERE user_id = ? AND content_id = ?').get(session.user.id, row.id),
          )
        : false;
    return {
      content: {
        ...contentSummary(row),
        body: row.body,
        meta: parseJson(row.meta_json, {}),
        createdAt: row.created_at,
        favorite: isFavorite,
      },
      site: { id: row.site_id, name: row.site_name },
      topics,
      related: related.map(contentSummary),
      behavior: {
        personalizationEnabled: Boolean(session?.user?.personalizationEnabled),
        consentVersion: session?.user?.consentVersion || null,
      },
    };
  }

  function getLanding(slug) {
    if (!/^[a-z0-9][a-z0-9-]*$/i.test(String(slug || ''))) throw notFound('落地页不存在');
    const row = db
      .prepare(
        `SELECT c.id AS campaign_id, c.name AS campaign_name, c.review_status, c.paused, c.topic_id,
                o.name AS advertiser_name, t.label AS topic_label,
                cc.title, cc.body, cc.cta_text, cc.image_url, cr.landing_url,
                s.id AS site_id, s.name AS site_name, sl.name AS slot_name
         FROM campaign_creatives cr
         JOIN campaigns c ON c.id = cr.campaign_id
         JOIN campaign_creatives cc ON cc.campaign_id = c.id AND cc.id = (
           SELECT MIN(cc2.id) FROM campaign_creatives cc2 WHERE cc2.campaign_id = c.id
         )
         JOIN advertiser_orgs o ON o.id = c.advertiser_org_id
         JOIN topics t ON t.id = c.topic_id
         JOIN slots sl ON sl.id = cc.slot_id
         JOIN sites s ON s.id = sl.site_id
         WHERE cr.landing_url = ?
         ORDER BY CASE c.review_status WHEN 'APPROVED' THEN 0 WHEN 'PENDING_REVIEW' THEN 1 ELSE 2 END, c.id
         LIMIT 1`,
      )
      .get(`/landing/${slug}`);
    if (!row) throw notFound('落地页不存在');
    return {
      slug,
      campaignId: row.campaign_id,
      campaignName: row.campaign_name,
      advertiserName: row.advertiser_name,
      topicId: row.topic_id,
      topicLabel: row.topic_label,
      title: row.title,
      body: row.body,
      ctaText: row.cta_text,
      imageUrl: row.image_url,
      siteId: row.site_id,
      siteName: row.site_name,
      slotName: row.slot_name,
      reviewStatus: row.review_status,
      paused: Boolean(row.paused),
    };
  }

  function adminSites(session) {
    requireBackoffice(session, ['admin', 'publisher']);
    let sitesSql = 'SELECT * FROM sites';
    let params = [];
    if (session.user.role === 'publisher') {
      sitesSql += ' WHERE id = ?';
      params = [session.user.siteId];
    }
    sitesSql += ` ORDER BY CASE id WHEN 'shiyue' THEN 1 WHEN 'zhoubao' THEN 2 WHEN 'shengyu' THEN 3 ELSE 9 END`;
    const sites = db.prepare(sitesSql).all(...params);
    return sites.map((site) => {
      const slots = db.prepare('SELECT * FROM slots WHERE site_id = ? ORDER BY id').all(site.id);
      const mappings = db
        .prepare(
          `SELECT m.id, m.site_id, m.category, m.topic_id, m.updated_at, t.label AS topic_label
           FROM topic_mappings m JOIN topics t ON t.id = m.topic_id WHERE m.site_id = ?
           ORDER BY t.sort_order, m.category`,
        )
        .all(site.id);
      return {
        id: site.id,
        name: site.name,
        fullName: site.full_name,
        tagline: site.tagline,
        description: site.description,
        accentColor: site.accent_color,
        slots: slots.map(serializeSlot),
        mappings: mappings.map((row) => ({
          id: row.id,
          siteId: row.site_id,
          category: row.category,
          topicId: row.topic_id,
          topicLabel: row.topic_label,
          updatedAt: row.updated_at,
        })),
        contentCount: db.prepare('SELECT COUNT(*) AS c FROM content WHERE site_id = ?').get(site.id).c,
      };
    });
  }

  function createSlot(session, input = {}) {
    requireBackoffice(session, ['admin', 'publisher']);
    const siteId = requireString(input.siteId, '站点', { min: 1, max: 40 });
    if (!db.prepare('SELECT id FROM sites WHERE id = ?').get(siteId)) throw badRequest('INVALID_SITE', '站点不存在');
    if (session.user.role === 'publisher' && session.user.siteId !== siteId) {
      throw forbidden('站长只能为自己的站点登记广告位');
    }
    const pageType = requireString(input.pageType, '页面类型', { min: 1, max: 40 });
    if (!PAGE_TYPES.has(pageType)) throw badRequest('INVALID_PAGE_TYPE', '广告位页面类型无效');
    const name = requireString(input.name, '广告位名称', { min: 2, max: 80 });
    const placement = requireString(input.placement, '广告位位置', { min: 2, max: 80 });
    const spec = requireString(input.spec, '素材规格', { min: 2, max: 80 });
    const width = requireInt(input.width, '宽度', { min: 1, max: 10000 });
    const height = requireInt(input.height, '高度', { min: 1, max: 10000 });
    const enabled = input.enabled === false ? 0 : 1;
    let id = randomId(3);
    if (input.id) {
      id = requireString(input.id, '广告位编号', { min: 3, max: 60 });
      if (!/^[a-z0-9][a-z0-9_-]*$/.test(id)) {
        throw badRequest('INVALID_ID', '广告位编号仅支持小写字母、数字、下划线和连字符');
      }
    } else {
      id = `${siteId}_${pageType}_${id}`;
    }
    if (db.prepare('SELECT 1 FROM slots WHERE id = ?').get(id)) throw conflict('SLOT_EXISTS', '广告位编号已存在');
    const nowIso = now().toISOString();
    db.prepare(
      `INSERT INTO slots (id, site_id, name, page_type, placement, spec, width, height, enabled, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(id, siteId, name, pageType, placement, spec, width, height, enabled, nowIso, nowIso);
    return serializeSlot(requireSlotRow(db, id));
  }

  function updateSlot(session, slotId, input = {}) {
    requireBackoffice(session, ['admin', 'publisher']);
    const current = requireSlotRow(db, slotId);
    if (session.user.role === 'publisher' && current.site_id !== session.user.siteId) {
      throw forbidden('站长只能修改本站广告位');
    }
    const next = {
      name: input.name !== undefined ? requireString(input.name, '广告位名称', { min: 2, max: 80 }) : current.name,
      placement: input.placement !== undefined ? requireString(input.placement, '广告位位置', { min: 2, max: 80 }) : current.placement,
      spec: input.spec !== undefined ? requireString(input.spec, '素材规格', { min: 2, max: 80 }) : current.spec,
      width: input.width !== undefined ? requireInt(input.width, '宽度', { min: 1, max: 10000 }) : current.width,
      height: input.height !== undefined ? requireInt(input.height, '高度', { min: 1, max: 10000 }) : current.height,
      enabled: input.enabled !== undefined ? (input.enabled ? 1 : 0) : current.enabled,
    };
    if (input.enabled !== undefined && typeof input.enabled !== 'boolean') {
      throw badRequest('INVALID_INPUT', 'enabled 必须为布尔值');
    }
    if (session.user.role === 'publisher' && input.placement !== undefined) {
      throw forbidden('站长不能修改平台分配的广告位位置');
    }
    const nowIso = now().toISOString();
    db.prepare(
      `UPDATE slots SET name = ?, placement = ?, spec = ?, width = ?, height = ?, enabled = ?, updated_at = ? WHERE id = ?`,
    ).run(next.name, next.placement, next.spec, next.width, next.height, next.enabled, nowIso, slotId);
    return serializeSlot(requireSlotRow(db, slotId));
  }

  function updateMapping(session, mappingId, input = {}) {
    requireBackoffice(session, ['admin']);
    const mapping = db.prepare('SELECT * FROM topic_mappings WHERE id = ?').get(mappingId);
    if (!mapping) throw notFound('主题映射不存在');
    const topicId = requireString(input.topicId, '主题', { min: 1, max: 40 });
    if (!db.prepare('SELECT id FROM topics WHERE id = ?').get(topicId)) {
      throw badRequest('INVALID_TOPIC', '主题不存在');
    }
    const nowIso = now().toISOString();
    let affected = 0;
    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare('UPDATE topic_mappings SET topic_id = ?, updated_at = ? WHERE id = ?').run(topicId, nowIso, mappingId);
      const update = db
        .prepare('UPDATE content SET topic_id = ? WHERE site_id = ? AND category = ?')
        .run(topicId, mapping.site_id, mapping.category);
      affected = Number(update.changes);
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
    return {
      id: mappingId,
      siteId: mapping.site_id,
      category: mapping.category,
      topicId,
      affectedContent: affected,
      updatedAt: nowIso,
    };
  }

  return {
    meta,
    listSitesBasic,
    listSlots,
    serializeSlot,
    listTopics,
    getSiteContent,
    getContentDetail,
    favoriteContentIds,
    getLanding,
    adminSites,
    createSlot,
    updateSlot,
    updateMapping,
  };
}
