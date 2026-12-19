# API 参考

服务默认监听 `http://localhost:3000`。除特别说明外，接口返回 `application/json; charset=utf-8`，金额统一为整数“分”，业务日按 Asia/Shanghai 自然日计算。请求体上限 1 MB，必须是 JSON 对象；`Content-Type` 若存在则必须是 `application/json`。

## 1. 约定

### 1.1 会话与 Authorization

```http
Authorization: Bearer <token>
```

- 每个内容站有独立上下文：`shiyue`、`zhoubao`、`shengyu`；目标站点由 token 决定，不从请求体读取。
- 后台使用上下文 `admin`。只有 `admin`、`advertiser`、`publisher` 账号可以登录。
- 访客会话（`kind=guest`）只能用于对应内容站；用户会话（`kind=user`）可以调用该站的用户接口。
- 内容站 token 不能调用 `/api/admin/*`、`/api/campaigns/*` 或 `/api/backoffice/*`；后台 token 也不能替代内容站会话调用 `/api/ads/*`、`/api/events`、`/api/me/*`。
- 登录标识统一为邮箱。三站共用同一份账号表，`email` 唯一且大小写不敏感；同一邮箱在三站登录后得到同一个 `user.id`，只是各站会话 token 不同。页面统一提交 `email`，旧的 `username` 请求字段仍作为兼容入口保留。
- 登录成功响应：

```json
{
  "token": "opaque-token",
  "session": {
    "id": "session-id",
    "context": "zhoubao",
    "kind": "user",
    "userId": 1,
    "user": {
      "id": 1,
      "username": "xiaolin",
      "email": "xiaolin@zhitou.test",
      "displayName": "小林",
      "role": "reader",
      "roleLabel": "读者",
      "organizationId": null,
      "siteId": null,
      "personalizationEnabled": true,
      "consentVersion": 1,
      "preferencesUpdatedAt": "2026-12-16T18:04:01.608Z"
    }
  }
}
```

`GET /api/auth/me` 返回 `{ session: { context, kind, user } | null }`，不返回 token 哈希。

### 1.2 错误响应

```json
{
  "error": {
    "code": "STALE_CONSENT_VERSION",
    "message": "个性化版本已更新，旧行为已失效，请刷新页面后重试"
  }
}
```

`details` 可选。常见错误码：

| HTTP | code | 场景 |
| ---: | --- | --- |
| 400 | `INVALID_INPUT`、`INVALID_JSON`、`INVALID_CONTEXT`、`INVALID_SITE`、`INVALID_SLOT`、`INVALID_TOPIC`、`INVALID_PAGE_TYPE`、`INVALID_ID`、`INVALID_SCHEDULE`、`INVALID_DATE_RANGE`、`INVALID_GROUP`、`INVALID_LANDING_URL`、`INVALID_IMAGE_URL` | 输入字段不合法 |
| 400 | `UNSUPPORTED_ACTION`、`INSUFFICIENT_EFFECTIVE_TIME`、`INSUFFICIENT_PROGRESS`、`INSUFFICIENT_LISTEN_TIME` | 行为接口上报不足或不支持的行为 |
| 401 | `UNAUTHORIZED`、`INVALID_CREDENTIALS` | 未登录、token 失效、密码错误 |
| 403 | `FORBIDDEN` | 越权（角色、站点、组织、内容归属） |
| 404 | `NOT_FOUND` | 资源不存在或不在可见范围 |
| 409 | `DELIVERY_EXPIRED` | 投放预占已过期；需要重新请求广告 |
| 409 | `STALE_CONSENT_VERSION` | 事件带了旧授权版本；应刷新画像后重试，不重放 |
| 409 | `PERSONALIZATION_OFF` | 个性化关闭时尝试记录有效行为（收藏仍可使用） |
| 409 | `EVENT_ID_CONFLICT` | 事件编号被其他账号占用 |
| 409 | `READ_REQUIRED` | 记录新闻读完前没有当日有效阅读贡献 |
| 409 | `BUDGET_BELOW_COMMITTED`、`ALREADY_APPROVED`、`ALREADY_PENDING`、`CAMPAIGN_ENDED`、`NOT_PENDING`、`NOT_APPROVED`、`MISSING_CREATIVE`、`SLOT_EXISTS`、`CONTENT_SLOT_MISMATCH`、`SITE_MISMATCH` | 计划/站点/广告位状态冲突 |

行为重复不会返回 HTTP 错误：接口以 `counted: false` 和 `reason` 表示未计入；事件 ID 幂等查询可在重试中安全返回已有结果。

## 2. 健康、公共目录和内容

| 方法 | 路径 | 鉴权 | 说明 |
| --- | --- | --- | --- |
| GET | `/api/health` | 无 | 健康检查，返回服务名和时间 |
| GET | `/api/meta` | 无 | 站点、广告位、主题、价格（CPM、单次有效曝光价、预占秒数、分成比例）、打分权重、兴趣参数、规则版本 |
| GET | `/api/sites` | 无 | `{ sites, slots, topics }` |
| GET | `/api/slots` | 无 | 启用的广告位及其规格、尺寸、页面类型 |
| GET | `/api/content?site=zhoubao&topicId=tech&type=article&q=AI` | 无 | 该站内容列表；`site` 必填，其他为筛选条件 |
| GET | `/api/content/:contentId` | 可选（内容站 token） | 内容详情、关联阅读、当前登录用户的收藏状态；无会话也能读取正文和元数据 |
| GET | `/api/landings/:slug` | 无 | 已审核广告素材所保存的落地页内容；`slug` 只能是字母数字连字符 |

- 内容详情的 `favorite` 只在对应账号已登录时计算；不传 token 返回 `false`。
- `meta` 中的 `pricing.impressionPriceCents` 就是每次有效曝光价格，示例为 2（分）；`pricing.reservationSeconds` 示例为 120。
- `/api/meta` 和 `/api/slots` 不包含用户信息。

## 3. 登录与账号

| 方法 | 路径 | 鉴权 | 请求体 / 说明 |
| --- | --- | --- | --- |
| POST | `/api/auth/guest` | 无 | `{ "site": "shiyue" }`，仅内容站，返回 `{ token, session }` |
| POST | `/api/auth/login` | 无 | 内容站：`{ "site": "zhoubao", "email", "password" }`；后台：`{ "context": "admin", "email", "password" }`；也可以后台传递 `site: "admin"`。邮箱不区分大小写；旧调用可继续传 `username` |
| GET | `/api/auth/me` | 任意有效 token | 返回 `{ session }` |
| POST | `/api/auth/logout` | 任意有效 token | 删除当前会话并返回 `{ ok: true }` |

- 登录只负责建立**当前上下文**的会话；用同一邮箱登录另一个内容站不会自动继承该站会话。三个站点分别登录同一邮箱时，每个会话的 `user.id` 相同。
- 登录接口不会向邮箱发信或校验邮箱所有权；课程版使用预置邮箱和密码。真实注册、邮箱验证码属于未实现的生产扩展。
- 登录接口按上下文拒绝读者进入后台（403 `FORBIDDEN`）；内容站则允许所有演示角色登录，其角色仍按账号实际角色返回。
- token 过期后旧 token 返回 401，需要重新登录或重新建立访客会话。

## 4. 行为、兴趣与授权

需要内容站**用户会话**（访客调用行为接口返回 401）。

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| POST | `/api/events` | 上报有效阅读/读完/收听行为；只有登录且开启个性化的用户写入兴趣 |
| POST | `/api/favorites/toggle` | 添加/取消收藏；关闭个性化时收藏仍可用，但不写兴趣贡献 |
| GET | `/api/me/favorites` | 当前账号的收藏内容列表 |
| GET | `/api/me/interest` | 当前画像、原始分、各主题按来源站分解、最近行为、行为分值和频次范围 |
| PUT | `/api/me/personalization` | 开关跨站个性化；可同时清除历史偏好 |

### POST `/api/events`

```json
{
  "eventId": "read-20261217-0001",
  "action": "read",
  "contentId": "shiyue-finance-1",
  "seconds": 21,
  "consentVersion": 1
}
```

- `eventId` 长度 8–160，必须唯一；同一个 eventId 重试返回已存在的结果。
- `action=read`：图书或新闻，`seconds ≥ 20`，+1。
- `action=finish`：仅新闻，额外要求 `progressPercent ≥ 90`、`seconds ≥ 20`、同日已有 effective read，+2。
- `action=listen`：仅播客，要求 `listenedSeconds ≥ 50% × 该集时长`，+3。时长由服务端从其内容元数据取得，不信任客户端传的 duration。
- 成功响应包含 `counted`、`amount`、`action`、`topicId`、`topicLabel`、`consentVersion`、`businessDate`、`reason` 等。重复行为返回 `counted:false`、`reason:"DUPLICATE_BEHAVIOR_TODAY"`。
- 内容必须属于当前 token 的站点（否则 403）；行为必须来自当前账号自身（没有 `userId` 入参）。

### POST `/api/favorites/toggle`

```json
{
  "contentId": "shiyue-finance-1",
  "favorite": true,
  "eventId": "favorite-20261217-0001",
  "consentVersion": 1
}
```

- `favorite=true` 且开启个性化时，收藏贡献 +4；取消收藏会删除该授权版本下的收藏贡献。
- 重复收藏同一内容、重复取消、在关闭个性化时收藏都会返回 `counted:false` 和相应 `reason`；`favorite` 字段仍反映最终收藏状态。
- 收藏本身是内容库功能，不因个性化关闭而被禁用。

### PUT `/api/me/personalization`

```json
{ "enabled": true }
```

或：

```json
{ "clearHistory": true }
```

两者可以同时提供。响应：

```json
{
  "user": { "...": "账号公开字段，包含新的 personalizationEnabled / consentVersion" },
  "cleared": true,
  "consentVersion": 2,
  "enabled": true
}
```

- `clearHistory` 删除行为事件、兴趣贡献和收藏；授权版本 +1。旧的 `consentVersion` 事件会被 409 拒绝，已存在的广告曝光/扣款流水不删除。
- 开关只改变后续请求和个人画像读取；已打开页面的广告位不会自动替换，刷新/再次加载广告位后才重新请求。前端在版本变化时重置读秒计时和收藏状态。

## 5. 广告决策、曝光、点击与反馈

### POST `/api/ads/decide`

需要内容站会话（访客或登录均可）。站点由 token 给出。

```json
{
  "slotId": "zhoubao_feed",
  "contentId": "zhoubao-tech-1",
  "requestId": "feed-7f3c9a2b"
}
```

- `requestId` 长度 8–160；同一 `（站点, 广告位, 会话, requestId）` 的并发/重试返回同一个已保存响应，不会重复预占。
- 服务端读取内容主题、广告位页面类型、当前账号画像/频次、计划状态、预算、时间、反馈、素材完整性，再按分数尝试前 3 个合格候选。
- 返回示例（字段有删减）：

```json
{
  "decisionNo": "ZT-20261217-1A2B3C4D",
  "requestId": "feed-7f3c9a2b",
  "filled": true,
  "ad": {
    "deliveryToken": "delivery-token",
    "clickUrl": "/go/delivery-token",
    "label": "广告",
    "advertiserName": "财经周刊发行方",
    "campaignName": "每天十分钟读懂财经",
    "topicId": "finance",
    "topicLabel": "财经商业",
    "title": "订阅每日财经简报",
    "body": "每天十分钟，读懂影响你钱包的三件事。",
    "ctaText": "订阅财经周刊",
    "imageUrl": "/media/ads/finance-weekly.svg",
    "expiresAt": "2026-12-17T02:24:00.000Z",
    "reasons": ["当前页面主题为「科技数码」，与广告主题匹配", "..."],
    "decisionNo": "ZT-20261217-1A2B3C4D"
  },
  "fallback": null
}
```

- `filled:false` 时 `ad` 为 `null`，`reasons` 说明没有合适付费推广，`fallback` 为站内降级推荐（`{ label:"推荐阅读", kind:"inhouse", content, note }`），并带 `fallbackKind:"inhouse"`。
- 候选资格、得分、排名、淘汰原因、尝试结果都保存到 `ad_requests`，管理员可通过决策日志回看。
- `requestId` 是幂等键，不是“重新请求刷新广告”的机制；要获得新库存/新预算状态需要生成新的 requestId。

### POST `/api/ads/impressions`

需要产生该预占的同一会话。

```json
{ "deliveryToken": "delivery-token" }
```

成功：

```json
{
  "status": "IMPRESSED",
  "impressionAt": "2026-12-17T02:06:22.000Z",
  "duplicate": false,
  "chargedCents": 2,
  "deliveryToken": "delivery-token",
  "businessDate": "2026-12-17"
}
```

重复确认返回 `duplicate:true`、`chargedCents:0`，不会新增流水。已释放/过期返回 409 `DELIVERY_EXPIRED` 或 `SITE_MISMATCH`/403，取决于具体场景。

### GET `/go/:deliveryToken`

- 公开跳转链路，不带 Authorization。
- 成功：HTTP 302，`Location` 为审核时保存的 `/landing/...` 或 http(s) 地址；同时记录首次点击时间。
- 失败：HTML 错误页。过期/释放返回 410；不存在 404。
- 点击不收费；先点击后曝光也可归因，但每个投放凭据最多一次点击。平台不会把用户 id 拼到外部 URL。

### POST `/api/ads/feedback`

```json
{ "deliveryToken": "delivery-token" }
```

- 当前会话/用户对计划标记“不感兴趣”，有效 7 天；释放该预占并返回成功。
- 唯一约束保证重复提交不会累加屏蔽时间；后续 `decide` 会跳过该计划。
- 用户会话按账号生效，访客按当前站会话生效。

## 6. 广告主计划与审核

除注明的全局管理员接口外，以下需要后台上下文。

| 方法 | 路径 | 权限 | 请求/说明 |
| --- | --- | --- | --- |
| GET | `/api/campaigns` | admin、advertiser | 查询参数 `status`（如 ACTIVE、PAUSED、DRAFT、PENDING_REVIEW）与 `q` 关键词；广告主自动限制为本组织 |
| POST | `/api/campaigns` | advertiser | 创建草稿，完整计划字段见下 |
| GET | `/api/campaigns/:id` | admin、本组织 advertiser | 计划详情、素材、审核历史、权限标记 |
| PUT | `/api/campaigns/:id` | 本组织 advertiser | 完整替换计划配置；修改已通过计划会回到 `PENDING_REVIEW` |
| POST | `/api/campaigns/:id/submit` | 本组织 advertiser | 提交审核（草稿/驳回后），至少一个素材 |
| POST | `/api/campaigns/:id/pause` | admin、本组织 advertiser | 可传 `{ note }`，暂停后停止新预占 |
| POST | `/api/campaigns/:id/resume` | admin、本组织 advertiser | 可传 `{ note }`，恢复投放（仍需在投放时段内） |
| POST | `/api/campaigns/:id/review` | admin | `decision` 为 `APPROVE` 或 `REJECT`，可带 `note`；驳回必须提供原因 |

创建/编辑请求体：

```json
{
  "name": "每天十分钟读懂财经",
  "topicId": "finance",
  "startAt": "2026-12-01",
  "endAt": "2027-01-30",
  "totalBudgetCents": 200000,
  "frequencyPerDay": 3,
  "priority": 0.5,
  "creatives": [
    {
      "slotId": "zhoubao_feed",
      "title": "订阅每日财经简报",
      "body": "每天十分钟，读懂影响你钱包的三件事。",
      "ctaText": "订阅财经周刊",
      "landingUrl": "/landing/finance-weekly",
      "imageUrl": "/media/ads/finance-weekly.svg"
    }
  ]
}
```

约束：

- 名称 2–80 字符；`priority` 0–1；`frequencyPerDay` 1–50；预算为整数分且 > 0；最多 24 个素材、一个素材对应一个广告位且不能重复。
- `startAt` / `endAt` 接受日期或 ISO 时间，按北京时间转换到日边界；`endAt` 必须晚于 `startAt`。
- 占位素材标题 2–80 字符、正文 2–300 字符、按钮 1–20 字符；落地页只允许站内 `/landing/...` 或 http(s)；图片只允许站内 `/media/...` 或 http(s)。
- 主要状态：`DRAFT`、`PENDING_REVIEW`、`APPROVED`、`REJECTED`；已通过计划的有效展示状态由服务端计算：`ACTIVE`、`PAUSED`、`SCHEDULED`、`ENDED`。
- 预算不得低于已花费+预占（`409 BUDGET_BELOW_COMMITTED`）。
- 所有“修改已通过计划”的请求都会产生 `UPDATED_NEEDS_REVIEW` 审核记录；素材有变化时 `creativeVersion` 递增。
- 停止计划后已有预占仍可确认曝光；但新请求不再选择它。响应中会给出 `effectiveStatus` 和权限标记。

## 7. 站点、广告位与主题映射

| 方法 | 路径 | 权限 | 请求 |
| --- | --- | --- | --- |
| GET | `/api/backoffice/sites` | admin、publisher | 返回可见站点、广告位、主题映射；publisher 只看到本站 |
| POST | `/api/slots` | admin、publisher | `{ siteId, pageType, name, placement, spec, width, height, enabled? , id? }`；publisher 只能在本站创建 |
| PUT | `/api/slots/:slotId` | admin、publisher | 可修改 `name`、`placement`、`spec`、`width`、`height`、`enabled`；publisher 不能改 `placement`，且只能本站在自己站点 |
| PUT | `/api/admin/topic-mappings/:mappingId` | admin | `{ topicId }`；同步更新该站点该栏目下的所有内容主题，响应 `affectedContent` |

- 广告位 `pageType` 必须是平台登记的类型（图书详情、试读结束、频道信息流、文章正文底部、播客播放页等），不支持的类型返回 `INVALID_PAGE_TYPE`。
- 广告位停用后不再进入候选，但停用前已发出的预占仍可在有效期内确认。
- 广告位编号可自动生成（`siteId_pageType_random`）或显式指定；必须唯一。

## 8. 报表、后台、实验室和决策日志

### GET `/api/reports`

后台角色均可调用。查询参数：

| 参数 | 说明 |
| --- | --- |
| `from` / `to` | `YYYY-MM-DD`，默认最近 7 天；按曝光业务日包含首尾；最大跨度 366 天 |
| `groupBy` | `site`（默认）、`slot`、`campaign`、`creative`、`day` |
| `siteId`、`slotId` | 过滤；publisher 只能看本站 |
| `campaignId` | 过滤；advertiser 只能看本组织计划 |

响应包含：

- `totals`：`impressions`、`clicks`、`spendCents`、`mediaShareCents`、`platformShareCents` 等；
- `rows`：按 `groupBy` 聚合的行（维度字段、曝光、点击、点击率、花费、平均点击成本）；
- `revenueShare`：按自然日和展示站拆分的分成明细；
- `interestSources`：按展示站、当前页主题与兴趣来源站点/行为组合的汇总；
- `ledgerCheck`、`generatedAt`、`filters` 等元信息。

`clicks / impressions` 零曝光时点击率为 `null`，前端显示“—”。分成按展示站和自然日汇总后 `floor(花费 × 70%)`。

### GET `/api/dashboard`

按角色返回工作台指标、7 天趋势、分组概览、待审核计划和（管理员）账本对账结果。指标口径见报表；广告主和站长只在自己的范围内。

### 投放实验室（仅 admin）

- `GET /api/admin/lab-options`：可选的读者、站点、内容、广告位、主题、权重与规则参数。
- `POST /api/admin/preview`：

```json
{
  "userId": 1,
  "siteId": "zhoubao",
  "slotId": "zhoubao_feed",
  "contentId": "zhoubao-tech-1",
  "excludeSites": ["shiyue"]
}
```

返回读者、站点、广告位、兴趣分解、按来源站点拆分、当前页面主题、候选计划（含得分、资格、排名、淘汰原因、预览解释）、胜出计划与降级推荐。预览**不写**行为、预算、频次、投放、请求或决策日志。

### 决策日志（仅 admin）

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/admin/decisions?status=FILLED&siteId=zhoubao&decisionNo=...&limit=50&offset=0` | 分页列表；`status` 可为 `FILLED` 或 `NO_FILL`，`limit` 最大 200。返回脱敏会话/用户标识、胜出计划、候选数、填充/投放状态 |
| GET | `/api/admin/decisions/:decisionNo` | 完整候选得分分解、胜出素材、决策响应（已移除 `deliveryToken` 与 `clickUrl`）、投放状态、曝光/点击时间 |
| GET | `/api/admin/reconcile` | 全局账本与预算对账；`consistent`、`issues`、`totals` |
| POST | `/api/admin/release-expired` | 立即执行一次过期预占释放；返回释放数量和金额 |

- 决策编号形如 `ZT-YYYYMMDD-XXXXXXXX`，响应/日志中都可用来检索。
- 脱敏规则由服务端生成：用户 id 只以短哈希形式出现，访客会话以短会话哈希出现；不会把原始账号 id、用户名、邮箱或 token 放进决策日志。
- 列表的 `limit/offset` 只有管理员接口使用；广告主/站长无法访问。

## 9. 一个最小调用链

```bash
# 1. 建立昼报访客会话
curl -s -X POST http://localhost:3000/api/auth/guest \
  -H 'Content-Type: application/json' -d '{"site":"zhoubao"}'

# 2. 登录小林（内容站）
curl -s -X POST http://localhost:3000/api/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"site":"zhoubao","email":"xiaolin@zhitou.test","password":"demo123"}'

# 3. 用返回的 token 请求广告
curl -s -X POST http://localhost:3000/api/ads/decide \
  -H 'Authorization: Bearer <XIAOLIN_TOKEN>' \
  -H 'Content-Type: application/json' \
  -d '{"slotId":"zhoubao_feed","contentId":"zhoubao-tech-1","requestId":"curl-demo-0001"}'

# 4. 用返回的 deliveryToken 确认曝光（同一会话 token）
curl -s -X POST http://localhost:3000/api/ads/impressions \
  -H 'Authorization: Bearer <XIAOLIN_TOKEN>' \
  -H 'Content-Type: application/json' \
  -d '{"deliveryToken":"<DELIVERY_TOKEN>"}'

# 5. 管理员登录并查看对账
curl -s -X POST http://localhost:3000/api/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"context":"admin","email":"admin@zhitou.test","password":"admin123"}'

curl -s http://localhost:3000/api/admin/reconcile \
  -H 'Authorization: Bearer <ADMIN_TOKEN>'
```

`npm run acceptance` 用相同 HTTP 路由自动走通同页不同人、跨站行为、频次、暂停、生命周期和报表/对账，可作为可执行示例。

## 10. 接口与页面对照

| 页面 | 主要接口 |
| --- | --- |
| 拾页/昼报/声屿首页、频道、详情、播放器 | `/api/meta`、`/api/content*`、`/api/auth/*`、`/api/events`、`/api/favorites/toggle`、`/api/ads/decide`、`/api/ads/impressions`、`/api/ads/feedback`、`/go/*` |
| 个人偏好抽屉 | `/api/me/interest`、`/api/me/personalization`、`/api/me/favorites` |
| 管理后台登录、工作台 | `/api/auth/login`、`/api/auth/me`、`/api/dashboard`、`/api/admin/reconcile` |
| 计划列表/详情/编辑/审核 | `/api/campaigns*`、`/api/campaigns/:id/review` |
| 站点与广告位 | `/api/backoffice/sites`、`/api/slots`、`/api/admin/topic-mappings/:id` |
| 投放实验室 | `/api/admin/lab-options`、`/api/admin/preview` |
| 报表 | `/api/reports`、`/api/meta`、`/api/campaigns` |
| 决策日志 | `/api/admin/decisions`、`/api/admin/decisions/:decisionNo` |

> 接口没有提供用户注册、图片上传、真实支付或转化回传接口；这些是 README “未实现的扩展”中列出的生产扩展，课程演示的落地页按钮仅为模拟。
