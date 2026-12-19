import { ApiError, badRequest, forbidden, notFound, unauthorized } from '../lib/errors.js';

export const CONTENT_CONTEXTS = ['shiyue', 'zhoubao', 'shengyu'];
export const BACKOFFICE_CONTEXT = 'admin';

export const ROLE_LABELS = {
  reader: '读者',
  advertiser: '广告主',
  publisher: '媒体站长',
  admin: '平台管理员',
};

export function isContentContext(context) {
  return CONTENT_CONTEXTS.includes(context);
}

export function serializeUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    username: row.username,
    email: row.email || null,
    displayName: row.display_name,
    role: row.role,
    roleLabel: ROLE_LABELS[row.role] || row.role,
    organizationId: row.organization_id || null,
    organizationName: row.organization_name || null,
    siteId: row.site_id || null,
    siteName: row.site_name || null,
    personalizationEnabled: Boolean(row.personalization_enabled),
    consentVersion: row.consent_version,
    preferencesUpdatedAt: row.preferences_updated_at || null,
  };
}

export function getUserRow(db, userId) {
  if (!userId) return null;
  return db
    .prepare(
      `SELECT u.*, o.name AS organization_name, s.name AS site_name
       FROM users u
       LEFT JOIN advertiser_orgs o ON o.id = u.organization_id
       LEFT JOIN sites s ON s.id = u.site_id
       WHERE u.id = ?`,
    )
    .get(userId);
}

export function publicSession(session) {
  return {
    context: session.context,
    kind: session.kind,
    user: session.user,
  };
}

export function requireSession(session) {
  if (!session) throw unauthorized();
  return session;
}

export function requireContentSession(session, { user = false } = {}) {
  if (!session) throw unauthorized();
  if (!isContentContext(session.context)) {
    throw forbidden('该接口只能由内容站会话访问');
  }
  if (user && session.kind !== 'user') {
    throw unauthorized('请先登录联盟账号');
  }
  return session;
}

export function requireUserSession(session, { content = false } = {}) {
  if (!session) throw unauthorized();
  if (session.kind !== 'user' || !session.user) throw unauthorized('请先登录联盟账号');
  if (content && !isContentContext(session.context)) {
    throw forbidden('该接口只能由内容站会话访问');
  }
  return session;
}

export function requireBackoffice(session, roles = []) {
  if (!session) throw unauthorized('请先登录管理后台');
  if (session.context !== BACKOFFICE_CONTEXT) throw forbidden('请从管理后台登录');
  if (session.kind !== 'user' || !session.user) throw unauthorized('请先登录管理后台');
  if (!['admin', 'advertiser', 'publisher'].includes(session.user.role)) {
    throw forbidden('当前账号不能使用管理后台');
  }
  if (roles.length > 0 && !roles.includes(session.user.role)) {
    throw forbidden('当前账号无权执行该操作');
  }
  return session;
}

export function requireAdmin(session) {
  return requireBackoffice(session, ['admin']);
}

export function slotContentType(slot) {
  switch (slot.page_type) {
    case 'book_detail':
      return 'book';
    case 'channel_feed':
    case 'article_detail':
      return 'article';
    case 'episode_detail':
      return 'podcast';
    default:
      return null;
  }
}

export function assertContentForSlot(content, slot) {
  if (content.site_id !== slot.site_id) {
    throw badRequest('SITE_MISMATCH', '内容与广告位不属于同一个站点');
  }
  const expected = slotContentType(slot);
  if (!expected) throw badRequest('SLOT_PAGE_TYPE', '广告位页面类型不受支持');
  if (content.type !== expected) {
    throw badRequest('CONTENT_SLOT_MISMATCH', '当前内容类型不能使用该广告位');
  }
}

export function getContentRow(db, contentId) {
  if (!contentId) return null;
  return db
    .prepare(
      `SELECT c.*, t.label AS topic_label, s.name AS site_name
       FROM content c
       JOIN topics t ON t.id = c.topic_id
       JOIN sites s ON s.id = c.site_id
       WHERE c.id = ?`,
    )
    .get(contentId);
}

export function getSlotRow(db, slotId) {
  if (!slotId) return null;
  return db
    .prepare(
      `SELECT sl.*, s.name AS site_name
       FROM slots sl JOIN sites s ON s.id = sl.site_id
       WHERE sl.id = ?`,
    )
    .get(slotId);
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
  if (!content) throw notFound('内容不存在');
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
  return {
    id: row.id,
    siteId: row.site_id,
    siteName: row.site_name || undefined,
    type: row.type,
    title: row.title,
    subtitle: row.subtitle,
    category: row.category,
    topicId: row.topic_id,
    topicLabel: row.topic_label || undefined,
    summary: row.summary,
    coverUrl: row.cover_url,
    meta,
  };
}

export class ServiceError extends ApiError {
  constructor(status, code, message, details) {
    super(status, code, message, details);
    this.name = 'ServiceError';
  }
}
