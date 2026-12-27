import { loadContentConfig } from './config.js';
import { openDatabase } from './db.js';
import { seedDatabase } from './seed.js';
import { createContentServer } from './app.js';
import { formatBeijing } from '../core/time.js';
import { CONTENT_SITE_PORTS, DEV_SITE_KEYS } from '../core/defaults.js';

const SITE_LABELS = {
  bilili: 'bilili · 视频',
  weibobo: '微博博 · 图文',
};

export function startContentSite(siteId) {
  const config = loadContentConfig(siteId);
  const db = openDatabase(config.databasePath);
  if (config.seedIfEmpty) {
    if (db.prepare('SELECT COUNT(*) AS c FROM users').get().c === 0) {
      const result = seedDatabase(db, { siteId, now: new Date() });
      if (result.seeded) {
        console.log(
          `[seed] ${siteId} 本地库已初始化：${result.summary.content} 条媒体内容、${result.summary.users} 个本地读者账号。`,
        );
      }
    }
  }

  const { server, services } = createContentServer({ db, config });
  if (config.siteKey === DEV_SITE_KEYS[siteId]) {
    console.warn(`[dev] ${siteId} 正在使用开发默认 SITE_KEY；生产环境必须在 .env 中替换。`);
  }

  let lastSyncOk = false;
  let lastSyncFailedLogged = false;
  async function syncContentRef() {
    if (!config.syncContentRef) return;
    try {
      const result = await services.ads.syncContentRef(services.catalog.contentRefItems());
      const topicChanges = services.catalog.applyTopicOverrides(result?.refs);
      if (!lastSyncOk && process.env.CONTENT_SYNC_LOG !== 'silent') {
        console.log(`[content_ref] ${siteId} 已同步 ${result.synced} 条到广告服务。`);
      }
      if (topicChanges > 0) {
        console.log(`[topic_mappings] ${siteId} 已应用 ${topicChanges} 条后台主题映射更新。`);
      }
      lastSyncOk = true;
      lastSyncFailedLogged = false;
    } catch (error) {
      if ((!lastSyncFailedLogged || lastSyncOk) && process.env.CONTENT_SYNC_LOG !== 'silent') {
        console.warn(`[content_ref] ${siteId} 暂时无法同步广告服务（${error.code || error.message}），稍后重试。`);
      }
      lastSyncFailedLogged = true;
      lastSyncOk = false;
    }
  }
  const syncTimer = setInterval(() => void syncContentRef(), config.contentSyncIntervalMs);
  syncTimer.unref();
  // Give the sibling ads process a moment to bind when all four are started
  // together; a failure still retries on the periodic timer.
  setTimeout(() => void syncContentRef(), 1500).unref();

  const sessionTimer = setInterval(() => {
    try {
      services.auth.cleanupExpiredSessions();
    } catch (error) {
      console.error(`[${siteId} sessions] 清理过期会话失败`, error);
    }
  }, 60 * 60 * 1000);
  sessionTimer.unref();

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
    console.log(`${SITE_LABELS[siteId]} 已启动（${siteId}）`);
    console.log(`  内容首页   ${config.publicBaseUrl}/`);
    console.log(`  登录入口   ${config.publicBaseUrl}/login`);
    console.log(`  本机监听   http://${config.host}:${config.port}`);
    console.log(`  本地数据库 ${config.databasePath}`);
    console.log(`  广告服务   ${config.adsBaseUrl}`);
    console.log(`  服务时间   ${formatBeijing(new Date())}（Asia/Shanghai）`);
    console.log('');
  });

  let shuttingDown = false;
  function shutdown(signal) {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`\n[${signal}] 正在关闭 ${siteId}…`);
    clearInterval(syncTimer);
    clearInterval(sessionTimer);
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
  return { server, services, db, config };
}

export { CONTENT_SITE_PORTS };
