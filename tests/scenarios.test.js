import test from 'node:test';
import assert from 'node:assert/strict';
import { createTestEnvironment } from './helpers.js';

let seq = 0;
function rid(prefix = 'scn') {
  seq += 1;
  return `${prefix}-${String(seq).padStart(6, '0')}-${Math.random().toString(36).slice(2, 8)}`;
}

async function adminAndAdvertiser(env, advertiserUsername) {
  const admin = await env.login('admin', 'admin');
  const advertiser = await env.login('admin', advertiserUsername);
  return { admin, advertiser };
}

async function createApprovedCampaign(env, { admin, advertiser, input }) {
  const created = await env.call('/api/campaigns', { token: advertiser, method: 'POST', body: input });
  assert.equal(created.status, 200, JSON.stringify(created.data));
  const submitted = await env.call(`/api/campaigns/${created.data.id}/submit`, {
    token: advertiser,
    method: 'POST',
  });
  assert.equal(submitted.status, 200, JSON.stringify(submitted.data));
  const approved = await env.call(`/api/campaigns/${created.data.id}/review`, {
    token: admin,
    method: 'POST',
    body: { decision: 'APPROVE', note: '并发场景测试通过' },
  });
  assert.equal(approved.status, 200, JSON.stringify(approved.data));
  assert.equal(approved.data.effectiveStatus, 'ACTIVE');
  return created.data.id;
}

async function pauseSeededSportsCampaign(env, admin) {
  const list = await env.call('/api/campaigns', { token: admin });
  const sports = list.data.items.find((item) => item.name === '轻量徒步装备指南');
  assert.ok(sports, 'seed sports campaign should exist');
  const paused = await env.call(`/api/campaigns/${sports.id}/pause`, {
    token: admin,
    method: 'POST',
    body: { note: '并发验收隔离' },
  });
  assert.equal(paused.status, 200);
  return sports.id;
}

function creative(slotId, title) {
  return {
    slotId,
    title,
    body: '并发验收专用素材，请正常展示。',
    ctaText: '查看详情',
    landingUrl: '/landing/concurrency-test',
    imageUrl: '',
  };
}

test('场景4：只剩 2 分时，100 个不同账号并发争抢，恰好一次成功预占；重复曝光 100 次只扣一次', async () => {
  const env = await createTestEnvironment();
  try {
    const { admin, advertiser } = await adminAndAdvertiser(env, 'advertiser_sports');
    await pauseSeededSportsCampaign(env, admin);
    const campaignId = await createApprovedCampaign(env, {
      admin,
      advertiser,
      input: {
        name: '并发验收 · 只剩 2 分',
        topicId: 'sports',
        startAt: '2026-12-01',
        endAt: '2027-01-30',
        totalBudgetCents: 2,
        frequencyPerDay: 3,
        priority: 0.5,
        creatives: [creative('zhoubao_feed', '最后 2 分预算的体育推广')],
      },
    });

    const userIds = [];
    for (let i = 0; i < 100; i += 1) userIds.push(env.insertReader(`budget_user_${i}`));
    const sessions = [];
    for (const userId of userIds) sessions.push(await env.sessionForUser(userId, 'zhoubao'));

    const results = await Promise.all(
      sessions.map((token, index) =>
        env.call('/api/ads/decide', {
          token,
          method: 'POST',
          body: {
            slotId: 'zhoubao_feed',
            contentId: 'zhoubao-sports-1',
            requestId: rid(`budget-${index}`),
          },
        }),
      ),
    );
    for (const result of results) assert.equal(result.status, 200, JSON.stringify(result.data));
    const winners = results.filter((result) => result.data.filled);
    assert.equal(winners.length, 1, '从 100 个并发请求中恰好只能有一个成功预占 2 分');
    const winnerIndex = results.findIndex((result) => result.data.filled);
    const ad = winners[0].data.ad;

    const campaign = env.db.prepare('SELECT spent_cents, reserved_cents FROM campaigns WHERE id = ?').get(campaignId);
    assert.deepEqual({ ...campaign }, { spent_cents: 0, reserved_cents: 2 });
    assert.equal(env.db.prepare('SELECT COUNT(*) AS c FROM billing_ledger').get().c, 0);

    const confirms = await Promise.all(
      Array.from({ length: 100 }, () =>
        env.call('/api/ads/impressions', {
          token: sessions[winnerIndex],
          method: 'POST',
          body: { deliveryToken: ad.deliveryToken },
        }),
      ),
    );
    const firstResults = confirms.filter((result) => result.status === 200 && result.data.duplicate === false);
    const duplicates = confirms.filter((result) => result.status === 200 && result.data.duplicate === true);
    assert.equal(firstResults.length, 1, '100 次并发确认中只应有一次扣费');
    assert.equal(duplicates.length, 99);
    for (const result of results.filter((item) => !item.data.filled)) {
      assert.equal(result.data.fallback.label, '推荐阅读');
    }

    const after = env.db.prepare('SELECT spent_cents, reserved_cents FROM campaigns WHERE id = ?').get(campaignId);
    assert.deepEqual({ ...after }, { spent_cents: 2, reserved_cents: 0 });
    assert.equal(env.db.prepare('SELECT COUNT(*) AS c FROM billing_ledger WHERE delivery_id IN (SELECT id FROM ad_deliveries WHERE campaign_id = ?)').get(campaignId).c, 1);
    assert.equal(env.db.prepare("SELECT COUNT(*) AS c FROM ad_deliveries WHERE campaign_id = ? AND status = 'IMPRESSED'").get(campaignId).c, 1);
    const freq = env.db.prepare('SELECT reserved_count, impression_count FROM campaign_frequency WHERE campaign_id = ?').all(campaignId);
    assert.equal(freq.length, 1);
    assert.deepEqual({ ...freq[0] }, { reserved_count: 0, impression_count: 1 });

    const reconcile = await env.call('/api/admin/reconcile', { token: admin });
    assert.equal(reconcile.data.consistent, true);
    assert.equal(reconcile.data.totals.campaignSpentCents, 2);
    assert.equal(reconcile.data.totals.ledgerCents, 2);
    assert.equal(reconcile.data.totals.ledgerEntries, 1);
  } finally {
    await env.close();
  }
});

test('场景5：同一授权用户跨三站并发 50 个请求，频次上限 3 次时恰好预占 3 次，过期释放无重复记账', async () => {
  const env = await createTestEnvironment();
  try {
    const { admin, advertiser } = await adminAndAdvertiser(env, 'advertiser_sports');
    await pauseSeededSportsCampaign(env, admin);
    const campaignId = await createApprovedCampaign(env, {
      admin,
      advertiser,
      input: {
        name: '并发验收 · 跨站频控 3 次',
        topicId: 'sports',
        startAt: '2026-12-01',
        endAt: '2027-01-30',
        totalBudgetCents: 100000,
        frequencyPerDay: 3,
        priority: 0.5,
        creatives: [
          creative('shiyue_detail', '频控验收 · 读书站'),
          creative('zhoubao_feed', '频控验收 · 新闻站'),
          creative('shengyu_episode', '频控验收 · 播客站'),
        ],
      },
    });

    const userId = env.insertReader('frequency_user');
    const contexts = [
      { site: 'shiyue', token: await env.sessionForUser(userId, 'shiyue'), slotId: 'shiyue_detail', contentId: 'shiyue-sports-1' },
      { site: 'zhoubao', token: await env.sessionForUser(userId, 'zhoubao'), slotId: 'zhoubao_feed', contentId: 'zhoubao-sports-1' },
      { site: 'shengyu', token: await env.sessionForUser(userId, 'shengyu'), slotId: 'shengyu_episode', contentId: 'shengyu-sports-1' },
    ];

    const requests = Array.from({ length: 50 }, (_, index) => {
      const context = contexts[index % contexts.length];
      return env.call('/api/ads/decide', {
        token: context.token,
        method: 'POST',
        body: { slotId: context.slotId, contentId: context.contentId, requestId: rid(`freq-${index}`) },
      }).then((result) => ({ result, context }));
    });
    const settled = await Promise.all(requests);
    for (const { result } of settled) assert.equal(result.status, 200, JSON.stringify(result.data));
    const winners = settled.filter(({ result }) => result.data.filled);
    assert.equal(winners.length, 3, '同一用户跨站并发 50 次，只能成功预占 3 次');
    for (const { result } of winners) {
      assert.equal(result.data.ad.campaignName, '并发验收 · 跨站频控 3 次');
    }

    const campaign = env.db.prepare('SELECT spent_cents, reserved_cents FROM campaigns WHERE id = ?').get(campaignId);
    assert.deepEqual({ ...campaign }, { spent_cents: 0, reserved_cents: 6 });
    const freqRows = env.db.prepare('SELECT frequency_key, reserved_count, impression_count FROM campaign_frequency WHERE campaign_id = ?').all(campaignId);
    assert.equal(freqRows.length, 1);
    assert.equal(freqRows[0].frequency_key, `user:${userId}`);
    assert.deepEqual({ ...freqRows[0] }, { frequency_key: `user:${userId}`, reserved_count: 3, impression_count: 0 });

    // All reservations reach their end-of-life. Confirmations and the release
    // task race now; whichever state transition wins, money and counts must be
    // settled exactly once and never double-charged.
    const expiryMs = env.clock.value.getTime() + env.config.reservationSeconds * 1000 + 1000;
    env.setNow(new Date(expiryMs));
    const callRelease = env.call('/api/admin/release-expired', { token: admin, method: 'POST' });
    const confirmations = winners.map(({ result, context }) =>
      env.call('/api/ads/impressions', {
        token: context.token,
        method: 'POST',
        body: { deliveryToken: result.data.ad.deliveryToken },
      }),
    );
    const [releaseResult, ...confirmationResults] = await Promise.all([callRelease, ...confirmations]);
    assert.equal(releaseResult.status, 200);
    for (const result of confirmationResults) {
      assert.equal(result.status, 409);
      assert.equal(result.data.error.code, 'DELIVERY_EXPIRED');
    }

    const after = env.db.prepare('SELECT spent_cents, reserved_cents FROM campaigns WHERE id = ?').get(campaignId);
    assert.deepEqual({ ...after }, { spent_cents: 0, reserved_cents: 0 });
    assert.equal(env.db.prepare('SELECT COUNT(*) AS c FROM billing_ledger').get().c, 0);
    const statuses = env.db.prepare('SELECT status FROM ad_deliveries WHERE campaign_id = ?').all(campaignId);
    assert.equal(statuses.length, 3);
    assert.ok(statuses.every((row) => row.status === 'RELEASED'));
    const afterFreq = env.db.prepare('SELECT reserved_count, impression_count FROM campaign_frequency WHERE campaign_id = ?').get(campaignId);
    assert.deepEqual({ ...afterFreq }, { reserved_count: 0, impression_count: 0 });

    // A fresh request after all releases can reserve again.
    const retry = await env.call('/api/ads/decide', {
      token: contexts[1].token,
      method: 'POST',
      body: { slotId: contexts[1].slotId, contentId: contexts[1].contentId, requestId: rid('fresh-after-release') },
    });
    assert.equal(retry.status, 200);
    assert.equal(retry.data.filled, true);
  } finally {
    await env.close();
  }
});

test('相同请求并发重试：多个相同 requestId 只产生一次预占与一条请求记录', async () => {
  const env = await createTestEnvironment();
  try {
    const admin = await env.login('admin', 'admin');
    const token = await env.login('zhoubao', 'xiaobai');
    const content = await env.contentList('zhoubao');
    const techArticle = content.find((item) => item.topicId === 'tech');
    const requestId = rid('same-request');
    const before = env.db.prepare('SELECT reserved_cents FROM campaigns WHERE name = ?').get('零基础编程试听课').reserved_cents;

    const responses = await Promise.all(
      Array.from({ length: 20 }, () =>
        env.call('/api/ads/decide', {
          token,
          method: 'POST',
          body: { slotId: 'zhoubao_feed', contentId: techArticle.id, requestId },
        }),
      ),
    );
    for (const response of responses) assert.equal(response.status, 200, JSON.stringify(response.data));
    const deliveryTokens = new Set(responses.map((response) => response.data.ad?.deliveryToken));
    const decisionNos = new Set(responses.map((response) => response.data.decisionNo));
    assert.equal(deliveryTokens.size, 1);
    assert.equal(decisionNos.size, 1);

    const after = env.db.prepare('SELECT reserved_cents FROM campaigns WHERE name = ?').get('零基础编程试听课').reserved_cents;
    assert.equal(after, before + 2);
    assert.equal(env.db.prepare('SELECT COUNT(*) AS c FROM ad_requests WHERE request_id = ?').get(requestId).c, 1);
    assert.equal(env.db.prepare('SELECT COUNT(*) AS c FROM ad_deliveries WHERE request_key LIKE ?').get(`%${requestId}`).c, 1);
    const reconcile = await env.call('/api/admin/reconcile', { token: admin });
    assert.equal(reconcile.data.consistent, true);
  } finally {
    await env.close();
  }
});

test('管理员暂停计划后：已发出的预占仍可确认，新的请求不再预占该计划', async () => {
  const env = await createTestEnvironment();
  try {
    const admin = await env.login('admin', 'admin');
    const token = await env.guest('zhoubao');
    const content = await env.contentList('zhoubao');
    const techArticle = content.find((item) => item.topicId === 'tech');

    const decision = await env.call('/api/ads/decide', {
      token,
      method: 'POST',
      body: { slotId: 'zhoubao_feed', contentId: techArticle.id, requestId: rid('before-pause') },
    });
    assert.equal(decision.data.filled, true);
    assert.equal(decision.data.ad.campaignName, '零基础编程试听课');

    const campaigns = await env.call('/api/campaigns', { token: admin });
    const tech = campaigns.data.items.find((item) => item.name === '零基础编程试听课');
    const paused = await env.call(`/api/campaigns/${tech.id}/pause`, {
      token: admin,
      method: 'POST',
      body: { note: '平台巡检暂停' },
    });
    assert.equal(paused.data.effectiveStatus, 'PAUSED');

    const impression = await env.call('/api/ads/impressions', {
      token,
      method: 'POST',
      body: { deliveryToken: decision.data.ad.deliveryToken },
    });
    assert.equal(impression.status, 200);
    assert.equal(impression.data.status, 'IMPRESSED');

    const next = await env.call('/api/ads/decide', {
      token,
      method: 'POST',
      body: { slotId: 'zhoubao_feed', contentId: techArticle.id, requestId: rid('after-pause') },
    });
    assert.equal(next.status, 200);
    assert.equal(next.data.filled, false);

    const reconcile = await env.call('/api/admin/reconcile', { token: admin });
    assert.equal(reconcile.data.consistent, true);
    assert.equal(reconcile.data.totals.campaignSpentCents, 2);
  } finally {
    await env.close();
  }
});
