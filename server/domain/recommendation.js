import { addDaysToDate, differenceInBusinessDays } from '../lib/time.js';

/**
 * The course edition uses a deterministic, explainable relevance model.
 * All numbers here are deliberately kept separate from any persistence so the
 * same functions can be unit-tested with a fixed clock.
 */

export const INTEREST_BASE = 4;

/**
 * @param {string} todayDate Beijing business date (YYYY-MM-DD)
 * @param {number} windowDays number of calendar days in the profile window
 * @returns {string} earliest business date still included
 */
export function profileWindowStart(todayDate, windowDays = 30) {
  return addDaysToDate(todayDate, -(windowDays - 1));
}

/**
 * Aggregate persisted contributions into raw scores and normalized interests.
 *
 * @param {Array<{siteId:string, topicId:string, action:string, amount:number, businessDate:string}>} contributions
 * @param {{todayDate:string, windowDays?:number, halfLifeDays?:number, excludeSites?:string[]}} options
 */
export function aggregateInterest(contributions, options) {
  const {
    todayDate,
    windowDays = 30,
    halfLifeDays = 7,
    excludeSites = [],
  } = options;
  const excluded = new Set(excludeSites);
  const windowStart = profileWindowStart(todayDate, windowDays);
  const topics = {};
  let totalRaw = 0;

  for (const contribution of contributions) {
    if (excluded.has(contribution.siteId)) continue;
    if (contribution.businessDate < windowStart || contribution.businessDate > todayDate) continue;
    const ageDays = differenceInBusinessDays(contribution.businessDate, todayDate);
    if (ageDays < 0 || ageDays >= windowDays) continue;
    const decayed = contribution.amount * (0.5 ** (ageDays / halfLifeDays));
    if (!(decayed > 0)) continue;
    totalRaw += decayed;
    if (!topics[contribution.topicId]) {
      topics[contribution.topicId] = { raw: 0, interest: 0, bySite: {} };
    }
    const topic = topics[contribution.topicId];
    topic.raw += decayed;
    if (!topic.bySite[contribution.siteId]) {
      topic.bySite[contribution.siteId] = { raw: 0, actions: {}, contributors: 0 };
    }
    const site = topic.bySite[contribution.siteId];
    site.raw += decayed;
    site.actions[contribution.action] = (site.actions[contribution.action] || 0) + decayed;
    site.contributors += 1;
  }

  const denominator = INTEREST_BASE + totalRaw;
  for (const topic of Object.values(topics)) {
    topic.interest = topic.raw / denominator;
    topic.sourceSites = Object.entries(topic.bySite)
      .filter(([, site]) => site.raw > 0)
      .sort((a, b) => b[1].raw - a[1].raw)
      .map(([siteId]) => siteId);
  }

  return {
    todayDate,
    windowStart,
    windowDays,
    halfLifeDays,
    excludedSites: [...excluded],
    totalRaw,
    denominator,
    topics,
  };
}

/** Interest value for a topic; missing topics are simply zero. */
export function interestOf(profile, topicId) {
  return profile?.topics?.[topicId]?.interest ?? 0;
}

/** A topic outside the page context needs an active, sufficiently strong signal. */
export function isThemeEligible({ topicId, pageTopic, personalizationEnabled, profile, threshold = 0.15 }) {
  if (topicId === pageTopic) return true;
  if (!personalizationEnabled) return false;
  return interestOf(profile, topicId) >= threshold;
}

/** Score breakdown for one campaign. */
export function scoreCandidate({ topicId, pageTopic, priority, profile, personalizationEnabled, weights }) {
  const interest = personalizationEnabled ? interestOf(profile, topicId) : 0;
  const interestPoints = weights.interest * interest;
  const pageMatchPoints = topicId === pageTopic ? weights.pageMatch : 0;
  const priorityPoints = weights.priority * priority;
  return {
    total: interestPoints + pageMatchPoints + priorityPoints,
    interest,
    interestPoints,
    pageMatch: topicId === pageTopic,
    pageMatchPoints,
    priority,
    priorityPoints,
  };
}

/**
 * Ranking: score descending, today's exposure+reservation count ascending,
 * then campaign id ascending ("计划编号稳定排序").
 */
export function rankCandidates(candidates) {
  return [...candidates].sort((left, right) => {
    if (right.score.total !== left.score.total) return right.score.total - left.score.total;
    if (left.usageToday !== right.usageToday) return left.usageToday - right.usageToday;
    return left.campaignId - right.campaignId;
  });
}

/**
 * Reproduce §5.4 of the design document from normalized inputs.
 * @param {{topicId:string, priority:number, pageTopic:string}[]} campaigns
 * @param {Array<{topicId:string, raw:number}>} rawScores
 */
export function scoreScenario({ campaigns, rawScores, pageTopic, weights, personalizationEnabled = true }) {
  const totalRaw = rawScores.reduce((sum, item) => sum + item.raw, 0);
  const profile = {
    totalRaw,
    topics: Object.fromEntries(
      rawScores.map((item) => [item.topicId, { raw: item.raw, interest: item.raw / (INTEREST_BASE + totalRaw), bySite: {} }]),
    ),
  };
  return campaigns.map((campaign) => ({
    ...campaign,
    score: scoreCandidate({ ...campaign, pageTopic, profile, personalizationEnabled, weights }),
  }));
}

export const REASONS_BY_ACTION = {
  read: '阅读',
  finish: '读完',
  listen: '收听',
  favorite: '收藏',
};
