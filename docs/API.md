# API 参考（四站广告生态 v2）

版本：2026-12-26。四个站点分别监听（本机）`http://127.0.0.1:3000`（ads）、`:3001`（淘宝宝）、`:3002`（bilili）、`:3003`（微博博）。除特别说明外返回 JSON、金额为整数分、业务日为 Asia/Shanghai、时间戳为 UTC ISO。

通用约定：

- 错误格式：`{ "error": { "code": "…", "message": "…", "details"?: … } }`。
- 会员站 BFF 调 ads：请求头 `X-Site-Id` + `X-Site-Key`（只在服务器端环境变量中，浏览器不可见）。`X-Site-Id` 只能是 `taobaobao`、`bilili`、`weibobo`。
- 管理后台：`Authorization: Bearer <admin session token>`。
- 浏览器只访问**本站同源** BFF；浏览器永远不提交 `uid`，`localUserId` 由 BFF 从已验签会话注入。
- 所有创建/上报接口都要求幂等键或唯一约束：`eventId`、`requestId`、`deliveryToken`。
- 旧的 `/api/events`、`/api/favorites/toggle`、`/api/me/favorites`、`/go/:deliveryToken` 已删除。

---

## 1. ads 公共 / 后台登录

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/api/health` | 健康检查 |
| `GET` | `/api/meta` | 会员、广告位、主题、商品快照、计费/兴趣参数与权重 |
| `GET` | `/api/members` | 三个会员的基本信息（不含密钥哈希） |
| `GET` | `/api/slots` | 已启用广告位 |
| `POST` | `/api/auth/login` | 后台登录，body `{email,password}`；只接受 `admin_users` 中的后台角色 |
| `GET` | `/api/auth/me` | 当前后台会话 |
| `POST` | `/api/auth/logout` | 退出后台会话 |

`/api/meta` 的 `pricing` 至少包含 `impressionPriceCents=2`、`clickPriceCents=20`、`reservationSeconds=120`、`clickAttributionSeconds=1800`、`mediaSharePercent=70`；`interest` 包含 `windowDays`、`halfLifeDays`、`threshold`、`recentHours`、`productViewWeight`、`base=4`；`weights` 含 `interest=55`、`categoryInterest=25`、`recentCategory=10`、`priority=10`（`ruleVersion=product-interest-v2`）。旧的 `recent` / `sameProduct` 权重已删除。

## 2. 会员站调用 ads 的站点密钥接口

| 方法 / 路径 | 调用方 | 作用 |
| --- | --- | --- |
| `POST /api/identity/link` | 三会员站 | body `{localUserId,email}` → `{uid,personalizationEnabled,consentVersion,…}`；幂等；冲突 `409 IDENTITY_CONFLICT` |
| `PUT /api/member/products/:productId` | 淘宝宝 | 同步商品快照到 `product_ref`；body `{name,category,topicId,description,priceCents,imageUrl,detailPath,status}` |
| `POST /api/product-events` | 淘宝宝 | body `{localUserId,eventId,productId,action:"view",occurredAt?,consentVersion?}` → `{counted,topicId,amount,reason,…}` |
| `POST /api/content-ref/sync` | bilili / 微博博 | body `{items:[{contentId,type:"video"|"post",topicId,title,subtitle,category,summary,coverUrl,durationSeconds?,meta?}]}`；只作页面主题上下文，不计广告兴趣 |
| `POST /api/ads/decide` | 两媒体站 | body `{slotId,contentId,requestId,siteSessionId,localUserId?}` |
| `POST /api/ads/impressions` | 两媒体站 | body `{deliveryToken,siteSessionId,localUserId?}` → 确认有效曝光 |
| `POST /api/ads/clicks` | 两媒体站 | body `{deliveryToken,siteSessionId,localUserId?}` → `{landingUrl,duplicate,chargedCents,firstClickAt,…}` |
| `POST /api/ads/feedback` | 两媒体站 | 可选：不感兴趣，7 天屏蔽；不作为主验收 |
| `GET /api/me/interest?localUserId=` | 三会员站 BFF | 本人商品兴趣档案、最近商品浏览、设置信息 |
| `PUT /api/me/personalization` | 三会员站 BFF | body `{localUserId,enabled?}` 或 `{localUserId,clearHistory:true}`；清除时 `consentVersion+1` |

### 2.1 商品事件规则

- `action` 一期只支持 `view`；广告平台从 `product_ref` 读取真实 `topic_id` 与 `category`（商品类型），忽略请求体中的主题/类型。
- 浏览事件与兴趣贡献保存浏览当时的 `category` 快照；`/api/product-events` 与 `/api/products/:id/view` 响应含 `category`。`/api/me/interest` 与后台档案新增 `categories`（`{id,label,raw,interest,contributionCount,productCount}`），使用与 `topics` 相同的 30 天窗口、7 天半衰期公式。
- 商品必须属于 `taobaobao` 且状态为 `active`；非活跃商品记录 `counted=false`、`reason=PRODUCT_INACTIVE`。
- 同一 `eventId` 重复上报返回同一结果（`duplicate:true`）；不同用户使用同一 `eventId` 返回 `409 EVENT_ID_CONFLICT`。
- 同一用户、同一商品、同一业务日只计一次贡献；重复打开 `counted=false`、`reason=DUPLICATE_VIEW_TODAY`，但每次事件仍会记录。
- 个性化关闭：记录事件、`counted=false`、`reason=PERSONALIZATION_OFF`。
- `consentVersion` 若提供且不等于当前版本 → `409 STALE_CONSENT_VERSION`。BFF 传当前版本；未来时间会按服务器当前时间截断。

### 2.2 广告决策响应

```json
{
  "filled": true,
  "decisionId": "ZT-20261226-AB12",
  "decisionNo": "ZT-20261226-AB12",
  "deliveryToken": "不可预测随机串",
  "creative": {
    "campaignId": 15,
    "slotId": "bilili_feed",
    "productId": "tb_p_003",
    "productName": "云岚降噪耳机",
    "productCategory": "数码配件",
    "title": "云岚降噪耳机",
    "body": "……",
    "ctaText": "去淘宝宝看看",
    "imageUrl": "http://127.0.0.1:3001/media/products/tb_p_003.svg"
  },
  "clickPath": "/api/ads/click/<deliveryToken>",
  "expiresAt": "2026-12-26T15:00:00.000Z",
  "personalized": true,
  "reason": "你近期在淘宝宝浏览过「数码配件」类商品（同类型兴趣 0.33），也浏览过「科技数码」类商品（主题兴趣 0.33），优先推荐同类型产品",
  "reasons": ["…"],
  "ad": {
    "deliveryToken": "…",
    "clickUrl": "/api/ads/click/<deliveryToken>",
    "productId": "tb_p_003",
    "productCategory": "数码配件",
    "topicId": "tech",
    "topicLabel": "科技数码",
    "title": "云岚降噪耳机",
    "body": "……",
    "ctaText": "去淘宝宝看看",
    "imageUrl": "…",
    "expiresAt": "…",
    "reasons": ["…"],
    "decisionNo": "ZT-…",
    "personalized": true
  },
  "fallback": null
}
```

`clickPath` 始终是当前媒体站同源路径；`deliveryToken` 绑定站点、广告位、用户/访客会话与一次决策。无填充返回 `filled:false`、`personalized:false` 与站内自有 `fallback`（不计费）。非个性化模式响应不得包含“根据你在淘宝宝看过…”之类的理由，`reason(s)` 只说明当前页面主题匹配。

个性化得分为 `55×I主题 + 25×I商品类型 + 10×近期同类型浏览(24h) + 10×priority`。候选的 `topicInterest`、`category`、`categoryInterest` 与分项得分在 `/api/admin/preview` 的 `candidates[]` 中可见；`/api/admin/interest-profiles/:uid` 的 `categories[]` 给出 `锅具` 等类型兴趣。浏览不粘锅后，例如 `锅具` 类型下的 `铸铁焖炖锅` 可以进入候选并在首屏胜出，`咖啡器具` 等仅同主题不同类型的候选排在后面。

### 2.3 曝光与点击校验

- 确认曝光：`deliveryToken` 必须属于该 `X-Site-Id`、该 `siteSessionId`、该 `localUserId`（若有）；必须在 `expiresAt` 前确认。同一凭据只成功计费一次，重复确认返回 `duplicate:true`、`chargedCents:0`；过期返回 `409 DELIVERY_EXPIRED`。
- 点击：必须先确认曝光，且在曝光后 `CLICK_ATTRIBUTION_SECONDS` 内；未曝光先点击 `409 NOT_IMPRESSED`，超出归因窗口 `410 AD_EXPIRED`。首次有效点击产生一条点击账本；重复点击返回原落地地址、`chargedCents:0`。点击不增加频次。
- 每次决策预占曝光价 + 点击价与 1 次频次；曝光确认后只释放曝光预占并保留点击预占；未点击到归因截止释放点击预占。

### 2.4 会员端广告计划接口（仅淘宝宝服务器调用）

这些接口只识别 `X-Site-Id: taobaobao` + `X-Site-Key`，由淘宝宝 BFF 在商家提交时统一调用；浏览器不接触站点密钥。广告平台后台的 `admin` / `advertiser` Bearer 会话不能调用这些接口来提交广告（会员接口不读取 Bearer 会话）。后台 `POST/PUT /api/campaigns...` 对 `advertiser` 和 `admin` 均返回 `403 FORBIDDEN`，`advertiser` 仅保留计划/报表只读权限。

| 方法 / 路径 | 作用 |
| --- | --- |
| `GET /api/member/campaigns` | 淘宝宝会员名下的计划列表 |
| `GET /api/member/campaigns/:id` | 计划详情（含素材、审核记录） |
| `POST /api/member/campaigns` | 创建平台草稿；body 见下，可带 `sourceRef` 做推送幂等 |
| `PUT /api/member/campaigns/:id` | 修改草稿/被驳回计划；修改已通过计划自动重新送审 |
| `POST /api/member/campaigns/:id/submit` | 提交审核 |

广告平台收到的规范化请求体（商家只面对淘宝宝本地接口，不直接调用此接口）：

```json
{
  "name": "云岚降噪耳机 · 商品推广",
  "productId": "tb_p_003",
  "startAt": "2026-12-26",
  "endAt": "2027-01-02",
  "totalBudgetCents": 100000,
  "frequencyPerDay": 3,
  "priority": 0.5,
  "creatives": [
    {
      "slotId": "bilili_feed",
      "title": "云岚降噪耳机",
      "body": "通勤路上，安静一点",
      "ctaText": "去淘宝宝看看",
      "imageUrl": "http://127.0.0.1:3001/media/products/tb_p_003.svg"
    }
  ]
}
```

- `productId` 必须存在于 `product_ref` 且 `status=active`；`topicId` 由服务端从商品读取。请求体若另填与商品无关的 `topicId`，返回 `400 TOPIC_MISMATCH`。
- `landingUrl` 由服务端从绑定商品的淘宝宝详情地址生成；调用方提交与商品不一致的 `landingUrl` 会被拒绝（`INVALID_LANDING_URL`）。
- 每个 `slotId` 必须是有效媒体会员广告位；同一计划同一广告位最多一条素材。
- 预算至少覆盖 `impressionPriceCents + clickPriceCents`（默认 22 分）；否则 `BUDGET_TOO_LOW`。
- 状态机：`DRAFT → PENDING_REVIEW → APPROVED | REJECTED`；`APPROVED` 可暂停/恢复；修改已通过计划自动回到 `PENDING_REVIEW`。
- `sourceRef` 唯一（`member_id + source_ref`）：淘宝宝重试同一广告单时返回原平台计划，不重复创建；`reviewRevision` 在提交/撤回/审核等状态变化时递增，随计划序列化返回并用于回调防乱序。
- 审核（`POST /api/campaigns/:id/review`）成功后会写入 `campaign_review_callbacks` 出站队列，并尝试 `POST <淘宝宝>/api/internal/ad-review-events`，body `{eventId,campaign}`，头 `X-Review-Callback-Key: ADS_REVIEW_CALLBACK_SECRET`；失败由 ads 定时任务退避重试。回调不携带站点密钥，超时/失败不回滚审核结果。

## 3. 后台接口（Bearer admin session）

### 3.1 角色与会员

| 方法 / 路径 | 角色 | 说明 |
| --- | --- | --- |
| `GET /api/dashboard` | admin / advertiser / publisher | 按角色数据范围返回工作台指标、7 日趋势、待审核计划 |
| `GET /api/admin/members` | admin | 三个会员（含 kind、status、baseUrl、关联后台账号、本地账号绑定数）；不含 ads |
| `PATCH /api/admin/members/:memberId` | admin | body 可含 `name/fullName/tagline/description/accentColor/status`；`status∈active/disabled` |
| `GET /api/admin/slots` | admin / publisher | 含停用广告位；publisher 仅自己的媒体会员 |
| `POST /api/slots` | admin / publisher | body `{memberId,name,pageType,placement,spec,width,height,enabled?}`；pageType ∈ `video_feed|video_detail|post_feed|post_detail` |
| `PUT /api/slots/:slotId` | admin / publisher | 修改名称/规格/启停；publisher 不能改 placement 且只能本会员广告位 |
| `PUT /api/admin/topic-mappings/:mappingId` | admin | 修改分类主题映射（同步更新 content_ref） |
| `GET /api/backoffice/sites` | admin / publisher | 兼容页面：返回 adminMembers 的数据（slots/mappings/contentCount/adminUsers） |

说明：disabling `taobaobao` 会拒绝商品同步、浏览上报与会员方式创建广告；disabling `bilili/weibobo` 会拒绝该媒体站的决策、曝光、点击上报（`403 MEMBER_DISABLED`），其广告位不参与投放。会员绑定的后台账号也随会员停用被拒绝访问。

### 3.2 管理员用户兴趣档案

| 方法 / 路径 | 说明 |
| --- | --- |
| `GET /api/admin/interest-profiles` | 全局用户列表（只显示 `读者 #uid`，不含明文邮箱），含贡献数、最近浏览、top topics、身份数 |
| `GET /api/admin/interest-profiles/:uid` | 单个用户兴趣详情：topics（automaticRaw/manualWeight/raw/interest）、recentEvents、recentProducts、identities、adminLogs |
| `PUT /api/admin/interest-profiles/:uid/topics/:topicId` | body `{manualWeight, note?}`，设置人工调整量（正负），写入审计；返回更新后的档案 |
| `DELETE /api/admin/interest-profiles/:uid/topics/:topicId` | body `{note?}`，重置该主题人工调整为 0，写审计 |
| `POST /api/admin/interest-profiles/:uid/clear-history` | body `{note?}`，删除该用户商品浏览事件与兴趣贡献，`consent_version+1`，写审计；曝光/点击账本不删除 |

`interest_admin_log` 记录 `actor_id/actor_name`、时间、`action`（`SET_MANUAL_WEIGHT` / `RESET_MANUAL_WEIGHT` / `CLEAR_HISTORY`）、`before_weight/after_weight`、`note`。

### 3.3 广告计划、审核、报表与实验室

| 方法 / 路径 | 角色 | 说明 |
| --- | --- | --- |
| `GET /api/campaigns` | admin / advertiser | admin 可筛选 `memberId/productId/status/q`；advertiser 固定 `taobaobao`，只读 |
| `GET /api/campaigns/:id` | admin / advertiser | 详情（含 `creatives`、`reviews`、`permissions`）；advertiser 的 `permissions` 全部为 false，只读 |
| `POST /api/campaigns` | —（后台调用 403） | 不提供后台创建入口：后台会话一律 `403 FORBIDDEN`。广告只由淘宝宝 BFF 调 `/api/member/campaigns` 创建 |
| `PUT /api/campaigns/:id` | —（后台调用 403） | 同上，`403 FORBIDDEN`；修改只能由淘宝宝电商系统统一推送 |
| `POST /api/campaigns/:id/submit` | —（后台调用 403） | 同上，`403 FORBIDDEN` |
| `POST /api/campaigns/:id/pause` / `resume` | admin | 暂停/恢复已通过计划；`advertiser` 调用返回 403 |
| `POST /api/campaigns/:id/review` | admin | body `{decision:"APPROVE"|"REJECT",note?}`；驳回必须 note |
| `GET /api/reports` | admin / advertiser / publisher | 查询参数 `from,to,groupBy,siteId,memberId,slotId,campaignId,topicId` |
| `GET /api/admin/reconcile` | admin | 预算/两类预占/账本对账 |
| `POST /api/admin/release-expired` | admin | 手动触发过期预占释放（定时任务也会做） |
| `GET /api/admin/lab-options` | admin | 实验室选项：用户、会员/广告位/内容、主题、权重 |
| `POST /api/admin/preview` | admin | 只读预览；body `{userId,siteId,slotId,contentId}`；不预占/不写频次/不写账本 |
| `GET /api/admin/decisions` | admin | 决策日志分页 `limit/offset/status/siteId/decisionNo` |
| `GET /api/admin/decisions/:decisionNo` | admin | 单个决策详情（候选、得分、拦截原因、投放状态） |

报表口径：

- `impressions` / `clicks` 来自账本中 `kind='impression'` / `kind='click'` 的行数；
- `impressionSpendCents`、`clickSpendCents`、`spendCents = 两者之和`；`ctr = clicks / impressions`（零曝光为 `null`）；
- `mediaShareCents` 按媒体会员 + 账本业务日汇总 `spendCents` 后 `floor(spendCents × mediaSharePercent / 100)`；`platformShareCents = spend - mediaShare`；
- 权限在服务端过滤：admin 全局；advertiser 仅 `taobaobao`；publisher 仅所属媒体会员。

## 4. 会员站 BFF 路由

### 4.1 淘宝宝（3001）公开 / 登录

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/api/health` | `{ok,siteId:"taobaobao"}` |
| `GET` | `/api/meta` | 本地主题/分类 + ads 元数据（不可用时 `degraded:true`） |
| `GET` | `/api/products?topicId=&category=&q=` | 在售商品列表 |
| `GET` | `/api/products/:productId` | 商品详情（本地库） |
| `POST` | `/api/auth/guest` / `login` / `logout`；`GET /api/auth/me` | 本地会话；登录 body `{site:"taobaobao",email,password}` |
| `POST` | `/api/products/:productId/view` | body `{eventId,occurredAt?}`；BFF 注入 localUserId 与当前 consentVersion，调 ads `POST /api/product-events`；ads 不可用返回 `{degraded:true}` 不阻断页面 |
| `GET` | `/api/me/interest`；`PUT /api/me/personalization` | 仅 `reader`，转给 ads；返回本地用户设置 |

### 4.2 淘宝宝商家后台（需要本地 `role=merchant` 会话）

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/api/merchant/products` | 含下架商品的本地商品列表 + 同步状态 |
| `POST` | `/api/merchant/products` | 新增本地商品；随后立即同步 ads，失败只标记 `syncStatus=failed` 并允许重试 |
| `PUT` | `/api/merchant/products/:productId` | 编辑商品并同步 |
| `POST` | `/api/merchant/products/:productId/status` | body `{status:"active"|"inactive"}`；上下架并同步 |
| `POST` | `/api/merchant/products/:productId/sync` | 重试同步 |
| `GET` | `/api/merchant/options` | 主题、广告位、计费/权重（来自 ads） |
| `GET/POST` | `/api/merchant/campaigns` | 本地广告单列表；POST 只保存 `merchant_campaigns` 草稿，不调用 ads |
| `GET/PUT` | `/api/merchant/campaigns/:id` | 本地广告单详情/编辑（`id` 为淘宝宝广告单号，不是平台计划号）；编辑已通过计划会由 BFF 推送平台重审 |
| `POST` | `/api/merchant/campaigns/:id/submit` | 淘宝宝校验后统一推送 ads（带 `sourceRef` 创建/更新/提交），回写 `platformCampaignId` 与平台审核版本；ads 不可用时返回 503 并保存 `PUSH_FAILED`，可重试 |
| `POST` | `/api/internal/ad-review-events` | ads 审核回调内部接口；校验 `X-Review-Callback-Key`，body `{eventId,campaign}`；按 `platformCampaignId` 定位本地广告单，`reviewRevision` 乱序丢弃/重复幂等 |

同步失败时本地保存仍成功，响应 `synced:false`、`error`，商品 `syncStatus=failed`、`syncError`、`syncedAt`。未同步成功或已下架商品不能创建/提交广告。

商品和广告单带 `owner_user_id` 归属；商家只能读写自己名下商品和广告单，`/api/merchant/campaigns` 只返回自己的广告单，创建/详情/修改/提交其他商家的商品或广告单返回 `403` / `404`。广告单响应含：`id`（电商广告单号）、`platformCampaignId`（未推送为 null）、`reviewStatus`（电商侧 `DRAFT|PUSHING|PUSH_FAILED|PENDING_REVIEW|APPROVED|REJECTED`）、`reviewRevision`、`pushError`、`rejectionNote`、`platformUpdatedAt` 和平台最新预算/花费快照。电商管理员操作见 4.3。

### 4.3 淘宝宝电商管理员后台（需要本地 `role=admin` 会话）

所有接口都要求淘宝宝本地 `role=admin`；`reader` / `merchant` 返回 `403 FORBIDDEN`，未登录返回 `401 UNAUTHORIZED`。

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/api/admin/overview` | 账号/商品统计、主题分布、最近账号、最近管理日志 |
| `GET` | `/api/admin/users?role=&status=&q=` | 本地账号列表（含角色/状态/商家商品数）与全量计数 |
| `POST` | `/api/admin/users` | 新建 `{role:"reader"|"merchant"|"admin",displayName,email,password}`；密码 6–128 位，邮箱本地唯一 |
| `PATCH` | `/api/admin/users/:id` | 仅修改 `{displayName}`；角色与邮箱创建后不可改 |
| `POST` | `/api/admin/users/:id/status` | `{status:"active"|"disabled"}`；停用同时删除该账号全部本地会话 |
| `POST` | `/api/admin/users/:id/reset-password` | `{password}`；重置并注销该账号全部本地会话 |
| `GET` | `/api/admin/products?status=&topicId=&q=` | 全部商品，附商家归属 `ownerName/ownerEmail`、状态与同步状态 |
| `POST` | `/api/admin/products/:productId/status` | `{status:"active"|"inactive"}`；先改本地商品，再同步 ads `product_ref` |
| `POST` | `/api/admin/products/:productId/sync` | 重试商品同步（与商家同步同一逻辑） |
| `GET` | `/api/admin/audit-logs?limit=` | 最近管理员操作（默认 100，最多 200） |

账号启停/重置密码/新建/改名和商品治理都会写入 `admin_audit_logs`。管理员不能停用自己、不能重置自己的密码；不能停用最后一个启用的电商管理员。账号管理的 `status=disabled` 会让 `/api/auth/login` 返回 `403 ACCOUNT_DISABLED`，并让已有 token 立即失效。角色/权限详见 [SHOP-ADMIN.md](SHOP-ADMIN.md)。

### 4.4 bilili / 微博博

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/api/health`、`/api/meta` | 站点健康与元数据 |
| `GET` | `/api/content?topicId=&type=` | 本地内容列表（video / post） |
| `GET` | `/api/content/:contentId` | 正文详情（本地库，ads 不可用也可访问） |
| `POST` | `/api/auth/guest` / `login` / `logout`；`GET /api/auth/me` | 本地会话；登录 body `{site,email,password}` |
| `POST` | `/api/ads/decide`、`/api/ads/impressions`、`/api/ads/feedback` | BFF 从本地会话注入 `siteSessionId` 与 `localUserId`，用站点密钥调 ads |
| `POST` | `/api/ads/clicks` | 上报点击并返回 JSON `{landingUrl,…}`（前端点击后跳转） |
| `GET` | `/api/ads/click/:deliveryToken` | 浏览器点击入口：BFF 调 ads `/api/ads/clicks`，成功返回 **302** 到审核后的淘宝宝商品详情；需带本站会话（ad 组件使用同源 fetch 携带 Authorization 后跳转） |
| `GET` | `/api/me/interest`；`PUT /api/me/personalization` | 转给 ads |

旧前缀 `/shiyue`、`/zhoubao`、`/shengyu`、`/book/...`、`/article/...`、`/episode/...` 均已删除。新路由：bilili `/video/:contentId`，微博博 `/post/:contentId`，主题页 `/topic/:topicId`。

## 5. 常见错误码

| HTTP | code | 场景 |
| ---: | --- | --- |
| 400 | `INVALID_INPUT` / `INVALID_TOPIC` / `TOPIC_MISMATCH` / `INVALID_SLOT` / `INVALID_PRODUCT` / `BUDGET_TOO_LOW` / `INVALID_LANDING_URL` | 请求校验失败 |
| 401 | `INVALID_SITE_KEY` / `UNAUTHORIZED` / `INVALID_CREDENTIALS` / 审核回调密钥无效 | 站点密钥/会话/回调密钥无效 |
| 403 | `FORBIDDEN` / `MEMBER_DISABLED` / `ACCOUNT_DISABLED` | 角色或会员范围越权；会员被停用；淘宝宝本地账号被管理员停用 |
| 404 | `NOT_FOUND` | 对象不存在；旧接口已删除也返回 404 |
| 409 | `IDENTITY_CONFLICT` / `IDENTITY_NOT_LINKED` / `EVENT_ID_CONFLICT` / `STALE_CONSENT_VERSION` / `DELIVERY_EXPIRED` / `NOT_IMPRESSED` / `ALREADY_PENDING` / `ALREADY_PUSHING` / `NOT_PENDING` / `BUDGET_BELOW_COMMITTED` / `PRODUCT_INACTIVE` / `PRODUCT_NOT_SYNCED` / `CAMPAIGN_IN_REVIEW` / `EMAIL_TAKEN` | 身份、幂等、状态机、并发冲突；本地邮箱已存在 |
| 410 | `AD_EXPIRED` | 点击超出归因窗口或投放已过期 |
