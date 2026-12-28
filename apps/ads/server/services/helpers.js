import { ApiError, badRequest, forbidden, notFound, unauthorized } from '../../../../packages/core/errors.js';
import { CONTENT_SITE_IDS } from '../../../../packages/core/defaults.js';

export const MEMBER_CONTEXTS = [...CONTENT_SITE_IDS];
export const BACKOFFICE_CONTEXT = 'admin';

export const ROLE_LABELS = {
  reader: '读者',
  merchant: '商家操作员',
  advertiser: '电商广告会员（只读）',
  publisher: '广告位提供者',
  admin: '系统管理员',
};

export function serializeAdminUser(row) {
  if (!row) return null;
  const hashPrefix = String(row.email_hash || '').slice(0, 8);
  return {
    id: row.id,
    username: row.username,
    email: row.email || (hashPrefix ? `${hashPrefix}…（邮箱哈希）` : null),
    displayName: row.display_name,
    role: row.role,
    roleLabel: ROLE_LABELS[row.role] || row.role,
    memberId: row.member_id || null,
    memberName: row.member_name || null,
    memberKind: row.member_kind || null,
    memberStatus: row.member_status || null,
    // Compatibility aliases for the existing admin SPA until it fully
    // switches to member wording. They intentionally carry no extra data.
    siteId: row.member_id || null,
    siteName: row.member_name || null,
    organizationId: row.member_id || null,
    organizationName: row.member_name || null,
  };
}

export function getUserRow(db, uid) {
  if (!uid) return null;
  return db
    .prepare(
      `SELECT g.uid AS id, g.email_hash, p.personalization_enabled, p.consent_version,
              p.updated_at AS preferences_updated_at,
              'reader-' || g.uid AS username, '读者 #' || g.uid AS display_name,
              'hash:' || substr(g.email_hash, 1, 8) AS email
       FROM global_users g
       LEFT JOIN user_prefs p ON p.uid = g.uid
       WHERE g.uid = ?`,
    )
    .get(uid);
}

export function publicSession(session) {
  return {
    context: session.context,
    kind: session.kind,
    memberId: session.memberId || null,
    user: session.user,
  };
}

export function requireSession(session) {
  if (!session) throw unauthorized();
  return session;
}

export function requireBackoffice(session, roles = []) {
  if (!session) throw unauthorized('请先登录管理后台');
  if (session.context !== BACKOFFICE_CONTEXT) throw forbidden('请从管理后台登录');
  if (session.kind !== 'user' || !session.user) throw unauthorized('请先登录管理后台');
  if (!['admin', 'advertiser', 'publisher'].includes(session.user.role)) {
    throw forbidden('当前账号不能使用管理后台');
  }
  if (session.user.role !== 'admin' && session.user.memberStatus !== 'active') {
    throw forbidden('所属会员已停用');
  }
  if (roles.length > 0 && !roles.includes(session.user.role)) {
    throw forbidden('当前账号无权执行该操作');
  }
  return session;
}

export function requireAdmin(session) {
  return requireBackoffice(session, ['admin']);
}

export function getMemberRow(db, memberId) {
  if (!memberId) return null;
  return db.prepare('SELECT * FROM members WHERE id = ?').get(memberId);
}

export function requireMemberRow(db, memberId) {
  const member = getMemberRow(db, memberId);
  if (!member) throw notFound('会员不存在');
  return member;
}

export function slotContentType(slot) {
  switch (slot.page_type) {
    case 'video_feed':
    case 'video_detail':
      return 'video';
    case 'post_feed':
    case 'post_detail':
      return 'post';
    default:
      return null;
  }
}

export function assertContentForSlot(content, slot) {
  if (content.member_id !== slot.member_id) {
    throw badRequest('SITE_MISMATCH', '内容与广告位不属于同一个会员站');
  }
  const expected = slotContentType(slot);
  if (!expected) throw badRequest('SLOT_PAGE_TYPE', '广告位页面类型不受支持');
  if (content.type !== expected) {
    throw badRequest('CONTENT_SLOT_MISMATCH', '当前内容类型不能使用该广告位');
  }
}

/** A content reference row projected for the media BFF. */
export function getContentRow(db, contentId) {
  if (!contentId) return null;
  return db
    .prepare(
      `SELECT cr.content_id AS id, cr.member_id, cr.content_type AS type, cr.topic_id, cr.title,
              cr.subtitle, cr.category, cr.summary, cr.cover_url, cr.meta_json, cr.duration_seconds,
              t.label AS topic_label, s.name AS member_name, s.full_name AS member_full_name,
              s.kind AS member_kind
       FROM content_ref cr
       JOIN topics t ON t.id = cr.topic_id
       JOIN members s ON s.id = cr.member_id
       WHERE cr.content_id = ?`,
    )
    .get(contentId);
}

export function getSlotRow(db, slotId) {
  if (!slotId) return null;
  return db
    .prepare(
      `SELECT sl.*, s.name AS member_name, s.full_name AS member_full_name, s.kind AS member_kind,
              s.status AS member_status
       FROM slots sl JOIN members s ON s.id = sl.member_id
       WHERE sl.id = ?`,
    )
    .get(slotId);
}

export function getProductRow(db, productId) {
  if (!productId) return null;
  return db
    .prepare(
      `SELECT p.*, t.label AS topic_label, m.name AS member_name
       FROM product_ref p
       JOIN topics t ON t.id = p.topic_id
       JOIN members m ON m.id = p.member_id
       WHERE p.product_id = ?`,
    )
    .get(productId);
}

export function parseJson(value, fallback) {
  if (!value) return fallback;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

export function requireContentRow(db, contentId) {
  const content = getContentRow(db, contentId);
  if (!content) throw notFound('内容不存在或尚未同步 content_ref');
  return content;
}

export function requireSlotRow(db, slotId) {
  const slot = getSlotRow(db, slotId);
  if (!slot) throw notFound('广告位不存在');
  return slot;
}

export function ensureObject(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw badRequest('INVALID_BODY', '请求体必须为 JSON 对象');
  }
  return value;
}

export function contentSummary(row) {
  if (!row) return null;
  const meta = parseJson(row.meta_json, {});
  if (Number.isFinite(Number(row.duration_seconds)) && Number(row.duration_seconds) > 0) {
    meta.durationSeconds = Number(row.duration_seconds);
  }
  return {
    id: row.id,
    memberId: row.member_id,
    memberName: row.member_name || undefined,
    type: row.type,
    title: row.title,
    subtitle: row.subtitle || '',
    category: row.category || '',
    topicId: row.topic_id,
    topicLabel: row.topic_label || undefined,
    summary: row.summary || '',
    coverUrl: row.cover_url || '',
    meta,
  };
}

export class ServiceError extends ApiError {
  constructor(status, code, message, details) {
    super(status, code, message, details);
    this.name = 'ServiceError';
  }
}
