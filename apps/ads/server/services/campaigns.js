import {
  badRequest,
  conflict,
  forbidden,
  notFound,
  requireString,
  optionalString,
  requireInt,
  requireNumber,
} from '../../../../packages/core/errors.js';
import {
  endOfBeijingDay,
  startOfBeijingDay,
} from '../../../../packages/core/time.js';
import {
  ensureObject,
  getProductRow,
  getSlotRow,
  requireBackoffice,
} from './helpers.js';

export const EFFECTIVE_STATUS_LABELS = {
  DRAFT: '草稿',
  PENDING_REVIEW: '待审核',
  APPROVED: '已通过',
  REJECTED: '已驳回',
  PAUSED: '已暂停',
  SCHEDULED: '待开始',
  ACTIVE: '投放中',
  ENDED: '已结束',
};

function normalizeDateBoundary(value, field, mode) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw badRequest('INVALID_INPUT', `${field} 不能为空`);
  }
  const trimmed = value.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const parsed = Date.parse(`${trimmed}T00:00:00Z`);
    if (Number.isNaN(parsed)) throw badRequest('INVALID_INPUT', `${field} 日期无效`);
    return (mode === 'start' ? startOfBeijingDay(trimmed) : endOfBeijingDay(trimmed)).toISOString();
  }
  const parsed = Date.parse(trimmed);
  if (Number.isNaN(parsed)) throw badRequest('INVALID_INPUT', `${field} 时间无效`);
  return new Date(parsed).toISOString();
}

export function validateImageUrl(value) {
  if (value === undefined || value === null || value === '') return '';
  const text = requireString(value, 'imageUrl', { min: 1, max: 500 });
  if (/^\/media\/[A-Za-z0-9_./-]+$/.test(text) && !text.includes('..')) return text;
  let url;
  try {
    url = new URL(text);
  } catch {
    throw badRequest('INVALID_IMAGE_URL', '图片素材需为 /media/... 站内资源或 http(s) 地址');
  }
  if (!['http:', 'https:'].includes(url.protocol)) {
    throw badRequest('INVALID_IMAGE_URL', '图片素材只支持站内 /media/... 或 http(s) 地址');
  }
  return url.toString();
}

/**
 * Shared campaign body validation for both entry points (Taobaobao merchant
 * BFF and the ads advertiser backoffice). There is deliberately no topicId or
 * landingUrl field: the server derives both from the bound product_ref.
 */
export function validateCampaignInput(db, input, config) {
  ensureObject(input);
  const name = requireString(input.name, '计划名称', { min: 2, max: 80 });
  const productId = requireString(input.productId, 'productId', { min: 1, max: 120 });
  const product = getProductRow(db, productId);
  if (!product) throw badRequest('INVALID_PRODUCT', '绑定商品不存在，商品需先同步到广告平台');
  if (product.member_id !== 'taobaobao') throw badRequest('INVALID_PRODUCT', '广告计划只能绑定淘宝宝商品');
  if (product.status !== 'active') throw badRequest('PRODUCT_INACTIVE', '只能为已上架且已同步的商品创建广告');
  const topicId = product.topic_id;
  if (input.topicId !== undefined && input.topicId !== null && input.topicId !== '' && input.topicId !== topicId) {
    throw badRequest('TOPIC_MISMATCH', '广告主题必须由绑定的商品推导，不能另填无关主题');
  }

  const startAt = normalizeDateBoundary(input.startAt, '开始时间', 'start');
  const endAt = normalizeDateBoundary(input.endAt, '结束时间', 'end');
  if (Date.parse(endAt) <= Date.parse(startAt)) {
    throw badRequest('INVALID_SCHEDULE', '结束时间必须晚于开始时间');
  }
  const totalBudgetCents = requireInt(input.totalBudgetCents, '总预算', { min: 0, max: 1_000_000_000_00 });
  if (totalBudgetCents <= 0) throw badRequest('INVALID_INPUT', '总预算必须大于 0');
  const minimumBudget = (config?.impressionPriceCents ?? 2) + (config?.clickPriceCents ?? 20);
  if (totalBudgetCents < minimumBudget) {
    throw badRequest('BUDGET_TOO_LOW', `总预算至少需要覆盖一次曝光价与一次点击价（${minimumBudget} 分）`);
  }
  const frequencyPerDay = requireInt(input.frequencyPerDay, '频次上限', { min: 1, max: 50 });
  const priority = requireNumber(input.priority, '平台优先级', { min: 0, max: 1 });
  if (!Array.isArray(input.creatives) || input.creatives.length === 0) {
    throw badRequest('INVALID_INPUT', '至少需要为一个广告位提供素材');
  }
  if (input.creatives.length > 24) throw badRequest('INVALID_INPUT', '素材数量过多');
  const seenSlots = new Set();
  const creatives = input.creatives.map((raw, index) => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      throw badRequest('INVALID_INPUT', `第 ${index + 1} 个素材格式无效`);
    }
    const slotId = requireString(raw.slotId, '广告位', { min: 1, max: 100 });
    if (seenSlots.has(slotId)) throw badRequest('INVALID_INPUT', `广告位 ${slotId} 的素材重复`);
    seenSlots.add(slotId);
    const slot = getSlotRow(db, slotId);
    if (!slot) throw badRequest('INVALID_SLOT', `广告位 ${slotId} 不存在`);
    if (slot.member_kind !== 'media') throw badRequest('INVALID_SLOT', '素材只能投放到媒体会员的广告位');
    if (slot.member_status !== 'active') throw badRequest('MEMBER_DISABLED', '素材所属媒体会员已停用');
    if (raw.landingUrl !== undefined && raw.landingUrl !== null && raw.landingUrl !== '' &&
        raw.landingUrl !== product.landing_url) {
      throw badRequest('INVALID_LANDING_URL', '落地页只能由绑定商品的淘宝宝详情地址生成，不能自行填写');
    }
    return {
      slotId,
      title: requireString(raw.title, '素材标题', { min: 2, max: 80 }),
      body: requireString(raw.body, '素材正文', { min: 2, max: 300 }),
      ctaText: requireString(raw.ctaText, '按钮文案', { min: 1, max: 20 }),
      landingUrl: product.landing_url,
      imageUrl: raw.imageUrl === undefined || raw.imageUrl === null || raw.imageUrl === ''
        ? product.image_url
        : validateImageUrl(raw.imageUrl),
    };
  });
  return { name, productId, product, topicId, startAt, endAt, totalBudgetCents, frequencyPerDay, priority, creatives };
}

function creativeSetChanged(existing, next) {
  const left = JSON.stringify(
    existing
      .map((item) => ({
        slotId: item.slot_id,
        title: item.title,
        body: item.body,
        ctaText: item.cta_text,
        landingUrl: item.landing_url,
        imageUrl: item.image_url,
      }))
      .sort((a, b) => a.slotId.localeCompare(b.slotId)),
  );
  const right = JSON.stringify(
    next
      .map((item) => ({ ...item }))
      .sort((a, b) => a.slotId.localeCompare(b.slotId)),
  );
  return left !== right;
}

/**
 * Campaign lifecycle: DRAFT → PENDING_REVIEW → APPROVED/REJECTED.
 * Any edit of an approved campaign sends it back to review.
 */
export function createCampaignService({ db, config, now }) {
  function actorOf(session) {
    if (session?.context === 'member') {
      return {
        kind: 'member',
        role: 'advertiser',
        memberId: session.memberId,
        id: null,
        displayName: '淘宝宝电商系统',
      };
    }
    const user = session?.user || {};
    return {
      kind: 'backoffice',
      role: user.role,
      memberId: user.memberId || null,
      id: user.id ?? null,
      displayName: user.displayName || user.username || '后台用户',
    };
  }

  function requireMemberWriter(session) {
    if (session?.context !== 'member' || session.memberId !== 'taobaobao') {
      throw forbidden('广告计划只能由淘宝宝电商系统统一推送，广告平台后台仅负责审核和投放管理');
    }
    return actorOf(session);
  }

  function assertCampaignAccess(session, { admin = false } = {}) {
    if (session?.context === 'member') {
      if (session.memberId !== 'taobaobao') throw forbidden('只有淘宝宝会员可以管理商品广告');
      return actorOf(session);
    }
    requireBackoffice(session, admin ? ['admin'] : ['admin', 'advertiser']);
    const actor = actorOf(session);
    if (actor.role === 'advertiser' && actor.memberId !== 'taobaobao') {
      throw forbidden('电商广告会员必须绑定淘宝宝会员');
    }
    return actor;
  }

  function effectiveStatus(row) {
    if (row.review_status !== 'APPROVED') return row.review_status;
    const nowMs = now().getTime();
    const start = Date.parse(row.start_at);
    const end = Date.parse(row.end_at);
    if (nowMs < start) return 'SCHEDULED';
    if (nowMs > end) return 'ENDED';
    if (row.paused) return 'PAUSED';
    return 'ACTIVE';
  }

  function serializeCreative(row) {
    return {
      id: row.id,
      slotId: row.slot_id,
      slotName: row.slot_name,
      memberId: row.member_id,
      siteId: row.member_id,
      memberName: row.member_name,
      siteName: row.member_name,
      title: row.title,
      body: row.body,
      ctaText: row.cta_text,
      landingUrl: row.landing_url,
      imageUrl: row.image_url,
    };
  }

  function creativeRows(campaignId) {
    return db
      .prepare(
        `SELECT cc.*, sl.name AS slot_name, sl.member_id, m.name AS member_name
         FROM campaign_creatives cc
         JOIN slots sl ON sl.id = cc.slot_id
         JOIN members m ON m.id = sl.member_id
         WHERE cc.campaign_id = ?
         ORDER BY CASE sl.member_id WHEN 'bilili' THEN 1 WHEN 'weibobo' THEN 2 ELSE 9 END, sl.id`,
      )
      .all(campaignId);
  }

  function getRow(campaignId) {
    return db
      .prepare(
        `SELECT c.*, m.name AS advertiser_name, m.kind AS member_kind, t.label AS topic_label,
                p.name AS product_name, p.status AS product_status, p.landing_url,
                u.display_name AS creator_name
         FROM campaigns c
         JOIN members m ON m.id = c.member_id
         JOIN topics t ON t.id = c.topic_id
         JOIN product_ref p ON p.product_id = c.product_id
         LEFT JOIN admin_users u ON u.id = c.created_by
         WHERE c.id = ?`,
      )
      .get(campaignId);
  }

  function permissionsFor(session, row) {
    const actor = actorOf(session);
    const isAdmin = session?.context !== 'member' && actor.role === 'admin';
    const isOwner = session?.context === 'member' && actor.memberId === row.member_id;
    return {
      canEdit: isOwner,
      canSubmit: isOwner && ['DRAFT', 'REJECTED'].includes(row.review_status),
      canPause: (isAdmin || isOwner) && row.review_status === 'APPROVED' && !row.paused && effectiveStatus(row) !== 'ENDED',
      canResume: (isAdmin || isOwner) && row.review_status === 'APPROVED' && Boolean(row.paused) && effectiveStatus(row) !== 'ENDED',
      canReview: isAdmin && row.review_status === 'PENDING_REVIEW',
    };
  }

  function serializeCampaign(session, row, { detail = false } = {}) {
    const creatives = creativeRows(row.id);
    const reservedCents = row.impression_reserved_cents + row.click_reserved_cents;
    const base = {
      id: row.id,
      name: row.name,
      memberId: row.member_id,
      advertiserOrgId: row.member_id,
      advertiserName: row.advertiser_name,
      memberKind: row.member_kind,
      productId: row.product_id,
      productName: row.product_name,
      productStatus: row.product_status,
      topicId: row.topic_id,
      topicLabel: row.topic_label,
      reviewStatus: row.review_status,
      paused: Boolean(row.paused),
      effectiveStatus: effectiveStatus(row),
      effectiveStatusLabel: EFFECTIVE_STATUS_LABELS[effectiveStatus(row)],
      startAt: row.start_at,
      endAt: row.end_at,
      totalBudgetCents: row.total_budget_cents,
      spentCents: row.spent_cents,
      reservedCents,
      impressionReservedCents: row.impression_reserved_cents,
      clickReservedCents: row.click_reserved_cents,
      remainingCents: row.total_budget_cents - row.spent_cents - reservedCents,
      frequencyPerDay: row.frequency_per_day,
      priority: row.priority,
      creativeVersion: row.creative_version,
      reviewRevision: row.review_revision,
      sourceRef: row.source_ref || null,
      rejectionNote: row.rejection_note,
      submittedAt: row.submitted_at,
      approvedAt: row.approved_at,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      landingUrl: row.landing_url,
      creatives: creatives.map(serializeCreative),
      slotCount: creatives.length,
      permissions: session ? permissionsFor(session, row) : undefined,
    };
    if (!detail) return base;
    const reviews = db
      .prepare(
        `SELECT r.*, u.display_name AS actor_name
         FROM campaign_reviews r LEFT JOIN admin_users u ON u.id = r.actor_id
         WHERE r.campaign_id = ? ORDER BY r.created_at DESC, r.id DESC`,
      )
      .all(row.id)
      .map((review) => ({
        id: review.id,
        actorId: review.actor_id,
        actorName: review.actor_name || (review.actor_role === 'member' ? '淘宝宝电商系统' : '系统'),
        actorRole: review.actor_role,
        action: review.action,
        note: review.note,
        creativeVersion: review.creative_version,
        createdAt: review.created_at,
      }));
    return { ...base, reviews };
  }

  function requireOwnedCampaign(session, campaignId, { admin = false } = {}) {
    const actor = assertCampaignAccess(session, { admin });
    const row = getRow(campaignId);
    if (!row) throw notFound('投放计划不存在');
    if (actor.role === 'advertiser' && row.member_id !== actor.memberId) {
      throw forbidden('只能访问本会员的投放计划');
    }
    return row;
  }

  function getCampaign(session, campaignId) {
    assertCampaignAccess(session);
    const row = getRow(campaignId);
    if (!row) throw notFound('投放计划不存在');
    const actor = actorOf(session);
    if (actor.role === 'advertiser' && row.member_id !== actor.memberId) {
      throw forbidden('只能访问本会员的投放计划');
    }
    return serializeCampaign(session, row, { detail: true });
  }

  function listCampaigns(session, filters = {}) {
    const actor = assertCampaignAccess(session);
    let sql = `SELECT c.*, m.name AS advertiser_name, m.kind AS member_kind, t.label AS topic_label,
                      p.name AS product_name, p.status AS product_status, p.landing_url
               FROM campaigns c
               JOIN members m ON m.id = c.member_id
               JOIN topics t ON t.id = c.topic_id
               JOIN product_ref p ON p.product_id = c.product_id`;
    const where = [];
    const params = [];
    if (actor.role === 'advertiser') {
      where.push('c.member_id = ?');
      params.push(actor.memberId);
    } else if (filters.memberId) {
      where.push('c.member_id = ?');
      params.push(filters.memberId);
    }
    if (filters.productId) {
      where.push('c.product_id = ?');
      params.push(filters.productId);
    }
    if (where.length) sql += ` WHERE ${where.join(' AND ')}`;
    sql += ' ORDER BY c.updated_at DESC, c.id DESC';
    const rows = db.prepare(sql).all(...params);
    let items = rows.map((row) => serializeCampaign(session, row));
    const status = filters.status || filters.effectiveStatus;
    if (status) items = items.filter((item) => item.effectiveStatus === status || item.reviewStatus === status);
    if (filters.q) {
      const q = String(filters.q).toLowerCase();
      items = items.filter(
        (item) =>
          item.name.toLowerCase().includes(q) ||
          item.advertiserName.toLowerCase().includes(q) ||
          item.topicLabel.toLowerCase().includes(q) ||
          (item.productName || '').toLowerCase().includes(q),
      );
    }
    return { items, total: items.length };
  }

  function logReview(campaignId, session, action, note, creativeVersion, at = now().toISOString()) {
    const actor = actorOf(session);
    db.prepare(
      `INSERT INTO campaign_reviews (campaign_id, actor_id, actor_role, action, note, creative_version, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run(campaignId, actor.id ?? null, actor.kind === 'member' ? 'member' : actor.role, action, note || '', creativeVersion, at);
  }

  function writeCreatives(campaignId, creatives, nowIso) {
    const existing = new Map(
      db
        .prepare('SELECT * FROM campaign_creatives WHERE campaign_id = ?')
        .all(campaignId)
        .map((row) => [row.slot_id, row]),
    );
    const requested = new Set(creatives.map((item) => item.slotId));
    for (const creative of creatives) {
      const current = existing.get(creative.slotId);
      if (current) {
        db.prepare(
          `UPDATE campaign_creatives
           SET title = ?, body = ?, cta_text = ?, landing_url = ?, image_url = ?, updated_at = ?
           WHERE id = ?`,
        ).run(creative.title, creative.body, creative.ctaText, creative.landingUrl, creative.imageUrl, nowIso, current.id);
      } else {
        db.prepare(
          `INSERT INTO campaign_creatives (campaign_id, slot_id, title, body, cta_text, landing_url, image_url, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run(
          campaignId,
          creative.slotId,
          creative.title,
          creative.body,
          creative.ctaText,
          creative.landingUrl,
          creative.imageUrl,
          nowIso,
          nowIso,
        );
      }
    }
    for (const [slotId, current] of existing) {
      if (!requested.has(slotId)) {
        db.prepare('DELETE FROM campaign_creatives WHERE id = ?').run(current.id);
      }
    }
  }

  function createCampaign(session, input) {
    const actor = requireMemberWriter(session);
    const sourceRef =
      typeof input?.sourceRef === 'string' && input.sourceRef.trim()
        ? input.sourceRef.trim().slice(0, 160)
        : null;
    if (sourceRef) {
      const existing = db
        .prepare('SELECT id FROM campaigns WHERE member_id = ? AND source_ref = ?')
        .get('taobaobao', sourceRef);
      if (existing) return getCampaign(session, existing.id);
    }
    const data = validateCampaignInput(db, input, config);
    const nowIso = now().toISOString();
    let campaignId;
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = db
        .prepare(
          `INSERT INTO campaigns (name, member_id, product_id, topic_id, review_status, paused, start_at, end_at,
                                  total_budget_cents, spent_cents, impression_reserved_cents, click_reserved_cents,
                                  frequency_per_day, priority, creative_version, rejection_note, submitted_at,
                                  approved_at, created_by, created_at, updated_at, source_ref)
           VALUES (?, 'taobaobao', ?, ?, 'DRAFT', 0, ?, ?, ?, 0, 0, 0, ?, ?, 1, NULL, NULL, NULL, ?, ?, ?, ?)`,
        )
        .run(
          data.name,
          data.productId,
          data.topicId,
          data.startAt,
          data.endAt,
          data.totalBudgetCents,
          data.frequencyPerDay,
          data.priority,
          actor.id ?? null,
          nowIso,
          nowIso,
          sourceRef,
        );
      campaignId = Number(result.lastInsertRowid);
      writeCreatives(campaignId, data.creatives, nowIso);
      logReview(campaignId, session, 'CREATED', '创建投放计划草稿', 1, nowIso);
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
    return getCampaign(session, campaignId);
  }

  function updateCampaign(session, campaignId, input) {
    requireMemberWriter(session);
    const row = requireOwnedCampaign(session, campaignId);
    const data = validateCampaignInput(db, input, config);
    const committed = row.spent_cents + row.impression_reserved_cents + row.click_reserved_cents;
    if (data.totalBudgetCents < committed) {
      throw conflict('BUDGET_BELOW_COMMITTED', '新预算不能低于已花费与已预占金额之和', {
        committedCents: committed,
      });
    }
    const currentCreatives = db.prepare('SELECT * FROM campaign_creatives WHERE campaign_id = ?').all(campaignId);
    const changed = creativeSetChanged(currentCreatives, data.creatives);
    const nowIso = now().toISOString();
    let nextReviewStatus = row.review_status;
    let paused = row.paused;
    let submittedAt = row.submitted_at;
    let approvedAt = row.approved_at;
    let rejectionNote = row.rejection_note;
    let reviewRevision = row.review_revision;
    let actionNote = '修改投放计划草稿';
    let action = 'UPDATED';

    if (row.review_status === 'APPROVED') {
      nextReviewStatus = 'PENDING_REVIEW';
      paused = 0;
      submittedAt = nowIso;
      approvedAt = null;
      rejectionNote = null;
      action = 'UPDATED_NEEDS_REVIEW';
      actionNote = '修改已通过审核的计划，自动重新提交审核';
    } else if (row.review_status === 'PENDING_REVIEW') {
      nextReviewStatus = 'DRAFT';
      submittedAt = null;
      approvedAt = null;
      action = 'WITHDRAWN_FOR_EDIT';
      actionNote = '审核中修改，已撤回为草稿';
    } else if (row.review_status === 'REJECTED') {
      nextReviewStatus = 'DRAFT';
      rejectionNote = null;
      action = 'UPDATED_AFTER_REJECTION';
      actionNote = '驳回后修改，可重新提交审核';
    }
    if (nextReviewStatus !== row.review_status) reviewRevision += 1;

    const version = row.creative_version + (changed ? 1 : 0);
    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare(
        `UPDATE campaigns
         SET name = ?, product_id = ?, topic_id = ?, review_status = ?, paused = ?, start_at = ?, end_at = ?,
             total_budget_cents = ?, frequency_per_day = ?, priority = ?, creative_version = ?,
             rejection_note = ?, submitted_at = ?, approved_at = ?, review_revision = ?, updated_at = ?
         WHERE id = ?`,
      ).run(
        data.name,
        data.productId,
        data.topicId,
        nextReviewStatus,
        paused,
        data.startAt,
        data.endAt,
        data.totalBudgetCents,
        data.frequencyPerDay,
        data.priority,
        version,
        rejectionNote,
        submittedAt,
        approvedAt,
        reviewRevision,
        nowIso,
        campaignId,
      );
      writeCreatives(campaignId, data.creatives, nowIso);
      logReview(campaignId, session, action, actionNote, version, nowIso);
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
    return getCampaign(session, campaignId);
  }

  function submitCampaign(session, campaignId) {
    requireMemberWriter(session);
    const row = requireOwnedCampaign(session, campaignId);
    if (row.review_status === 'APPROVED') throw conflict('ALREADY_APPROVED', '计划已通过审核');
    if (row.review_status === 'PENDING_REVIEW') throw conflict('ALREADY_PENDING', '计划已在审核中');
    const creatives = db.prepare('SELECT * FROM campaign_creatives WHERE campaign_id = ?').all(campaignId);
    if (creatives.length === 0) throw badRequest('MISSING_CREATIVE', '至少需要一个广告位素材才能提交审核');
    const product = getProductRow(db, row.product_id);
    if (!product || product.status !== 'active') {
      throw conflict('PRODUCT_INACTIVE', '绑定商品已下架或尚未同步，不能提交审核');
    }
    if (row.total_budget_cents < config.impressionPriceCents + config.clickPriceCents) {
      throw conflict('BUDGET_TOO_LOW', '总预算不足以覆盖一次曝光价与一次点击价');
    }
    for (const creative of creatives) {
      const slot = getSlotRow(db, creative.slot_id);
      if (!slot || slot.member_kind !== 'media' || slot.member_status !== 'active') {
        throw conflict('INVALID_SLOT', '素材所属广告位不可用');
      }
      if (creative.landing_url !== product.landing_url) {
        throw conflict('INVALID_LANDING_URL', '素材落地页必须为绑定商品的淘宝宝详情地址');
      }
    }
    if (Date.parse(row.end_at) <= now().getTime()) {
      throw conflict('CAMPAIGN_ENDED', '结束时间已过，请修改投放时间后再提交');
    }
    const nowIso = now().toISOString();
    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare(
        `UPDATE campaigns SET review_status = 'PENDING_REVIEW', paused = 0, submitted_at = ?,
         rejection_note = NULL, review_revision = review_revision + 1, updated_at = ? WHERE id = ?`,
      ).run(nowIso, nowIso, campaignId);
      logReview(campaignId, session, 'SUBMITTED', '提交审核', row.creative_version, nowIso);
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
    return getCampaign(session, campaignId);
  }

  function reviewCampaign(session, campaignId, input = {}) {
    requireBackoffice(session, ['admin']);
    const row = getRow(campaignId);
    if (!row) throw notFound('投放计划不存在');
    if (row.review_status !== 'PENDING_REVIEW') {
      throw conflict('NOT_PENDING', '该计划当前不在待审核状态');
    }
    const decision = input.decision;
    if (!['APPROVE', 'REJECT'].includes(decision)) {
      throw badRequest('INVALID_INPUT', 'decision 必须为 APPROVE 或 REJECT');
    }
    const note = optionalString(input.note, '审核意见', { min: 0, max: 500 });
    if (decision === 'REJECT' && !note) throw badRequest('INVALID_INPUT', '驳回时必须填写原因');
    const nowIso = now().toISOString();
    if (decision === 'APPROVE' && Date.parse(row.end_at) <= now().getTime()) {
      throw conflict('CAMPAIGN_ENDED', '计划结束时间已过，无法通过审核');
    }
    const creatives = db.prepare('SELECT * FROM campaign_creatives WHERE campaign_id = ?').all(campaignId);
    if (decision === 'APPROVE' && creatives.length === 0) {
      throw conflict('MISSING_CREATIVE', '计划缺少合规素材，无法通过审核');
    }
    if (decision === 'APPROVE') {
      const product = getProductRow(db, row.product_id);
      if (!product || product.status !== 'active') {
        throw conflict('PRODUCT_INACTIVE', '绑定商品已下架，无法通过审核');
      }
      for (const creative of creatives) {
        if (creative.landing_url !== product.landing_url) {
          throw conflict('INVALID_LANDING_URL', '素材落地页不是绑定商品的淘宝宝详情地址');
        }
        const slot = getSlotRow(db, creative.slot_id);
        if (!slot || slot.member_kind !== 'media' || !slot.enabled) {
          throw conflict('INVALID_SLOT', '素材所属广告位不可用');
        }
      }
    }
    db.exec('BEGIN IMMEDIATE');
    try {
      if (decision === 'APPROVE') {
        db.prepare(
          `UPDATE campaigns SET review_status = 'APPROVED', paused = 0, approved_at = ?, rejection_note = NULL,
           review_revision = review_revision + 1, updated_at = ? WHERE id = ?`,
        ).run(nowIso, nowIso, campaignId);
        logReview(campaignId, session, 'APPROVED', note || '商品、素材、落地页与投放范围检查通过', row.creative_version, nowIso);
      } else {
        db.prepare(
          `UPDATE campaigns SET review_status = 'REJECTED', paused = 0, approved_at = NULL, rejection_note = ?,
           review_revision = review_revision + 1, updated_at = ? WHERE id = ?`,
        ).run(note, nowIso, campaignId);
        logReview(campaignId, session, 'REJECTED', note, row.creative_version, nowIso);
      }
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
    return getCampaign(session, campaignId);
  }

  function setPaused(session, campaignId, input = {}) {
    if (session?.context === 'member') {
      if (session.memberId !== 'taobaobao') throw forbidden('只有淘宝宝会员可以管理商品广告');
    } else {
      requireBackoffice(session, ['admin']);
    }
    const row = requireOwnedCampaign(session, campaignId);
    if (row.review_status !== 'APPROVED') {
      throw conflict('NOT_APPROVED', '只有审核通过的计划可以暂停或恢复');
    }
    if (typeof input.paused !== 'boolean' && !['PAUSE', 'RESUME'].includes(input.action)) {
      throw badRequest('INVALID_INPUT', '请提供 paused 或 action');
    }
    const shouldPause = typeof input.paused === 'boolean' ? input.paused : input.action === 'PAUSE';
    if (Boolean(row.paused) === shouldPause) {
      return getCampaign(session, campaignId);
    }
    const effective = effectiveStatus(row);
    if (effective === 'ENDED' && shouldPause) {
      throw conflict('CAMPAIGN_ENDED', '计划已结束，无需暂停');
    }
    const nowIso = now().toISOString();
    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare('UPDATE campaigns SET paused = ?, updated_at = ? WHERE id = ?').run(shouldPause ? 1 : 0, nowIso, campaignId);
      logReview(
        campaignId,
        session,
        shouldPause ? 'PAUSED' : 'RESUMED',
        optionalString(input.note, '备注', { min: 0, max: 200 }) || (shouldPause ? '暂停投放' : '恢复投放'),
        row.creative_version,
        nowIso,
      );
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
    return getCampaign(session, campaignId);
  }

  function getCampaignRow(campaignId) {
    return getRow(campaignId);
  }

  function serializeCampaignForTest(campaignId) {
    return serializeCampaign(null, getRow(campaignId));
  }

  return {
    effectiveStatus,
    getCampaign,
    getCampaignRow,
    listCampaigns,
    createCampaign,
    updateCampaign,
    submitCampaign,
    reviewCampaign,
    setPaused,
    effectiveStatusLabels: EFFECTIVE_STATUS_LABELS,
    validateCampaignInput,
    validateImageUrl,
    serializeCampaignForTest,
    actorOf,
  };
}
