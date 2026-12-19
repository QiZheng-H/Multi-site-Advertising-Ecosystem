import test from 'node:test';
import assert from 'node:assert/strict';
import { createTestEnvironment, TEST_NOW } from './helpers.js';

let seq = 0;
function rid(prefix = 'req') {
  seq += 1;
  return `${prefix}-${String(seq).padStart(6, '0')}-${Math.random().toString(36).slice(2, 8)}`;
}

test('统一邮箱登录：同一邮箱在三站登录返回同一个服务端账号，且不区分大小写', async () => {
  const env = await createTestEnvironment();
  try {
    const logins = await Promise.all(
      ['shiyue', 'zhoubao', 'shengyu'].map(async (site) => ({
        site,
        response: await env.call('/api/auth/login', {
          method: 'POST',
          body: { site, email: 'XiaoLin@ZhiTou.Test', password: 'demo123' },
        }),
      })),
    );
    for (const { site, response } of logins) {
      assert.equal(response.status, 200, JSON.stringify(response.data));
      assert.equal(response.data.session.context, site);
      assert.equal(response.data.session.kind, 'user');
      assert.equal(response.data.session.user.email, 'xiaolin@zhitou.test');
      assert.equal(response.data.session.user.username, 'xiaolin');
    }
    const ids = new Set(logins.map(({ response }) => response.data.session.user.id));
    assert.equal(ids.size, 1, '同一邮箱在三个站必须指向同一个账号编号');

    const admin = await env.call('/api/auth/login', {
      method: 'POST',
      body: { site: 'admin', email: 'admin@zhitou.test', password: 'admin123' },
    });
    assert.equal(admin.status, 200);
    assert.equal(admin.data.session.user.role, 'admin');

    // Older API clients that still send username continue to resolve to the same account.
    const legacy = await env.call('/api/auth/login', {
      method: 'POST',
      body: { site: 'zhoubao', username: 'xiaolin', password: 'demo123' },
    });
    assert.equal(legacy.status, 200);
    assert.equal(legacy.data.session.user.id, [...ids][0]);

    const wrongPassword = await env.call('/api/auth/login', {
      method: 'POST',
      body: { site: 'zhoubao', email: 'xiaolin@zhitou.test', password: 'not-the-password' },
    });
    assert.equal(wrongPassword.status, 401);
    assert.equal(wrongPassword.data.error.code, 'INVALID_CREDENTIALS');

    // Email is unique at the database level, independent of letter case.
    const existing = env.db.prepare('SELECT password_hash FROM users WHERE username = ?').get('xiaolin');
    assert.throws(
      () =>
        env.db
          .prepare(
            `INSERT INTO users (username, email, password_hash, display_name, role, created_at)
             VALUES (?, ?, ?, ?, 'reader', ?)`,
          )
          .run('duplicate_email_test', 'XiaoLin@ZhiTou.Test', existing.password_hash, '重复邮箱', new Date().toISOString()),
      /UNIQUE/,
    );
  } finally {
    await env.close();
  }
});

test('同一频道页：小林看到财经推广，小周看到科技推广；空白账号只按页面匹配', async () => {
  const env = await createTestEnvironment();
  try {
    const articles = await env.contentList('zhoubao');
    const techArticle = articles.find((item) => item.topicId === 'tech');
    const results = {};
    for (const username of ['xiaolin', 'xiaozhou', 'xiaobai']) {
      const token = await env.login('zhoubao', username);
      const response = await env.call('/api/ads/decide', {
        token,
        method: 'POST',
        body: { slotId: 'zhoubao_feed', contentId: techArticle.id, requestId: rid(username) },
      });
      assert.equal(response.status, 200, JSON.stringify(response.data));
      assert.equal(response.data.filled, true);
      results[username] = response.data.ad;
    }
    assert.equal(results.xiaolin.campaignName, '每天十分钟读懂财经');
    assert.equal(results.xiaolin.title, '订阅每日财经简报');
    assert.equal(results.xiaozhou.campaignName, '零基础编程试听课');
    assert.equal(results.xiaobai.campaignName, '零基础编程试听课');
    assert.ok(results.xiaolin.reasons.some((reason) => reason.includes('财经商业') && reason.includes('拾页')));
    assert.ok(results.xiaobai.reasons.some((reason) => reason.includes('页面主题')));
    assert.equal(results.xiaolin.label, '广告');

    // All three reservations are real server-side decisions in the decision log.
    const admin = await env.login('admin', 'admin');
    const log = await env.call('/api/admin/decisions?limit=10', { token: admin });
    assert.equal(log.status, 200);
    assert.ok(log.data.items.some((item) => item.winner?.campaignName === '每天十分钟读懂财经'));
    assert.equal(log.data.items.length, 3);
    for (const item of log.data.items) {
      assert.match(item.subject.ref, /^(U|G)-[0-9A-F]{6}$/);
    }
  } finally {
    await env.close();
  }
});

test('关闭个性化立即变为页面匹配；清除偏好递增版本并拒绝旧事件', async () => {
  const env = await createTestEnvironment();
  try {
    const articles = await env.contentList('zhoubao');
    const techArticle = articles.find((item) => item.topicId === 'tech');
    const token = await env.login('zhoubao', 'xiaolin');

    const personal = await env.call('/api/ads/decide', {
      token,
      method: 'POST',
      body: { slotId: 'zhoubao_feed', contentId: techArticle.id, requestId: rid('personal') },
    });
    assert.equal(personal.data.ad.campaignName, '每天十分钟读懂财经');

    const off = await env.call('/api/me/personalization', { token, method: 'PUT', body: { enabled: false } });
    assert.equal(off.status, 200);
    assert.equal(off.data.user.personalizationEnabled, false);
    const oldVersion = off.data.consentVersion;

    const noPersonal = await env.call('/api/ads/decide', {
      token,
      method: 'POST',
      body: { slotId: 'zhoubao_feed', contentId: techArticle.id, requestId: rid('off') },
    });
    assert.equal(noPersonal.data.ad.campaignName, '零基础编程试听课');
    assert.equal(noPersonal.data.ad.topicId, 'tech');
    const techCreative = noPersonal.data.ad.title;
    assert.ok(techCreative.length > 0);

    // A behavior event is rejected while personalization is off.
    const blockedEvent = await env.call('/api/events', {
      token,
      method: 'POST',
      body: {
        eventId: rid('off-evt'),
        action: 'read',
        contentId: 'zhoubao-tech-1',
        seconds: 25,
        consentVersion: oldVersion,
      },
    });
    assert.equal(blockedEvent.status, 409);
    assert.equal(blockedEvent.data.error.code, 'PERSONALIZATION_OFF');

    const clear = await env.call('/api/me/personalization', {
      token,
      method: 'PUT',
      body: { enabled: true, clearHistory: true },
    });
    assert.equal(clear.status, 200);
    assert.equal(clear.data.cleared, true);
    assert.equal(clear.data.consentVersion, oldVersion + 1);

    const stale = await env.call('/api/events', {
      token,
      method: 'POST',
      body: {
        eventId: rid('stale'),
        action: 'read',
        contentId: 'zhoubao-tech-1',
        seconds: 25,
        consentVersion: oldVersion,
      },
    });
    assert.equal(stale.status, 409);
    assert.equal(stale.data.error.code, 'STALE_CONSENT_VERSION');

    const interest = await env.call('/api/me/interest', { token });
    assert.equal(interest.data.enabled, true);
    assert.equal(interest.data.totalRaw, 0);
    const afterClear = await env.call('/api/ads/decide', {
      token,
      method: 'POST',
      body: { slotId: 'zhoubao_feed', contentId: techArticle.id, requestId: rid('fresh') },
    });
    assert.equal(afterClear.data.ad.campaignName, '零基础编程试听课');
  } finally {
    await env.close();
  }
});

test('跨站行为形成兴趣：拾页试读收藏后，昼报科技频道改推财经；重复收藏不叠加', async () => {
  const env = await createTestEnvironment();
  try {
    const userId = env.insertReader('cross_reader', { personalizationEnabled: true });
    const shiyue = await env.sessionForUser(userId, 'shiyue');
    const zhoubao = await env.sessionForUser(userId, 'zhoubao');
    const articles = await env.contentList('zhoubao');
    const techArticle = articles.find((item) => item.topicId === 'tech');

    const before = await env.call('/api/ads/decide', {
      token: zhoubao,
      method: 'POST',
      body: { slotId: 'zhoubao_feed', contentId: techArticle.id, requestId: rid('before') },
    });
    assert.equal(before.data.ad.campaignName, '零基础编程试听课');

    for (const [index, contentId] of ['shiyue-finance-1', 'shiyue-finance-2'].entries()) {
      const event = await env.call('/api/events', {
        token: shiyue,
        method: 'POST',
        body: {
          eventId: rid(`finance-read-${index}`),
          action: 'read',
          contentId,
          seconds: 22,
          consentVersion: 1,
        },
      });
      assert.equal(event.status, 200, JSON.stringify(event.data));
      assert.equal(event.data.counted, true);
      assert.equal(event.data.amount, 1);
    }

    // Same behavior retried with a new event ID is written but never counted twice.
    const duplicateRead = await env.call('/api/events', {
      token: shiyue,
      method: 'POST',
      body: {
        eventId: rid('finance-read-dup'),
        action: 'read',
        contentId: 'shiyue-finance-1',
        seconds: 22,
        consentVersion: 1,
      },
    });
    assert.equal(duplicateRead.status, 200);
    assert.equal(duplicateRead.data.counted, false);
    assert.equal(duplicateRead.data.reason, 'DUPLICATE_BEHAVIOR_TODAY');

    const favoriteEventId = rid('favorite');
    const favorite = await env.call('/api/favorites/toggle', {
      token: shiyue,
      method: 'POST',
      body: { contentId: 'shiyue-finance-1', favorite: true, eventId: favoriteEventId, consentVersion: 1 },
    });
    assert.equal(favorite.data.counted, true);
    assert.equal(favorite.data.amount, 4);

    // Toggling the same favorite with fresh event IDs must not stack +4 each time.
    const unfavorite = await env.call('/api/favorites/toggle', {
      token: shiyue,
      method: 'POST',
      body: { contentId: 'shiyue-finance-1', favorite: false, eventId: rid('unfavorite'), consentVersion: 1 },
    });
    assert.equal(unfavorite.data.counted, true);
    const refavorite = await env.call('/api/favorites/toggle', {
      token: shiyue,
      method: 'POST',
      body: { contentId: 'shiyue-finance-1', favorite: true, eventId: rid('refavorite'), consentVersion: 1 },
    });
    assert.equal(refavorite.data.counted, true);
    const favoriteAgain = await env.call('/api/favorites/toggle', {
      token: shiyue,
      method: 'POST',
      body: { contentId: 'shiyue-finance-1', favorite: true, eventId: rid('favorite-again'), consentVersion: 1 },
    });
    assert.equal(favoriteAgain.data.counted, false);
    assert.equal(favoriteAgain.data.reason, 'ALREADY_FAVORITE');

    const interest = await env.call('/api/me/interest', { token: zhoubao });
    const finance = interest.data.topics.find((topic) => topic.id === 'finance');
    assert.equal(finance.raw, 6);
    assert.equal(finance.bySite.length, 1);
    assert.equal(finance.bySite[0].siteId, 'shiyue');
    assert.equal(finance.interest, 0.6);

    const after = await env.call('/api/ads/decide', {
      token: zhoubao,
      method: 'POST',
      body: { slotId: 'zhoubao_feed', contentId: techArticle.id, requestId: rid('after') },
    });
    assert.equal(after.data.ad.campaignName, '每天十分钟读懂财经');
    assert.ok(after.data.ad.reasons.some((reason) => reason.includes('拾页')));
  } finally {
    await env.close();
  }
});

test('新闻读完需要先有 20 秒有效阅读；播客 50% 行为可被其他站看到', async () => {
  const env = await createTestEnvironment();
  try {
    const userId = env.insertReader('listen_reader', { personalizationEnabled: true });
    const zhoubao = await env.sessionForUser(userId, 'zhoubao');
    const shengyu = await env.sessionForUser(userId, 'shengyu');

    const finishTooEarly = await env.call('/api/events', {
      token: zhoubao,
      method: 'POST',
      body: {
        eventId: rid('finish-before-read'),
        action: 'finish',
        contentId: 'zhoubao-travel-1',
        seconds: 21,
        progressPercent: 92,
        consentVersion: 1,
      },
    });
    assert.equal(finishTooEarly.status, 409);
    assert.equal(finishTooEarly.data.error.code, 'READ_REQUIRED');

    const read = await env.call('/api/events', {
      token: zhoubao,
      method: 'POST',
      body: {
        eventId: rid('news-read'),
        action: 'read',
        contentId: 'zhoubao-travel-1',
        seconds: 21,
        consentVersion: 1,
      },
    });
    assert.equal(read.data.counted, true);
    const finish = await env.call('/api/events', {
      token: zhoubao,
      method: 'POST',
      body: {
        eventId: rid('news-finish'),
        action: 'finish',
        contentId: 'zhoubao-travel-1',
        seconds: 22,
        progressPercent: 91,
        consentVersion: 1,
      },
    });
    assert.equal(finish.status, 200);
    assert.equal(finish.data.counted, true);
    assert.equal(finish.data.amount, 2);

    const tooShort = await env.call('/api/events', {
      token: shengyu,
      method: 'POST',
      body: {
        eventId: rid('listen-short'),
        action: 'listen',
        contentId: 'shengyu-tech-1',
        listenedSeconds: 5,
        consentVersion: 1,
      },
    });
    assert.equal(tooShort.status, 400);
    assert.equal(tooShort.data.error.code, 'INSUFFICIENT_LISTEN_TIME');

    const listen = await env.call('/api/events', {
      token: shengyu,
      method: 'POST',
      body: {
        eventId: rid('listen-ok'),
        action: 'listen',
        contentId: 'shengyu-tech-1',
        listenedSeconds: 16,
        consentVersion: 1,
      },
    });
    assert.equal(listen.status, 200);
    assert.equal(listen.data.counted, true);
    assert.equal(listen.data.amount, 3);

    // Read the profile while signed in on a different content site.
    const profile = await env.call('/api/me/interest', { token: shengyu });
    assert.equal(profile.data.topics.find((topic) => topic.id === 'travel').raw, 3);
    assert.equal(profile.data.topics.find((topic) => topic.id === 'tech').raw, 3);
    const travel = profile.data.topics.find((topic) => topic.id === 'travel');
    assert.equal(travel.bySite[0].siteId, 'zhoubao');
  } finally {
    await env.close();
  }
});

test('广告主建计划 → 提交审核 → 管理员通过 → 可投放/暂停/恢复 → 修改后重新审核', async () => {
  const env = await createTestEnvironment();
  try {
    const admin = await env.login('admin', 'admin');
    const advertiser = await env.login('admin', 'advertiser_tech');
    const otherAdvertiser = await env.login('admin', 'advertiser_finance');
    const publisher = await env.login('admin', 'publisher_zhoubao');

    const ownList = await env.call('/api/campaigns', { token: advertiser });
    assert.equal(ownList.status, 200);
    assert.ok(ownList.data.items.every((item) => item.advertiserOrgId === 'code_academy'));

    const allList = await env.call('/api/campaigns', { token: admin });
    const existingTech = allList.data.items.find((item) => item.name === '零基础编程试听课');
    assert.ok(existingTech);
    const forbiddenCreate = await env.call('/api/campaigns', {
      token: publisher,
      method: 'POST',
      body: { name: '站长不能建计划' },
    });
    assert.equal(forbiddenCreate.status, 403);
    const forbiddenOther = await env.call(`/api/campaigns/${existingTech.id}`, { token: otherAdvertiser });
    assert.equal(forbiddenOther.status, 403);

    // Pause the original active tech plan so the new plan can be observed alone.
    const pausedExisting = await env.call(`/api/campaigns/${existingTech.id}/pause`, {
      token: admin,
      method: 'POST',
      body: { note: '验收隔离' },
    });
    assert.equal(pausedExisting.status, 200);
    assert.equal(pausedExisting.data.effectiveStatus, 'PAUSED');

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
          landingUrl: '/landing/review-test',
          imageUrl: '/media/ads/code-course.svg',
        },
      ],
    };
    const created = await env.call('/api/campaigns', { token: advertiser, method: 'POST', body: input });
    assert.equal(created.status, 200, JSON.stringify(created.data));
    assert.equal(created.data.reviewStatus, 'DRAFT');
    assert.equal(created.data.creativeVersion, 1);
    const campaignId = created.data.id;

    const submit = await env.call(`/api/campaigns/${campaignId}/submit`, { token: advertiser, method: 'POST' });
    assert.equal(submit.data.reviewStatus, 'PENDING_REVIEW');

    const forbiddenReview = await env.call(`/api/campaigns/${campaignId}/review`, {
      token: advertiser,
      method: 'POST',
      body: { decision: 'APPROVE' },
    });
    assert.equal(forbiddenReview.status, 403);

    const approve = await env.call(`/api/campaigns/${campaignId}/review`, {
      token: admin,
      method: 'POST',
      body: { decision: 'APPROVE', note: '验收通过' },
    });
    assert.equal(approve.status, 200, JSON.stringify(approve.data));
    assert.equal(approve.data.reviewStatus, 'APPROVED');
    assert.equal(approve.data.effectiveStatus, 'ACTIVE');
    assert.ok(approve.data.reviews.some((review) => review.action === 'APPROVED'));

    const content = await env.contentList('zhoubao');
    const techArticle = content.find((item) => item.topicId === 'tech');
    const reader = await env.login('zhoubao', 'xiaobai');
    const delivered = await env.call('/api/ads/decide', {
      token: reader,
      method: 'POST',
      body: { slotId: 'zhoubao_feed', contentId: techArticle.id, requestId: rid('new-plan') },
    });
    assert.equal(delivered.status, 200);
    assert.equal(delivered.data.filled, true);
    assert.equal(delivered.data.ad.campaignName, '验收计划 · 新编程课');

    const pause = await env.call(`/api/campaigns/${campaignId}/pause`, { token: advertiser, method: 'POST' });
    assert.equal(pause.data.effectiveStatus, 'PAUSED');
    const pausedDecision = await env.call('/api/ads/decide', {
      token: reader,
      method: 'POST',
      body: { slotId: 'zhoubao_feed', contentId: techArticle.id, requestId: rid('paused') },
    });
    assert.equal(pausedDecision.data.filled, false);

    const resume = await env.call(`/api/campaigns/${campaignId}/resume`, { token: advertiser, method: 'POST' });
    assert.equal(resume.data.effectiveStatus, 'ACTIVE');

    const modifiedInput = {
      ...input,
      creatives: [
        {
          ...input.creatives[0],
          title: '新编程课 · 修改后的素材',
          landingUrl: '/landing/review-test-v2',
        },
      ],
    };
    const modified = await env.call(`/api/campaigns/${campaignId}`, {
      token: advertiser,
      method: 'PUT',
      body: modifiedInput,
    });
    assert.equal(modified.status, 200, JSON.stringify(modified.data));
    assert.equal(modified.data.reviewStatus, 'PENDING_REVIEW');
    assert.equal(modified.data.effectiveStatus, 'PENDING_REVIEW');
    assert.equal(modified.data.creativeVersion, 2);
    assert.equal(modified.data.creatives[0].title, '新编程课 · 修改后的素材');
    assert.ok(modified.data.reviews.some((review) => review.action === 'UPDATED_NEEDS_REVIEW'));

    const pendingDecision = await env.call('/api/ads/decide', {
      token: reader,
      method: 'POST',
      body: { slotId: 'zhoubao_feed', contentId: techArticle.id, requestId: rid('pending') },
    });
    assert.equal(pendingDecision.data.filled, false);

    const reapprove = await env.call(`/api/campaigns/${campaignId}/review`, {
      token: admin,
      method: 'POST',
      body: { decision: 'APPROVE', note: '修改后复审通过' },
    });
    assert.equal(reapprove.data.effectiveStatus, 'ACTIVE');
    const reapprovedDecision = await env.call('/api/ads/decide', {
      token: reader,
      method: 'POST',
      body: { slotId: 'zhoubao_feed', contentId: techArticle.id, requestId: rid('reapproved') },
    });
    assert.equal(reapprovedDecision.data.filled, true);
    assert.equal(reapprovedDecision.data.ad.title, '新编程课 · 修改后的素材');

    // Publisher can read its own site but cannot list campaigns.
    const publisherSites = await env.call('/api/backoffice/sites', { token: publisher });
    assert.equal(publisherSites.status, 200);
    assert.deepEqual(publisherSites.data.sites.map((site) => site.id), ['zhoubao']);
    const publisherCampaigns = await env.call('/api/campaigns', { token: publisher });
    assert.equal(publisherCampaigns.status, 403);
  } finally {
    await env.close();
  }
});

test('点击先于曝光、重复确认与反馈：扣费只发生一次，反馈立即影响后续请求', async () => {
  const env = await createTestEnvironment();
  try {
    const token = await env.guest('zhoubao');
    const otherGuest = await env.guest('zhoubao');
    const content = await env.contentList('zhoubao');
    const techArticle = content.find((item) => item.topicId === 'tech');

    const decision = await env.call('/api/ads/decide', {
      token,
      method: 'POST',
      body: { slotId: 'zhoubao_feed', contentId: techArticle.id, requestId: rid('guest') },
    });
    assert.equal(decision.status, 200);
    assert.equal(decision.data.filled, true);
    const ad = decision.data.ad;
    assert.equal(ad.campaignName, '零基础编程试听课');
    assert.equal(ad.ctaText, '领取试听');

    // Same request ID: one reservation only and identical response.
    const retried = await env.call('/api/ads/decide', {
      token,
      method: 'POST',
      body: { slotId: 'zhoubao_feed', contentId: techArticle.id, requestId: decision.data.requestId },
    });
    assert.equal(retried.data.ad.deliveryToken, ad.deliveryToken);
    assert.equal(retried.data.decisionNo, decision.data.decisionNo);

    // Another session cannot confirm or provide feedback for this delivery.
    const stolenConfirm = await env.call('/api/ads/impressions', {
      token: otherGuest,
      method: 'POST',
      body: { deliveryToken: ad.deliveryToken },
    });
    assert.equal(stolenConfirm.status, 403);
    const stolenFeedback = await env.call('/api/ads/feedback', {
      token: otherGuest,
      method: 'POST',
      body: { deliveryToken: ad.deliveryToken },
    });
    assert.equal(stolenFeedback.status, 403);

    // Click arrives before the impression message.
    const earlyClick = await env.call(ad.clickUrl, { redirect: 'manual' });
    assert.equal(earlyClick.status, 302);
    assert.equal(earlyClick.headers.get('location'), '/landing/code-course');

    const impression = await env.call('/api/ads/impressions', {
      token,
      method: 'POST',
      body: { deliveryToken: ad.deliveryToken },
    });
    assert.equal(impression.status, 200);
    assert.equal(impression.data.status, 'IMPRESSED');
    assert.equal(impression.data.chargedCents, 2);

    const duplicates = await Promise.all(
      Array.from({ length: 10 }, () =>
        env.call('/api/ads/impressions', {
          token,
          method: 'POST',
          body: { deliveryToken: ad.deliveryToken },
        }),
      ),
    );
    for (const duplicate of duplicates) {
      assert.equal(duplicate.status, 200);
      assert.equal(duplicate.data.duplicate, true);
      assert.equal(duplicate.data.chargedCents, 0);
    }

    // Repeated click is idempotent.
    const lateClick = await env.call(ad.clickUrl, { redirect: 'manual' });
    assert.equal(lateClick.status, 302);

    const admin = await env.login('admin', 'admin');
    const report = await env.call('/api/reports?groupBy=site', { token: admin });
    assert.equal(report.status, 200, JSON.stringify(report.data));
    assert.equal(report.data.totals.impressions, 1);
    assert.equal(report.data.totals.clicks, 1);
    assert.equal(report.data.totals.spendCents, 2);
    assert.equal(report.data.totals.ctr, 1);
    assert.equal(report.data.totals.mediaShareCents, 1);
    assert.equal(report.data.rows.find((row) => row.siteId === 'zhoubao').clicks, 1);
    const sourceRows = report.data.interestSources;
    assert.equal(sourceRows.length, 1);
    assert.equal(sourceRows[0].sourceLabel, '当前页面（无跨站兴趣）');
    assert.equal(sourceRows[0].siteId, 'zhoubao');

    const reconcile = await env.call('/api/admin/reconcile', { token: admin });
    assert.equal(reconcile.data.consistent, true);
    assert.equal(reconcile.data.totals.campaignSpentCents, 2);
    assert.equal(reconcile.data.totals.ledgerCents, 2);

    const feedback = await env.call('/api/ads/feedback', {
      token,
      method: 'POST',
      body: { deliveryToken: ad.deliveryToken },
    });
    assert.equal(feedback.status, 200);
    assert.equal(feedback.data.subjectType, 'session');
    assert.equal(feedback.data.releasedCurrentReservation, false);

    const blockedDecision = await env.call('/api/ads/decide', {
      token,
      method: 'POST',
      body: { slotId: 'zhoubao_feed', contentId: techArticle.id, requestId: rid('blocked') },
    });
    assert.equal(blockedDecision.status, 200);
    assert.equal(blockedDecision.data.filled, false);
    assert.equal(blockedDecision.data.fallback.label, '推荐阅读');
    assert.equal(blockedDecision.data.fallback.kind, 'inhouse');
    assert.ok(blockedDecision.data.fallback.content !== null);
  } finally {
    await env.close();
  }
});

test('管理员投放实验室：只读预览、排除站点后排序变化，不产生任何画像/预算/曝光写入', async () => {
  const env = await createTestEnvironment();
  try {
    const admin = await env.login('admin', 'admin');
    const options = await env.call('/api/admin/lab-options', { token: admin });
    assert.equal(options.status, 200);
    const lin = options.data.users.find((user) => user.username === 'xiaolin');
    assert.ok(lin);
    const site = options.data.sites.find((item) => item.id === 'zhoubao');
    const techArticle = site.content.find((item) => item.topicId === 'tech');
    const slot = site.slots.find((item) => item.id === 'zhoubao_feed');

    const before = {
      requests: env.db.prepare('SELECT COUNT(*) AS c FROM ad_requests').get().c,
      deliveries: env.db.prepare('SELECT COUNT(*) AS c FROM ad_deliveries').get().c,
      frequency: env.db.prepare('SELECT COUNT(*) AS c FROM campaign_frequency').get().c,
      behaviors: env.db.prepare('SELECT COUNT(*) AS c FROM behavior_events').get().c,
      contributions: env.db.prepare('SELECT COUNT(*) AS c FROM interest_contributions').get().c,
      campaigns: env.db.prepare('SELECT SUM(spent_cents) AS s, SUM(reserved_cents) AS r FROM campaigns').get(),
    };

    const preview = await env.call('/api/admin/preview', {
      token: admin,
      method: 'POST',
      body: {
        userId: lin.id,
        siteId: 'zhoubao',
        slotId: slot.id,
        contentId: techArticle.id,
        excludeSites: [],
      },
    });
    assert.equal(preview.status, 200, JSON.stringify(preview.data));
    assert.equal(preview.data.winner.campaignName, '每天十分钟读懂财经');
    assert.equal(preview.data.winner.score.total, 41);
    assert.equal(preview.data.resultType, 'PAID');
    const financeCandidate = preview.data.candidates.find((item) => item.topicId === 'finance' && item.eligible);
    assert.equal(financeCandidate.score.interest, 0.6);
    assert.equal(financeCandidate.score.interestPoints, 36);
    assert.equal(financeCandidate.score.pageMatchPoints, 0);
    assert.equal(financeCandidate.score.priorityPoints, 5);
    assert.equal(preview.data.profile.baseline.topics.find((topic) => topic.id === 'finance').raw, 6);

    const excluded = await env.call('/api/admin/preview', {
      token: admin,
      method: 'POST',
      body: {
        userId: lin.id,
        siteId: 'zhoubao',
        slotId: slot.id,
        contentId: techArticle.id,
        excludeSites: ['shiyue'],
      },
    });
    assert.equal(excluded.status, 200);
    assert.equal(excluded.data.winner.campaignName, '零基础编程试听课');
    assert.equal(excluded.data.winner.score.total, 35);
    assert.equal(excluded.data.resultType, 'PAID');
    const excludedFinance = excluded.data.candidates.find((item) => item.campaignName === '每天十分钟读懂财经');
    assert.equal(excludedFinance.eligible, false);
    assert.ok(excludedFinance.blockingReasons.some((reason) => reason.includes('排除')));
    assert.equal(excludedFinance.score.interest, 0);
    assert.equal(excludedFinance.score.baselineInterest, 0.6);

    // Preview of another reader on the same page shows page-only tech plan.
    const zhou = options.data.users.find((user) => user.username === 'xiaozhou');
    const samePage = await env.call('/api/admin/preview', {
      token: admin,
      method: 'POST',
      body: {
        userId: zhou.id,
        siteId: 'zhoubao',
        slotId: slot.id,
        contentId: techArticle.id,
        excludeSites: [],
      },
    });
    assert.equal(samePage.data.winner.campaignName, '零基础编程试听课');
    assert.equal(samePage.data.winner.score.total, 60 * (3 / 7) + 35);

    const blank = options.data.users.find((user) => user.username === 'xiaobai');
    const noSignal = await env.call('/api/admin/preview', {
      token: admin,
      method: 'POST',
      body: {
        userId: blank.id,
        siteId: 'zhoubao',
        slotId: slot.id,
        contentId: techArticle.id,
        excludeSites: [],
      },
    });
    assert.equal(noSignal.data.winner.campaignName, '零基础编程试听课');
    assert.equal(noSignal.data.winner.score.total, 35);

    const after = {
      requests: env.db.prepare('SELECT COUNT(*) AS c FROM ad_requests').get().c,
      deliveries: env.db.prepare('SELECT COUNT(*) AS c FROM ad_deliveries').get().c,
      frequency: env.db.prepare('SELECT COUNT(*) AS c FROM campaign_frequency').get().c,
      behaviors: env.db.prepare('SELECT COUNT(*) AS c FROM behavior_events').get().c,
      contributions: env.db.prepare('SELECT COUNT(*) AS c FROM interest_contributions').get().c,
      campaigns: env.db.prepare('SELECT SUM(spent_cents) AS s, SUM(reserved_cents) AS r FROM campaigns').get(),
    };
    assert.deepEqual(after, before);
  } finally {
    await env.close();
  }
});

test('角色范围：广告主只看自己的报表，站长只看本站，读者不能登录管理后台', async () => {
  const env = await createTestEnvironment();
  try {
    const advertiser = await env.login('admin', 'advertiser_tech');
    const publisher = await env.login('admin', 'publisher_zhoubao');
    const readerLogin = await env.call('/api/auth/login', {
      method: 'POST',
      body: { site: 'admin', email: 'xiaolin@zhitou.test', password: 'demo123' },
    });
    assert.equal(readerLogin.status, 403);

    // Generate one impression for a tech ad.
    const reader = await env.login('zhoubao', 'xiaobai');
    const content = await env.contentList('zhoubao');
    const techArticle = content.find((item) => item.topicId === 'tech');
    const decision = await env.call('/api/ads/decide', {
      token: reader,
      method: 'POST',
      body: { slotId: 'zhoubao_feed', contentId: techArticle.id, requestId: rid('scope') },
    });
    await env.call('/api/ads/impressions', {
      token: reader,
      method: 'POST',
      body: { deliveryToken: decision.data.ad.deliveryToken },
    });

    const advertiserReport = await env.call('/api/reports?groupBy=campaign', { token: advertiser });
    assert.equal(advertiserReport.status, 200);
    assert.ok(advertiserReport.data.rows.every((row) => row.campaignName === '零基础编程试听课'));
    assert.equal(advertiserReport.data.totals.impressions, 1);

    const publisherReport = await env.call('/api/reports?groupBy=site', { token: publisher });
    assert.equal(publisherReport.status, 200);
    assert.deepEqual(publisherReport.data.rows.map((row) => row.siteId), ['zhoubao']);
    assert.equal(publisherReport.data.totals.impressions, 1);

    const publisherUnauthorized = await env.call('/api/reports?siteId=shiyue', { token: publisher });
    assert.equal(publisherUnauthorized.status, 403);
    const advertiserUnauthorizedCampaign = await env.call('/api/campaigns/1', { token: advertiser });
    assert.equal(advertiserUnauthorizedCampaign.status, 403);
    const publisherDecisions = await env.call('/api/admin/decisions', { token: publisher });
    assert.equal(publisherDecisions.status, 403);
    const advertiserDecisions = await env.call('/api/admin/decisions', { token: advertiser });
    assert.equal(advertiserDecisions.status, 403);
    const adminDecisions = await env.call('/api/admin/decisions', {
      token: await env.login('admin', 'admin'),
    });
    assert.equal(adminDecisions.status, 200);
  } finally {
    await env.close();
  }
});

test('固定时钟：测试种子仍依赖当前北京时间日期', () => {
  assert.equal(TEST_NOW.toISOString(), '2026-12-16T17:30:00.000Z');
});
