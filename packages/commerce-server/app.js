import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { ApiError, badRequest, forbidden, notFound, unauthorized } from '../core/errors.js';
import { getBearerToken } from '../content-server/bearer.js';
import { createAuthService } from '../content-server/auth.js';
import { createAdsClient } from '../content-server/ads-client.js';
import { createCatalogService } from './catalog.js';
import { createAdminService } from './admin.js';
import { createMerchantCampaignService } from './campaigns.js';
import { timingSafeSame } from '../core/security.js';

const BODY_LIMIT_BYTES = 1024 * 1024;
const CONTENT_TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon',
  '.woff2': 'font/woff2', '.map': 'application/json; charset=utf-8', '.txt': 'text/plain; charset=utf-8',
};

function compilePattern(pattern) {
  const keys = [];
  const source = pattern.split('/').map((part) => {
    if (part.startsWith(':')) { keys.push(part.slice(1)); return '([^/]+)'; }
    return part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }).join('/');
  return { regex: new RegExp(`^${source}$`), keys };
}
class Router {
  constructor() { this.routes = []; }
  add(method, pattern, handler) { const { regex, keys } = compilePattern(pattern); this.routes.push({ method, pattern, regex, keys, handler }); }
  match(method, pathname) {
    const normalized = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
    let pathMatched = false;
    for (const route of this.routes) {
      const match = route.regex.exec(normalized);
      if (!match) continue;
      pathMatched = true;
      if (route.method !== method) continue;
      const params = {};
      route.keys.forEach((key, index) => { params[key] = decodeURIComponent(match[index + 1]); });
      return { route, params };
    }
    if (pathMatched) return { methodNotAllowed: true };
    return null;
  }
}
function securityHeaders() {
  return {
    'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin',
    'X-Frame-Options': 'SAMEORIGIN', 'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  };
}
function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, { ...securityHeaders(), 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(body), 'Cache-Control': 'no-store' });
  res.end(body);
}
function sendHtml(res, status, html) {
  res.writeHead(status, { ...securityHeaders(), 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(html);
}
function errorPage(title, message) {
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><style>body{margin:0;font-family:-apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif;background:#f7f2ea;color:#26211c;display:grid;place-items:center;min-height:100vh}.box{max-width:520px;padding:40px;background:#fff;border-radius:20px;box-shadow:0 24px 70px rgba(50,35,20,.12);margin:24px}.eyebrow{font-size:12px;letter-spacing:.18em;color:#c2552e;text-transform:uppercase}h1{font-size:26px;margin:10px 0 14px}p{line-height:1.8;color:#6c6258}</style></head><body><div class="box"><div class="eyebrow">淘宝宝</div><h1>${title}</h1><p>${message}</p></div></body></html>`;
}
async function readJsonBody(req) {
  const chunks = []; let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > BODY_LIMIT_BYTES) throw new ApiError(413, 'PAYLOAD_TOO_LARGE', '请求体过大');
    chunks.push(chunk);
  }
  if (size === 0) return {};
  const contentType = String(req.headers['content-type'] || '');
  if (contentType && !contentType.toLowerCase().includes('application/json')) throw new ApiError(415, 'UNSUPPORTED_MEDIA_TYPE', '请求体需为 application/json');
  try {
    const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('not-object');
    return parsed;
  } catch {
    throw new ApiError(400, 'INVALID_JSON', '请求体不是有效的 JSON 对象');
  }
}
function safePath(root, relativePath) {
  const normalized = path.normalize(relativePath).replace(/^(\.\.(\/|\\|$))+/, '');
  const full = path.resolve(root, `.${path.sep}${normalized}`);
  const rootWithSep = path.resolve(root) + path.sep;
  if (!full.startsWith(rootWithSep) && full !== path.resolve(root)) return null;
  return full;
}
function mimeType(filePath) { return CONTENT_TYPES[path.extname(filePath).toLowerCase()] || 'application/octet-stream'; }
function tryResolveFile(roots, requestPath) {
  for (const root of roots) {
    if (!root) continue;
    let decoded;
    try { decoded = decodeURIComponent(requestPath); } catch { return null; }
    const full = safePath(root, decoded);
    if (!full) continue;
    try { const stat = fs.statSync(full); if (stat.isFile()) return { full, stat }; } catch { /* next */ }
  }
  return null;
}
function serveFile(req, res, file, cacheControl = 'public, max-age=3600') {
  res.writeHead(200, { ...securityHeaders(), 'Content-Type': mimeType(file.full), 'Content-Length': file.stat.size, 'Cache-Control': cacheControl, 'Last-Modified': file.stat.mtime.toUTCString() });
  if (req.method === 'HEAD') { res.end(); return; }
  fs.createReadStream(file.full).on('error', () => res.destroy()).pipe(res);
}
function requireUser(session) {
  if (!session) throw unauthorized();
  if (session.kind !== 'user' || !session.user) throw unauthorized('请先登录淘宝宝本地账号');
  return session;
}
function requireMerchant(session) {
  requireUser(session);
  if (session.user.role !== 'merchant') throw forbidden('只有淘宝宝商家操作员可以访问商家后台');
  return session;
}
function requireAdmin(session) {
  requireUser(session);
  if (session.user.role !== 'admin') throw forbidden('只有淘宝宝电商管理员可以访问管理后台');
  return session;
}
function requireReader(session) {
  requireUser(session);
  if (session.user.role !== 'reader') throw forbidden('只有淘宝宝用户账号可以使用该功能');
  return session;
}

function registerRoutes(router, services, config) {
  const { auth, catalog, ads, admin, campaigns } = services;

  async function ensureLinked(session) {
    if (session?.kind !== 'user' || !session.userId) return session;
    const row = auth.userRowById(session.userId);
    if (row && row.role === 'reader' && !row.global_uid) {
      try { await auth.linkLocalUser(row); } catch { /* local flow continues */ }
    }
    return session;
  }

  function requireOwnProduct(session, productId) {
    const product = catalog.getProduct(productId);
    if (product.ownerUserId !== session.userId) {
      throw forbidden('只能管理自己名下的商品');
    }
    return product;
  }

  function syncPayload(product) {
    return {
      name: product.name,
      category: product.category,
      topicId: product.topicId,
      description: product.description,
      priceCents: product.priceCents,
      imageUrl: product.imageUrl,
      detailPath: product.detailPath,
      status: product.status,
    };
  }

  async function syncProduct(productId) {
    const product = catalog.getProduct(productId);
    try {
      const snapshot = await ads.syncProduct(productId, syncPayload(product));
      const updated = catalog.markSync(productId, { ok: true });
      return { product: updated, snapshot, synced: true };
    } catch (error) {
      if (!(error instanceof ApiError) || error.code !== 'ADS_UNAVAILABLE') {
        const updated = catalog.markSync(productId, { ok: false, error: error.message || '同步失败' });
        return { product: updated, synced: false, error: error.message || '同步失败', code: error.code || 'SYNC_FAILED' };
      }
      const updated = catalog.markSync(productId, { ok: false, error: '广告服务暂时不可用' });
      return { product: updated, synced: false, degraded: true, error: '广告服务暂时不可用' };
    }
  }

  router.add('GET', '/api/health', () => ({ ok: true, time: new Date().toISOString(), service: 'zhitou-taobaobao', siteId: config.siteId }));
  router.add('GET', '/api/meta', async () => {
    const local = catalog.localMeta();
    try {
      const meta = await ads.request('GET', '/api/meta');
      return { ...meta, site: local.site, topics: local.topics, categories: local.categories, degraded: false };
    } catch (error) {
      if (error instanceof ApiError && error.code === 'ADS_UNAVAILABLE') {
        return { ...local, slots: [], degraded: true };
      }
      throw error;
    }
  });
  router.add('GET', '/api/products', ({ query }) => ({
    site: catalog.serializeSite(),
    topics: catalog.listTopics(),
    categories: catalog.listCategories(),
    products: catalog.listProducts({ topicId: query.topicId, category: query.category, q: query.q }),
  }));
  router.add('GET', '/api/products/:productId', ({ params }) => ({
    product: catalog.getProduct(params.productId),
    site: catalog.serializeSite(),
    topics: catalog.listTopics(),
  }));

  router.add('POST', '/api/auth/guest', () => {
    const guest = auth.createGuestSession();
    return { token: guest.token, session: { context: config.siteId, kind: 'guest', user: null } };
  });
  router.add('POST', '/api/auth/login', async ({ body }) => {
    if (body?.site && body.site !== config.siteId) throw badRequest('INVALID_CONTEXT', '登录域名与请求站点不一致');
    if (body?.context && body.context !== config.siteId) throw badRequest('INVALID_CONTEXT', '登录域名与请求站点不一致');
    const result = await auth.login(body);
    return { token: result.token, session: auth.publicSession(result.session) };
  });
  router.add('GET', '/api/auth/me', async ({ session }) => {
    if (!session) return { session: null };
    const enriched = await auth.enrichSession(session);
    return { session: auth.publicSession(enriched) };
  });
  router.add('POST', '/api/auth/logout', ({ session }) => auth.logout(session));

  router.add('POST', '/api/products/:productId/view', async ({ session, params, body }) => {
    requireUser(session);
    if (session.user.role !== 'reader') {
      return {
        counted: false,
        amount: 0,
        reason: session.user.role === 'merchant' ? 'MERCHANT_NOT_A_READER' : 'ADMIN_NOT_A_READER',
      };
    }
    await ensureLinked(session);
    const enriched = await auth.enrichSession(session);
    const eventId = typeof body.eventId === 'string' && body.eventId.trim() ? body.eventId.trim() : null;
    if (!eventId) throw badRequest('INVALID_INPUT', '缺少浏览事件 eventId');
    try {
      return await ads.recordProductView({
        localUserId: session.userId,
        eventId,
        productId: params.productId,
        action: 'view',
        occurredAt: body.occurredAt,
        consentVersion: enriched.user?.consentVersion ?? 1,
      });
    } catch (error) {
      if (error instanceof ApiError && error.code === 'ADS_UNAVAILABLE') {
        return { counted: false, amount: 0, degraded: true, reason: 'ADS_UNAVAILABLE' };
      }
      throw error;
    }
  });
  router.add('GET', '/api/me/interest', async ({ session }) => {
    requireReader(session);
    await ensureLinked(session);
    return ads.getInterest(session.userId);
  });
  router.add('PUT', '/api/me/personalization', async ({ session, body }) => {
    requireReader(session);
    await ensureLinked(session);
    const result = await ads.updatePersonalization({ ...body, localUserId: session.userId });
    const row = auth.userRowById(session.userId);
    return {
      user: auth.serializeLocalUser(row, {
        personalizationEnabled: result.enabled,
        consentVersion: result.consentVersion,
        preferencesUpdatedAt: result.preferencesUpdatedAt,
      }),
      cleared: result.cleared,
      consentVersion: result.consentVersion,
      enabled: result.enabled,
    };
  });

  // ── merchant backoffice (Taobaobao local merchant session) ──────────────
  router.add('GET', '/api/merchant/products', ({ session, query }) => {
    requireMerchant(session);
    return {
      site: catalog.serializeSite(),
      topics: catalog.listTopics(),
      categories: catalog.listCategories(),
      products: catalog.listProducts({
        includeInactive: true,
        ownerUserId: session.userId,
        topicId: query.topicId,
        category: query.category,
        q: query.q,
      }),
    };
  });
  router.add('POST', '/api/merchant/products', async ({ session, body }) => {
    requireMerchant(session);
    const created = catalog.createProduct(body, session.userId);
    return syncProduct(created.productId);
  });
  router.add('PUT', '/api/merchant/products/:productId', async ({ session, params, body }) => {
    requireMerchant(session);
    requireOwnProduct(session, params.productId);
    catalog.updateProduct(params.productId, body);
    return syncProduct(params.productId);
  });
  router.add('POST', '/api/merchant/products/:productId/status', async ({ session, params, body }) => {
    requireMerchant(session);
    requireOwnProduct(session, params.productId);
    catalog.setStatus(params.productId, body?.status);
    return syncProduct(params.productId);
  });
  router.add('POST', '/api/merchant/products/:productId/sync', async ({ session, params }) => {
    requireMerchant(session);
    requireOwnProduct(session, params.productId);
    return syncProduct(params.productId);
  });
  router.add('GET', '/api/merchant/options', async ({ session }) => {
    requireMerchant(session);
    const meta = await ads.request('GET', '/api/meta');
    return {
      topics: meta.topics,
      slots: meta.slots,
      pricing: meta.pricing,
      weights: meta.weights,
      interest: meta.interest,
      members: meta.members,
    };
  });
  router.add('GET', '/api/merchant/campaigns', async ({ session, query }) => {
    requireMerchant(session);
    return campaigns.listCampaigns(session, query);
  });
  router.add('GET', '/api/merchant/campaigns/:campaignId', async ({ session, params }) => {
    requireMerchant(session);
    return campaigns.getCampaign(session, params.campaignId);
  });
  router.add('POST', '/api/merchant/campaigns', async ({ session, body }) => {
    requireMerchant(session);
    return campaigns.createCampaign(session, body);
  });
  router.add('PUT', '/api/merchant/campaigns/:campaignId', async ({ session, params, body }) => {
    requireMerchant(session);
    return campaigns.updateCampaign(session, params.campaignId, body);
  });
  router.add('POST', '/api/merchant/campaigns/:campaignId/submit', async ({ session, params }) => {
    requireMerchant(session);
    return campaigns.submitCampaign(session, params.campaignId);
  });

  // ── ads → ecommerce review callback (server-to-server secret) ────────────
  router.add('POST', '/api/internal/ad-review-events', ({ req, body }) => {
    const provided = String(req.headers['x-review-callback-key'] || '');
    if (!timingSafeSame(provided, String(config.reviewCallbackSecret || ''))) {
      throw unauthorized('审核回调密钥无效');
    }
    return { ok: true, ...campaigns.applyReviewCallback(body?.campaign) };
  });

  // ── e-commerce admin (Taobaobao local admin session) ─────────────────────
  const adminActor = (session) => ({ id: session.userId, displayName: session.user.displayName });

  router.add('GET', '/api/admin/overview', ({ session }) => {
    requireAdmin(session);
    return admin.getOverview();
  });
  router.add('GET', '/api/admin/users', ({ session, query }) => {
    requireAdmin(session);
    return admin.listUsers(query);
  });
  router.add('POST', '/api/admin/users', ({ session, body }) => {
    requireAdmin(session);
    return admin.createUser(body, adminActor(session));
  });
  router.add('PATCH', '/api/admin/users/:userId', ({ session, params, body }) => {
    requireAdmin(session);
    return admin.updateUser(params.userId, body, adminActor(session));
  });
  router.add('POST', '/api/admin/users/:userId/status', ({ session, params, body }) => {
    requireAdmin(session);
    return admin.setUserStatus(params.userId, body?.status, adminActor(session));
  });
  router.add('POST', '/api/admin/users/:userId/reset-password', ({ session, params, body }) => {
    requireAdmin(session);
    return admin.resetUserPassword(params.userId, body?.password, adminActor(session));
  });
  router.add('GET', '/api/admin/products', ({ session, query }) => {
    requireAdmin(session);
    return admin.listProducts(query);
  });
  router.add('POST', '/api/admin/products/:productId/status', async ({ session, params, body }) => {
    requireAdmin(session);
    const before = catalog.getProduct(params.productId);
    catalog.setStatus(params.productId, body?.status);
    const result = await syncProduct(params.productId);
    admin.recordAudit({
      actor: adminActor(session),
      action: 'PRODUCT_STATUS',
      targetType: 'product',
      targetId: params.productId,
      summary: `将商品「${before.name}」设为${body?.status === 'active' ? '上架' : '下架'}`,
    });
    return result;
  });
  router.add('POST', '/api/admin/products/:productId/sync', async ({ session, params }) => {
    requireAdmin(session);
    const before = catalog.getProduct(params.productId);
    const result = await syncProduct(params.productId);
    admin.recordAudit({
      actor: adminActor(session),
      action: 'PRODUCT_SYNC',
      targetType: 'product',
      targetId: params.productId,
      summary: `重试同步商品「${before.name}」：${result.synced ? '成功' : '失败'}`,
    });
    return result;
  });
  router.add('GET', '/api/admin/audit-logs', ({ session, query }) => {
    requireAdmin(session);
    return { logs: admin.listAuditLogs(query.limit) };
  });
}

export function createCommerceServer({ db, config, now = () => new Date(), services, serveStatic = config.serveStatic }) {
  let resolved = services;
  if (!resolved) {
    const ads = createAdsClient({ config });
    const auth = createAuthService({ db, config, now, ads });
    const catalog = createCatalogService({ db, config, now });
    const admin = createAdminService({ db, catalog, now });
    const campaigns = createMerchantCampaignService({ db, config, now, ads, catalog });
    resolved = { ads, auth, catalog, admin, campaigns };
  }
  const router = new Router();
  registerRoutes(router, resolved, config);
  const distDir = config.webDir;
  const publicDir = config.publicFallbackDir;
  const hasDist = fs.existsSync(path.join(distDir, 'index.html'));

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
      const pathname = url.pathname;
      const method = req.method || 'GET';
      if (method === 'OPTIONS') {
        res.writeHead(204, { ...securityHeaders(), 'Access-Control-Allow-Origin': req.headers.origin || '*', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS' });
        res.end();
        return;
      }
      if (pathname.startsWith('/api/')) {
        const token = getBearerToken(req);
        const session = token ? resolved.auth.authenticate(token) : null;
        const body = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method) ? await readJsonBody(req) : {};
        const matched = router.match(method, pathname);
        if (!matched) { sendJson(res, 404, { error: { code: 'NOT_FOUND', message: '接口不存在' } }); return; }
        if (matched.methodNotAllowed) { sendJson(res, 405, { error: { code: 'METHOD_NOT_ALLOWED', message: '请求方法不被允许' } }); return; }
        const query = Object.fromEntries(url.searchParams.entries());
        const result = await matched.route.handler({ req, res, params: matched.params, query, body, session, token });
        if (result === undefined) sendJson(res, 200, { ok: true });
        else sendJson(res, result?.httpStatus || 200, result);
        return;
      }
      if (!serveStatic) { sendJson(res, 404, { error: { code: 'NOT_FOUND', message: '未找到资源' } }); return; }
      if (method !== 'GET' && method !== 'HEAD') { sendJson(res, 405, { error: { code: 'METHOD_NOT_ALLOWED', message: '请求方法不被允许' } }); return; }
      if (pathname.startsWith('/media/')) {
        const file = tryResolveFile([distDir, publicDir], pathname);
        if (file) serveFile(req, res, file, 'public, max-age=86400');
        else sendJson(res, 404, { error: { code: 'NOT_FOUND', message: '媒体文件不存在' } });
        return;
      }
      if (pathname.startsWith('/assets/') || pathname === '/favicon.svg' || pathname === '/favicon.ico') {
        const file = tryResolveFile([distDir, publicDir], pathname);
        if (file) serveFile(req, res, file, pathname.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'public, max-age=86400');
        else sendJson(res, 404, { error: { code: 'NOT_FOUND', message: '资源不存在' } });
        return;
      }
      if (!hasDist) { sendHtml(res, 503, errorPage('前端尚未构建', '请在项目根目录运行 npm run build:taobaobao，然后刷新本页。')); return; }
      const indexFile = tryResolveFile([distDir], '/index.html');
      if (!indexFile) { sendHtml(res, 503, errorPage('前端入口缺失', '未找到 apps/taobaobao/web/dist/index.html。')); return; }
      serveFile(req, res, indexFile, 'no-store');
    } catch (error) {
      if (error instanceof ApiError) {
        sendJson(res, error.status, { error: { code: error.code, message: error.message, ...(error.details !== undefined ? { details: error.details } : {}) } });
        return;
      }
      console.error('[taobaobao api] unexpected error', error);
      if (res.headersSent) { res.destroy(); return; }
      sendJson(res, 500, { error: { code: 'INTERNAL_ERROR', message: '服务器内部错误' } });
    }
  });
  return { server, services: resolved, db };
}
