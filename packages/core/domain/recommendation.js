import { DAY_MS, addDaysToDate } from '../time.js';

/**
 * Product-interest model for the four-site advertising ecosystem.
 *
 * Only Taobaobao product view contributions enter the profile. All functions
 * are pure and accept an explicit clock so decay/window tests never sleep.
 */

export const INTEREST_BASE = 4;

/** Earliest Beijing business date still included in an N-day profile window. */
export function profileWindowStart(todayDate, windowDays = 30) {
  return addDaysToDate(todayDate, -(windowDays - 1));
}
export const PERSONALIZED_WEIGHTS = Object.freeze({
  interest: 55,
  categoryInterest: 25,
  recentCategory: 10,
  priority: 10,
});

/**
 * Aggregate product-view contributions plus manual topic adjustments.
 *
 * S_t = max(0, Σ(amount × 0.5^(ageDays / halfLifeDays)) + manualWeight_t)
 * I_t = S_t / (4 + Σ_k S_k)
 *
 * `amount` is the contribution's original score (PRODUCT_VIEW_WEIGHT by
 * default), and ageDays is the real UTC time difference from `nowMs`.
 */
export function productInterestProfile({
  contributions = [],
  manualWeights = {},
  nowMs = Date.now(),
  windowDays = 30,
  halfLifeDays = 7,
} = {}) {
  const cutoffMs = nowMs - windowDays * DAY_MS;
  const topics = {};
  const ensureTopic = (topicId) => {
    if (!topics[topicId]) {
      topics[topicId] = { raw: 0, automaticRaw: 0, manualWeight: 0, interest: 0, contributions: 0 };
    }
    return topics[topicId];
  };

  for (const contribution of contributions) {
    if (!contribution || !contribution.topicId) continue;
    const at = Date.parse(
      contribution.occurredAt ?? contribution.occurred_at ?? contribution.createdAt ?? contribution.created_at,
    );
    if (!Number.isFinite(at) || at < cutoffMs || at > nowMs) continue;
    const amount = Number(contribution.amount);
    if (!Number.isFinite(amount) || amount <= 0) continue;
    const ageDays = (nowMs - at) / DAY_MS;
    const decayed = amount * 0.5 ** (ageDays / halfLifeDays);
    const topic = ensureTopic(contribution.topicId);
    topic.automaticRaw += decayed;
    topic.contributions += 1;
  }

  for (const [topicId, manualWeight] of Object.entries(manualWeights || {})) {
    const weight = Number(manualWeight) || 0;
    if (weight === 0 && !topics[topicId]) continue;
    ensureTopic(topicId).manualWeight = weight;
  }

  let totalRaw = 0;
  for (const topic of Object.values(topics)) {
    topic.raw = Math.max(0, topic.automaticRaw + topic.manualWeight);
    totalRaw += topic.raw;
  }
  const denominator = INTEREST_BASE + totalRaw;
  for (const topic of Object.values(topics)) {
    topic.interest = topic.raw > 0 ? topic.raw / denominator : 0;
  }
  return { nowMs, cutoffMs, windowDays, halfLifeDays, totalRaw, denominator, topics };
}

export function interestOf(profile, topicId) {
  return profile?.topics?.[topicId]?.interest ?? 0;
}

/**
 * Same-type (商品类型 / 品类) interest profile.
 *
 * A product's `category` is its fine-grained type, e.g. 「锅具」 covers the
 * non-stick pan as well as the cast-iron pot. It uses exactly the same decay
 * formula as topic interest, so browsing one non-stick pan raises the 锅具
 * type interest and makes every other pot a same-type candidate.
 */
export function productCategoryInterestProfile({
  contributions = [],
  nowMs = Date.now(),
  windowDays = 30,
  halfLifeDays = 7,
} = {}) {
  const typeContributions = [];
  for (const contribution of contributions) {
    const category = contribution?.category;
    if (typeof category !== 'string' || !category.trim()) continue;
    typeContributions.push({ ...contribution, topicId: category });
  }
  const profile = productInterestProfile({
    contributions: typeContributions,
    nowMs,
    windowDays,
    halfLifeDays,
  });
  return { ...profile, categories: profile.topics };
}

export function categoryInterestOf(profile, category) {
  return profile?.categories?.[category]?.interest ?? 0;
}

/** Whether any candidate topic clears the personalization threshold. */
export function hasPersonalizedCandidate(profile, threshold, candidateTopicIds) {
  for (const topicId of candidateTopicIds) {
    if (interestOf(profile, topicId) >= threshold) return true;
  }
  return false;
}

/**
 * Personalized score:
 *   55·I(广告主题) + 25·I(广告商品类型) + 10·recentCategory(24h) + 10·priority
 *
 * The exact product the user viewed gets no special bonus any more: same-type
 * products share the type-interest term, so other cookware can win.
 */
export function scorePersonalized({
  interest,
  categoryInterest = 0,
  recentCategory = false,
  priority,
  weights = PERSONALIZED_WEIGHTS,
}) {
  const interestPoints = weights.interest * interest;
  const categoryInterestPoints = weights.categoryInterest * categoryInterest;
  const recentCategoryPoints = weights.recentCategory * (recentCategory ? 1 : 0);
  const priorityPoints = weights.priority * priority;
  return {
    total: interestPoints + categoryInterestPoints + recentCategoryPoints + priorityPoints,
    interest,
    interestPoints,
    categoryInterest,
    categoryInterestPoints,
    recentCategory: Boolean(recentCategory),
    recentCategoryPoints,
    priority,
    priorityPoints,
  };
}

/** Non-personalized fallback only ranks page-topic matches by priority. */
export function scoreFallback({ priority, weights = PERSONALIZED_WEIGHTS }) {
  return {
    total: weights.priority * priority,
    interest: 0,
    interestPoints: 0,
    categoryInterest: 0,
    categoryInterestPoints: 0,
    recentCategory: false,
    recentCategoryPoints: 0,
    priority,
    priorityPoints: weights.priority * priority,
  };
}

/**
 * Stable order: score desc → today's confirmed impressions asc → campaign id asc.
 * Candidate must carry `score.total`, `impressionsToday` and `campaignId`.
 */
export function rankCandidates(candidates) {
  return [...candidates].sort((left, right) => {
    if (right.score.total !== left.score.total) return right.score.total - left.score.total;
    const leftImpressions = left.impressionsToday ?? 0;
    const rightImpressions = right.impressionsToday ?? 0;
    if (leftImpressions !== rightImpressions) return leftImpressions - rightImpressions;
    return left.campaignId - right.campaignId;
  });
}

/** Score an already-normalized candidate. Kept small for both services and tests. */
export function scoreCandidate({
  personalized,
  topicInterest,
  categoryInterest = 0,
  recentCategory = false,
  priority,
  weights = PERSONALIZED_WEIGHTS,
}) {
  if (personalized) {
    return scorePersonalized({ interest: topicInterest, categoryInterest, recentCategory, priority, weights });
  }
  return scoreFallback({ priority, weights });
}
