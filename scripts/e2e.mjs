#!/usr/bin/env node
/**
 * 四站广告生态真实浏览器验收：登录、淘宝宝商品浏览、bilili 个性化广告、
 * 同源点击 302 落回淘宝宝、曝光/点击双计费报表、管理员兴趣档案、
 * 商家新增商品并把商品广告送审、管理员审核后在媒体站露出。
 *
 * 运行前需要 npm run build。测试使用内存 SQLite 与临时端口，不触碰 data/。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright-core';
import { createTestEnvironment } from '../tests/helpers.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCREENSHOT_DIR = path.join(ROOT, 'results', 'screenshots');
const DISTS = ['ads', 'taobaobao', 'bilili', 'weibobo'].map((name) =>
  path.join(ROOT, 'apps', name, 'web', 'dist', 'index.html'),
);

function log(message) { console.log(message); }
function assert(condition, message) { if (!condition) throw new Error(message); }

function findChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser',
  ].filter(Boolean);
  for (const candidate of candidates) if (fs.existsSync(candidate)) return candidate;
  throw new Error('未找到 Chrome/Chromium；请设置 CHROME_PATH 指向浏览器可执行文件。');
}

async function screenshot(page, name) {
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, name), fullPage: false });
}

async function waitForAdState(page, slotId, states = ['ad'], timeout = 15000) {
  await page.waitForFunction(
    ({ selectorStates, selectorId }) => {
      const element = document.querySelector(`[data-ad-slot="${selectorId}"]`);
      return Boolean(element && selectorStates.includes(element.getAttribute('data-ad-state')));
    },
    { selectorStates: states, selectorId: slotId },
    { timeout },
  );
}

async function loginViaUi(page, base, email, expectPath = '/') {
  await page.goto(`${base}/login`, { waitUntil: 'domcontentloaded' });
  await page.locator('.demo-account', { hasText: email }).first().click();
  await page.locator('button[type=submit]').first().click();
  await page.waitForFunction(
    ({ origin, targetPath }) => location.origin === origin && location.pathname === targetPath,
    { origin: base, targetPath: expectPath },
    { timeout: 15000 },
  );
  await page.waitForLoadState('domcontentloaded');
}

async function loginAdmin(page, adsBase, email) {
  await page.goto(`${adsBase}/admin/login`, { waitUntil: 'domcontentloaded' });
  await page.locator('.demo-account', { hasText: email }).first().click();
  await page.locator('button[type=submit]').first().click();
  await page.waitForFunction(
    (origin) => location.origin === origin && location.pathname === '/admin',
    adsBase,
    { timeout: 15000 },
  );
}

async function main() {
  if (!DISTS.every((file) => fs.existsSync(file))) {
    log('未找到四套前端产物，先执行 npm run build …');
    execFileSync('npm', ['run', 'build'], { cwd: ROOT, stdio: 'inherit' });
  }
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
  const env = await createTestEnvironment({ serveStatic: true, seedNow: new Date() });
  const { adsBase, sites } = env;
  const tbBase = sites.taobaobao.base;
  const biliBase = sites.bilili.base;
  const wbBase = sites.weibobo.base;
  let browser;
  const consoleErrors = [];
  const pageErrors = [];
  const passed = [];
  const watchPage = (page, label) => {
    page.on('console', (message) => {
      if (message.type() === 'error') consoleErrors.push(`[${label}] ${message.text()}`);
    });
    page.on('pageerror', (error) => pageErrors.push(`[${label}] ${error.message}`));
  };
  const step = async (name, fn) => {
    process.stdout.write(`  • ${name} … `);
    await fn();
    passed.push(name);
    console.log('通过');
  };

  try {
    browser = await chromium.launch({ headless: true, executablePath: findChrome(), args: ['--no-sandbox'] });
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    const page = await context.newPage();
    watchPage(page, 'main');
    const newProductName = 'E2E 验收手账';

    await step('三站首页可独立打开并显示新品牌', async () => {
      await page.goto(`${tbBase}/`, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('.product-card');
      assert((await page.locator('body').innerText()).includes('云岚降噪耳机'), '淘宝宝首页应展示商品');
      await screenshot(page, 'e2e-taobaobao-home.png');

      await page.goto(`${biliBase}/`, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('.media-card');
      const bililiBody = await page.locator('body').innerText();
      assert(bililiBody.includes('bilili'), 'bilili 首页品牌');
      assert(bililiBody.includes('三分钟看懂降息'), 'bilili 首页应展示视频内容');

      await page.goto(`${wbBase}/`, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('.media-card');
      const wbBody = await page.locator('body').innerText();
      assert(wbBody.includes('微博博'), '微博博 首页品牌');
      assert(wbBody.includes('降息预期落空'), '微博博 首页应展示图文物料');
    });

    await step('同一邮箱分别在淘宝宝、bilili、微博博登录', async () => {
      await loginViaUi(page, tbBase, 'xiaolin@zhitou.test');
      const tbToken = await page.evaluate(() => localStorage.getItem('zhitou_token_taobaobao'));
      await loginViaUi(page, biliBase, 'xiaolin@zhitou.test');
      const biliToken = await page.evaluate(() => localStorage.getItem('zhitou_token_bilili'));
      await loginViaUi(page, wbBase, 'xiaolin@zhitou.test');
      const wbToken = await page.evaluate(() => localStorage.getItem('zhitou_token_weibobo'));
      assert(Boolean(tbToken && biliToken && wbToken), '三个会员站都应有本地会话 token');
    });

    await step('打开云岚降噪耳机详情页，商品浏览立即计入科技数码兴趣', async () => {
      await page.goto(`${tbBase}/products/tb_p_003`, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('.product-info h1');
      await page.waitForFunction(
        () => document.querySelector('.view-state')?.textContent?.includes('科技数码'),
        null,
        { timeout: 15000 },
      );
      const text = await page.locator('.view-state').innerText();
      assert(text.includes('+2'), '应显示计入 +2 商品兴趣');
      await screenshot(page, 'e2e-taobao-product-view.png');
    });

    let mainDelivery = null;
    await step('bilili 视频详情页广告位出现云岚降噪耳机，并显示商品兴趣推荐理由', async () => {
      await page.goto(`${biliBase}/video/bili_sports_1`, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('.detail-body');
      const slot = page.locator('[data-ad-slot="bilili_video"]');
      await slot.scrollIntoViewIfNeeded();
      await waitForAdState(page, 'bilili_video', ['ad']);
      const title = await slot.locator('.ad-title').innerText();
      assert(title.includes('云岚降噪耳机'), `应展示科技数码商品广告，实际：${title}`);
      const why = slot.locator('[data-ad-action="menu"]');
      await why.click();
      await slot.locator('.ad-menu-item', { hasText: '为什么看到这条广告' }).click();
      const reasons = await page.locator('.why-reasons').innerText();
      assert(reasons.includes('淘宝宝'), '推荐理由应说明来自淘宝宝商品浏览');
      assert(reasons.includes('科技数码'), '推荐理由应说明科技数码兴趣');
      assert(!reasons.includes('页面主题'), '页面主题不应参与个性化得分');
      await screenshot(page, 'e2e-bilili-personalized-ad.png');
      await page.locator('.why-close').click();
      mainDelivery = await page.evaluate(() => document.querySelector('[data-ad-slot="bilili_video"] .ad-main')?.getAttribute('href'));
      assert(mainDelivery?.startsWith('/api/ads/click/'), '点击地址必须是媒体站同源 /api/ads/click/:token');
    });

    await step('点击广告经媒体站同源 /api/ads/click/:token 302 回到淘宝宝同一商品详情', async () => {
      const slot = page.locator('[data-ad-slot="bilili_video"]');
      await slot.scrollIntoViewIfNeeded();
      await Promise.all([
        page.waitForURL((url) => url.origin === tbBase && url.pathname === '/products/tb_p_003', { timeout: 15000 }),
        slot.locator('.ad-main').click(),
      ]);
      await page.waitForSelector('.product-info h1');
      assert((await page.locator('.product-info h1').innerText()).includes('云岚降噪耳机'), '应落回绑定的商品详情');
    });

    await step('管理员后台：曝光 + 点击各一条账本，报表与对账一致', async () => {
      await loginAdmin(page, adsBase, 'admin@zhitou.test');
      const report = await page.evaluate(async (base) => {
        const token = localStorage.getItem('zhitou_token_admin');
        const response = await fetch(`${base}/api/reports?groupBy=site`, { headers: { Authorization: `Bearer ${token}` } });
        return response.json();
      }, adsBase);
      assert(report.totals.impressions >= 1, '应有有效曝光');
      assert(report.totals.clicks >= 1, '应有有效点击');
      assert(report.totals.impressionSpendCents >= 2, '曝光扣费');
      assert(report.totals.clickSpendCents >= 20, '点击扣费');
      assert(report.totals.spendCents === report.totals.impressionSpendCents + report.totals.clickSpendCents, '总花费=曝光扣费+点击扣费');
      assert(report.totals.mediaShareCents === Math.floor(report.totals.spendCents * 0.7), '媒体分成按 70% 向下取整');
      const rec = await page.evaluate(async (base) => {
        const token = localStorage.getItem('zhitou_token_admin');
        const response = await fetch(`${base}/api/admin/reconcile`, { headers: { Authorization: `Bearer ${token}` } });
        return response.json();
      }, adsBase);
      assert(rec.consistent === true, '账本对账必须一致');
      await page.goto(`${adsBase}/admin/reports`, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('.report-kpis');
      await screenshot(page, 'e2e-admin-reports.png');
    });

    await step('管理员可在用户兴趣档案中看到 读者 #3 的科技数码贡献与人工调整入口', async () => {
      await page.goto(`${adsBase}/admin/interest`, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('.profile-item');
      await page.locator('.profile-item', { hasText: '读者 #3' }).click();
      await page.waitForSelector('.topic-card');
      const body = await page.locator('body').innerText();
      assert(body.includes('科技数码'), '兴趣档案应显示科技数码');
      assert(body.includes('人工调整量'), '应有人工调整入口');
      await screenshot(page, 'e2e-admin-interest.png');
    });

    await step('淘宝宝商家后台：新增商品并同步，创建并提交商品广告计划', async () => {
      const merchantContext = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
      const merchantPage = await merchantContext.newPage();
      watchPage(merchantPage, 'merchant');
      await merchantPage.goto(`${tbBase}/merchant`, { waitUntil: 'domcontentloaded' });
      await merchantPage.waitForSelector('.merchant-gate');
      await merchantPage.locator('.merchant-gate a').click();
      await merchantPage.waitForURL((url) => url.pathname === '/login');
      await merchantPage.locator('.demo-account', { hasText: 'merchant@taobaobao.test' }).click();
      await merchantPage.locator('button[type=submit]').first().click();
      await merchantPage.waitForFunction(
        (origin) => location.origin === origin && location.pathname === '/merchant',
        tbBase,
        { timeout: 15000 },
      );
      await merchantPage.waitForSelector('.merchant-head');
      await merchantPage.getByRole('button', { name: /新增商品/ }).click();
      const form = merchantPage.locator('.form-card', { hasText: '新增商品' });
      await form.locator('label', { hasText: '商品名称' }).locator('input').fill(newProductName);
      await form.locator('label', { hasText: '分类' }).locator('input').fill('文创文具');
      await form.locator('label', { hasText: '主题' }).locator('select').selectOption('culture');
      await form.locator('label', { hasText: '价格（元）' }).locator('input').fill('129');
      await form.locator('label', { hasText: '商品简介' }).locator('textarea').fill('E2E 验收商品：把读过的书和走过的路留在纸上。');
      await merchantPage.getByRole('button', { name: '保存并同步' }).click();
      await merchantPage.locator('.manage-card', { hasText: newProductName }).waitFor({ timeout: 15000 });
      const card = merchantPage.locator('.manage-card', { hasText: newProductName });
      assert((await card.innerText()).includes('已同步'), '新商品应显示已同步');
      await screenshot(merchantPage, 'e2e-merchant-products.png');

      await card.getByRole('button', { name: '推广此商品' }).click();
      await merchantPage.waitForSelector('.promo-form');
      const promoForm = merchantPage.locator('.promo-form');
      await promoForm.locator('label', { hasText: '平台优先级' }).locator('input').fill('1');
      await merchantPage.getByRole('button', { name: '创建并提交审核' }).click();
      await merchantPage.locator('.campaign-card', { hasText: newProductName }).waitFor({ timeout: 15000 });
      const campaignText = await merchantPage.locator('.campaign-card', { hasText: newProductName }).innerText();
      assert(campaignText.includes('待审核'), '提交后应为待审核');
      await screenshot(merchantPage, 'e2e-merchant-campaign.png');
    });

    await step('管理员审核通过后，访客在 bilili 文化主题详情页看到新商品广告', async () => {
      await page.goto(`${adsBase}/admin/reviews`, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('.queue-list');
      const card = page.locator('.review-card').filter({ hasText: newProductName }).first();
      await card.getByRole('button', { name: /通过并上线/ }).click();
      await page.getByRole('button', { name: '确认通过' }).click();
      await page.waitForTimeout(1200);

      const guestContext = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
      const guestPage = await guestContext.newPage();
      watchPage(guestPage, 'guest');
      await guestPage.goto(`${biliBase}/video/bili_culture_1`, { waitUntil: 'domcontentloaded' });
      await guestPage.waitForSelector('.detail-body');
      const slot = guestPage.locator('[data-ad-slot="bilili_video"]');
      await slot.scrollIntoViewIfNeeded();
      await waitForAdState(guestPage, 'bilili_video', ['ad']);
      const title = await slot.locator('.ad-title').innerText();
      assert(title.includes(newProductName), `审核通过的新商品广告应出现在媒体站，实际：${title}`);
      await screenshot(guestPage, 'e2e-new-ad-after-review.png');
      await guestContext.close();
    });

    await step('淘宝宝电商管理后台：三类账号、新建并停用账号、平台上下架与审计日志', async () => {
      const shopAdminContext = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
      const shopAdminPage = await shopAdminContext.newPage();
      watchPage(shopAdminPage, 'shop-admin');

      await shopAdminPage.goto(`${tbBase}/admin`, { waitUntil: 'domcontentloaded' });
      await shopAdminPage.waitForURL((url) => url.pathname === '/login', { timeout: 15000 });
      assert(
        new URL(shopAdminPage.url()).searchParams.get('redirect')?.startsWith('/admin'),
        '访客访问管理后台应先登录并记录返回地址',
      );
      await shopAdminPage.locator('.demo-account', { hasText: 'admin@taobaobao.test' }).click();
      await shopAdminPage.locator('button[type=submit]').first().click();
      await shopAdminPage.waitForURL((url) => url.pathname === '/admin/overview', { timeout: 15000 });
      await shopAdminPage.waitForSelector('.ov-kpis');
      const overviewText = await shopAdminPage.locator('body').innerText();
      assert(overviewText.includes('电商管理员'), '后台应显示电商管理员身份');
      assert(overviewText.includes('平台账号'), '管理概览应展示平台账号统计');
      await screenshot(shopAdminPage, 'e2e-shop-admin-overview.png');

      await shopAdminPage.goto(`${tbBase}/admin/users`, { waitUntil: 'domcontentloaded' });
      await shopAdminPage.waitForSelector('.au-table');
      const adminCreatedEmail = 'e2e-admin-created@taobaobao.test';
      await shopAdminPage.getByRole('button', { name: '＋ 新建账号' }).click();
      const createModal = shopAdminPage.locator('.au-modal');
      await createModal.waitFor();
      await createModal.locator('input[placeholder="例如：小满、山海生活馆"]').fill('E2E 新用户');
      await createModal.locator('input[type=email]').fill(adminCreatedEmail);
      await createModal.locator('input[type=password]').fill('e2epass123');
      await createModal.getByRole('button', { name: '创建账号' }).click();
      await shopAdminPage.waitForSelector('.au-modal', { state: 'detached', timeout: 15000 });
      const createdUserRow = shopAdminPage.locator('.au-table tbody tr').filter({ hasText: adminCreatedEmail });
      await createdUserRow.waitFor({ timeout: 15000 });
      assert((await createdUserRow.innerText()).includes('用户'), '新账号应显示为用户角色');
      await screenshot(shopAdminPage, 'e2e-shop-admin-users.png');

      await createdUserRow.getByRole('button', { name: '停用', exact: true }).click();
      await shopAdminPage.locator('.au-modal').getByRole('button', { name: '确认停用' }).click();
      await shopAdminPage.waitForSelector('.au-modal', { state: 'detached', timeout: 15000 });
      await shopAdminPage.waitForFunction(
        (email) => {
          const rows = [...document.querySelectorAll('.au-table tbody tr')];
          const row = rows.find((item) => item.textContent?.includes(email));
          return Boolean(row && row.textContent?.includes('已停用'));
        },
        adminCreatedEmail,
        { timeout: 15000 },
      );
      assert(
        (await createdUserRow.innerText()).includes('已停用'),
        '停用操作后账号行应显示已停用',
      );

      await shopAdminPage.goto(`${tbBase}/admin/logs`, { waitUntil: 'domcontentloaded' });
      await shopAdminPage.waitForSelector('.al-row');
      const auditText = await shopAdminPage.locator('body').innerText();
      assert(auditText.includes('创建账号'), '审计日志应记录创建账号');
      assert(auditText.includes('更改账号状态'), '审计日志应记录更改账号状态');
      await screenshot(shopAdminPage, 'e2e-shop-admin-logs.png');

      await shopAdminPage.goto(`${tbBase}/admin/products`, { waitUntil: 'domcontentloaded' });
      await shopAdminPage.waitForSelector('.ap-table');
      const adminProductRow = shopAdminPage.locator('.ap-table tbody tr').filter({ hasText: newProductName }).first();
      await adminProductRow.waitFor({ timeout: 15000 });
      const productRowText = await adminProductRow.innerText();
      assert(productRowText.includes('淘宝宝商家'), '管理员应看到商品归属的商家');
      await adminProductRow.getByRole('button', { name: '平台下架', exact: true }).click();
      await shopAdminPage.waitForFunction(
        (name) => {
          const row = [...document.querySelectorAll('.ap-table tbody tr')].find((item) =>
            item.textContent?.includes(name),
          );
          return Boolean(row && row.textContent?.includes('已下架'));
        },
        newProductName,
        { timeout: 15000 },
      );
      await screenshot(shopAdminPage, 'e2e-shop-admin-products.png');
      await adminProductRow.getByRole('button', { name: '恢复上架', exact: true }).click();
      await shopAdminPage.waitForFunction(
        (name) => {
          const row = [...document.querySelectorAll('.ap-table tbody tr')].find((item) =>
            item.textContent?.includes(name),
          );
          return Boolean(row && row.textContent?.includes('在售'));
        },
        newProductName,
        { timeout: 15000 },
      );
      await shopAdminContext.close();
    });

    console.log(`\n浏览器验收通过：${passed.length} / ${passed.length} 项。`);
    if (pageErrors.length) {
      console.log('\n页面脚本错误：');
      for (const item of pageErrors) console.log('  ' + item);
      throw new Error(`检测到 ${pageErrors.length} 个页面脚本错误`);
    }
    if (consoleErrors.length) {
      console.log('\n控制台错误（不阻断验收，供排查）：');
      for (const item of consoleErrors.slice(0, 20)) console.log('  ' + item);
    }
  } finally {
    try { await browser?.close(); } catch { /* ignore */ }
    await env.close();
  }
}

main().catch((error) => {
  console.error('\n浏览器验收失败：', error);
  process.exitCode = 1;
});
