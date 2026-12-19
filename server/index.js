import { loadConfig } from './config.js';
import { openDatabase } from './db.js';
import { seedDatabase } from './seed.js';
import { createAllianceServer } from './app.js';
import { formatBeijing } from './lib/time.js';

const config = loadConfig();
const db = openDatabase(config.databasePath);

if (config.seedIfEmpty && process.env.SEED_IF_EMPTY !== 'false') {
  const count = db.prepare('SELECT COUNT(*) AS c FROM users').get().c;
  if (count === 0) {
    const result = seedDatabase(db, { now: new Date() });
    if (result.seeded) {
      console.log(`[seed] 演示数据已初始化：${result.summary.content} 条内容、${result.summary.campaigns} 个计划、${result.summary.users} 个账号。`);
    }
  }
}

const { server, services } = createAllianceServer({ db, config });

const releaseTimer = setInterval(() => {
  try {
    const result = services.ads.releaseExpired(new Date());
    if (result.released > 0) {
      console.log(`[release] 已释放 ${result.released} 个过期预占，共 ${result.releasedCents} 分`);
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

server.on('error', (error) => {
  if (error.code === 'EADDRINUSE') {
    console.error(`端口 ${config.port} 已被占用。请设置 PORT 环境变量或关闭占用进程后重试。`);
  } else {
    console.error(error);
  }
  process.exitCode = 1;
});

server.listen(config.port, config.host, () => {
  const address = `http://localhost:${config.port}`;
  console.log('');
  console.log('知投 · 三站广告联盟 已启动');
  console.log(`  拾页 · 图书    ${address}/shiyue/`);
  console.log(`  昼报 · 新闻    ${address}/zhoubao/`);
  console.log(`  声屿 · 播客    ${address}/shengyu/`);
  console.log(`  联盟管理后台   ${address}/admin/login`);
  console.log(`  服务时间       ${formatBeijing(new Date())}（Asia/Shanghai）`);
  console.log(`  广告价格       CPM ¥${(config.cpmCents / 100).toFixed(2)}，每次有效曝光 ¥${(config.impressionPriceCents / 100).toFixed(2)}`);
  console.log('');
});

let shuttingDown = false;
function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`\n[${signal}] 正在关闭服务…`);
  clearInterval(releaseTimer);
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
