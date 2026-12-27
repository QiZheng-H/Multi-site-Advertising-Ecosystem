import {
  badRequest,
  conflict,
  forbidden,
  notFound,
  requireInt,
  requireString,
  optionalString,
} from '../../../../packages/core/errors.js';
import { randomId } from '../../../../packages/core/security.js';
import {
  ROLE_LABELS,
  requireAdmin,
  requireBackoffice,
  requireSlotRow,
} from './helpers.js';

const PAGE_TYPES = new Set(['video_feed', 'video_detail', 'post_feed', 'post_detail']);
const MEMBER_STATUS = new Set(['active', 'disabled']);
const MEMBER_ORDER = `CASE id WHEN 'taobaobao' THEN 1 WHEN 'bilili' THEN 2 WHEN 'weibobo' THEN 3 ELSE 9 END`;

/**
 * Member metadata, public slots/topics, landing metadata and the small admin
 * surface for member display management, slots and category → topic mappings.
 */
export function createCatalogService({ db, config, now }) {
  function listMemberBasics(options = {}) {
    const rows = options.includeDisabled
      ? db.prepare(`SELECT * FROM members ORDER BY ${MEMBER_ORDER}`).all()
      : db.prepare(`SELECT * FROM members WHERE status = 'active' ORDER BY ${MEMBER_ORDER}`).all();
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      fullName: row.full_name,
      kind: row.kind,
      tagline: row.tagline,
      description: row.description,
      accentColor: row.accent_color,
      baseUrl: row.base_url,
      status: row.status,
    }));
  }

  function serializeSlot(row) {
    return {
      id: row.id,
      memberId: row.member_id,
      siteId: row.member_id,
      memberName: row.member_name,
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
    const where = [];
    const params = [];
    if (!options.includeDisabled) where.push('sl.enabled = 1');
    if (options.memberId) {
      where.push('sl.member_id = ?');
      params.push(options.memberId);
    }
    const sql = `SELECT sl.*, m.name AS member_name, m.status AS member_status
                 FROM slots sl JOIN members m ON m.id = sl.member_id
                 ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
                 ORDER BY ${MEMBER_ORDER.replaceAll('id', 'sl.member_id')}, sl.id`;
    return db.prepare(sql).all(...params).map(serializeSlot);
  }

  function listTopics() {
    return db.prepare('SELECT id, label, description, sort_order FROM topics ORDER BY sort_order').all().map((row) => ({
      id: row.id,
      label: row.label,
      description: row.description,
    }));
  }

  function meta() {
    const members = listMemberBasics();
    const products = db
      .prepare(
        `SELECT p.*, t.label AS topic_label FROM product_ref p
         JOIN topics t ON t.id = p.topic_id WHERE p.status = 'active' ORDER BY p.product_id`,
      )
      .all()
      .map((row) => ({
        productId: row.product_id,
        name: row.name,
        category: row.category,
        topicId: row.topic_id,
        topicLabel: row.topic_label,
        description: row.description,
        priceCents: row.price_cents,
        imageUrl: row.image_url,
        landingUrl: row.landing_url,
        status: row.status,
      }));
    return {
      productName: '知投 · 四站广告生态',
      members,
      sites: members,
      slots: listSlots(),
      topics: listTopics(),
      products,
      pricing: {
        impressionPriceCents: config.impressionPriceCents,
        clickPriceCents: config.clickPriceCents,
        reservationSeconds: config.reservationSeconds,
        clickAttributionSeconds: config.clickAttributionSeconds,
        mediaSharePercent: config.mediaSharePercent,
        mediaShareRate: config.mediaSharePercent,
      },
      ruleVersion: config.ruleVersion,
      interest: {
        windowDays: config.interestWindowDays,
        halfLifeDays: config.interestHalfLifeDays,
        threshold: config.interestThreshold,
        recentHours: config.recentInterestHours,
        productViewWeight: config.productViewWeight,
        base: 4,
      },
      weights: config.weights,
      generatedAt: now().toISOString(),
    };
  }

  function serializeAdminMember(member) {
    const slots = db.prepare('SELECT * FROM slots WHERE member_id = ? ORDER BY id').all(member.id);
    const mappings = db
      .prepare(
        `SELECT m.id, m.member_id, m.category, m.topic_id, m.updated_at, t.label AS topic_label
         FROM topic_mappings m JOIN topics t ON t.id = m.topic_id WHERE m.member_id = ?
         ORDER BY t.sort_order, m.category`,
      )
      .all(member.id);
    const admins = db
      .prepare('SELECT id, username, display_name, role, email_hash FROM admin_users WHERE member_id = ? ORDER BY id')
      .all(member.id);
    return {
      id: member.id,
      name: member.name,
      fullName: member.full_name,
      kind: member.kind,
      tagline: member.tagline,
      description: member.description,
      accentColor: member.accent_color,
      baseUrl: member.base_url,
      status: member.status,
      createdAt: member.created_at,
      updatedAt: member.updated_at,
      slots: slots.map(serializeSlot),
      mappings: mappings.map((row) => ({
        id: row.id,
        memberId: row.member_id,
        siteId: row.member_id,
        category: row.category,
        topicId: row.topic_id,
        topicLabel: row.topic_label,
        updatedAt: row.updated_at,
      })),
      contentCount: db.prepare('SELECT COUNT(*) AS c FROM content_ref WHERE member_id = ?').get(member.id).c,
      adminUsers: admins.map((row) => ({
        id: row.id,
        username: row.username,
        displayName: row.display_name,
        role: row.role,
        roleLabel: ROLE_LABELS[row.role] || row.role,
        emailHashPrefix: String(row.email_hash || '').slice(0, 8),
      })),
      linkedAccountCount: db.prepare('SELECT COUNT(*) AS c FROM identity_map WHERE member_id = ?').get(member.id).c,
    };
  }

  function adminMembers(session) {
    requireBackoffice(session, ['admin', 'publisher']);
    let rows;
    if (session.user.role === 'publisher') {
      rows = db.prepare('SELECT * FROM members WHERE id = ?').all(session.user.memberId);
    } else {
      rows = db.prepare(`SELECT * FROM members ORDER BY ${MEMBER_ORDER}`).all();
    }
    return rows.map(serializeAdminMember);
  }

  // Historical route name kept for the admin SPA.
  function adminSites(session) {
    return adminMembers(session);
  }

  function updateMember(session, memberId, input = {}) {
    requireAdmin(session);
    const member = db.prepare('SELECT * FROM members WHERE id = ?').get(memberId);
    if (!member) throw notFound('会员不存在');
    const next = {
      name: input.name !== undefined ? requireString(input.name, '会员名称', { min: 1, max: 60 }) : member.name,
      fullName: input.fullName !== undefined ? optionalString(input.fullName, '会员全称', { min: 0, max: 120 }) : member.full_name,
      tagline: input.tagline !== undefined ? optionalString(input.tagline, '一句话介绍', { min: 0, max: 200 }) : member.tagline,
      description: input.description !== undefined ? optionalString(input.description, '介绍', { min: 0, max: 800 }) : member.description,
      accentColor: input.accentColor !== undefined ? requireString(input.accentColor, '主题色', { min: 3, max: 30 }) : member.accent_color,
      status: input.status !== undefined ? String(input.status) : member.status,
    };
    if (!MEMBER_STATUS.has(next.status)) throw badRequest('INVALID_STATUS', '会员状态只能是 active 或 disabled');
    db.prepare(
      `UPDATE members SET name = ?, full_name = ?, tagline = ?, description = ?, accent_color = ?, status = ?, updated_at = ?
       WHERE id = ?`,
    ).run(next.name, next.fullName, next.tagline, next.description, next.accentColor, next.status, now().toISOString(), memberId);
    return adminMembers(session).find((item) => item.id === memberId);
  }

  function createSlot(session, input = {}) {
    requireBackoffice(session, ['admin', 'publisher']);
    const memberId = requireString(input.memberId ?? input.siteId, '会员', { min: 1, max: 40 });
    const member = db.prepare('SELECT * FROM members WHERE id = ?').get(memberId);
    if (!member) throw badRequest('INVALID_MEMBER', '会员不存在');
    if (member.kind !== 'media') throw badRequest('INVALID_MEMBER', '只有媒体会员可以拥有广告位');
    if (session.user.role === 'publisher' && session.user.memberId !== memberId) {
      throw forbidden('广告位提供者只能为自己所属媒体登记广告位');
    }
    const pageType = requireString(input.pageType, '页面类型', { min: 1, max: 40 });
    if (!PAGE_TYPES.has(pageType)) throw badRequest('INVALID_PAGE_TYPE', '广告位页面类型无效');
    const name = requireString(input.name, '广告位名称', { min: 2, max: 80 });
    const placement = requireString(input.placement, '广告位位置', { min: 2, max: 80 });
    const spec = requireString(input.spec, '素材规格', { min: 2, max: 80 });
    const width = requireInt(input.width, '宽度', { min: 1, max: 10000 });
    const height = requireInt(input.height, '高度', { min: 1, max: 10000 });
    const enabled = input.enabled === false ? 0 : 1;
    let id;
    if (input.id) {
      id = requireString(input.id, '广告位编号', { min: 3, max: 60 });
      if (!/^[a-z0-9][a-z0-9_-]*$/.test(id)) {
        throw badRequest('INVALID_ID', '广告位编号仅支持小写字母、数字、下划线和连字符');
      }
    } else {
      id = `${memberId}_${pageType}_${randomId(3)}`;
    }
    if (db.prepare('SELECT 1 FROM slots WHERE id = ?').get(id)) throw conflict('SLOT_EXISTS', '广告位编号已存在');
    const nowIso = now().toISOString();
    db.prepare(
      `INSERT INTO slots (id, member_id, name, page_type, placement, spec, width, height, enabled, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(id, memberId, name, pageType, placement, spec, width, height, enabled, nowIso, nowIso);
    return serializeSlot(requireSlotRow(db, id));
  }

  function updateSlot(session, slotId, input = {}) {
    requireBackoffice(session, ['admin', 'publisher']);
    const current = requireSlotRow(db, slotId);
    if (session.user.role === 'publisher' && current.member_id !== session.user.memberId) {
      throw forbidden('广告位提供者只能修改本站广告位');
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
      throw forbidden('广告位提供者不能修改平台分配的广告位位置');
    }
    const nowIso = now().toISOString();
    db.prepare(
      `UPDATE slots SET name = ?, placement = ?, spec = ?, width = ?, height = ?, enabled = ?, updated_at = ? WHERE id = ?`,
    ).run(next.name, next.placement, next.spec, next.width, next.height, next.enabled, nowIso, slotId);
    return serializeSlot(requireSlotRow(db, slotId));
  }

  function updateMapping(session, mappingId, input = {}) {
    requireAdmin(session);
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
        .prepare('UPDATE content_ref SET topic_id = ?, updated_at = ? WHERE member_id = ? AND category = ?')
        .run(topicId, nowIso, mapping.member_id, mapping.category);
      affected = Number(update.changes);
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
    return {
      id: mappingId,
      memberId: mapping.member_id,
      siteId: mapping.member_id,
      category: mapping.category,
      topicId,
      affectedContent: affected,
      updatedAt: nowIso,
    };
  }

  return {
    meta,
    listMemberBasics,
    listMembersBasic: listMemberBasics,
    listSitesBasic: listMemberBasics,
    listSlots,
    serializeSlot,
    listTopics,
    adminMembers,
    adminSites,
    updateMember,
    createSlot,
    updateSlot,
    updateMapping,
  };
}
