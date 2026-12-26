import {
  badRequest,
  conflict,
  requireString,
} from '../../../../packages/core/errors.js';
import { hmacSha256, normalizeEmail } from '../../../../packages/core/security.js';
import { transaction } from '../db.js';

function parseLocalUserId(value) {
  const numeric = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  if (!Number.isInteger(numeric) || numeric <= 0) {
    throw badRequest('INVALID_INPUT', 'localUserId 必须为正整数');
  }
  return numeric;
}

/**
 * Global identity is keyed by HMAC-SHA256(normalized email). No plaintext
 * email, password, or content-site user row is stored in ads.sqlite.
 */
export function createIdentityService({ db, config, now }) {
  function emailHashOf(email) {
    return hmacSha256(config.emailHashSecret, normalizeEmail(email));
  }

  function prefsFor(uid) {
    let prefs = db
      .prepare(
        `SELECT uid, personalization_enabled, consent_version, updated_at
         FROM user_prefs WHERE uid = ?`,
      )
      .get(uid);
    if (!prefs) {
      db.prepare(
        'INSERT INTO user_prefs (uid, personalization_enabled, consent_version, updated_at) VALUES (?, 0, 1, ?)',
      ).run(uid, now().toISOString());
      prefs = db
        .prepare(
          `SELECT uid, personalization_enabled, consent_version, updated_at
           FROM user_prefs WHERE uid = ?`,
        )
        .get(uid);
    }
    return prefs;
  }

  function linkResult(uid, prefs = prefsFor(uid)) {
    return {
      uid,
      personalizationEnabled: Boolean(prefs.personalization_enabled),
      consentVersion: prefs.consent_version,
      preferencesUpdatedAt: prefs.updated_at,
    };
  }

  function link(siteId, input = {}) {
    const localUserId = parseLocalUserId(input.localUserId);
    const email = normalizeEmail(input.email);
    requireString(email, 'email', { min: 3, max: 254 });
    if (!email.includes('@')) throw badRequest('INVALID_INPUT', 'email 格式无效');
    const emailHash = emailHashOf(email);
    const nowIso = now().toISOString();

    return transaction(db, () => {
      const existingLocal = db
        .prepare('SELECT uid FROM identity_map WHERE member_id = ? AND local_user_id = ?')
        .get(siteId, localUserId);
      const existingGlobal = db.prepare('SELECT uid FROM global_users WHERE email_hash = ?').get(emailHash);

      if (existingLocal) {
        if (!existingGlobal || existingGlobal.uid !== existingLocal.uid) {
          throw conflict(
            'IDENTITY_CONFLICT',
            '该本地账号已绑定其他全局用户，拒绝静默覆盖',
          );
        }
        return linkResult(existingLocal.uid);
      }

      let uid;
      if (existingGlobal) {
        uid = existingGlobal.uid;
        const claimed = db
          .prepare('SELECT local_user_id FROM identity_map WHERE member_id = ? AND uid = ?')
          .get(siteId, uid);
        if (claimed) {
          throw conflict(
            'IDENTITY_CONFLICT',
            '该邮箱对应的全局用户已绑定本站其他本地账号',
          );
        }
      } else {
        const inserted = db
          .prepare('INSERT INTO global_users (email_hash, created_at) VALUES (?, ?)')
          .run(emailHash, nowIso);
        uid = Number(inserted.lastInsertRowid);
        db.prepare(
          'INSERT INTO user_prefs (uid, personalization_enabled, consent_version, updated_at) VALUES (?, 0, 1, ?)',
        ).run(uid, nowIso);
      }
      db.prepare(
        'INSERT INTO identity_map (member_id, local_user_id, uid, linked_at) VALUES (?, ?, ?, ?)',
      ).run(siteId, localUserId, uid, nowIso);
      return linkResult(uid);
    });
  }

  function resolveUid(siteId, localUserId, { required = false } = {}) {
    if (localUserId === undefined || localUserId === null || localUserId === '') {
      if (required) throw badRequest('INVALID_INPUT', '缺少 localUserId');
      return null;
    }
    const normalized = parseLocalUserId(localUserId);
    const row = db
      .prepare('SELECT uid FROM identity_map WHERE member_id = ? AND local_user_id = ?')
      .get(siteId, normalized);
    if (!row) {
      throw conflict('IDENTITY_NOT_LINKED', '本地账号尚未绑定全局身份，请重新登录后再试');
    }
    return row.uid;
  }

  function getPrefs(siteId, localUserId) {
    const uid = resolveUid(siteId, localUserId, { required: true });
    return { uid, ...prefsFor(uid) };
  }

  return { link, resolveUid, getPrefs, prefsFor, linkResult, emailHashOf };
}
