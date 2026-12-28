import { badRequest, conflict, notFound, requireString } from '../core/errors.js';
import { hashPassword, normalizeEmail } from '../core/security.js';
import { transaction } from './db.js';

export const ACCOUNT_ROLE_LABELS = {
  reader: '用户',
  merchant: '电商商家',
  admin: '电商管理员',
};

export const ADMIN_ACTION_LABELS = {
  USER_CREATE: '创建账号',
  USER_UPDATE: '修改账号',
  USER_STATUS: '更改账号状态',
  USER_PASSWORD_RESET: '重置登录密码',
  PRODUCT_STATUS: '商品上下架',
  PRODUCT_SYNC: '重试商品同步',
};

const ASSIGNABLE_ROLES = new Set(['reader', 'merchant', 'admin']);
const ACCOUNT_STATUSES = new Set(['active', 'disabled']);
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function actorFrom(actor) {
  return {
    id: actor?.id ?? null,
    displayName: String(actor?.displayName || '淘宝宝管理员'),
  };
}

function assertPassword(password) {
  if (typeof password !== 'string' || password.length < 6 || password.length > 128) {
    throw badRequest('INVALID_PASSWORD', '密码长度需在 6 到 128 个字符之间');
  }
  return password;
}

function parseUserId(value) {
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0) throw notFound('账号不存在');
  return id;
}

/**
 * Taobaobao-local administration: account lifecycle and product governance.
 * It has no access to ads.sqlite and never links non-reader accounts to the
 * cross-site advertising identity.
 */
export function createAdminService({ db, catalog, now }) {
  function userRowById(id) {
    return db.prepare('SELECT * FROM users WHERE local_user_id = ?').get(parseUserId(id));
  }

  function productStatsByOwner() {
    const rows = db
      .prepare(
        `SELECT owner_user_id,
                COUNT(*) AS product_count,
                SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) AS active_count
         FROM products
         WHERE owner_user_id IS NOT NULL
         GROUP BY owner_user_id`,
      )
      .all();
    return new Map(
      rows.map((row) => [
        row.owner_user_id,
        { productCount: Number(row.product_count), activeProductCount: Number(row.active_count || 0) },
      ]),
    );
  }

  function serializeUser(row, productStats = productStatsByOwner()) {
    const stats = productStats.get(row.local_user_id) || { productCount: 0, activeProductCount: 0 };
    return {
      id: row.local_user_id,
      email: row.email,
      displayName: row.display_name,
      role: row.role,
      roleLabel: ACCOUNT_ROLE_LABELS[row.role] || row.role,
      status: row.status || 'active',
      globalUid: row.global_uid || null,
      productCount: stats.productCount,
      activeProductCount: stats.activeProductCount,
      createdAt: row.created_at,
    };
  }

  function userCounts() {
    const rows = db.prepare('SELECT role, status, COUNT(*) AS c FROM users GROUP BY role, status').all();
    const counts = { total: 0, reader: 0, merchant: 0, admin: 0, active: 0, disabled: 0 };
    for (const row of rows) {
      const count = Number(row.c);
      counts.total += count;
      if (Object.hasOwn(counts, row.role)) counts[row.role] += count;
      if (row.status === 'disabled') counts.disabled += count;
      else counts.active += count;
    }
    return counts;
  }

  function listUsers(filters = {}) {
    const rows = db.prepare('SELECT * FROM users ORDER BY local_user_id DESC').all();
    const stats = productStatsByOwner();
    const role = typeof filters.role === 'string' ? filters.role : '';
    const status = typeof filters.status === 'string' ? filters.status : '';
    const q = typeof filters.q === 'string' ? filters.q.trim().toLowerCase() : '';
    const users = rows
      .filter((row) => (!role || row.role === role))
      .filter((row) => (!status || (row.status || 'active') === status))
      .filter(
        (row) =>
          !q ||
          row.email.toLowerCase().includes(q) ||
          row.display_name.toLowerCase().includes(q) ||
          String(row.local_user_id) === q,
      )
      .map((row) => serializeUser(row, stats));
    return { users, counts: userCounts() };
  }

  function recordAudit({ actor, action, targetType, targetId, summary }) {
    const who = actorFrom(actor);
    const createdAt = now().toISOString();
    const result = db
      .prepare(
        `INSERT INTO admin_audit_logs
           (actor_user_id, actor_name, action, target_type, target_id, summary, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(who.id, who.displayName, action, targetType, String(targetId), String(summary || ''), createdAt);
    return {
      id: Number(result.lastInsertRowid),
      actorId: who.id,
      actorName: who.displayName,
      action,
      actionLabel: ADMIN_ACTION_LABELS[action] || action,
      targetType,
      targetId: String(targetId),
      summary: String(summary || ''),
      createdAt,
    };
  }

  function listAuditLogs(limit = 100) {
    const parsed = Number(limit);
    const max = Number.isInteger(parsed) && parsed > 0 ? Math.min(parsed, 200) : 100;
    return db
      .prepare('SELECT * FROM admin_audit_logs ORDER BY id DESC LIMIT ?')
      .all(max)
      .map((row) => ({
        id: row.id,
        actorId: row.actor_user_id,
        actorName: row.actor_name,
        action: row.action,
        actionLabel: ADMIN_ACTION_LABELS[row.action] || row.action,
        targetType: row.target_type,
        targetId: row.target_id,
        summary: row.summary,
        createdAt: row.created_at,
      }));
  }

  function createUser(input = {}, actor) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
      throw badRequest('INVALID_INPUT', '请求体格式不正确');
    }
    const email = normalizeEmail(input.email);
    if (!EMAIL_PATTERN.test(email) || email.length > 254) {
      throw badRequest('INVALID_EMAIL', '请输入有效的邮箱地址');
    }
    const displayName = requireString(input.displayName, '显示名称', { min: 1, max: 40 });
    const role = String(input.role || 'reader');
    if (!ASSIGNABLE_ROLES.has(role)) {
      throw badRequest('INVALID_ROLE', '账号角色只能是用户、电商商家或电商管理员');
    }
    const password = assertPassword(input.password);
    if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(email)) {
      throw conflict('EMAIL_TAKEN', '该邮箱已存在淘宝宝本地账号');
    }
    const createdAt = now().toISOString();
    let userId;
    try {
      transaction(db, () => {
        const result = db
          .prepare(
            `INSERT INTO users (email, password_hash, display_name, role, global_uid, status, created_at)
             VALUES (?, ?, ?, ?, NULL, 'active', ?)`,
          )
          .run(email, hashPassword(password), displayName, role, createdAt);
        userId = Number(result.lastInsertRowid);
        recordAudit({
          actor,
          action: 'USER_CREATE',
          targetType: 'user',
          targetId: userId,
          summary: `创建${ACCOUNT_ROLE_LABELS[role]}账号「${displayName}」(${email})`,
        });
      });
    } catch (error) {
      if (String(error?.message || '').includes('UNIQUE constraint failed')) {
        throw conflict('EMAIL_TAKEN', '该邮箱已存在淘宝宝本地账号');
      }
      throw error;
    }
    return serializeUser(userRowById(userId));
  }

  function updateUser(userId, input = {}, actor) {
    const row = userRowById(userId);
    if (!row) throw notFound('账号不存在');
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
      throw badRequest('INVALID_INPUT', '请求体格式不正确');
    }
    const displayName = requireString(input.displayName, '显示名称', { min: 1, max: 40 });
    if (displayName === row.display_name) return serializeUser(row);
    transaction(db, () => {
      db.prepare('UPDATE users SET display_name = ? WHERE local_user_id = ?').run(displayName, row.local_user_id);
      recordAudit({
        actor,
        action: 'USER_UPDATE',
        targetType: 'user',
        targetId: row.local_user_id,
        summary: `将账号「${row.email}」的显示名称由「${row.display_name}」改为「${displayName}」`,
      });
    });
    return serializeUser(userRowById(row.local_user_id));
  }

  function setUserStatus(userId, status, actor) {
    const row = userRowById(userId);
    if (!row) throw notFound('账号不存在');
    if (!ACCOUNT_STATUSES.has(status)) throw badRequest('INVALID_STATUS', '账号状态只能是 active 或 disabled');
    const currentStatus = row.status || 'active';
    if (currentStatus === status) return serializeUser(row);
    const who = actorFrom(actor);
    if (status === 'disabled' && row.local_user_id === who.id) {
      throw badRequest('SELF_DISABLE', '不能停用当前登录的账号');
    }
    if (status === 'disabled' && row.role === 'admin') {
      const activeAdmins = Number(
        db.prepare("SELECT COUNT(*) AS c FROM users WHERE role = 'admin' AND status = 'active'").get().c,
      );
      if (activeAdmins <= 1) {
        throw badRequest('LAST_ADMIN', '至少需要保留一个启用状态的电商管理员');
      }
    }
    transaction(db, () => {
      db.prepare('UPDATE users SET status = ? WHERE local_user_id = ?').run(status, row.local_user_id);
      if (status === 'disabled') {
        db.prepare('DELETE FROM sessions WHERE local_user_id = ?').run(row.local_user_id);
      }
      recordAudit({
        actor,
        action: 'USER_STATUS',
        targetType: 'user',
        targetId: row.local_user_id,
        summary: `${status === 'disabled' ? '停用' : '启用'}${ACCOUNT_ROLE_LABELS[row.role] || '账号'}「${row.display_name}」(${row.email})`,
      });
    });
    return serializeUser(userRowById(row.local_user_id));
  }

  function resetUserPassword(userId, password, actor) {
    const row = userRowById(userId);
    if (!row) throw notFound('账号不存在');
    assertPassword(password);
    if (row.local_user_id === actorFrom(actor).id) {
      throw badRequest('SELF_PASSWORD_RESET', '不能在账号管理中重置当前登录账号的密码');
    }
    transaction(db, () => {
      db.prepare('UPDATE users SET password_hash = ? WHERE local_user_id = ?').run(
        hashPassword(password),
        row.local_user_id,
      );
      db.prepare('DELETE FROM sessions WHERE local_user_id = ?').run(row.local_user_id);
      recordAudit({
        actor,
        action: 'USER_PASSWORD_RESET',
        targetType: 'user',
        targetId: row.local_user_id,
        summary: `重置${ACCOUNT_ROLE_LABELS[row.role] || '账号'}「${row.display_name}」的登录密码，并注销其全部会话`,
      });
    });
    return { id: row.local_user_id, passwordReset: true, sessionsRevoked: true };
  }

  function productCounts() {
    const row = db
      .prepare(
        `SELECT COUNT(*) AS total,
                SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) AS active,
                SUM(CASE WHEN status = 'inactive' THEN 1 ELSE 0 END) AS inactive,
                SUM(CASE WHEN sync_status = 'failed' THEN 1 ELSE 0 END) AS sync_failed
         FROM products`,
      )
      .get();
    return {
      total: Number(row.total || 0),
      active: Number(row.active || 0),
      inactive: Number(row.inactive || 0),
      syncFailed: Number(row.sync_failed || 0),
    };
  }

  function listProducts(filters = {}) {
    let products = catalog.listProducts({
      includeInactive: true,
      topicId: filters.topicId || undefined,
      q: filters.q || undefined,
    });
    if (filters.status === 'active' || filters.status === 'inactive') {
      products = products.filter((product) => product.status === filters.status);
    }
    const owners = new Map(
      db
        .prepare('SELECT local_user_id, email, display_name, status FROM users WHERE role = ?')
        .all('merchant')
        .map((row) => [row.local_user_id, row]),
    );
    return {
      products: products.map((product) => {
        const owner = product.ownerUserId ? owners.get(product.ownerUserId) : null;
        return {
          ...product,
          ownerName: owner?.display_name || '未分配商家',
          ownerEmail: owner?.email || null,
          ownerStatus: owner?.status || null,
        };
      }),
      topics: catalog.listTopics(),
      counts: productCounts(),
    };
  }

  function getProductOverview() {
    const topics = catalog.listTopics();
    const products = catalog.listProducts({ includeInactive: true });
    const byTopic = topics.map((topic) => ({
      id: topic.id,
      label: topic.label,
      count: products.filter((product) => product.topicId === topic.id).length,
      active: products.filter((product) => product.topicId === topic.id && product.status === 'active').length,
    }));
    return { byTopic, counts: productCounts() };
  }

  function getOverview() {
    const accounts = userCounts();
    const products = productCounts();
    const byTopic = getProductOverview().byTopic;
    return {
      accounts,
      products,
      byTopic,
      recentUsers: listUsers({}).users.slice(0, 5),
      recentLogs: listAuditLogs(6),
      generatedAt: now().toISOString(),
    };
  }

  return {
    listUsers,
    createUser,
    updateUser,
    setUserStatus,
    resetUserPassword,
    listProducts,
    getOverview,
    recordAudit,
    listAuditLogs,
    userCounts,
    productCounts,
  };
}
