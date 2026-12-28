import {
  badRequest,
  conflict,
  forbidden,
  notFound,
  requireInt,
  requireNumber,
  requireString,
} from '../core/errors.js';
import { endOfBeijingDay, startOfBeijingDay } from '../core/time.js';
import { transaction } from './db.js';

export const CAMPAIGN_STATUS_LABELS = {
  DRAFT: '草稿',
  PUSHING: '推送中',
  PUSH_FAILED: '推送失败',
  PENDING_REVIEW: '待平台审核',
  APPROVED: '平台已通过',
  REJECTED: '平台已驳回',
};

const PLATFORM_REVIEW_STATUSES = new Set(['PENDING_REVIEW', 'APPROVED', 'REJECTED']);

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

function normalizeImageUrl(value) {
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

function minimumBudgetCents() {
  const impression = Number.parseInt(process.env.IMPRESSION_PRICE_CENTS ?? '2', 10) || 2;
  const click = Number.parseInt(process.env.CLICK_PRICE_CENTS ?? '20', 10) || 20;
  return impression + click;
}

function parseJson(value, fallback) {
  if (!value) return fallback;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

function shortError(error, fallback = '广告平台暂时不可用，请稍后重试') {
  return String(error?.message || fallback).slice(0, 500);
}

function isTransportFailure(error) {
  return error?.code === 'ADS_UNAVAILABLE' || Number(error?.status) >= 500;
}

/**
 * Taobaobao's merchant campaign book. Merchants only talk to this local
 * service; the BFF is the only caller allowed to push a plan to the ads
 * platform member API. Platform ids and review decisions are mirrored back
 * here for display, but merchant-authored content stays local until pushed.
 */
export function createMerchantCampaignService({ db, config, now, ads, catalog }) {
  const selectSql = `
    SELECT mc.*, p.name AS product_name, p.status AS product_status,
           p.detail_path AS product_detail_path, p.image_url AS product_image_url,
           t.label AS topic_label
    FROM merchant_campaigns mc
    JOIN products p ON p.product_id = mc.product_id
    JOIN topics t ON t.topic_id = mc.topic_id
  `;

  function ownerIdOf(session) {
    if (!session?.user || session.user.role !== 'merchant' || !session.userId) {
      throw forbidden('只有淘宝宝商家操作员可以访问商家广告');
    }
    return Number(session.userId);
  }

  function rawRow(id) {
    const numeric = Number(id);
    if (!Number.isInteger(numeric) || numeric <= 0) throw notFound('广告计划不存在');
    return db.prepare(`${selectSql} WHERE mc.id = ?`).get(numeric);
  }

  function ownedRow(session, id) {
    const ownerId = ownerIdOf(session);
    const row = rawRow(id);
    if (!row || row.owner_user_id !== ownerId) throw notFound('广告计划不存在');
    return row;
  }

  function landingUrlOf(row) {
    return `${config.publicBaseUrl}${row.product_detail_path}`;
  }

  function normalizeInput(session, input) {
    const ownerId = ownerIdOf(session);
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
      throw badRequest('INVALID_INPUT', '广告计划内容格式无效');
    }
    const name = requireString(input.name, '计划名称', { min: 2, max: 80 });
    const productId = requireString(input.productId, 'productId', { min: 1, max: 120 });
    let product;
    try {
      product = catalog.getProduct(productId);
    } catch {
      throw badRequest('INVALID_PRODUCT', '绑定商品不存在');
    }
    if (product.ownerUserId !== ownerId) {
      throw forbidden('只能为自己名下的商品创建投放计划');
    }
    if (product.status !== 'active') {
      throw badRequest('PRODUCT_INACTIVE', '只能为已上架商品创建广告');
    }
    if (product.syncStatus !== 'synced') {
      throw conflict('PRODUCT_NOT_SYNCED', '商品尚未同步到广告平台，请先重试商品同步');
    }
    if (input.topicId !== undefined && input.topicId !== null && input.topicId !== '' &&
        input.topicId !== product.topicId) {
      throw badRequest('TOPIC_MISMATCH', '广告主题必须由绑定的商品推导，不能另填无关主题');
    }
    const startAt = normalizeDateBoundary(input.startAt, '开始时间', 'start');
    const endAt = normalizeDateBoundary(input.endAt, '结束时间', 'end');
    if (Date.parse(endAt) <= Date.parse(startAt)) {
      throw badRequest('INVALID_SCHEDULE', '结束时间必须晚于开始时间');
    }
    const totalBudgetCents = requireInt(input.totalBudgetCents, '总预算', { min: 0, max: 1_000_000_000_00 });
    const minimumBudget = minimumBudgetCents();
    if (totalBudgetCents < minimumBudget) {
      throw badRequest('BUDGET_TOO_LOW', `总预算至少需要覆盖一次曝光价与一次点击价（${minimumBudget} 分）`);
    }
    const frequencyPerDay = requireInt(input.frequencyPerDay, '频次上限', { min: 1, max: 50 });
    const priority = requireNumber(input.priority, '平台优先级', { min: 0, max: 1 });
    if (!Array.isArray(input.creatives) || input.creatives.length === 0) {
      throw badRequest('INVALID_INPUT', '至少需要为一个广告位提供素材');
    }
    if (input.creatives.length > 24) throw badRequest('INVALID_INPUT', '素材数量过多');
    const expectedLanding = `${config.publicBaseUrl}${product.detailPath}`;
    const seen = new Set();
    const creatives = input.creatives.map((raw, index) => {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        throw badRequest('INVALID_INPUT', `第 ${index + 1} 个素材格式无效`);
      }
      const slotId = requireString(raw.slotId, '广告位', { min: 1, max: 100 });
      if (seen.has(slotId)) throw badRequest('INVALID_INPUT', `广告位 ${slotId} 的素材重复`);
      seen.add(slotId);
      if (raw.landingUrl !== undefined && raw.landingUrl !== null && raw.landingUrl !== '' &&
          raw.landingUrl !== expectedLanding) {
        throw badRequest('INVALID_LANDING_URL', '落地页只能由绑定商品的淘宝宝详情地址生成，不能自行填写');
      }
      return {
        slotId,
        title: requireString(raw.title, '素材标题', { min: 2, max: 80 }),
        body: requireString(raw.body, '素材正文', { min: 2, max: 300 }),
        ctaText: requireString(raw.ctaText, '按钮文案', { min: 1, max: 20 }),
        imageUrl:
          raw.imageUrl === undefined || raw.imageUrl === null || raw.imageUrl === ''
            ? normalizeImageUrl(product.imageUrl || '')
            : normalizeImageUrl(raw.imageUrl),
      };
    });
    return {
      name,
      productId,
      topicId: product.topicId,
      startAt,
      endAt,
      totalBudgetCents,
      frequencyPerDay,
      priority,
      creatives,
    };
  }

  function inputFromRow(row) {
    return {
      name: row.name,
      productId: row.product_id,
      startAt: row.start_at,
      endAt: row.end_at,
      totalBudgetCents: row.total_budget_cents,
      frequencyPerDay: row.frequency_per_day,
      priority: row.priority,
      creatives: parseJson(row.creatives_json, []),
    };
  }

  function snapshotOf(row) {
    return parseJson(row.platform_snapshot_json, null);
  }

  function serializeCampaign(row) {
    const snapshot = snapshotOf(row);
    const localStatus = row.review_status;
    const labels = CAMPAIGN_STATUS_LABELS;
    const snapshotMirrors = ['PENDING_REVIEW', 'APPROVED', 'REJECTED'].includes(localStatus);
    const effectiveStatus = snapshotMirrors ? snapshot?.effectiveStatus || localStatus : localStatus;
    const localCreatives = parseJson(row.creatives_json, []).map((creative) => ({
      ...creative,
      landingUrl: landingUrlOf(row),
      slotName: creative.slotName || undefined,
      siteId: creative.siteId || undefined,
      siteName: creative.siteName || undefined,
    }));
    const creatives = snapshot?.creatives?.length ? snapshot.creatives : localCreatives;
    const canModify = ['DRAFT', 'REJECTED', 'PUSH_FAILED', 'APPROVED'].includes(localStatus);
    return {
      id: row.id,
      platformCampaignId: row.platform_campaign_id ?? null,
      localType: 'ECOMMERCE',
      name: row.name,
      memberId: 'taobaobao',
      advertiserOrgId: 'taobaobao',
      advertiserName: '淘宝宝电商',
      productId: row.product_id,
      productName: row.product_name,
      productStatus: row.product_status,
      productImageUrl: row.product_image_url || '',
      topicId: row.topic_id,
      topicLabel: row.topic_label,
      reviewStatus: localStatus,
      reviewStatusLabel: labels[localStatus] || localStatus,
      paused: Boolean(snapshot?.paused),
      effectiveStatus,
      effectiveStatusLabel:
        snapshotMirrors
          ? (snapshot?.effectiveStatusLabel || labels[localStatus] || localStatus)
          : labels[localStatus],
      startAt: row.start_at,
      endAt: row.end_at,
      totalBudgetCents: row.total_budget_cents,
      spentCents: snapshot?.spentCents ?? 0,
      reservedCents: snapshot?.reservedCents ?? 0,
      remainingCents: snapshot?.remainingCents ?? row.total_budget_cents,
      frequencyPerDay: row.frequency_per_day,
      priority: row.priority,
      creativeVersion: snapshot?.creativeVersion ?? 0,
      reviewRevision: row.platform_review_revision || 0,
      rejectionNote: row.rejection_note || null,
      submittedAt: row.submitted_at || null,
      approvedAt: row.approved_at || null,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      landingUrl: creatives[0]?.landingUrl || landingUrlOf(row),
      creatives,
      slotCount: creatives.length,
      pushError: row.push_error || null,
      platformUpdatedAt: row.platform_updated_at || null,
      syncState: row.platform_campaign_id
        ? (localStatus === 'PUSH_FAILED' ? 'PUSH_FAILED' : 'PUSHED')
        : (localStatus === 'PUSH_FAILED' ? 'PUSH_FAILED' : 'LOCAL_ONLY'),
      permissions: {
        canEdit: canModify,
        canSubmit: ['DRAFT', 'REJECTED', 'PUSH_FAILED'].includes(localStatus),
        canPause: false,
        canResume: false,
        canReview: false,
      },
    };
  }

  function getCampaign(session, id) {
    return serializeCampaign(ownedRow(session, id));
  }

  function remotePayload(row) {
    return inputFromRow(row);
  }

  function writeInput(id, data) {
    db.prepare(
      `UPDATE merchant_campaigns
       SET name = ?, product_id = ?, topic_id = ?, start_at = ?, end_at = ?, total_budget_cents = ?,
           frequency_per_day = ?, priority = ?, creatives_json = ?
       WHERE id = ?`,
    ).run(
      data.name, data.productId, data.topicId, data.startAt, data.endAt, data.totalBudgetCents,
      data.frequencyPerDay, data.priority, JSON.stringify(data.creatives), id,
    );
  }

  function createCampaign(session, input) {
    const ownerId = ownerIdOf(session);
    const data = normalizeInput(session, input);
    const nowIso = now().toISOString();
    let id;
    transaction(db, () => {
      const inserted = db.prepare(
        `INSERT INTO merchant_campaigns
          (owner_user_id, name, product_id, topic_id, start_at, end_at, total_budget_cents,
           frequency_per_day, priority, creatives_json, review_status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'DRAFT', ?, ?)`,
      ).run(
        ownerId, data.name, data.productId, data.topicId, data.startAt, data.endAt,
        data.totalBudgetCents, data.frequencyPerDay, data.priority, JSON.stringify(data.creatives),
        nowIso, nowIso,
      );
      id = Number(inserted.lastInsertRowid);
    });
    return getCampaign(session, id);
  }

  function saveRemoteSnapshot(id, remote, { updateStatus = true, submittedAt = undefined } = {}) {
    if (!remote?.id) return;
    const row = db.prepare('SELECT platform_review_revision FROM merchant_campaigns WHERE id = ?').get(id);
    if (!row) return;
    const revision = Number(remote.reviewRevision) || 0;
    if (updateStatus && revision < Number(row.platform_review_revision || 0)) return;
    if (updateStatus && remote.reviewStatus && !PLATFORM_REVIEW_STATUSES.has(remote.reviewStatus)) return;
    const snapshotJson = JSON.stringify(remote);
    if (updateStatus) {
      db.prepare(
        `UPDATE merchant_campaigns
         SET platform_campaign_id = ?, review_status = ?, rejection_note = ?, submitted_at = ?,
             approved_at = ?, platform_updated_at = ?, platform_review_revision = ?,
             platform_snapshot_json = ?, push_error = NULL
         WHERE id = ?`,
      ).run(
        remote.id, remote.reviewStatus, remote.rejectionNote ?? null,
        remote.submittedAt ?? submittedAt ?? null, remote.approvedAt ?? null,
        remote.updatedAt ?? null, revision, snapshotJson, id,
      );
    } else {
      db.prepare(
        `UPDATE merchant_campaigns
         SET platform_campaign_id = ?, platform_updated_at = ?, platform_review_revision = ?,
             platform_snapshot_json = ?, submitted_at = COALESCE(?, submitted_at)
         WHERE id = ?`,
      ).run(
        remote.id, remote.updatedAt ?? null, Math.max(revision, Number(row.platform_review_revision || 0)),
        snapshotJson, remote.submittedAt ?? submittedAt ?? null, id,
      );
    }
  }

  function markPushFailed(id, error) {
    db.prepare(
      `UPDATE merchant_campaigns
       SET review_status = 'PUSH_FAILED', push_error = ?, updated_at = ?
       WHERE id = ?`,
    ).run(shortError(error), now().toISOString(), id);
  }

  async function submitCampaign(session, id) {
    const initial = ownedRow(session, id);
    if (initial.review_status === 'PUSHING') throw conflict('ALREADY_PUSHING', '广告正在推送，请稍候');
    if (initial.review_status === 'PENDING_REVIEW') throw conflict('ALREADY_PENDING', '广告已提交平台审核');
    if (initial.review_status === 'APPROVED') throw conflict('ALREADY_APPROVED', '广告已通过平台审核');
    if (initial.product_status !== 'active') {
      throw conflict('PRODUCT_INACTIVE', '绑定商品已下架，不能提交审核');
    }
    if (Date.parse(initial.end_at) <= now().getTime()) {
      throw conflict('CAMPAIGN_ENDED', '结束时间已过，请修改投放时间后再提交');
    }
    const previousStatus = initial.review_status;
    const nowIso = now().toISOString();
    db.prepare(
      `UPDATE merchant_campaigns SET review_status = 'PUSHING', push_error = NULL, updated_at = ? WHERE id = ?`,
    ).run(nowIso, id);

    try {
      let row = rawRow(id);
      if (!row.platform_campaign_id) {
        const created = await ads.request('POST', '/api/member/campaigns', {
          body: { ...remotePayload(row), sourceRef: `taobaobao-merchant-campaign-${row.id}` },
        });
        saveRemoteSnapshot(id, created, { updateStatus: false, submittedAt: nowIso });
        row = rawRow(id);
      }

      const platformId = row.platform_campaign_id;
      const updated = await ads.request('PUT', `/api/member/campaigns/${platformId}`, {
        body: remotePayload(row),
      });
      if (updated.reviewStatus === 'PENDING_REVIEW') {
        saveRemoteSnapshot(id, updated);
        return getCampaign(session, id);
      }

      const submitted = await ads.request('POST', `/api/member/campaigns/${platformId}/submit`, {
        body: {},
      });
      saveRemoteSnapshot(id, submitted);
      return getCampaign(session, id);
    } catch (error) {
      const current = rawRow(id);
      if (isTransportFailure(error) || current?.platform_campaign_id) {
        markPushFailed(id, error);
      } else {
        db.prepare('UPDATE merchant_campaigns SET review_status = ?, push_error = NULL, updated_at = ? WHERE id = ?')
          .run(previousStatus, nowIso, id);
      }
      throw error;
    }
  }

  async function updateCampaign(session, id, input) {
    const row = ownedRow(session, id);
    if (row.review_status === 'PUSHING') throw conflict('ALREADY_PUSHING', '广告正在推送，请稍候');
    if (row.review_status === 'PENDING_REVIEW') {
      throw conflict('CAMPAIGN_IN_REVIEW', '广告正在等待平台审核，审核结束后才能修改');
    }
    const data = normalizeInput(session, input);
    const nowIso = now().toISOString();

    if (row.review_status === 'APPROVED') {
      writeInput(id, data);
      db.prepare(
        `UPDATE merchant_campaigns
         SET review_status = 'PUSHING', rejection_note = NULL, push_error = NULL, updated_at = ?
         WHERE id = ?`,
      ).run(nowIso, id);
      try {
        const updated = await ads.request('PUT', `/api/member/campaigns/${row.platform_campaign_id}`, {
          body: remotePayload(rawRow(id)),
        });
        saveRemoteSnapshot(id, updated);
        return getCampaign(session, id);
      } catch (error) {
        markPushFailed(id, error);
        throw error;
      }
    }

    let nextStatus = row.review_status;
    if (row.review_status === 'REJECTED') nextStatus = 'DRAFT';
    if (row.review_status === 'PUSH_FAILED' && !row.platform_campaign_id) nextStatus = 'DRAFT';
    writeInput(id, data);
    db.prepare(
      `UPDATE merchant_campaigns
       SET review_status = ?, rejection_note = CASE WHEN ? = 'DRAFT' THEN NULL ELSE rejection_note END,
           push_error = CASE WHEN ? = 'DRAFT' THEN NULL ELSE push_error END, updated_at = ?
       WHERE id = ?`,
    ).run(nextStatus, nextStatus, nextStatus, nowIso, id);
    return getCampaign(session, id);
  }

  async function listCampaigns(session, filters = {}) {
    const ownerId = ownerIdOf(session);
    let rows = db
      .prepare(`${selectSql} WHERE mc.owner_user_id = ? ORDER BY mc.updated_at DESC, mc.id DESC`)
      .all(ownerId);

    let platformAvailable = true;
    if (rows.some((row) => row.platform_campaign_id)) {
      try {
        const response = await ads.request('GET', '/api/member/campaigns');
        const remoteById = new Map((response.items || []).map((item) => [Number(item.id), item]));
        for (const row of rows) {
          if (!row.platform_campaign_id) continue;
          // Local drafts/push failures may contain edits that the platform has
          // not received yet; never let a stale platform snapshot replace them.
          if (['DRAFT', 'PUSHING', 'PUSH_FAILED'].includes(row.review_status)) continue;
          const remote = remoteById.get(Number(row.platform_campaign_id));
          if (!remote) continue;
          const incomingRevision = Number(remote.reviewRevision) || 0;
          if (incomingRevision < Number(row.platform_review_revision || 0)) continue;
          saveRemoteSnapshot(row.id, remote);
        }
        rows = db
          .prepare(`${selectSql} WHERE mc.owner_user_id = ? ORDER BY mc.updated_at DESC, mc.id DESC`)
          .all(ownerId);
      } catch {
        // Local drafts and the last platform snapshot stay visible when ads is down.
        platformAvailable = false;
      }
    }

    let items = rows.map(serializeCampaign);
    const status = filters.status || filters.reviewStatus;
    if (status) items = items.filter((item) => item.reviewStatus === status || item.effectiveStatus === status);
    if (filters.q) {
      const q = String(filters.q).toLowerCase();
      items = items.filter((item) =>
        item.name.toLowerCase().includes(q) ||
        (item.productName || '').toLowerCase().includes(q) ||
        (item.topicLabel || '').toLowerCase().includes(q),
      );
    }
    return { items, total: items.length, platformAvailable };
  }

  /**
   * Apply an asynchronous review callback from the ads platform. Duplicate
   * deliveries are idempotent; an older revision can never overwrite a newer
   * local platform snapshot.
   */
  function applyReviewCallback(incoming) {
    if (!incoming || typeof incoming !== 'object') {
      throw badRequest('INVALID_CALLBACK', '审核回调数据格式无效');
    }
    const platformId = Number(incoming.id);
    const revision = Number(incoming.reviewRevision) || 0;
    if (!Number.isInteger(platformId) || platformId <= 0 || revision <= 0 ||
        !PLATFORM_REVIEW_STATUSES.has(incoming.reviewStatus)) {
      throw badRequest('INVALID_CALLBACK', '审核回调缺少有效的计划编号、版本或审核状态');
    }
    const row = db
      .prepare('SELECT * FROM merchant_campaigns WHERE platform_campaign_id = ?')
      .get(platformId);
    if (!row) return { applied: false, reason: 'CAMPAIGN_NOT_FOUND' };
    if (revision < Number(row.platform_review_revision || 0)) {
      return { applied: false, reason: 'STALE_REVIEW_EVENT' };
    }
    if (row.review_status === 'PUSH_FAILED' && revision <= Number(row.platform_review_revision || 0)) {
      return { applied: false, reason: 'LOCAL_PUSH_PENDING' };
    }
    if (row.review_status === 'DRAFT' && row.platform_campaign_id &&
        revision <= Number(row.platform_review_revision || 0)) {
      return { applied: false, reason: 'LOCAL_DRAFT_PENDING_PUSH' };
    }
    saveRemoteSnapshot(row.id, incoming);
    return {
      applied: true,
      localCampaignId: row.id,
      reviewStatus: incoming.reviewStatus,
      reviewRevision: revision,
    };
  }

  return {
    createCampaign,
    updateCampaign,
    submitCampaign,
    listCampaigns,
    getCampaign,
    applyReviewCallback,
    campaignStatusLabels: CAMPAIGN_STATUS_LABELS,
  };
}
