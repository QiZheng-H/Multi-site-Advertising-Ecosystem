# 知投 · 四站广告生态

> 版本 2.0 · 2026-12-28 更新
> 本文是实施后的项目入口；开发依据见 [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md)。

四个相互独立的网站：**知投广告平台（ads）**、电商会员站 **淘宝宝**、视频媒体站 **bilili**、图文媒体站 **微博博**。

「精准」的唯一含义：**同一个用户，在淘宝宝浏览过什么商品，之后访问 bilili 或微博博时，广告位就优先展示与之相关的商品广告。** 商品兴趣只来自淘宝宝商品详情页的浏览行为，媒体阅读/播放不计入广告兴趣。

淘宝宝电商站现包含 **用户 / 电商商家 / 电商管理员** 三类本地账号；电商管理员后台入口为 <http://127.0.0.1:3001/admin>，具体见 [docs/SHOP-ADMIN.md](docs/SHOP-ADMIN.md)。

**广告统一入口**：电商商家只在淘宝宝创建、修改和提交广告，广告草稿与广告单归属保存在淘宝宝；提交后由淘宝宝电商系统以知投广告平台会员身份统一推送审核。知投后台的淘宝宝电商会员账号只读，广告平台管理员负责最终审核，审核结果自动回调淘宝宝。

## 一、快速开始

环境：macOS / Linux，**Node.js ≥ 24**（项目在 Node 24.15 验证），无需 Express、Docker、Redis、Kafka 或外部服务。

```bash
npm install
npm --prefix web install
cp .env.example .env       # 本地配置（已 gitignore）
npm run build              # 四套前端分别构建到 apps/<name>/web/dist
npm start                  # 同时启动四个独立进程
npm run reset-demo         # 清空并重建四个 SQLite（先停服务）
```

| 站点 ID | 对外名称 | 类型 | 本机地址 | 数据库 |
| --- | --- | --- | --- | --- |
| `ads` | 知投广告平台 | 广告平台 / 后台 | <http://127.0.0.1:3000/admin/login> | `data/ads.sqlite` |
| `taobaobao` | 淘宝宝 | 电商会员站 | <http://127.0.0.1:3001/> | `data/taobaobao.sqlite` |
| `bilili` | bilili | 媒体会员站（视频） | <http://127.0.0.1:3002/> | `data/bilili.sqlite` |
| `weibobo` | 微博博 | 媒体会员站（图文） | <http://127.0.0.1:3003/> | `data/weibobo.sqlite` |

也可以分别启动任一进程（停止任一站点不影响其余站点）：

```bash
npm run start:ads        # http://127.0.0.1:3000
npm run start:taobaobao  # http://127.0.0.1:3001
npm run start:bilili     # http://127.0.0.1:3002
npm run start:weibobo    # http://127.0.0.1:3003
```

所有 Node 服务默认只监听 `127.0.0.1`；生产由 Nginx 暴露 HTTPS。`.env.example` 与内置默认值只用于本地演示，上线前必须换成随机值。

## 二、演示账号

| 用途 | 账号 | 密码 | 说明 |
| --- | --- | --- | --- |
| 广告平台管理员 | `admin@zhitou.test` | `admin123` | 后台角色 `admin`，全局 |
| 淘宝宝电商会员（只读） | `advertiser@zhitou.test` | `demo123` | 绑定电商会员 `taobaobao`，只能查看统一推送的计划与报表，不能创建/修改/送审 |
| bilili 广告位提供者 | `publisher_bilili@zhitou.test` | `demo123` | 仅 bilili 广告位与报表 |
| 微博博 广告位提供者 | `publisher_weibobo@zhitou.test` | `demo123` | 仅微博博广告位与报表 |
| 淘宝宝电商商家 | `merchant@taobaobao.test` | `demo123` | 淘宝宝本地商家后台账号（`/merchant`），管理自己名下的商品与推广 |
| 淘宝宝电商管理员 | `admin@taobaobao.test` | `admin123` | 淘宝宝本地管理后台账号（`/admin`），管理本地账号与平台商品治理 |
| 跨站演示读者 | `xiaolin@zhitou.test` | `demo123` | 可在三个会员站分别登录；同邮箱映射同一全局 uid，个性化默认开启 |
| 另有演示读者 | `xiaozhou@zhitou.test` / `xiaobai@zhitou.test` | `demo123` | 用于对比无商品兴趣的用户 |

- 三个会员站各自保存本地账号、密码哈希、会话和 `global_uid` 缓存；`ads.sqlite` 只保存邮箱 HMAC 哈希、`global_users.uid` 与 `identity_map`。
- ads 管理后台只接受 `admin_users` 中的 `admin / advertiser / publisher`；淘宝宝本地账号分为用户（`reader`）、电商商家（`merchant`）、电商管理员（`admin`）三类，分别从 `/`、`/merchant`、`/admin` 进入。电商管理员不是 ads 后台角色。
- 首次在会员站登录的**用户**会把本地账号绑定到全局 uid；同一邮箱在淘宝宝、bilili、微博博分别登录后得到同一个 uid。绑定幂等，冲突返回 `409 IDENTITY_CONFLICT`。电商商家与电商管理员不参与跨站广告身份绑定。

## 三、业务规则摘要

- **会员与角色**：`members` 只有 `taobaobao`（`ecommerce`）、`bilili`、`weibobo`（`media`）；ads 自己不是会员。`advertiser` 是淘宝宝在广告平台的**只读**会员账号，必须绑定 `taobaobao`；`publisher` 必须绑定一个媒体会员。
- **淘宝宝三类本地账号**：用户（`reader`）浏览商品并形成兴趣；电商商家（`merchant`）只能管理自己名下的商品与广告单；电商管理员（`admin`）可创建/启停/重置本地账号、平台侧上下架商品与重试同步，所有写操作写入审计日志。管理员不是 ads 角色，不投放、不审核广告。
- **商品与同步**：商品保存在 `taobaobao.sqlite`；商家保存/上下架后，淘宝宝 BFF 通过服务器端 `X-Site-Id/X-Site-Key` 同步最小快照到 `ads.product_ref`。
- **商品兴趣**：只有淘宝宝商品详情页 `view` 计分，每次 `PRODUCT_VIEW_WEIGHT=2`；同一用户/商品/业务日（Asia/Shanghai）只计一次；`eventId` 幂等。30 天窗口、7 天半衰期、`S_t = max(0, Σ(2×0.5^(ageDays/7)) + manualWeight_t)`、`I_t = S_t / (4 + ΣS_k)`，阈值 `0.10`。同时按商品**类型**（`category`，如「锅具」）用同一公式累计**同类型兴趣**；浏览一口不粘锅会让煎锅、炖锅、奶锅等同类锅具一起成为候选。
- **广告创建与送审（唯一入口）**：电商商家只在淘宝宝创建广告，草稿保存在 `taobaobao.sqlite.merchant_campaigns`；**点击提交后**才由淘宝宝电商系统以广告平台会员身份统一推送到知投，平台后台的 `advertiser` 账号只读，不能直接创建、编辑或提审。广告必须绑定一个 `active` 且已同步的淘宝宝商品，主题由商品推导，落地页固定为淘宝宝商品详情。电商侧状态为草稿 → 推送中 → 待平台审核 → 平台已通过/已驳回；推送失败可重试。平台审核通过或驳回后，通过带 `reviewRevision` 的回调自动回传淘宝宝；通过后再修改仍由淘宝宝推送平台重新审核。
- **推送可靠性与权限**：广告平台以 `sourceRef` 保证重试不重复创建计划，以 `reviewRevision` 防止旧回调覆盖新状态；审核结果先落 `campaign_review_callbacks` 出站队列，回调淘宝宝失败会自动重试。`POST/PUT /api/member/campaigns...` 只接受淘宝宝站点密钥（仅服务器端持有），平台后台的 `admin`、`advertiser` 都无权调用创建/修改/提交接口。
- **广告决策**：个性化模式（用户开启个性化且存在主题或商品类型 `I ≥ 0.10` 的候选）使用 `55×I_主题 + 25×I_商品类型 + 10×近24小时同类型浏览 + 10×priority`；**不再单独奖励“同一件商品”**，同类型其他商品与已浏览商品同场竞争。页面主题不参与得分；否则仅按当前页面主题、优先级、当日曝光更少、计划 ID 兜底。响应带 `personalized`、`productCategory` 与 `reason(s)`。
- **双计费**：决策先预占「一次曝光价 2 分 + 一次点击价 20 分」并占 1 次频次；曝光确认扣 2 分并保留 20 分点击预占；首次有效点击扣 20 分并释放点击预占；未确认/未点击到期释放；每 `delivery` 至多一条 impression 账本和一条 click 账本。默认归因窗口 1800 秒，预占等待 120 秒。
- **媒体分成**：按媒体会员 + 北京自然日汇总已结费用（曝光费 + 点击费）后 `floor(花费 × 70%)`。
- **点击链路**：媒体站同源 `GET /api/ads/click/:deliveryToken` → 媒体 BFF 用站点密钥调用 ads `POST /api/ads/clicks` → ads 返回审核后的淘宝宝落地地址 → BFF 返回 302。ads 旧的 `/go/:token` 已删除。

## 四、测试与验收

```bash
npm test               # node:test 纯函数 + HTTP 集成 + 并发场景（内存 SQLite）
npm run acceptance     # 真实 HTTP 路由验收（同样使用内存库）
npm run test:e2e       # 先构建四套前端，再用真实 Chrome 跑 10 步演示
npm run loadtest       # 并发决策/曝光/点击并校验预算、账本、幂等不变量
```

本次实测（2026-12-28，Node v24.15.0，本机 Chrome headless）：

| 检查 | 结果 |
| --- | --- |
| `npm test` | **37 / 37 通过**：推荐/兴趣纯函数 7、HTTP 集成 20、并发场景 7、电商管理员 3 |
| `npm run acceptance` | **7 / 7 项通过** |
| `npm run test:e2e` | **10 / 10 步通过**（1440px，Chrome headless；无页面脚本错误） |
| `npm run loadtest`（默认 400 决策 / 并发 40） | **0 错误**；预算超支 0、重复账本 0、`reconcile.consistent=true` |

`results/test-report.md` 记录结果；`results/screenshots/e2e-*.png` 为本次浏览器验收截图；`results/loadtest-summary-four-site.json` 为最近一次压测汇总。

## 五、目录结构

```text
apps/
  ads/                 # 广告平台：会员、身份、商品快照/浏览事件、兴趣、计划、决策、账本、后台 API
  taobaobao/           # 淘宝宝：消费者商品页 + 本地商家后台 + 电商管理员后台
  bilili/              # bilili：视频媒体站（video）
  weibobo/             # 微博博：图文信息流媒体站（post）
packages/
  core/                # 错误、时间、安全、商品兴趣/排序纯函数、默认值
  content-server/      # 媒体站共用 BFF：本地会话、内容目录、content_ref 同步、同源点击
  commerce-server/     # 淘宝宝后端：商品 DB、三类本地账号、广告单/统一推送、商家归属、电商管理员 API、审计
  demo-data/seed-data.js  # 四站演示数据（28 商品：含 6 件锅具；48 媒体内容、4 广告位、30 计划）
web/src/
  sites/taobaobao/     # TaobaoHome / TaobaoProduct / TaobaoMerchant / TaobaoAdmin + admin/
  sites/media/         # MediaHome / MediaDetail（bilili 与 weibobo 共用）
  admin/               # 后台：工作台、实验室、计划/审核、会员与广告位、兴趣档案、报表、决策日志
  components/          # AdSlot、登录页、个性化面板、站点壳等共享组件
tests/                 # node:test：recommendation / integration / scenarios / ecommerce-admin
scripts/               # start-all、reset-demo、acceptance、e2e、loadtest
deploy/                # 4 个 systemd unit、Nginx HTTP/HTTPS 配置、生产 env 示例
docs/                  # DEVELOPMENT、API、ARCHITECTURE、DEMO、DEPLOY、SHOP-ADMIN
data/                  # 运行期生成的四个 SQLite（gitignore）
```

四份数据库互不共享：没有跨库 JOIN、外键或事务；任何跨站数据只经带站点密钥的 HTTPS/本机 HTTP API。

## 六、核心环境变量

完整清单见 [.env.example](.env.example)、[deploy/zhitou.env.example](deploy/zhitou.env.example)。

| 变量 | 用途 |
| --- | --- |
| `TAOBAOBAO_SITE_KEY` / `BILILI_SITE_KEY` / `WEIBOBO_SITE_KEY` | 三个会员站各自独立的服务器端密钥；只在服务器端头 `X-Site-Id` + `X-Site-Key` 使用 |
| `EMAIL_HASH_SECRET` | 全局 uid 的邮箱 HMAC secret；生产必须更换 |
| `ADS_REVIEW_CALLBACK_SECRET` | ads 审核完成后回调淘宝宝内部接口的共享密钥；ads 与淘宝宝必须一致，生产必须更换 |
| `ADS_BASE_URL` | 会员站 BFF 访问 ads 的地址 |
| `ADS_PORT` / `TAOBAOBAO_PORT` / `BILILI_PORT` / `WEIBOBO_PORT` | 3000 / 3001 / 3002 / 3003 |
| `ADS_DATABASE_PATH` / `TAOBAOBAO_DATABASE_PATH` / ... | 四个独立 SQLite 路径 |
| `ADS_PUBLIC_BASE_URL` / `TAOBAOBAO_PUBLIC_BASE_URL` / ... | 公开域名，用于后台入口与商品详情落地地址 |
| `VITE_ADS_ORIGIN` / `VITE_TAOBAOBAO_ORIGIN` / ... | 构建四套前端时注入的公开 origin |
| `IMPRESSION_PRICE_CENTS` / `CLICK_PRICE_CENTS` | 有效曝光 / 首次有效点击单价（默认 2 / 20 分） |
| `RESERVATION_SECONDS` / `CLICK_ATTRIBUTION_SECONDS` | 预占确认时限 120 秒 / 点击归因窗口 1800 秒 |
| `INTEREST_WINDOW_DAYS` / `INTEREST_HALF_LIFE_DAYS` / `INTEREST_THRESHOLD` | 30 天 / 7 天 / 0.10 |
| `RECENT_INTEREST_HOURS` / `PRODUCT_VIEW_WEIGHT` / `MEDIA_SHARE_RATE` | 24 小时 / 2 / 70% |
| `RELEASE_INTERVAL_MS` / `CONTENT_SYNC_INTERVAL_MS` | 过期预占释放周期 / 媒体内容上下文同步周期 |
| `ADS_REVIEW_CALLBACK_INTERVAL_MS` / `ADS_REVIEW_CALLBACK_TIMEOUT_MS` / `ADS_REVIEW_CALLBACK_RETRY_MS` | 审核回调重试周期 / 超时 / 退避基数（默认 5000 / 2000 / 5000 ms） |

## 七、设计边界

- 不迁移旧数据库；新版本以四个新数据库和种子开始。旧品牌 `apps/`、旧环境变量、旧路由、阅读兴趣、点击免费、ads `/go` 主点击链路全部删除。
- 不做真实支付、订单、购物车、库存、物流、退款；不做真实邮件验证、SSO、机器学习、向量检索、多实例、Redis、Kafka、Docker。
- 新用户通过设置面板选择是否开启个性化；种子演示读者默认开启。关闭后新商品浏览不计分，广告只走非个性化页面主题兜底。
- 内容目录（媒体站）只作为页面主题上下文，不参与广告兴趣；媒体站本地收藏/相关推荐（如有）与广告兴趣隔离。
- 人工兴趣调整、清除历史均由管理员操作并留下 `interest_admin_log`；旧 `consent_version` 事件返回 `409 STALE_CONSENT_VERSION`。

接口契约见 [docs/API.md](docs/API.md)，实现与事务边界见 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)，演示脚本见 [docs/DEMO.md](docs/DEMO.md)，上线手册见 [docs/DEPLOY.md](docs/DEPLOY.md)。
