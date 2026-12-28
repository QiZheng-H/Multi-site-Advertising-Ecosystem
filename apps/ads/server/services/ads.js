import {
  ApiError,
  badRequest,
  conflict,
  forbidden,
  notFound,
  requireString,
  unauthorized,
} from '../../../../packages/core/errors.js';
import { randomId, randomToken } from '../../../../packages/core/security.js';
import {
  businessDateOf,
  endOfBeijingDay,
} from '../../../../packages/core/time.js';
import {
  categoryInterestOf,
  interestOf,
  rankCandidates,
  scoreFallback,
  scorePersonalized,
} from '../../../../packages/core/domain/recommendation.js';
import {
  assertContentForSlot,
  contentSummary,
  ensureObject,
  getProductRow,
  getSlotRow,
  getUserRow,
  parseJson,
  requireAdmin,
  requireContentRow,
  requireSlotRow,
} from './helpers.js';

const FEEDBACK_DAYS = 7;

/**
 * Ad decision, two-stage reservation, impression confirmation, click
 * attribution, feedback and preview.
 *
 * A delivery reserves impression+click price at decision time. Impression
 * confirmation charges the impression and keeps the click reservation; the
 * first valid click charges the click. Expired reservations are released
 * idempotently (by timer and lazily at decision boundaries).
 */
export function createAdsService({ db, config, now, interest, identity }) {
  const impressionPriceCents = config.impressionPriceCents;
  const clickPriceCents = config.clickPriceCents;
  const totalReserveCents = impressionPriceCents + clickPriceCents;

  function siteLabels() {
    return new Map(db.prepare('SELECT id, name, full_name, kind FROM members').all().map((row) => [row.id, row]));
  }

  function emptyProfile(nowDate = now()) {
    return interest.decisionAggregate(null, { nowDate });
  }

  function validatePage({ siteId, slotId, contentId, allowDisabledSlot }) {
    const content = requireContentRow(db, contentId);
    const slot = requireSlotRow(db, slotId);
    if (!siteId) siteId = content.member_id;
    if (content.member_id !== siteId || slot.member_id !== siteId) {
      throw badRequest('SITE_MISMATCH', '站点、内容和广告位不匹配');
    }
    assertContentForSlot(content, slot);
    if (!allowDisabledSlot && !slot.enabled) {
      throw conflict('SLOT_DISABLED', '该广告位已停用');
    }
    if (slot.member_status !== 'active') throw conflict('MEMBER_DISABLED', '该媒体会员已停用');
    return { siteId, content, slot };
  }

  function buildContext({ siteId, content, slot, userRow, siteSessionId, preview, nowDate }) {
    const today = businessDateOf(nowDate);
    const enabled = Boolean(userRow?.personalization_enabled);
    const aggregate = interest.decisionAggregate(userRow || null, { nowDate });
    const activity = userRow
      ? interest.recentActivitySummary(userRow.id, { nowDate })
      : { recentTopicIds: [], recentProductIds: [], recentCategoryIds: [], recentViews: [] };
    const frequencyKey = enabled ? `user:${userRow.id}` : `site:${siteId}:${siteSessionId || 'none'}`;
    const feedbackSubject = userRow
      ? { type: 'user', key: String(userRow.id) }
      : { type: 'session', key: `session:${siteId}:${siteSessionId || 'none'}` };
    return {
      siteId,
      content,
      slot,
      pageTopic: content.topic_id,
      topicLabel: content.topic_label,
      userRow,
      userId: userRow?.id || null,
      personalizationEnabled: enabled,
      profile: aggregate,
      activity,
      frequencyKey,
      feedbackSubject,
      businessDate: today,
      nowDate,
      nowMs: nowDate.getTime(),
      preview,
      siteSessionId: siteSessionId || null,
      requestId: null,
    };
  }

  function actualContext(siteId, body, nowDate) {
    ensureObject(body);
    const slotId = requireString(body.slotId, 'slotId', { min: 1, max: 100 });
    const contentId = requireString(body.contentId, 'contentId', { min: 1, max: 160 });
    const siteSessionId = requireString(body.siteSessionId, 'siteSessionId', { min: 8, max: 200 });
    const { content, slot } = validatePage({
      siteId,
      slotId,
      contentId,
      allowDisabledSlot: false,
    });
    const uid = identity.resolveUid(siteId, body.localUserId, { required: false });
    const userRow = uid ? getUserRow(db, uid) : null;
    if (uid && !userRow) throw unauthorized();
    return buildContext({ siteId, content, slot, userRow, siteSessionId, preview: false, nowDate });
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
    const context = buildContext({
      siteId,
      content,
      slot,
      userRow,
      siteSessionId: `preview:${adminSession.id}`,
      preview: true,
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

  function frequencyRow(campaignId, frequencyKey, businessDate) {
    return db
      .prepare(
        `SELECT reserved_count, impression_count FROM campaign_frequency
         WHERE campaign_id = ? AND frequency_key = ? AND business_date = ?`,
      )
      .get(campaignId, frequencyKey, businessDate);
  }

  function frequencyUsage(campaignId, frequencyKey, businessDate) {
    const row = frequencyRow(campaignId, frequencyKey, businessDate);
    return row ? row.reserved_count + row.impression_count : 0;
  }

  function loadCampaignCreativesForSlot(slotId) {
    return db
      .prepare(
        `SELECT c.id AS campaign_id, c.name AS campaign_name, c.member_id, c.topic_id, c.product_id,
                c.review_status, c.paused, c.start_at, c.end_at,
                c.total_budget_cents, c.spent_cents, c.impression_reserved_cents, c.click_reserved_cents,
                c.frequency_per_day, c.priority, c.creative_version,
                m.name AS advertiser_name, m.kind AS member_kind, m.status AS member_status,
                t.label AS topic_label,
                p.name AS product_name, p.category AS product_category, p.status AS product_status,
                p.topic_id AS product_topic_id,
                p.landing_url AS product_landing_url, p.image_url AS product_image_url,
                cc.id AS creative_id, cc.slot_id, cc.title, cc.body, cc.cta_text, cc.landing_url,
                cc.image_url
         FROM campaign_creatives cc
         JOIN campaigns c ON c.id = cc.campaign_id
         JOIN members m ON m.id = c.member_id
         JOIN topics t ON t.id = c.topic_id
         JOIN product_ref p ON p.product_id = c.product_id
         WHERE cc.slot_id = ?
         ORDER BY c.id`,
      )
      .all(slotId);
  }

  function imageUrlFor(value) {
    if (typeof value !== 'string' || !value) return '';
    if (value.startsWith('/')) return `${config.memberBaseUrls.taobaobao}${value}`;
    return value;
  }

  function evaluateCandidates(context) {
    const rows = loadCampaignCreativesForSlot(context.slot.id);
    const nowMs = context.nowMs;
    const topic = context.pageTopic;
    const basic = [];
    for (const row of rows) {
      const blockingReasons = [];
      if (row.review_status !== 'APPROVED') {
        const labels = { DRAFT: '计划尚未提交审核', PENDING_REVIEW: '计划待审核', REJECTED: '审核未通过' };
        blockingReasons.push(labels[row.review_status] || '计划未通过审核');
      } else if (row.paused) {
        blockingReasons.push('计划已暂停');
      }
      if (!context.slot.enabled) blockingReasons.push('广告位已停用');
      if (row.member_status !== 'active') blockingReasons.push('媒体会员已停用');
      if (row.member_kind !== 'ecommerce' || row.member_id !== 'taobaobao') blockingReasons.push('广告计划不属于淘宝宝电商会员');
      const inSchedule = nowMs >= Date.parse(row.start_at) && nowMs <= Date.parse(row.end_at);
      if (!inSchedule) blockingReasons.push('不在投放时段');
      const remainingBudget = row.total_budget_cents - row.spent_cents - row.impression_reserved_cents - row.click_reserved_cents;
      if (remainingBudget < totalReserveCents) blockingReasons.push('剩余预算不足以覆盖曝光价与点击价');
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
      if (row.product_status !== 'active') blockingReasons.push('绑定商品已下架');
      if (row.product_topic_id !== row.topic_id) blockingReasons.push('广告主题与商品主题不一致');
      if (row.landing_url !== row.product_landing_url) blockingReasons.push('落地页不是绑定商品的淘宝宝详情地址');
      basic.push({ row, blockingReasons, usage, remainingBudget });
    }

    const candidateTopicIds = [...new Set(basic.filter((x) => x.blockingReasons.length === 0).map((x) => x.row.topic_id))];
    const candidateCategories = [
      ...new Set(basic.filter((x) => x.blockingReasons.length === 0).map((x) => x.row.product_category).filter(Boolean)),
    ];
    const customizedMode =
      context.personalizationEnabled &&
      (candidateTopicIds.some((topicId) => interestOf(context.profile, topicId) >= config.interestThreshold) ||
        candidateCategories.some(
          (category) => categoryInterestOf(context.profile, category) >= config.interestThreshold,
        ));

    const candidates = basic.map(({ row, blockingReasons, usage, remainingBudget }) => {
      const blocking = [...blockingReasons];
      if (customizedMode) {
        const topicMatches = interestOf(context.profile, row.topic_id) >= config.interestThreshold;
        const typeMatches = categoryInterestOf(context.profile, row.product_category) >= config.interestThreshold;
        if (!topicMatches && !typeMatches) {
          blocking.push(`兴趣分不足 ${config.interestThreshold.toFixed(2)}`);
        }
      } else if (row.topic_id !== topic) {
        if (!context.personalizationEnabled) {
          blocking.push('未开启跨站个性化，仅匹配当前页面主题');
        } else if (context.userRow) {
          blocking.push(`兴趣分不足 ${config.interestThreshold.toFixed(2)}，仅按页面主题兜底`);
        } else {
          blocking.push('访客没有跨站兴趣，仅匹配当前页面主题');
        }
      }
      const topicInterest = context.personalizationEnabled ? interestOf(context.profile, row.topic_id) : 0;
      const categoryInterest = context.personalizationEnabled
        ? categoryInterestOf(context.profile, row.product_category)
        : 0;
      const recentCategory = Boolean(row.product_category) &&
        (context.activity.recentCategoryIds || []).includes(row.product_category);
      const score = customizedMode
        ? scorePersonalized({
            interest: topicInterest,
            categoryInterest,
            recentCategory,
            priority: row.priority,
            weights: config.weights,
          })
        : scoreFallback({ priority: row.priority, weights: config.weights });
      const freq = frequencyRow(row.campaign_id, context.frequencyKey, context.businessDate);
      return {
        campaignId: row.campaign_id,
        campaignName: row.campaign_name,
        memberId: row.member_id,
        advertiserOrgId: row.member_id,
        advertiserName: row.advertiser_name,
        productId: row.product_id,
        productName: row.product_name,
        category: row.product_category || '',
        topicId: row.topic_id,
        topicLabel: row.topic_label,
        priority: row.priority,
        reviewStatus: row.review_status,
        paused: Boolean(row.paused),
        usageToday: usage,
        impressionsToday: freq?.impression_count ?? 0,
        frequencyLimit: row.frequency_per_day,
        budgetRemainingCents: remainingBudget,
        eligible: blocking.length === 0,
        blockingReasons: blocking,
        personalized: customizedMode,
        score: {
          ...score,
          topicInterest,
          categoryInterest,
          recentCategory,
        },
        creative: {
          id: row.creative_id,
          slotId: row.slot_id,
          title: row.title,
          body: row.body,
          ctaText: row.cta_text,
          landingUrl: row.landing_url,
          imageUrl: imageUrlFor(row.image_url || row.product_image_url),
        },
        creativeVersion: row.creative_version,
        rank: null,
        attempt: null,
      };
    });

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
    return { ranked, all: [...ranked, ...ineligible], personalized: customizedMode };
  }

  function buildReasons(candidate, context, personalizedMode) {
    const reasons = [];
    if (personalizedMode) {
      const categoryProfile = context.profile.categories?.[candidate.category];
      const topicProfile = context.profile.topics?.[candidate.topicId];
      const hasCategoryInterest = categoryProfile && categoryProfile.raw > 0;
      const hasTopicInterest = topicProfile && topicProfile.raw > 0;
      if (hasCategoryInterest && hasTopicInterest) {
        reasons.push(
          `你近期在淘宝宝浏览过「${candidate.category}」类商品（同类型兴趣 ${categoryProfile.interest.toFixed(2)}），` +
            `也浏览过「${candidate.topicLabel}」类商品（主题兴趣 ${topicProfile.interest.toFixed(2)}），优先推荐同类型产品`,
        );
      } else if (hasCategoryInterest) {
        reasons.push(
          `你近期在淘宝宝浏览过「${candidate.category}」类商品，同类型兴趣 ${categoryProfile.interest.toFixed(2)}，优先推荐同类型产品`,
        );
      } else if (hasTopicInterest) {
        reasons.push(
          `你近期在淘宝宝浏览过「${candidate.topicLabel}」类商品，形成了 ${topicProfile.interest.toFixed(2)} 的主题兴趣`,
        );
      }
      if (hasTopicInterest && topicProfile.manualWeight) {
        reasons.push('该主题兴趣包含管理员人工调整量');
      }
      if (candidate.score.recentCategory) reasons.push('最近 24 小时浏览过同类型商品');
      if (reasons.length === 0) reasons.push('按商品兴趣为你推荐');
    } else {
      reasons.push(`当前页面主题为「${candidate.topicLabel}」，与广告主题匹配`);
    }
    return reasons.slice(0, 3);
  }

  function fallbackFor(context) {
    const row = db
      .prepare(
        `SELECT c.content_id AS id, c.member_id, c.content_type AS type, c.topic_id, c.title,
                c.subtitle, c.category, c.summary, c.cover_url, c.meta_json, c.duration_seconds,
                t.label AS topic_label, m.name AS member_name
         FROM content_ref c
         JOIN topics t ON t.id = c.topic_id
         JOIN members m ON m.id = c.member_id
         WHERE c.member_id = ? AND c.topic_id = ? AND c.content_id <> ?
         ORDER BY CASE WHEN c.content_type = ? THEN 0 ELSE 1 END, c.content_id
         LIMIT 1`,
      )
      .get(context.siteId, context.pageTopic, context.content.id, context.content.type);
    if (!row) return null;
    return {
      label: context.content.type === 'video' ? '推荐视频' : '推荐图文',
      kind: 'inhouse',
      content: contentSummary(row),
      note: '站内自有推荐，不扣广告主预算',
    };
  }

  function buildAdResponse(context, candidate, delivery, expiresAt, reasons, personalizedMode) {
    const clickPath = `/api/ads/click/${delivery.deliveryToken}`;
    const creative = {
      campaignId: candidate.campaignId,
      slotId: candidate.creative.slotId,
      productId: candidate.productId,
      productName: candidate.productName,
      productCategory: candidate.category,
      title: candidate.creative.title,
      body: candidate.creative.body,
      ctaText: candidate.creative.ctaText,
      imageUrl: candidate.creative.imageUrl,
    };
    return {
      filled: true,
      decisionId: delivery.decisionNo,
      decisionNo: delivery.decisionNo,
      deliveryToken: delivery.deliveryToken,
      creative,
      clickPath,
      expiresAt,
      personalized: Boolean(personalizedMode),
      reason: reasons[0] || '',
      reasons,
      ad: {
        deliveryToken: delivery.deliveryToken,
        clickUrl: clickPath,
        label: context.content.type === 'video' ? '推广' : '广告',
        advertiserName: candidate.advertiserName,
        campaignName: candidate.campaignName,
        productId: candidate.productId,
        productName: candidate.productName,
        productCategory: candidate.category,
        topicId: candidate.topicId,
        topicLabel: candidate.topicLabel,
        title: candidate.creative.title,
        body: candidate.creative.body,
        ctaText: candidate.creative.ctaText,
        imageUrl: candidate.creative.imageUrl,
        expiresAt,
        reasons,
        decisionNo: delivery.decisionNo,
        personalized: Boolean(personalizedMode),
      },
      fallback: null,
    };
  }

  function buildNoFillResponse(context, decisionNo, personalizedMode) {
    return {
      filled: false,
      decisionId: decisionNo,
      decisionNo,
      deliveryToken: null,
      creative: null,
      clickPath: null,
      expiresAt: null,
      personalized: false,
      reason: personalizedMode
        ? '当前没有达到兴趣门槛的已通过商品广告'
        : '当前暂时没有与页面主题匹配的已通过商品广告',
      reasons: [
        personalizedMode
          ? '当前没有达到兴趣门槛的已通过商品广告'
          : '当前暂时没有与页面主题匹配的已通过商品广告',
      ],
      ad: null,
      fallback: fallbackFor(context),
      fallbackKind: 'inhouse',
    };
  }

  function normalizeAttemptCandidate(candidate, result) {
    return { ...candidate, attempt: result };
  }

  function recheckAvailability(context, candidate) {
    const campaign = db
      .prepare(
        `SELECT c.*, p.status AS product_status, p.landing_url AS product_landing_url,
                p.image_url AS product_image_url,
                m.status AS member_status, m.kind AS member_kind
         FROM campaigns c
         JOIN product_ref p ON p.product_id = c.product_id
         JOIN members m ON m.id = c.member_id
         WHERE c.id = ?`,
      )
      .get(candidate.campaignId);
    if (!campaign) return null;
    if (campaign.review_status !== 'APPROVED' || campaign.paused) return null;
    if (campaign.member_status !== 'active') return null;
    if (context.nowMs < Date.parse(campaign.start_at) || context.nowMs > Date.parse(campaign.end_at)) return null;
    const remaining = campaign.total_budget_cents - campaign.spent_cents - campaign.impression_reserved_cents - campaign.click_reserved_cents;
    if (remaining < totalReserveCents) return null;
    const usage = frequencyUsage(campaign.id, context.frequencyKey, context.businessDate);
    if (usage >= campaign.frequency_per_day) return null;
    if (feedbackBlocked(campaign.id, context)) return null;
    if (campaign.product_status !== 'active') return null;
    const creative = db
      .prepare('SELECT * FROM campaign_creatives WHERE campaign_id = ? AND slot_id = ?')
      .get(campaign.id, context.slot.id);
    if (!creative) return null;
    if (
      !creative.title?.trim() || !creative.body?.trim() || !creative.cta_text?.trim() || !creative.landing_url?.trim() ||
      creative.landing_url !== campaign.product_landing_url
    ) {
      return null;
    }
    return { campaign, creative };
  }

  /**
   * One reservation inside the caller's open IMMEDIATE transaction.
   * Reserves exposure price + potential first click price and one daily
   * frequency unit. Any failure requires rolling the transaction back.
   */
  function tryReserveWithinTransaction(context, candidate, { decisionNo, requestKey, requestId, nowDate, personalizedMode }) {
    const nowIso = nowDate.toISOString();
    const live = recheckAvailability(context, candidate);
    if (!live) return { ok: false, reason: '抢占失败，额度或频次已变化' };
    const { campaign, creative } = live;
    const expiresAtMs = Math.min(
      nowDate.getTime() + config.reservationSeconds * 1000,
      Date.parse(campaign.end_at),
      endOfBeijingDay(context.businessDate).getTime(),
    );
    if (expiresAtMs <= nowDate.getTime()) return { ok: false, reason: '投放时段已结束' };

    const budgetUpdate = db
      .prepare(
        `UPDATE campaigns
         SET impression_reserved_cents = impression_reserved_cents + ?,
             click_reserved_cents = click_reserved_cents + ?
         WHERE id = ? AND review_status = 'APPROVED' AND paused = 0
           AND spent_cents + impression_reserved_cents + click_reserved_cents + ? <= total_budget_cents`,
      )
      .run(impressionPriceCents, clickPriceCents, campaign.id, totalReserveCents);
    if (Number(budgetUpdate.changes) !== 1) return { ok: false, reason: '预算余额不足' };

    const frequency = frequencyRow(campaign.id, context.frequencyKey, context.businessDate);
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

    const token = randomToken(18);
    const creativeSnapshot = {
      id: creative.id,
      slotId: creative.slot_id,
      title: creative.title,
      body: creative.body,
      ctaText: creative.cta_text,
      landingUrl: creative.landing_url,
      imageUrl: creative.image_url,
      productId: candidate.productId,
      productName: candidate.productName,
    };
    const insert = db
      .prepare(
        `INSERT INTO ad_deliveries (delivery_token, request_key, campaign_id, creative_id, creative_version,
                                     member_id, slot_id, content_id, product_id, page_topic, uid, site_session_id,
                                     frequency_key, business_date, impression_price_cents, click_price_cents,
                                     status, creative_json, landing_url, interest_source_json, personalized,
                                     expires_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', ?, ?, ?, ?, ?, ?)`,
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
        candidate.productId,
        context.pageTopic,
        context.userId,
        context.siteSessionId,
        context.frequencyKey,
        context.businessDate,
        impressionPriceCents,
        clickPriceCents,
        JSON.stringify(creativeSnapshot),
        creative.landing_url,
        JSON.stringify([candidate.topicId]),
        personalizedMode ? 1 : 0,
        new Date(expiresAtMs).toISOString(),
        nowIso,
      );
    return {
      ok: true,
      delivery: {
        deliveryToken: token,
        deliveryId: Number(insert.lastInsertRowid),
        decisionNo,
        campaignId: campaign.id,
        campaignName: campaign.name,
        advertiserName: candidate.advertiserName,
        productId: candidate.productId,
        productName: candidate.productName,
        topicId: candidate.topicId,
        topicLabel: candidate.topicLabel,
        creative: {
          title: creative.title,
          body: creative.body,
          ctaText: creative.cta_text,
          imageUrl: imageUrlFor(creative.image_url || live.campaign.product_image_url),
          landingUrl: creative.landing_url,
        },
        expiresAt: new Date(expiresAtMs).toISOString(),
        reasons: buildReasons(candidate, context, personalizedMode),
        personalized: personalizedMode,
      },
    };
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

  function decide(siteId, body = {}) {
    ensureObject(body);
    const requestId = requireRequestId(body);
    const slotId = requireString(body.slotId, 'slotId', { min: 1, max: 100 });
    const contentId = requireString(body.contentId, 'contentId', { min: 1, max: 160 });
    const siteSessionId = requireString(body.siteSessionId, 'siteSessionId', { min: 8, max: 200 });
    const uid = identity.resolveUid(siteId, body.localUserId, { required: false });
    const subjectKey = uid ? `user:${uid}` : `session:${siteSessionId}`;
    const requestKey = `${siteId}:${slotId}:${subjectKey}:${requestId}`;
    const existing = db.prepare('SELECT response_json FROM ad_requests WHERE request_key = ?').get(requestKey);
    if (existing) return parseJson(existing.response_json, {});

    const nowDate = now();
    releaseExpired(nowDate);
    const validated = actualContext(siteId, { slotId, contentId, siteSessionId, localUserId: body.localUserId }, nowDate);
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
      const attempts = [];
      for (const candidate of evaluation.ranked.slice(0, config.maxReservationAttempts)) {
        const reservation = tryReserveWithinTransaction(validated, candidate, {
          decisionNo,
          requestKey,
          requestId,
          nowDate,
          personalizedMode: evaluation.personalized,
        });
        if (reservation.ok) {
          const adResponse = buildAdResponse(
            validated,
            candidate,
            reservation.delivery,
            reservation.delivery.expiresAt,
            reservation.delivery.reasons,
            evaluation.personalized,
          );
          attempts.push(normalizeAttemptCandidate(candidate, { attempted: true, result: 'SUCCESS' }));
          const logCandidates = evaluation.all.map((entry) => {
            if (entry.campaignId === candidate.campaignId) {
              return { ...entry, attempt: { attempted: true, result: 'SUCCESS' }, selected: true };
            }
            const failedAttempt = attempts.find((item) => item.campaignId === entry.campaignId);
            return failedAttempt ? { ...entry, attempt: failedAttempt.attempt } : entry;
          });
          db.prepare(
            `INSERT INTO ad_requests (decision_no, request_key, status, delivery_id, member_id, site_session_id, uid,
                                      request_id, slot_id, content_id, page_topic, rule_version, frequency_key,
                                      candidates_json, winner_json, response_json, business_date, created_at)
             VALUES (?, ?, 'FILLED', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          ).run(
            decisionNo,
            requestKey,
            reservation.delivery.deliveryId,
            validated.siteId,
            validated.siteSessionId,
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
              productId: candidate.productId,
              productName: candidate.productName,
              category: candidate.category,
              score: candidate.score,
              reasons: reservation.delivery.reasons,
              creativeVersion: candidate.creativeVersion,
              personalized: evaluation.personalized,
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
      const noFill = buildNoFillResponse(validated, decisionNo, evaluation.personalized);
      const logCandidates = evaluation.all.map((candidate) => {
        const attempt = attempts.find((item) => item.campaignId === candidate.campaignId);
        return attempt ? { ...candidate, attempt: attempt.attempt } : candidate;
      });
      db.prepare(
        `INSERT INTO ad_requests (decision_no, request_key, status, delivery_id, member_id, site_session_id, uid,
                                  request_id, slot_id, content_id, page_topic, rule_version, frequency_key,
                                  candidates_json, winner_json, response_json, business_date, created_at)
         VALUES (?, ?, 'NO_FILL', NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)`,
      ).run(
        decisionNo,
        requestKey,
        validated.siteId,
        validated.siteSessionId,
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

  function releasePendingWithinTransaction(delivery, nowIso, nowMs) {
    if (delivery.status !== 'PENDING') return false;
    if (Date.parse(delivery.expires_at) > nowMs) return false;
    const updated = db
      .prepare(`UPDATE ad_deliveries SET status = 'RELEASED', released_at = ? WHERE id = ? AND status = 'PENDING'`)
      .run(nowIso, delivery.id);
    if (Number(updated.changes) !== 1) return false;
    const campaign = db
      .prepare(
        `UPDATE campaigns
         SET impression_reserved_cents = impression_reserved_cents - ?,
             click_reserved_cents = click_reserved_cents - ?
         WHERE id = ? AND impression_reserved_cents >= ? AND click_reserved_cents >= ?`,
      )
      .run(
        delivery.impression_price_cents,
        delivery.click_price_cents,
        delivery.campaign_id,
        delivery.impression_price_cents,
        delivery.click_price_cents,
      );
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

  /** Release the click reservation when the attribution window ended without a click. */
  function releaseClickReserveWithinTransaction(delivery, nowIso, nowMs) {
    if (delivery.status !== 'IMPRESSED') return false;
    if (delivery.first_click_at || delivery.click_released_at) return false;
    if (!delivery.click_expires_at || Date.parse(delivery.click_expires_at) > nowMs) return false;
    const updated = db
      .prepare(
        `UPDATE ad_deliveries SET click_released_at = ?
         WHERE id = ? AND status = 'IMPRESSED' AND first_click_at IS NULL AND click_released_at IS NULL`,
      )
      .run(nowIso, delivery.id);
    if (Number(updated.changes) !== 1) return false;
    const campaign = db
      .prepare(
        `UPDATE campaigns SET click_reserved_cents = click_reserved_cents - ?
         WHERE id = ? AND click_reserved_cents >= ?`,
      )
      .run(delivery.click_price_cents, delivery.campaign_id, delivery.click_price_cents);
    if (Number(campaign.changes) !== 1) {
      throw new Error(`账本不一致：无法释放计划 ${delivery.campaign_id} 的点击预占`);
    }
    return true;
  }

  function confirmImpression(siteId, input = {}) {
    ensureObject(input);
    const deliveryToken = requireString(input.deliveryToken, 'deliveryToken', { min: 8, max: 200 });
    const siteSessionId = requireString(input.siteSessionId, 'siteSessionId', { min: 8, max: 200 });
    const uid = identity.resolveUid(siteId, input.localUserId, { required: false });
    const initial = db.prepare('SELECT * FROM ad_deliveries WHERE delivery_token = ?').get(deliveryToken);
    if (!initial) throw notFound('投放凭据不存在');
    if (initial.site_session_id !== siteSessionId || initial.member_id !== siteId || initial.uid !== uid) {
      throw forbidden('投放凭据不属于当前会话');
    }
    const nowDate = now();
    const nowIso = nowDate.toISOString();
    let expired = false;
    let result;
    db.exec('BEGIN IMMEDIATE');
    try {
      const delivery = db.prepare('SELECT * FROM ad_deliveries WHERE id = ?').get(initial.id);
      if (delivery.status === 'IMPRESSED' || delivery.status === 'CLICKED') {
        db.exec('COMMIT');
        return {
          status: delivery.status,
          impressionAt: delivery.impression_at,
          duplicate: true,
          chargedCents: 0,
          deliveryToken: delivery.delivery_token,
          clickExpiresAt: delivery.click_expires_at,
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
        const clickExpiresAt = new Date(nowDate.getTime() + config.clickAttributionSeconds * 1000).toISOString();
        const updated = db
          .prepare(
            `UPDATE ad_deliveries
             SET status = 'IMPRESSED', impression_at = ?, impression_business_date = ?, click_expires_at = ?
             WHERE id = ? AND status = 'PENDING' AND expires_at > ?`,
          )
          .run(nowIso, impressionBusinessDate, clickExpiresAt, delivery.id, nowIso);
        if (Number(updated.changes) !== 1) {
          db.exec('ROLLBACK');
          throw conflict('DELIVERY_EXPIRED', '广告预占状态已变化，请重新加载');
        }
        const campaign = db
          .prepare(
            `UPDATE campaigns
             SET impression_reserved_cents = impression_reserved_cents - ?, spent_cents = spent_cents + ?
             WHERE id = ? AND impression_reserved_cents >= ?`,
          )
          .run(
            delivery.impression_price_cents,
            delivery.impression_price_cents,
            delivery.campaign_id,
            delivery.impression_price_cents,
          );
        if (Number(campaign.changes) !== 1) {
          throw new Error(`账本不一致：计划 ${delivery.campaign_id} 无法从曝光预占转入已花费`);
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
          `INSERT INTO billing_ledger (delivery_id, campaign_id, member_id, slot_id, content_id, creative_id,
                                       creative_version, kind, unit_price_cents, amount_cents, business_date, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'impression', ?, ?, ?, ?)`,
        ).run(
          delivery.id,
          delivery.campaign_id,
          delivery.member_id,
          delivery.slot_id,
          delivery.content_id,
          delivery.creative_id,
          delivery.creative_version,
          delivery.impression_price_cents,
          delivery.impression_price_cents,
          impressionBusinessDate,
          nowIso,
        );
        db.exec('COMMIT');
        result = {
          status: 'IMPRESSED',
          impressionAt: nowIso,
          duplicate: false,
          chargedCents: delivery.impression_price_cents,
          deliveryToken: delivery.delivery_token,
          businessDate: impressionBusinessDate,
          clickExpiresAt,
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

  /**
   * POST /api/ads/clicks: media BFF reports a first valid click and receives
   * the audited Taobaobao product landing URL. One click ledger per delivery.
   */
  function recordClick(siteId, input = {}) {
    ensureObject(input);
    const deliveryToken = requireString(input.deliveryToken, 'deliveryToken', { min: 8, max: 200 });
    const siteSessionId = requireString(input.siteSessionId, 'siteSessionId', { min: 8, max: 200 });
    const uid = identity.resolveUid(siteId, input.localUserId, { required: false });
    const initial = db.prepare('SELECT * FROM ad_deliveries WHERE delivery_token = ?').get(deliveryToken);
    if (!initial) throw notFound('投放链接无效');
    if (initial.site_session_id !== siteSessionId || initial.member_id !== siteId || initial.uid !== uid) {
      throw forbidden('投放凭据不属于当前会话');
    }
    const nowDate = now();
    const nowIso = nowDate.toISOString();
    let expired = false;
    let result;
    db.exec('BEGIN IMMEDIATE');
    try {
      const delivery = db.prepare('SELECT * FROM ad_deliveries WHERE id = ?').get(initial.id);
      if (delivery.status === 'RELEASED') {
        db.exec('ROLLBACK');
        throw new ApiError(410, 'AD_EXPIRED', '这条广告已过期');
      }
      if (delivery.status === 'PENDING') {
        if (Date.parse(delivery.expires_at) <= nowDate.getTime()) {
          releasePendingWithinTransaction(delivery, nowIso, nowDate.getTime());
          db.exec('COMMIT');
          expired = true;
        } else {
          db.exec('ROLLBACK');
          throw conflict('NOT_IMPRESSED', '广告尚未确认有效曝光，不能计点击');
        }
      } else if (delivery.status === 'CLICKED') {
        db.exec('COMMIT');
        return {
          landingUrl: delivery.landing_url,
          duplicate: true,
          chargedCents: 0,
          firstClickAt: delivery.first_click_at,
          clickBusinessDate: delivery.click_business_date,
          deliveryToken: delivery.delivery_token,
        };
      } else if (delivery.status === 'IMPRESSED') {
        if (
          delivery.click_released_at ||
          !delivery.click_expires_at ||
          Date.parse(delivery.click_expires_at) < nowDate.getTime()
        ) {
          releaseClickReserveWithinTransaction(delivery, nowIso, nowDate.getTime());
          db.exec('COMMIT');
          expired = true;
        } else {
          const clickBusinessDate = businessDateOf(nowDate);
          const updated = db
            .prepare(
              `UPDATE ad_deliveries
               SET status = 'CLICKED', first_click_at = ?, click_business_date = ?, click_released_at = ?
               WHERE id = ? AND status = 'IMPRESSED' AND first_click_at IS NULL`,
            )
            .run(nowIso, clickBusinessDate, nowIso, delivery.id);
          if (Number(updated.changes) !== 1) {
            db.exec('ROLLBACK');
            throw conflict('CLICK_ALREADY_RECORDED', '该投放的点击状态已变化');
          }
          const campaign = db
            .prepare(
              `UPDATE campaigns SET spent_cents = spent_cents + ?, click_reserved_cents = click_reserved_cents - ?
               WHERE id = ? AND click_reserved_cents >= ?`,
            )
            .run(delivery.click_price_cents, delivery.click_price_cents, delivery.campaign_id, delivery.click_price_cents);
          if (Number(campaign.changes) !== 1) {
            throw new Error(`账本不一致：计划 ${delivery.campaign_id} 无法从点击预占转入已花费`);
          }
          db.prepare(
            `INSERT INTO billing_ledger (delivery_id, campaign_id, member_id, slot_id, content_id, creative_id,
                                         creative_version, kind, unit_price_cents, amount_cents, business_date, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, 'click', ?, ?, ?, ?)`,
          ).run(
            delivery.id,
            delivery.campaign_id,
            delivery.member_id,
            delivery.slot_id,
            delivery.content_id,
            delivery.creative_id,
            delivery.creative_version,
            delivery.click_price_cents,
            delivery.click_price_cents,
            clickBusinessDate,
            nowIso,
          );
          db.exec('COMMIT');
          result = {
            landingUrl: delivery.landing_url,
            duplicate: false,
            chargedCents: delivery.click_price_cents,
            firstClickAt: nowIso,
            clickBusinessDate,
            deliveryToken: delivery.delivery_token,
          };
        }
      }
    } catch (error) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore
      }
      throw error;
    }
    if (expired) throw new ApiError(410, 'AD_EXPIRED', '点击归因窗口已结束');
    return result;
  }

  function feedback(siteId, input = {}) {
    ensureObject(input);
    const siteSessionId = requireString(input.siteSessionId, 'siteSessionId', { min: 8, max: 200 });
    const uid = identity.resolveUid(siteId, input.localUserId, { required: false });
    let delivery = null;
    let campaignId;
    if (input.deliveryToken !== undefined && input.deliveryToken !== null && input.deliveryToken !== '') {
      const deliveryToken = requireString(input.deliveryToken, 'deliveryToken', { min: 8, max: 200 });
      delivery = db.prepare('SELECT * FROM ad_deliveries WHERE delivery_token = ?').get(deliveryToken);
      if (!delivery) throw notFound('投放凭据不存在');
      if (delivery.site_session_id !== siteSessionId || delivery.member_id !== siteId || delivery.uid !== uid) {
        throw forbidden('投放凭据不属于当前会话');
      }
      campaignId = delivery.campaign_id;
    } else if (input.campaignId !== undefined && input.campaignId !== null && input.campaignId !== '') {
      campaignId = Number(input.campaignId);
      if (!Number.isInteger(campaignId) || campaignId <= 0) {
        throw badRequest('INVALID_INPUT', 'campaignId 必须为正整数');
      }
      if (!db.prepare('SELECT 1 FROM campaigns WHERE id = ?').get(campaignId)) {
        throw notFound('投放计划不存在');
      }
    } else {
      throw badRequest('INVALID_INPUT', '请提供 deliveryToken 或 campaignId');
    }
    const subject = uid
      ? { type: 'user', key: String(uid) }
      : { type: 'session', key: `session:${siteId}:${siteSessionId}` };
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
      ).run(campaignId, subject.type, subject.key, expiresAt, nowIso);
      const current = delivery ? db.prepare('SELECT * FROM ad_deliveries WHERE id = ?').get(delivery.id) : null;
      if (current?.status === 'PENDING') {
        const updated = db
          .prepare(`UPDATE ad_deliveries SET status = 'RELEASED', released_at = ? WHERE id = ? AND status = 'PENDING'`)
          .run(nowIso, current.id);
        if (Number(updated.changes) === 1) {
          const campaign = db
            .prepare(
              `UPDATE campaigns
               SET impression_reserved_cents = impression_reserved_cents - ?,
                   click_reserved_cents = click_reserved_cents - ?
               WHERE id = ? AND impression_reserved_cents >= ? AND click_reserved_cents >= ?`,
            )
            .run(
              current.impression_price_cents,
              current.click_price_cents,
              current.campaign_id,
              current.impression_price_cents,
              current.click_price_cents,
            );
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
    return { ok: true, blockedUntil: expiresAt, campaignId, releasedCurrentReservation: releasedCurrent, subjectType: subject.type };
  }

  function releaseExpired(nowDate = now()) {
    const nowIso = nowDate.toISOString();
    const nowMs = nowDate.getTime();
    const pendingRows = db
      .prepare(`SELECT id FROM ad_deliveries WHERE status = 'PENDING' AND expires_at <= ? ORDER BY expires_at ASC, id ASC`)
      .all(nowIso);
    const clickRows = db
      .prepare(
        `SELECT id FROM ad_deliveries d
         WHERE d.status = 'IMPRESSED' AND d.first_click_at IS NULL AND d.click_released_at IS NULL
           AND EXISTS (
             SELECT 1 FROM ad_deliveries d2 WHERE d2.id = d.id AND d2.click_expires_at IS NOT NULL AND d2.click_expires_at <= ?
           )
         ORDER BY d.click_expires_at ASC, d.id ASC`,
      )
      .all(nowIso);
    let released = 0;
    let releasedCents = 0;
    let clickReservesReleased = 0;
    let clickReservesReleasedCents = 0;
    if (pendingRows.length === 0 && clickRows.length === 0) {
      return { released, releasedCents, clickReservesReleased, clickReservesReleasedCents };
    }
    db.exec('BEGIN IMMEDIATE');
    try {
      for (const row of pendingRows) {
        const delivery = db.prepare('SELECT * FROM ad_deliveries WHERE id = ?').get(row.id);
        if (!delivery || delivery.status !== 'PENDING') continue;
        if (Date.parse(delivery.expires_at) > nowMs) continue;
        if (releasePendingWithinTransaction(delivery, nowIso, nowMs)) {
          released += 1;
          releasedCents += delivery.impression_price_cents + delivery.click_price_cents;
        }
      }
      for (const row of clickRows) {
        const delivery = db.prepare('SELECT * FROM ad_deliveries WHERE id = ?').get(row.id);
        if (!delivery) continue;
        if (releaseClickReserveWithinTransaction(delivery, nowIso, nowMs)) {
          clickReservesReleased += 1;
          clickReservesReleasedCents += delivery.click_price_cents;
          releasedCents += delivery.click_price_cents;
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
    return { released, releasedCents, clickReservesReleased, clickReservesReleasedCents };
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
        reasonsByCampaign.set(candidate.campaignId, buildReasons(candidate, context, evaluation.personalized));
      } else if (candidate.rank) {
        reasonsByCampaign.set(candidate.campaignId, [`得分排第 ${candidate.rank}`]);
      }
    }
    const fallback = winner ? null : fallbackFor(context);
    const profilePayload = interest.profileResponseForUser(context.userRow, { nowDate: context.businessDate });
    delete profilePayload.contributions;

    const candidates = evaluation.all.map((candidate) => ({
      ...candidate,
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
      personalizedMode: evaluation.personalized,
      user: {
        id: context.userRow.id,
        displayName: context.userRow.display_name,
        username: context.userRow.username,
        email: context.userRow.email,
        personalizationEnabled: Boolean(context.userRow.personalization_enabled),
        consentVersion: context.userRow.consent_version,
      },
      site: { id: context.siteId, name: siteLabels().get(context.siteId)?.name || context.siteId },
      member: { id: context.siteId, name: siteLabels().get(context.siteId)?.name || context.siteId },
      slot: {
        id: context.slot.id,
        name: context.slot.name,
        placement: context.slot.placement,
        spec: context.slot.spec,
        enabled: Boolean(context.slot.enabled),
      },
      content: { id: context.content.id, title: context.content.title, type: context.content.type },
      pageTopic: { id: context.pageTopic, label: context.topicLabel },
      personalization: {
        enabled: context.personalizationEnabled,
        mode: evaluation.personalized ? 'personalized' : 'fallback',
        frequencyKeyMode: context.personalizationEnabled ? 'user' : 'site_session',
        threshold: config.interestThreshold,
        weights: config.weights,
      },
      profile: profilePayload,
      recentEvents: interest.recentEvents(context.userRow),
      candidates,
      winner: winner
        ? {
            campaignId: winner.campaignId,
            campaignName: winner.campaignName,
            advertiserName: winner.advertiserName,
            productId: winner.productId,
            productName: winner.productName,
            category: winner.category,
            topicId: winner.topicId,
            topicLabel: winner.topicLabel,
            score: winner.score,
            creative: winner.creative,
            previewReasons: reasonsByCampaign.get(winner.campaignId) || [],
            creativeVersion: winner.creativeVersion,
            adLabel: '推广',
            personalized: evaluation.personalized,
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
    recordClick,
    feedback,
    releaseExpired,
    preview,
    evaluateCandidates,
    buildReasons,
    frequencyUsage,
    priceCents: impressionPriceCents,
    impressionPriceCents,
    clickPriceCents,
    totalReserveCents,
  };
}
