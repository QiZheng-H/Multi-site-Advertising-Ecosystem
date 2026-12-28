# 架构与实现说明（四站广告生态 v2）

实施日期：2026-12-26。开发依据见 [DEVELOPMENT.md](DEVELOPMENT.md)；接口见 [API.md](API.md)。

## 1. 运行拓扑

```text
浏览器（只访问本站同源 /api）
 ├─ 淘宝宝   :3001  apps/taobaobao/server  →  packages/commerce-server + packages/content-server/auth.js
 │                      本地 DB: data/taobaobao.sqlite
 ├─ bilili   :3002  apps/bilili/server      →  packages/content-server BFF
 │                      本地 DB: data/bilili.sqlite
 ├─ 微博博   :3003  apps/weibobo/server     →  packages/content-server BFF
 │                      本地 DB: data/weibobo.sqlite
 └─ 知投广告平台 :3000  apps/ads/server      →  唯一权威 DB: data/ads.sqlite
                            /admin/login 为管理后台入口
```

- 四个独立 Node 进程（`scripts/start-all.mjs` 同时启动；也可分别 `npm run start:<site>`）。
- 四个独立 SQLite（WAL、`busy_timeout=5000`、外键开启）；互不打开对方的数据库、无跨库 JOIN/外键/事务。
- 四套独立前端构建产物：`apps/<name>/web/dist`；共享 `web/src` 源码，但构建输出不共享。
- 站点间只有 HTTPS API（本地 HTTP）：
  - 会员站 BFF → ads：`X-Site-Id` + `X-Site-Key`（站点密钥只在服务器端 env 中，浏览器不可见）；
  - ads → 淘宝宝审核回调：`POST /api/internal/ad-review-events`，使用独立的 `ADS_REVIEW_CALLBACK_SECRET`（`X-Review-Callback-Key`）；
  - 浏览器 → 本站 BFF：Bearer 本地会话；BFF 从已验签会话取 `localUserId` / `siteSessionId` 注入转发；
  - 后续请求一律带 `X-Site-Id`/`X-Site-Key` 或 Bearer 会话，服务端按会员/角色范围过滤。
- ads 停止：两媒体正文/列表、淘宝宝商品页与本地会话仍可用；BFF 的 `/api/ads/decide` 捕获 `ADS_UNAVAILABLE`，返回 `{filled:false,degraded:true,fallback:…}`；商品浏览上报失败不影响页面加载。
- 媒体站停止：其他站点与 ads 不受影响。

## 2. 数据归属

### 2.1 `ads.sqlite`（唯一权威）

| 表 | 作用 |
| --- | --- |
| `members` | 三个会员：`taobaobao`（ecommerce）、`bilili`/`weibobo`（media）；含 `site_key_hash`、`base_url`、`status`、展示信息；不含 ads 自身 |
| `admin_users`、`sessions` | 后台账号（`admin/advertiser/publisher`）与后台会话；`member_id` 替代旧 organization/site 维度；密码哈希，邮箱 HMAC |
| `topics` | 六个主题 |
| `slots` | 媒体会员广告位；`page_type` ∈ `video_feed|video_detail|post_feed|post_detail` |
| `topic_mappings` | 媒体分类 → 主题映射（后台可改） |
| `content_ref` | 媒体内容上下文（`content_type` ∈ `video|post`，按 `member_id` 归属）；只作页面主题，不计广告兴趣 |
| `product_ref` | 淘宝宝商品最小快照：`product_id`、名称、分类、`topic_id`、价格、图片、`landing_url`、`status`、`synced_at`；广告计划只能绑定它 |
| `product_view_events` | 每次商品浏览原始事件：`event_id` 幂等、`uid`、`consent_version`、`product_id`、`topic_id`、`category`（商品类型快照）、`occurred_at`、`business_date`、`counted`、`reason` |
| `interest_contributions` | 仅商品浏览计分贡献：`dedupe_key`（用户/商品/业务日/授权版本）、`uid`、`consent_version`、`member_id`、`product_id`、`topic_id`、`category`（商品类型快照）、`amount`、`business_date`、`occurred_at` |
| `interest_manual_adjustments` | `(uid, topic_id)` 人工权重、note、updated_by/at |
| `interest_admin_log` | 管理员调整/重置/清除历史审计：操作人、时间、前后值、原因 |
| `global_users`、`identity_map`、`user_prefs` | 全局 uid（邮箱哈希）、会员站点本地账号映射、个性化开关与 `consent_version` |
| `campaigns` | 商品广告计划（平台副本）：`member_id` 固定 `taobaobao`、必填 `product_id`、`topic_id` 由商品推导；`source_ref` 幂等标识淘宝宝广告单，`review_revision` 递增用于回调防乱序；`spent_cents` + `impression_reserved_cents` + `click_reserved_cents`；预算 CHECK 约束 |
| `campaign_creatives` | 每计划每广告位一条素材；`landing_url` 必须等于绑定商品落地地址 |
| `campaign_reviews` | 创建/提交/通过/驳回/修改/暂停/恢复审核记录（操作人、时间、结论、备注、creative_version） |
| `campaign_review_callbacks` | 审核回调出站队列：`campaign_id` + `review_revision` 唯一、完整回调 `payload_json`、投递状态/次数/错误/下次重试时间；审核事务提交后投递，失败按退避重试 |
| `campaign_frequency` | `(campaign_id, frequency_key, business_date)` 的 reserved/impression 计数 |
| `ad_requests` | 每次决策日志：`decision_no`、`request_key` 唯一、候选 JSON、winner、response；`member_id`；用于 `requestId` 幂等 |
| `ad_feedback` | 可选“不感兴趣”7 天屏蔽 |
| `ad_deliveries` | 投放凭据：`delivery_token`、`campaign_id`、`member_id`、`slot_id`、`product_id`、`uid`、`site_session_id`、`frequency_key`、`business_date`、`impression_price_cents`、`click_price_cents`、`status`（`PENDING|IMPRESSED|CLICKED|RELEASED`）、`personalized`、`expires_at`、`impression_at`、`impression_business_date`、`click_expires_at`、`first_click_at`、`click_business_date`、`click_released_at`、`released_at`、`creative_json`、`landing_url` |
| `billing_ledger` | `delivery_id + kind` 唯一；`kind ∈ impression|click`；`unit_price_cents`/`amount_cents`、`business_date`、`member_id`、`slot_id`、`campaign_id`、`creative_version` |

旧表 `sites/advertiser_orgs/content_ref(book/article/podcast)/behavior_events/favorites` 与旧 `identity_map.site_id` 已随新迁移 `ads_002_four_site_ecosystem` 删除；数据库迁移会 DROP 旧表并新建（不迁移旧数据）。

### 2.2 `taobaobao.sqlite`

- `site_meta`、`topics`；
- `users`（`role ∈ reader|merchant|admin`，`status ∈ active|disabled`；本地密码哈希；`global_uid` 缓存）、`sessions`（本地会话；guest/user）；
- `products`：`product_id`（`tb_` 前缀）、名称、分类、`topic_id`、简介、`price_cents`、`image_url`、`detail_path`、`status ∈ active|inactive`、`sync_status ∈ synced|failed`、`sync_error`、`synced_at`、`owner_user_id`（归属商家）、时间字段；
- `admin_audit_logs`：电商管理员的账号/商品治理操作审计（操作人、动作、对象、摘要、时间）；
- `merchant_campaigns`：**淘宝宝广告单，商家广告的唯一创建入口**。保存商家归属、名称、商品、主题、时段、预算、频次、优先级、素材 JSON、电商侧审核状态（`DRAFT|PUSHING|PUSH_FAILED|PENDING_REVIEW|APPROVED|REJECTED`）、推送错误、平台计划 ID、平台审核版本与最近快照；
- 广告草稿、提交归属和最近平台状态快照在本地库；广告平台的曝光/点击账本、兴趣、实际预算占用仍只在 `ads.sqlite`。`global_uid` 只是缓存；电商商家与电商管理员没有全局 uid。

### 2.3 `bilili.sqlite` / `weibobo.sqlite`

- 各自 `site_meta`、`topics`、`content`（`type ∈ video|post`，正文/封面/meta）、`users`（reader；本地密码哈希、`global_uid` 缓存）、`sessions`；
- 不含商品、商品浏览、广告预算、兴趣或账本；`content_ref` 仅由定时/启动后同步到 ads，供页面主题和内容校验。

### 2.4 ID 与身份

- 商品 ID：本地生成 `tb_<time36><random>`；内容：`bili_*` / `wb_*`；广告位：`bilili_feed`、`bilili_video`、`weibobo_feed`、`weibobo_post`。
- `global_users.email_hash = HMAC-SHA256(EMAIL_HASH_SECRET, normalizeEmail(email))`；ads 不存明文邮箱/本地密码。
- 种子把 `xiaolin/xiaozhou/xiaobai` 在三个会员的本地账号 id（1..3）映射到同一 uid（1..3）；新绑定由 `POST /api/identity/link` 幂等创建；冲突 409。

## 3. 商品兴趣与广告排序

```text
S_t = max(0, Σ_{近 30 天计分浏览} (amount × 0.5^(实际UTC年龄天数 / 7)) + manualWeight_t)
I_t = S_t / (4 + Σ_k S_k)
```

- `amount = PRODUCT_VIEW_WEIGHT`（默认 2）；`I_t ∈ [0,1)`；`INTEREST_THRESHOLD=0.10`。
- 资格去重：同一 uid、同一 product_id、同一 `business_date`（Asia/Shanghai）只计一条贡献；`eventId` 全局幂等；旧 `consent_version` 返回 409。
- **同类型（商品类型 / 品类）兴趣**：`ads_003_product_type_interest` 在浏览事件与兴趣贡献上保存当时的 `product_ref.category` 快照（如 `锅具`）。按完全相同的 30 天窗口、7 天半衰期与 `I = S / (4 + ΣS)` 公式单独累计每个类型的 `S_c / I_c`。浏览 `一人食不粘锅`（`food / 锅具`）后，`锅具` 下的 `铸铁焖炖锅`、`轻量不粘煎锅`、`陶瓷奶锅` 都是同类型候选，而不只是已浏览的那一件。
- **个性化模式**：用户已登录、个性化开启，并且候选的主题兴趣或商品类型兴趣 `≥0.10`；得分：
  `55×I_campaignTopic + 25×I_campaignProductCategory + 10×recentCategory(24h 类型计数浏览) + 10×priority`。
  - **不再有 `sameProductViewed` 加分**：同类型商品共享类型兴趣与近期类型浏览，因此其他锅具可以与已浏览的不粘锅公平竞争，并可能因优先级/当日曝光胜出。
  - 页面主题不进入个性化得分；主题或类型任一达到门槛即可成为个性化候选；候选、决策日志与实验室响应带 `category` / `productCategory`。
  - 同分排序：当日已确认曝光更少 → campaign id 更小。
- **非个性化兜底**：访客、关闭个性化、或没有达到门槛的兴趣；只保留 `topic_id == 页面 content_ref.topic_id` 的广告，按 platform priority（`10×priority` 用于排序结构）、当日曝光更少、campaign id 排序；响应 `personalized:false`，理由只写页面主题匹配。
- 媒体阅读/播放、收藏、页面主题、曝光/点击都不产生广告兴趣贡献。

## 4. 广告生命周期与预占

```text
【淘宝宝电商系统 merchant_campaigns】
DRAFT --提交--> PUSHING --平台受理--> PENDING_REVIEW --审核回调--> APPROVED / REJECTED
                     └─ 广告服务不可用/平台调用失败 --> PUSH_FAILED --重试--> PUSHING

【知投广告平台 campaigns（商家不能直接写入）】
DRAFT --submitCampaign()--> PENDING_REVIEW --admin approve--> APPROVED
                                            --admin reject--> REJECTED
APPROVED --pause--> paused=1 ; --resume--> paused=0
APPROVED --editCampaign()--> PENDING_REVIEW（由淘宝宝服务器调用）
```

- **唯一入口**：商家只调用淘宝宝 `/api/merchant/campaigns...`。创建/编辑只写 `taobaobao.sqlite`；首次提交时淘宝宝 BFF 才以 `X-Site-Id: taobaobao` + `X-Site-Key` 调用 ads 会员接口。广告平台 `/api/campaigns` 的 POST/PUT/提交接口拒绝 `advertiser` 与 `admin`（403），后台的 `advertiser` 账号只读计划与报表；管理员只审核、暂停/恢复。
- **统一推送**：淘宝宝提交时先 `POST /api/member/campaigns`（带 `sourceRef`，重试命中同一平台计划），再用 `PUT` 同步最新内容，最后 `POST .../submit`；成功后保存平台计划 ID、审核版本和快照。平台计划 ID 与淘宝宝广告单 ID 分离，同一广告单重试不重复建计划。
- **审核回传**：管理员审核决定提交后，ads 把结果写入 `campaign_review_callbacks` 出站队列，并在该请求内立即尝试回调；失败由后台定时任务按退避重试。回调带 `reviewRevision`，淘宝宝只接受不旧于本地版本的终态；同一回调重复送达是幂等的。商家列表也会在平台可用时刷新快照，避免回调暂时失败造成永久不一致。
- 创建/提交校验：product_ref 存在且 active、请求体 topicId 若提供必须与商品主题一致、预算 ≥ 曝光价 + 点击价、时间范围合法、素材齐全、slot 属于媒体会员且启用、landing_url 等于商品落地地址、creative_version 递增。
- 广告决策（`ads.decide`）在一个 `BEGIN IMMEDIATE` 事务里：复核候选 → 条件 UPDATE 预占 `spent + impression_reserved + click_reserved + (imp+click) ≤ total_budget` → 条件 UPDATE/INSERT `campaign_frequency` 预占 1 次（`reserved_count`）→ INSERT `ad_deliveries`（`PENDING`，`expires_at = min(now+RESERVATION_SECONDS, end_at, 当日结束)`）→ INSERT `ad_requests`。同一 `request_key`（站点+广告位+用户/访客+requestId）返回原 response JSON；重复决策不重复预占。
- 评分与资格：审核状态、暂停、投放时段、会员状态、商品状态、剩余预算（≥22）、当日频次（reserved+impression < limit）、feedback 屏蔽、素材完整性、主题门槛/页面主题策略。

## 5. 双计费、账本与释放

1. **决策预占**：`impression_reserved_cents += 2`，`click_reserved_cents += 20`，`campaign_frequency.reserved_count += 1`；`ad_deliveries.status=PENDING`。
2. **曝光确认**（`POST /api/ads/impressions`）：仍为 PENDING 且未过期 → `status=IMPRESSED`、`impression_at`、`click_expires_at = impression_at + CLICK_ATTRIBUTION_SECONDS`；`spent += 2`、`impression_reserved -= 2`、`click_reserved` 保持 20；`campaign_frequency.reserved_count-=1, impression_count+=1`；`billing_ledger` 插入 `(delivery_id, kind='impression', unit_price_cents=2, amount_cents=2)`。重复确认返回 `duplicate:true`、不重复记账。
3. **首次有效点击**（`POST /api/ads/clicks`）：必须 `status=IMPRESSED` 且在归因窗口内（`click_expires_at` 之前）、`first_click_at IS NULL` → `status=CLICKED`、`first_click_at`、`click_business_date`、`click_released_at`；`spent += 20`、`click_reserved -= 20`；`billing_ledger` 插入 `(delivery_id, kind='click', unit_price_cents=20, amount_cents=20)`。重复点击/已 CLICKED 返回原 `landing_url`、`chargedCents:0`；未曝光 `409 NOT_IMPRESSED`；过期 `410 AD_EXPIRED`。
4. **未确认曝光到期**：PENDING 且 `expires_at≤now` → `RELEASED`，释放曝光预占 + 点击预占 + 频次 reserved；无账本。
5. **未点击到期**：IMPRESSED、`click_expires_at≤now`、无 `first_click_at`、未释放 → 释放 `click_reserved` 并记 `click_released_at`；无账本；`spent` 的 2 分曝光费保留。
6. **定时释放**：`setInterval(RELEASE_INTERVAL_MS)` 调 `ads.releaseExpired(now)`；决策/确认/点击前也会惰性释放相关过期记录；`releaseExpired` 幂等。
7. **约束**：所有写操作用 SQLite `BEGIN IMMEDIATE` + 条件 UPDATE + 唯一约束；任意时刻 `spent_cents + impression_reserved_cents + click_reserved_cents ≤ total_budget_cents`；每 `delivery_id` 每 kind 至多一条账本；`campaigns.spent_cents` 等于其账本 amount 合计。

### 5.1 报表与对账

- 报表从 `billing_ledger` 逐行重建：impression 行贡献曝光数与曝光费，click 行贡献点击数、点击费；`spendCents = impressionSpendCents + clickSpendCents`；`ctr = clicks/impressions`（0 曝光为 null）。
- 媒体分成：按 `billing_ledger.member_id` + `billing_ledger.business_date` 汇总当日 spend，`floor(spend×70%)`；`platformShare = spend - mediaShare`。
- `reports.reconcile()` 校验：`spent=ledger amount 合计`、`impression_reserved=PENDING 的 impression_price 合计`、`click_reserved=(PENDING 或 IMPRESSED 未点击未释放) 的 click_price 合计`、不超预算；并给出 `consistent` 与 `issues`。

## 6. 权限范围（服务端强制）

- **admin**：会员与广告位管理、审核、用户兴趣档案（含人工权重/清除）、全局报表/对账/决策日志/实验室只读预览。
- **advertiser**：必须绑定 `taobaobao`（`members.kind=ecommerce`）；仅有 `member_id=taobaobao` 的计划/报表只读范围；不能创建、编辑、提交、暂停/恢复，不能审核、不能管理会员/广告位/他人数据。
- **publisher**：必须绑定一个媒体会员；仅本媒体会员的广告位与报表；可登记/修改本会员广告位启停与素材规格（不能改 placement），不能看其他媒体或全局数据；不能创建计划。
- **站点密钥**：`X-Site-Id` 必须是注册会员；`members.status=disabled` → 403 `MEMBER_DISABLED`；`site_key_hash` 存 `sha256(key)`。
- **广告写入权限**：`createCampaign`、`updateCampaign`、`submitCampaign` 只接受 `context=member` 且 `memberId=taobaobao` 的服务端会话（BFF 持有站点密钥）；`setPaused` 仅允许平台管理员或淘宝宝 BFF。后台 Bearer 会话不能创建/修改/提审。
- **会员停用**：立即生效（product sync/view、campaign member API、media decide/impression/click 均拒绝）；重新启用恢复。
- ads 后台登录账号属于 `admin_users`，与站点本地用户/电商商家/电商管理员完全分离；`serializeAdminUser` 的 `memberId/memberName` 为主字段，并保留 `siteId/siteName/organizationId/organizationName` 兼容别名给后台 SPA。
- **淘宝宝电商管理员（本地 `role=admin`）**：管理本地账号（新建/改名/重置密码/启停）与商品治理（平台上下架、重试同步），查看管理概览和审计日志；不进入 ads、不投放或审核广告。
- **淘宝宝商家归属**：商品和广告单新增时记录 `owner_user_id`；商家只能读写自己名下商品和广告单，跨商家操作返回 `403` / `404`。管理员停用商家不会自动下架商品。

## 7. 前端视图

- `web/src/lib/siteConfig.ts`：三个会员的站点配置、主题类、路由/文案；
- `web/src/components/AdSlot.vue`：懒加载决策、可见 ≥50% 且页面可见 1 秒后确认曝光、倒计时过期、`为什么不感兴趣`、同源点击（调用 `/api/ads/clicks` 后跳转 `landingUrl`）；
- `web/src/sites/media/MediaHome.vue` / `MediaDetail.vue`：bilili/微博博通用视频/图文页面，媒体信息流/详情页 AdSlot；
- `web/src/sites/taobaobao/`：`TaobaoHome`（商品列表/主题/搜索）、`TaobaoProduct`（详情 + 登录读者自动上报 `view`）、`TaobaoMerchant`（新增/编辑/上下架/同步重试/推广商品/计划列表）、`TaobaoAdmin` + `admin/`（管理概览、账号管理、商品管理、管理日志）；
- `web/src/admin/`：`AdminDashboard`、`AdminLab`（只读），`ReviewQueue`，`SiteManagement`（会员启停/展示编辑 + 广告位/主题映射），`InterestProfiles`（兴趣档案/人工权重/清除历史/审计），`ReportsPage`（曝光/点击/花费/媒体分成/对账），`DecisionLog`。广告平台不再提供新建/编辑计划的 `CampaignForm`，`advertiser` 账号看到只读提示，计划从淘宝宝统一推送进入。
- 主题 CSS：`.theme-taobaobao`、`.theme-bilili`、`.theme-weibobo`、`.theme-admin`；旧 `.theme-shiyue/.theme-zhoubao/.theme-shengyu` 已删除。

## 8. 安全与降级

- 本地密码 scrypt 哈希，会话 token SHA-256 哈希；密钥/密码/令牌不写日志。
- 浏览器无法拿站点密钥；BFF 从会话注入 localUserId，ads 自己按 `identity_map` 解析 uid。
- 广告服务不可用时内容/商品页面与本地登录仍正常；商家仍可在淘宝宝保存广告草稿，提交会显示 `PUSH_FAILED` 并可重试；广告只降级为 `fallback/filled:false`，不写预算、不扣费。
- 审核回调不携带站点密钥；使用独立 `ADS_REVIEW_CALLBACK_SECRET` 常量时间比较，密钥仅在 ads 与淘宝宝服务器端 env 中。回调失败不会回滚审核结果，由出站队列重试；`reviewRevision` 防止旧/重复事件覆盖新状态。
- 站点间请求由 `fetch` 带超时；静态文件服务限制路径穿越；响应统一安全头。
- Nginx 只暴露 80/443 并反代 `127.0.0.1:3000–3003`；systemd unit 4 个：`zhitou-ads`、`zhitou-taobaobao`、`zhitou-bilili`、`zhitou-weibobo`。
