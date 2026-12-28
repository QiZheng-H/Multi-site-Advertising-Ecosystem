import { badRequest, notFound, requireInt, requireString, optionalString } from '../core/errors.js';
import { randomId } from '../core/security.js';
import { transaction } from './db.js';

function serializeProduct(row) {
  if (!row) return null;
  return {
    productId: row.product_id,
    name: row.name,
    category: row.category,
    topicId: row.topic_id,
    topicLabel: row.topic_label || undefined,
    description: row.description,
    priceCents: row.price_cents,
    imageUrl: row.image_url,
    detailPath: row.detail_path,
    status: row.status,
    syncStatus: row.sync_status,
    syncError: row.sync_error || null,
    syncedAt: row.synced_at || null,
    ownerUserId: row.owner_user_id ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * Taobaobao-owned product catalogue. It never reads ads.sqlite; the BFF pushes
 * snapshots to ads through GET/PUT server-side APIs with the site key.
 */
export function createCatalogService({ db, config, now }) {
  function siteRow() {
    const row = db.prepare('SELECT * FROM site_meta WHERE id = ?').get(config.siteId);
    if (!row) throw notFound('站点尚未初始化');
    return row;
  }

  function serializeSite(row = siteRow()) {
    return {
      id: row.id,
      name: row.name,
      fullName: row.full_name,
      tagline: row.tagline,
      description: row.description,
      accentColor: row.accent_color,
    };
  }

  function listTopics() {
    return db
      .prepare('SELECT topic_id AS id, label, description, sort_order FROM topics ORDER BY sort_order')
      .all()
      .map((row) => ({ id: row.id, label: row.label, description: row.description }));
  }

  function listCategories() {
    return db
      .prepare("SELECT DISTINCT category FROM products WHERE category <> '' ORDER BY category")
      .all()
      .map((row) => row.category);
  }

  function productRow(productId) {
    return db
      .prepare(
        `SELECT p.*, t.label AS topic_label FROM products p
         JOIN topics t ON t.topic_id = p.topic_id WHERE p.product_id = ?`,
      )
      .get(productId);
  }

  function getProduct(productId) {
    const row = productRow(productId);
    if (!row) throw notFound('商品不存在');
    return serializeProduct(row);
  }

  function listProducts(filters = {}) {
    const where = [];
    const params = [];
    if (!filters.includeInactive) where.push("p.status = 'active'");
    if (filters.topicId) {
      where.push('p.topic_id = ?');
      params.push(String(filters.topicId));
    }
    if (filters.category) {
      where.push('p.category = ?');
      params.push(String(filters.category));
    }
    if (filters.ownerUserId !== undefined && filters.ownerUserId !== null) {
      where.push('p.owner_user_id = ?');
      params.push(Number(filters.ownerUserId));
    }
    if (filters.q) {
      where.push('(p.name LIKE ? OR p.description LIKE ?)');
      const q = `%${filters.q}%`;
      params.push(q, q);
    }
    const sql = `SELECT p.*, t.label AS topic_label FROM products p
                 JOIN topics t ON t.topic_id = p.topic_id
                 ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
                 ORDER BY p.created_at DESC, p.product_id`;
    return db.prepare(sql).all(...params).map(serializeProduct);
  }

  function normalizeImageUrl(value) {
    const text = optionalString(value, 'imageUrl', { min: 0, max: 500 });
    if (!text) return '';
    if (text.startsWith('/')) return text;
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

  function normalizeInput(input, existing = null) {
    const name = requireString(input.name, '商品名称', { min: 1, max: 120 });
    const category = optionalString(input.category, '商品分类', { min: 0, max: 60 });
    const topicId = requireString(input.topicId, '主题', { min: 1, max: 40 });
    if (!db.prepare('SELECT 1 FROM topics WHERE topic_id = ?').get(topicId)) {
      throw badRequest('INVALID_TOPIC', '主题不存在');
    }
    const description = optionalString(input.description, '商品简介', { min: 0, max: 600 });
    const priceCents = requireInt(input.priceCents, '价格（分）', { min: 0, max: 100_000_000 });
    const imageUrl = input.imageUrl !== undefined ? normalizeImageUrl(input.imageUrl) : existing?.image_url || '';
    let status = input.status !== undefined ? String(input.status) : existing?.status || 'active';
    if (!['active', 'inactive'].includes(status)) throw badRequest('INVALID_STATUS', '商品状态只能是 active 或 inactive');
    return { name, category, topicId, description, priceCents, imageUrl, status };
  }

  function createProduct(input = {}, ownerUserId = null) {
    const data = normalizeInput(input);
    const nowIso = now().toISOString();
    let productId;
    for (let i = 0; i < 5; i += 1) {
      const candidate = `tb_${Date.now().toString(36)}${randomId(3)}`;
      if (!db.prepare('SELECT 1 FROM products WHERE product_id = ?').get(candidate)) {
        productId = candidate;
        break;
      }
    }
    if (!productId) throw new Error('无法生成唯一商品编号');
    transaction(db, () => {
      db.prepare(
        `INSERT INTO products (product_id, name, category, topic_id, description, price_cents, image_url,
                               detail_path, status, sync_status, sync_error, synced_at, owner_user_id,
                               created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'failed', '尚未同步到广告平台', NULL, ?, ?, ?)`,
      ).run(
        productId,
        data.name,
        data.category,
        data.topicId,
        data.description,
        data.priceCents,
        data.imageUrl,
        `/products/${productId}`,
        data.status,
        ownerUserId,
        nowIso,
        nowIso,
      );
    });
    return getProduct(productId);
  }

  function updateProduct(productId, input = {}) {
    const existing = productRow(productId);
    if (!existing) throw notFound('商品不存在');
    const data = normalizeInput(input, existing);
    transaction(db, () => {
      db.prepare(
        `UPDATE products SET name = ?, category = ?, topic_id = ?, description = ?, price_cents = ?, image_url = ?,
                             status = ?, updated_at = ? WHERE product_id = ?`,
      ).run(
        data.name,
        data.category,
        data.topicId,
        data.description,
        data.priceCents,
        data.imageUrl,
        data.status,
        now().toISOString(),
        productId,
      );
    });
    return getProduct(productId);
  }

  function setStatus(productId, status) {
    if (!['active', 'inactive'].includes(status)) throw badRequest('INVALID_STATUS', '商品状态只能是 active 或 inactive');
    const existing = productRow(productId);
    if (!existing) throw notFound('商品不存在');
    db.prepare('UPDATE products SET status = ?, updated_at = ? WHERE product_id = ?').run(
      status,
      now().toISOString(),
      productId,
    );
    return getProduct(productId);
  }

  function markSync(productId, { ok, error }) {
    const nowIso = now().toISOString();
    db.prepare(
      `UPDATE products SET sync_status = ?, sync_error = ?, synced_at = CASE WHEN ? = 1 THEN ? ELSE synced_at END
       WHERE product_id = ?`,
    ).run(ok ? 'synced' : 'failed', ok ? null : String(error || '同步失败').slice(0, 300), ok ? 1 : 0, nowIso, productId);
    return getProduct(productId);
  }

  function localMeta() {
    return {
      productName: '淘宝宝 · 电商',
      site: serializeSite(),
      topics: listTopics(),
      categories: listCategories(),
      generatedAt: now().toISOString(),
    };
  }

  return {
    siteRow,
    serializeSite,
    listTopics,
    listCategories,
    serializeProduct,
    listProducts,
    getProduct,
    createProduct,
    updateProduct,
    setStatus,
    markSync,
    localMeta,
  };
}
