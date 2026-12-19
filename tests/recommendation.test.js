import test from 'node:test';
import assert from 'node:assert/strict';
import {
  aggregateInterest,
  interestOf,
  isThemeEligible,
  rankCandidates,
  scoreScenario,
} from '../server/domain/recommendation.js';

const weights = { interest: 60, pageMatch: 30, priority: 10 };

function financeContributions(amount) {
  return [{ siteId: 'shiyue', topicId: 'finance', action: 'read', amount, businessDate: '2026-12-17' }];
}

function scenarioAt(rawFinance, rawTech) {
  return scoreScenario({
    campaigns: [
      { topicId: 'finance', priority: 0.5, pageTopic: 'tech', campaignId: 1 },
      { topicId: 'tech', priority: 0.5, pageTopic: 'tech', campaignId: 2 },
    ],
    rawScores: [
      { topicId: 'finance', raw: rawFinance },
      { topicId: 'tech', raw: rawTech },
    ],
    pageTopic: 'tech',
    weights,
  });
}

test('§5.4 row 1: 空白授权账号在昼报科技频道只按页面主题匹配', () => {
  const scored = scenarioAt(0, 0);
  const finance = scored.find((item) => item.topicId === 'finance');
  const tech = scored.find((item) => item.topicId === 'tech');
  assert.equal(finance.score.interest, 0);
  assert.equal(finance.score.total, 5);
  assert.equal(tech.score.total, 35);
});

test('§5.4 四行结果：1 分 -> 6 分 -> 科技 3 分', () => {
  const row2 = scenarioAt(1, 0);
  assert.equal(row2.find((item) => item.topicId === 'finance').score.interest, 0.2);
  assert.equal(row2.find((item) => item.topicId === 'finance').score.total, 17);
  assert.equal(row2.find((item) => item.topicId === 'tech').score.total, 35);
  assert.ok(row2.find((item) => item.topicId === 'finance').score.total < 35);

  const row3 = scenarioAt(6, 0);
  assert.equal(row3.find((item) => item.topicId === 'finance').score.interest, 0.6);
  assert.equal(row3.find((item) => item.topicId === 'finance').score.total, 41);
  assert.equal(row3.find((item) => item.topicId === 'tech').score.total, 35);
  assert.ok(row3.find((item) => item.topicId === 'finance').score.total > 35);

  const row4 = scenarioAt(6, 3);
  const finance = row4.find((item) => item.topicId === 'finance');
  const tech = row4.find((item) => item.topicId === 'tech');
  assert.ok(Math.abs(finance.score.total - (32.69230769230769)) < 1e-9);
  assert.ok(Math.abs(tech.score.total - 48.84615384615385) < 1e-9);
  assert.ok(tech.score.total > finance.score.total);
});

test('§5.4 反向验证：旅行 7 分让旅行推广高于当前人文页面计划', () => {
  const scored = scoreScenario({
    campaigns: [
      { topicId: 'travel', priority: 0.5, pageTopic: 'culture' },
      { topicId: 'culture', priority: 0.5, pageTopic: 'culture' },
      { topicId: 'finance', priority: 0.5, pageTopic: 'culture' },
    ],
    rawScores: [{ topicId: 'travel', raw: 7 }],
    pageTopic: 'culture',
    weights,
  });
  const travel = scored.find((item) => item.topicId === 'travel');
  const culture = scored.find((item) => item.topicId === 'culture');
  const finance = scored.find((item) => item.topicId === 'finance');
  assert.ok(Math.abs(travel.score.total - 43.18181818181818) < 1e-9);
  assert.equal(culture.score.total, 35);
  assert.equal(finance.score.total, 5);
  assert.equal(finance.score.interest, 0);
});

test('主题门槛：非页面主题只有授权且兴趣 >= 0.15 才能入选', () => {
  const profile = aggregateInterest(financeContributions(1), { todayDate: '2026-12-17' });
  assert.equal(interestOf(profile, 'finance'), 0.2);
  assert.equal(
    isThemeEligible({
      topicId: 'finance',
      pageTopic: 'tech',
      personalizationEnabled: true,
      profile,
      threshold: 0.15,
    }),
    true,
  );
  assert.equal(
    isThemeEligible({
      topicId: 'finance',
      pageTopic: 'tech',
      personalizationEnabled: false,
      profile,
      threshold: 0.15,
    }),
    false,
  );
  assert.equal(
    isThemeEligible({
      topicId: 'finance',
      pageTopic: 'tech',
      personalizationEnabled: true,
      profile: aggregateInterest([], { todayDate: '2026-12-17' }),
      threshold: 0.15,
    }),
    false,
  );
  // The page theme always qualifies, even with no personalization signal.
  assert.equal(
    isThemeEligible({
      topicId: 'tech',
      pageTopic: 'tech',
      personalizationEnabled: false,
      profile: aggregateInterest([], { todayDate: '2026-12-17' }),
      threshold: 0.15,
    }),
    true,
  );
});

test('衰减公式、30 天窗口和按站点排除', () => {
  const contributions = [
    { siteId: 'shiyue', topicId: 'finance', action: 'read', amount: 1, businessDate: '2026-12-17' },
    { siteId: 'shengyu', topicId: 'tech', action: 'listen', amount: 3, businessDate: '2026-12-10' },
    { siteId: 'shiyue', topicId: 'travel', action: 'favorite', amount: 4, businessDate: '2026-11-17' },
    { siteId: 'shiyue', topicId: 'travel', action: 'favorite', amount: 4, businessDate: '2026-11-01' },
  ];
  const profile = aggregateInterest(contributions, { todayDate: '2026-12-17' });
  assert.equal(profile.topics.finance.raw, 1);
  assert.ok(Math.abs(profile.topics.tech.raw - 1.5) < 1e-9); // 3 * 0.5^(7/7)
  // Nov 17 is 30 days old -> outside "today plus previous 29 days"; Nov 1 also outside.
  assert.equal(profile.topics.travel, undefined);
  assert.equal(profile.totalRaw, 2.5);
  assert.ok(Math.abs(profile.topics.finance.interest - 1 / 6.5) < 1e-9);

  const excluded = aggregateInterest(contributions, {
    todayDate: '2026-12-17',
    excludeSites: ['shengyu'],
  });
  assert.equal(excluded.topics.tech, undefined);
  assert.equal(excluded.totalRaw, 1);
  assert.ok(Math.abs(excluded.topics.finance.interest - 0.2) < 1e-9);
});

test('多个站点对同一主题的贡献分别保留，便于解释', () => {
  const profile = aggregateInterest(
    [
      { siteId: 'shiyue', topicId: 'finance', action: 'read', amount: 1, businessDate: '2026-12-17' },
      { siteId: 'shiyue', topicId: 'finance', action: 'favorite', amount: 4, businessDate: '2026-12-17' },
      { siteId: 'zhoubao', topicId: 'finance', action: 'finish', amount: 2, businessDate: '2026-12-16' },
    ],
    { todayDate: '2026-12-17' },
  );
  const finance = profile.topics.finance;
  assert.equal(profile.totalRaw, 5 + 2 * 0.5 ** (1 / 7));
  assert.equal(finance.bySite.shiyue.raw, 5);
  assert.ok(finance.bySite.zhoubao.raw > 1.8 && finance.bySite.zhoubao.raw < 2);
  assert.deepEqual(finance.sourceSites, ['shiyue', 'zhoubao']);
});

test('排序同分时优先今天看得更少，再按计划编号稳定排序', () => {
  const ranked = rankCandidates([
    { campaignId: 7, usageToday: 2, score: { total: 41 } },
    { campaignId: 3, usageToday: 1, score: { total: 41 } },
    { campaignId: 2, usageToday: 1, score: { total: 41 } },
    { campaignId: 9, usageToday: 0, score: { total: 40 } },
  ]);
  assert.deepEqual(
    ranked.map((item) => item.campaignId),
    [2, 3, 7, 9],
  );
});

test('分母 4 降低偶然行为影响，纯页面匹配固定为 35 分', () => {
  const profile = aggregateInterest(
    [
      { siteId: 'shiyue', topicId: 'finance', action: 'read', amount: 1, businessDate: '2026-12-17' },
    ],
    { todayDate: '2026-12-17' },
  );
  assert.equal(profile.denominator, 5);
  const scored = scoreScenario({
    campaigns: [{ topicId: 'tech', priority: 0.5, pageTopic: 'tech' }],
    rawScores: [{ topicId: 'finance', raw: 1 }],
    pageTopic: 'tech',
    weights,
  });
  assert.equal(scored[0].score.total, 35);
});
