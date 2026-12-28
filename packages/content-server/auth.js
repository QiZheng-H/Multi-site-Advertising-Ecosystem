import {
  ApiError,
  badRequest,
  unauthorized,
} from '../core/errors.js';
import {
  normalizeEmail,
  randomId,
  randomToken,
  sha256,
  verifyPassword,
} from '../core/security.js';

function addMs(date, ms) {
  return new Date(date.getTime() + ms).toISOString();
}

function fallbackPrefs(user = {}) {
  return {
    personalizationEnabled: Boolean(user.personalization_enabled),
    consentVersion: user.consent_version || 1,
    preferencesUpdatedAt: user.preferences_updated_at || null,
  };
}

/**
 * Local reader accounts and local sessions for one content site. Passwords and
 * email addresses never leave this database except the email sent to the ads
 * identity/link endpoint for HMAC matching.
 */
export function createAuthService({ db, config, now, ads }) {
  function serializeLocalUser(row, prefs = null) {
    const p = prefs || fallbackPrefs(row);
    return {
      id: row.local_user_id,
      username: row.username || String(row.email || '').split('@')[0],
      email: row.email,
      displayName: row.display_name,
      role: row.role || 'reader',
      roleLabel:
        row.role === 'merchant'
          ? '电商商家'
          : row.role === 'admin'
            ? '电商管理员'
            : config.siteId === 'taobaobao'
              ? '用户'
              : '读者',
      status: row.status || 'active',
      memberId: config.siteId,
      organizationId: null,
      organizationName: null,
      siteId: config.siteId,
      siteName: null,
      personalizationEnabled: Boolean(p.personalizationEnabled),
      consentVersion: p.consentVersion || 1,
      preferencesUpdatedAt: p.preferencesUpdatedAt || null,
      globalUid: row.global_uid || null,
    };
  }

  function userRowById(localUserId) {
    return db.prepare('SELECT * FROM users WHERE local_user_id = ?').get(localUserId);
  }

  function authenticate(token) {
    if (!token) return null;
    const row = db
      .prepare(
        `SELECT s.session_id, s.kind, s.local_user_id, s.expires_at, u.*
         FROM sessions s
         LEFT JOIN users u ON u.local_user_id = s.local_user_id
         WHERE s.token_hash = ?`,
      )
      .get(sha256(token));
    if (!row) return null;
    if (Date.parse(row.expires_at) <= now().getTime()) {
      db.prepare('DELETE FROM sessions WHERE session_id = ?').run(row.session_id);
      return null;
    }
    if (row.kind === 'user' && (row.status === 'disabled' || !row.local_user_id)) return null;
    return {
      id: row.session_id,
      context: config.siteId,
      kind: row.kind,
      userId: row.local_user_id || null,
      user: row.kind === 'user' && row.local_user_id ? serializeLocalUser(row) : null,
      expiresAt: row.expires_at,
    };
  }

  function createSessionRow({ kind, localUserId, ttlMs }) {
    const token = randomToken(32);
    const id = randomId(12);
    const nowDate = now();
    db.prepare(
      `INSERT INTO sessions (session_id, token_hash, local_user_id, kind, created_at, expires_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    ).run(
      id,
      sha256(token),
      localUserId || null,
      kind,
      nowDate.toISOString(),
      addMs(nowDate, ttlMs),
    );
    return { token, id };
  }

  function publicSession(session) {
    if (!session) return null;
    return {
      context: config.siteId,
      kind: session.kind,
      user: session.user || null,
    };
  }

  function createGuestSession() {
    const { token, id } = createSessionRow({
      kind: 'guest',
      localUserId: null,
      ttlMs: config.sessionDays * 24 * 60 * 60 * 1000,
    });
    return {
      token,
      session: { context: config.siteId, kind: 'guest', user: null },
      siteSessionId: id,
    };
  }

  async function linkLocalUser(userRow) {
    if (!(userRow.local_user_id > 0)) throw new Error('invalid local user');
    if (userRow.role !== 'reader') {
      // Merchant and e-commerce admin accounts are Taobaobao-local only; they
      // do not get a cross-site advertising identity.
      return { linked: false, status: 'LOCAL_ONLY', prefs: fallbackPrefs(userRow) };
    }
    try {
      const linked = await ads.link(userRow.local_user_id, userRow.email);
      if (userRow.global_uid !== linked.uid) {
        db.prepare('UPDATE users SET global_uid = ? WHERE local_user_id = ?').run(
          linked.uid,
          userRow.local_user_id,
        );
        userRow.global_uid = linked.uid;
      }
      return {
        linked: true,
        uid: linked.uid,
        prefs: {
          personalizationEnabled: Boolean(linked.personalizationEnabled),
          consentVersion: linked.consentVersion,
          preferencesUpdatedAt: linked.preferencesUpdatedAt || null,
        },
      };
    } catch (error) {
      // A failed link/conflict/ads outage must not prevent local login/content.
      return {
        linked: false,
        status: error?.code === 'ADS_UNAVAILABLE' ? 'unavailable' : error?.code || 'LINK_FAILED',
        prefs: fallbackPrefs(userRow),
        message: error instanceof Error ? error.message : '身份绑定失败',
      };
    }
  }

  async function login(input = {}) {
    const email = normalizeEmail(input.email);
    const password = typeof input.password === 'string' ? input.password : '';
    if (!email || !password) throw badRequest('INVALID_INPUT', '请输入邮箱和密码');
    const userRow = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
    if (!userRow || !verifyPassword(password, userRow.password_hash)) {
      throw new ApiError(401, 'INVALID_CREDENTIALS', '邮箱或密码不正确');
    }
    if (userRow.status === 'disabled') {
      throw new ApiError(403, 'ACCOUNT_DISABLED', '该账号已被电商管理员停用，请联系商城管理员');
    }
    const { token, id } = createSessionRow({
      kind: 'user',
      localUserId: userRow.local_user_id,
      ttlMs: config.sessionDays * 24 * 60 * 60 * 1000,
    });
    const linkResult = await linkLocalUser(userRow);
    return {
      token,
      session: {
        id,
        context: config.siteId,
        kind: 'user',
        userId: userRow.local_user_id,
        user: serializeLocalUser({ ...userRow }, linkResult.prefs),
        adsLinkStatus: linkResult.linked ? 'linked' : linkResult.status,
      },
    };
  }

  function logout(session) {
    if (!session) throw unauthorized();
    db.prepare('DELETE FROM sessions WHERE session_id = ?').run(session.id);
    return { ok: true };
  }

  async function enrichSession(session) {
    if (!session || session.kind !== 'user') return session;
    const userRow = userRowById(session.userId);
    if (!userRow) return session;
    let prefs = fallbackPrefs(userRow);
    if (userRow.role !== 'reader') {
      return { ...session, user: serializeLocalUser({ ...userRow }, prefs) };
    }
    if (!userRow.global_uid) {
      const linked = await linkLocalUser(userRow);
      prefs = linked.prefs;
    } else {
      try {
        const interest = await ads.getInterest(userRow.local_user_id);
        prefs = {
          personalizationEnabled: Boolean(interest.enabled),
          consentVersion: interest.consentVersion || 1,
          preferencesUpdatedAt: interest.preferencesUpdatedAt || null,
        };
      } catch {
        // Ads down: keep local login/content working with a safe default.
        prefs = fallbackPrefs(userRow);
      }
    }
    return {
      ...session,
      user: serializeLocalUser({ ...userRow }, prefs),
    };
  }

  function setUserPrefs(session, prefs) {
    if (!session?.user) return session;
    const userRow = userRowById(session.userId) || {};
    return {
      ...session,
      user: serializeLocalUser({ ...userRow, ...session.user }, prefs),
    };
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
    enrichSession,
    linkLocalUser,
    userRowById,
    serializeLocalUser,
    publicSession,
    setUserPrefs,
    cleanupExpiredSessions,
  };
}
