#!/usr/bin/env node
/**
 * Browser-level smoke test for the course demo.
 *
 * It builds nothing; run `npm run build` first. It starts a private server on
 * an ephemeral port with a temporary SQLite database, then drives the actual
 * pages with the locally installed Chrome through playwright-core.
 *
 * Run: npm run test:e2e
 */
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST_INDEX = path.join(ROOT, 'web', 'dist', 'index.html');
const SCREENSHOT_DIR = path.join(ROOT, 'results', 'screenshots');
const TMP_DB = path.join(ROOT, '.tmp', 'e2e.sqlite');
const TMP_LOG = path.join(ROOT, '.tmp', 'e2e-server.log');

function log(message) {
  console.log(message);
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      server.close(() => resolve(address.port));
    });
  });
}

async function waitForHealth(baseUrl, timeoutMs = 15000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const response = await fetch(`${baseUrl}/api/health`);
      if (response.ok) return;
    } catch {
      // retry until timeout
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(`服务在 ${timeoutMs}ms 内没有就绪`);
}

function findChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean);
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  throw new Error('未找到 Chrome/Chromium。请设置 CHROME_PATH，例如 CHROME_PATH="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"。');
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function waitForAdState(page, slotId, states = ['ad', 'fallback', 'empty', 'error', 'blocked'], timeout = 12000) {
  await page.waitForFunction(
    ({ selectorStates, selectorId }) => {
      const element = document.querySelector(`[data-ad-slot="${selectorId}"]`);
      return Boolean(element && selectorStates.includes(element.getAttribute('data-ad-state')));
    },
    { selectorStates: states, selectorId: slotId },
    { timeout },
  );
}

async function loginContent(page, baseUrl, site, accountName, shotName = null) {
  await page.goto(`${baseUrl}/${site}/login`, { waitUntil: 'domcontentloaded' });
  await page.locator('.demo-account', { hasText: accountName }).click();
  const email = await page.locator('input[type=email]').inputValue();
  assert(email.endsWith('@zhitou.test'), `${accountName} 的快捷登录应填入统一邮箱，实际为：${email}`);
  if (shotName) await screenshot(page, shotName);
  await page.locator('button[type=submit]').click();
  await page.waitForURL(new RegExp(`/${site}/?$`), { timeout: 12000 });
  return email;
}

async function loginAdmin(page, baseUrl, accountName = '平台管理员', shotName = null) {
  await page.goto(`${baseUrl}/admin/login`, { waitUntil: 'domcontentloaded' });
  await page.locator('.demo-account', { hasText: accountName }).click();
  const email = await page.locator('input[type=email]').inputValue();
  assert(email.endsWith('@zhitou.test'), `后台快捷登录应填入统一邮箱，实际为：${email}`);
  if (shotName) await screenshot(page, shotName);
  await page.locator('button[type=submit]').click();
  await page.waitForURL(/\/admin\/?$/, { timeout: 12000 });
  return email;
}

async function screenshot(page, name, fullPage = false) {
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, name), fullPage });
}

async function main() {
  if (!fs.existsSync(DIST_INDEX)) {
    log('未找到 web/dist/index.html，先执行 npm run build …');
    execFileSync('npm', ['run', 'build'], { cwd: ROOT, stdio: 'inherit' });
  }
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
  fs.mkdirSync(path.dirname(TMP_DB), { recursive: true });
  for (const suffix of ['', '-wal', '-shm']) {
    try {
      fs.rmSync(`${TMP_DB}${suffix}`, { force: true });
    } catch {
      // ignore
    }
  }

  const port = await getFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const serverLog = fs.openSync(TMP_LOG, 'w');
  const server = spawn('node', ['server/index.js'], {
    cwd: ROOT,
    env: {
      ...process.env,
      PORT: String(port),
      HOST: '127.0.0.1',
      DATABASE_PATH: TMP_DB,
      SEED_IF_EMPTY: 'true',
    },
    stdio: ['ignore', serverLog, serverLog],
  });

  let browser;
  const consoleErrors = [];
  const stepResults = [];
  const step = async (name, fn) => {
    process.stdout.write(`  • ${name} … `);
    await fn();
    stepResults.push(name);
    console.log('通过');
  };
  const watchPage = (page, label) => {
    page.on('console', (message) => {
      if (message.type() === 'error') consoleErrors.push(`[${label}] ${message.text()}`);
    });
    page.on('pageerror', (error) => consoleErrors.push(`[${label}] PAGEERROR ${error.message}`));
  };

  try {
    await waitForHealth(baseUrl);
    browser = await chromium.launch({
      headless: true,
      executablePath: findChrome(),
      args: ['--no-sandbox'],
    });

    // ── 1. 三站首页独立入口 ───────────────────────────────────────────
    const guestContext = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    const guest = await guestContext.newPage();
    watchPage(guest, 'guest');
    await step('三站首页可以独立打开', async () => {
      const expectations = [
        ['/shiyue', '把一本好书', 'shiyue-home'],
        ['/zhoubao', '当降息预期落空', 'zhoubao-home'],
        ['/shengyu', '让声音', 'shengyu-home'],
      ];
      for (const [urlPath, headingText, file] of expectations) {
        await guest.goto(`${baseUrl}${urlPath}`, { waitUntil: 'domcontentloaded' });
        await guest.locator('h1').first().waitFor({ timeout: 10000 });
        const heading = await guest.locator('h1').first().innerText();
        assert(heading.includes(headingText), `${urlPath} 的首页标题不符合预期：${heading}`);
        await screenshot(guest, `${file}.png`);
      }
    });

    // ── 2. 访客在昼报科技频道看到页面主题广告 ─────────────────────────
    await step('访客在昼报科技频道看到科技推广并完成曝光确认', async () => {
      await guest.goto(`${baseUrl}/zhoubao/channel/tech`, { waitUntil: 'domcontentloaded' });
      const slot = guest.locator('[data-ad-slot="zhoubao_feed"]');
      await slot.scrollIntoViewIfNeeded();
      await waitForAdState(guest, 'zhoubao_feed', ['ad']);
      await guest.waitForTimeout(1400);
      const text = await slot.innerText();
      assert(text.includes('写代码，从第一个小作品开始'), `访客应看到科技推广，实际：${text.slice(0, 120)}`);
      assert(text.includes('广告'), '广告位必须明确标注“广告”');
      await screenshot(guest, 'zhoubao-channel-guest.png');
      await slot.locator('[data-ad-action="menu"]').click();
      await guest.locator('.ad-menu-panel button', { hasText: '为什么看到这条广告' }).click();
      await guest.locator('.why-card').waitFor();
      const why = await guest.locator('.why-card').innerText();
      assert(why.includes('科技数码'), '“为什么看到这条广告”应展示易懂的推荐理由');
      await screenshot(guest, 'why-this-ad.png');
      await guest.locator('.why-close').click();
    });

    // ── 3. 小林登录昼报：同一页看到财经推广，体现同页不同人 ───────────
    const linContext = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    const linPage = await linContext.newPage();
    watchPage(linPage, 'xiaolin');
    await step('小林登录后，同一频道看到财经推广（跨站兴趣生效）', async () => {
      const linEmail = await loginContent(linPage, baseUrl, 'zhoubao', '小林', 'login-content-email.png');
      assert(linEmail === 'xiaolin@zhitou.test', `小林应使用统一邮箱登录，实际：${linEmail}`);
      await linPage.goto(`${baseUrl}/zhoubao/channel/tech`, { waitUntil: 'domcontentloaded' });
      const slot = linPage.locator('[data-ad-slot="zhoubao_feed"]');
      await slot.scrollIntoViewIfNeeded();
      await waitForAdState(linPage, 'zhoubao_feed', ['ad']);
      await linPage.waitForTimeout(1300);
      const text = await slot.innerText();
      assert(text.includes('订阅每日财经简报'), `小林应看到财经推广，实际：${text.slice(0, 120)}`);
      await screenshot(linPage, 'zhoubao-channel-finance.png');
      await slot.locator('[data-ad-action="menu"]').click();
      await linPage.locator('.ad-menu-panel button', { hasText: '为什么看到这条广告' }).click();
      await linPage.locator('.why-card').waitFor();
      const why = await linPage.locator('.why-card').innerText();
      assert(why.includes('拾页') && why.includes('财经商业'), '推荐理由应说明拾页的行为来源');
      await linPage.locator('.why-close').click();

      // Click-through goes through the platform and opens the audited landing page.
      const [landing] = await Promise.all([
        linContext.waitForEvent('page'),
        slot.locator('[data-ad-action="click"]').click(),
      ]);
      watchPage(landing, 'landing');
      await landing.waitForLoadState('domcontentloaded');
      assert(/\/landing\/finance-weekly$/.test(landing.url()), `点击应经过平台跳转到落地页，实际：${landing.url()}`);
      await landing.locator('h1').first().waitFor();
      assert((await landing.locator('h1').first().innerText()).includes('每天十分钟读懂财经'), '落地页标题与广告计划不一致');
      await screenshot(landing, 'landing.png');
      await landing.close();
    });

    // ── 4. 小白的跨站行为：拾页试读 + 收藏 -> 昼报科技频道改推财经 ────
    const baiContext = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    const baiPage = await baiContext.newPage();
    watchPage(baiPage, 'xiaobai');
    await step('小白的有效期试读与收藏形成兴趣，另一站的广告随之改变', async () => {
      const shiyueEmail = await loginContent(baiPage, baseUrl, 'shiyue', '空白账号');
      await baiPage.goto(`${baseUrl}/shiyue/book/shiyue-finance-1`, { waitUntil: 'domcontentloaded' });
      await baiPage.locator('[data-testid="favorite"]').waitFor();
      await baiPage.locator('[data-testid="favorite"]').click();
      await baiPage.locator('[data-testid="favorite-note"]').waitFor();
      assert((await baiPage.locator('[data-testid="favorite-note"]').innerText()).includes('兴趣 +4'), '收藏应贡献 +4');

      await baiPage.locator('[data-testid="start-trial"]').click();
      await baiPage.locator('[data-testid="read-result"]').waitFor({ timeout: 30000 });
      assert((await baiPage.locator('[data-testid="read-result"]').innerText()).includes('+1'), '20 秒有效试读应贡献 +1');
      await screenshot(baiPage, 'shiyue-book-read.png');

      const zhoubaoEmail = await loginContent(baiPage, baseUrl, 'zhoubao', '空白账号');
      assert(shiyueEmail === zhoubaoEmail, '同一账号在三个站应使用同一邮箱登录');
      assert(zhoubaoEmail === 'xiaobai@zhitou.test', `空白账号应使用 xiaobai@zhitou.test，实际：${zhoubaoEmail}`);
      await baiPage.goto(`${baseUrl}/zhoubao/channel/tech`, { waitUntil: 'domcontentloaded' });
      const slot = baiPage.locator('[data-ad-slot="zhoubao_feed"]');
      await slot.scrollIntoViewIfNeeded();
      await waitForAdState(baiPage, 'zhoubao_feed', ['ad']);
      await baiPage.waitForTimeout(1300);
      const text = await slot.innerText();
      assert(text.includes('订阅每日财经简报'), `拾页的阅读与收藏应改变昼报科技频道的广告，实际：${text.slice(0, 120)}`);
      await screenshot(baiPage, 'zhoubao-channel-after-reading.png');
    });

    // ── 5. 管理后台：实验室、审核、历史与报表 ─────────────────────────
    const adminContext = await browser.newContext({ viewport: { width: 1500, height: 1080 } });
    const admin = await adminContext.newPage();
    watchPage(admin, 'admin');
    await step('管理员打开投放实验室：排除拾页贡献后结果立即改变', async () => {
      await loginAdmin(admin, baseUrl, '平台管理员', 'login-admin-email.png');
      await admin.goto(`${baseUrl}/admin/lab`, { waitUntil: 'domcontentloaded' });
      await admin.locator('.winner-card h3').waitFor({ timeout: 12000 });
      await admin.waitForTimeout(400);
      const winnerBefore = await admin.locator('.winner-card h3').innerText();
      assert(winnerBefore === '每天十分钟读懂财经', `默认实验室胜出计划应为财经周刊，实际：${winnerBefore}`);
      await screenshot(admin, 'admin-lab.png');
      await admin.locator('.site-toggle', { hasText: '拾页' }).click();
      await admin.waitForFunction(
        () => document.querySelector('.winner-card h3')?.textContent?.includes('零基础编程试听课'),
        undefined,
        { timeout: 12000 },
      );
      const comparison = await admin.locator('.comparison-banner').innerText();
      assert(comparison.includes('每天十分钟读懂财经') && comparison.includes('零基础编程试听课'), '应显示调整前后的对比');
      assert((await admin.locator('.winner-card h3').innerText()) === '零基础编程试听课', '排除拾页后应改推科技计划');
      await screenshot(admin, 'admin-lab-excluded.png');
      await admin.getByRole('button', { name: /恢复演示默认/ }).click();
      await admin.waitForFunction(
        () => document.querySelector('.winner-card h3')?.textContent?.includes('每天十分钟读懂财经'),
        undefined,
        { timeout: 12000 },
      );
    });

    await step('管理员在页面中暂停并恢复计划', async () => {
      await admin.goto(`${baseUrl}/admin/campaigns`, { waitUntil: 'domcontentloaded' });
      const row = admin.locator('.campaigns-table tbody tr', { hasText: '零基础编程试听课' });
      await row.locator('.row-link', { hasText: '查看' }).click();
      await admin.waitForURL(/\/admin\/campaigns\/\d+$/);
      await admin.locator('.hero-tags').waitFor();
      await admin.getByRole('button', { name: '暂停投放' }).click();
      await admin.waitForFunction(
        () => document.querySelector('.hero-tags')?.textContent?.includes('已暂停'),
        undefined,
        { timeout: 8000 },
      );
      await admin.getByRole('button', { name: '恢复投放' }).click();
      await admin.waitForFunction(
        () => document.querySelector('.hero-tags')?.textContent?.includes('投放中'),
        undefined,
        { timeout: 8000 },
      );
    });

    await step('后台报表、账本对账与决策记录可以回看', async () => {
      await admin.goto(`${baseUrl}/admin/reports`, { waitUntil: 'domcontentloaded' });
      await admin.locator('.report-table tbody tr').first().waitFor({ timeout: 12000 });
      const reportText = await admin.locator('.report-kpis').innerText();
      assert(/\d/.test(reportText), '报表应显示曝光/点击数字');
      await screenshot(admin, 'admin-reports.png');

      await admin.goto(`${baseUrl}/admin/decisions`, { waitUntil: 'domcontentloaded' });
      await admin.locator('.decision-row').first().waitFor({ timeout: 12000 });
      await admin.locator('.decision-row').first().click();
      await admin.locator('.decision-drawer').waitFor({ timeout: 8000 });
      await admin.waitForFunction(
        () => document.querySelector('.decision-drawer')?.textContent?.includes('候选计划与得分分解'),
        undefined,
        { timeout: 8000 },
      );
      const drawer = await admin.locator('.decision-drawer').innerText();
      assert(drawer.includes('候选计划与得分分解'), '决策明细应展示候选计划与得分分解');
      await screenshot(admin, 'admin-decision-drawer.png');
    });

    // ── 6. 移动端补充截图 ─────────────────────────────────────────────
    await step('移动端页面布局没有横向溢出', async () => {
      const mobileContext = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true });
      const mobile = await mobileContext.newPage();
      watchPage(mobile, 'mobile');
      for (const urlPath of ['/shiyue', '/zhoubao/channel/tech', '/shengyu/episode/shengyu-tech-1', '/admin/login']) {
        await mobile.goto(`${baseUrl}${urlPath}`, { waitUntil: 'domcontentloaded' });
        await mobile.waitForTimeout(350);
        const overflow = await mobile.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
        assert(overflow <= 2, `${urlPath} 在 390px 视口下出现横向溢出（${overflow}px）`);
      }
      await mobile.goto(`${baseUrl}/zhoubao/channel/tech`, { waitUntil: 'domcontentloaded' });
      await mobile.waitForTimeout(300);
      await screenshot(mobile, 'mobile-zhoubao-channel.png');
      await mobileContext.close();
    });

    if (consoleErrors.length) {
      throw new Error(`页面出现控制台错误：\n${consoleErrors.join('\n')}`);
    }
    console.log(`\nE2E 通过（${stepResults.length} 项），截图保存在 ${path.relative(ROOT, SCREENSHOT_DIR)}/`);
  } catch (error) {
    console.error('\nE2E 失败：', error.message);
    if (consoleErrors.length) console.error('控制台错误：\n' + consoleErrors.join('\n'));
    console.error(`服务日志：${path.relative(ROOT, TMP_LOG)}`);
    process.exitCode = 1;
  } finally {
    await browser?.close().catch(() => undefined);
    server.kill('SIGTERM');
    await new Promise((resolve) => {
      const timer = setTimeout(resolve, 4000);
      server.once('exit', () => {
        clearTimeout(timer);
        resolve();
      });
    });
    try {
      fs.closeSync(serverLog);
    } catch {
      // ignore
    }
  }
}

await main();
