import test from 'node:test';
import assert from 'node:assert/strict';
import { createTestEnvironment, TEST_PRODUCT_ID } from './helpers.js';

async function withEnv(fn, options) {
  const env = await createTestEnvironment(options);
  try {
    return await fn(env);
  } finally {
    await env.close();
  }
}

async function decide(env, site, token, body) {
  return env.call(site, '/api/ads/decide', {
    method: 'POST',
    token,
    body: { requestId: `req-${Math.random().toString(16).slice(2)}`, ...body },
  });
}

test('会员与广告位元数据：只有三个会员，电商 1 个、媒体 2 个，四个广告位', async () => {
  await withEnv(async (env) => {
    const meta = await env.call('ads', '/api/meta');
    assert.equal(meta.status, 200);
    assert.deepEqual(meta.data.members.map((m) => m.id), ['taobaobao', 'bilili', 'weibobo']);
    assert.deepEqual(meta.data.members.map((m) => m.kind), ['ecommerce', 'media', 'media']);
    assert.deepEqual(meta.data.slots.map((s) => s.id).sort(), ['bilili_feed', 'bilili_video', 'weibobo_feed', 'weibobo_post']);
    assert.ok(meta.data.products.length >= 12);
    assert.equal(meta.data.pricing.impressionPriceCents, 2);
    assert.equal(meta.data.pricing.clickPriceCents, 20);
    assert.equal(meta.data.interest.threshold, 0.1);
  });
});

test('管理员会员管理：查看类型与关联账号、编辑展示信息、启停会员', async () => {
  await withEnv(async (env) => {
    const token = await env.adminLogin('admin');
    const list = await env.call('ads', '/api/admin/members', { token });
    assert.equal(list.status, 200);
    assert.equal(list.data.members.length, 3);
    assert.equal(list.data.members.some((m) => m.id === 'ads'), false);
    const taobao = list.data.members.find((m) => m.id === 'taobaobao');
    assert.equal(taobao.kind, 'ecommerce');
    assert.ok(taobao.adminUsers.some((u) => u.role === 'advertiser'));
    assert.equal(taobao.adminUsers.some((u) => u.role === 'publisher'), false);
    const bilili = list.data.members.find((m) => m.id === 'bilili');
    assert.ok(bilili.adminUsers.some((u) => u.role === 'publisher'));

    const patched = await env.call('ads', '/api/admin/members/bilili', {
      token,
      method: 'PATCH',
      body: { tagline: '新的一句话介绍', status: 'disabled' },
    });
    assert.equal(patched.status, 200);
    assert.equal(patched.data.status, 'disabled');
    assert.equal(patched.data.tagline, '新的一句话介绍');
    const reenabled = await env.call('ads', '/api/admin/members/bilili', {
      token, method: 'PATCH', body: { status: 'active' },
    });
    assert.equal(reenabled.data.status, 'active');
  });
});

test('同一邮箱在三个会员站映射同一个全局 uid；身份绑定幂等且冲突返回 409', async () => {
  await withEnv(async (env) => {
    const tb = await env.call('taobaobao', '/api/auth/login', {
      method: 'POST', body: { site: 'taobaobao', email: 'xiaolin@zhitou.test', password: 'demo123' },
    });
    const bili = await env.call('bilili', '/api/auth/login', {
      method: 'POST', body: { site: 'bilili', email: 'xiaolin@zhitou.test', password: 'demo123' },
    });
    const wb = await env.call('weibobo', '/api/auth/login', {
      method: 'POST', body: { site: 'weibobo', email: 'xiaolin@zhitou.test', password: 'demo123' },
    });
    const uids = [tb, bili, wb].map((r) => r.data.session.user.globalUid);
    assert.equal(uids[0], uids[1]);
    assert.equal(uids[1], uids[2]);
    assert.equal(uids[0], 1);

    const idempotent = await env.siteApi('bilili', '/api/identity/link', {
      method: 'POST', body: { localUserId: 1, email: 'xiaolin@zhitou.test' },
    });
    assert.equal(idempotent.status, 200);
    assert.equal(idempotent.data.uid, 1);

    const conflict = await env.siteApi('bilili', '/api/identity/link', {
      method: 'POST', body: { localUserId: 1, email: 'someone-else@zhitou.test' },
    });
    assert.equal(conflict.status, 409);
    assert.equal(conflict.data.error.code, 'IDENTITY_CONFLICT');

    // 旧的阅读兴趣/收藏接口已彻底删除，不能作为隐藏旁路。
    assert.equal((await env.call('bilili', '/api/events', { method: 'POST', body: {} })).status, 404);
    assert.equal((await env.call('bilili', '/api/favorites/toggle', { method: 'POST', body: {} })).status, 404);
  });
});

test('商品浏览 → 科技数码贡献 → 下一次媒体决策为个性化并优先科技商品', async () => {
  await withEnv(async (env) => {
    const tbToken = await env.login('taobaobao', 'xiaobai');
    const view = await env.call('taobaobao', `/api/products/${TEST_PRODUCT_ID}/view`, {
      method: 'POST', token: tbToken, body: { eventId: 'event-count-0001' },
    });
    assert.equal(view.status, 200);
    assert.equal(view.data.counted, true);
    assert.equal(view.data.amount, 2);
    assert.equal(view.data.topicId, 'tech');

    const bililiToken = await env.login('bilili', 'xiaobai');
    const decision = await decide(env, 'bilili', bililiToken, {
      slotId: 'bilili_feed', contentId: 'bili_sports_1',
    });
    assert.equal(decision.status, 200);
    assert.equal(decision.data.filled, true);
    assert.equal(decision.data.personalized, true);
    assert.equal(decision.data.ad.topicId, 'tech');
    assert.equal(decision.data.ad.productId, TEST_PRODUCT_ID);
    assert.match(decision.data.reason, /淘宝宝/);
    assert.match(decision.data.reason, /科技数码/);
    assert.equal(decision.data.clickPath, `/api/ads/click/${decision.data.deliveryToken}`);
    assert.equal(decision.data.creative.campaignId > 0, true);
  });
});

test('浏览不粘锅后，媒体优先推送同类型（锅具）其他商品，同主题不同品类型靠后', async () => {
  await withEnv(async (env) => {
    const meta = await env.call('ads', '/api/meta');
    const pots = meta.data.products.filter((p) => p.category === '锅具');
    assert.ok(pots.length >= 4, '演示数据应包含一口不粘锅与多口锅具');
    assert.ok(pots.some((p) => p.productId === 'tb_p_012'));

    const tbToken = await env.login('taobaobao', 'xiaobai');
    const view = await env.call('taobaobao', '/api/products/tb_p_012/view', {
      method: 'POST', token: tbToken, body: { eventId: 'event-same-type-0001' },
    });
    assert.equal(view.status, 200);
    assert.equal(view.data.counted, true);
    assert.equal(view.data.topicId, 'food');
    assert.equal(view.data.category, '锅具');

    const interest = await env.call('taobaobao', '/api/me/interest', { token: tbToken });
    const potType = interest.data.categories.find((item) => item.id === '锅具');
    assert.ok(potType && potType.interest >= 0.1, '浏览一口锅后应形成「锅具」类型兴趣');
    assert.equal(interest.data.categories.some((item) => item.id === '咖啡器具'), false);

    const biliToken = await env.login('bilili', 'xiaobai');
    const decision = await decide(env, 'bilili', biliToken, {
      slotId: 'bilili_feed', contentId: 'bili_sports_1',
    });
    assert.equal(decision.status, 200);
    assert.equal(decision.data.personalized, true);
    assert.equal(decision.data.ad.productCategory, '锅具');
    assert.notEqual(decision.data.ad.productId, 'tb_p_012', '同类型其他锅具应能胜出，而不是只推不粘锅');
    assert.match(decision.data.reason, /同类型/);
    assert.match(decision.data.reason, /锅具/);
    assert.ok(decision.data.reasons.some((reason) => reason.includes('生活美食')), '主题兴趣理由仍保留');

    const admin = await env.adminLogin('admin');
    const preview = await env.call('ads', '/api/admin/preview', {
      method: 'POST', token: admin,
      body: { userId: 3, siteId: 'bilili', slotId: 'bilili_feed', contentId: 'bili_sports_1' },
    });
    assert.equal(preview.status, 200);
    const potCandidates = preview.data.candidates.filter((candidate) => candidate.category === '锅具');
    assert.ok(potCandidates.length >= 4);
    assert.ok(potCandidates.every((candidate) => candidate.score.categoryInterest > 0));
    const coffee = preview.data.candidates.find((candidate) => candidate.category === '咖啡器具');
    assert.ok(coffee, '同主题的咖啡器具仍是候选（同主题兜底）');
    assert.equal(coffee.score.categoryInterest, 0);
    assert.ok(preview.data.winner.score.total > coffee.score.total);
    assert.equal(preview.data.winner.category, '锅具');
  });
});

test('访客与未达兴趣门槛的用户走非个性化兜底：只看页面主题，不显示商品兴趣理由', async () => {
  await withEnv(async (env) => {
    const guestToken = await env.guest('bilili');
    const guestDecision = await decide(env, 'bilili', guestToken, {
      slotId: 'bilili_feed', contentId: 'bili_sports_1',
    });
    assert.equal(guestDecision.status, 200);
    assert.equal(guestDecision.data.filled, true);
    assert.equal(guestDecision.data.personalized, false);
    assert.equal(guestDecision.data.ad.topicId, 'sports');
    assert.doesNotMatch(guestDecision.data.reason, /浏览过|兴趣/);

    const token = await env.login('bilili', 'xiaobai');
    const fallback = await decide(env, 'bilili', token, {
      slotId: 'bilili_feed', contentId: 'bili_sports_1',
    });
    assert.equal(fallback.data.personalized, false);
    assert.equal(fallback.data.ad.topicId, 'sports');
    assert.equal(fallback.data.ad.personalized, false);
  });
});

test('商品事件幂等：同一 eventId 不重复计数；同用户/商品/业务日第二次不计分；可幂等返回', async () => {
  await withEnv(async (env) => {
    const token = await env.login('taobaobao', 'xiaobai');
    const first = await env.call('taobaobao', `/api/products/${TEST_PRODUCT_ID}/view`, {
      method: 'POST', token, body: { eventId: 'event-dup-0001' },
    });
    assert.equal(first.data.counted, true);
    const repeat = await env.call('taobaobao', `/api/products/${TEST_PRODUCT_ID}/view`, {
      method: 'POST', token, body: { eventId: 'event-dup-0001' },
    });
    assert.equal(repeat.status, 200);
    assert.equal(repeat.data.duplicate, true);
    assert.equal(repeat.data.amount, 2);
    assert.equal(repeat.data.topicId, 'tech');

    const nextEvent = await env.call('taobaobao', `/api/products/${TEST_PRODUCT_ID}/view`, {
      method: 'POST', token, body: { eventId: 'event-dup-0002' },
    });
    assert.equal(nextEvent.data.counted, false);
    assert.equal(nextEvent.data.amount, 0);
    assert.equal(nextEvent.data.reason, 'DUPLICATE_VIEW_TODAY');
    assert.equal(env.adsDb.prepare('SELECT COUNT(*) AS c FROM interest_contributions WHERE uid = 3').get().c, 1);
    assert.equal(env.adsDb.prepare('SELECT COUNT(*) AS c FROM product_view_events WHERE uid = 3').get().c, 2);

    const conflict = await env.siteApi('taobaobao', '/api/product-events', {
      method: 'POST',
      body: { localUserId: 2, eventId: 'event-dup-0001', productId: TEST_PRODUCT_ID, action: 'view', consentVersion: 1 },
    });
    assert.equal(conflict.status, 409, '事件编号已被其他用户占用');
    assert.equal(conflict.data.error.code, 'EVENT_ID_CONFLICT');
  });
});

test('媒体阅读不增加广告兴趣；事件只有 action=view 且主题来自 product_ref', async () => {
  await withEnv(async (env) => {
    const biliToken = await env.login('bilili', 'xiaobai');
    const before = await env.call('bilili', '/api/me/interest', { token: biliToken });
    assert.equal(before.status, 200);
    const beforeRaw = before.data.totalRaw;
    // 阅读/播放内容只发生在媒体站本地，不会调用任何广告兴趣接口。
    const detail = await env.call('bilili', '/api/content/bili_tech_1', { token: biliToken });
    assert.equal(detail.status, 200);
    const after = await env.call('bilili', '/api/me/interest', { token: biliToken });
    assert.equal(after.data.totalRaw, beforeRaw);
    assert.equal(after.data.contributions.length, 0);

    const badAction = await env.siteApi('taobaobao', '/api/product-events', {
      method: 'POST',
      body: { localUserId: 3, eventId: 'event-action-0001', productId: TEST_PRODUCT_ID, action: 'read', consentVersion: 1 },
    });
    assert.equal(badAction.status, 400);
    assert.equal(badAction.data.error.code, 'UNSUPPORTED_ACTION');

    // 客户端声称的 topicId 不被信任：product_ref 才是主题来源。
    const view = await env.siteApi('taobaobao', '/api/product-events', {
      method: 'POST',
      body: { localUserId: 3, eventId: 'event-topic-0001', productId: TEST_PRODUCT_ID, action: 'view', topicId: 'finance', consentVersion: 1 },
    });
    assert.equal(view.status, 200);
    assert.equal(view.data.topicId, 'tech');
    assert.equal(env.adsDb.prepare("SELECT COUNT(*) AS c FROM interest_contributions WHERE topic_id = 'finance'").get().c, 0);
  });
});

test('关闭个性化后不计新浏览且只按页面主题；重新开启恢复；清除历史递增版本并拒绝旧事件', async () => {
  await withEnv(async (env) => {
    const tbToken = await env.login('taobaobao', 'xiaobai');
    const biliToken = await env.login('bilili', 'xiaobai');

    const off = await env.call('bilili', '/api/me/personalization', {
      method: 'PUT', token: biliToken, body: { enabled: false },
    });
    assert.equal(off.status, 200);
    assert.equal(off.data.enabled, false);
    const viewOff = await env.call('taobaobao', `/api/products/${TEST_PRODUCT_ID}/view`, {
      method: 'POST', token: tbToken, body: { eventId: 'event-off-0001' },
    });
    assert.equal(viewOff.data.counted, false);
    assert.equal(viewOff.data.reason, 'PERSONALIZATION_OFF');
    const pageOnly = await decide(env, 'bilili', biliToken, { slotId: 'bilili_feed', contentId: 'bili_sports_1' });
    assert.equal(pageOnly.data.personalized, false);
    assert.equal(pageOnly.data.ad.topicId, 'sports');

    const on = await env.call('bilili', '/api/me/personalization', {
      method: 'PUT', token: biliToken, body: { enabled: true },
    });
    assert.equal(on.data.enabled, true);
    const viewOn = await env.call('taobaobao', `/api/products/${TEST_PRODUCT_ID}/view`, {
      method: 'POST', token: tbToken, body: { eventId: 'event-on-0001' },
    });
    assert.equal(viewOn.data.counted, true);

    const cleared = await env.call('bilili', '/api/me/personalization', {
      method: 'PUT', token: biliToken, body: { clearHistory: true },
    });
    assert.equal(cleared.status, 200);
    assert.equal(cleared.data.consentVersion, 2);
    assert.equal(cleared.data.cleared, true);
    assert.equal(env.adsDb.prepare('SELECT COUNT(*) AS c FROM interest_contributions WHERE uid = 3').get().c, 0);

    const stale = await env.siteApi('taobaobao', '/api/product-events', {
      method: 'POST',
      body: { localUserId: 3, eventId: 'event-stale-0001', productId: TEST_PRODUCT_ID, action: 'view', consentVersion: 1 },
    });
    assert.equal(stale.status, 409);
    assert.equal(stale.data.error.code, 'STALE_CONSENT_VERSION');
    const afterClear = await decide(env, 'bilili', biliToken, { slotId: 'bilili_feed', contentId: 'bili_sports_1' });
    assert.equal(afterClear.data.personalized, false);
  });
});

test('管理员兴趣档案：人工权重、重置、清除历史均立即改变排序并留下审计记录', async () => {
  await withEnv(async (env) => {
    const tbToken = await env.login('taobaobao', 'xiaobai');
    await env.call('taobaobao', `/api/products/${TEST_PRODUCT_ID}/view`, {
      method: 'POST', token: tbToken, body: { eventId: 'event-admin-0001' },
    });
    const admin = await env.adminLogin('admin');
    const list = await env.call('ads', '/api/admin/interest-profiles', { token: admin });
    assert.equal(list.status, 200);
    assert.ok(list.data.profiles.some((p) => p.uid === 3));
    const detail = await env.call('ads', '/api/admin/interest-profiles/3', { token: admin });
    const tech = detail.data.topics.find((t) => t.id === 'tech');
    assert.equal(tech.contributionCount, 1);
    assert.ok(tech.interest > 0.1);
    assert.match(detail.data.displayName, /^读者 #3$/);

    const set = await env.call('ads', '/api/admin/interest-profiles/3/topics/travel', {
      token: admin, method: 'PUT', body: { manualWeight: 20, note: '人工提升旅行主题用于验收' },
    });
    assert.equal(set.status, 200);
    const travel = set.data.topics.find((t) => t.id === 'travel');
    assert.equal(travel.manualWeight, 20);
    assert.ok(travel.interest > tech.interest);
    assert.equal(set.data.adminLogs[0].action, 'SET_MANUAL_WEIGHT');
    assert.equal(set.data.adminLogs[0].actorName, '知投管理员');
    assert.equal(set.data.adminLogs[0].beforeWeight, 0);
    assert.equal(set.data.adminLogs[0].afterWeight, 20);
    assert.match(set.data.adminLogs[0].note, /人工提升旅行/);

    const biliToken = await env.login('bilili', 'xiaobai');
    const boosted = await decide(env, 'bilili', biliToken, { slotId: 'bilili_feed', contentId: 'bili_sports_1' });
    assert.equal(boosted.data.personalized, true);
    assert.equal(boosted.data.ad.topicId, 'travel');

    const reset = await env.call('ads', '/api/admin/interest-profiles/3/topics/travel', {
      token: admin, method: 'DELETE', body: { note: '验收后重置' },
    });
    assert.equal(reset.status, 200);
    assert.equal(reset.data.topics.find((t) => t.id === 'travel').manualWeight, 0);
    assert.equal(reset.data.adminLogs[0].action, 'RESET_MANUAL_WEIGHT');
    const afterReset = await decide(env, 'bilili', biliToken, { slotId: 'bilili_feed', contentId: 'bili_sports_1' });
    assert.equal(afterReset.data.personalized, true);
    assert.equal(afterReset.data.ad.topicId, 'tech');

    const cleared = await env.call('ads', '/api/admin/interest-profiles/3/clear-history', {
      token: admin, method: 'POST', body: { note: '验收清除' },
    });
    assert.equal(cleared.status, 200);
    assert.equal(cleared.data.consentVersion, 2);
    assert.equal(cleared.data.contributions.length, 0);
    assert.equal(cleared.data.adminLogs[0].action, 'CLEAR_HISTORY');
    const afterClear = await decide(env, 'bilili', biliToken, { slotId: 'bilili_feed', contentId: 'bili_sports_1' });
    assert.equal(afterClear.data.personalized, false);
  });
});

test('商家商品管理与同步：新增商品、快照进入 ads、上下架可同步', async () => {
  await withEnv(async (env) => {
    const merchant = await env.loginMerchant();
    const options = await env.call('taobaobao', '/api/merchant/options', { token: merchant });
    assert.equal(options.status, 200);
    assert.ok(options.data.slots.length >= 4);

    const created = await env.call('taobaobao', '/api/merchant/products', {
      method: 'POST', token: merchant,
      body: {
        name: '验收测试商品', category: '测试分类', topicId: 'culture',
        description: '用于验证淘宝宝商品快照同步。', priceCents: 12345, imageUrl: '', status: 'active',
      },
    });
    assert.equal(created.status, 200);
    assert.equal(created.data.synced, true);
    const productId = created.data.product.productId;
    assert.match(productId, /^tb_/);
    const ref = env.adsDb.prepare('SELECT * FROM product_ref WHERE product_id = ?').get(productId);
    assert.equal(ref.status, 'active');
    assert.equal(ref.topic_id, 'culture');
    assert.match(ref.landing_url, new RegExp(`/products/${productId}$`));

    const off = await env.call('taobaobao', `/api/merchant/products/${productId}/status`, {
      method: 'POST', token: merchant, body: { status: 'inactive' },
    });
    assert.equal(off.status, 200);
    assert.equal(off.data.product.status, 'inactive');
    assert.equal(env.adsDb.prepare('SELECT status FROM product_ref WHERE product_id = ?').get(productId).status, 'inactive');

    const rejected = await env.call('taobaobao', '/api/merchant/campaigns', {
      method: 'POST', token: merchant,
      body: {
        name: '下架商品测试计划', productId,
        startAt: '2026-12-16', endAt: '2026-12-30', totalBudgetCents: 10000,
        frequencyPerDay: 3, priority: 0.5,
        creatives: [{ slotId: 'bilili_feed', title: '测试标题', body: '测试正文', ctaText: '去看看' }],
      },
    });
    assert.equal(rejected.status, 400, '已下架商品不能创建广告计划');
    assert.equal(rejected.data.error.code, 'PRODUCT_INACTIVE');
  });
});

test('商家推广商品 → 草稿 → 待审核 → 管理员通过 → 进入决策；修改已通过计划需重审', async () => {
  await withEnv(async (env) => {
    const merchant = await env.loginMerchant();
    const created = await env.call('taobaobao', '/api/merchant/products', {
      method: 'POST', token: merchant,
      body: {
        name: '文化手账联名款', category: '文创文具', topicId: 'culture',
        description: '用于验证商品广告生命周期的文创商品。', priceCents: 12900, imageUrl: '', status: 'active',
      },
    });
    const productId = created.data.product.productId;
    const body = {
      name: '文化手账联名款 · 商品推广', productId,
      startAt: '2026-12-16', endAt: '2026-12-30', totalBudgetCents: 500000,
      frequencyPerDay: 3, priority: 1,
      creatives: ['bilili_feed', 'bilili_video', 'weibobo_feed', 'weibobo_post'].map((slotId) => ({
        slotId, title: '文化手账联名款', body: '把读过的书和走过的路留在纸上。', ctaText: '去淘宝宝看看', imageUrl: '',
      })),
    };
    const adsCampaignsBefore = env.adsDb.prepare('SELECT COUNT(*) AS c FROM campaigns').get().c;
    const draft = await env.call('taobaobao', '/api/merchant/campaigns', { method: 'POST', token: merchant, body });
    assert.equal(draft.status, 200);
    assert.equal(draft.data.reviewStatus, 'DRAFT');
    assert.equal(draft.data.platformCampaignId, null, '电商草稿尚未推送广告平台');
    assert.equal(env.adsDb.prepare('SELECT COUNT(*) AS c FROM campaigns').get().c, adsCampaignsBefore,
      '在淘宝宝保存草稿不应创建广告平台计划');
    assert.equal(draft.data.productId, productId);
    assert.equal(draft.data.topicId, 'culture');
    assert.equal(draft.data.creatives.length, 4);
    for (const creative of draft.data.creatives) {
      assert.match(creative.landingUrl, new RegExp(`/products/${productId}$`));
    }

    const submitted = await env.call('taobaobao', `/api/merchant/campaigns/${draft.data.id}/submit`, {
      method: 'POST', token: merchant, body: {},
    });
    assert.equal(submitted.status, 200);
    assert.equal(submitted.data.reviewStatus, 'PENDING_REVIEW');
    assert.equal(submitted.data.id, draft.data.id, '商家侧始终使用淘宝宝广告单编号');
    const platformId = submitted.data.platformCampaignId;
    assert.ok(platformId > 0, '统一推送成功后应回写广告平台计划编号');
    const platformRow = env.adsDb.prepare('SELECT * FROM campaigns WHERE id = ?').get(platformId);
    assert.equal(platformRow.review_status, 'PENDING_REVIEW');
    assert.equal(platformRow.source_ref, `taobaobao-merchant-campaign-${draft.data.id}`);

    const admin = await env.adminLogin('admin');
    const previewBefore = await env.call('ads', '/api/admin/preview', {
      method: 'POST', token: admin, body: { userId: 3, siteId: 'bilili', slotId: 'bilili_feed', contentId: 'bili_culture_1' },
    });
    assert.equal(previewBefore.status, 200);
    const pendingCandidate = previewBefore.data.candidates.find((c) => c.campaignId === platformId);
    assert.ok(pendingCandidate);
    assert.equal(pendingCandidate.eligible, false);
    assert.ok(pendingCandidate.blockingReasons.some((r) => r.includes('待审核')));

    const approved = await env.call('ads', `/api/campaigns/${platformId}/review`, {
      method: 'POST', token: admin, body: { decision: 'APPROVE', note: '验收通过' },
    });
    assert.equal(approved.status, 200);
    assert.equal(approved.data.reviewStatus, 'APPROVED');
    const localApproved = env.sites.taobaobao.db
      .prepare('SELECT review_status, platform_review_revision FROM merchant_campaigns WHERE id = ?')
      .get(draft.data.id);
    assert.equal(localApproved.review_status, 'APPROVED', '平台审核结果应自动回调淘宝宝电商系统');
    assert.equal(localApproved.platform_review_revision, approved.data.reviewRevision);

    const previewAfter = await env.call('ads', '/api/admin/preview', {
      method: 'POST', token: admin, body: { userId: 3, siteId: 'bilili', slotId: 'bilili_feed', contentId: 'bili_culture_1' },
    });
    assert.equal(previewAfter.data.winner.campaignId, platformId);
    assert.equal(previewAfter.data.personalizedMode, false);
    assert.equal(previewAfter.data.winner.topicId, 'culture');

    const edited = await env.call('taobaobao', `/api/merchant/campaigns/${draft.data.id}`, {
      method: 'PUT', token: merchant, body: { ...body, name: '文化手账联名款 · 重审' },
    });
    assert.equal(edited.status, 200);
    assert.equal(edited.data.reviewStatus, 'PENDING_REVIEW', '修改已通过计划自动重新送审');
    assert.equal(edited.data.platformCampaignId, platformId);
    assert.equal(edited.data.approvedAt, null);

    const missingReason = await env.call('ads', `/api/campaigns/${platformId}/review`, {
      method: 'POST', token: admin, body: { decision: 'REJECT' },
    });
    assert.equal(missingReason.status, 400, '驳回必须填写原因');
    const rejected = await env.call('ads', `/api/campaigns/${platformId}/review`, {
      method: 'POST', token: admin, body: { decision: 'REJECT', note: '素材文案需补充规格信息' },
    });
    assert.equal(rejected.status, 200);
    assert.equal(rejected.data.reviewStatus, 'REJECTED');
    assert.equal(rejected.data.rejectionNote, '素材文案需补充规格信息');
    assert.equal(
      env.sites.taobaobao.db.prepare('SELECT review_status FROM merchant_campaigns WHERE id = ?').get(draft.data.id).review_status,
      'REJECTED',
      '驳回结果应回传淘宝宝电商系统',
    );
    const revised = await env.call('taobaobao', `/api/merchant/campaigns/${draft.data.id}`, {
      method: 'PUT', token: merchant, body: { ...body, name: '文化手账联名款 · 驳回后修改' },
    });
    assert.equal(revised.status, 200);
    assert.equal(revised.data.reviewStatus, 'DRAFT', '驳回后修改应回到电商本地草稿');
    const afterLocalEdit = await env.call('taobaobao', '/api/merchant/campaigns', { token: merchant });
    assert.equal(
      afterLocalEdit.data.items.find((item) => item.id === draft.data.id).reviewStatus,
      'DRAFT',
      '列表刷新不得用平台的旧驳回快照覆盖尚未推送的本地修改',
    );
    const resubmitted = await env.call('taobaobao', `/api/merchant/campaigns/${draft.data.id}/submit`, {
      method: 'POST', token: merchant, body: {},
    });
    assert.equal(resubmitted.status, 200);
    assert.equal(resubmitted.data.reviewStatus, 'PENDING_REVIEW', '驳回后修改可重新提交');
  });
});

test('审核回调幂等且防乱序；淘宝宝暂时不可达时出站队列会重试', async () => {
  await withEnv(async (env) => {
    const merchant = await env.loginMerchant();
    const admin = await env.adminLogin('admin');
    const body = {
      name: '审核回调可靠性测试', productId: TEST_PRODUCT_ID,
      startAt: '2026-12-16', endAt: '2026-12-30', totalBudgetCents: 100000,
      frequencyPerDay: 3, priority: 0.5,
      creatives: [{ slotId: 'bilili_feed', title: '回调测试素材', body: '用于验证审核结果异步回调与重试。', ctaText: '去看看' }],
    };
    const makePending = async (name) => {
      const draft = await env.call('taobaobao', '/api/merchant/campaigns', {
        method: 'POST', token: merchant, body: { ...body, name },
      });
      assert.equal(draft.status, 200);
      const submitted = await env.call('taobaobao', `/api/merchant/campaigns/${draft.data.id}/submit`, {
        method: 'POST', token: merchant, body: {},
      });
      assert.equal(submitted.status, 200);
      return { localId: draft.data.id, platformId: submitted.data.platformCampaignId };
    };

    const first = await makePending('审核回调可靠性测试 · 幂等');
    const pendingPlatform = await env.call('ads', `/api/campaigns/${first.platformId}`, { token: admin });
    assert.equal(pendingPlatform.data.reviewStatus, 'PENDING_REVIEW');
    const approved = await env.call('ads', `/api/campaigns/${first.platformId}/review`, {
      method: 'POST', token: admin, body: { decision: 'APPROVE', note: '回调验收通过' },
    });
    assert.equal(approved.status, 200);
    const callbackHeaders = {
      'X-Review-Callback-Key': env.sites.taobaobao.config.reviewCallbackSecret,
    };
    const duplicate = await env.call('taobaobao', '/api/internal/ad-review-events', {
      method: 'POST', headers: callbackHeaders, body: { eventId: 'duplicate-callback', campaign: approved.data },
    });
    assert.equal(duplicate.status, 200);
    assert.equal(duplicate.data.applied, true, '重复的同一审核版本回调必须幂等');
    const stale = await env.call('taobaobao', '/api/internal/ad-review-events', {
      method: 'POST', headers: callbackHeaders, body: { eventId: 'stale-callback', campaign: pendingPlatform.data },
    });
    assert.equal(stale.status, 200);
    assert.equal(stale.data.applied, false);
    assert.equal(stale.data.reason, 'STALE_REVIEW_EVENT', '旧审核版本不得覆盖已通过状态');

    const second = await makePending('审核回调可靠性测试 · 重试');
    const originalBaseUrl = env.adsDb.prepare("SELECT base_url FROM members WHERE id = 'taobaobao'").get().base_url;
    env.adsDb.prepare("UPDATE members SET base_url = 'http://127.0.0.1:1' WHERE id = 'taobaobao'").run();
    const reviewed = await env.call('ads', `/api/campaigns/${second.platformId}/review`, {
      method: 'POST', token: admin, body: { decision: 'APPROVE', note: '重试验收通过' },
    });
    assert.equal(reviewed.status, 200, '回调地址不可达不应回滚平台审核结果');
    const callbackRow = env.adsDb
      .prepare('SELECT status, attempts FROM campaign_review_callbacks WHERE campaign_id = ? ORDER BY id DESC LIMIT 1')
      .get(second.platformId);
    assert.equal(callbackRow.status, 'FAILED');
    assert.ok(callbackRow.attempts >= 1);
    assert.equal(
      env.sites.taobaobao.db.prepare('SELECT review_status FROM merchant_campaigns WHERE id = ?').get(second.localId).review_status,
      'PENDING_REVIEW',
      '回调失败时淘宝宝保留最近已知状态，不会错误显示为已通过',
    );

    env.adsDb.prepare("UPDATE members SET base_url = ? WHERE id = 'taobaobao'").run(originalBaseUrl);
    env.advanceMs(6000);
    const retried = await env.adsServices.reviewNotifications.deliverPending({ campaignId: second.platformId });
    assert.equal(retried.delivered, 1);
    assert.equal(retried.failed, 0);
    assert.equal(
      env.sites.taobaobao.db.prepare('SELECT review_status FROM merchant_campaigns WHERE id = ?').get(second.localId).review_status,
      'APPROVED',
      '回调地址恢复后，出站队列重试应完成状态回传',
    );
    assert.equal(
      env.adsDb.prepare('SELECT status FROM campaign_review_callbacks WHERE campaign_id = ? ORDER BY id DESC LIMIT 1').get(second.platformId).status,
      'DELIVERED',
    );
  });
});

test('停掉 bilili BFF 不影响 ads、淘宝宝与微博博；其余站点独立工作', async () => {
  const env = await createTestEnvironment();
  try {
    await new Promise((resolve) => {
      env.sites.bilili.server.close(resolve);
      env.sites.bilili.server.closeAllConnections?.();
    });
    const products = await env.call('taobaobao', '/api/products');
    assert.equal(products.status, 200);
    assert.ok(products.data.products.length >= 12);
    const meta = await env.call('ads', '/api/meta');
    assert.equal(meta.status, 200);
    const guest = await env.guest('weibobo');
    const decision = await decide(env, 'weibobo', guest, {
      slotId: 'weibobo_feed', contentId: 'wb_tech_1',
    });
    assert.equal(decision.status, 200);
    assert.equal(decision.data.filled, true);
    const admin = await env.adminLogin('admin');
    assert.equal((await env.call('ads', '/api/reports', { token: admin })).status, 200);
  } finally {
    await env.close();
  }
});

test('电商统一入口校验：草稿本地保存、无效内容不得进入平台、主题/落地页由商品推导', async () => {
  await withEnv(async (env) => {
    const merchant = await env.loginMerchant();
    const base = {
      name: '校验测试', productId: TEST_PRODUCT_ID,
      startAt: '2026-12-16', endAt: '2026-12-30', totalBudgetCents: 10000,
      frequencyPerDay: 3, priority: 0.5,
      creatives: [{ slotId: 'bilili_feed', title: '测试标题', body: '测试正文', ctaText: '去看看' }],
    };
    const noProduct = await env.call('taobaobao', '/api/merchant/campaigns', {
      method: 'POST', token: merchant, body: { ...base, productId: '' },
    });
    assert.equal(noProduct.status, 400);

    const badLanding = await env.call('taobaobao', '/api/merchant/campaigns', {
      method: 'POST', token: merchant,
      body: { ...base, creatives: [{ ...base.creatives[0], landingUrl: 'https://evil.example/x' }] },
    });
    assert.equal(badLanding.status, 400);
    assert.equal(badLanding.data.error.code, 'INVALID_LANDING_URL');

    const badBudget = await env.call('taobaobao', '/api/merchant/campaigns', {
      method: 'POST', token: merchant, body: { ...base, totalBudgetCents: 21 },
    });
    assert.equal(badBudget.status, 400);
    assert.equal(badBudget.data.error.code, 'BUDGET_TOO_LOW');

    const badSlotDraft = await env.call('taobaobao', '/api/merchant/campaigns', {
      method: 'POST', token: merchant,
      body: { ...base, creatives: [{ ...base.creatives[0], slotId: 'not_exist_slot' }] },
    });
    assert.equal(badSlotDraft.status, 200, '草稿只保存在电商本地，最终广告位由平台推送校验');
    const badSlot = await env.call('taobaobao', `/api/merchant/campaigns/${badSlotDraft.data.id}/submit`, {
      method: 'POST', token: merchant, body: {},
    });
    assert.equal(badSlot.status, 400);
    assert.equal(badSlot.data.error.code, 'INVALID_SLOT');
    const failedRow = env.sites.taobaobao.db
      .prepare('SELECT review_status, platform_campaign_id FROM merchant_campaigns WHERE id = ?')
      .get(badSlotDraft.data.id);
    assert.equal(failedRow.review_status, 'DRAFT');
    assert.equal(failedRow.platform_campaign_id, null);
    assert.equal(env.adsDb.prepare('SELECT COUNT(*) AS c FROM campaigns WHERE source_ref = ?')
      .get(`taobaobao-merchant-campaign-${badSlotDraft.data.id}`).c, 0);

    const unrelatedTopic = await env.call('taobaobao', '/api/merchant/campaigns', {
      method: 'POST', token: merchant, body: { ...base, topicId: 'finance' },
    });
    assert.equal(unrelatedTopic.status, 400, '无关主题必须被服务端拒绝');
    assert.equal(unrelatedTopic.data.error.code, 'TOPIC_MISMATCH');

    const goodDraft = await env.call('taobaobao', '/api/merchant/campaigns', {
      method: 'POST', token: merchant, body: base,
    });
    assert.equal(goodDraft.status, 200);
    assert.equal(goodDraft.data.platformCampaignId, null);
    const good = await env.call('taobaobao', `/api/merchant/campaigns/${goodDraft.data.id}/submit`, {
      method: 'POST', token: merchant, body: {},
    });
    assert.equal(good.status, 200);
    assert.equal(good.data.topicId, 'tech', '主题来自绑定商品');
    const platformCampaign = await env.call('ads', `/api/campaigns/${good.data.platformCampaignId}`, {
      token: await env.adminLogin('admin'),
    });
    assert.equal(platformCampaign.data.memberId, 'taobaobao');
    assert.equal(platformCampaign.data.topicId, 'tech');
    assert.match(platformCampaign.data.landingUrl, /\/products\/tb_p_003$/);
  });
});

test('曝光 + 首次有效点击双计费、账本唯一、重复点击幂等、报表与对账一致', async () => {
  await withEnv(async (env) => {
    const tbToken = await env.login('taobaobao', 'xiaobai');
    await env.call('taobaobao', `/api/products/${TEST_PRODUCT_ID}/view`, {
      method: 'POST', token: tbToken, body: { eventId: 'event-billing-0001' },
    });
    const biliToken = await env.login('bilili', 'xiaobai');
    const decision = await decide(env, 'bilili', biliToken, { slotId: 'bilili_feed', contentId: 'bili_sports_1' });
    assert.equal(decision.data.filled, true);
    const campaignId = decision.data.creative.campaignId;
    const token = decision.data.deliveryToken;
    let campaign = env.adsDb.prepare('SELECT * FROM campaigns WHERE id = ?').get(campaignId);
    assert.equal(campaign.impression_reserved_cents, 2);
    assert.equal(campaign.click_reserved_cents, 20);
    assert.equal(campaign.spent_cents, 0);

    // 未曝光先点击：拒绝且不产生点击账本。
    const earlyClick = await env.call('bilili', '/api/ads/clicks', {
      method: 'POST', token: biliToken, body: { deliveryToken: token },
    });
    assert.equal(earlyClick.status, 409);
    assert.equal(earlyClick.data.error.code, 'NOT_IMPRESSED');

    const impression = await env.call('bilili', '/api/ads/impressions', {
      method: 'POST', token: biliToken, body: { deliveryToken: token },
    });
    assert.equal(impression.status, 200);
    assert.equal(impression.data.status, 'IMPRESSED');
    assert.equal(impression.data.chargedCents, 2);
    campaign = env.adsDb.prepare('SELECT * FROM campaigns WHERE id = ?').get(campaignId);
    assert.equal(campaign.spent_cents, 2);
    assert.equal(campaign.impression_reserved_cents, 0);
    assert.equal(campaign.click_reserved_cents, 20);
    const ledgerAfterImpression = env.adsDb
      .prepare('SELECT kind, amount_cents FROM billing_ledger WHERE delivery_id = ? ORDER BY id')
      .all(env.adsDb.prepare('SELECT id FROM ad_deliveries WHERE delivery_token = ?').get(token).id);
    assert.deepEqual(ledgerAfterImpression.map((row) => ({ ...row })), [{ kind: 'impression', amount_cents: 2 }]);

    const firstClick = await env.rawCall(env.sites.bilili.base, decision.data.clickPath, { token: biliToken });
    assert.equal(firstClick.status, 302);
    assert.match(firstClick.headers.get('location'), /\/products\/tb_p_003$/);
    campaign = env.adsDb.prepare('SELECT * FROM campaigns WHERE id = ?').get(campaignId);
    assert.equal(campaign.spent_cents, 22);
    assert.equal(campaign.click_reserved_cents, 0);
    const duplicateClick = await env.call('bilili', '/api/ads/clicks', {
      method: 'POST', token: biliToken, body: { deliveryToken: token },
    });
    assert.equal(duplicateClick.status, 200);
    assert.equal(duplicateClick.data.duplicate, true);
    assert.equal(duplicateClick.data.chargedCents, 0);
    assert.match(duplicateClick.data.landingUrl, /\/products\/tb_p_003$/);

    const ledgerRows = env.adsDb
      .prepare('SELECT kind, unit_price_cents, amount_cents FROM billing_ledger ORDER BY id')
      .all();
    assert.deepEqual(ledgerRows.map((row) => ({ ...row })), [
      { kind: 'impression', unit_price_cents: 2, amount_cents: 2 },
      { kind: 'click', unit_price_cents: 20, amount_cents: 20 },
    ]);

    const admin = await env.adminLogin('admin');
    const rec = await env.call('ads', '/api/admin/reconcile', { token: admin });
    assert.equal(rec.status, 200);
    assert.equal(rec.data.consistent, true);
    assert.equal(rec.data.issues.length, 0);
    assert.equal(rec.data.totals.ledgerCents, 22);
    assert.equal(rec.data.totals.impressionLedgerCents, 2);
    assert.equal(rec.data.totals.clickLedgerCents, 20);
    assert.equal(rec.data.totals.clickReservedCents, 0);
    const report = await env.call('ads', '/api/reports?groupBy=site', { token: admin });
    assert.equal(report.data.totals.impressions, 1);
    assert.equal(report.data.totals.clicks, 1);
    assert.equal(report.data.totals.impressionSpendCents, 2);
    assert.equal(report.data.totals.clickSpendCents, 20);
    assert.equal(report.data.totals.spendCents, 22);
    assert.equal(report.data.totals.mediaShareCents, 15, 'floor(22×70%)=15');
    assert.equal(report.data.ledgerCheck.consistent, true);
  });
});

test('未确认曝光与未点击归因都会释放对应预占；之后确认/点击被拒绝', async () => {
  await withEnv(async (env) => {
    const token = await env.login('bilili', 'xiaobai');
    const first = await decide(env, 'bilili', token, { slotId: 'bilili_feed', contentId: 'bili_sports_1' });
    const token1 = first.data.deliveryToken;
    const delivery1 = env.adsDb.prepare('SELECT * FROM ad_deliveries WHERE delivery_token = ?').get(token1);
    const c1 = env.adsDb.prepare('SELECT * FROM campaigns WHERE id = ?').get(delivery1.campaign_id);
    assert.equal(c1.impression_reserved_cents, 2);
    assert.equal(c1.click_reserved_cents, 20);
    env.advanceMs(121_000);
    const released = env.adsServices.ads.releaseExpired(env.clock.value);
    assert.ok(released.released >= 1);
    const after = env.adsDb.prepare('SELECT * FROM campaigns WHERE id = ?').get(delivery1.campaign_id);
    assert.equal(after.impression_reserved_cents, 0);
    assert.equal(after.click_reserved_cents, 0);
    assert.equal(after.spent_cents, 0);
    assert.equal(env.adsDb.prepare('SELECT status FROM ad_deliveries WHERE id = ?').get(delivery1.id).status, 'RELEASED');
    const late = await env.call('bilili', '/api/ads/impressions', {
      method: 'POST', token, body: { deliveryToken: token1 },
    });
    assert.equal(late.status, 409);
    assert.equal(late.data.error.code, 'DELIVERY_EXPIRED');

    const second = await decide(env, 'bilili', token, { slotId: 'bilili_feed', contentId: 'bili_sports_1' });
    const token2 = second.data.deliveryToken;
    const delivery2 = env.adsDb.prepare('SELECT * FROM ad_deliveries WHERE delivery_token = ?').get(token2);
    const imp = await env.call('bilili', '/api/ads/impressions', {
      method: 'POST', token, body: { deliveryToken: token2 },
    });
    assert.equal(imp.status, 200);
    env.advanceMs(1801_000);
    const released2 = env.adsServices.ads.releaseExpired(env.clock.value);
    assert.ok(released2.clickReservesReleased >= 1);
    const c2 = env.adsDb.prepare('SELECT * FROM campaigns WHERE id = ?').get(delivery2.campaign_id);
    assert.equal(c2.spent_cents, 2);
    assert.equal(c2.click_reserved_cents, 0);
    const lateClick = await env.call('bilili', '/api/ads/clicks', {
      method: 'POST', token, body: { deliveryToken: token2 },
    });
    assert.equal(lateClick.status, 410);
    assert.equal(lateClick.data.error.code, 'AD_EXPIRED');
    const rec = await env.call('ads', '/api/admin/reconcile', { token: await env.adminLogin('admin') });
    assert.equal(rec.data.consistent, true);
  });
});

test('后台角色权限：电商会员账号只读、广告位提供者仅本媒体、管理员全局且不得直接创建广告', async () => {
  await withEnv(async (env) => {
    const admin = await env.adminLogin('admin');
    const advertiser = await env.adminLogin('advertiser');
    const pubBili = await env.adminLogin('publisher_bilili');
    const pubWb = await env.adminLogin('publisher_weibobo');

    const adminReports = await env.call('ads', '/api/reports?groupBy=site', { token: admin });
    assert.equal(adminReports.status, 200);
    const advertiserReports = await env.call('ads', '/api/reports?groupBy=site', { token: advertiser });
    assert.equal(advertiserReports.status, 200);
    for (const row of advertiserReports.data.rows) assert.equal(row.siteId, 'taobaobao');
    const advertiserOther = await env.call('ads', '/api/reports?siteId=bilili', { token: advertiser });
    assert.equal(advertiserOther.status, 403);

    const bililiReports = await env.call('ads', '/api/reports?groupBy=site', { token: pubBili });
    assert.equal(bililiReports.status, 200);
    for (const row of bililiReports.data.rows) assert.equal(row.siteId, 'bilili');
    assert.equal((await env.call('ads', '/api/reports?siteId=weibobo', { token: pubBili })).status, 403);
    assert.equal((await env.call('ads', '/api/reports?siteId=bilili', { token: pubWb })).status, 403);

    const campaigns = await env.call('ads', '/api/campaigns', { token: advertiser });
    assert.equal(campaigns.status, 200);
    assert.ok(campaigns.data.items.every((item) => item.memberId === 'taobaobao'));
    assert.ok(campaigns.data.items.every((item) =>
      !item.permissions.canEdit && !item.permissions.canSubmit && !item.permissions.canPause));
    const directDraft = await env.call('ads', '/api/campaigns', {
      method: 'POST', token: advertiser, body: {},
    });
    assert.equal(directDraft.status, 403, '广告平台电商会员账号不得绕过淘宝宝直接创建广告');
    assert.equal(directDraft.data.error.code, 'FORBIDDEN');
    assert.equal((await env.call('ads', '/api/campaigns/1', {
      method: 'PUT', token: advertiser, body: {},
    })).status, 403);
    assert.equal((await env.call('ads', '/api/campaigns/1/submit', {
      method: 'POST', token: advertiser, body: {},
    })).status, 403);
    assert.equal((await env.call('ads', '/api/campaigns/1/pause', {
      method: 'POST', token: advertiser, body: {},
    })).status, 403);
    assert.equal((await env.call('ads', '/api/campaigns', {
      method: 'POST', token: admin, body: {},
    })).status, 403, '平台管理员同样不是广告提交入口');
    assert.equal((await env.call('ads', '/api/admin/interest-profiles', { token: advertiser })).status, 403);
    assert.equal((await env.call('ads', '/api/admin/members', { token: pubBili })).status, 403);
    assert.equal((await env.call('ads', '/api/campaigns/1/review', {
      method: 'POST', token: advertiser, body: { decision: 'APPROVE' },
    })).status, 403);
    // 广告位提供者只能看到本媒体的广告位。
    const slots = await env.call('ads', '/api/admin/slots', { token: pubBili });
    assert.equal(slots.status, 200);
    assert.ok(slots.data.slots.length > 0);
    assert.ok(slots.data.slots.every((slot) => slot.memberId === 'bilili'));

    // 三种角色都必须能打开自己的工作台（publisher dashboard 的账本范围过滤）。
    for (const [token, role] of [[admin, 'admin'], [advertiser, 'advertiser'], [pubBili, 'publisher'], [pubWb, 'publisher']]) {
      const dashboard = await env.call('ads', '/api/dashboard', { token });
      assert.equal(dashboard.status, 200, `${role} dashboard 应返回 200`);
      assert.equal(dashboard.data.role, role);
    }
  });
});

test('停用会员立即生效：媒体请求被拒绝，电商商品同步被拒绝；重新启用恢复', async () => {
  await withEnv(async (env) => {
    const admin = await env.adminLogin('admin');
    await env.call('ads', '/api/admin/members/weibobo', { token: admin, method: 'PATCH', body: { status: 'disabled' } });
    const wbToken = await env.guest('weibobo');
    const blocked = await env.call('weibobo', '/api/ads/decide', {
      method: 'POST', token: wbToken,
      body: { slotId: 'weibobo_feed', contentId: 'wb_tech_1', requestId: 'req-disabled-0001' },
    });
    assert.equal(blocked.status, 403);
    assert.equal(blocked.data.error.code, 'MEMBER_DISABLED');
    await env.call('ads', '/api/admin/members/weibobo', { token: admin, method: 'PATCH', body: { status: 'active' } });
    const restored = await env.call('weibobo', '/api/ads/decide', {
      method: 'POST', token: wbToken,
      body: { slotId: 'weibobo_feed', contentId: 'wb_tech_1', requestId: 'req-disabled-0002' },
    });
    assert.equal(restored.status, 200);

    await env.call('ads', '/api/admin/members/taobaobao', { token: admin, method: 'PATCH', body: { status: 'disabled' } });
    const tbToken = await env.login('taobaobao', 'xiaobai');
    const view = await env.call('taobaobao', `/api/products/${TEST_PRODUCT_ID}/view`, {
      method: 'POST', token: tbToken, body: { eventId: 'event-disabled-0001' },
    });
    assert.equal(view.status, 403);
    assert.equal(view.data.error.code, 'MEMBER_DISABLED');
    const sync = await env.siteApi('taobaobao', `/api/member/products/${TEST_PRODUCT_ID}`, {
      method: 'PUT', body: { name: 'x', topicId: 'tech', priceCents: 100, status: 'active' },
    });
    assert.equal(sync.status, 403);
    await env.call('ads', '/api/admin/members/taobaobao', { token: admin, method: 'PATCH', body: { status: 'active' } });
    const restoredView = await env.call('taobaobao', `/api/products/${TEST_PRODUCT_ID}/view`, {
      method: 'POST', token: tbToken, body: { eventId: 'event-disabled-0002' },
    });
    assert.equal(restoredView.status, 200);
  });
});

test('广告服务停止时：媒体正文仍可访问，广告请求明确降级而非阻断正文', async () => {
  const env = await createTestEnvironment();
  try {
    const guest = await env.guest('bilili');
    const before = await env.call('bilili', '/api/content/bili_tech_1', { token: guest });
    assert.equal(before.status, 200);
    assert.ok(before.data.content.title);

    await new Promise((resolve) => {
      env.adsServer.close(resolve);
      env.adsServer.closeAllConnections?.();
    });

    const after = await env.call('bilili', '/api/content/bili_tech_1', { token: guest });
    assert.equal(after.status, 200, '广告服务停止后正文仍可访问');
    assert.ok(after.data.content.body.length > 0);
    const decide = await env.call('bilili', '/api/ads/decide', {
      method: 'POST', token: guest,
      body: { slotId: 'bilili_feed', contentId: 'bili_tech_1', requestId: 'req-ads-down-0001' },
    });
    assert.equal(decide.status, 200);
    assert.equal(decide.data.filled, false);
    assert.equal(decide.data.degraded, true);
    assert.ok(decide.data.fallback, '降级时返回站内自有推荐');

    // 广告服务不可用时，商家仍可把商品保存到本地库；仅同步状态标为 failed。
    const merchant = await env.loginMerchant();
    const created = await env.call('taobaobao', '/api/merchant/products', {
      method: 'POST', token: merchant,
      body: {
        name: '断网时新增的商品', category: '测试', topicId: 'tech',
        description: '广告服务不可用时仍保存本地。', priceCents: 100, imageUrl: '', status: 'active',
      },
    });
    assert.equal(created.status, 200);
    assert.equal(created.data.synced, false);
    assert.equal(created.data.product.syncStatus, 'failed');
    const row = env.sites.taobaobao.db
      .prepare('SELECT * FROM products WHERE product_id = ?')
      .get(created.data.product.productId);
    assert.equal(row.name, '断网时新增的商品');
    assert.equal(row.sync_status, 'failed');

    const localDraft = await env.call('taobaobao', '/api/merchant/campaigns', {
      method: 'POST', token: merchant,
      body: {
        name: '断网时保存的本地广告草稿', productId: TEST_PRODUCT_ID,
        startAt: '2026-12-16', endAt: '2026-12-30', totalBudgetCents: 10000,
        frequencyPerDay: 3, priority: 0.5,
        creatives: [{ slotId: 'bilili_feed', title: '断网草稿', body: '广告平台不可用时仍先保存电商草稿。', ctaText: '去看看' }],
      },
    });
    assert.equal(localDraft.status, 200, '广告平台不可用时商家仍可在淘宝宝保存广告草稿');
    assert.equal(localDraft.data.reviewStatus, 'DRAFT');
    assert.equal(localDraft.data.platformCampaignId, null);
    const failedPush = await env.call('taobaobao', `/api/merchant/campaigns/${localDraft.data.id}/submit`, {
      method: 'POST', token: merchant, body: {},
    });
    assert.equal(failedPush.status, 503);
    assert.equal(failedPush.data.error.code, 'ADS_UNAVAILABLE');
    const failedCampaign = env.sites.taobaobao.db
      .prepare('SELECT review_status, push_error, platform_campaign_id FROM merchant_campaigns WHERE id = ?')
      .get(localDraft.data.id);
    assert.equal(failedCampaign.review_status, 'PUSH_FAILED');
    assert.ok(failedCampaign.push_error.includes('广告服务'));
    assert.equal(failedCampaign.platform_campaign_id, null);
  } finally {
    await env.close();
  }
});
