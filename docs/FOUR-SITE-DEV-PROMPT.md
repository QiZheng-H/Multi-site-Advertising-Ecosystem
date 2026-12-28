# 开发提示词（四站广告生态 v2）

> 背景说明：本文件已从旧的“三内容媒体 + 阅读兴趣”开发提示词更新为四站广告生态提示词。完整规范以 [DEVELOPMENT.md](DEVELOPMENT.md) 为准。

你是全栈工程师。请按仓库内 `docs/DEVELOPMENT.md` 把现有项目实现为四个相互独立的网站：

- `ads`（3000，知投广告平台）：会员/全局 uid、商品快照与商品浏览事件、商品兴趣、广告计划与审核、广告位、决策、曝光+首次点击双计费、账本、报表、后台与审计。
- `taobaobao`（3001，电商会员站）：消费者商品列表/详情/主题筛选、本地读者账号、本地商家操作员与商家后台、商品同步、推广商品创建广告。
- `bilili`（3002，视频媒体会员站）与 `weibobo`（3003，图文媒体会员站）：本地账号/会话、video/post 内容、广告位、决策/曝光/点击 BFF、同源点击 302 回淘宝宝商品详情。

必须遵守的要点：

1. 四个独立 Node 进程（Node ≥24 + 内置 `node:sqlite` + Vue 3/TS/Vite，不引入 Express/Redis/Kafka/Docker），四份独立 SQLite，四套独立前端 dist；全部只监听 `127.0.0.1`。
2. 浏览器只访问本站同源 BFF；站点密钥只在服务器 env 中，用 `X-Site-Id`/`X-Site-Key` 调 ads；不共享数据库、不跨库 JOIN/外键事务。
3. 会员只有 `taobaobao`（ecommerce）、`bilili`、`weibobo`（media）；广告计划固定归属淘宝宝并必须绑定 active 商品；主题与落地页由商品推导；admin/advertiser/publisher 服务端权限隔离。
4. 兴趣只来自淘宝宝商品详情 `view`：每次 2 分，同用户/商品/业务日一次，`eventId` 幂等，30 天窗口、7 天半衰期、`I=S/(4+ΣS)`、阈值 0.10；人工调整有审计；旧 `consent_version` 返回 409；媒体阅读/播放不进入兴趣。
5. 个性化分数 `55×I主题 + 25×I商品类型 + 10×近期同类型浏览 + 10×priority`；同类型（如锅具）优先，不再单独奖励同商品；非个性化只按页面主题。广告响应带 `personalized` 与理由。
6. 计费：决策预占曝光价(2)+点击价(20)，确认曝光扣曝光费并保留点击预占，首次有效点击扣点击费并释放，未确认/未点击到期释放；`billing_ledger(delivery_id, kind)` 唯一；媒体分成按会员/北京日 `floor(×70%)`；并发安全用 `BEGIN IMMEDIATE` + 条件更新。
7. 删除旧品牌、旧路由、旧数据库文件/环境变量、阅读兴趣/收藏计分、点击免费、ads `/go` 主点击链路；不迁移旧库。
8. 种子：15 商品（含一口不粘锅与三口同类型锅具）、24 媒体内容、4 广告位、六个主题的通过商品广告 + 待审核 + 暂停计划、演示账号（含商家与三个媒体 publisher）；不写虚构统计。
9. 实现顺序：ads 数据/业务 → 淘宝宝 → 两媒体 → 后台与兴趣档案 → 种子/测试/浏览器 e2e → 文档与部署。
10. 交付前更新 README、API、ARCHITECTURE、DEMO、DEPLOY、FOUR-SITE-* 与 deploy 的 4 个 systemd unit、Nginx、env 示例；`npm test`、`npm run acceptance`、`npm run test:e2e`、`npm run loadtest` 通过。

不要把任何真实密钥、私钥或 `.env` 写入仓库；不要连接或修改线上服务器。功能正确优先于 UI 美化；未完成项必须明确列出。
