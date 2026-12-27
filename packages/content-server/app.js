import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import {
  ApiError,
  badRequest,
  unauthorized,
} from '../core/errors.js';
import { getBearerToken } from './bearer.js';
import { createAuthService } from './auth.js';
import { createCatalogService } from './catalog.js';
import { createAdsClient } from './ads-client.js';

const BODY_LIMIT_BYTES = 1024 * 1024;
const CONTENT_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.ogg': 'audio/ogg',
  '.woff2': 'font/woff2',
  '.map': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
};

function compilePattern(pattern) {
  const keys = [];
  const source = pattern
    .split('/')
    .map((part) => {
      if (part.startsWith(':')) {
        keys.push(part.slice(1));
        return '([^/]+)';
      }
      return part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    })
    .join('/');
  return { regex: new RegExp(`^${source}$`), keys };
}

class Router {
  constructor() {
    this.routes = [];
  }
  add(method, pattern, handler) {
    const { regex, keys } = compilePattern(pattern);
    this.routes.push({ method, pattern, regex, keys, handler });
  }
  match(method, pathname) {
    const normalized = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
    let pathMatched = false;
    for (const route of this.routes) {
      const match = route.regex.exec(normalized);
      if (!match) continue;
      pathMatched = true;
      if (route.method !== method) continue;
      const params = {};
      route.keys.forEach((key, index) => {
        params[key] = decodeURIComponent(match[index + 1]);
      });
      return { route, params };
    }
    if (pathMatched) return { methodNotAllowed: true };
    return null;
  }
}

function securityHeaders() {
  return {
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'X-Frame-Options': 'SAMEORIGIN',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  };
}

function sendJson(res, status, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    ...securityHeaders(),
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(body);
}

function sendHtml(res, status, html) {
  res.writeHead(status, {
    ...securityHeaders(),
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(html);
}

function errorPage(title, message) {
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><style>body{margin:0;font-family:-apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif;background:#f6f3ed;color:#24211d;display:grid;place-items:center;min-height:100vh}.box{max-width:520px;padding:40px;background:#fff;border-radius:20px;box-shadow:0 24px 70px rgba(50,35,20,.12);margin:24px}.eyebrow{font-size:12px;letter-spacing:.18em;color:#b35732;text-transform:uppercase}h1{font-size:26px;margin:10px 0 14px}p{line-height:1.8;color:#6c6258}</style></head><body><div class="box"><div class="eyebrow">知投 · 媒体站</div><h1>${title}</h1><p>${message}</p></div></body></html>`;
}

async function readJsonBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > BODY_LIMIT_BYTES) throw new ApiError(413, 'PAYLOAD_TOO_LARGE', '请求体过大');
    chunks.push(chunk);
  }
  if (size === 0) return {};
  const contentType = String(req.headers['content-type'] || '');
  if (contentType && !contentType.toLowerCase().includes('application/json')) {
    throw new ApiError(415, 'UNSUPPORTED_MEDIA_TYPE', '请求体需为 application/json');
  }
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

function mimeType(filePath) {
  return CONTENT_TYPES[path.extname(filePath).toLowerCase()] || 'application/octet-stream';
}

function tryResolveFile(roots, requestPath) {
  for (const root of roots) {
    if (!root) continue;
    let decoded;
    try {
      decoded = decodeURIComponent(requestPath);
    } catch {
      return null;
    }
    const full = safePath(root, decoded);
    if (!full) continue;
    try {
      const stat = fs.statSync(full);
      if (stat.isFile()) return { full, stat };
    } catch {
      // try next root
    }
  }
  return null;
}

function serveFile(req, res, file, cacheControl = 'public, max-age=3600') {
  res.writeHead(200, {
    ...securityHeaders(),
    'Content-Type': mimeType(file.full),
    'Content-Length': file.stat.size,
    'Cache-Control': cacheControl,
    'Last-Modified': file.stat.mtime.toUTCString(),
  });
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  fs.createReadStream(file.full).on('error', () => res.destroy()).pipe(res);
}

function requireUser(session) {
  if (!session) throw unauthorized();
  if (session.kind !== 'user' || !session.user) throw unauthorized('请先登录本地账号');
  return session;
}

function registerRoutes(router, services, config) {
  const { auth, catalog, ads } = services;

  async function ensureLinked(session) {
    if (session?.kind !== 'user' || !session.userId || session.user?.globalUid) return session;
    const row = auth.userRowById(session.userId);
    if (row && !row.global_uid) await auth.linkLocalUser(row);
    return session;
  }

  router.add('GET', '/api/health', () => ({
    ok: true,
    time: new Date().toISOString(),
    service: `zhitou-${config.siteId}`,
    siteId: config.siteId,
    site: config.siteId,
  }));
  router.add('GET', '/api/meta', async () => {
    try {
      const meta = await ads.request('GET', '/api/meta');
      return { ...meta, site: catalog.serializeSite(), degraded: false };
    } catch (error) {
      if (error instanceof ApiError && error.code === 'ADS_UNAVAILABLE') {
        return { ...catalog.localMeta(), degraded: true, slots: [] };
      }
      throw error;
    }
  });
  router.add('GET', '/api/content', ({ query }) => {
    if (query.site && query.site !== config.siteId) {
      throw badRequest('INVALID_SITE', '只能读取本站内容');
    }
    return catalog.getContentList({ topicId: query.topicId, type: query.type, q: query.q });
  });
  router.add('GET', '/api/content/:contentId', async ({ params, session }) => {
    let effectiveSession = session;
    if (session?.kind === 'user' && session.userId) {
      try {
        effectiveSession = await auth.enrichSession(session);
      } catch {
        effectiveSession = session;
      }
    }
    return catalog.getContentDetail(params.contentId, effectiveSession);
  });

  router.add('POST', '/api/auth/guest', () => {
    const guest = auth.createGuestSession();
    return { token: guest.token, session: guest.session };
  });
  router.add('POST', '/api/auth/login', async ({ body }) => {
    if (body?.site && body.site !== config.siteId) {
      throw badRequest('INVALID_CONTEXT', '登录域名与请求站点不一致');
    }
    if (body?.context && body.context !== config.siteId) {
      throw badRequest('INVALID_CONTEXT', '登录域名与请求站点不一致');
    }
    const result = await auth.login(body);
    return { token: result.token, session: auth.publicSession(result.session) };
  });
  router.add('GET', '/api/auth/me', async ({ session }) => {
    if (!session) return { session: null };
    const enriched = await auth.enrichSession(session);
    return { session: auth.publicSession(enriched) };
  });
  router.add('POST', '/api/auth/logout', ({ session }) => auth.logout(session));

  router.add('GET', '/api/me/interest', async ({ session }) => {
    requireUser(session);
    await ensureLinked(session);
    return ads.getInterest(session.userId);
  });
  router.add('PUT', '/api/me/personalization', async ({ session, body }) => {
    requireUser(session);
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

  router.add('POST', '/api/ads/decide', async ({ session, body }) => {
    if (!session) throw unauthorized();
    await ensureLinked(session);
    const forward = {
      ...body,
      siteSessionId: session.id,
      ...(session.kind === 'user' ? { localUserId: session.userId } : { localUserId: undefined }),
    };
    try {
      return await ads.decide(forward);
    } catch (error) {
      if (!(error instanceof ApiError) || error.code !== 'ADS_UNAVAILABLE') throw error;
      const fallback = catalog.getFallback(body?.contentId);
      return {
        decisionNo: null,
        requestId: body?.requestId || null,
        filled: false,
        ad: null,
        reasons: ['广告服务暂时不可用，已展示站内自有推荐'],
        fallback,
        fallbackKind: 'inhouse',
        degraded: true,
      };
    }
  });
  router.add('POST', '/api/ads/impressions', async ({ session, body }) => {
    if (!session) throw unauthorized();
    await ensureLinked(session);
    return ads.confirmImpression({
      ...body,
      siteSessionId: session.id,
      ...(session.kind === 'user' ? { localUserId: session.userId } : { localUserId: undefined }),
    });
  });
  router.add('POST', '/api/ads/feedback', async ({ session, body }) => {
    if (!session) throw unauthorized();
    await ensureLinked(session);
    return ads.feedback({
      ...body,
      siteSessionId: session.id,
      ...(session.kind === 'user' ? { localUserId: session.userId } : { localUserId: undefined }),
    });
  });
  router.add('POST', '/api/ads/clicks', async ({ session, body }) => {
    if (!session) throw unauthorized();
    await ensureLinked(session);
    return ads.click({
      ...body,
      siteSessionId: session.id,
      ...(session.kind === 'user' ? { localUserId: session.userId } : { localUserId: undefined }),
    });
  });
  router.add('GET', '/api/ads/click/:deliveryToken', async ({ session, params }) => {
    if (!session) throw unauthorized('请先打开本站页面（需要有站点会话）再点击广告');
    await ensureLinked(session);
    const result = await ads.click({
      deliveryToken: params.deliveryToken,
      siteSessionId: session.id,
      ...(session.kind === 'user' ? { localUserId: session.userId } : { localUserId: undefined }),
    });
    return { redirect: result.landingUrl, status: 302 };
  });
}

/**
 * One content-site BFF process. It owns only that site's SQLite file. All
 * personalization/ads writes are forwarded with the server-held site key.
 */
export function createContentServer({
  db,
  config,
  now = () => new Date(),
  services,
  serveStatic = config.serveStatic,
}) {
  let resolvedServices = services;
  if (!resolvedServices) {
    const ads = createAdsClient({ config });
    const auth = createAuthService({ db, config, now, ads });
    const catalog = createCatalogService({ db, config });
    resolvedServices = { ads, auth, catalog };
  }
  const router = new Router();
  registerRoutes(router, resolvedServices, config);
  const distDir = config.webDir;
  const publicDir = config.publicFallbackDir;
  const hasDist = fs.existsSync(path.join(distDir, 'index.html'));

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
      const pathname = url.pathname;
      const method = req.method || 'GET';

      if (method === 'OPTIONS') {
        res.writeHead(204, {
          ...securityHeaders(),
          'Access-Control-Allow-Origin': req.headers.origin || '*',
          'Access-Control-Allow-Headers': 'Authorization, Content-Type',
          'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
        });
        res.end();
        return;
      }

      if (pathname.startsWith('/api/')) {
        const token = getBearerToken(req);
        const session = token ? resolvedServices.auth.authenticate(token) : null;
        const body = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method) ? await readJsonBody(req) : {};
        const matched = router.match(method, pathname);
        if (!matched) {
          sendJson(res, 404, { error: { code: 'NOT_FOUND', message: '接口不存在' } });
          return;
        }
        if (matched.methodNotAllowed) {
          sendJson(res, 405, { error: { code: 'METHOD_NOT_ALLOWED', message: '请求方法不被允许' } });
          return;
        }
        const query = Object.fromEntries(url.searchParams.entries());
        const result = await matched.route.handler({
          req,
          res,
          params: matched.params,
          query,
          body,
          session,
          token,
        });
        if (result && result.redirect) {
          res.writeHead(result.status || 302, {
            ...securityHeaders(),
            Location: result.redirect,
            'Cache-Control': 'no-store',
          });
          res.end();
          return;
        }
        if (result === undefined) sendJson(res, 200, { ok: true });
        else sendJson(res, result?.httpStatus || 200, result);
        return;
      }

      if (!serveStatic) {
        sendJson(res, 404, { error: { code: 'NOT_FOUND', message: '未找到资源' } });
        return;
      }
      if (method !== 'GET' && method !== 'HEAD') {
        sendJson(res, 405, { error: { code: 'METHOD_NOT_ALLOWED', message: '请求方法不被允许' } });
        return;
      }
      if (pathname.startsWith('/media/')) {
        const file = tryResolveFile([distDir, publicDir], pathname);
        if (file) serveFile(req, res, file, 'public, max-age=86400');
        else sendJson(res, 404, { error: { code: 'NOT_FOUND', message: '媒体文件不存在' } });
        return;
      }
      if (pathname.startsWith('/assets/') || pathname === '/favicon.svg' || pathname === '/favicon.ico') {
        const file = tryResolveFile([distDir, publicDir], pathname);
        if (file) {
          serveFile(
            req,
            res,
            file,
            pathname.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'public, max-age=86400',
          );
        } else {
          sendJson(res, 404, { error: { code: 'NOT_FOUND', message: '资源不存在' } });
        }
        return;
      }
      if (!hasDist) {
        sendHtml(
          res,
          503,
          errorPage('前端尚未构建', `请在项目根目录运行 npm run build:${config.siteId}，然后刷新本页。`),
        );
        return;
      }
      const indexFile = tryResolveFile([distDir], '/index.html');
      if (!indexFile) {
        sendHtml(res, 503, errorPage('前端入口缺失', `未找到 apps/${config.siteId}/web/dist/index.html。`));
        return;
      }
      serveFile(req, res, indexFile, 'no-store');
    } catch (error) {
      if (error instanceof ApiError) {
        sendJson(res, error.status, {
          error: {
            code: error.code,
            message: error.message,
            ...(error.details !== undefined ? { details: error.details } : {}),
          },
        });
        return;
      }
      console.error(`[${config.siteId} api] unexpected error`, error);
      if (res.headersSent) {
        res.destroy();
        return;
      }
      sendJson(res, 500, { error: { code: 'INTERNAL_ERROR', message: '服务器内部错误' } });
    }
  });

  return { server, services: resolvedServices, db };
}
