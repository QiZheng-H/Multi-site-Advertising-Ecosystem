import { loadContentConfig } from '../content-server/config.js';
import { openDatabase } from './db.js';
import { seedDatabase } from './seed.js';
import { createCommerceServer } from './app.js';
import { formatBeijing } from '../core/time.js';

export function startCommerceSite() {
  const siteId = 'taobaobao';
  const config = loadContentConfig(siteId);
  const db = openDatabase(config.databasePath);
  if (config.seedIfEmpty) {
    const result = seedDatabase(db, { now: new Date() });
    if (result.seeded) {
      console.log(`[seed] 淘宝宝本地库已初始化：${result.summary.products} 件商品、${result.summary.users} 个本地账号。`);
    } else if (result.ensured?.admins > 0) {
      console.log('[seed] 淘宝宝本地库已补充电商管理员演示账号 admin@taobaobao.test。');
    }
  }
  const { server, services } = createCommerceServer({ db, config });
  const sessionTimer = setInterval(() => {
    try { services.auth.cleanupExpiredSessions(); } catch (error) { console.error('[taobaobao sessions] 清理过期会话失败', error); }
  }, 60 * 60 * 1000);
  sessionTimer.unref();
  server.on('error', (error) => {
    if (error.code === 'EADDRINUSE') console.error(`端口 ${config.port} 已被占用。请设置端口环境变量或关闭占用进程后重试。`);
    else console.error(error);
    process.exitCode = 1;
  });
  server.listen(config.port, config.host, () => {
    console.log('');
    console.log('淘宝宝 · 电商 已启动（taobaobao）');
    console.log(`  首页       ${config.publicBaseUrl}/`);
    console.log(`  商家后台   ${config.publicBaseUrl}/merchant`);
    console.log(`  管理后台   ${config.publicBaseUrl}/admin`);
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
    console.log(`\n[${signal}] 正在关闭 taobaobao…`);
    clearInterval(sessionTimer);
    server.close(() => { try { db.close(); } catch { /* ignore */ } process.exit(0); });
    setTimeout(() => process.exit(0), 3000).unref();
  }
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  return { server, services, db, config };
}
