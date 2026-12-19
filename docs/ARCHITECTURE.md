# 架构与实现说明

本文记录课程实现的结构、数据模型、事务边界和规则落点，方便答辩时说明“为什么这样设计”，也方便未来换用 Java/Spring Boot + MySQL 时逐项对照。

## 1. 目标与边界

系统是一个**模块化单体**：

- 三个内容站（拾页、昼报、声屿）是三个独立的前端路由子树，有自己的视觉、导航、内容类型和内容数据，但共享同一套账号、兴趣、广告和报表接口。
- 一个后台前端（`/admin`）按登录角色展示不同导航与数据范围，所有范围判断在服务端完成。
- 一个 Node HTTP 服务同时提供 `/api`、`/go` 跳转、静态 SPA 和静态媒体资源；SQLite 文件是唯一数据存储。
- 不接入第三方广告交易平台、支付机构、身份服务或外部素材 CDN。所有内容、广告 SVG、播客音频都在本地。

原设计方案与代码的对应关系：

| 设计文档章节 | 本实现落点 |
| --- | --- |
| 第 3 节 用户流程 | `web/src/sites/**`、`web/src/components/LoginPage.vue`、`PersonalizationPanel.vue`、`AdSlot.vue` |
| 第 4 节 数据模型 | `server/db.js` 的所有表；服务层按领域拆分在 `server/services/` |
| 第 5.1 兴趣与频次 | `server/domain/recommendation.js`、`server/services/interest.js`、`server/services/ads.js` |
| 第 5.2–5.3 广告决策 | `server/services/ads.js` 的候选评估、排序和事务预占 |
| 第 5.4 验收场景 | `tests/recommendation.test.js`、`tests/integration.test.js` |
| 第 6 后台 | `web/src/admin/**`、`server/services/campaigns.js`、`catalog.js`、`reports.js`、`admin.js` |
| 第 7 技术方案 | 前端 Vue 3 + TypeScript + Vite；服务端 Node 24 + `node:sqlite`（环境适配，见 README） |
| 第 8 投放实验室 | `/admin/lab`、`POST /api/admin/preview` |
| 第 9 统计与验收 | 报表、对账 API 与页面；`scripts/acceptance.mjs`、`loadtest.mjs`、`e2e.mjs` |

## 2. 运行拓扑

```text
浏览器
  ├─ 内容站 SPA（三套路由 /shiyue /zhoubao /shengyu）
  └─ 管理后台 SPA（/admin）            落地页（/landing/:slug）
          │                    │
          │  JSON API + Bearer token
          ▼
Node 24 HTTP Server（单进程）
  ├─ /api/*                      鉴权 → 路由 → 领域服务 → SQLite
  ├─ /go/:deliveryToken          点击记录 + 302 到已保存落地页
  ├─ /assets /media /favicon     静态文件（web/dist 优先，web/public 回退）
  ├─ /:site/* /admin/*           SPA 回退到 web/dist/index.html
  └─ 定时器：每 5s 释放过期预占；每小时清理过期会话
          │
          ▼
SQLite WAL（data/alliance.sqlite）
  ├─ 内置版本化迁移 schema_migrations
  ├─ 外键约束与唯一约束
  └─ 同步事务 BEGIN IMMEDIATE
```

- 启动时打开数据库 → 若用户表为空则种子初始化 → 启动 HTTP 与定时器。重复启动不会覆盖已有假数据。
- 服务端不信任浏览器传入的 `site`、`userId`、`role`；这些信息来自服务端会话。请求体里的 `userId` 只出现在管理员投放实验室，且先校验管理员身份。
- 关闭服务（SIGINT/SIGTERM）时清理定时器、关闭 HTTP 服务器和数据库；`scripts/e2e.mjs`、`loadtest.mjs` 都用临时数据库启动独立服务，不会影响课程演示库。

## 3. 身份、会话与角色

| 主体 | 登录入口 | 会话上下文 | 说明 |
| --- | --- | --- | --- |
| 访客 | 自动 | `shiyue`/`zhoubao`/`shengyu` 之一 | `POST /api/auth/guest` 生成会话，不跨站 |
| 联盟账号 | 任一内容站 | 对应站点 | 用同一邮箱可在多站分别登录，产生多个会话；每站 token 不同，但指向同一账号 |
| 后台账号 | `/admin/login` | `admin` | 仅 `admin`、`advertiser`、`publisher` 角色可登录；读者被拒绝 |
| 平台管理员 | 同后台 | `admin` | 可进入全局范围、审核、实验室、决策日志 |

- token 只在首次创建时返回给客户端，数据库只保存其哈希（`sessions.token_hash`）；Bearer token 失效或过期即未登录。
- 内容站会话 30 天，后台会话 24 小时。内容站的访客会话和用户会话都绑定站点，跨站使用时必须重新建立或登录该站会话。
- 登录统一以邮箱为账号标识：写入和查询先把邮箱转成小写，`users.email` 上有唯一索引，同一邮箱只有一个账号。用户在拾页、昼报、声屿分别用同一邮箱和密码登录时，服务端创建三个站点会话，但每个会话的 `user_id` 相同；兴趣画像、跨站频次和后台数据范围都以这个账号编号为准。`username` 保留为旧接口兼容字段，页面不再提交它。
- 账号与站点会话分离，是“账号互通但站点会话独立”的实现；
- 所有 `/api/auth/me` 返回的是公开会话对象，不包含密码哈希或 token 哈希。
- 权限函数集中在 `server/services/helpers.js`：`requireContentSession`、`requireUserSession`、`requireBackoffice`、`requireAdmin`、`requireBackofficeRole`。服务层再次检查广告主组织、站长站点、计划归属，不能靠前端隐藏导航来防护。

角色数据范围：

| 角色 | 计划 | 报表 | 站点/广告位 | 决策明细 | 投放实验室 |
| --- | --- | --- | --- | --- | --- |
| reader | 内容站互动；无后台 | — | — | — | — |
| advertiser | 仅本组织；可建/改/送审/暂停/恢复 | 仅本组织计划汇总 | — | — | — |
| publisher | — | 仅本站，按广告位/日期下钻 | 仅本站广告位；不能改平台位置 | — | — |
| admin | 全局；可通过/驳回/暂停 | 全局；可按任何维度分组 | 全局；可为任一站登记广告位、修改主题映射 | 脱敏明细 | 只读预览 |

## 4. 数据模型

详细 DDL 在 `server/db.js`；关键表：

| 表 | 用途 |
| --- | --- |
| `advertiser_orgs` | 广告主组织（6 个），计划、账号、报表都以此隔离 |
| `sites` / `topics` / `slots` | 三个内容站、六个共同主题、广告位规格与位置 |
| `topic_mappings` | 站点本地栏目 → 联盟共同主题（每站 12 个栏目，共 36 条）；管理员修改时同步更新该栏目下内容的主题 |
| `content` | 42 条内容：book/article/podcast；`meta_json` 存音频时长、演职员等本地元数据 |
| `users` | 账号、唯一邮箱（登录标识）、密码哈希、角色、组织/站点归属、个性化开关、授权版本 |
| `sessions` | 服务端会话；token 哈希、上下文、用户或访客类型、过期时间 |
| `favorites` | 收藏库，天然跨站可用；关闭个性化时收藏仍可用，但不写贡献 |
| `behavior_events` | 行为原始事件；event_id 唯一，记录是否计入（`counted`）、拒绝原因、业务日 |
| `interest_contributions` | 计入画像的有效贡献；`dedupe_key` 唯一，按主题、站点、内容、行为、授权版本区分 |
| `campaigns` | 计划元数据、审核/暂停、投放时间、预算、花费、预占、频次上限、平台优先级、素材版本 |
| `campaign_creatives` | 每个计划在每个广告位的内容素材；一个计划可有多站多个广告位，共享预算 |
| `campaign_reviews` | 创建、提交、通过、驳回、撤回修改等审核历史 |
| `ad_feedback` | “不感兴趣”记录，按用户/会话和计划在 7 天内生效 |
| `campaign_frequency` | `(campaign_id, frequency_key, business_date)` 的当日预占数与曝光数 |
| `ad_requests` | 每次决策的幂等请求记录、上下文、候选快照、胜出者与响应 JSON；`decision_no` 唯一 |
| `ad_deliveries` | 每次成功预占的投放凭据：token、计划、广告位、会话、频次键、价格、过期时间、状态、首击时间 |
| `billing_ledger` | 每次有效曝光唯一一条扣款流水；`delivery_id` 唯一 |
| `schema_migrations` | 已应用的迁移 id 与时间 |

关键约束：

- `campaigns`：`spent_cents + reserved_cents <= total_budget_cents` 的 CHECK；所有金额整数。
- `ad_deliveries`：`delivery_token`、`request_key` 唯一；同一投放凭据在 `billing_ledger` 最多一条。
- `campaign_frequency`：`(campaign_id, frequency_key, business_date)` 主键，预占/曝光计数原子增减。
- `ad_feedback`：`(campaign_id, subject_type, subject_key)` 唯一。
- `behavior_events.event_id` 唯一；`interest_contributions.dedupe_key` 唯一；`favorites` 唯一。
- `users.email` 通过 `lower(email)` 唯一索引和插入/更新触发器保证非空与大小写不敏感唯一；邮箱归一化后作为三站共同登录标识。
- 所有写事务使用 `BEGIN IMMEDIATE`，失败 `ROLLBACK`；需条件更新时用 `WHERE` 与影响行数再确认，避免只读检查后再写造成竞态。

业务日与时间：所有“自然日”统计和非北京时区的计算使用 Asia/Shanghai 业务日；存储时间戳统一为 UTC ISO 字符串，便于与任何数据库迁移。计划开始/结束时间会按日边界归一化，播客时长从内容 meta/音频 manifest 读取。

## 5. 个人画像与授权

### 5.1 写入路径

1. 客户端只发送当前站点的 contentId、行为类型、实际秒数、进度和当前 `consentVersion`。
2. 服务端确认 token 属于某个内容站会话、内容是当前站点的内容，且账号本人；不采用请求体中用于冒充身份的任何字段。
3. `consentVersion` 必须等于账号当前版本，否则 `409 STALE_CONSENT_VERSION`；个性化关闭时行为事件拒绝写入（收藏仍可使用，但不产生兴趣贡献）。
4. 行为先写入 `behavior_events`，再以唯一的 `dedupe_key` 尝试写入 `interest_contributions`。同一用户、内容、自然日的同类行为只计入一次；收藏按授权版本去重，取消收藏移除贡献。
5. 读完（finish）要求同一内容同日已有有效阅读贡献；录音（listen）必须达到该单集时长的 50%；服务端对上报秒数/进度再检查一遍，不完全依赖前端。
6. 清除历史：删除行为、贡献与收藏，授权版本 +1。旧版本事件被版本检查拦截；前端通过 `watch(consentVersion)` 重置计时、收藏状态和兴趣展示。广告曝光与扣款流水不删除，因为它们属于财务账本，不是兴趣画像。

### 5.2 读取与计算

- 画像在请求时按需要聚合，不维护易腐缓存，因此“关闭或清除后下一次请求立即生效”没有缓存失效风险。
- 贡献分值按 `0.5^(距今天数 / 7)` 衰减，只纳入最近 30 天（含当天，日期差 0–29）。
- 每个主题原始分 `S(t)` 是所有来源站点贡献之和；兴趣 `I(t)=S(t)/(4+ΣS)`。因此即使只在一个主题有 6 分，`I=6/(4+6)=0.6`，不会直接到 1。
- 画像保留每个主题按来源站点的分解（`bySite`），既用于推荐原因，也用于实验室排除某个来源时的基线比较；报表的“兴趣来源 × 展示站”不使用同一个广告请求的临时排除，它按有效曝光的 `interest_source_json` 记账。
- 当个性化为关闭时，`/api/ads/decide` 直接使用空画像并只允许当前页面主题；频次键也切换为本站会话（`session:{sessionId}`）。

### 5.3 行为与分值

| 行为 | 条件 | 分值 |
| --- | --- | --- |
| 有效试读 / 正文阅读 | 前台有效阅读 20 秒；图书或新闻 | +1 |
| 新闻读完 | 已有当日有效阅读，且进度 ≥ 90% | +2（追加） |
| 播客收听 | 实际播放达到单集 50% | +3 |
| 收藏 | 开启个性化时收藏 +4，取消收藏移除 4 | +4 |

广告曝光、点击、反馈和页面刷新都不增加兴趣。

## 6. 广告决策与预占

```text
POST /api/ads/decide(slotId, contentId, requestId)
 │ 站点来自会话；校验 slot 与 content 的页面类型一致
 ▼
幂等快路径：同 site+slot+session+requestId 直接返回已保存响应
 ▼
读取页面主题、站点+主题、当前用户会话/频次键、当前画像
 ▼
评估该广告位下所有带素材的计划：
  ✓ 审核通过、未暂停、在投放时段
  ✓ 广告位启用、素材字段完整
  ✓ 剩余预算 ≥ 每次有效曝光单价
  ✓ 当日频次未满（预占+曝光）
  ✓ 未被该用户/会话反馈屏蔽
  ✓ 当前页面主题，或授权且兴趣 ≥ 0.15 的非页面主题
  → 得分：60×I + 30×页面匹配 + 10×优先级
  → 合格候选按分数、当日更少展示、计划编号稳定排序
 ▼
BEGIN IMMEDIATE
  ├─ 再读幂等记录（防同样请求并发两次）
  ├─ 依次尝试前 3 个候选，条件更新预算与频次并插入 delivery
  │    - 任一失败则继续下一个候选，不会预先占位
  │    - 全部失败则记录 NO_FILL
  ├─ 写入 ad_requests（含全部候选得分和每步尝试结果）与规范化响应
  └─ COMMIT
 ▼
返回 filled/ad（含 deliveryToken、clickUrl、expiresAt、reasons、decisionNo）或 filled:false + 站内降级推荐
```

- 决策日志和响应都来自同一份候选快照，所以“实验室看到的解释”和“真实请求日志”能对上。
- `requestId` 长度 8–160，由客户端每次广告位加载生成；唯一键是“站点 + 广告位 + 会话 + requestId”，即使同一请求并发重试也只会有一次预占。
- 预占有效期：`min(now + 120s, 投放结束时间, 当天结束)`，因此不会跨日占用次日频次，也不会在计划结束后留下可确认的预占。
- 释放预占在同一事务中同时回退 `campaign.reserved_cents`、`campaign_frequency.reserved_count`，并检查影响行数；定时器每 5 秒扫描，确认接口遇到过期凭据也会即时释放，两处都幂等。
- 选择的广告返回后，前端只在广告位可见满 1 秒时确认；点击不等待曝光确认。

## 7. 曝光、点击、反馈

### 7.1 曝光确认

`POST /api/ads/impressions { deliveryToken }`：

1. 校验 token 属于当前会话和本站（不能拿别人的凭据刷量）。
2. 在事务中检查状态：已曝光直接返回 `duplicate:true`、`chargedCents:0`；已释放返回 409；已过期则释放并返回已过期。
3. 未过期则把 delivery 从 `PENDING` 改为 `IMPRESSED`，预算从 reserved 转到 spent，频次从 reserved 转到 impression，插入唯一 `billing_ledger`。

所以扣费只与**有效曝光**绑定，一次曝光最多一条流水，重复确认不会重复扣款。

### 7.2 点击

`GET /go/:deliveryToken` 是公开链路，但 token 本身不可猜测且只在真实响应中出现：

- 找不到 → 404 HTML；对应预占已过期 → 410 HTML；正常 → 记录第一次点击时间并 302 到该 creative 保存的落地页。
- 点击先于曝光时先记 `first_click_at`，曝光确认后该次曝光计为有效点击；不会额外收费，也不会因为有多次点击重复计费。
- 落地页路径和素材 URL 都在审核时保存；跳转不接受 `?url=` 之类外部参数，也没有把用户 id 拼进外部链接。

### 7.3 反馈

`POST /api/ads/feedback { deliveryToken }`：

- 对已登录用户以账号为范围，对访客以会话为范围，屏蔽同一计划 7 天（`ad_feedback` 唯一约束保证重复提交不会累加）。
- 释放该次尚未确认的预占，避免用户点了“不感兴趣”还继续占预算/频次。
- 前端收到响应后本地切换到“已收起”状态；下次加载页面或刷新时服务端候选评估自动跳过该计划，无广告可展示时降级为站内推荐。

## 8. 计划生命周期与审核

```text
DRAFT ──submit──> PENDING_REVIEW ──APPROVE──> APPROVED(ACTIVE/PAUSED/SCHEDULED/ENDED)
  ▲                    │
  │                    └─REJECT─> REJECTED ──修改──> DRAFT ──submit──> ...
  └──修改审核中的计划（撤回）
```

- 编辑已通过计划：即使只改预算/时间等非素材字段，也会回到 `PENDING_REVIEW`；如素材内容变化，`creative_version` 加 1。审核通过前不参与投放，这是设计文档“修改已审核内容必须重新送审”的落点。
- 已审核计划被修改时，已经发出的预占仍按各自原 `expires_at` 确认或释放；新请求不再进入该计划。
- 提交审核要求至少一个素材、结束时间未过；驳回必须填写原因；通过时再次检查时间与素材数量，防止过期计划被误通过。
- 暂停与恢复只允许影响已通过计划；读者无法访问任何写接口。广告主只能操作本组织计划。审计记录按角色留痕。

## 9. 报表、分成与对账

- 报表只为 `IMPRESSED` 的投放行，且连接唯一 `billing_ledger` 后汇总，故曝光数、点击数、花费来自同一账本口径，不会“报表花了钱但没有流水”。
- 分组维度由服务端限定为 `site/slot/campaign/creative/day`；广告主、站长在查询层按所属组织/站点加过滤条件，不能通过传参看别家明细。
- `interestSources` 按展示站 + 当前页主题 + 兴趣来源组合（来源站与来源行为）汇总；来源缺失时标记“当前页面（无跨站兴趣）”。它只用于解释，不参与分成金额。
- 媒体分成按设计文档的模拟规则：先按展示站和北京时间自然日汇总当日花费，再 `floor(spend × 70%)`，余数归平台。这样不同素材/计划之间不会因逐笔四舍五入而偏离日结算口径。
- `reconcile()` 对每计划比较 `spent_cents` 与流水、`reserved_cents` 与待确认 delivery（含价格）、总预算与已花费+预占，返回问题列表；后台工作台显示“账本一致/需要检查”。压测脚本在数据库层再次独立检查，并检查频次表与 delivery 状态是否一致。

## 10. 投放实验室

`/api/admin/preview` 复用正式候选评估和排序函数，但走独立上下文：

- 管理员指定演示读者、站点、页面内容、广告位和可选排除来源站点；
- 预览用 `allowDisabledSlot: true`，可以查看停用广告位若启用后的排序；
- 只构造上下文、评估结果和说明，不调用任何预占、曝光、请求记录、行为事件写入；
- 排除站点时用“去掉该来源后的基线画像”比对，显示“调整前会选谁 / 调整后会选谁”；
- 预览的频率使用该演示账号的只读频次键，不产生占用。结果显示“只读预览”，但不改变真实频次。 
- 该接口和 `/api/admin/lab-options` 都要求平台管理员；广告主和站长无入口，服务端也拒绝。

## 11. 迁移、种子与演示重置

- `openDatabase()` 总是先执行迁移：迁移列表里每条有 id 和 SQL，按顺序在事务中执行，成功后写入 `schema_migrations`。新库与旧库升级使用同一路径。
- 种子在用户表为空时执行。`seedDatabase` 写入站点、主题、广告位、36 条主题映射、42 条内容、13 个账号、9 个计划、预置行为、内容/广告 API 需要的素材元数据。
- 迁移 `002_email_login` 为已有数据库补充 `email` 列，把旧账号回填为 `<username>@zhitou.test`，再创建唯一索引和必填触发器；种子账号的邮箱与该规则一致，因此旧库升级后的演示邮箱和全新建库一致。
- 内容封面/广告 SVG 由 `scripts/generate-assets.mjs` 生成；播客音频由 `scripts/generate-audio.mjs`（macOS `say`）生成，时长写入 `web/public/media/audio/manifest.json` 并进入内容 meta。
- `npm run reset-demo` 关闭外键后清空数据、重置自增并重新 seed；`npm run reset-stats` 只清空请求、投放、流水、频次和会话，不删内容/计划/账号。两者都不是服务自动执行的动作，演示前手动运行。
- 测试使用内存数据库、固定时钟（`TEST_NOW`）和随机令牌；种子行为与测试固定时钟一起验证“当前北京时间日期”的依赖，避免跨日漂移。

## 12. 验证策略

- 纯函数：兴趣聚合、衰减、门槛、打分、排序在 `tests/recommendation.test.js` 中独立测试。
- HTTP 集成：使用真实 HTTP 路由与内存库，覆盖统一邮箱身份、角色/越权、行为去重、审核生命周期、点击/曝光/反馈、实验室只读和推荐原因。见 `tests/integration.test.js`。
- 并发/竞态：`tests/scenarios.test.js` 用 `Promise.all` 制造预算、跨站频次、请求重试和暂停后的并发窗口，使用数据库结局而不是仅凭响应文案断言。
- 浏览器：`scripts/e2e.mjs` 用真实 Chrome 操作页面，收集 console error，并验证 390px 视口无横向滚动。
- 压测：`scripts/loadtest.mjs` 在独立进程中准备压测账号与高预算计划，按 50/200/500 RPS 施压，混合阶段追加曝光确认/点击/事件，结束后关闭服务并打开数据库校验账本、预算、频次。

## 13. 与原方案的取舍

为避免课程项目伪装成生产系统，以下边界保持显式：

- 管理后台没有做通用 RBAC/权限配置界面，只实现需求里的三类角色范围；
- 站点本身是预置资源，没有站点注册/域名验证后台；广告位和主题映射可在后台维护；
- 广告位素材只有 URL，不做二进制上传、转码和图片像素校验；审核人对素材的合规性负责；
- 没有接入真实支付、退款、发票和分账渠道；“分成”是报表中用于演示结算口径的数字；
- 客户端阅读/收听时长仍可能被恶意客户端伪造，当前只在服务端校验阈值与去重；生产环境需要服务端心跳/设备风控；
- 单进程 SQLite 的并发保障来自 `BEGIN IMMEDIATE`；生产多实例需要数据库级行锁、分布式频次计数或队列，当前单机事务语义不能直接当成横向扩容方案。
- 压测器为 Node 自研实现；原方案建议的 k6/JMeter 不是运行依赖。原方案里的 Java 21/Spring Boot/MySQL/Flyway 也因环境限制改为 Node 24 + SQLite，详见 README 的技术栈适配说明。
