import test from 'node:test';
import assert from 'node:assert/strict';
import { createTestEnvironment, TEST_PRODUCT_ID } from './helpers.js';

async function withEnv(fn, options) {
  const env = await createTestEnvironment(options);
  try {
    return await fn(env);
  } finally {
    await env.close();
  }
}

async function createAccount(env, adminToken, input) {
  return env.call('taobaobao', '/api/admin/users', {
    method: 'POST',
    token: adminToken,
    body: input,
  });
}

async function passwordLogin(env, email, password) {
  return env.call('taobaobao', '/api/auth/login', {
    method: 'POST',
    body: { site: 'taobaobao', email, password },
  });
}

test('淘宝宝三类本地账号：管理员可登录，角色权限与跨站身份相互隔离', async () => {
  await withEnv(async (env) => {
    const adminLogin = await passwordLogin(env, 'admin@taobaobao.test', 'admin123');
    assert.equal(adminLogin.status, 200);
    assert.equal(adminLogin.data.session.user.role, 'admin');
    assert.equal(adminLogin.data.session.user.roleLabel, '电商管理员');
    assert.equal(adminLogin.data.session.user.status, 'active');
    assert.equal(adminLogin.data.session.user.globalUid, null, '电商管理员不绑定跨站广告身份');
    const admin = adminLogin.data.token;

    const me = await env.call('taobaobao', '/api/auth/me', { token: admin });
    assert.equal(me.status, 200);
    assert.equal(me.data.session.user.role, 'admin');

    const overview = await env.call('taobaobao', '/api/admin/overview', { token: admin });
    assert.equal(overview.status, 200);
    assert.deepEqual(overview.data.accounts, {
      total: 5, reader: 3, merchant: 1, admin: 1, active: 5, disabled: 0,
    });
    assert.equal(overview.data.products.total, 28);
    assert.equal(overview.data.products.active, 28);

    const reader = await env.login('taobaobao', 'xiaobai');
    const merchant = await env.loginMerchant();
    for (const token of [reader, merchant]) {
      const denied = await env.call('taobaobao', '/api/admin/overview', { token });
      assert.equal(denied.status, 403);
      assert.equal(denied.data.error.code, 'FORBIDDEN');
      const deniedUsers = await env.call('taobaobao', '/api/admin/users', { token });
      assert.equal(deniedUsers.status, 403);
    }

    const adminOnMerchantRoute = await env.call('taobaobao', '/api/merchant/products', { token: admin });
    assert.equal(adminOnMerchantRoute.status, 403);
    assert.equal(adminOnMerchantRoute.data.error.code, 'FORBIDDEN');

    const adminInterest = await env.call('taobaobao', '/api/me/interest', { token: admin });
    assert.equal(adminInterest.status, 403);
    const readerInterest = await env.call('taobaobao', '/api/me/interest', { token: reader });
    assert.equal(readerInterest.status, 200);

    const adminView = await env.call('taobaobao', `/api/products/${TEST_PRODUCT_ID}/view`, {
      method: 'POST', token: admin, body: { eventId: 'admin-view-1' },
    });
    assert.equal(adminView.status, 200);
    assert.equal(adminView.data.counted, false);
    assert.equal(adminView.data.reason, 'ADMIN_NOT_A_READER');

    const merchantView = await env.call('taobaobao', `/api/products/${TEST_PRODUCT_ID}/view`, {
      method: 'POST', token: merchant, body: { eventId: 'merchant-view-1' },
    });
    assert.equal(merchantView.data.counted, false);
    assert.equal(merchantView.data.reason, 'MERCHANT_NOT_A_READER');

    const adminIdentity = env.adsDb
      .prepare("SELECT COUNT(*) AS c FROM identity_map WHERE member_id = 'taobaobao' AND local_user_id = 5")
      .get();
    assert.equal(adminIdentity.c, 0, '管理员登录不应写入 ads 跨站身份映射');
    const merchantIdentity = env.adsDb
      .prepare("SELECT COUNT(*) AS c FROM identity_map WHERE member_id = 'taobaobao' AND local_user_id = 4")
      .get();
    assert.equal(merchantIdentity.c, 0, '商家登录不应写入 ads 跨站身份映射');
  });
});

test('电商管理员创建账号、修改资料、重置密码并启停账号，操作写入审计日志', async () => {
  await withEnv(async (env) => {
    const adminLogin = await passwordLogin(env, 'admin@taobaobao.test', 'admin123');
    const admin = adminLogin.data.token;
    const adminId = adminLogin.data.session.user.id;

    const createdReader = await createAccount(env, admin, {
      role: 'reader',
      displayName: '新用户',
      email: 'newbie@taobaobao.test',
      password: 'firstpass1',
    });
    assert.equal(createdReader.status, 200);
    assert.equal(createdReader.data.role, 'reader');
    assert.equal(createdReader.data.roleLabel, '用户');
    assert.equal(createdReader.data.status, 'active');
    assert.equal(createdReader.data.globalUid, null);
    const readerId = createdReader.data.id;

    const createdMerchant = await createAccount(env, admin, {
      role: 'merchant',
      displayName: '山海生活馆',
      email: 'shanhai@taobaobao.test',
      password: 'merchant123',
    });
    assert.equal(createdMerchant.status, 200);
    assert.equal(createdMerchant.data.role, 'merchant');
    assert.equal(createdMerchant.data.roleLabel, '电商商家');

    const duplicate = await createAccount(env, admin, {
      role: 'reader',
      displayName: '重复邮箱',
      email: 'NEWBIE@taobaobao.test',
      password: 'firstpass1',
    });
    assert.equal(duplicate.status, 409);
    assert.equal(duplicate.data.error.code, 'EMAIL_TAKEN');

    const invalidRole = await createAccount(env, admin, {
      role: 'superadmin',
      displayName: '非法角色',
      email: 'invalid-role@taobaobao.test',
      password: 'firstpass1',
    });
    assert.equal(invalidRole.status, 400);
    assert.equal(invalidRole.data.error.code, 'INVALID_ROLE');

    const weakPassword = await createAccount(env, admin, {
      role: 'reader',
      displayName: '弱密码',
      email: 'weak@taobaobao.test',
      password: '123',
    });
    assert.equal(weakPassword.status, 400);
    assert.equal(weakPassword.data.error.code, 'INVALID_PASSWORD');

    const firstLogin = await passwordLogin(env, 'newbie@taobaobao.test', 'firstpass1');
    assert.equal(firstLogin.status, 200);
    assert.equal(firstLogin.data.session.user.role, 'reader');
    assert.equal(firstLogin.data.session.user.roleLabel, '用户');
    assert.ok(firstLogin.data.session.user.globalUid > 0, '普通用户首次登录后绑定跨站身份');
    const readerToken = firstLogin.data.token;
    assert.ok(
      env.adsDb
        .prepare("SELECT 1 FROM identity_map WHERE member_id = 'taobaobao' AND local_user_id = ?")
        .get(readerId),
    );

    const patched = await env.call('taobaobao', `/api/admin/users/${readerId}`, {
      method: 'PATCH', token: admin, body: { displayName: '新用户改名' },
    });
    assert.equal(patched.status, 200);
    assert.equal(patched.data.displayName, '新用户改名');
    const afterPatchMe = await env.call('taobaobao', '/api/auth/me', { token: readerToken });
    assert.equal(afterPatchMe.data.session.user.displayName, '新用户改名');

    const reset = await env.call('taobaobao', `/api/admin/users/${readerId}/reset-password`, {
      method: 'POST', token: admin, body: { password: 'secondpass2' },
    });
    assert.equal(reset.status, 200);
    assert.equal(reset.data.sessionsRevoked, true);
    const oldSession = await env.call('taobaobao', '/api/auth/me', { token: readerToken });
    assert.equal(oldSession.data.session, null, '重置密码后旧会话失效');
    const oldPassword = await passwordLogin(env, 'newbie@taobaobao.test', 'firstpass1');
    assert.equal(oldPassword.status, 401);
    const newPassword = await passwordLogin(env, 'newbie@taobaobao.test', 'secondpass2');
    assert.equal(newPassword.status, 200);
    const secondToken = newPassword.data.token;

    const disabled = await env.call('taobaobao', `/api/admin/users/${readerId}/status`, {
      method: 'POST', token: admin, body: { status: 'disabled' },
    });
    assert.equal(disabled.status, 200);
    assert.equal(disabled.data.status, 'disabled');
    const blocked = await passwordLogin(env, 'newbie@taobaobao.test', 'secondpass2');
    assert.equal(blocked.status, 403);
    assert.equal(blocked.data.error.code, 'ACCOUNT_DISABLED');
    const revoked = await env.call('taobaobao', '/api/auth/me', { token: secondToken });
    assert.equal(revoked.data.session, null, '停用账号后旧会话立即失效');

    const enabled = await env.call('taobaobao', `/api/admin/users/${readerId}/status`, {
      method: 'POST', token: admin, body: { status: 'active' },
    });
    assert.equal(enabled.status, 200);
    assert.equal(enabled.data.status, 'active');
    const loginAgain = await passwordLogin(env, 'newbie@taobaobao.test', 'secondpass2');
    assert.equal(loginAgain.status, 200);

    const selfDisable = await env.call('taobaobao', `/api/admin/users/${adminId}/status`, {
      method: 'POST', token: admin, body: { status: 'disabled' },
    });
    assert.equal(selfDisable.status, 400);
    assert.equal(selfDisable.data.error.code, 'SELF_DISABLE');
    const selfReset = await env.call('taobaobao', `/api/admin/users/${adminId}/reset-password`, {
      method: 'POST', token: admin, body: { password: 'whatever123' },
    });
    assert.equal(selfReset.status, 400);
    assert.equal(selfReset.data.error.code, 'SELF_PASSWORD_RESET');

    const filtered = await env.call('taobaobao', '/api/admin/users?role=merchant&q=shanhai', { token: admin });
    assert.equal(filtered.status, 200);
    assert.equal(filtered.data.users.length, 1);
    assert.equal(filtered.data.users[0].email, 'shanhai@taobaobao.test');
    assert.equal(filtered.data.users[0].productCount, 0);
    assert.ok(filtered.data.counts.merchant >= 2, '计数反映全部账号而不是仅筛选结果');

    const mismatchedRole = await env.call('taobaobao', '/api/admin/users?role=reader', { token: admin });
    assert.ok(mismatchedRole.data.users.every((user) => user.role === 'reader'));

    const logs = await env.call('taobaobao', '/api/admin/audit-logs?limit=50', { token: admin });
    assert.equal(logs.status, 200);
    const actions = logs.data.logs.map((log) => log.action);
    for (const expected of ['USER_CREATE', 'USER_UPDATE', 'USER_PASSWORD_RESET', 'USER_STATUS']) {
      assert.ok(actions.includes(expected), `审计日志应包含 ${expected}`);
    }
    assert.ok(logs.data.logs.some((log) => log.summary.includes('newbie@taobaobao.test')));
    assert.ok(logs.data.logs.every((log) => log.actorName === '淘宝宝管理员'));
  });
});

test('商家只能管理自己名下的商品与广告；管理员可做商品上下架与同步治理', async () => {
  await withEnv(async (env) => {
    const admin = await env.loginShopAdmin();
    const merchantA = await env.loginMerchant();

    const created = await createAccount(env, admin, {
      role: 'merchant',
      displayName: '新锐商家',
      email: 'newmerchant@taobaobao.test',
      password: 'merchant123',
    });
    assert.equal(created.status, 200);
    const merchantBId = created.data.id;
    const merchantBLogin = await passwordLogin(env, 'newmerchant@taobaobao.test', 'merchant123');
    assert.equal(merchantBLogin.status, 200);
    assert.equal(merchantBLogin.data.session.user.role, 'merchant');
    const merchantB = merchantBLogin.data.token;

    const listA0 = await env.call('taobaobao', '/api/merchant/products', { token: merchantA });
    const listB0 = await env.call('taobaobao', '/api/merchant/products', { token: merchantB });
    assert.equal(listA0.data.products.length, 28);
    assert.equal(listB0.data.products.length, 0, '新商家看不到其他商家的商品');

    const productBody = {
      name: '山海手冲咖啡壶', category: '咖啡器具', topicId: 'food',
      description: '测试商家归属：新商家创建的商品只属于自己。', priceCents: 16800, imageUrl: '', status: 'active',
    };
    const createdProduct = await env.call('taobaobao', '/api/merchant/products', {
      method: 'POST', token: merchantB, body: productBody,
    });
    assert.equal(createdProduct.status, 200);
    assert.equal(createdProduct.data.synced, true);
    const productId = createdProduct.data.product.productId;
    assert.equal(createdProduct.data.product.ownerUserId, merchantBId);

    const listA = await env.call('taobaobao', '/api/merchant/products', { token: merchantA });
    const listB = await env.call('taobaobao', '/api/merchant/products', { token: merchantB });
    assert.equal(listA.data.products.some((p) => p.productId === productId), false);
    assert.equal(listB.data.products.length, 1);
    assert.equal(listB.data.products[0].productId, productId);

    const foreignUpdate = await env.call('taobaobao', `/api/merchant/products/${productId}`, {
      method: 'PUT', token: merchantA, body: { ...productBody, name: '跨商家修改' },
    });
    assert.equal(foreignUpdate.status, 403);
    assert.equal(foreignUpdate.data.error.code, 'FORBIDDEN');
    const foreignStatus = await env.call('taobaobao', `/api/merchant/products/${productId}/status`, {
      method: 'POST', token: merchantA, body: { status: 'inactive' },
    });
    assert.equal(foreignStatus.status, 403);
    const newMerchantOnSeedProduct = await env.call('taobaobao', `/api/merchant/products/${TEST_PRODUCT_ID}/sync`, {
      method: 'POST', token: merchantB, body: {},
    });
    assert.equal(newMerchantOnSeedProduct.status, 403);

    const campaignBody = {
      name: '新商家商品推广', productId,
      startAt: '2026-12-16', endAt: '2026-12-30',
      totalBudgetCents: 50000, frequencyPerDay: 2, priority: 0.5,
      creatives: [{ slotId: 'bilili_feed', title: '山海手冲咖啡壶', body: '把山野的风味带进日常。', ctaText: '去淘宝宝看看' }],
    };
    const foreignCampaign = await env.call('taobaobao', '/api/merchant/campaigns', {
      method: 'POST', token: merchantA, body: { ...campaignBody, name: '借用他人商品' },
    });
    assert.equal(foreignCampaign.status, 403);
    const ownCampaign = await env.call('taobaobao', '/api/merchant/campaigns', {
      method: 'POST', token: merchantB, body: campaignBody,
    });
    assert.equal(ownCampaign.status, 200);
    assert.equal(ownCampaign.data.productId, productId);
    const campaignId = ownCampaign.data.id;

    const campaignsA = await env.call('taobaobao', '/api/merchant/campaigns', { token: merchantA });
    const campaignsB = await env.call('taobaobao', '/api/merchant/campaigns', { token: merchantB });
    assert.equal(campaignsA.data.items.some((c) => c.id === campaignId), false);
    assert.equal(campaignsB.data.items.length, 1);
    assert.equal(campaignsB.data.items[0].id, campaignId);
    const foreignDetail = await env.call('taobaobao', `/api/merchant/campaigns/${campaignId}`, { token: merchantA });
    assert.equal(foreignDetail.status, 404);
    const foreignSubmit = await env.call('taobaobao', `/api/merchant/campaigns/${campaignId}/submit`, {
      method: 'POST', token: merchantA, body: {},
    });
    assert.equal(foreignSubmit.status, 404);

    const adminProducts = await env.call('taobaobao', '/api/admin/products', { token: admin });
    assert.equal(adminProducts.status, 200);
    const inAdminList = adminProducts.data.products.find((p) => p.productId === productId);
    assert.ok(inAdminList);
    assert.equal(inAdminList.ownerName, '新锐商家');
    assert.equal(inAdminList.ownerEmail, 'newmerchant@taobaobao.test');
    assert.equal(adminProducts.data.counts.total, 29);

    const turnedOff = await env.call('taobaobao', `/api/admin/products/${productId}/status`, {
      method: 'POST', token: admin, body: { status: 'inactive' },
    });
    assert.equal(turnedOff.status, 200);
    assert.equal(turnedOff.data.product.status, 'inactive');
    assert.equal(turnedOff.data.synced, true);
    assert.equal(env.adsDb.prepare('SELECT status FROM product_ref WHERE product_id = ?').get(productId).status, 'inactive');

    const inactiveCampaign = await env.call('taobaobao', '/api/merchant/campaigns', {
      method: 'POST', token: merchantB, body: { ...campaignBody, name: '下架商品不可推广' },
    });
    assert.equal(inactiveCampaign.status, 400);
    assert.equal(inactiveCampaign.data.error.code, 'PRODUCT_INACTIVE');

    const filteredInactive = await env.call('taobaobao', '/api/admin/products?status=inactive', { token: admin });
    assert.ok(filteredInactive.data.products.some((p) => p.productId === productId));
    assert.ok(filteredInactive.data.products.every((p) => p.status === 'inactive'));

    const restored = await env.call('taobaobao', `/api/admin/products/${productId}/status`, {
      method: 'POST', token: admin, body: { status: 'active' },
    });
    assert.equal(restored.status, 200);
    assert.equal(restored.data.synced, true);
    assert.equal(env.adsDb.prepare('SELECT status FROM product_ref WHERE product_id = ?').get(productId).status, 'active');

    const resynced = await env.call('taobaobao', `/api/admin/products/${productId}/sync`, {
      method: 'POST', token: admin, body: {},
    });
    assert.equal(resynced.status, 200);
    assert.equal(resynced.data.synced, true);

    const logs = await env.call('taobaobao', '/api/admin/audit-logs?limit=50', { token: admin });
    const productLogs = logs.data.logs.filter((log) => log.targetType === 'product' && log.targetId === productId);
    assert.ok(productLogs.some((log) => log.action === 'PRODUCT_STATUS' && log.summary.includes('下架')));
    assert.ok(productLogs.some((log) => log.action === 'PRODUCT_STATUS' && log.summary.includes('上架')));
    assert.ok(productLogs.some((log) => log.action === 'PRODUCT_SYNC'));

    const invalidStatus = await env.call('taobaobao', `/api/admin/products/${productId}/status`, {
      method: 'POST', token: admin, body: { status: 'deleted' },
    });
    assert.equal(invalidStatus.status, 400);
    assert.equal(invalidStatus.data.error.code, 'INVALID_STATUS');

    const merchantOnAdmin = await env.call('taobaobao', '/api/admin/products', { token: merchantB });
    assert.equal(merchantOnAdmin.status, 403);
  });
});
