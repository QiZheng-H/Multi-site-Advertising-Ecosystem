import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { ApiError } from './lib/errors.js';
import { getBearerToken } from './services/auth.js';
import { publicSession, requireAdmin } from './services/helpers.js';
import { createServices } from './services/index.js';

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

function sendError(res, error) {
  const payload = {
    error: {
      code: error.code || 'INTERNAL_ERROR',
      message: error.message || '服务器内部错误',
      ...(error.details !== undefined ? { details: error.details } : {}),
    },
  };
  sendJson(res, error.status || 500, payload);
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
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><style>body{margin:0;font-family:-apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif;background:#f6f3ed;color:#24211d;display:grid;place-items:center;min-height:100vh}.box{max-width:520px;padding:40px;background:#fff;border-radius:20px;box-shadow:0 24px 70px rgba(50,35,20,.12);margin:24px}.eyebrow{font-size:12px;letter-spacing:.18em;color:#b35732;text-transform:uppercase}h1{font-size:26px;margin:10px 0 14px}p{line-height:1.8;color:#6c6258}a{display:inline-block;margin-top:20px;padding:10px 18px;background:#24211d;color:#fff;text-decoration:none;border-radius:999px;font-size:14px}</style></head><body><div class="box"><div class="eyebrow">知投 · 三站广告联盟</div><h1>${title}</h1><p>${message}</p><a href="/">返回联盟首页</a></div></body></html>`;
}

async function readJsonBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > BODY_LIMIT_BYTES) {
      throw new ApiError(413, 'PAYLOAD_TOO_LARGE', '请求体过大');
    }
    chunks.push(chunk);
  }
  if (size === 0) return {};
  const contentType = String(req.headers['content-type'] || '');
  if (contentType && !contentType.toLowerCase().includes('application/json')) {
    throw new ApiError(415, 'UNSUPPORTED_MEDIA_TYPE', '请求体需为 application/json');
  }
  const text = Buffer.concat(chunks).toString('utf8');
  try {
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('not-object');
    }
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

function registerRoutes(router, services) {
  const { auth, interest, campaigns, ads, reports, catalog, admin } = services;

  router.add('GET', '/api/health', () => ({
    ok: true,
    time: new Date().toISOString(),
    service: 'zhitou-three-site-ad-alliance',
  }));
  router.add('GET', '/api/meta', () => catalog.meta());
  router.add('GET', '/api/sites', () => {
    const meta = catalog.meta();
    return { sites: meta.sites, slots: meta.slots, topics: meta.topics };
  });
  router.add('GET', '/api/slots', () => ({ slots: catalog.listSlots() }));
  router.add('GET', '/api/content', ({ query }) => {
    if (!query.site) throw new ApiError(400, 'INVALID_SITE', '缺少 site 参数');
    return catalog.getSiteContent(query.site, {
      topicId: query.topicId,
      type: query.type,
      q: query.q,
    });
  });
  router.add('GET', '/api/content/:contentId', ({ params, session }) =>
    catalog.getContentDetail(params.contentId, session),
  );
  router.add('GET', '/api/landings/:slug', ({ params }) => catalog.getLanding(params.slug));

  router.add('POST', '/api/auth/guest', ({ body }) => auth.createGuestSession(body.site));
  router.add('POST', '/api/auth/login', ({ body }) => {
    const context = body.site || body.context;
    return auth.login(String(context || ''), body);
  });
  router.add('GET', '/api/auth/me', ({ session }) => ({
    session: session ? publicSession(session) : null,
  }));
  router.add('POST', '/api/auth/logout', ({ session }) => auth.logout(session));

  router.add('POST', '/api/events', ({ session, body }) => interest.recordEvent(session, body));
  router.add('POST', '/api/favorites/toggle', ({ session, body }) => interest.toggleFavorite(session, body));
  router.add('GET', '/api/me/favorites', ({ session }) => ({ items: interest.getFavorites(session) }));
  router.add('GET', '/api/me/interest', ({ session }) => interest.getMyInterest(session));
  router.add('PUT', '/api/me/personalization', ({ session, body }) =>
    interest.updatePersonalization(session, body),
  );

  router.add('POST', '/api/ads/decide', ({ session, body }) => ads.decide(session, body));
  router.add('POST', '/api/ads/impressions', ({ session, body }) => ads.confirmImpression(session, body));
  router.add('POST', '/api/ads/feedback', ({ session, body }) => ads.feedback(session, body));
  router.add('GET', '/go/:deliveryToken', ({ params }) => {
    const result = ads.clickByToken(params.deliveryToken);
    return { redirect: result.redirectUrl, status: 302 };
  });

  router.add('GET', '/api/dashboard', ({ session }) => admin.dashboard(session));
  router.add('GET', '/api/backoffice/sites', ({ session }) => ({ sites: catalog.adminSites(session) }));
  router.add('POST', '/api/slots', ({ session, body }) => catalog.createSlot(session, body));
  router.add('PUT', '/api/slots/:slotId', ({ session, params, body }) =>
    catalog.updateSlot(session, params.slotId, body),
  );
  router.add('PUT', '/api/admin/topic-mappings/:mappingId', ({ session, params, body }) =>
    catalog.updateMapping(session, Number(params.mappingId), body),
  );

  router.add('GET', '/api/campaigns', ({ session, query }) => campaigns.listCampaigns(session, query));
  router.add('POST', '/api/campaigns', ({ session, body }) => campaigns.createCampaign(session, body));
  router.add('GET', '/api/campaigns/:campaignId', ({ session, params }) =>
    campaigns.getCampaign(session, Number(params.campaignId)),
  );
  router.add('PUT', '/api/campaigns/:campaignId', ({ session, params, body }) =>
    campaigns.updateCampaign(session, Number(params.campaignId), body),
  );
  router.add('POST', '/api/campaigns/:campaignId/submit', ({ session, params }) =>
    campaigns.submitCampaign(session, Number(params.campaignId)),
  );
  router.add('POST', '/api/campaigns/:campaignId/pause', ({ session, params, body }) =>
    campaigns.setPaused(session, Number(params.campaignId), { ...body, paused: true }),
  );
  router.add('POST', '/api/campaigns/:campaignId/resume', ({ session, params, body }) =>
    campaigns.setPaused(session, Number(params.campaignId), { ...body, paused: false }),
  );
  router.add('POST', '/api/campaigns/:campaignId/review', ({ session, params, body }) =>
    campaigns.reviewCampaign(session, Number(params.campaignId), body),
  );

  router.add('GET', '/api/reports', ({ session, query }) => reports.report(session, query));

  router.add('GET', '/api/admin/lab-options', ({ session }) => admin.labOptions(session));
  router.add('POST', '/api/admin/preview', ({ session, body }) => ads.preview(session, body));
  router.add('GET', '/api/admin/decisions', ({ session, query }) => admin.listDecisions(session, query));
  router.add('GET', '/api/admin/decisions/:decisionNo', ({ session, params }) =>
    admin.getDecision(session, params.decisionNo),
  );
  router.add('GET', '/api/admin/reconcile', ({ session }) => {
    requireAdmin(session);
    return reports.reconcile();
  });
  router.add('POST', '/api/admin/release-expired', ({ session }) => {
    requireAdmin(session);
    return ads.releaseExpired();
  });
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
  const headers = {
    ...securityHeaders(),
    'Content-Type': mimeType(file.full),
    'Content-Length': file.stat.size,
    'Cache-Control': cacheControl,
    'Last-Modified': file.stat.mtime.toUTCString(),
  };
  res.writeHead(200, headers);
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  fs.createReadStream(file.full).on('error', () => res.destroy()).pipe(res);
}

function isSpaPath(pathname) {
  return (
    pathname === '/' ||
    pathname === '/shiyue' ||
    pathname.startsWith('/shiyue/') ||
    pathname === '/zhoubao' ||
    pathname.startsWith('/zhoubao/') ||
    pathname === '/shengyu' ||
    pathname.startsWith('/shengyu/') ||
    pathname === '/admin' ||
    pathname.startsWith('/admin/') ||
    pathname === '/landing' ||
    pathname.startsWith('/landing/')
  );
}

/**
 * Create an HTTP server. Tests can pass an in-memory database, a fixed
 * `now` clock and `serveStatic:false`.
 */
export function createAllianceServer({
  db,
  config,
  now = () => new Date(),
  services,
  serveStatic = config.serveStatic,
}) {
  const resolvedServices = services || createServices({ db, config, now });
  const router = new Router();
  registerRoutes(router, resolvedServices);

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

      const isApi = pathname.startsWith('/api/');
      if (isApi || pathname.startsWith('/go/')) {
        const token = getBearerToken(req);
        const session = token ? resolvedServices.auth.authenticate(token) : null;
        const body = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method) && !pathname.startsWith('/go/')
          ? await readJsonBody(req)
          : {};
        const matched = router.match(method, pathname);
        if (!matched) {
          if (isApi) {
            sendJson(res, 404, { error: { code: 'NOT_FOUND', message: '接口不存在' } });
          } else {
            sendHtml(res, 404, errorPage('链接无效', '这条投放链接不存在，或已经被移除。'));
          }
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
        if (result === undefined) {
          sendJson(res, 200, { ok: true });
          return;
        }
        if (result && result.raw !== undefined) {
          res.writeHead(result.status || 200, { ...securityHeaders(), ...result.headers });
          res.end(result.raw);
          return;
        }
        // A business payload may legitimately contain a `status` field (for
        // example the impression result "IMPRESSED"), so HTTP overrides use a
        // separate `httpStatus` field and default to 200.
        const status = result && result.httpStatus ? result.httpStatus : 200;
        sendJson(res, status, result);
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
        if (file) {
          serveFile(req, res, file, 'public, max-age=86400');
        } else {
          sendJson(res, 404, { error: { code: 'NOT_FOUND', message: '媒体文件不存在' } });
        }
        return;
      }
      if (pathname.startsWith('/assets/') || pathname === '/favicon.svg' || pathname === '/favicon.ico') {
        const file = tryResolveFile([distDir, publicDir], pathname);
        if (file) {
          serveFile(req, res, file, pathname.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'public, max-age=86400');
        } else {
          sendJson(res, 404, { error: { code: 'NOT_FOUND', message: '资源不存在' } });
        }
        return;
      }
      if (isSpaPath(pathname)) {
        if (!hasDist) {
          sendHtml(
            res,
            503,
            errorPage('前端尚未构建', '请在项目根目录运行 npm run build，然后刷新本页；开发时也可以使用 npm run dev:web。'),
          );
          return;
        }
        const indexFile = tryResolveFile([distDir], '/index.html');
        if (!indexFile) {
          sendHtml(res, 503, errorPage('前端入口缺失', '未找到 web/dist/index.html，请重新执行 npm run build。'));
          return;
        }
        serveFile(req, res, indexFile, 'no-store');
        return;
      }
      sendJson(res, 404, { error: { code: 'NOT_FOUND', message: '资源不存在' } });
    } catch (error) {
      const url = (() => {
        try {
          return new URL(req.url, 'http://localhost');
        } catch {
          return null;
        }
      })();
      if (url && url.pathname.startsWith('/go/')) {
        if (error instanceof ApiError) {
          sendHtml(res, error.status, errorPage('这条广告暂时无法打开', error.message));
        } else {
          console.error('[go] unexpected error', error);
          sendHtml(res, 500, errorPage('页面开小差了', '请稍后再试，或返回联盟站点继续浏览。'));
        }
        return;
      }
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
      console.error('[api] unexpected error', error);
      if (res.headersSent) {
        res.destroy();
        return;
      }
      sendJson(res, 500, { error: { code: 'INTERNAL_ERROR', message: '服务器内部错误' } });
    }
  });

  return {
    server,
    services: resolvedServices,
    db,
  };
}
