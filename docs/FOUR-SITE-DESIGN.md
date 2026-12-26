# 知投 · 四站拆分设计

版本：2026-12-26　v1

本文规定拆分后的边界、接口和部署方式；原业务规则沿用 [README](../README.md) 与 [ARCHITECTURE](ARCHITECTURE.md)，冲突时以本文为准。

## 1. 目标

把现有单体「知投·三站广告联盟」拆成 4 个独立网站：

| 网站 | 域名 | 定位 |
| --- | --- | --- |
| 拾页 | `shiyue.huangqizheng.space` | 图书内容站 |
| 昼报 | `zhoubao.huangqizheng.space` | 新闻内容站 |
| 声屿 | `shengyu.huangqizheng.space` | 播客内容站 |
| 广告系统 | `ads.huangqizheng.space` | 统一身份、推荐 API、管理后台 |

- 四站各自有**独立域名、独立进程、独立数据库、独立构建产物**，单独重启互不影响。
- 全部部署在同一台香港服务器上，由 Nginx 按域名分发。
- 跨站数据只走广告系统的 HTTPS API：**内容站不连广告库，广告服务不连内容站库，无跨库 JOIN/外键/事务**。
- 保留原业务规则：同邮箱同账号、跨站兴趣、预算预占、频次、曝光计费、报表和角色权限。
- 一期只支持一个广告服务实例（SQLite WAL）。多实例、PostgreSQL、消息队列不在本期。

## 2. 部署

服务器：Ubuntu 24.04，2 核 2G，中国香港。所有 Node 只监听 `127.0.0.1`。

| 站点 | 本机端口 | 数据库文件 | 应用目录 |
| --- | --- | --- | --- |
| ads | 3000 | `/var/lib/zhitou/ads.sqlite` | `/opt/zhitou/apps/ads` |
| shiyue | 3001 | `/var/lib/zhitou/shiyue.sqlite` | `/opt/zhitou/apps/shiyue` |
| zhoubao | 3002 | `/var/lib/zhitou/zhoubao.sqlite` | `/opt/zhitou/apps/zhoubao` |
| shengyu | 3003 | `/var/lib/zhitou/shengyu.sqlite` | `/opt/zhitou/apps/shengyu` |

- Nginx：4 个 `server` 块按 `server_name` 反代到上表端口；80/443 对外开放，其他端口不放行。
- HTTPS：`certbot --nginx` 为四个域名签发证书（可用一张 SAN 证书）。
- systemd：4 个服务如 `zhitou-ads`、`zhitou-shiyue`、`zhitou-zhoubao`、`zhitou-shengyu`。
- 三个内容站的路由从 `/` 开始（如 `/book/:id`、`/login`），不再使用 `/shiyue/` 前缀；广告管理后台在 `https://ads.huangqizheng.space/admin/login`。
- 每个 SQLite 只由其所属进程打开，启用 WAL 和外键。广告库是预算、频次、账本的唯一权威；只有广告服务是单写者。

## 3. 进程与数据流

```
浏览器
 ├─ shiyue...  → 拾页前端 → 拾页后端 :3001 → shiyue.sqlite
 │                              │  HTTPS + X-Site-Id / X-Site-Key
 ├─ zhoubao... → 昼报前端 → 昼报后端 :3002 → zhoubao.sqlite ─┐
 ├─ shengyu... → 声屿前端 → 声屿后端 :3003 → shengyu.sqlite ─┤
 │                                                          ▼
 └─ ads.../admin → 广告后台 → 广告后端 :3000 → ads.sqlite（共享数据唯一权威）
```

- 内容站浏览器只调用**本站同源**的 `/api/...`。本站后端校验本地会话后，再用 `X-Site-Id` + `X-Site-Key` 调广告服务；`SITE_KEY` 只存在服务器环境变量，绝不能下发到浏览器。
- 内容站后端是 BFF：内容、本地登录、本站页面由自己处理；行为上报、个性化、收藏、广告决策全部转发广告服务，不在内容站复制这些逻辑。
- 广告管理接口使用 `Authorization: Bearer <token>`，只在 `ads` 域名下使用。
- 广告响应里的点击地址是绝对地址 `https://ads.huangqizheng.space/go/:deliveryToken`，用户点击后由广告服务记录首次点击并 302 到已审核落地页。
- 广告服务不可用：内容站正文仍可访问，广告位降级为站内自有推荐，不扣预算。内容站不可用：其他站和广告后台不受影响。

## 4. 数据归属

### 4.1 内容站库（三站同构）

```
users(local_user_id PK, email UNIQUE, password_hash, display_name, global_uid NULL, created_at)
sessions(token_hash PK, local_user_id, expires_at)
topics(topic_id PK, label)
content(content_id PK, type, title, summary, ..., topic_id, meta_json)
```

- 只放本站内容、本地账号、本地会话、本站配置。
- `users.global_uid` 在调用 `identity/link` 后写入；它只是广告服务分配的编号。
- 不放行为事件、兴趣贡献、广告计划、预算、曝光、账本。

### 4.2 广告库（共享数据唯一权威）

```
global_users(uid PK, email_hash UNIQUE, created_at)
identity_map(site_id, local_user_id, uid,
             PRIMARY KEY(site_id, local_user_id), UNIQUE(site_id, uid))
user_prefs(uid PK, personalization_enabled, consent_version, updated_at)
favorites(uid, content_id, site_id, created_at, UNIQUE(uid, content_id))
behavior_events(event_id PK, uid, site_id, content_id, topic_id, action,
                seconds, progress_percent, listened_seconds, occurred_at,
                consent_version, counted, reason)
interest_contributions(dedupe_key UNIQUE, uid, consent_version, site_id,
                       topic_id, score, business_date)
content_ref(content_id PK, site_id, topic_id, content_type, duration_seconds)
sites, slots, topic_mappings, campaigns, campaign_creatives, campaign_reviews,
campaign_frequency, ad_requests, ad_deliveries, billing_ledger, ad_feedback,
admin_users / sessions, advertiser_orgs
```

- 不存明文密码、不存明文邮箱。`email_hash = HMAC-SHA256(secret, lower(trim(email)))`，用于跨站匹配。
- 跨库关系**只有** `identity_map` 的 `(site_id, local_user_id) → uid`，没有数据库外键。
- `content_ref` 是内容站同步给广告服务的最小元数据（类型、主题、音频时长），供服务端校验和计分；正文仍在内容站。
- 跨站兴趣、授权、收藏都放广告库；清除历史时统一删除。
- 金额一律整数分；时间戳存 UTC；业务日按 Asia/Shanghai。唯一约束、索引、事务规则沿用原实现。
- `sites` 保存每个站的 `site_key_hash`；每个站独立 key，可轮换。

## 5. 统一身份与授权

**绑定流程（登录/注册后由内容站后端调用）**

1. 内容站验证本地密码，取得自己的 `local_user_id`；邮箱只从本站 `users` 表取。
2. 调 `POST /api/identity/link`：`{localUserId, email}`，`X-Site-Id` 说明本站。
3. 广告服务归一化邮箱，按 `email_hash` 找/建 `global_users.uid`，写 `identity_map`。同邮箱在三个站登录 → 同一个 `uid`。接口幂等。
4. 内容站把返回的 `uid` 写到 `users.global_uid`；没有绑定成功不影响站内登录和正文，只停用广告/个性化。
5. 冲突（本地 ID 已绑其他 uid、uid 已绑本站其他账号等）返回 `409`，不静默覆盖。

课程版沿用预置邮箱账号，视为已验证；生产必须邮箱验证后才能按邮箱绑定。任何接口都不接受浏览器传来的 `uid` 作为身份依据。

**授权**

- 默认关闭跨站个性化；`user_prefs.consent_version` 从 1 开始。
- `PUT /api/me/personalization`：`enabled` 切换开关；`clearHistory` 删除该 uid 的行为、贡献和收藏并把 `consent_version+1`。旧版本事件返回 `409 STALE_CONSENT_VERSION`；扣款账本不删。
- 关闭后，行为不再计入兴趣，广告只按当前页面主题；频次切换为本站会话。

## 6. 接口

站点→广告的请求必须带 `X-Site-Id`、`X-Site-Key`（HTTPS，服务端到服务端）；`site` 由请求头确定，不由请求体声明。出错统一 `{"error":{"code":"...","message":"..."}}`；状态码沿用现有 API。

| 方法 路径 | 核心请求 | 作用 |
| --- | --- | --- |
| `POST /api/identity/link` | `{localUserId, email}` | 绑定本地账号到全局 uid，返回 `{uid, personalizationEnabled, consentVersion}` |
| `POST /api/events` | `{localUserId, eventId, action, contentId, seconds, progressPercent?, listenedSeconds?, occurredAt, consentVersion}` | 上报 read / finish / listen / favorite / unfavorite；幂等，返回 counted / amount / topicId / reason |
| `PUT /api/me/personalization` | `{localUserId, enabled?, clearHistory?}` | 开关或清除历史 |
| `GET /api/me/interest?localUserId=` | — | 画像、各主题分值、来源站 |
| `POST /api/favorites/toggle` | `{localUserId, contentId, favorite, eventId}` | 收藏/取消，按原规则影响兴趣 |
| `POST /api/ads/decide` | `{localUserId?, siteSessionId, slotId, contentId, requestId}` | 决策；返回广告素材、decisionId、deliveryToken、clickUrl、到期时间或 `fill:false` |
| `POST /api/ads/impressions` | `{localUserId?, siteSessionId, deliveryToken}` | 确认有效曝光；同一凭据只扣一次 |
| `POST /api/ads/feedback` | `{localUserId?, siteSessionId, campaignId 或 deliveryToken, reason?}` | 不感兴趣，屏蔽 7 天 |
| `GET /go/:deliveryToken` | — | 浏览器点击入口，记录首次点击并 302 |
| `/api/admin/*`、`/api/campaigns`、`/api/slots`、`/api/reports` 等 | 同原 API | 管理员/广告主/站长的后台接口，搬到 ads 域名 |

补充：

- `localUserId` 由内容站后端从自己的会话取出后传入；浏览器不能直接提交别人的本地 ID。
- `siteSessionId` 是本站会话的不可猜测标识，只用于“未登录/未授权”的频次隔离，以及校验曝光凭据归属。
- 行为内容类型、主题、播客时长由广告服务查 `content_ref`，不信任请求体里的 topic/duration。
- 未绑定 `localUserId` 的行为接口返回 `409 IDENTITY_NOT_LINKED`；未登录访客只按 `siteSessionId` 拿页面主题广告，不写兴趣。
- 响应字段与错误码能沿用 [API](API.md) 的就沿用；只新增身份绑定和上述少量字段。

## 7. 必须保留的业务规则

- **有效行为**：`read` 图书/新闻 ≥20 秒 +1；`finish` 文章且当日已有效阅读、进度 ≥90% +2；`listen` 达到单集时长 50% +3；收藏 +4、取消收藏移除贡献。同一用户、内容、动作、业务日只计一次；去重键包含授权版本。
- **兴趣**：贡献按 `0.5^(距今天数/7)` 衰减，只取最近 30 天；`S(t)` 为全部来源贡献之和，`I(t)=S(t)/(4+ΣS)`；非当前页面主题候选须 `I(t)≥0.15`；当前页面主题始终按页面匹配参与。
- **排序**：`60×I + 30×页面主题匹配 + 10×平台优先级`；同分先按今日更少曝光、再按计划编号稳定排序。
- **预算/频次**：默认每次有效曝光 2 分（CPM 2000 分）；预占 120 秒，每 5 秒巡检释放；开启个性化按 `user:{uid}` 跨站共享频次，关闭/访客按本站会话。满足 `已花费+已预占+2 ≤ 总预算` 且 `已曝光+已预占 < 频次上限` 才能预占。
- **幂等/账本**：`(site, slot, 用户/会话, requestId)` 唯一；同一 `deliveryToken` 确认曝光最多成功一次并产生一条 `billing_ledger`；重复事件 `eventId` 只记一次；点击最多归因一次，点击不收费；广告主体、素材、落地页须经审核，暂停后不再产生新预占但原有效期内的预占可确认。
- **报表**：有效曝光、有效点击、花费、CTR（零曝光为 `null`）、媒体分成 70%（按展示站+北京自然日汇总后向下取整）、对账关系 `spent + reserved ≤ budget`、账本合计等于有效曝光扣款合计。
- **权限**：广告主只看自己的计划/报表，站长只看本站，管理员看全局；服务端校验，不能只靠菜单隐藏。

其余规则按原 README/ARCHITECTURE 执行。

## 8. 一致性、失败与安全

- 广告库是预占、曝光、频次、账本的唯一写者；所有写入用 `BEGIN IMMEDIATE` 事务、条件更新、唯一约束，沿用原幂等键。
- 内容站与广告库之间无分布式事务。行为上报使用 `eventId` 幂等；上报失败不破坏页面，可重试（必要时内容站加 outbox 表后台重试）。
- 所有站间接口只走 HTTPS；`SITE_KEY` 只放服务器环境变量，不写前端、不写日志；广告服务校验 key 后才查 `identity_map`。
- 内容站本地密码只存本站；广告库只存邮箱哈希。管理员登录、角色校验、脱敏决策日志沿用原设计。
- 对外只有 Nginx 的 22/80/443；3000–3003 和数据库文件不对外。
- 用户关闭个性化或清除历史后，下一次请求立即生效；不得从其他站继续收集该用户行为。

## 9. 验收

1. 四个域名分别显示各自网站；三个内容站根路径是本站首页，不再依赖 `/shiyue` 前缀。
2. 同一邮箱在三站登录得到相同 `uid`；`identity/link` 幂等；冲突不覆盖。
3. 在拾页试读/收藏后，昼报科技频道广告变为财经计划，推荐原因里能看出拾页来源。
4. 关闭个性化：行为不再计入，广告只按当前页面主题，频次改为本站会话；清除历史后旧 `consentVersion` 事件被 409 拒绝。
5. 100 个并发请求抢最后 2 分预算只有一个预占成功；同一凭据曝光 100 次只扣一次；跨站频次不超限。
6. 四站各用独立 DB；关停一个内容站不影响其余站和广告后台；广告服务停掉时内容站正文正常、广告降级。
7. 外部不能访问 3000–3003 或数据库；四站均 HTTPS；广告后台角色权限正确。

## 10. 非目标

真实支付、真实邮件验证、第三方登录、机器学习排序、跨公司数据交换、多实例高可用、PostgreSQL/Redis/Kafka、旧库数据迁移。
