import { ApiError } from '../../../../packages/core/errors.js';
import { sha256, timingSafeSame } from '../../../../packages/core/security.js';

/**
 * The only callers of site-to-site APIs are the three member-site BFFs.
 * The member id and key come exclusively from trusted server request headers.
 */
export function createSiteAuthService({ db }) {
  function authenticate(siteId, siteKey) {
    if (typeof siteId !== 'string' || !siteId || typeof siteKey !== 'string' || !siteKey) {
      throw new ApiError(401, 'INVALID_SITE_KEY', '缺少站点请求头 X-Site-Id / X-Site-Key');
    }
    const row = db
      .prepare('SELECT id, kind, status, site_key_hash FROM members WHERE id = ?')
      .get(siteId);
    if (!row || !row.site_key_hash || !timingSafeSame(sha256(siteKey), row.site_key_hash)) {
      throw new ApiError(401, 'INVALID_SITE_KEY', '站点密钥无效');
    }
    if (row.status !== 'active') {
      throw new ApiError(403, 'MEMBER_DISABLED', '该会员站点已停用');
    }
    return { siteId: row.id, memberId: row.id, kind: row.kind };
  }

  function syncKeys(siteKeys = {}) {
    let updated = 0;
    for (const [siteId, key] of Object.entries(siteKeys)) {
      if (typeof key !== 'string' || key.length < 12) continue;
      const result = db
        .prepare('UPDATE members SET site_key_hash = ?, updated_at = ? WHERE id = ? AND site_key_hash <> ?')
        .run(sha256(key), new Date().toISOString(), siteId, sha256(key));
      updated += Number(result.changes);
    }
    return updated;
  }

  function syncBaseUrls(memberBaseUrls = {}) {
    let updated = 0;
    for (const [siteId, baseUrl] of Object.entries(memberBaseUrls)) {
      if (typeof baseUrl !== 'string' || !/^https?:\/\//.test(baseUrl)) continue;
      const trimmed = baseUrl.replace(/\/+$/, '');
      const result = db
        .prepare('UPDATE members SET base_url = ?, updated_at = ? WHERE id = ? AND base_url <> ?')
        .run(trimmed, new Date().toISOString(), siteId, trimmed);
      updated += Number(result.changes);
    }
    return updated;
  }

  return { authenticate, syncKeys, syncBaseUrls };
}

export function siteKeyHash(siteKey) {
  return sha256(siteKey);
}
