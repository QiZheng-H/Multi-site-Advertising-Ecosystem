#!/usr/bin/env node
/**
 * 四站广告生态验收（真实 HTTP 路由，内存 SQLite，不触碰 data/）。
 * 覆盖：身份、商品兴趣、个性化、曝光/点击双计费、账本报表、管理员调整、
 * 商家商品同步与商品广告审核、角色范围。
 */
import assert from 'node:assert/strict';
import { createTestEnvironment } from '../tests/helpers.js';

const ID = (prefix) => `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
const passed = [];
function ok(label, extra = '') {
  passed.push(label);
  console.log(`  ✓ ${label}${extra ? ` — ${extra}` : ''}`);
}

async function run() {
  const env = await createTestEnvironment();
  try {
    const { adsBase, sites } = env;
    console.log('\n[1] 跨站身份与商品兴趣');
    const tbToken = await env.login('taobaobao', 'xiaobai');
    const biliToken = await env.login('bilili', 'xiaobai');
    const wbToken = await env.login('weibobo', 'xiaobai');
    const tbSession = (await env.call('taobaobao', '/api/auth/me', { token: tbToken })).data.session;
    assert.equal(tbSession.user.globalUid, 3);
    const view = await env.call('taobaobao', '/api/products/tb_p_003/view', {
      method: 'POST', token: tbToken, body: { eventId: ID('accept-view') },
    });
    assert.equal(view.status, 200);
    assert.equal(view.data.counted, true);
    assert.equal(view.data.topicId, 'tech');
    const decision = await env.call('bilili', '/api/ads/decide', {
      method: 'POST', token: biliToken,
      body: { slotId: 'bilili_feed', contentId: 'bili_sports_1', requestId: ID('accept-decide') },
    });
    assert.equal(decision.status, 200);
    assert.equal(decision.data.filled, true);
    assert.equal(decision.data.personalized, true);
    assert.equal(decision.data.ad.topicId, 'tech');
    assert.equal(decision.data.ad.productId, 'tb_p_003');
    ok('同邮箱三站同 uid；浏览商品后 bilili 页面即使主题不同也优先展示科技数码耳机广告', `reason: ${decision.data.reason}`);
    assert.equal(tbSession.user.globalUid, 3);
    const wbTokenCheck = (await env.call('weibobo', '/api/auth/me', { token: wbToken })).data.session;
    assert.equal(wbTokenCheck.user.globalUid, 3);
    ok('微博博同一邮箱也映射全局 uid=3');

    console.log('\n[2] 有效曝光 + 首次有效点击双计费与账本');
    const token = decision.data.deliveryToken;
    const earlyClick = await env.call('bilili', '/api/ads/clicks', {
      method: 'POST', token: biliToken, body: { deliveryToken: token },
    });
    assert.equal(earlyClick.status, 409);
    const impression = await env.call('bilili', '/api/ads/impressions', {
      method: 'POST', token: biliToken, body: { deliveryToken: token },
    });
    assert.equal(impression.status, 200);
    assert.equal(impression.data.chargedCents, 2);
    const click = await env.rawCall(sites.bilili.base, decision.data.clickPath, { token: biliToken });
    assert.equal(click.status, 302);
    assert.match(click.headers.get('location'), /\/products\/tb_p_003$/);
    const duplicate = await env.call('bilili', '/api/ads/clicks', {
      method: 'POST', token: biliToken, body: { deliveryToken: token },
    });
    assert.equal(duplicate.data.duplicate, true);
    assert.equal(duplicate.data.chargedCents, 0);
    ok('未曝光先点击被拒绝；确认曝光扣 2 分；媒体同源 302 首次点击扣 20 分；重复点击不重复计费');

    const admin = await env.adminLogin('admin');
    const report = await env.call('ads', '/api/reports?groupBy=site', { token: admin });
    assert.equal(report.data.totals.impressions, 1);
    assert.equal(report.data.totals.clicks, 1);
    assert.equal(report.data.totals.impressionSpendCents, 2);
    assert.equal(report.data.totals.clickSpendCents, 20);
    assert.equal(report.data.totals.mediaShareCents, 15);
    const rec = await env.call('ads', '/api/admin/reconcile', { token: admin });
    assert.equal(rec.data.consistent, true);
    assert.equal(rec.data.totals.ledgerEntries, 2);
    assert.equal(rec.data.totals.impressionLedgerCents, 2);
    assert.equal(rec.data.totals.clickLedgerCents, 20);
    ok('报表口径（曝光/点击/CTR/曝光扣费/点击扣费/总花费/媒体分成）与账本对账一致', `总花费 ${report.data.totals.spendCents} 分`);

    console.log('\n[3] 管理员兴趣档案：人工调整立即影响广告排序');
    const set = await env.call('ads', '/api/admin/interest-profiles/3/topics/travel', {
      token: admin, method: 'PUT', body: { manualWeight: 20, note: '验收：提升旅行主题' },
    });
    assert.equal(set.status, 200);
    assert.equal(set.data.adminLogs[0].action, 'SET_MANUAL_WEIGHT');
    const boosted = await env.call('bilili', '/api/ads/decide', {
      method: 'POST', token: biliToken,
      body: { slotId: 'bilili_feed', contentId: 'bili_sports_1', requestId: ID('accept-boost') },
    });
    assert.equal(boosted.data.personalized, true);
    assert.equal(boosted.data.ad.topicId, 'travel');
    await env.call('ads', '/api/admin/interest-profiles/3/topics/travel', {
      token: admin, method: 'DELETE', body: { note: '验收重置' },
    });
    ok('管理员人工权重 +20 后下一次决策立即从科技数码切换到旅行摄影，并记录审计');

    console.log('\n[4] 商家商品管理 → 推广商品 → 管理员审核 → 进入决策');
    const merchant = await env.loginMerchant();
    const product = await env.call('taobaobao', '/api/merchant/products', {
      method: 'POST', token: merchant,
      body: {
        name: '验收文创手账', category: '文创文具', topicId: 'culture',
        description: '用于验收商家推广流程。', priceCents: 12900, imageUrl: '', status: 'active',
      },
    });
    assert.equal(product.status, 200);
    assert.equal(product.data.synced, true);
    const productId = product.data.product.productId;
    const draft = await env.call('taobaobao', '/api/merchant/campaigns', {
      method: 'POST', token: merchant,
      body: {
        name: '验收文创手账 · 商品推广', productId, startAt: '2026-12-16', endAt: '2026-12-30',
        totalBudgetCents: 500000, frequencyPerDay: 3, priority: 1,
        creatives: [
          { slotId: 'bilili_feed', title: '验收文创手账', body: '把读过的书和走过的路留在纸上。', ctaText: '去淘宝宝看看', imageUrl: '' },
          { slotId: 'weibobo_post', title: '验收文创手账', body: '把读过的书和走过的路留在纸上。', ctaText: '去淘宝宝看看', imageUrl: '' },
        ],
      },
    });
    assert.equal(draft.status, 200);
    assert.equal(draft.data.reviewStatus, 'DRAFT');
    assert.equal(draft.data.platformCampaignId, null);
    const submitted = await env.call('taobaobao', `/api/merchant/campaigns/${draft.data.id}/submit`, {
      method: 'POST', token: merchant, body: {},
    });
    assert.equal(submitted.status, 200);
    const platformId = submitted.data.platformCampaignId;
    assert.ok(platformId > 0);
    const localApproved = env.sites.taobaobao.db
      .prepare('SELECT review_status FROM merchant_campaigns WHERE id = ?')
      .get(draft.data.id);
    assert.equal(localApproved.review_status, 'PENDING_REVIEW');
    const previewBefore = await env.call('ads', '/api/admin/preview', {
      method: 'POST', token: admin,
      body: { userId: 1, siteId: 'bilili', slotId: 'bilili_feed', contentId: 'bili_culture_1' },
    });
    const candidate = previewBefore.data.candidates.find((item) => item.campaignId === platformId);
    assert.equal(candidate.eligible, false);
    const review = await env.call('ads', `/api/campaigns/${platformId}/review`, {
      method: 'POST', token: admin, body: { decision: 'APPROVE', note: '验收通过' },
    });
    assert.equal(review.data.reviewStatus, 'APPROVED');
    const previewAfter = await env.call('ads', '/api/admin/preview', {
      method: 'POST', token: admin,
      body: { userId: 1, siteId: 'bilili', slotId: 'bilili_feed', contentId: 'bili_culture_1' },
    });
    assert.equal(previewAfter.data.winner.campaignId, platformId);
    ok('商家新增商品并同步；创建草稿并提交；待审核不投放；管理员通过后成为文化主题首选广告');

    console.log('\n[5] 角色权限范围');
    const advertiser = await env.adminLogin('advertiser');
    const pubBili = await env.adminLogin('publisher_bilili');
    const advReports = await env.call('ads', '/api/reports?groupBy=site', { token: advertiser });
    assert.ok(advReports.data.rows.every((row) => row.siteId === 'taobaobao'));
    assert.equal((await env.call('ads', '/api/reports?siteId=bilili', { token: advertiser })).status, 403);
    const pubReports = await env.call('ads', '/api/reports?groupBy=site', { token: pubBili });
    assert.ok(pubReports.data.rows.every((row) => row.siteId === 'bilili'));
    assert.equal((await env.call('ads', '/api/reports?siteId=weibobo', { token: pubBili })).status, 403);
    assert.equal((await env.call('ads', '/api/admin/members', { token: pubBili })).status, 403);
    assert.equal((await env.call('ads', '/api/admin/interest-profiles', { token: advertiser })).status, 403);
    const directCreate = await env.call('ads', '/api/campaigns', {
      method: 'POST', token: advertiser, body: {},
    });
    assert.equal(directCreate.status, 403);
    ok('电商广告会员只能只读查看淘宝宝数据、广告位提供者仅本媒体、管理员可看全局，后台直接建广告被拒绝');

    console.log(`\n验收通过：${passed.length} / ${passed.length} 项。`);
  } finally {
    await env.close();
  }
}

run().catch((error) => {
  console.error('\n验收失败：', error);
  process.exitCode = 1;
});
