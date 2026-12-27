#!/usr/bin/env node
/**
 * 轻量并发压测：对四站决策/曝光/点击链路施加并发请求，然后校验账本不变量。
 * 使用内存 SQLite 与临时端口，不触碰 data/。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createTestEnvironment } from '../tests/helpers.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CONCURRENCY = Number(process.env.LOADTEST_CONCURRENCY || 40);
const TOTAL = Number(process.env.LOADTEST_TOTAL || 400);

const contents = {
  bilili_feed: ['bili_finance_1', 'bili_tech_1', 'bili_travel_1', 'bili_culture_1', 'bili_sports_1', 'bili_food_1'],
  bilili_video: ['bili_finance_2', 'bili_tech_2', 'bili_travel_2', 'bili_culture_2', 'bili_sports_2', 'bili_food_2'],
  weibobo_feed: ['wb_finance_1', 'wb_tech_1', 'wb_travel_1', 'wb_culture_1', 'wb_sports_1', 'wb_food_1'],
  weibobo_post: ['wb_finance_2', 'wb_tech_2', 'wb_travel_2', 'wb_culture_2', 'wb_sports_2', 'wb_food_2'],
};
const slots = Object.keys(contents);
const siteOfSlot = (slot) => slot.split('_')[0];

let randomState = 123456789;
function rand() {
  randomState = (1103515245 * randomState + 12345) % 2147483648;
  return randomState / 2147483648;
}
function pick(list) { return list[Math.floor(rand() * list.length)]; }

const env = await createTestEnvironment({ seedNow: new Date() });
try {
  const tokens = {
    bilili: [await env.login('bilili', 'xiaolin'), await env.login('bilili', 'xiaozhou'), await env.login('bilili', 'xiaobai'), await env.guest('bilili')],
    weibobo: [await env.login('weibobo', 'xiaolin'), await env.login('weibobo', 'xiaozhou'), await env.login('weibobo', 'xiaobai'), await env.guest('weibobo')],
  };
  const startedAt = Date.now();
  let delivered = 0;
  let errors = 0;
  const deliveries = [];
  const requests = [];
  for (let index = 0; index < TOTAL; index += 1) {
    const slotId = pick(slots);
    const site = siteOfSlot(slotId);
    const token = pick(tokens[site]);
    const contentId = pick(contents[slotId]);
    requests.push(
      env.call(site, '/api/ads/decide', {
        method: 'POST', token,
        body: { slotId, contentId, requestId: `load-${Date.now()}-${index}-${Math.random()}` },
      }).then(async (response) => {
        if (response.status !== 200) { errors += 1; return; }
        if (response.data.filled) {
          delivered += 1;
          deliveries.push({ site, token, delivery: response.data });
        }
      }).catch(() => { errors += 1; }),
    );
    if (requests.length >= CONCURRENCY) {
      await Promise.all(requests.splice(0));
    }
  }
  await Promise.all(requests);

  // Confirm a bounded subset of exposures and clicks to exercise the billing path.
  let confirmed = 0;
  let clicked = 0;
  const billingTasks = [];
  for (const item of deliveries.slice(0, Math.min(deliveries.length, 120))) {
    billingTasks.push((async () => {
      const impression = await env.call(item.site, '/api/ads/impressions', {
        method: 'POST', token: item.token, body: { deliveryToken: item.delivery.deliveryToken },
      });
      if (impression.status !== 200) return;
      confirmed += 1;
      if (rand() < 0.5) {
        const click = await env.call(item.site, '/api/ads/clicks', {
          method: 'POST', token: item.token, body: { deliveryToken: item.delivery.deliveryToken },
        });
        if (click.status === 200) clicked += 1;
      }
    })().catch(() => { errors += 1; }));
    if (billingTasks.length >= CONCURRENCY) await Promise.all(billingTasks.splice(0));
  }
  await Promise.all(billingTasks);

  const reconcileResponse = await env.call('ads', '/api/admin/reconcile', { token: await env.adminLogin('admin') });
  const rec = reconcileResponse.data;
  const overcommitted = env.adsDb
    .prepare('SELECT COUNT(*) AS c FROM campaigns WHERE spent_cents + impression_reserved_cents + click_reserved_cents > total_budget_cents OR spent_cents < 0 OR impression_reserved_cents < 0 OR click_reserved_cents < 0')
    .get().c;
  const duplicateImpressionLedger = env.adsDb
    .prepare("SELECT COUNT(*) AS c FROM (SELECT delivery_id, COUNT(*) AS n FROM billing_ledger WHERE kind = 'impression' GROUP BY delivery_id HAVING n > 1)")
    .get().c;
  const duplicateClickLedger = env.adsDb
    .prepare("SELECT COUNT(*) AS c FROM (SELECT delivery_id, COUNT(*) AS n FROM billing_ledger WHERE kind = 'click' GROUP BY delivery_id HAVING n > 1)")
    .get().c;
  const ledgerTotals = env.adsDb
    .prepare("SELECT COALESCE(SUM(CASE WHEN kind = 'impression' THEN 1 ELSE 0 END), 0) AS impressions, COALESCE(SUM(CASE WHEN kind = 'click' THEN 1 ELSE 0 END), 0) AS clicks, COALESCE(SUM(amount_cents), 0) AS cents FROM billing_ledger")
    .get();

  const summary = {
    generatedAt: new Date().toISOString(),
    concurrency: CONCURRENCY,
    requests: TOTAL,
    errors,
    delivered,
    confirmed,
    clicked,
    durationMs: Date.now() - startedAt,
    ledger: { ...ledgerTotals },
    reconcile: { consistent: rec.consistent, issues: rec.issues.length, totals: rec.totals },
    invariants: {
      noOvercommit: overcommitted === 0,
      uniqueImpressionLedger: duplicateImpressionLedger === 0,
      uniqueClickLedger: duplicateClickLedger === 0,
      spentEqualsLedger: rec.totals.campaignSpentCents === rec.totals.ledgerCents,
    },
  };
  fs.writeFileSync(path.join(ROOT, 'results', 'loadtest-summary-four-site.json'), JSON.stringify(summary, null, 2));
  console.log(JSON.stringify(summary, null, 2));
  const failed = errors > 0 || !rec.consistent || overcommitted > 0 || duplicateImpressionLedger > 0 || duplicateClickLedger > 0 || rec.totals.campaignSpentCents !== rec.totals.ledgerCents;
  if (failed) {
    console.error('\n压测不变量校验失败。');
    process.exitCode = 1;
  } else {
    console.log(`\n压测通过：${TOTAL} 次决策、${delivered} 次填充、${confirmed} 次曝光确认、${clicked} 次点击；账本一致。`);
  }
} finally {
  await env.close();
}
