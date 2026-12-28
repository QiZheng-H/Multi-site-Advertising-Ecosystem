import {
  badRequest,
  conflict,
  forbidden,
  notFound,
  requireNumber,
  requireString,
  optionalString,
} from '../../../../packages/core/errors.js';
import { businessDateOf, isValidInstant, iso } from '../../../../packages/core/time.js';
import {
  interestOf,
  productCategoryInterestProfile,
  productInterestProfile,
  profileWindowStart,
} from '../../../../packages/core/domain/recommendation.js';
import { transaction } from '../db.js';
import {
  getProductRow,
  getUserRow,
  requireAdmin,
  requireMemberRow,
} from './helpers.js';

const ACTION_LABELS = {
  view: '浏览商品详情',
};

function parseMeta(metaJson) {
  try {
    return JSON.parse(metaJson || '{}');
  } catch {
    return {};
  }
}

/**
 * Product interest, consent, Taobaobao browsing events and admin adjustments.
 *
 * The ONLY score source is a Taobaobao product detail `view`. Media reading,
 * playback, favorites and page topics never enter interest.
 */
export function createInterestService({ db, config, now, identity }) {
  const topicRows = () =>
    db.prepare('SELECT id, label, description, sort_order FROM topics ORDER BY sort_order').all();

  function prefsOf(userRowOrUid) {
    const uid = typeof userRowOrUid === 'object' && userRowOrUid ? userRowOrUid.id : userRowOrUid;
    const row = getUserRow(db, uid);
    if (!row) throw notFound('全局用户不存在');
    return row;
  }

  function manualAdjustmentRows(uid) {
    return db
      .prepare(
        `SELECT a.topic_id, a.manual_weight, a.note, a.updated_by, a.updated_at,
                t.label AS topic_label, u.display_name AS actor_name
         FROM interest_manual_adjustments a
         JOIN topics t ON t.id = a.topic_id
         LEFT JOIN admin_users u ON u.id = a.updated_by
         WHERE a.uid = ?
         ORDER BY t.sort_order`,
      )
      .all(uid);
  }

  function manualWeights(uid) {
    const weights = {};
    for (const row of db
      .prepare('SELECT topic_id, manual_weight FROM interest_manual_adjustments WHERE uid = ?')
      .all(uid)) {
      weights[row.topic_id] = row.manual_weight;
    }
    return weights;
  }

  function contributionRowsFor(uid, consentVersion) {
    return db
      .prepare(
        `SELECT uid, member_id, product_id, topic_id, category, amount, business_date, occurred_at,
                created_at, consent_version
         FROM interest_contributions
         WHERE uid = ? AND consent_version = ?
         ORDER BY occurred_at DESC, id DESC`,
      )
      .all(uid, consentVersion)
      .map((row) => ({
        uid: row.uid,
        memberId: row.member_id,
        productId: row.product_id,
        topicId: row.topic_id,
        category: row.category,
        amount: row.amount,
        businessDate: row.business_date,
        occurredAt: row.occurred_at,
        createdAt: row.created_at,
        consentVersion: row.consent_version,
      }));
  }

  function aggregateForUid(userRow, { nowDate } = {}) {
    const nowDateObj = nowDate instanceof Date ? nowDate : now();
    const rows = contributionRowsFor(userRow.id, userRow.consent_version);
    const aggregate = productInterestProfile({
      contributions: rows,
      manualWeights: manualWeights(userRow.id),
      nowMs: nowDateObj.getTime(),
      windowDays: config.interestWindowDays,
      halfLifeDays: config.interestHalfLifeDays,
    });
    const categoryAggregate = productCategoryInterestProfile({
      contributions: rows,
      nowMs: nowDateObj.getTime(),
      windowDays: config.interestWindowDays,
      halfLifeDays: config.interestHalfLifeDays,
    });
    return { todayDate: businessDateOf(nowDateObj), contributions: rows, aggregate, categoryAggregate };
  }

  function profileForUser(userRowOrUid, { nowDate } = {}) {
    if (!userRowOrUid) {
      const nowDateObj = nowDate instanceof Date ? nowDate : now();
      const empty = productInterestProfile({
        nowMs: nowDateObj.getTime(),
        windowDays: config.interestWindowDays,
        halfLifeDays: config.interestHalfLifeDays,
      });
      const emptyCategories = productCategoryInterestProfile({
        nowMs: nowDateObj.getTime(),
        windowDays: config.interestWindowDays,
        halfLifeDays: config.interestHalfLifeDays,
      });
      return {
        enabled: false,
        todayDate: businessDateOf(nowDateObj),
        contributions: [],
        aggregate: empty,
        categoryAggregate: emptyCategories,
        userRow: null,
      };
    }
    const userRow = prefsOf(userRowOrUid);
    const { todayDate, contributions, aggregate, categoryAggregate } = aggregateForUid(userRow, { nowDate });
    return {
      enabled: Boolean(userRow.personalization_enabled),
      todayDate,
      contributions,
      aggregate,
      categoryAggregate,
      userRow,
    };
  }

  /** Effective profile used by ad decisions: off means "no personalized signal". */
  function decisionAggregate(userRow, { nowDate } = {}) {
    if (!userRow || !userRow.personalization_enabled) {
      const nowDateObj = nowDate instanceof Date ? nowDate : now();
      const empty = productInterestProfile({
        nowMs: nowDateObj.getTime(),
        windowDays: config.interestWindowDays,
        halfLifeDays: config.interestHalfLifeDays,
      });
      return { ...empty, categories: {}, categoryTotalRaw: 0, categoryDenominator: 4 };
    }
    const { aggregate, categoryAggregate } = aggregateForUid(userRow, { nowDate });
    return {
      ...aggregate,
      categories: categoryAggregate.categories,
      categoryTotalRaw: categoryAggregate.totalRaw,
      categoryDenominator: categoryAggregate.denominator,
    };
  }

  function profileResponseForUser(userRowOrUid, { nowDate } = {}) {
    const profile = profileForUser(userRowOrUid, { nowDate });
    if (!profile.userRow) {
      return {
        uid: null,
        enabled: false,
        topics: [],
        totalRaw: 0,
        denominator: 4,
        windowDays: config.interestWindowDays,
        halfLifeDays: config.interestHalfLifeDays,
        threshold: config.interestThreshold,
        categories: [],
      };
    }
    const aggregate = profile.aggregate;
    const categoryAggregate = profile.categoryAggregate;
    const topicById = new Map(topicRows().map((row) => [row.id, row]));
    const adjustments = manualAdjustmentRows(profile.userRow.id);
    const adjustmentById = new Map(adjustments.map((row) => [row.topic_id, row]));
    const autoByTopic = new Map();
    for (const c of profile.contributions) {
      const current = autoByTopic.get(c.topic_id) || autoByTopic.get(c.topicId);
      const entry = current || { count: 0, productIds: new Set(), amount: 0 };
      entry.count += 1;
      entry.amount += c.amount;
      entry.productIds.add(c.productId);
      autoByTopic.set(c.topic_id ?? c.topicId, entry);
    }
    const topics = [...topicById.values()].map((topic) => {
      const t = aggregate.topics[topic.id] || {
        raw: 0,
        automaticRaw: 0,
        manualWeight: 0,
        interest: 0,
        contributions: 0,
      };
      const adjustment = adjustmentById.get(topic.id);
      const auto = autoByTopic.get(topic.id);
      return {
        id: topic.id,
        label: topic.label,
        description: topic.description,
        raw: t.raw,
        automaticRaw: t.automaticRaw,
        manualWeight: t.manualWeight ?? 0,
        interest: t.interest,
        contributionCount: t.contributions ?? 0,
        contributionAmount: auto?.amount || 0,
        productCount: auto?.productIds.size || 0,
        bySite: t.raw > 0 ? [{
          siteId: 'taobaobao',
          siteName: '淘宝宝',
          raw: t.raw,
          contributors: t.contributions ?? 0,
          actions: [{ action: 'view', label: '浏览商品详情', amount: t.automaticRaw }],
        }] : [],
        sourceSites: t.raw > 0 ? [{ siteId: 'taobaobao', siteName: '淘宝宝' }] : [],
        adjustment: adjustment
          ? {
              manualWeight: adjustment.manual_weight,
              note: adjustment.note,
              updatedAt: adjustment.updated_at,
              updatedBy: adjustment.actor_name || '管理员',
            }
          : null,
      };
    });
    const categoryAuto = new Map();
    for (const c of profile.contributions) {
      if (!c.category) continue;
      const entry = categoryAuto.get(c.category) || { count: 0, productIds: new Set() };
      entry.count += 1;
      entry.productIds.add(c.productId);
      categoryAuto.set(c.category, entry);
    }
    const categories = Object.entries(categoryAggregate.categories || {})
      .map(([id, c]) => ({
        id,
        label: id,
        raw: c.raw,
        automaticRaw: c.automaticRaw,
        interest: c.interest,
        contributionCount: categoryAuto.get(id)?.count || 0,
        productCount: categoryAuto.get(id)?.productIds.size || 0,
      }))
      .filter((c) => c.raw > 0)
      .sort((a, b) => b.interest - a.interest || b.raw - a.raw || a.id.localeCompare(b.id));
    return {
      uid: profile.userRow.id,
      enabled: profile.enabled,
      consentVersion: profile.userRow.consent_version,
      preferencesUpdatedAt: profile.userRow.preferences_updated_at || null,
      todayDate: profile.todayDate,
      windowDays: config.interestWindowDays,
      windowStart: profileWindowStart(profile.todayDate, config.interestWindowDays),
      halfLifeDays: config.interestHalfLifeDays,
      threshold: config.interestThreshold,
      recentInterestHours: config.recentInterestHours,
      productViewWeight: config.productViewWeight,
      totalRaw: aggregate.totalRaw,
      denominator: aggregate.denominator,
      categoryTotalRaw: categoryAggregate.totalRaw,
      categoryDenominator: categoryAggregate.denominator,
      topics,
      categories,
      manualAdjustments: adjustments.map((row) => ({
        topicId: row.topic_id,
        topicLabel: row.topic_label,
        manualWeight: row.manual_weight,
        note: row.note,
        updatedAt: row.updated_at,
        updatedBy: row.actor_name || '管理员',
      })),
      contributions: profile.contributions,
    };
  }

  function recentEvents(userRowOrUid, limit = 50) {
    const userRow = prefsOf(userRowOrUid);
    return db
      .prepare(
        `SELECT e.event_id, e.uid, e.member_id, e.product_id, e.topic_id, e.action, e.counted,
                e.reason, e.business_date, e.occurred_at, e.created_at, e.consent_version,
                p.name AS product_name, p.image_url, t.label AS topic_label, m.name AS member_name
         FROM product_view_events e
         JOIN product_ref p ON p.product_id = e.product_id
         JOIN topics t ON t.id = e.topic_id
         JOIN members m ON m.id = e.member_id
         WHERE e.uid = ? AND e.consent_version = ?
         ORDER BY e.created_at DESC, e.rowid DESC
         LIMIT ?`,
      )
      .all(userRow.id, userRow.consent_version, limit)
      .map((row) => ({
        id: `${row.event_id}`,
        eventId: row.event_id,
        memberId: row.member_id,
        memberName: row.member_name,
        productId: row.product_id,
        productName: row.product_name,
        productImageUrl: row.image_url,
        topicId: row.topic_id,
        topicLabel: row.topic_label,
        action: row.action,
        actionLabel: ACTION_LABELS[row.action] || row.action,
        amount: row.counted ? config.productViewWeight : 0,
        counted: Boolean(row.counted),
        reason: row.reason,
        businessDate: row.business_date,
        occurredAt: row.occurred_at,
        createdAt: row.created_at,
        consentVersion: row.consent_version,
      }));
  }

  function recentActivitySummary(uid, { nowDate } = {}) {
    const userRow = prefsOf(uid);
    const nowDateObj = nowDate instanceof Date ? nowDate : now();
    const since = new Date(nowDateObj.getTime() - config.recentInterestHours * 60 * 60 * 1000).toISOString();
    const recentViews = db
      .prepare(
        `SELECT e.product_id, e.topic_id, e.category, e.occurred_at, e.counted, p.name AS product_name,
                t.label AS topic_label
         FROM product_view_events e
         JOIN product_ref p ON p.product_id = e.product_id
         JOIN topics t ON t.id = e.topic_id
         WHERE e.uid = ? AND e.consent_version = ? AND e.occurred_at >= ?
         ORDER BY e.occurred_at DESC LIMIT 20`,
      )
      .all(uid, userRow.consent_version, since)
      .map((row) => ({
        productId: row.product_id,
        productName: row.product_name,
        topicId: row.topic_id,
        topicLabel: row.topic_label,
        category: row.category || '',
        occurredAt: row.occurred_at,
        counted: Boolean(row.counted),
      }));
    const latest = db
      .prepare(
        `SELECT MAX(occurred_at) AS last_event_at,
                COUNT(*) AS event_count
         FROM product_view_events WHERE uid = ? AND consent_version = ?`,
      )
      .get(uid, userRow.consent_version);
    return {
      recentViews,
      recentTopicIds: [...new Set(recentViews.filter((v) => v.counted).map((v) => v.topicId))],
      recentProductIds: [...new Set(recentViews.filter((v) => v.counted).map((v) => v.productId))],
      recentCategoryIds: [...new Set(recentViews.filter((v) => v.counted && v.category).map((v) => v.category))],
      lastEventAt: latest?.last_event_at || null,
      eventCount: latest?.event_count || 0,
    };
  }

  function ensureConsentVersion(userRow, consentVersion) {
    if (consentVersion === undefined || consentVersion === null || consentVersion === '') return;
    if (!Number.isInteger(consentVersion)) {
      throw badRequest('INVALID_INPUT', 'consentVersion 必须为整数');
    }
    if (consentVersion !== userRow.consent_version) {
      throw conflict('STALE_CONSENT_VERSION', '个性化版本已更新，旧行为已失效，请刷新页面后重试');
    }
  }

  function normalizeOccurredAt(value) {
    const nowIso = now().toISOString();
    if (value === undefined || value === null || value === '') return nowIso;
    if (!isValidInstant(value)) throw badRequest('INVALID_INPUT', 'occurredAt 不是有效的时间');
    const normalized = iso(value);
    // Small client clock skew must not create future-dated contributions that
    // silently disappear from the decay window. Clamp future timestamps to the
    // server's current clock.
    return Date.parse(normalized) > Date.parse(nowIso) ? nowIso : normalized;
  }

  function eventSummaryFromRow(row, { duplicate = false } = {}) {
    const product = db
      .prepare('SELECT p.name AS product_name, p.category, t.label AS topic_label FROM product_ref p JOIN topics t ON t.id = p.topic_id WHERE p.product_id = ?')
      .get(row.product_id);
    return {
      counted: Boolean(row.counted),
      amount: row.counted ? config.productViewWeight : 0,
      eventId: row.event_id,
      action: row.action,
      topicId: row.topic_id,
      topicLabel: product?.topic_label || null,
      category: row.category || product?.category || '',
      productId: row.product_id,
      productName: product?.product_name || null,
      consentVersion: row.consent_version,
      duplicate,
      reason: row.reason || (duplicate ? 'EVENT_ALREADY_RECORDED' : null),
      businessDate: row.business_date,
      occurredAt: row.occurred_at,
    };
  }

  function recordProductView(siteId, input = {}) {
    const member = requireMemberRow(db, siteId);
    if (member.kind !== 'ecommerce') {
      throw forbidden('只有电商会员可以上报商品浏览行为');
    }
    const action = typeof input.action === 'string' ? input.action.trim() : '';
    if (action !== 'view') {
      throw badRequest('UNSUPPORTED_ACTION', '商品浏览行为一期只支持 action=view');
    }
    const uid = identity.resolveUid(siteId, input.localUserId, { required: true });
    const userRow = prefsOf(uid);
    ensureConsentVersion(userRow, input.consentVersion);
    const eventId = requireString(input.eventId, 'eventId', { min: 8, max: 160 });
    const productId = requireString(input.productId, 'productId', { min: 1, max: 160 });
    const product = getProductRow(db, productId);
    if (!product) throw notFound('商品不存在或尚未同步到广告平台');
    if (product.member_id !== siteId) throw forbidden('只能上报当前电商会员的商品');
    const occurredAt = normalizeOccurredAt(input.occurredAt);
    const businessDate = businessDateOf(occurredAt);
    const nowIso = now().toISOString();
    const reasonIfNotCounted = !product.status || product.status !== 'active'
      ? 'PRODUCT_INACTIVE'
      : !userRow.personalization_enabled
        ? 'PERSONALIZATION_OFF'
        : null;
    const dedupeKey = `view:${userRow.consent_version}:user:${uid}:product:${product.product_id}:date:${businessDate}`;

    return transaction(db, () => {
      const existing = db.prepare('SELECT * FROM product_view_events WHERE event_id = ?').get(eventId);
      if (existing) {
        if (existing.uid !== uid) throw conflict('EVENT_ID_CONFLICT', '事件编号已被占用');
        return eventSummaryFromRow(existing, { duplicate: true });
      }
      let counted = false;
      let reason = reasonIfNotCounted;
      if (!reason) {
        const existingContribution = db
          .prepare('SELECT id FROM interest_contributions WHERE dedupe_key = ?')
          .get(dedupeKey);
        if (existingContribution) {
          reason = 'DUPLICATE_VIEW_TODAY';
        } else {
          counted = true;
        }
      }
      db.prepare(
        `INSERT INTO product_view_events
          (event_id, uid, member_id, consent_version, product_id, topic_id, category, action, occurred_at,
           business_date, counted, reason, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'view', ?, ?, ?, ?, ?)`,
      ).run(
        eventId,
        uid,
        siteId,
        userRow.consent_version,
        product.product_id,
        product.topic_id,
        product.category || '',
        occurredAt,
        businessDate,
        counted ? 1 : 0,
        reason,
        nowIso,
      );
      if (counted) {
        db.prepare(
          `INSERT INTO interest_contributions
            (dedupe_key, uid, consent_version, member_id, product_id, topic_id, category, amount,
             business_date, occurred_at, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run(
          dedupeKey,
          uid,
          userRow.consent_version,
          siteId,
          product.product_id,
          product.topic_id,
          product.category || '',
          config.productViewWeight,
          businessDate,
          occurredAt,
          nowIso,
        );
      }
      return {
        counted,
        amount: counted ? config.productViewWeight : 0,
        eventId,
        action: 'view',
        topicId: product.topic_id,
        topicLabel: product.topic_label,
        category: product.category || '',
        productId: product.product_id,
        productName: product.name,
        consentVersion: userRow.consent_version,
        duplicate: false,
        reason,
        businessDate,
        occurredAt,
      };
    });
  }

  function updatePersonalization(siteId, input = {}) {
    const uid = identity.resolveUid(siteId, input.localUserId, { required: true });
    const userRow = prefsOf(uid);
    const hasEnabled = typeof input.enabled === 'boolean';
    const clearHistory = input.clearHistory === true;
    if (!hasEnabled && !clearHistory) {
      throw badRequest('INVALID_INPUT', '请提供 enabled 或 clearHistory');
    }
    if (input.clearHistory !== undefined && typeof input.clearHistory !== 'boolean') {
      throw badRequest('INVALID_INPUT', 'clearHistory 必须为布尔值');
    }
    const nowIso = now().toISOString();
    let cleared = false;
    let newVersion = userRow.consent_version;
    transaction(db, () => {
      if (clearHistory) {
        newVersion = userRow.consent_version + 1;
        db.prepare('DELETE FROM interest_contributions WHERE uid = ?').run(uid);
        db.prepare('DELETE FROM product_view_events WHERE uid = ?').run(uid);
        cleared = true;
      }
      if (hasEnabled) {
        db.prepare(
          'UPDATE user_prefs SET personalization_enabled = ?, consent_version = ?, updated_at = ? WHERE uid = ?',
        ).run(input.enabled ? 1 : 0, newVersion, nowIso, uid);
      } else if (clearHistory) {
        db.prepare('UPDATE user_prefs SET consent_version = ?, updated_at = ? WHERE uid = ?').run(
          newVersion,
          nowIso,
          uid,
        );
      }
    });
    const updated = prefsOf(uid);
    return {
      uid,
      cleared,
      consentVersion: newVersion,
      enabled: Boolean(updated.personalization_enabled),
      preferencesUpdatedAt: updated.preferences_updated_at,
    };
  }

  function getMyInterest(siteId, localUserId) {
    const uid = identity.resolveUid(siteId, localUserId, { required: true });
    const userRow = prefsOf(uid);
    return {
      active: Boolean(userRow.personalization_enabled),
      preferencesUpdatedAt: userRow.preferences_updated_at || null,
      ...profileResponseForUser(userRow),
      recentEvents: recentEvents(userRow),
      actionCatalog: [
        { action: 'view', label: '打开淘宝宝商品详情页', points: config.productViewWeight },
      ],
      frequencyScope: userRow.personalization_enabled ? 'account' : 'site_session',
      siteContext: siteId,
    };
  }

  // ───────────────────────── admin interest profiles ─────────────────────────

  function adminListProfiles(session) {
    requireAdmin(session);
    const users = db
      .prepare(
        `SELECT g.uid AS id, g.email_hash, p.personalization_enabled, p.consent_version,
                p.updated_at AS preferences_updated_at,
                '读者 #' || g.uid AS display_name
         FROM global_users g LEFT JOIN user_prefs p ON p.uid = g.uid
         ORDER BY g.uid`,
      )
      .all();
    return users.map((user) => {
      const row = prefsOf(user.id);
      const { aggregate } = aggregateForUid(row);
      const activity = recentActivitySummary(user.id);
      const topics = Object.entries(aggregate.topics)
        .map(([topicId, t]) => ({
          id: topicId,
          label: topicRows().find((x) => x.id === topicId)?.label || topicId,
          raw: t.raw,
          interest: t.interest,
          manualWeight: t.manualWeight,
        }))
        .filter((t) => t.raw > 0)
        .sort((a, b) => b.interest - a.interest);
      return {
        uid: user.id,
        displayName: `读者 #${user.id}`,
        personalizationEnabled: Boolean(user.personalization_enabled),
        consentVersion: user.consent_version,
        preferencesUpdatedAt: user.preferences_updated_at || null,
        contributionCount: db
          .prepare('SELECT COUNT(*) AS c FROM interest_contributions WHERE uid = ? AND consent_version = ?')
          .get(user.id, user.consent_version).c,
        lastEventAt: activity.lastEventAt,
        eventCount: activity.eventCount,
        topTopics: topics.slice(0, 4),
        recentViews: activity.recentViews.slice(0, 5),
        identityCount: db.prepare('SELECT COUNT(*) AS c FROM identity_map WHERE uid = ?').get(user.id).c,
      };
    });
  }

  function adminProfile(session, uid) {
    requireAdmin(session);
    const numericUid = Number(uid);
    if (!Number.isInteger(numericUid) || numericUid <= 0) throw badRequest('INVALID_INPUT', 'uid 无效');
    const userRow = prefsOf(numericUid);
    const profile = profileResponseForUser(userRow);
    const products = db
      .prepare(
        `SELECT e.product_id, e.topic_id, e.counted, e.reason, e.occurred_at, e.business_date,
                p.name AS product_name, p.image_url, t.label AS topic_label
         FROM product_view_events e
         JOIN product_ref p ON p.product_id = e.product_id
         JOIN topics t ON t.id = e.topic_id
         WHERE e.uid = ? AND e.consent_version = ?
         ORDER BY e.occurred_at DESC LIMIT 60`,
      )
      .all(numericUid, userRow.consent_version)
      .map((row) => ({
        productId: row.product_id,
        productName: row.product_name,
        imageUrl: row.image_url,
        topicId: row.topic_id,
        topicLabel: row.topic_label,
        counted: Boolean(row.counted),
        reason: row.reason,
        occurredAt: row.occurred_at,
        businessDate: row.business_date,
      }));
    const logs = db
      .prepare(
        `SELECT l.id, l.uid, l.topic_id, l.action, l.before_weight, l.after_weight, l.note,
                l.actor_name, l.created_at, t.label AS topic_label
         FROM interest_admin_log l
         LEFT JOIN topics t ON t.id = l.topic_id
         WHERE l.uid = ? ORDER BY l.created_at DESC, l.id DESC LIMIT 100`,
      )
      .all(numericUid)
      .map((row) => ({
        id: row.id,
        uid: row.uid,
        topicId: row.topic_id,
        topicLabel: row.topic_label,
        action: row.action,
        beforeWeight: row.before_weight,
        afterWeight: row.after_weight,
        note: row.note,
        actorName: row.actor_name,
        createdAt: row.created_at,
      }));
    const identities = db
      .prepare(
        `SELECT i.member_id, i.local_user_id, i.linked_at, m.name AS member_name, m.kind AS member_kind
         FROM identity_map i JOIN members m ON m.id = i.member_id
         WHERE i.uid = ? ORDER BY i.member_id`,
      )
      .all(numericUid)
      .map((row) => ({
        memberId: row.member_id,
        memberName: row.member_name,
        memberKind: row.member_kind,
        localUserId: row.local_user_id,
        linkedAt: row.linked_at,
      }));
    return {
      ...profile,
      displayName: `读者 #${numericUid}`,
      identities,
      recentEvents: recentEvents(userRow),
      recentProducts: products,
      adminLogs: logs,
    };
  }

  function logAdminInterest(session, { uid, topicId, action, beforeWeight, afterWeight, note }) {
    db.prepare(
      `INSERT INTO interest_admin_log (uid, topic_id, action, before_weight, after_weight, note,
                                       actor_id, actor_name, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      uid,
      topicId || null,
      action,
      beforeWeight ?? null,
      afterWeight ?? null,
      note || '',
      session.user.id ?? null,
      session.user.displayName || session.user.username || '管理员',
      now().toISOString(),
    );
  }

  function setManualWeight(session, uid, topicId, input = {}) {
    requireAdmin(session);
    const numericUid = Number(uid);
    if (!Number.isInteger(numericUid) || numericUid <= 0) throw badRequest('INVALID_INPUT', 'uid 无效');
    const userRow = prefsOf(numericUid);
    const topic = db.prepare('SELECT id, label FROM topics WHERE id = ?').get(topicId);
    if (!topic) throw notFound('主题不存在');
    const manualWeight = requireNumber(input.manualWeight, 'manualWeight', { min: -100, max: 100 });
    const note = optionalString(input.note, '原因', { min: 0, max: 300 });
    const current = db
      .prepare('SELECT manual_weight FROM interest_manual_adjustments WHERE uid = ? AND topic_id = ?')
      .get(numericUid, topicId);
    const beforeWeight = current?.manual_weight ?? 0;
    const nowIso = now().toISOString();
    transaction(db, () => {
      db.prepare(
        `INSERT INTO interest_manual_adjustments (uid, topic_id, manual_weight, note, updated_by, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(uid, topic_id) DO UPDATE SET manual_weight = excluded.manual_weight,
           note = excluded.note, updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
      ).run(numericUid, topicId, manualWeight, note, session.user.id ?? null, nowIso);
      logAdminInterest(session, {
        uid: numericUid,
        topicId,
        action: 'SET_MANUAL_WEIGHT',
        beforeWeight,
        afterWeight: manualWeight,
        note,
      });
    });
    return adminProfile(session, numericUid);
  }

  function resetManualWeight(session, uid, topicId, input = {}) {
    requireAdmin(session);
    const numericUid = Number(uid);
    if (!Number.isInteger(numericUid) || numericUid <= 0) throw badRequest('INVALID_INPUT', 'uid 无效');
    const userRow = prefsOf(numericUid);
    const note = optionalString(input.note, '原因', { min: 0, max: 300 });
    const current = db
      .prepare('SELECT manual_weight FROM interest_manual_adjustments WHERE uid = ? AND topic_id = ?')
      .get(numericUid, topicId);
    if (!current) throw notFound('该主题没有人工调整');
    transaction(db, () => {
      db.prepare('DELETE FROM interest_manual_adjustments WHERE uid = ? AND topic_id = ?').run(numericUid, topicId);
      logAdminInterest(session, {
        uid: numericUid,
        topicId,
        action: 'RESET_MANUAL_WEIGHT',
        beforeWeight: current.manual_weight,
        afterWeight: 0,
        note,
      });
    });
    return adminProfile(session, numericUid);
  }

  function clearHistoryForUser(session, uid, input = {}) {
    requireAdmin(session);
    const numericUid = Number(uid);
    if (!Number.isInteger(numericUid) || numericUid <= 0) throw badRequest('INVALID_INPUT', 'uid 无效');
    const userRow = prefsOf(numericUid);
    const note = optionalString(input.note, '原因', { min: 0, max: 300 });
    const nextVersion = userRow.consent_version + 1;
    transaction(db, () => {
      db.prepare('DELETE FROM interest_contributions WHERE uid = ?').run(numericUid);
      db.prepare('DELETE FROM product_view_events WHERE uid = ?').run(numericUid);
      db.prepare('UPDATE user_prefs SET consent_version = ?, updated_at = ? WHERE uid = ?').run(
        nextVersion,
        now().toISOString(),
        numericUid,
      );
      logAdminInterest(session, {
        uid: numericUid,
        topicId: null,
        action: 'CLEAR_HISTORY',
        beforeWeight: null,
        afterWeight: null,
        note: note || `清除商品兴趣历史，consent_version ${userRow.consent_version} → ${nextVersion}`,
      });
    });
    return adminProfile(session, numericUid);
  }

  return {
    profileForUser,
    decisionAggregate,
    profileResponseForUser,
    recentEvents,
    recentActivitySummary,
    recordProductView,
    updatePersonalization,
    getMyInterest,
    adminListProfiles,
    adminProfile,
    setManualWeight,
    resetManualWeight,
    clearHistoryForUser,
    interestOf,
    actionLabels: ACTION_LABELS,
  };
}
