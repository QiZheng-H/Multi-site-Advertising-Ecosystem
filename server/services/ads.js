import {
  ApiError,
  badRequest,
  conflict,
  forbidden,
  notFound,
  requireString,
  unauthorized,
} from '../lib/errors.js';
import { randomId, randomToken } from '../lib/security.js';
import {
  businessDateOf,
  endOfBeijingDay,
  startOfBeijingDay,
} from '../lib/time.js';
import {
  aggregateInterest,
  interestOf,
  isThemeEligible,
  rankCandidates,
  scoreCandidate,
} from '../domain/recommendation.js';
import {
  assertContentForSlot,
  contentSummary,
  ensureObject,
  getContentRow,
  getSlotRow,
  getUserRow,
  parseJson,
  requireAdmin,
  requireBackoffice,
  requireContentRow,
  requireContentSession,
  requireSlotRow,
} from './helpers.js';

const AD_LABELS = { shiyue: '推广', zhoubao: '广告', shengyu: '赞助' };
const REASON_ACTION_LABELS = { read: '阅读', finish: '读完', listen: '收听', favorite: '收藏' };
const FEEDBACK_DAYS = 7;

/**
 * Ads: candidate evaluation, reservation, impression confirmation, click
 * attribution, feedback, release and read-only preview. All writes for one
 * reservation/confirmation happen inside one database transaction; no
 * external service is called while holding the transaction.
 */
export function createAdsService({ db, config, now, interest }) {
  const priceCents = config.impressionPriceCents;

  function labelForSite(siteId) {
    return AD_LABELS[siteId] || '广告';
  }

  function siteLabels() {
    return new Map(db.prepare('SELECT id, name, full_name FROM sites').all().map((row) => [row.id, row]));
  }

  function topicLabels() {
    return new Map(db.prepare('SELECT id, label FROM topics').all().map((row) => [row.id, row.label]));
  }

  function emptyProfile(today) {
    return aggregateInterest([], {
      todayDate: today,
      windowDays: config.interestWindowDays,
      halfLifeDays: config.interestHalfLifeDays,
    });
  }

  function normalizeExclusions(values) {
    if (values === undefined) return [];
    if (!Array.isArray(values)) throw badRequest('INVALID_INPUT', 'excludeSites 必须为数组');
    const sites = new Set(db.prepare('SELECT id FROM sites').all().map((row) => row.id));
    const unique = [];
    for (const value of values) {
      if (typeof value !== 'string' || !sites.has(value)) {
        throw badRequest('INVALID_INPUT', '排除的站点不存在');
      }
      if (!unique.includes(value)) unique.push(value);
    }
    return unique;
  }

  function validatePage({ siteId, slotId, contentId, allowDisabledSlot }) {
    const content = requireContentRow(db, contentId);
    const slot = requireSlotRow(db, slotId);
    if (!siteId) siteId = content.site_id;
    if (content.site_id !== siteId || slot.site_id !== siteId) {
      throw badRequest('SITE_MISMATCH', '站点、内容和广告位不匹配');
    }
    assertContentForSlot(content, slot);
    if (!allowDisabledSlot && !slot.enabled) {
      throw conflict('SLOT_DISABLED', '该广告位已停用');
    }
    return { siteId, content, slot };
  }

  function buildFeedbackSubject(userRow, session) {
    if (userRow) return { type: 'user', key: String(userRow.id) };
    return { type: 'session', key: session.id };
  }

  function buildContext({
    siteId,
    content,
    slot,
    userRow,
    session,
    preview,
    excludeSites,
    nowDate,
  }) {
    const today = businessDateOf(nowDate);
    const profileData = interest.profileForUser(
      userRow || { id: 0, consent_version: 1, personalization_enabled: 0 },
      { excludeSites, baseline: true, nowDate: today },
    );
    const authorized = Boolean(profileData.enabled);
    const frequencyKey = preview
      ? (userRow ? `user:${userRow.id}` : `preview:${session?.id || 'none'}`)
      : userRow && authorized
        ? `user:${userRow.id}`
        : userRow
          ? `session:${session.id}`
          : `guest:${session.id}`;
    const feedbackSubject = userRow
      ? { type: 'user', key: String(userRow.id) }
      : { type: 'session', key: session.id };
    return {
      siteId,
      content,
      slot,
      pageTopic: content.topic_id,
      topicLabel: content.topic_label,
      userRow,
      userId: userRow?.id || null,
      personalizationEnabled: authorized,
      profile: profileData.aggregate,
      baselineProfile: profileData.baselineAggregate,
      excludeSites: [...excludeSites],
      frequencyKey,
      feedbackSubject,
      businessDate: today,
      nowDate,
      nowMs: nowDate.getTime(),
      preview,
      session,
      sessionId: session?.id || null,
      requestId: null,
    };
  }

  function actualContext(session, body, nowDate) {
    requireContentSession(session);
    ensureObject(body);
    const slotId = requireString(body.slotId, 'slotId', { min: 1, max: 100 });
    const contentId = requireString(body.contentId, 'contentId', { min: 1, max: 160 });
    const { siteId, content, slot } = validatePage({
      siteId: session.context,
      slotId,
      contentId,
      allowDisabledSlot: false,
    });
    const userRow = session.kind === 'user' ? getUserRow(db, session.userId) : null;
    if (session.kind === 'user' && !userRow) throw unauthorized();
    return buildContext({
      siteId,
      content,
      slot,
      userRow,
      session,
      preview: false,
      excludeSites: [],
      nowDate,
    });
  }

  function previewContext(adminSession, body, nowDate) {
    requireAdmin(adminSession);
    ensureObject(body);
    if (!Number.isInteger(body.userId)) throw badRequest('INVALID_INPUT', 'userId 必须为整数');
    const userRow = getUserRow(db, body.userId);
    if (!userRow) throw notFound('演示用户不存在');
    const siteId = requireString(body.siteId, 'siteId', { min: 1, max: 40 });
    const slotId = requireString(body.slotId, 'slotId', { min: 1, max: 100 });
    const contentId = requireString(body.contentId, 'contentId', { min: 1, max: 160 });
    const { content, slot } = validatePage({ siteId, slotId, contentId, allowDisabledSlot: true });
    const excludeSites = normalizeExclusions(body.excludeSites);
    const context = buildContext({
      siteId,
      content,
      slot,
      userRow,
      session: adminSession,
      preview: true,
      excludeSites,
      nowDate,
    });
    context.requestId = typeof body.requestId === 'string' ? body.requestId : null;
    return context;
  }

  function feedbackBlocked(campaignId, context) {
    const row = db
      .prepare(
        `SELECT expires_at FROM ad_feedback
         WHERE campaign_id = ? AND subject_type = ? AND subject_key = ? AND expires_at > ?`,
      )
      .get(campaignId, context.feedbackSubject.type, context.feedbackSubject.key, context.nowDate.toISOString());
    return row ? row.expires_at : null;
  }

  function frequencyUsage(campaignId, frequencyKey, businessDate) {
    const row = db
      .prepare(
        `SELECT reserved_count, impression_count FROM campaign_frequency
         WHERE campaign_id = ? AND frequency_key = ? AND business_date = ?`,
      )
      .get(campaignId, frequencyKey, businessDate);
    return row ? row.reserved_count + row.impression_count : 0;
  }

  function loadCampaignCreativesForSlot(slotId) {
    return db
      .prepare(
        `SELECT c.id AS campaign_id, c.name AS campaign_name, c.advertiser_org_id,
                c.topic_id, c.review_status, c.paused, c.start_at, c.end_at,
                c.total_budget_cents, c.spent_cents, c.reserved_cents, c.frequency_per_day,
                c.priority, c.creative_version, o.name AS advertiser_name, t.label AS topic_label,
                cc.id AS creative_id, cc.slot_id, cc.title, cc.body, cc.cta_text, cc.landing_url,
                cc.image_url
         FROM campaign_creatives cc
         JOIN campaigns c ON c.id = cc.campaign_id
         JOIN advertiser_orgs o ON o.id = c.advertiser_org_id
         JOIN topics t ON t.id = c.topic_id
         WHERE cc.slot_id = ?
         ORDER BY c.id`,
      )
      .all(slotId);
  }

  function evaluateCandidates(context) {
    const rows = loadCampaignCreativesForSlot(context.slot.id);
    const nowMs = context.nowMs;
    const topic = context.pageTopic;
    const candidates = [];
    for (const row of rows) {
      const blockingReasons = [];
      const reviewStatus = row.review_status;
      if (reviewStatus !== 'APPROVED') {
        const labels = {
          DRAFT: '计划尚未提交审核',
          PENDING_REVIEW: '计划待审核',
          REJECTED: '审核未通过',
        };
        blockingReasons.push(labels[reviewStatus] || '计划未通过审核');
      } else if (row.paused) {
        blockingReasons.push('计划已暂停');
      }
      if (!context.slot.enabled) blockingReasons.push('广告位已停用');
      const inSchedule = nowMs >= Date.parse(row.start_at) && nowMs <= Date.parse(row.end_at);
      if (!inSchedule) blockingReasons.push('不在投放时段');
      const remainingBudget = row.total_budget_cents - row.spent_cents - row.reserved_cents;
      if (remainingBudget < priceCents) blockingReasons.push('剩余预算不足');
      const usage = frequencyUsage(row.campaign_id, context.frequencyKey, context.businessDate);
      if (usage >= row.frequency_per_day) blockingReasons.push('已达今日上限');
      const blockedUntil = feedbackBlocked(row.campaign_id, context);
      if (blockedUntil) {
        blockingReasons.push(
          context.feedbackSubject.type === 'user' ? '该用户已将此计划标记为不感兴趣' : '当前会话已将此计划标记为不感兴趣',
        );
      }
      const missingCreative =
        !row.title?.trim() || !row.body?.trim() || !row.cta_text?.trim() || !row.landing_url?.trim();
      if (missingCreative) blockingReasons.push('素材不完整');
      if (row.topic_id !== topic) {
        if (!context.personalizationEnabled) {
          blockingReasons.push('未开启跨站个性化，仅匹配当前页面主题');
        } else {
          const value = interestOf(context.profile, row.topic_id);
          if (value < config.interestThreshold) {
            const baselineRaw = context.baselineProfile.topics?.[row.topic_id]?.raw || 0;
            const currentRaw = context.profile.topics?.[row.topic_id]?.raw || 0;
            if (context.excludeSites.length > 0 && baselineRaw > currentRaw + 1e-9) {
              blockingReasons.push('相关来源站点已被排除，兴趣分不足 0.15');
            } else {
              blockingReasons.push('兴趣分不足 0.15');
            }
          }
        }
      }
      const score = scoreCandidate({
        topicId: row.topic_id,
        pageTopic: topic,
        priority: row.priority,
        profile: context.profile,
        personalizationEnabled: context.personalizationEnabled,
        weights: config.weights,
      });
      const baselineInterest = context.personalizationEnabled
        ? interestOf(context.baselineProfile, row.topic_id)
        : 0;
      candidates.push({
        campaignId: row.campaign_id,
        campaignName: row.campaign_name,
        advertiserOrgId: row.advertiser_org_id,
        advertiserName: row.advertiser_name,
        topicId: row.topic_id,
        topicLabel: row.topic_label,
        priority: row.priority,
        reviewStatus: row.review_status,
        paused: Boolean(row.paused),
        usageToday: usage,
        frequencyLimit: row.frequency_per_day,
        budgetRemainingCents: remainingBudget,
        eligible: blockingReasons.length === 0,
        blockingReasons,
        score: {
          ...score,
          baselineInterest,
        },
        creative: {
          id: row.creative_id,
          slotId: row.slot_id,
          title: row.title,
          body: row.body,
          ctaText: row.cta_text,
          landingUrl: row.landing_url,
          imageUrl: row.image_url,
        },
        creativeVersion: row.creative_version,
        rank: null,
        attempt: null,
      });
    }

    const eligible = candidates.filter((candidate) => candidate.eligible);
    const ranked = rankCandidates(eligible);
    ranked.forEach((candidate, index) => {
      candidate.rank = index + 1;
      candidate.wouldAttempt = index < config.maxReservationAttempts;
    });
    const ineligible = candidates.filter((candidate) => !candidate.eligible);
    ineligible.sort((a, b) => {
      if (b.score.total !== a.score.total) return b.score.total - a.score.total;
      return a.campaignId - b.campaignId;
    });
    return { ranked, all: [...ranked, ...ineligible] };
  }

  function buildReasons(candidate, context, labels) {
    const reasons = [];
    if (candidate.topicId === context.pageTopic) {
      reasons.push(`当前页面主题为「${context.topicLabel}」，与广告主题匹配`);
    }
    if (!context.personalizationEnabled) {
      reasons.push('你尚未开启跨站个性化，这条广告仅按当前页面主题匹配');
    } else {
      const topicProfile = context.profile.topics?.[candidate.topicId];
      if (topicProfile && topicProfile.raw > 0) {
        const siteBits = Object.entries(topicProfile.bySite)
          .sort((a, b) => b[1].raw - a[1].raw)
          .slice(0, 2)
          .map(([siteId, site]) => {
            const actionWords = ['read', 'finish', 'listen', 'favorite']
              .filter((action) => site.actions[action] > 0)
              .map((action) => REASON_ACTION_LABELS[action]);
            const label = labels.get(siteId)?.name || siteId;
            return `${label}${[...new Set(actionWords)].join('、')}`;
          });
        if (siteBits.length > 0) {
          reasons.push(
            `你近期在${siteBits.join('和')}了${candidate.topicLabel}类内容，形成了 ${topicProfile.interest.toFixed(2)} 的主题兴趣`,
          );
        }
      }
      if (reasons.length === 0) {
        reasons.push('当前页面主题与广告主题匹配，按页面上下文进行推荐');
      }
    }
    return reasons.slice(0, 3);
  }

  function fallbackFor(context) {
    const row = db
      .prepare(
        `SELECT c.*, t.label AS topic_label, s.name AS site_name
         FROM content c
         JOIN topics t ON t.id = c.topic_id
         JOIN sites s ON s.id = c.site_id
         WHERE c.site_id = ? AND c.topic_id = ? AND c.id <> ?
         ORDER BY CASE WHEN c.type = ? THEN 0 ELSE 1 END, c.id
         LIMIT 1`,
      )
      .get(context.siteId, context.pageTopic, context.content.id, context.content.type);
    if (!row) return null;
    return {
      label: '推荐阅读',
      kind: 'inhouse',
      content: contentSummary(row),
      note: '站内自有推荐，不扣广告主预算',
    };
  }

  function buildAdResponse(context, candidate, delivery, expiresAt, reasons) {
    return {
      filled: true,
      ad: {
        deliveryToken: delivery.deliveryToken,
        clickUrl: `/go/${delivery.deliveryToken}`,
        label: labelForSite(context.siteId),
        advertiserName: candidate.advertiserName,
        campaignName: candidate.campaignName,
        topicId: candidate.topicId,
        topicLabel: candidate.topicLabel,
        title: candidate.creative.title,
        body: candidate.creative.body,
        ctaText: candidate.creative.ctaText,
        imageUrl: candidate.creative.imageUrl,
        expiresAt,
        reasons,
        decisionNo: delivery.decisionNo,
      },
      fallback: null,
    };
  }

  function buildNoFillResponse(context, decisionNo) {
    return {
      filled: false,
      ad: null,
      reasons: ['当前暂时没有与这次浏览匹配的付费推广'],
      fallback: fallbackFor(context),
      decisionNo,
      fallbackKind: 'inhouse',
    };
  }

  function sendNoFillRequest(context, { decisionNo, requestKey, requestId, candidates, nowIso }) {
    const response = {
      decisionNo,
      requestId,
      ...buildNoFillResponse(context, decisionNo),
    };
    db.prepare(
      `INSERT INTO ad_requests (decision_no, request_key, status, delivery_id, context, session_id, user_id,
                                request_id, slot_id, content_id, page_topic, rule_version, frequency_key,
                                candidates_json, winner_json, response_json, business_date, created_at)
       VALUES (?, ?, 'NO_FILL', NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)`,
    ).run(
      decisionNo,
      requestKey,
      context.siteId,
      context.sessionId,
      context.userId,
      requestId,
      context.slot.id,
      context.content.id,
      context.pageTopic,
      config.ruleVersion,
      context.frequencyKey,
      JSON.stringify(candidates),
      JSON.stringify(response),
      context.businessDate,
      nowIso,
    );
    return response;
  }

  function normalizeAttemptCandidate(candidate, result) {
    return {
      ...candidate,
      attempt: result,
    };
  }

  function recheckAvailability(context, candidate) {
    const campaign = db.prepare('SELECT * FROM campaigns WHERE id = ?').get(candidate.campaignId);
    if (!campaign) return null;
    if (campaign.review_status !== 'APPROVED' || campaign.paused) return null;
    if (context.nowMs < Date.parse(campaign.start_at) || context.nowMs > Date.parse(campaign.end_at)) return null;
    const remaining = campaign.total_budget_cents - campaign.spent_cents - campaign.reserved_cents;
    if (remaining < priceCents) return null;
    const usage = frequencyUsage(campaign.id, context.frequencyKey, context.businessDate);
    if (usage >= campaign.frequency_per_day) return null;
    if (feedbackBlocked(campaign.id, context)) return null;
    const creative = db
      .prepare('SELECT * FROM campaign_creatives WHERE campaign_id = ? AND slot_id = ?')
      .get(campaign.id, context.slot.id);
    if (!creative) return null;
    if (
      !creative.title?.trim() ||
      !creative.body?.trim() ||
      !creative.cta_text?.trim() ||
      !creative.landing_url?.trim()
    ) {
      return null;
    }
    return { campaign, creative };
  }

  /**
   * Attempts one reservation inside the caller's open IMMEDIATE transaction.
   * Order: lock/update campaign budget, then the daily frequency row, then
   * create the delivery. Any failure requires rolling the transaction back.
   */
  function tryReserveWithinTransaction(context, candidate, { decisionNo, requestKey, requestId, nowDate }) {
    const nowIso = nowDate.toISOString();
    const live = recheckAvailability(context, candidate);
    if (!live) return { ok: false, reason: '抢占失败，额度或频次已变化' };
    const { campaign, creative } = live;
    const expiresAtMs = Math.min(
      nowDate.getTime() + config.reservationSeconds * 1000,
      Date.parse(campaign.end_at),
      endOfBeijingDay(context.businessDate).getTime(),
    );
    if (expiresAtMs <= nowDate.getTime()) {
      return { ok: false, reason: '投放时段已结束' };
    }
    const budgetUpdate = db
      .prepare(
        `UPDATE campaigns
         SET reserved_cents = reserved_cents + ?
         WHERE id = ? AND review_status = 'APPROVED' AND paused = 0
           AND spent_cents + reserved_cents + ? <= total_budget_cents`,
      )
      .run(priceCents, campaign.id, priceCents);
    if (Number(budgetUpdate.changes) !== 1) {
      return { ok: false, reason: '预算余额不足' };
    }
    const frequency = db
      .prepare(
        `SELECT reserved_count, impression_count FROM campaign_frequency
         WHERE campaign_id = ? AND frequency_key = ? AND business_date = ?`,
      )
      .get(campaign.id, context.frequencyKey, context.businessDate);
    if (frequency) {
      if (frequency.reserved_count + frequency.impression_count >= campaign.frequency_per_day) {
        return { ok: false, reason: '已达今日上限' };
      }
      db.prepare(
        `UPDATE campaign_frequency SET reserved_count = reserved_count + 1
         WHERE campaign_id = ? AND frequency_key = ? AND business_date = ?`,
      ).run(campaign.id, context.frequencyKey, context.businessDate);
    } else {
      db.prepare(
        `INSERT INTO campaign_frequency (campaign_id, frequency_key, business_date, reserved_count, impression_count)
         VALUES (?, ?, ?, 1, 0)`,
      ).run(campaign.id, context.frequencyKey, context.businessDate);
    }

    const sourceSites = (context.profile.topics?.[candidate.topicId]?.sourceSites || []).slice();
    const token = randomToken(18);
    const creativeSnapshot = {
      id: creative.id,
      slotId: creative.slot_id,
      title: creative.title,
      body: creative.body,
      ctaText: creative.cta_text,
      landingUrl: creative.landing_url,
      imageUrl: creative.image_url,
    };
    const insert = db
      .prepare(
        `INSERT INTO ad_deliveries (delivery_token, request_key, campaign_id, creative_id, creative_version, site_id, slot_id,
                                    content_id, page_topic, user_id, session_id, frequency_key, business_date, price_cents,
                                    status, creative_json, landing_url, interest_source_json, expires_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', ?, ?, ?, ?, ?)`,
      )
      .run(
        token,
        requestKey,
        campaign.id,
        creative.id,
        campaign.creative_version,
        context.siteId,
        context.slot.id,
        context.content.id,
        context.pageTopic,
        context.userId,
        context.sessionId,
        context.frequencyKey,
        context.businessDate,
        priceCents,
        JSON.stringify(creativeSnapshot),
        creative.landing_url,
        JSON.stringify(sourceSites),
        new Date(expiresAtMs).toISOString(),
        nowIso,
      );
    const delivery = {
      deliveryToken: token,
      deliveryId: Number(insert.lastInsertRowid),
      decisionNo,
      campaignId: campaign.id,
      campaignName: campaign.name,
      advertiserName: candidate.advertiserName,
      topicId: candidate.topicId,
      topicLabel: candidate.topicLabel,
      creative: {
        title: creative.title,
        body: creative.body,
        ctaText: creative.cta_text,
        imageUrl: creative.image_url,
      },
      expiresAt: new Date(expiresAtMs).toISOString(),
      reasons: buildReasons(candidate, context, siteLabels()),
      sourceSites,
    };
    return { ok: true, delivery };
  }

  function requireRequestId(body) {
    return requireString(body.requestId, 'requestId', { min: 8, max: 160 });
  }

  function makeDecisionNo(businessDate) {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const candidate = `ZT-${businessDate.replaceAll('-', '')}-${randomId(4).toUpperCase()}`;
      if (!db.prepare('SELECT 1 FROM ad_requests WHERE decision_no = ?').get(candidate)) return candidate;
    }
    return `ZT-${Date.now()}-${randomId(6).toUpperCase()}`;
  }

  /**
   * POST /api/ads/decide implementation. Returns the stored response when the
   * same site+slot+session+requestId is retried. Ranking happens before the
   * reservation transaction; at most the top three eligible candidates are
   * attempted inside it.
   */
  function decide(session, body = {}) {
    requireContentSession(session);
    ensureObject(body);
    const requestId = requireRequestId(body);
    const { siteId, slotId, contentId } = {
      siteId: session.context,
      slotId: requireString(body.slotId, 'slotId', { min: 1, max: 100 }),
      contentId: requireString(body.contentId, 'contentId', { min: 1, max: 160 }),
    };
    const requestKey = `${session.context}:${slotId}:${session.id}:${requestId}`;
    const existing = db.prepare('SELECT response_json FROM ad_requests WHERE request_key = ?').get(requestKey);
    if (existing) return parseJson(existing.response_json, {});

    const nowDate = now();
    // Validate and load content/slot after the idempotency fast path.
    const validated = actualContext(session, { slotId, contentId }, nowDate);
    const nowIso = nowDate.toISOString();
    const decisionNo = makeDecisionNo(validated.businessDate);
    const evaluation = evaluateCandidates(validated);

    db.exec('BEGIN IMMEDIATE');
    try {
      const duplicate = db.prepare('SELECT response_json FROM ad_requests WHERE request_key = ?').get(requestKey);
      if (duplicate) {
        db.exec('COMMIT');
        return parseJson(duplicate.response_json, {});
      }
      const ranked = evaluation.ranked;
      const attempts = [];
      for (const candidate of ranked.slice(0, config.maxReservationAttempts)) {
        const reservation = tryReserveWithinTransaction(validated, candidate, {
          decisionNo,
          requestKey,
          requestId,
          nowDate,
        });
        if (reservation.ok) {
          const adResponse = {
            decisionNo,
            requestId,
            ...buildAdResponse(validated, candidate, reservation.delivery, reservation.delivery.expiresAt, reservation.delivery.reasons),
          };
          attempts.push(normalizeAttemptCandidate(candidate, { attempted: true, result: 'SUCCESS' }));
          const logCandidates = evaluation.all.map((entry) => {
            if (entry.campaignId === candidate.campaignId) {
              return { ...entry, attempt: { attempted: true, result: 'SUCCESS' }, selected: true };
            }
            const failedAttempt = attempts.find((item) => item.campaignId === entry.campaignId);
            return failedAttempt ? { ...entry, attempt: failedAttempt.attempt } : entry;
          });
          db.prepare(
            `INSERT INTO ad_requests (decision_no, request_key, status, delivery_id, context, session_id, user_id,
                                      request_id, slot_id, content_id, page_topic, rule_version, frequency_key,
                                      candidates_json, winner_json, response_json, business_date, created_at)
             VALUES (?, ?, 'FILLED', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          ).run(
            decisionNo,
            requestKey,
            reservation.delivery.deliveryId,
            validated.siteId,
            validated.sessionId,
            validated.userId,
            requestId,
            validated.slot.id,
            validated.content.id,
            validated.pageTopic,
            config.ruleVersion,
            validated.frequencyKey,
            JSON.stringify(logCandidates),
            JSON.stringify({
              campaignId: candidate.campaignId,
              campaignName: candidate.campaignName,
              score: candidate.score,
              reasons: reservation.delivery.reasons,
              sourceSites: reservation.delivery.sourceSites,
              creativeVersion: candidate.creativeVersion,
            }),
            JSON.stringify(adResponse),
            validated.businessDate,
            nowIso,
          );
          db.exec('COMMIT');
          return adResponse;
        }
        attempts.push(normalizeAttemptCandidate(candidate, { attempted: true, result: 'FAILED', message: reservation.reason }));
      }
      const noFill = {
        decisionNo,
        requestId,
        ...buildNoFillResponse(validated, decisionNo),
      };
      const logCandidates = evaluation.all.map((candidate) => {
        const attempt = attempts.find((item) => item.campaignId === candidate.campaignId);
        return attempt ? { ...candidate, attempt: attempt.attempt } : candidate;
      });
      db.prepare(
        `INSERT INTO ad_requests (decision_no, request_key, status, delivery_id, context, session_id, user_id,
                                  request_id, slot_id, content_id, page_topic, rule_version, frequency_key,
                                  candidates_json, winner_json, response_json, business_date, created_at)
         VALUES (?, ?, 'NO_FILL', NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)`,
      ).run(
        decisionNo,
        requestKey,
        validated.siteId,
        validated.sessionId,
        validated.userId,
        requestId,
        validated.slot.id,
        validated.content.id,
        validated.pageTopic,
        config.ruleVersion,
        validated.frequencyKey,
        JSON.stringify(logCandidates),
        JSON.stringify(noFill),
        validated.businessDate,
        nowIso,
      );
      db.exec('COMMIT');
      return noFill;
    } catch (error) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore
      }
      throw error;
    }
  }

  function replaceCandidate(all, campaignId, patch) {
    return all.map((candidate) => (candidate.campaignId === campaignId ? { ...candidate, ...patch } : candidate));
  }

  function releasePendingWithinTransaction(delivery, nowIso, nowMs) {
    if (delivery.status !== 'PENDING') return false;
    if (Date.parse(delivery.expires_at) > nowMs) return false;
    const updated = db
      .prepare(
        `UPDATE ad_deliveries SET status = 'RELEASED', released_at = ?
         WHERE id = ? AND status = 'PENDING'`,
      )
      .run(nowIso, delivery.id);
    if (Number(updated.changes) !== 1) return false;
    const campaign = db
      .prepare(
        `UPDATE campaigns SET reserved_cents = reserved_cents - ?
         WHERE id = ? AND reserved_cents >= ?`,
      )
      .run(delivery.price_cents, delivery.campaign_id, delivery.price_cents);
    if (Number(campaign.changes) !== 1) {
      throw new Error(`账本不一致：无法释放计划 ${delivery.campaign_id} 的预占金额`);
    }
    const freq = db
      .prepare(
        `UPDATE campaign_frequency
         SET reserved_count = reserved_count - 1
         WHERE campaign_id = ? AND frequency_key = ? AND business_date = ? AND reserved_count >= 1`,
      )
      .run(delivery.campaign_id, delivery.frequency_key, delivery.business_date);
    if (Number(freq.changes) !== 1) {
      throw new Error(`频次不一致：无法释放投放 ${delivery.id} 的预占次数`);
    }
    return true;
  }

  function confirmImpression(session, input = {}) {
    requireContentSession(session);
    ensureObject(input);
    const deliveryToken = requireString(input.deliveryToken, 'deliveryToken', { min: 8, max: 200 });
    const initial = db.prepare('SELECT * FROM ad_deliveries WHERE delivery_token = ?').get(deliveryToken);
    if (!initial) throw notFound('投放凭据不存在');
    if (initial.session_id !== session.id || initial.site_id !== session.context) {
      throw forbidden('投放凭据不属于当前会话');
    }
    const nowDate = now();
    const nowIso = nowDate.toISOString();
    let expired = false;
    let result;
    db.exec('BEGIN IMMEDIATE');
    try {
      const delivery = db.prepare('SELECT * FROM ad_deliveries WHERE id = ?').get(initial.id);
      if (delivery.status === 'IMPRESSED') {
        db.exec('COMMIT');
        return {
          status: 'IMPRESSED',
          impressionAt: delivery.impression_at,
          duplicate: true,
          chargedCents: 0,
          deliveryToken: delivery.delivery_token,
        };
      }
      if (delivery.status === 'RELEASED') {
        db.exec('ROLLBACK');
        throw conflict('DELIVERY_EXPIRED', '广告预占已过期，请重新加载');
      }
      if (Date.parse(delivery.expires_at) <= nowDate.getTime()) {
        releasePendingWithinTransaction(delivery, nowIso, nowDate.getTime());
        db.exec('COMMIT');
        expired = true;
      } else {
        const impressionBusinessDate = businessDateOf(nowDate);
        const updated = db
          .prepare(
            `UPDATE ad_deliveries
             SET status = 'IMPRESSED', impression_at = ?, impression_business_date = ?
             WHERE id = ? AND status = 'PENDING' AND expires_at > ?`,
          )
          .run(nowIso, impressionBusinessDate, delivery.id, nowIso);
        if (Number(updated.changes) !== 1) {
          db.exec('ROLLBACK');
          throw conflict('DELIVERY_EXPIRED', '广告预占状态已变化，请重新加载');
        }
        const campaign = db
          .prepare(
            `UPDATE campaigns
             SET reserved_cents = reserved_cents - ?, spent_cents = spent_cents + ?
             WHERE id = ? AND reserved_cents >= ?`,
          )
          .run(delivery.price_cents, delivery.price_cents, delivery.campaign_id, delivery.price_cents);
        if (Number(campaign.changes) !== 1) {
          throw new Error(`账本不一致：计划 ${delivery.campaign_id} 无法从预占转入已花费`);
        }
        const freq = db
          .prepare(
            `UPDATE campaign_frequency
             SET reserved_count = reserved_count - 1, impression_count = impression_count + 1
             WHERE campaign_id = ? AND frequency_key = ? AND business_date = ? AND reserved_count >= 1`,
          )
          .run(delivery.campaign_id, delivery.frequency_key, delivery.business_date);
        if (Number(freq.changes) !== 1) {
          throw new Error(`频次不一致：投放 ${delivery.id} 无法确认曝光`);
        }
        db.prepare(
          `INSERT INTO billing_ledger (delivery_id, campaign_id, site_id, slot_id, content_id, creative_id,
                                       creative_version, amount_cents, business_date, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run(
          delivery.id,
          delivery.campaign_id,
          delivery.site_id,
          delivery.slot_id,
          delivery.content_id,
          delivery.creative_id,
          delivery.creative_version,
          delivery.price_cents,
          impressionBusinessDate,
          nowIso,
        );
        db.exec('COMMIT');
        result = {
          status: 'IMPRESSED',
          impressionAt: nowIso,
          duplicate: false,
          chargedCents: delivery.price_cents,
          deliveryToken: delivery.delivery_token,
          businessDate: impressionBusinessDate,
        };
      }
    } catch (error) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore
      }
      throw error;
    }
    if (expired) throw conflict('DELIVERY_EXPIRED', '广告预占已过期，请重新加载');
    return result;
  }

  function clickByToken(deliveryToken) {
    if (typeof deliveryToken !== 'string' || !deliveryToken) throw notFound('投放链接无效');
    const nowDate = now();
    const nowIso = nowDate.toISOString();
    const initial = db.prepare('SELECT * FROM ad_deliveries WHERE delivery_token = ?').get(deliveryToken);
    if (!initial) throw notFound('投放链接无效');
    let expired = false;
    let landingUrl;
    db.exec('BEGIN IMMEDIATE');
    try {
      const delivery = db.prepare('SELECT * FROM ad_deliveries WHERE id = ?').get(initial.id);
      if (delivery.status === 'RELEASED') {
        db.exec('ROLLBACK');
        throw new ApiError(410, 'AD_EXPIRED', '这条广告已过期');
      }
      if (delivery.status === 'PENDING' && Date.parse(delivery.expires_at) <= nowDate.getTime()) {
        releasePendingWithinTransaction(delivery, nowIso, nowDate.getTime());
        db.exec('COMMIT');
        expired = true;
      } else {
        db.prepare(
          `UPDATE ad_deliveries SET first_click_at = COALESCE(first_click_at, ?)
           WHERE id = ? AND status IN ('PENDING', 'IMPRESSED')`,
        ).run(nowIso, delivery.id);
        landingUrl = delivery.landing_url;
        db.exec('COMMIT');
      }
    } catch (error) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore
      }
      throw error;
    }
    if (expired) throw new ApiError(410, 'AD_EXPIRED', '这条广告已过期');
    return { redirectUrl: landingUrl };
  }

  function feedback(session, input = {}) {
    requireContentSession(session);
    ensureObject(input);
    const deliveryToken = requireString(input.deliveryToken, 'deliveryToken', { min: 8, max: 200 });
    const delivery = db.prepare('SELECT * FROM ad_deliveries WHERE delivery_token = ?').get(deliveryToken);
    if (!delivery) throw notFound('投放凭据不存在');
    if (delivery.session_id !== session.id || delivery.site_id !== session.context) {
      throw forbidden('投放凭据不属于当前会话');
    }
    const subject = session.kind === 'user'
      ? { type: 'user', key: String(session.userId) }
      : { type: 'session', key: session.id };
    const nowDate = now();
    const nowIso = nowDate.toISOString();
    const expiresAt = new Date(nowDate.getTime() + FEEDBACK_DAYS * 24 * 60 * 60 * 1000).toISOString();
    let releasedCurrent = false;
    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare(
        `INSERT INTO ad_feedback (campaign_id, subject_type, subject_key, expires_at, created_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(campaign_id, subject_type, subject_key)
         DO UPDATE SET expires_at = excluded.expires_at, created_at = excluded.created_at`,
      ).run(delivery.campaign_id, subject.type, subject.key, expiresAt, nowIso);
      const current = db.prepare('SELECT * FROM ad_deliveries WHERE id = ?').get(delivery.id);
      if (current.status === 'PENDING') {
        const updated = db
          .prepare(
            `UPDATE ad_deliveries SET status = 'RELEASED', released_at = ?
             WHERE id = ? AND status = 'PENDING'`,
          )
          .run(nowIso, current.id);
        if (Number(updated.changes) === 1) {
          const campaign = db
            .prepare('UPDATE campaigns SET reserved_cents = reserved_cents - ? WHERE id = ? AND reserved_cents >= ?')
            .run(current.price_cents, current.campaign_id, current.price_cents);
          if (Number(campaign.changes) !== 1) throw new Error('反馈释放预占失败：预算不一致');
          const freq = db
            .prepare(
              `UPDATE campaign_frequency SET reserved_count = reserved_count - 1
               WHERE campaign_id = ? AND frequency_key = ? AND business_date = ? AND reserved_count >= 1`,
            )
            .run(current.campaign_id, current.frequency_key, current.business_date);
          if (Number(freq.changes) !== 1) throw new Error('反馈释放预占失败：频次不一致');
          releasedCurrent = true;
        }
      }
      db.exec('COMMIT');
    } catch (error) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore
      }
      throw error;
    }
    return {
      ok: true,
      blockedUntil: expiresAt,
      campaignId: delivery.campaign_id,
      releasedCurrentReservation: releasedCurrent,
      subjectType: subject.type,
    };
  }

  function releaseExpired(nowDate = now()) {
    const nowIso = nowDate.toISOString();
    const rows = db
      .prepare(
        `SELECT id FROM ad_deliveries
         WHERE status = 'PENDING' AND expires_at <= ?
         ORDER BY expires_at ASC, id ASC`,
      )
      .all(nowIso);
    let released = 0;
    let releasedCents = 0;
    if (rows.length === 0) return { released: 0, releasedCents: 0 };
    db.exec('BEGIN IMMEDIATE');
    try {
      for (const row of rows) {
        const delivery = db.prepare('SELECT * FROM ad_deliveries WHERE id = ?').get(row.id);
        if (!delivery || delivery.status !== 'PENDING') continue;
        if (Date.parse(delivery.expires_at) > nowDate.getTime()) continue;
        const changed = releasePendingWithinTransaction(delivery, nowIso, nowDate.getTime());
        if (changed) {
          released += 1;
          releasedCents += delivery.price_cents;
        }
      }
      db.exec('COMMIT');
    } catch (error) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore
      }
      throw error;
    }
    return { released, releasedCents };
  }

  function preview(adminSession, body = {}) {
    const nowDate = now();
    const context = previewContext(adminSession, body, nowDate);
    const evaluation = evaluateCandidates(context);
    const winner = evaluation.ranked[0] || null;
    const reasonsByCampaign = new Map();
    for (const candidate of evaluation.all) {
      if (!candidate.eligible) continue;
      if (winner && candidate.campaignId === winner.campaignId) {
        reasonsByCampaign.set(candidate.campaignId, buildReasons(candidate, context, siteLabels()));
      } else if (candidate.rank) {
        reasonsByCampaign.set(candidate.campaignId, [`得分排第 ${candidate.rank}`]);
      }
    }
    const fallback = winner ? null : fallbackFor(context);
    const profilePayload = interest.profileResponseForUser(context.userRow, {
      excludeSites: context.excludeSites,
      baseline: true,
      nowDate: context.businessDate,
    });
    delete profilePayload.contributions;

    const labels = siteLabels();
    const candidates = evaluation.all.map((candidate) => ({
      ...candidate,
      eligible: candidate.eligible,
      previewReasons: candidate.eligible
        ? reasonsByCampaign.get(candidate.campaignId) || []
        : candidate.blockingReasons,
      selected: winner ? candidate.campaignId === winner.campaignId : false,
    }));
    return {
      generatedAt: nowDate.toISOString(),
      ruleVersion: config.ruleVersion,
      weights: config.weights,
      threshold: config.interestThreshold,
      user: {
        id: context.userRow.id,
        displayName: context.userRow.display_name,
        username: context.userRow.username,
        email: context.userRow.email,
        personalizationEnabled: Boolean(context.userRow.personalization_enabled),
        consentVersion: context.userRow.consent_version,
      },
      site: { id: context.siteId, name: labels.get(context.siteId)?.full_name || context.siteId },
      slot: {
        id: context.slot.id,
        name: context.slot.name,
        placement: context.slot.placement,
        spec: context.slot.spec,
        enabled: Boolean(context.slot.enabled),
      },
      content: { id: context.content.id, title: context.content.title, type: context.content.type },
      pageTopic: {
        id: context.pageTopic,
        label: context.topicLabel,
      },
      personalization: {
        enabled: context.personalizationEnabled,
        frequencyKeyMode: 'account-preview',
        threshold: config.interestThreshold,
        excludedSites: context.excludeSites.map((siteId) => ({
          id: siteId,
          name: labels.get(siteId)?.name || siteId,
        })),
      },
      profile: profilePayload,
      recentEvents: interest.recentEvents(context.userRow),
      candidates,
      winner: winner
        ? {
            campaignId: winner.campaignId,
            campaignName: winner.campaignName,
            advertiserName: winner.advertiserName,
            topicId: winner.topicId,
            topicLabel: winner.topicLabel,
            score: winner.score,
            creative: winner.creative,
            previewReasons: reasonsByCampaign.get(winner.campaignId) || [],
            creativeVersion: winner.creativeVersion,
            adLabel: labelForSite(context.siteId),
          }
        : null,
      fallback,
      resultType: winner ? 'PAID' : fallback ? 'INHOUSE' : 'NONE',
      noFill: !winner,
    };
  }

  return {
    decide,
    confirmImpression,
    clickByToken,
    feedback,
    releaseExpired,
    preview,
    evaluateCandidates,
    buildReasons,
    frequencyUsage,
    priceCents,
  };
}
