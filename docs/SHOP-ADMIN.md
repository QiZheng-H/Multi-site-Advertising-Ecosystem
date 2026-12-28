# 淘宝宝 · 三类本地账号与电商管理员后台

> 2026-12-28 · 在四站广告生态 v2 之上新增
>
> 目标：电商网站（淘宝宝）包含 **用户、电商商家、电商管理员** 三类账号，各自职责清晰、服务端权限隔离。

## 1. 三类账号

| 账号类型 | `users.role` | 登录后入口 | 可以做什么 | 不可以做什么 |
| --- | --- | --- | --- | --- |
| 用户（读者） | `reader` | 淘宝宝首页 | 浏览/搜索商品、商品浏览计兴趣、管理跨站个性化 | 进入商家后台或管理后台 |
| 电商商家 | `merchant` | `/merchant` | 管理**自己名下**的商品、上下架并同步，在淘宝宝创建广告并提交电商系统统一送审 | 修改其他商家的商品或广告单；进入管理后台；注册/登录广告平台；绑定跨站广告身份 |
| 电商管理员 | `admin` | `/admin/overview` | 查看治理概览、创建/编辑/启停账号、重置密码、平台侧上下架商品、重试同步、查看审计日志 | 进入商家后台；投放或审核广告；修改其他管理员自己的密码 |

三个角色都保存在 `taobaobao.sqlite` 的 `users` 表，共用同一个登录页 `/login`，但登录后按角色进入不同页面。

- 用户使用与 bilili / 微博博相同的邮箱登录后，仍按原逻辑绑定跨站 `global_uid`。
- 电商商家与电商管理员是 **淘宝宝本地账号**：`linkLocalUser` 只对 `reader` 执行，因此不会写入 `ads.sqlite` 的 `identity_map`，也不参与跨站广告兴趣。
- ads 后台的 `admin_users` 与此处的电商管理员是完全不同的表，互不共享会话和密码。`admin@zhitou.test` 仍是广告平台管理员，`admin@taobaobao.test` 是淘宝宝电商管理员。
- 账号被停用后无法登录，服务端同时删除该账号的本地会话；`authenticate()` 也会拒绝 `status=disabled` 的用户。

### 演示账号

| 角色 | 邮箱 | 密码 |
| --- | --- | --- |
| 用户 | `xiaolin@zhitou.test` / `xiaozhou@zhitou.test` / `xiaobai@zhitou.test` | `demo123` |
| 电商商家 | `merchant@taobaobao.test` | `demo123` |
| 电商管理员 | `admin@taobaobao.test` | `admin123` |

登录页的演示账号卡片会标出「用户 / 电商商家 / 电商管理员」，并显示对应密码提示。

## 2. 电商管理员后台

入口：<http://127.0.0.1:3001/admin>（未登录会跳到登录页并带回跳地址；非管理员登录后看到无权限提示与切换账号入口）。

| 页面 | 路径 | 功能 |
| --- | --- | --- |
| 管理概览 | `/admin/overview` | 平台账号/商家/在售商品统计、商品主题分布、最近管理操作、最近加入账号 |
| 账号管理 | `/admin/users` | 按角色/状态/关键词筛选；新建三类账号；编辑显示名称；重置密码；启用/停用 |
| 商品管理 | `/admin/products` | 查看全部商品及归属商家；按状态/主题/关键词筛选；平台下架/恢复上架；重试同步 |
| 管理日志 | `/admin/logs` | 最近 100 条管理员操作，按操作类型/关键词筛选 |

### 账号治理规则

- 新建账号必填：角色、显示名称、登录邮箱、初始密码（6–128 个字符）；邮箱在淘宝宝本地唯一（不区分大小写）。
- `PATCH /api/admin/users/:id` 目前只允许修改显示名称；角色与登录邮箱创建后不可在后台修改，避免把已有跨站 `global_uid` 或商品归属改乱。
- 管理员不能停用当前登录账号（`SELF_DISABLE`）；不能重置当前登录账号的密码（`SELF_PASSWORD_RESET`）。
- 停用管理员时至少保留一个启用状态的电商管理员（`LAST_ADMIN`；当前账号禁用已被 `SELF_DISABLE` 拦截）。
- 重置密码会注销该账号的全部本地会话；停用账号同样注销会话，且原有 token 立即失效。
- 每个写操作写入 `admin_audit_logs`：操作人、动作、对象类型/编号、摘要、时间。

### 商品治理规则

- 商品新增/编辑仍只能由电商商家在 `/merchant` 完成；管理员只做平台治理。
- 管理员上下架商品会复用原来的 `syncProduct()`，把 `active/inactive` 快照同步到 ads `product_ref`；同步失败保留本地状态并显示「同步失败」，可重试。
- 管理员停用商家账号 **不会自动下架该商家的商品**；停用确认框会提示商家商品数量，需要时请随后到商品管理下架。

### 商家归属与隔离

`commerce_002_local_roles` 为 `products` 新增 `owner_user_id`，现有 28 件演示商品在迁移时归给演示商家，新建商品记在当前登录商家名下。

- 商家商品列表只返回自己名下商品；编辑、上下架、重试同步都会校验 `owner_user_id`，否则 `403 FORBIDDEN`。
- 商家创建/修改/提交广告单时，淘宝宝检查商品和广告单归属：新增广告单记 `owner_user_id`，列表只返回自己的广告单，详情/修改/提交其他商家的广告单返回 `404`。广告草稿保存在 `merchant_campaigns`，提交后由淘宝宝 BFF 统一调用广告平台会员接口（带站点密钥与 `sourceRef`）；电商商家没有广告平台账号，广告平台后台的 `advertiser` 只读账号也不得代商家直接创建/编辑/送审。
- 管理员商品列表附带商家名称与邮箱，用于确认归属。

## 3. 数据与迁移

迁移 `commerce_002_local_roles`（`packages/commerce-server/db.js`）：

1. 重建 `users` 表：`role` 允许 `reader | merchant | admin`，新增 `status`（`active | disabled`，默认 `active`）。因为需要改 CHECK 约束，迁移时临时关闭外键，重建完成后再开启；`sessions` 的外键仍指向 `users`。
2. `products` 新增 `owner_user_id` 并回填给现有商家；新增索引 `idx_products_owner`。
3. 新增 `admin_audit_logs` 审计表与索引。
4. 老数据库在下次启动时由 `ensureShopAdminAccounts()` 补上 `admin@taobaobao.test` 演示管理员（已存在则跳过）；新库直接 seed 三类账号。

现有数据库升级不需要重新 `reset-demo`：启动时 `openDatabase()` 自动执行迁移并补管理员。实测旧库升级后保留原账号、商品和会话，28 件商品归属商家 #4，外键检查无异常。

### 广告单归属（`commerce_003_merchant_campaigns`）

- 新增 `merchant_campaigns` 表，保存电商侧广告单：`owner_user_id`、商品/主题、投放设置、素材 JSON、电商审核状态（`DRAFT|PUSHING|PUSH_FAILED|PENDING_REVIEW|APPROVED|REJECTED`）、平台计划号、平台审核版本和最近快照。
- 新库由 seed 生成 30 条与广告平台种子计划一一对应的本地广告单；已有数据库首次启动迁移后，若本地广告单为空，`ensureMerchantCampaigns()` 会按同一演示数据回填 30 条，不需要重置账号或商品。
- 商家草稿不调用广告平台；提交时才由淘宝宝统一推送。广告平台审核回调通过 `/api/internal/ad-review-events` 更新本地状态（`reviewRevision` 防乱序），电商商家刷新页面即可看到通过/驳回结果。

## 4. 新增 API

所有 `/api/admin/*` 需要淘宝宝本地 `role=admin` 会话；`reader` / `merchant` 调用返回 `403 FORBIDDEN`，未登录 `401 UNAUTHORIZED`。

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/api/admin/overview` | 账号/商品统计、主题分布、最近账号、最近日志 |
| `GET` | `/api/admin/users?role=&status=&q=` | 账号列表与全局计数（计数不受筛选影响） |
| `POST` | `/api/admin/users` | 新建账号 `{role,displayName,email,password}` |
| `PATCH` | `/api/admin/users/:id` | 修改显示名称 `{displayName}` |
| `POST` | `/api/admin/users/:id/status` | `{status:"active"|"disabled"}`；停用同时注销会话 |
| `POST` | `/api/admin/users/:id/reset-password` | `{password}`；成功后注销该账号全部会话 |
| `GET` | `/api/admin/products?status=&topicId=&q=` | 全部商品（含商家归属、上下架、同步状态） |
| `POST` | `/api/admin/products/:productId/status` | `{status:"active"|"inactive"}`；本地更新后同步 ads |
| `POST` | `/api/admin/products/:productId/sync` | 重试商品同步到 ads |
| `GET` | `/api/admin/audit-logs?limit=` | 最近管理日志（最多 200，默认 100） |

原有 `/api/auth/login` 现在会拒绝 `status=disabled` 账号（`403 ACCOUNT_DISABLED`）。`GET /api/me/interest` / `PUT /api/me/personalization` / 商品浏览计分只允许 `reader`；商家与管理员调用商品浏览接口返回 `counted:false`。

## 5. 前端文件

- `web/src/sites/taobaobao/TaobaoAdmin.vue`：后台壳、侧栏、管理员校验与无权限页；
- `web/src/sites/taobaobao/admin/AdminOverview.vue`：管理概览；
- `web/src/sites/taobaobao/admin/AdminUsers.vue`：账号筛选、新建、编辑、重置密码、启停；
- `web/src/sites/taobaobao/admin/AdminProducts.vue`：商品治理；
- `web/src/sites/taobaobao/admin/AdminLogs.vue`：审计日志；
- `web/src/router.ts`：`/admin` 独立顶层路由（不套消费者站点壳）及未登录跳转；
- `web/src/components/LoginPage.vue`：三类账号演示卡片、按角色登录跳转；
- `web/src/components/AccountMenu.vue`、`components/shells/TaobaoShell.vue`、`sites/taobaobao/TaobaoHome.vue`：管理员入口与文案。

## 6. 验证

新增 `tests/ecommerce-admin.test.js`（3 个集成测试）覆盖：

1. 三角色登录与权限隔离；管理员不绑定跨站身份；用户兴趣接口只允许读者；
2. 管理员创建三类账号、唯一邮箱/非法角色/弱密码校验、编辑显示名称、重置密码并注销会话、停用/启用、自我操作保护、筛选及审计日志；
3. 新商家只看到自己商品和计划；跨商家商品/广告计划越权；管理员商品列表归属；平台上下架同步到 ads；恢复上架与同步重试；商品操作审计。

`scripts/e2e.mjs` 新增第 10 步真实浏览器验收：访客访问 `/admin` 被引导登录 → 电商管理员登录 → 新建用户 → 停用 → 查看日志 → 平台下架商品 → 恢复上架。

```bash
npm test             # 37 / 37：推荐 7 + HTTP 集成 20 + 并发 7 + 电商管理员 3
node scripts/e2e.mjs # 10 / 10 步（先 npm run build）
```

## 7. 边界

本次只增加「三类账号 + 电商管理员后台」，没有引入订单、购物车、支付、库存、物流；这些仍属于原项目明确不做的范围。管理员按平台治理设计，不代替商家经营，也不参与 ads 的广告审核/投放/计费。
