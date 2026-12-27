import fs from 'node:fs';
import { loadConfig as loadAdsConfig } from '../apps/ads/server/config.js';
import { openDatabase as openAdsDatabase } from '../apps/ads/server/db.js';
import { clearAllData as clearAds, seedDatabase as seedAds } from '../apps/ads/server/seed.js';
import { loadContentConfig } from '../packages/content-server/config.js';
import { openDatabase as openContentDatabase } from '../packages/content-server/db.js';
import { clearAllData as clearContent, seedDatabase as seedContent } from '../packages/content-server/seed.js';
import { openDatabase as openCommerceDatabase } from '../packages/commerce-server/db.js';
import { clearAllData as clearCommerce, seedDatabase as seedCommerce } from '../packages/commerce-server/seed.js';
import { CONTENT_SITE_IDS, MEDIA_SITE_IDS } from '../packages/core/defaults.js';

console.log('请先停止四个 Node 服务，再执行重置；本命令只直接操作本机四个 SQLite 文件。');
const now = new Date();

// Old-direction database files are not part of the v2 four-site ecosystem.
for (const legacy of ['shiyue', 'zhoubao', 'shengyu']) {
  for (const suffix of ['', '-wal', '-shm']) {
    const file = `data/${legacy}.sqlite${suffix}`;
    if (fs.existsSync(file)) fs.rmSync(file);
  }
}

const adsConfig = loadAdsConfig();
const adsDb = openAdsDatabase(adsConfig.databasePath);
try {
  clearAds(adsDb);
  const result = seedAds(adsDb, { now, config: adsConfig });
  console.log(`ads: ${adsConfig.databasePath} -> ${JSON.stringify(result.summary)}`);
} finally {
  adsDb.close();
}

// Taobaobao local database (products, reader accounts, merchant operator).
{
  const config = loadContentConfig('taobaobao');
  const db = openCommerceDatabase(config.databasePath);
  try {
    clearCommerce(db);
    const result = seedCommerce(db, { now });
    console.log(`taobaobao: ${config.databasePath} -> ${JSON.stringify(result.summary)}`);
  } finally {
    db.close();
  }
}

for (const siteId of MEDIA_SITE_IDS) {
  const config = loadContentConfig(siteId);
  const db = openContentDatabase(config.databasePath);
  try {
    clearContent(db);
    const result = seedContent(db, { siteId, now });
    console.log(`${siteId}: ${config.databasePath} -> ${JSON.stringify(result.summary)}`);
  } finally {
    db.close();
  }
}
