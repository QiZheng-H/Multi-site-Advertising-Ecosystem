import { loadConfig as loadAdsConfig } from '../apps/ads/server/config.js';
import { openDatabase as openAdsDatabase } from '../apps/ads/server/db.js';
import { seedDatabase as seedAds } from '../apps/ads/server/seed.js';
import { createAdsServer } from '../apps/ads/server/app.js';
import { loadContentConfig } from '../packages/content-server/config.js';
import { openDatabase as openContentDatabase } from '../packages/content-server/db.js';
import { seedDatabase as seedContent } from '../packages/content-server/seed.js';
import { createContentServer } from '../packages/content-server/app.js';
import { openDatabase as openCommerceDatabase } from '../packages/commerce-server/db.js';
import { seedDatabase as seedCommerce } from '../packages/commerce-server/seed.js';
import { createCommerceServer } from '../packages/commerce-server/app.js';
import { DEV_SITE_KEYS, MEDIA_SITE_IDS } from '../packages/core/defaults.js';
import { normalizeEmail } from '../packages/core/security.js';

export const TEST_NOW = new Date('2026-12-16T01:30:00+08:00');

/** Boot the ads authority plus Taobaobao, bilili and weibobo BFFs on ephemeral loopback ports. */
export async function createTestEnvironment(options = {}) {
  const { seed = true, seedNow = TEST_NOW, clock: providedClock = null, serveStatic = false } = options;
  const clock = providedClock || { value: new Date(seedNow) };
  const nowFn = () => new Date(clock.value);
  const adsConfig = loadAdsConfig({
    port: 0,
    host: '127.0.0.1',
    publicBaseUrl: 'http://127.0.0.1:0',
    databasePath: ':memory:',
    serveStatic,
    siteKeys: DEV_SITE_KEYS,
    ...(options.adsOverrides || {}),
  });
  const adsDb = openAdsDatabase(':memory:');
  if (seed) seedAds(adsDb, { now: seedNow, config: adsConfig });
  const ads = createAdsServer({ db: adsDb, config: adsConfig, now: nowFn, serveStatic });
  await new Promise((resolve) => ads.server.listen(0, '127.0.0.1', resolve));
  const adsBase = `http://127.0.0.1:${ads.server.address().port}`;
  adsConfig.publicBaseUrl = adsBase;

  const sites = {};
  // Taobaobao: commerce BFF + local product DB.
  {
    const siteId = 'taobaobao';
    const config = loadContentConfig(siteId, {
      port: 0, host: '127.0.0.1', publicBaseUrl: 'http://127.0.0.1:0',
      adsBaseUrl: adsBase, databasePath: ':memory:', serveStatic, syncContentRef: false,
    });
    const db = openCommerceDatabase(':memory:');
    if (seed) seedCommerce(db, { now: seedNow });
    const instance = createCommerceServer({ db, config, now: nowFn, serveStatic });
    await new Promise((resolve) => instance.server.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${instance.server.address().port}`;
    config.publicBaseUrl = base;
    sites[siteId] = { base, config, db, server: instance.server, services: instance.services };
  }
  // The two media BFFs.
  for (const siteId of MEDIA_SITE_IDS) {
    const config = loadContentConfig(siteId, {
      port: 0, host: '127.0.0.1', publicBaseUrl: 'http://127.0.0.1:0',
      adsBaseUrl: adsBase, databasePath: ':memory:', serveStatic,
      syncContentRef: false, contentSyncIntervalMs: 60 * 60 * 1000,
    });
    const db = openContentDatabase(':memory:');
    if (seed) seedContent(db, { siteId, now: seedNow });
    const instance = createContentServer({ db, config, now: nowFn, serveStatic });
    await new Promise((resolve) => instance.server.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${instance.server.address().port}`;
    config.publicBaseUrl = base;
    sites[siteId] = { base, config, db, server: instance.server, services: instance.services };
  }

  // Align seeded absolute URLs with the ephemeral test ports so browser
  // clicks land on this test's Taobaobao instance.
  const baseUrls = Object.fromEntries(Object.entries(sites).map(([id, site]) => [id, site.base]));
  adsConfig.memberBaseUrls = baseUrls;
  ads.services.siteAuth.syncBaseUrls(baseUrls);
  const oldTaobaoBase = 'http://127.0.0.1:3001';
  const products = adsDb.prepare('SELECT product_id, image_url, landing_url FROM product_ref').all();
  for (const product of products) {
    const nextLanding = `${baseUrls.taobaobao}/products/${product.product_id}`;
    const nextImage = product.image_url.startsWith(oldTaobaoBase)
      ? `${baseUrls.taobaobao}${product.image_url.slice(oldTaobaoBase.length)}`
      : product.image_url;
    adsDb.prepare('UPDATE product_ref SET landing_url = ?, image_url = ? WHERE product_id = ?').run(nextLanding, nextImage, product.product_id);
  }
  adsDb.exec(`UPDATE campaign_creatives SET landing_url = (SELECT p.landing_url FROM product_ref p JOIN campaigns c ON c.product_id = p.product_id WHERE c.id = campaign_creatives.campaign_id), image_url = (SELECT p.image_url FROM product_ref p JOIN campaigns c ON c.product_id = p.product_id WHERE c.id = campaign_creatives.campaign_id)`);

  async function rawCall(base, path, { token, method = 'GET', body, headers = {}, redirect = 'manual' } = {}) {
    const response = await fetch(`${base}${path}`, {
      method,
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...headers,
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      redirect,
    });
    const text = await response.text();
    let data = null;
    if (text) {
      try { data = JSON.parse(text); } catch { data = text; }
    }
    return { status: response.status, data, headers: response.headers };
  }

  async function call(target, path, options = {}) {
    return rawCall(target === 'ads' ? adsBase : sites[target].base, path, options);
  }

  async function login(site, identifier, password) {
    const identifierText = String(identifier);
    const email = identifierText.includes('@')
      ? identifierText.trim().toLowerCase()
      : `${identifierText.trim().toLowerCase()}@zhitou.test`;
    const result = await call(site, '/api/auth/login', {
      method: 'POST',
      body: { site, email, password: password || 'demo123' },
    });
    if (result.status !== 200) {
      throw new Error(`login failed ${site}/${identifier}: ${result.status} ${JSON.stringify(result.data)}`);
    }
    return result.data.token;
  }

  async function loginMerchant() {
    const result = await call('taobaobao', '/api/auth/login', {
      method: 'POST',
      body: { site: 'taobaobao', email: 'merchant@taobaobao.test', password: 'demo123' },
    });
    if (result.status !== 200) throw new Error(`merchant login failed: ${result.status}`);
    return result.data.token;
  }

  async function loginShopAdmin(password = 'admin123') {
    const result = await call('taobaobao', '/api/auth/login', {
      method: 'POST',
      body: { site: 'taobaobao', email: 'admin@taobaobao.test', password },
    });
    if (result.status !== 200) {
      throw new Error(`shop admin login failed: ${result.status} ${JSON.stringify(result.data)}`);
    }
    return result.data.token;
  }

  async function adminLogin(identifier = 'admin', password) {
    const identifierText = String(identifier);
    const email = identifierText.includes('@')
      ? identifierText.trim().toLowerCase()
      : `${identifierText.trim().toLowerCase()}@zhitou.test`;
    const result = await call('ads', '/api/auth/login', {
      method: 'POST',
      body: { site: 'admin', email, password: password || (identifierText === 'admin' ? 'admin123' : 'demo123') },
    });
    if (result.status !== 200) {
      throw new Error(`admin login failed ${identifier}: ${result.status} ${JSON.stringify(result.data)}`);
    }
    return result.data.token;
  }

  async function adminCall(path, options = {}) {
    const adminToken = options.token || (await adminLogin());
    return call('ads', path, { ...options, token: adminToken });
  }

  async function guest(site) {
    const result = await call(site, '/api/auth/guest', { method: 'POST', body: {} });
    if (result.status !== 200) throw new Error(`guest failed: ${result.status}`);
    return result.data.token;
  }

  function withSiteHeaders(siteId, headers = {}) {
    return {
      'X-Site-Id': siteId,
      'X-Site-Key': adsConfig.siteKeys[siteId],
      ...headers,
    };
  }

  function siteApi(siteId, path, options = {}) {
    return rawCall(adsBase, path, { ...options, headers: withSiteHeaders(siteId, options.headers) });
  }

  async function close() {
    const closeServer = (server) =>
      new Promise((resolve) => {
        if (!server.listening) { resolve(); return; }
        server.close(resolve);
        server.closeAllConnections?.();
      });
    await Promise.all([
      closeServer(ads.server),
      ...Object.values(sites).map(({ server }) => closeServer(server)),
    ]);
    try { adsDb.close(); } catch { /* ignore */ }
    for (const { db } of Object.values(sites)) {
      try { db.close(); } catch { /* ignore */ }
    }
  }

  return {
    adsBase,
    adsServer: ads.server,
    adsConfig,
    adsDb,
    adsServices: ads.services,
    sites,
    clock,
    seedNow,
    call,
    rawCall,
    adminCall,
    adminLogin,
    login,
    loginMerchant,
    loginShopAdmin,
    guest,
    siteApi,
    withSiteHeaders,
    close,
    setNow(date) { clock.value = new Date(date); },
    advanceMs(ms) { clock.value = new Date(clock.value.getTime() + ms); },
  };
}

export const TEST_PRODUCT_ID = 'tb_p_003';
