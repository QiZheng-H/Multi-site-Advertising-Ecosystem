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
  interest: 70,
  recent: 15,
  priority: 10,
  sameProduct: 5,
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

/** Whether any candidate topic clears the personalization threshold. */
export function hasPersonalizedCandidate(profile, threshold, candidateTopicIds) {
  for (const topicId of candidateTopicIds) {
    if (interestOf(profile, topicId) >= threshold) return true;
  }
  return false;
}

/** Personalized score: 70·I + 15·recentTopic + 10·priority + 5·sameProductViewed. */
export function scorePersonalized({ interest, recentTopic, priority, sameProductViewed, weights = PERSONALIZED_WEIGHTS }) {
  const interestPoints = weights.interest * interest;
  const recentPoints = weights.recent * (recentTopic ? 1 : 0);
  const priorityPoints = weights.priority * priority;
  const sameProductPoints = weights.sameProduct * (sameProductViewed ? 1 : 0);
  return {
    total: interestPoints + recentPoints + priorityPoints + sameProductPoints,
    interest,
    interestPoints,
    recentTopic: Boolean(recentTopic),
    recentPoints,
    priority,
    priorityPoints,
    sameProductViewed: Boolean(sameProductViewed),
    sameProductPoints,
  };
}

/** Non-personalized fallback only ranks page-topic matches by priority. */
export function scoreFallback({ priority, weights = PERSONALIZED_WEIGHTS }) {
  return {
    total: weights.priority * priority,
    interest: 0,
    interestPoints: 0,
    recentTopic: false,
    recentPoints: 0,
    priority,
    priorityPoints: weights.priority * priority,
    sameProductViewed: false,
    sameProductPoints: 0,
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
  topicId,
  topicInterest,
  recentTopic,
  priority,
  sameProductViewed,
  pageTopic,
  weights = PERSONALIZED_WEIGHTS,
}) {
  if (personalized) {
    return scorePersonalized({ interest: topicInterest, recentTopic, priority, sameProductViewed, weights });
  }
  return scoreFallback({ priority, weights });
}
