#!/usr/bin/env node
/**
 * 知投 · 三站广告联盟 — API 级验收脚本
 *
 * Each section starts from an isolated, freshly seeded in-memory database and
 * goes through the real HTTP routes. It is deliberately written as readable
 * business checks (rather than unit tests) so it can be used in a demo.
 *
 * Concurrency, duplicate-charge and request-race checks live in tests/*.test.js
 * and are run by `npm test`; load characteristics are measured by
 * `npm run loadtest`.
 */
import assert from 'node:assert/strict';
import { createTestEnvironment } from '../tests/helpers.js';

let requestCounter = 0;
function requestId(prefix = 'acceptance') {
  requestCounter += 1;
  return `${prefix}-${String(requestCounter).padStart(4, '0')}`;
}

function heading(title) {
  console.log(`\n── ${title} ${'─'.repeat(Math.max(4, 72 - title.length))}`);
}

function section(title, fn) {
  return async () => {
    heading(title);
    const env = await createTestEnvironment();
    try {
      await fn(env);
    } finally {
      await env.close();
    }
  };
}

const sections = [];

sections.push(
  section('1. 投放实验室：只读、同页排除站点后结果改变', async (env) => {
    const admin = await env.login('admin', 'admin');
    const options = await env.call('/api/admin/lab-options', { token: admin });
    assert.equal(options.status, 200);
    const lin = options.data.users.find((user) => user.username === 'xiaolin');
    const site = options.data.sites.find((item) => item.id === 'zhoubao');
    const tech = site.content.find((item) => item.id === 'zhoubao-tech-1');
    const slot = site.slots.find((item) => item.id === 'zhoubao_feed');
    assert.ok(lin && tech && slot);

    const before = {
      requests: env.db.prepare('SELECT COUNT(*) AS c FROM ad_requests').get().c,
      deliveries: env.db.prepare('SELECT COUNT(*) AS c FROM ad_deliveries').get().c,
      reserved: env.db.prepare('SELECT SUM(reserved_cents) AS v FROM campaigns').get().v,
      events: env.db.prepare('SELECT COUNT(*) AS c FROM behavior_events').get().c,
    };

    const preview = await env.call('/api/admin/preview', {
      token: admin,
      method: 'POST',
      body: { userId: lin.id, siteId: 'zhoubao', slotId: slot.id, contentId: tech.id, excludeSites: [] },
    });
    assert.equal(preview.status, 200, JSON.stringify(preview.data));
    assert.equal(preview.data.winner.campaignName, '每天十分钟读懂财经');
    assert.equal(preview.data.winner.score.total, 41);
    assert.equal(preview.data.resultType, 'PAID');

    const excluded = await env.call('/api/admin/preview', {
      token: admin,
      method: 'POST',
      body: { userId: lin.id, siteId: 'zhoubao', slotId: slot.id, contentId: tech.id, excludeSites: ['shiyue'] },
    });
    assert.equal(excluded.status, 200);
    assert.equal(excluded.data.winner.campaignName, '零基础编程试听课');
    assert.equal(excluded.data.winner.score.total, 35);
    const finance = excluded.data.candidates.find((candidate) => candidate.campaignName === '每天十分钟读懂财经');
    assert.equal(finance.eligible, false);
    assert.equal(finance.score.baselineInterest, 0.6);

    const after = {
      requests: env.db.prepare('SELECT COUNT(*) AS c FROM ad_requests').get().c,
      deliveries: env.db.prepare('SELECT COUNT(*) AS c FROM ad_deliveries').get().c,
      reserved: env.db.prepare('SELECT SUM(reserved_cents) AS v FROM campaigns').get().v,
      events: env.db.prepare('SELECT COUNT(*) AS c FROM behavior_events').get().c,
    };
    assert.deepEqual(after, before);
    console.log('  小林（已开启个性化）在昼报科技频道：财经计划 41 分 > 科技计划 35 分');
    console.log('  临时排除拾页贡献后：财经计划失去兴趣依据被淘汰，科技计划以 35 分胜出');
    console.log('  两次预览前后 ad_requests / ad_deliveries / reserved_cents / behavior_events 完全一致');
  }),
);

sections.push(
  section('2. 统一邮箱身份、同页不同人、跨站行为生效、重复行为不叠加、关闭/清除个性化', async (env) => {
    const content = await env.contentList('zhoubao');
    const techArticle = content.find((item) => item.id === 'zhoubao-tech-1');

    const identityLogins = await Promise.all(
      ['shiyue', 'zhoubao', 'shengyu'].map(async (site) => ({
        site,
        response: await env.call('/api/auth/login', {
          method: 'POST',
          body: { site, email: 'XiaoLin@ZhiTou.Test', password: 'demo123' },
        }),
      })),
    );
    for (const { response } of identityLogins) assert.equal(response.status, 200, JSON.stringify(response.data));
    const identityIds = new Set(identityLogins.map(({ response }) => response.data.session.user.id));
    assert.equal(identityIds.size, 1);
    assert.deepEqual(
      identityLogins.map(({ response }) => response.data.session.context),
      ['shiyue', 'zhoubao', 'shengyu'],
    );
    console.log('  同一邮箱 xiaolin@zhitou.test 在拾页、昼报、声屿登录：都指向服务端账号 #' + [...identityIds][0]);

    const lin = await env.login('zhoubao', 'xiaolin');
    const zhou = await env.login('zhoubao', 'xiaozhou');
    const bai = await env.login('zhoubao', 'xiaobai');
    const decisions = {};
    for (const [name, token] of Object.entries({ xiaolin: lin, xiaozhou: zhou, xiaobai: bai })) {
      const response = await env.call('/api/ads/decide', {
        token,
        method: 'POST',
        body: { slotId: 'zhoubao_feed', contentId: techArticle.id, requestId: requestId(name) },
      });
      assert.equal(response.status, 200, JSON.stringify(response.data));
      assert.equal(response.data.filled, true);
      decisions[name] = response.data.ad;
    }
    assert.equal(decisions.xiaolin.campaignName, '每天十分钟读懂财经');
    assert.equal(decisions.xiaozhou.campaignName, '零基础编程试听课');
    assert.equal(decisions.xiaobai.campaignName, '零基础编程试听课');
    console.log('  小林 -> 每天十分钟读懂财经');
    console.log('  小周 -> 零基础编程试听课');
    console.log('  空白账号 -> 零基础编程试听课（只看页面主题）');

    const siteBai = await env.login('shiyue', 'xiaobai');
    for (const [index, contentId] of ['shiyue-finance-1', 'shiyue-finance-2'].entries()) {
      const response = await env.call('/api/events', {
        token: siteBai,
        method: 'POST',
        body: {
          eventId: requestId(`book-read-${index}`),
          action: 'read',
          contentId,
          seconds: 21,
          consentVersion: 1,
        },
      });
      assert.equal(response.status, 200, JSON.stringify(response.data));
      assert.equal(response.data.counted, true);
    }
    // A new event ID for the same content/day is logged but not counted again.
    const duplicateRead = await env.call('/api/events', {
      token: siteBai,
      method: 'POST',
      body: {
        eventId: requestId('book-read-duplicate'),
        action: 'read',
        contentId: 'shiyue-finance-1',
        seconds: 21,
        consentVersion: 1,
      },
    });
    assert.equal(duplicateRead.data.counted, false);

    const favorite = await env.call('/api/favorites/toggle', {
      token: siteBai,
      method: 'POST',
      body: {
        contentId: 'shiyue-finance-1',
        favorite: true,
        eventId: requestId('favorite-1'),
        consentVersion: 1,
      },
    });
    assert.equal(favorite.data.counted, true);
    assert.equal(favorite.data.amount, 4);
    const favoriteAgain = await env.call('/api/favorites/toggle', {
      token: siteBai,
      method: 'POST',
      body: {
        contentId: 'shiyue-finance-1',
        favorite: true,
        eventId: requestId('favorite-2'),
        consentVersion: 1,
      },
    });
    assert.equal(favoriteAgain.data.counted, false);
    assert.equal(favoriteAgain.data.reason, 'ALREADY_FAVORITE');

    // Same account, still on its independent zhoubao session. The contribution from shiyue now changes this ad.
    const changed = await env.call('/api/ads/decide', {
      token: bai,
      method: 'POST',
      body: { slotId: 'zhoubao_feed', contentId: techArticle.id, requestId: requestId('after-cross-site') },
    });
    assert.equal(changed.status, 200);
    assert.equal(changed.data.filled, true);
    assert.equal(changed.data.ad.campaignName, '每天十分钟读懂财经');
    assert.ok(changed.data.ad.reasons.some((reason) => reason.includes('拾页')));
    const profile = await env.call('/api/me/interest', { token: bai });
    assert.equal(profile.data.topics.find((topic) => topic.id === 'finance').raw, 6);
    console.log('  空白账号在拾页试读 2 本财经书（+2）并收藏 1 本（+4）后，昼报科技频道改推财经');
    console.log('  重复试读、重复收藏均未叠加；兴趣原始分 = 6.00，来源 = 拾页');

    const off = await env.call('/api/me/personalization', { token: bai, method: 'PUT', body: { enabled: false } });
    assert.equal(off.status, 200);
    const offVersion = off.data.consentVersion;
    const pageOnly = await env.call('/api/ads/decide', {
      token: bai,
      method: 'POST',
      body: { slotId: 'zhoubao_feed', contentId: techArticle.id, requestId: requestId('page-only') },
    });
    assert.equal(pageOnly.data.ad.campaignName, '零基础编程试听课');
    const blockedEvent = await env.call('/api/events', {
      token: bai,
      method: 'POST',
      body: {
        eventId: requestId('off-event'),
        action: 'read',
        contentId: 'zhoubao-tech-1',
        seconds: 21,
        consentVersion: offVersion,
      },
    });
    assert.equal(blockedEvent.status, 409);
    assert.equal(blockedEvent.data.error.code, 'PERSONALIZATION_OFF');

    const cleared = await env.call('/api/me/personalization', {
      token: bai,
      method: 'PUT',
      body: { enabled: true, clearHistory: true },
    });
    assert.equal(cleared.status, 200);
    assert.equal(cleared.data.cleared, true);
    assert.equal(cleared.data.consentVersion, offVersion + 1);
    const stale = await env.call('/api/events', {
      token: bai,
      method: 'POST',
      body: {
        eventId: requestId('stale-after-clear'),
        action: 'read',
        contentId: 'zhoubao-tech-1',
        seconds: 21,
        consentVersion: offVersion,
      },
    });
    assert.equal(stale.status, 409);
    assert.equal(stale.data.error.code, 'STALE_CONSENT_VERSION');
    const emptyProfile = await env.call('/api/me/interest', { token: bai });
    assert.equal(emptyProfile.data.totalRaw, 0);
    console.log('  关闭个性化后下一次请求立即变为页面匹配（科技计划），事件写入被拒绝');
    console.log('  清除历史偏好：授权版本 +1，延迟到达的旧事件被 409 拦截，画像归零');
  }),
);

sections.push(
  section('3. 同账号三站共享频次、暂停后短期预占仍可确认', async (env) => {
    const zhouZhoubao = await env.login('zhoubao', 'xiaozhou');
    const zhouShiyue = await env.login('shiyue', 'xiaozhou');
    const zhouShengyu = await env.login('shengyu', 'xiaozhou');
    const contexts = [
      { token: zhouZhoubao, site: 'zhoubao', slotId: 'zhoubao_feed', contentId: 'zhoubao-tech-1' },
      { token: zhouShiyue, site: 'shiyue', slotId: 'shiyue_detail', contentId: 'shiyue-tech-1' },
      { token: zhouShengyu, site: 'shengyu', slotId: 'shengyu_episode', contentId: 'shengyu-tech-1' },
    ];
    const results = [];
    for (const context of contexts) {
      const response = await env.call('/api/ads/decide', {
        token: context.token,
        method: 'POST',
        body: { slotId: context.slotId, contentId: context.contentId, requestId: requestId(`freq-${context.site}`) },
      });
      assert.equal(response.status, 200, JSON.stringify(response.data));
      assert.equal(response.data.filled, true);
      assert.equal(response.data.ad.campaignName, '零基础编程试听课');
      results.push(response.data);
    }
    const fourth = await env.call('/api/ads/decide', {
      token: zhouZhoubao,
      method: 'POST',
      body: { slotId: 'zhoubao_feed', contentId: 'zhoubao-tech-1', requestId: requestId('freq-fourth') },
    });
    assert.equal(fourth.status, 200);
    assert.equal(fourth.data.filled, false);
    const freq = env.db
      .prepare("SELECT reserved_count, impression_count FROM campaign_frequency WHERE frequency_key LIKE 'user:%' ORDER BY reserved_count DESC LIMIT 1")
      .get();
    assert.equal(freq.reserved_count, 3);
    console.log('  小周在拾页、昼报、声屿各请求一次，全部命中同一计划「零基础编程试听课」');
    console.log('  第四次请求无填充：三站共享同一位用户当日 3 次上限（预占 3 次）');

    const admin = await env.login('admin', 'admin');
    const guest = await env.guest('zhoubao');
    const guestDecision = await env.call('/api/ads/decide', {
      token: guest,
      method: 'POST',
      body: { slotId: 'zhoubao_feed', contentId: 'zhoubao-tech-1', requestId: requestId('guest-before-pause') },
    });
    assert.equal(guestDecision.data.filled, true);
    const campaigns = await env.call('/api/campaigns', { token: admin });
    const techPlan = campaigns.data.items.find((item) => item.name === '零基础编程试听课');
    const paused = await env.call(`/api/campaigns/${techPlan.id}/pause`, {
      token: admin,
      method: 'POST',
      body: { note: '验收暂停' },
    });
    assert.equal(paused.status, 200);
    assert.equal(paused.data.effectiveStatus, 'PAUSED');
    const confirm = await env.call('/api/ads/impressions', {
      token: guest,
      method: 'POST',
      body: { deliveryToken: guestDecision.data.ad.deliveryToken },
    });
    assert.equal(confirm.status, 200);
    assert.equal(confirm.data.status, 'IMPRESSED');
    const afterPause = await env.call('/api/ads/decide', {
      token: guest,
      method: 'POST',
      body: { slotId: 'zhoubao_feed', contentId: 'zhoubao-tech-1', requestId: requestId('guest-after-pause') },
    });
    assert.equal(afterPause.data.filled, false);
    console.log('  管理员暂停后，暂停前已发出的预占仍可确认曝光；新请求不再命中该计划');
  }),
);

sections.push(
  section('4. 广告主建计划 -> 审核 -> 可投放 -> 暂停/恢复 -> 修改后重新审核', async (env) => {
    const admin = await env.login('admin', 'admin');
    const advertiser = await env.login('admin', 'advertiser_tech');
    const all = await env.call('/api/campaigns', { token: admin });
    const originalTech = all.data.items.find((item) => item.name === '零基础编程试听课');
    await env.call(`/api/campaigns/${originalTech.id}/pause`, { token: admin, method: 'POST', body: { note: '验收隔离' } });

    const input = {
      name: '验收计划 · 新编程课',
      topicId: 'tech',
      startAt: '2026-12-01',
      endAt: '2027-01-30',
      totalBudgetCents: 5000,
      frequencyPerDay: 3,
      priority: 0.5,
      creatives: [
        {
          slotId: 'zhoubao_feed',
          title: '新编程课，从一个小作品开始',
          body: '验收期间使用的独立素材，提交审核后才会投放。',
          ctaText: '了解课程',
          landingUrl: '/landing/acceptance-course',
          imageUrl: '/media/ads/code-course.svg',
        },
      ],
    };
    const created = await env.call('/api/campaigns', { token: advertiser, method: 'POST', body: input });
    assert.equal(created.status, 200, JSON.stringify(created.data));
    assert.equal(created.data.reviewStatus, 'DRAFT');
    const id = created.data.id;
    const submitted = await env.call(`/api/campaigns/${id}/submit`, { token: advertiser, method: 'POST' });
    assert.equal(submitted.data.reviewStatus, 'PENDING_REVIEW');
    const approved = await env.call(`/api/campaigns/${id}/review`, {
      token: admin,
      method: 'POST',
      body: { decision: 'APPROVE', note: '验收通过' },
    });
    assert.equal(approved.status, 200, JSON.stringify(approved.data));
    assert.equal(approved.data.effectiveStatus, 'ACTIVE');

    const reader = await env.login('zhoubao', 'xiaobai');
    const delivered = await env.call('/api/ads/decide', {
      token: reader,
      method: 'POST',
      body: { slotId: 'zhoubao_feed', contentId: 'zhoubao-tech-1', requestId: requestId('new-plan') },
    });
    assert.equal(delivered.data.filled, true);
    assert.equal(delivered.data.ad.campaignName, '验收计划 · 新编程课');

    const paused = await env.call(`/api/campaigns/${id}/pause`, { token: advertiser, method: 'POST' });
    assert.equal(paused.data.effectiveStatus, 'PAUSED');
    const noFill = await env.call('/api/ads/decide', {
      token: reader,
      method: 'POST',
      body: { slotId: 'zhoubao_feed', contentId: 'zhoubao-tech-1', requestId: requestId('paused-plan') },
    });
    assert.equal(noFill.data.filled, false);
    const resumed = await env.call(`/api/campaigns/${id}/resume`, { token: advertiser, method: 'POST' });
    assert.equal(resumed.data.effectiveStatus, 'ACTIVE');

    const edited = await env.call(`/api/campaigns/${id}`, {
      token: advertiser,
      method: 'PUT',
      body: { ...input, creatives: [{ ...input.creatives[0], title: '新编程课 · 修改后的素材', landingUrl: '/landing/acceptance-course-v2' }] },
    });
    assert.equal(edited.status, 200, JSON.stringify(edited.data));
    assert.equal(edited.data.reviewStatus, 'PENDING_REVIEW');
    assert.equal(edited.data.creativeVersion, 2);
    const pendingNoFill = await env.call('/api/ads/decide', {
      token: reader,
      method: 'POST',
      body: { slotId: 'zhoubao_feed', contentId: 'zhoubao-tech-1', requestId: requestId('pending-plan') },
    });
    assert.equal(pendingNoFill.data.filled, false);
    console.log('  草稿 -> 待审核 -> 通过 -> 投放中；暂停后停止新预占，恢复后可再次投放');
    console.log('  修改已通过计划的素材后自动回到待审核，creative_version = 2，期间不投放');
  }),
);

sections.push(
  section('5. 点击先到、曝光后到、反馈与报表对账', async (env) => {
    const guest = await env.guest('zhoubao');
    const decision = await env.call('/api/ads/decide', {
      token: guest,
      method: 'POST',
      body: { slotId: 'zhoubao_feed', contentId: 'zhoubao-tech-1', requestId: requestId('report-guest') },
    });
    assert.equal(decision.status, 200, JSON.stringify(decision.data));
    assert.equal(decision.data.filled, true);
    const ad = decision.data.ad;

    const earlyClick = await env.call(ad.clickUrl);
    assert.equal(earlyClick.status, 302);
    const impression = await env.call('/api/ads/impressions', {
      token: guest,
      method: 'POST',
      body: { deliveryToken: ad.deliveryToken },
    });
    assert.equal(impression.status, 200);
    assert.equal(impression.data.chargedCents, 2);
    const duplicate = await env.call('/api/ads/impressions', {
      token: guest,
      method: 'POST',
      body: { deliveryToken: ad.deliveryToken },
    });
    assert.equal(duplicate.data.duplicate, true);
    assert.equal(duplicate.data.chargedCents, 0);

    const admin = await env.login('admin', 'admin');
    const report = await env.call('/api/reports?groupBy=site', { token: admin });
    assert.equal(report.status, 200, JSON.stringify(report.data));
    assert.equal(report.data.totals.impressions, 1);
    assert.equal(report.data.totals.clicks, 1);
    assert.equal(report.data.totals.spendCents, 2);
    assert.equal(report.data.totals.mediaShareCents, 1);
    assert.equal(report.data.totals.platformShareCents, 1);
    assert.equal(report.data.interestSources[0].sourceLabel, '当前页面（无跨站兴趣）');
    const reconcile = await env.call('/api/admin/reconcile', { token: admin });
    assert.equal(reconcile.data.consistent, true);
    assert.equal(reconcile.data.totals.campaignSpentCents, 2);
    assert.equal(reconcile.data.totals.ledgerCents, 2);
    assert.equal(reconcile.data.totals.ledgerEntries, 1);

    const feedback = await env.call('/api/ads/feedback', { token: guest, method: 'POST', body: { deliveryToken: ad.deliveryToken } });
    assert.equal(feedback.status, 200);
    const blocked = await env.call('/api/ads/decide', {
      token: guest,
      method: 'POST',
      body: { slotId: 'zhoubao_feed', contentId: 'zhoubao-tech-1', requestId: requestId('after-feedback') },
    });
    assert.equal(blocked.data.filled, false);
    assert.equal(blocked.data.fallback.label, '推荐阅读');
    console.log('  点击先于曝光：点击被记录为待归因；曝光确认后计入有效点击，重复曝光只扣款一次');
    console.log('  报表：1 曝光 / 1 点击 / 2 分花费 / 1 分媒体分成；账本对账一致');
    console.log('  反馈后立即不再返回该计划，降级为标注“推荐阅读”的站内自有内容');
  }),
);

for (const run of sections) await run();

console.log('\n验收流程全部通过。并发、幂等和边界场景请运行 npm test；页面链路请运行 npm run test:e2e。');
