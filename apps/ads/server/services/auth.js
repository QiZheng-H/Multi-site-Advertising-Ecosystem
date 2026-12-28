import { ApiError, badRequest, forbidden, unauthorized } from '../../../../packages/core/errors.js';
import {
  hmacSha256,
  normalizeEmail,
  randomId,
  randomToken,
  sha256,
  verifyPassword,
} from '../../../../packages/core/security.js';
import { BACKOFFICE_CONTEXT, serializeAdminUser } from './helpers.js';

function addMs(date, ms) {
  return new Date(date.getTime() + ms).toISOString();
}

function adminRowBy(where) {
  return `
    SELECT u.*, m.name AS member_name, m.kind AS member_kind, m.status AS member_status
    FROM admin_users u
    LEFT JOIN members m ON m.id = u.member_id
    WHERE ${where}`;
}

/**
 * The ads service only authenticates backoffice accounts. Reader accounts and
 * their passwords stay exclusively in each content site's local database.
 */
export function createAuthService({ db, config, now }) {
  function loadSessionByToken(token) {
    if (!token) return null;
    const row = db
      .prepare(
        `SELECT s.id, s.expires_at, u.*, m.name AS member_name, m.kind AS member_kind,
                m.status AS member_status
         FROM sessions s
         JOIN admin_users u ON u.id = s.admin_user_id
         LEFT JOIN members m ON m.id = u.member_id
         WHERE s.token_hash = ?`,
      )
      .get(sha256(token));
    if (!row) return null;
    if (Date.parse(row.expires_at) <= now().getTime()) {
      db.prepare('DELETE FROM sessions WHERE id = ?').run(row.id);
      return null;
    }
    return {
      id: row.id,
      context: BACKOFFICE_CONTEXT,
      kind: 'user',
      userId: row.id,
      adminUserId: row.id,
      user: serializeAdminUser(row),
      expiresAt: row.expires_at,
    };
  }

  function authenticate(token) {
    return loadSessionByToken(token);
  }

  function login(input = {}) {
    const requestedContext = input?.context ?? input?.site ?? BACKOFFICE_CONTEXT;
    if (String(requestedContext) !== BACKOFFICE_CONTEXT) {
      throw badRequest('INVALID_CONTEXT', '广告后台只接受 admin 上下文；读者请从各自内容站登录');
    }
    const email = normalizeEmail(input.email);
    const password = typeof input.password === 'string' ? input.password : '';
    if (!email || !password) throw badRequest('INVALID_INPUT', '请输入邮箱和密码');
    const emailHash = hmacSha256(config.emailHashSecret, email);
    const userRow = db.prepare(adminRowBy('u.email_hash = ?')).get(emailHash);
    if (!userRow || !verifyPassword(password, userRow.password_hash)) {
      throw new ApiError(401, 'INVALID_CREDENTIALS', '邮箱或密码不正确');
    }
    if (!['admin', 'advertiser', 'publisher'].includes(userRow.role)) {
      throw forbidden('当前账号不能登录管理后台');
    }
    if (userRow.role === 'advertiser' && userRow.member_kind !== 'ecommerce') {
      throw forbidden('电商广告会员必须绑定电商会员淘宝宝');
    }
    if (userRow.role === 'publisher' && userRow.member_kind !== 'media') {
      throw forbidden('广告位提供者必须绑定媒体会员');
    }
    if (userRow.role !== 'admin' && userRow.member_status !== 'active') {
      throw forbidden('所属会员已停用');
    }
    const token = randomToken(32);
    const id = randomId(12);
    const nowDate = now();
    db.prepare(
      `INSERT INTO sessions (id, token_hash, admin_user_id, created_at, expires_at)
       VALUES (?, ?, ?, ?, ?)`,
    ).run(
      id,
      sha256(token),
      userRow.id,
      nowDate.toISOString(),
      addMs(nowDate, config.adminSessionHours * 60 * 60 * 1000),
    );
    return {
      token,
      session: {
        context: BACKOFFICE_CONTEXT,
        kind: 'user',
        userId: userRow.id,
        user: serializeAdminUser(userRow),
      },
    };
  }

  function logout(session) {
    if (!session) throw unauthorized();
    db.prepare('DELETE FROM sessions WHERE id = ?').run(session.id);
    return { ok: true };
  }

  function cleanupExpiredSessions() {
    const result = db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(now().toISOString());
    return Number(result.changes);
  }

  return { authenticate, login, logout, cleanupExpiredSessions };
}

export function getBearerToken(request) {
  const header = request.headers.authorization || request.headers.Authorization;
  if (typeof header !== 'string') return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match ? match[1].trim() : null;
}
