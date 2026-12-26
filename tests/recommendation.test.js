import test from 'node:test';
import assert from 'node:assert/strict';
import {
  productInterestProfile,
  interestOf,
  hasPersonalizedCandidate,
  scorePersonalized,
  scoreFallback,
  rankCandidates,
  profileWindowStart,
} from '../packages/core/domain/recommendation.js';
import { DAY_MS } from '../packages/core/time.js';

const NOW = Date.parse('2026-12-26T00:00:00.000Z');

test('商品浏览贡献按 7 天半衰期和 30 天窗口衰减', () => {
  const contributions = [
    { topicId: 'tech', amount: 2, occurredAt: new Date(NOW - 3 * DAY_MS).toISOString() },
    { topicId: 'tech', amount: 2, occurredAt: new Date(NOW - 0.5 * DAY_MS).toISOString() },
    { topicId: 'finance', amount: 2, occurredAt: new Date(NOW - 8 * DAY_MS).toISOString() },
    { topicId: 'food', amount: 2, occurredAt: new Date(NOW - 31 * DAY_MS).toISOString() },
    { topicId: 'travel', amount: 2, occurredAt: new Date(NOW + DAY_MS).toISOString() },
  ];
  const profile = productInterestProfile({ contributions, nowMs: NOW, windowDays: 30, halfLifeDays: 7 });
  const expectedTech = 2 * 0.5 ** (3 / 7) + 2 * 0.5 ** (0.5 / 7);
  const expectedFinance = 2 * 0.5 ** (8 / 7);
  assert.ok(Math.abs(profile.topics.tech.automaticRaw - expectedTech) < 1e-9);
  assert.ok(Math.abs(profile.topics.finance.automaticRaw - expectedFinance) < 1e-9);
  assert.equal(profile.topics.food, undefined, '31 天前的浏览不参与');
  assert.equal(profile.topics.travel, undefined, '未来时间不参与');
  const total = expectedTech + expectedFinance;
  assert.ok(Math.abs(profile.totalRaw - total) < 1e-9);
  assert.ok(Math.abs(profile.topics.tech.interest - expectedTech / (4 + total)) < 1e-9);
  assert.ok(Math.abs(profile.denominator - (4 + total)) < 1e-9);
});

test('人工调整可为正负；S 下限为 0，主题兴趣由 S/(4+ΣS) 计算', () => {
  const contributions = [
    { topicId: 'tech', amount: 2, occurredAt: new Date(NOW - 0).toISOString() },
    { topicId: 'finance', amount: 2, occurredAt: new Date(NOW - 0).toISOString() },
  ];
  const profile = productInterestProfile({
    contributions,
    manualWeights: { culture: 5, sports: -9 },
    nowMs: NOW,
  });
  assert.equal(profile.topics.culture.raw, 5);
  assert.ok(profile.topics.culture.interest > 0);
  assert.equal(profile.topics.sports.raw, 0, '负人工权重不能把 S 变为负数');
  assert.equal(profile.topics.sports.interest, 0);
  const plain = productInterestProfile({ contributions, manualWeights: { tech: 3 }, nowMs: NOW });
  assert.equal(plain.topics.tech.raw, 5);
  assert.ok(Math.abs(plain.topics.tech.interest - 5 / (4 + 7)) < 1e-9);
  assert.ok(Math.abs(plain.topics.finance.interest - 2 / (4 + 7)) < 1e-9);
});

test('个性化门槛只看候选主题，0.10 达标才进入个性化候选', () => {
  const contributions = [{ topicId: 'tech', amount: 2, occurredAt: new Date(NOW).toISOString() }];
  const profile = productInterestProfile({ contributions, nowMs: NOW });
  // I = 2 / 6 = 0.333 → 达标
  assert.ok(interestOf(profile, 'tech') >= 0.1);
  assert.equal(hasPersonalizedCandidate(profile, 0.1, ['tech', 'finance']), true);
  assert.equal(hasPersonalizedCandidate(profile, 0.5, ['tech']), false);
  // 很弱的贡献：I < 0.10
  const weak = productInterestProfile({
    contributions: [{ topicId: 'tech', amount: 0.2, occurredAt: new Date(NOW).toISOString() }],
    nowMs: NOW,
  });
  assert.equal(hasPersonalizedCandidate(weak, 0.1, ['tech']), false);
});

test('个性化得分 = 70I + 15近期主题 + 10优先级 + 5同商品近期浏览', () => {
  const score = scorePersonalized({
    interest: 0.5,
    recentTopic: true,
    priority: 0.5,
    sameProductViewed: true,
  });
  assert.equal(score.total, 70 * 0.5 + 15 + 10 * 0.5 + 5);
  assert.equal(score.interestPoints, 35);
  assert.equal(score.recentPoints, 15);
  assert.equal(score.priorityPoints, 5);
  assert.equal(score.sameProductPoints, 5);
  const plain = scorePersonalized({ interest: 0.5, recentTopic: false, priority: 0.5, sameProductViewed: false });
  assert.equal(plain.total, 35 + 5);
});

test('非个性化兜底只按优先级；页面主题不进入个性化得分', () => {
  const fallback = scoreFallback({ priority: 0.6 });
  assert.equal(fallback.total, 6);
  assert.equal(fallback.interestPoints, 0);
  assert.equal(fallback.pageMatchPoints, undefined, '新的分数结构不含 pageMatch 项');
  const a = { campaignId: 2, score: { total: 10 }, impressionsToday: 1 };
  const b = { campaignId: 1, score: { total: 10 }, impressionsToday: 2 };
  const c = { campaignId: 3, score: { total: 10 }, impressionsToday: 1 };
  assert.deepEqual(rankCandidates([a, b, c]).map((x) => x.campaignId), [2, 3, 1]);
  const d = { campaignId: 4, score: { total: 11 }, impressionsToday: 9 };
  assert.equal(rankCandidates([d, a])[0].campaignId, 4);
});

test('业务日窗口起点与 30 天窗口一致', () => {
  assert.equal(profileWindowStart('2026-12-26', 30), '2026-11-27');
});
