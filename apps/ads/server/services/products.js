import {
  badRequest,
  forbidden,
  notFound,
  requireInt,
  requireString,
  optionalString,
} from '../../../../packages/core/errors.js';
import { transaction } from '../db.js';
import { getProductRow, requireMemberRow } from './helpers.js';

const PRODUCT_STATUS = new Set(['active', 'inactive']);

export function serializeProductRef(row) {
  if (!row) return null;
  return {
    productId: row.product_id,
    memberId: row.member_id,
    name: row.name,
    category: row.category,
    topicId: row.topic_id,
    topicLabel: row.topic_label,
    description: row.description,
    priceCents: row.price_cents,
    imageUrl: row.image_url,
    landingUrl: row.landing_url,
    status: row.status,
    syncedAt: row.synced_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * Taobaobao pushes the minimal product snapshot into ads.sqlite. Ads never
 * reads the Taobaobao database and never trusts a browser-supplied topic.
 */
export function createProductService({ db, config, now }) {
  function normalizeImageUrl(member, value) {
    const text = optionalString(value, 'imageUrl', { min: 0, max: 500 });
    if (!text) return '';
    if (text.startsWith('/')) return `${member.base_url}${text}`;
    let url;
    try {
      url = new URL(text);
    } catch {
      throw badRequest('INVALID_IMAGE_URL', 'imageUrl 需为站内路径或 http(s) 地址');
    }
    if (!['http:', 'https:'].includes(url.protocol)) {
      throw badRequest('INVALID_IMAGE_URL', 'imageUrl 只支持 http(s) 或站内路径');
    }
    return url.toString();
  }

  function normalizeDetailPath(value, productId) {
    const text = optionalString(value, 'detailPath', { min: 0, max: 300 });
    if (!text) return `/products/${encodeURIComponent(productId)}`;
    if (!text.startsWith('/') || text.startsWith('//') || text.includes('..')) {
      throw badRequest('INVALID_DETAIL_PATH', 'detailPath 必须是站内绝对路径');
    }
    return text;
  }

  function syncProduct(siteId, productId, input = {}) {
    const member = requireMemberRow(db, siteId);
    if (member.kind !== 'ecommerce') throw forbidden('只有电商会员可以同步商品快照');
    const normalizedId = requireString(productId, 'productId', { min: 1, max: 120 });
    if (!/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(normalizedId)) {
      throw badRequest('INVALID_PRODUCT_ID', 'productId 仅支持字母、数字、下划线和连字符');
    }
    const name = requireString(input.name, '商品名称', { min: 1, max: 120 });
    const category = optionalString(input.category, '商品分类', { min: 0, max: 60 });
    const description = optionalString(input.description, '商品简介', { min: 0, max: 600 });
    const topicId = requireString(input.topicId, 'topicId', { min: 1, max: 40 });
    if (!db.prepare('SELECT 1 FROM topics WHERE id = ?').get(topicId)) {
      throw badRequest('INVALID_TOPIC', '主题不存在');
    }
    const priceCents = requireInt(input.priceCents, 'priceCents', { min: 0, max: 100_000_000 });
    const status = input.status === undefined ? 'active' : String(input.status);
    if (!PRODUCT_STATUS.has(status)) throw badRequest('INVALID_STATUS', '商品状态只能是 active 或 inactive');
    const imageUrl = normalizeImageUrl(member, input.imageUrl);
    const detailPath = normalizeDetailPath(input.detailPath, normalizedId);
    const landingUrl = `${member.base_url}${detailPath}`;
    const nowIso = now().toISOString();

    return transaction(db, () => {
      const existing = db.prepare('SELECT * FROM product_ref WHERE product_id = ?').get(normalizedId);
      if (existing && existing.member_id !== siteId) {
        throw forbidden('商品编号已属于其他会员');
      }
      if (existing) {
        db.prepare(
          `UPDATE product_ref SET name = ?, category = ?, topic_id = ?, description = ?, price_cents = ?,
             image_url = ?, landing_url = ?, status = ?, synced_at = ?, updated_at = ? WHERE product_id = ?`,
        ).run(
          name,
          category,
          topicId,
          description,
          priceCents,
          imageUrl,
          landingUrl,
          status,
          nowIso,
          nowIso,
          normalizedId,
        );
      } else {
        db.prepare(
          `INSERT INTO product_ref (product_id, member_id, name, category, topic_id, description,
             price_cents, image_url, landing_url, status, synced_at, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run(
          normalizedId,
          siteId,
          name,
          category,
          topicId,
          description,
          priceCents,
          imageUrl,
          landingUrl,
          status,
          nowIso,
          nowIso,
          nowIso,
        );
      }
      return serializeProductRef(getProductRow(db, normalizedId));
    });
  }

  function getProductRef(productId) {
    const row = getProductRow(db, productId);
    if (!row) throw notFound('商品快照不存在');
    return serializeProductRef(row);
  }

  function listProductRefs(filters = {}) {
    const where = [];
    const params = [];
    if (filters.memberId) {
      where.push('p.member_id = ?');
      params.push(filters.memberId);
    }
    if (filters.topicId) {
      where.push('p.topic_id = ?');
      params.push(filters.topicId);
    }
    if (filters.status) {
      where.push('p.status = ?');
      params.push(filters.status);
    }
    const sql = `SELECT p.*, t.label AS topic_label FROM product_ref p
                 JOIN topics t ON t.id = p.topic_id
                 ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
                 ORDER BY p.product_id`;
    return db.prepare(sql).all(...params).map(serializeProductRef);
  }

  return { syncProduct, getProductRef, listProductRefs, serializeProductRef };
}
