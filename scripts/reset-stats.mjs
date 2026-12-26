import { loadConfig } from '../apps/ads/server/config.js';
import { openDatabase, transaction } from '../apps/ads/server/db.js';

const config = loadConfig();
const db = openDatabase(config.databasePath);
try {
  const result = transaction(db, () => {
    const counts = {
      deliveries: db.prepare('SELECT COUNT(*) AS c FROM ad_deliveries').get().c,
      requests: db.prepare('SELECT COUNT(*) AS c FROM ad_requests').get().c,
      ledger: db.prepare('SELECT COUNT(*) AS c FROM billing_ledger').get().c,
    };
    db.exec('DELETE FROM billing_ledger;');
    db.exec('DELETE FROM ad_requests;');
    db.exec('DELETE FROM ad_feedback;');
    db.exec('DELETE FROM ad_deliveries;');
    db.exec('DELETE FROM campaign_frequency;');
    db.exec('UPDATE campaigns SET spent_cents = 0, impression_reserved_cents = 0, click_reserved_cents = 0;');
    return counts;
  });
  console.log('已清空广告投放统计与预算占用（保留内容引用、账号、画像和计划配置）：');
  console.log(`  清除投放 ${result.deliveries} 条、请求 ${result.requests} 条、流水 ${result.ledger} 条`);
  console.log('  计划已花费与预占已归零。需要连内容与账号一起重置时请运行 npm run reset-demo。');
} finally {
  db.close();
}
