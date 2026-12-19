import { ApiError, badRequest, conflict, forbidden, notFound, unauthorized } from '../lib/errors.js';
import { normalizeEmail, randomId, randomToken, sha256, verifyPassword } from '../lib/security.js';
import {
  BACKOFFICE_CONTEXT,
  CONTENT_CONTEXTS,
  getUserRow,
  isContentContext,
  requireSession,
  serializeUser,
} from './helpers.js';

function addMs(date, ms) {
  return new Date(date.getTime() + ms).toISOString();
}

/**
 * Sessions are bearer tokens stored only as SHA-256 hashes. Each content site
 * has its own token context, while the management console uses context=admin.
 * All contexts share the same account row, keyed by the unique account email,
 * so cross-site identity is linked by the server after the same email signs in
 * separately on each site.
 */
export function createAuthService({ db, config, now }) {
  function loadSessionByToken(token) {
    if (!token) return null;
    const hash = sha256(token);
    const row = db
      .prepare(
        `SELECT s.id, s.context, s.kind, s.user_id, s.expires_at,
                u.username, u.email, u.display_name, u.role, u.organization_id, u.site_id,
                u.personalization_enabled, u.consent_version, u.preferences_updated_at,
                o.name AS organization_name, si.name AS site_name
         FROM sessions s
         LEFT JOIN users u ON u.id = s.user_id
         LEFT JOIN advertiser_orgs o ON o.id = u.organization_id
         LEFT JOIN sites si ON si.id = u.site_id
         WHERE s.token_hash = ?`,
      )
      .get(hash);
    if (!row) return null;
    if (Date.parse(row.expires_at) <= now().getTime()) {
      db.prepare('DELETE FROM sessions WHERE id = ?').run(row.id);
      return null;
    }
    const user = row.user_id
      ? serializeUser({
          id: row.user_id,
          username: row.username,
          email: row.email,
          display_name: row.display_name,
          role: row.role,
          organization_id: row.organization_id,
          site_id: row.site_id,
          personalization_enabled: row.personalization_enabled,
          consent_version: row.consent_version,
          preferences_updated_at: row.preferences_updated_at,
          organization_name: row.organization_name,
          site_name: row.site_name,
        })
      : null;
    return {
      id: row.id,
      context: row.context,
      kind: row.kind,
      userId: row.user_id || null,
      user,
      expiresAt: row.expires_at,
    };
  }

  function createSessionRow({ context, kind, userId, ttlMs }) {
    const token = randomToken(32);
    const id = randomId(12);
    const nowDate = now();
    db.prepare(
      `INSERT INTO sessions (id, token_hash, context, kind, user_id, created_at, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      id,
      sha256(token),
      context,
      kind,
      userId || null,
      nowDate.toISOString(),
      addMs(nowDate, ttlMs),
    );
    return { token, id };
  }

  function sessionObjectFromUser(userRow, context, id) {
    return {
      id,
      context,
      kind: 'user',
      userId: userRow.id,
      user: serializeUser(userRow),
    };
  }

  function authenticate(token) {
    return loadSessionByToken(token);
  }

  function createGuestSession(context) {
    if (!isContentContext(context)) {
      throw badRequest('INVALID_CONTEXT', '访客会话只能建立内容站的独立会话');
    }
    const site = db.prepare('SELECT id FROM sites WHERE id = ?').get(context);
    if (!site) throw notFound('站点不存在');
    const { token, id } = createSessionRow({
      context,
      kind: 'guest',
      userId: null,
      ttlMs: config.sessionDays * 24 * 60 * 60 * 1000,
    });
    return {
      token,
      session: { context, kind: 'guest', user: null },
    };
  }

  function login(context, input) {
    if (!isContentContext(context) && context !== BACKOFFICE_CONTEXT) {
      throw badRequest('INVALID_CONTEXT', '登录上下文无效');
    }
    const email = normalizeEmail(input?.email);
    const username = typeof input?.username === 'string' ? input.username.trim() : '';
    const password = typeof input?.password === 'string' ? input.password : '';
    if ((!email && !username) || !password) {
      throw badRequest('INVALID_INPUT', '请输入邮箱和密码');
    }
    const userRow = db
      .prepare(
        `SELECT u.*, o.name AS organization_name, si.name AS site_name
         FROM users u
         LEFT JOIN advertiser_orgs o ON o.id = u.organization_id
         LEFT JOIN sites si ON si.id = u.site_id
         WHERE ${email ? 'lower(u.email) = ?' : 'u.username = ?'}`,
      )
      .get(email || username);
    if (!userRow || !verifyPassword(password, userRow.password_hash)) {
      throw new ApiError(401, 'INVALID_CREDENTIALS', email ? '邮箱或密码不正确' : '账号或密码不正确');
    }
    if (context === BACKOFFICE_CONTEXT && !['admin', 'advertiser', 'publisher'].includes(userRow.role)) {
      throw forbidden('读者账号请从内容站登录，管理后台仅面向广告主、站长与平台管理员');
    }
    if (isContentContext(context)) {
      const site = db.prepare('SELECT id FROM sites WHERE id = ?').get(context);
      if (!site) throw notFound('站点不存在');
    }
    const ttlMs = context === BACKOFFICE_CONTEXT
      ? config.adminSessionHours * 60 * 60 * 1000
      : config.sessionDays * 24 * 60 * 60 * 1000;
    const { token, id } = createSessionRow({
      context,
      kind: 'user',
      userId: userRow.id,
      ttlMs,
    });
    return {
      token,
      session: sessionObjectFromUser(userRow, context, id),
    };
  }

  function logout(session) {
    requireSession(session);
    db.prepare('DELETE FROM sessions WHERE id = ?').run(session.id);
    return { ok: true };
  }

  function refreshUser(session) {
    if (!session || !session.userId) return null;
    const row = getUserRow(db, session.userId);
    if (!row) throw unauthorized();
    return serializeUser(row);
  }

  function issueSessionForUser(userId, context) {
    const userRow = getUserRow(db, userId);
    if (!userRow) throw notFound('用户不存在');
    if (context === BACKOFFICE_CONTEXT && !['admin', 'advertiser', 'publisher'].includes(userRow.role)) {
      throw forbidden('该账号不能登录管理后台');
    }
    const ttlMs = context === BACKOFFICE_CONTEXT
      ? config.adminSessionHours * 60 * 60 * 1000
      : config.sessionDays * 24 * 60 * 60 * 1000;
    const { token, id } = createSessionRow({ context, kind: 'user', userId, ttlMs });
    return {
      token,
      session: sessionObjectFromUser(userRow, context, id),
    };
  }

  function requireContextForToken(token, contexts) {
    const session = authenticate(token);
    if (!session) throw unauthorized();
    if (contexts && !contexts.includes(session.context)) {
      throw forbidden('当前会话不属于该站点');
    }
    return session;
  }

  function cleanupExpiredSessions() {
    const result = db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(now().toISOString());
    return Number(result.changes);
  }

  return {
    authenticate,
    createGuestSession,
    login,
    logout,
    refreshUser,
    issueSessionForUser,
    requireContextForToken,
    cleanupExpiredSessions,
    contexts: { CONTENT_CONTEXTS, BACKOFFICE_CONTEXT },
  };
}

export function getBearerToken(request) {
  const header = request.headers.authorization || request.headers.Authorization;
  if (typeof header !== 'string') return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match ? match[1].trim() : null;
}
