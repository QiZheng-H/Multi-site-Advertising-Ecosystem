import test from 'node:test';
import assert from 'node:assert/strict';
import { createTestEnvironment } from './helpers.js';

function insertBudgetCampaign(env, { totalBudgetCents = 22, priority = 1, slotId = 'bilili_feed', topicId = 'culture', productId = 'tb_p_007', name = '并发预算测试' } = {}) {
  const now = env.clock.value;
  const nowIso = now.toISOString();
  const inserted = env.adsDb
    .prepare(
      `INSERT INTO campaigns (name, member_id, product_id, topic_id, review_status, paused, start_at, end_at,
                              total_budget_cents, spent_cents, impression_reserved_cents, click_reserved_cents,
                              frequency_per_day, priority, creative_version, rejection_note, submitted_at,
                              approved_at, created_by, created_at, updated_at)
       VALUES (?, 'taobaobao', ?, ?, 'APPROVED', 0, ?, ?, ?, 0, 0, 0, 1000, ?, 1, NULL, ?, ?, 1, ?, ?)`,
    )
    .run(
      name, productId, topicId,
      new Date(now.getTime() - 60 * 60 * 1000).toISOString(),
      new Date(now.getTime() + 20 * 24 * 60 * 60 * 1000).toISOString(),
      totalBudgetCents, priority, nowIso, nowIso, nowIso, nowIso,
    );
  const id = Number(inserted.lastInsertRowid);
  const product = env.adsDb.prepare('SELECT * FROM product_ref WHERE product_id = ?').get(productId);
  env.adsDb
    .prepare(
      `INSERT INTO campaign_creatives (campaign_id, slot_id, title, body, cta_text, landing_url, image_url, created_at, updated_at)
       VALUES (?, ?, ?, ?, '去淘宝宝看看', ?, ?, ?, ?)`,
    )
    .run(id, slotId, `${name}素材`, '并发测试广告正文', product.landing_url, product.image_url, nowIso, nowIso);
  return id;
}

function uniqueRequestId(prefix) {
  return `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2)}-${process.hrtime.bigint()}`;
}

test('100 并发抢最后一份预算：只成功预占一次，不超卖', async () => {
  const env = await createTestEnvironment();
  try {
    const campaignId = insertBudgetCampaign(env, { totalBudgetCents: 22 });
    const token = await env.login('bilili', 'xiaobai');
    const requests = Array.from({ length: 100 }, (_, index) =>
      env.call('bilili', '/api/ads/decide', {
        method: 'POST', token,
        body: {
          slotId: 'bilili_feed', contentId: 'bili_culture_1',
          requestId: uniqueRequestId(`budget-${index}`),
        },
      }),
    );
    const results = await Promise.all(requests);
    assert.ok(results.every((r) => r.status === 200));
    const winners = results.filter((r) => r.data.creative?.campaignId === campaignId);
    assert.equal(winners.length, 1, '有限预算的测试计划只应被选中一次');
    const campaign = env.adsDb.prepare('SELECT * FROM campaigns WHERE id = ?').get(campaignId);
    assert.equal(campaign.impression_reserved_cents, 2);
    assert.equal(campaign.click_reserved_cents, 20);
    assert.ok(campaign.spent_cents + campaign.impression_reserved_cents + campaign.click_reserved_cents <= campaign.total_budget_cents);
    const overcommitted = env.adsDb
      .prepare('SELECT COUNT(*) AS c FROM campaigns WHERE spent_cents + impression_reserved_cents + click_reserved_cents > total_budget_cents')
      .get().c;
    assert.equal(overcommitted, 0);
    const rec = await env.call('ads', '/api/admin/reconcile', { token: await env.adminLogin('admin') });
    assert.equal(rec.data.consistent, true);
  } finally {
    await env.close();
  }
});

test('同一 deliveryToken 并发确认曝光 100 次只产生一条曝光账本；并发首次点击只产生一条点击账本', async () => {
  const env = await createTestEnvironment();
  try {
    const campaignId = insertBudgetCampaign(env, { totalBudgetCents: 22 });
    const token = await env.login('bilili', 'xiaobai');
    const decision = await env.call('bilili', '/api/ads/decide', {
      method: 'POST', token,
      body: { slotId: 'bilili_feed', contentId: 'bili_culture_1', requestId: uniqueRequestId('stable') },
    });
    assert.equal(decision.status, 200);
    assert.equal(decision.data.creative.campaignId, campaignId);
    const deliveryToken = decision.data.deliveryToken;

    const impressions = await Promise.all(
      Array.from({ length: 100 }, () =>
        env.call('bilili', '/api/ads/impressions', {
          method: 'POST', token, body: { deliveryToken },
        }),
      ),
    );
    assert.ok(impressions.every((r) => r.status === 200));
    assert.equal(impressions.filter((r) => r.data.duplicate === false).length, 1);
    assert.equal(impressions.filter((r) => r.data.chargedCents === 2).length, 1);
    const delivery = env.adsDb.prepare('SELECT * FROM ad_deliveries WHERE delivery_token = ?').get(deliveryToken);
    const impressionLedger = env.adsDb
      .prepare("SELECT COUNT(*) AS c FROM billing_ledger WHERE delivery_id = ? AND kind = 'impression'")
      .get(delivery.id).c;
    assert.equal(impressionLedger, 1);

    const clicks = await Promise.all(
      Array.from({ length: 100 }, () =>
        env.call('bilili', '/api/ads/clicks', {
          method: 'POST', token, body: { deliveryToken },
        }),
      ),
    );
    assert.ok(clicks.every((r) => r.status === 200));
    assert.equal(clicks.filter((r) => r.data.duplicate === false).length, 1);
    assert.equal(clicks.filter((r) => r.data.chargedCents === 20).length, 1);
    const clickLedger = env.adsDb
      .prepare("SELECT COUNT(*) AS c FROM billing_ledger WHERE delivery_id = ? AND kind = 'click'")
      .get(delivery.id).c;
    assert.equal(clickLedger, 1);
    const campaign = env.adsDb.prepare('SELECT * FROM campaigns WHERE id = ?').get(campaignId);
    assert.equal(campaign.spent_cents, 22);
    assert.equal(campaign.impression_reserved_cents, 0);
    assert.equal(campaign.click_reserved_cents, 0);
    const rec = await env.call('ads', '/api/admin/reconcile', { token: await env.adminLogin('admin') });
    assert.equal(rec.data.consistent, true);
  } finally {
    await env.close();
  }
});

test('相同 requestId 的并发决策返回同一份结果，只创建一条投放', async () => {
  const env = await createTestEnvironment();
  try {
    insertBudgetCampaign(env, { totalBudgetCents: 22, name: 'requestId 幂等' });
    const token = await env.login('bilili', 'xiaobai');
    const requestId = uniqueRequestId('same');
    const results = await Promise.all(
      Array.from({ length: 20 }, () =>
        env.call('bilili', '/api/ads/decide', {
          method: 'POST', token,
          body: { slotId: 'bilili_feed', contentId: 'bili_culture_1', requestId },
        }),
      ),
    );
    assert.ok(results.every((r) => r.status === 200));
    const tokens = new Set(results.map((r) => r.data.deliveryToken));
    assert.equal(tokens.size, 1);
    assert.equal(env.adsDb.prepare('SELECT COUNT(*) AS c FROM ad_requests WHERE request_id = ?').get(requestId).c, 1);
    assert.equal(env.adsDb.prepare('SELECT COUNT(*) AS c FROM ad_deliveries WHERE request_key LIKE ?').get(`%:${requestId}`).c, 1);
  } finally {
    await env.close();
  }
});

test('并发上报同一个商品 eventId：只记一次贡献、一条事件', async () => {
  const env = await createTestEnvironment();
  try {
    const token = await env.login('taobaobao', 'xiaobai');
    const eventId = uniqueRequestId('concurrent-view');
    const results = await Promise.all(
      Array.from({ length: 50 }, () =>
        env.call('taobaobao', '/api/products/tb_p_003/view', {
          method: 'POST', token, body: { eventId },
        }),
      ),
    );
    assert.ok(results.every((r) => r.status === 200));
    assert.equal(env.adsDb.prepare('SELECT COUNT(*) AS c FROM product_view_events WHERE event_id = ?').get(eventId).c, 1);
    assert.equal(env.adsDb.prepare('SELECT COUNT(*) AS c FROM interest_contributions WHERE uid = 3').get().c, 1);
    assert.equal(env.adsDb.prepare('SELECT COUNT(*) AS c FROM interest_contributions WHERE uid = 3').get().c, 1);
    const value = env.adsDb.prepare('SELECT amount FROM interest_contributions WHERE uid = 3').get();
    assert.equal(value.amount, 2);
  } finally {
    await env.close();
  }
});

test('过期预占与确认竞争：只释放一次，过期确认返回 409，预算归零', async () => {
  const env = await createTestEnvironment();
  try {
    const token = await env.login('bilili', 'xiaobai');
    const decision = await env.call('bilili', '/api/ads/decide', {
      method: 'POST', token,
      body: { slotId: 'bilili_feed', contentId: 'bili_sports_1', requestId: uniqueRequestId('expire') },
    });
    assert.equal(decision.data.filled, true);
    const deliveryToken = decision.data.deliveryToken;
    env.advanceMs(121_000);
    const results = await Promise.all(
      Array.from({ length: 30 }, () =>
        env.call('bilili', '/api/ads/impressions', {
          method: 'POST', token, body: { deliveryToken },
        }),
      ),
    );
    assert.ok(results.every((r) => r.status === 409));
    assert.ok(results.every((r) => r.data.error.code === 'DELIVERY_EXPIRED'));
    assert.equal(env.adsDb.prepare('SELECT COUNT(*) AS c FROM billing_ledger').get().c, 0);
    const delivery = env.adsDb.prepare('SELECT * FROM ad_deliveries WHERE delivery_token = ?').get(deliveryToken);
    assert.equal(delivery.status, 'RELEASED');
    const campaign = env.adsDb.prepare('SELECT * FROM campaigns WHERE id = ?').get(delivery.campaign_id);
    assert.equal(campaign.impression_reserved_cents, 0);
    assert.equal(campaign.click_reserved_cents, 0);
    assert.equal(campaign.spent_cents, 0);
    const rec = await env.call('ads', '/api/admin/reconcile', { token: await env.adminLogin('admin') });
    assert.equal(rec.data.consistent, true);
  } finally {
    await env.close();
  }
});

test('点击归因窗口过期后释放点击预占；重复 releaseExpired 幂等', async () => {
  const env = await createTestEnvironment();
  try {
    const token = await env.login('bilili', 'xiaobai');
    const decision = await env.call('bilili', '/api/ads/decide', {
      method: 'POST', token,
      body: { slotId: 'bilili_feed', contentId: 'bili_sports_1', requestId: uniqueRequestId('click-expire') },
    });
    const deliveryToken = decision.data.deliveryToken;
    const delivery = env.adsDb.prepare('SELECT * FROM ad_deliveries WHERE delivery_token = ?').get(deliveryToken);
    const impression = await env.call('bilili', '/api/ads/impressions', {
      method: 'POST', token, body: { deliveryToken },
    });
    assert.equal(impression.status, 200);
    const firstRelease = env.adsServices.ads.releaseExpired(new Date(env.clock.value.getTime() + 1801_000));
    assert.equal(firstRelease.clickReservesReleased, 1);
    const secondRelease = env.adsServices.ads.releaseExpired(new Date(env.clock.value.getTime() + 1801_000));
    assert.equal(secondRelease.clickReservesReleased, 0);
    const campaign = env.adsDb.prepare('SELECT * FROM campaigns WHERE id = ?').get(delivery.campaign_id);
    assert.equal(campaign.spent_cents, 2);
    assert.equal(campaign.click_reserved_cents, 0);
    const late = await env.call('bilili', '/api/ads/clicks', {
      method: 'POST', token, body: { deliveryToken },
    });
    assert.equal(late.status, 410);
    assert.equal(late.data.error.code, 'AD_EXPIRED');
    const rec = await env.call('ads', '/api/admin/reconcile', { token: await env.adminLogin('admin') });
    assert.equal(rec.data.consistent, true);
  } finally {
    await env.close();
  }
});

test('预算不足时不能预占；低预算计划在剩余预算不足 22 分时不再被选择', async () => {
  const env = await createTestEnvironment();
  try {
    // 预算恰好 21 分（曝光 2 + 点击 20 以下），决策时没有候选能通过预算门禁。
    insertBudgetCampaign(env, { totalBudgetCents: 21, name: '预算不足测试' });
    const token = await env.login('bilili', 'xiaobai');
    const decision = await env.call('bilili', '/api/ads/decide', {
      method: 'POST', token,
      body: { slotId: 'bilili_feed', contentId: 'bili_culture_1', requestId: uniqueRequestId('low-budget') },
    });
    assert.equal(decision.status, 200);
    if (decision.data.filled) {
      assert.notEqual(decision.data.creative.campaignId, env.adsDb.prepare("SELECT id FROM campaigns WHERE name = '预算不足测试'").get().id);
    }
    const low = env.adsDb.prepare("SELECT * FROM campaigns WHERE name = '预算不足测试'").get();
    assert.equal(low.impression_reserved_cents, 0);
    assert.equal(low.click_reserved_cents, 0);
  } finally {
    await env.close();
  }
});
