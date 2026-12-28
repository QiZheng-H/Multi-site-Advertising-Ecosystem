import { loadConfig } from './config.js';
import { openDatabase } from './db.js';
import { seedDatabase } from './seed.js';
import { createAdsServer } from './app.js';
import { formatBeijing } from '../../../packages/core/time.js';

const config = loadConfig();
const db = openDatabase(config.databasePath);

if (config.seedIfEmpty) {
  const count = db.prepare('SELECT COUNT(*) AS c FROM global_users').get().c;
  if (count === 0) {
    const result = seedDatabase(db, { now: new Date(), config });
    if (result.seeded) {
      console.log(
        `[seed] 广告库已初始化：${result.summary.admins} 个后台账号、${result.summary.readers} 个全局读者、${result.summary.productRefs} 个商品、${result.summary.contentRefs} 条媒体内容、${result.summary.campaigns} 个计划。`,
      );
    }
  }
}

const { server, services } = createAdsServer({ db, config });
const keyUpdates = services.siteAuth.syncKeys(config.siteKeys);
if (keyUpdates > 0) console.log(`[site-keys] 已按环境变量更新 ${keyUpdates} 个会员站点密钥哈希。`);
const baseUrlUpdates = services.siteAuth.syncBaseUrls(config.memberBaseUrls);
if (baseUrlUpdates > 0) console.log(`[member-urls] 已按环境变量更新 ${baseUrlUpdates} 个会员公开地址。`);

const releaseTimer = setInterval(() => {
  try {
    const result = services.ads.releaseExpired(new Date());
    if (result.released > 0) {
      console.log(
        `[release] 已释放 ${result.released} 个待曝光预占、${result.clickReservesReleased} 个点击预占，共 ${result.releasedCents} 分`,
      );
    }
  } catch (error) {
    console.error('[release] 释放过期预占失败', error);
  }
}, config.releaseIntervalMs);
releaseTimer.unref();

const sessionTimer = setInterval(() => {
  try {
    services.auth.cleanupExpiredSessions();
  } catch (error) {
    console.error('[sessions] 清理过期会话失败', error);
  }
}, 60 * 60 * 1000);
sessionTimer.unref();

const reviewCallbackTimer = setInterval(async () => {
  try {
    const result = await services.reviewNotifications.deliverPending();
    if (result.delivered > 0 || result.failed > 0) {
      console.log(`[review-callback] 已回调淘宝宝 ${result.delivered} 条审核结果，失败 ${result.failed} 条`);
    }
  } catch (error) {
    console.error('[review-callback] 重试审核结果回调失败', error);
  }
}, config.reviewCallbackIntervalMs);
reviewCallbackTimer.unref();

server.on('error', (error) => {
  if (error.code === 'EADDRINUSE') {
    console.error(`端口 ${config.port} 已被占用。请设置 PORT 环境变量或关闭占用进程后重试。`);
  } else {
    console.error(error);
  }
  process.exitCode = 1;
});

server.listen(config.port, config.host, () => {
  console.log('');
  console.log('知投广告平台已启动（ads）');
  console.log(`  管理后台   ${config.publicBaseUrl}/admin/login`);
  console.log(`  本机监听   http://${config.host}:${config.port}`);
  console.log(`  广告数据库 ${config.databasePath}`);
  console.log(`  服务时间   ${formatBeijing(new Date())}（Asia/Shanghai）`);
  console.log(`  计费      有效曝光 ¥${(config.impressionPriceCents / 100).toFixed(2)} / 首次有效点击 ¥${(config.clickPriceCents / 100).toFixed(2)}`);
  console.log('');
});

let shuttingDown = false;
function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`\n[${signal}] 正在关闭 ads…`);
  clearInterval(releaseTimer);
  clearInterval(sessionTimer);
  clearInterval(reviewCallbackTimer);
  server.close(() => {
    try {
      db.close();
    } catch {
      // ignore
    }
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 3000).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
