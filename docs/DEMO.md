# 四站广告生态演示脚本（约 6 分钟）

准备：`npm install && npm --prefix web install && npm run build && npm start`。浏览器建议准备三个独立窗口/隐私窗口：淘宝宝、bilili（或微博博）、ads 后台。四站数据为 `npm run reset-demo` 的初始演示数据。

| 站点 | 地址 |
| --- | --- |
| 淘宝宝 | <http://127.0.0.1:3001/> |
| bilili | <http://127.0.0.1:3002/> |
| 微博博 | <http://127.0.0.1:3003/> |
| 知投广告平台后台 | <http://127.0.0.1:3000/admin/login> |

## 0. 关键账号

- 跨站读者：`xiaolin@zhitou.test` / `demo123`（在淘宝宝、bilili、微博博分别登录，同一邮箱映射同一 uid；个性化默认开启）
- 空白读者：`xiaobai@zhitou.test` / `demo123`（没有商品兴趣，便于对比兜底）
- 淘宝宝商家：`merchant@taobaobao.test` / `demo123`（只在淘宝宝 `/merchant` 登录）
- ads 管理员：`admin@zhitou.test` / `admin123`
- ads 广告投放商：`advertiser@zhitou.test` / `demo123`
- ads 广告位提供者：`publisher_bilili@zhitou.test` / `publisher_weibobo@zhitou.test` / `demo123`

## 1. 跨站身份与商品兴趣（演示第 1 步）

1. 打开淘宝宝，右上角登录 `xiaolin@zhitou.test`。
2. 进入「云岚降噪耳机」详情页（`/products/tb_p_003`，科技数码）。页面加载后自动向同源 BFF 上报一次 `view`（幂等 `eventId`），页面显示「本次浏览已计入『科技数码』兴趣 +2」。
3. 以 `admin@zhitou.test` 登录 ads 后台 →「用户兴趣档案」→ 找到 `读者 #uid`：可见该用户的科技数码贡献（自动分 2.00、S=2.00、I=0.33），以及最近商品浏览事件。
4. 说明：同一账号在 `ads.global_users` 只有一个 uid；淘宝以本地 `xiaolin` 用户映射到它；bilili/微博博登录同邮箱时也映射到同一 uid。

## 2. bilili 或微博博出现个性化商品广告（演示第 2 步）

1. 打开 bilili，用同一个 `xiaolin@zhitou.test` 登录（微博博同理）。
2. 进入一个**页面主题不是科技数码**的视频详情页，例如 `http://127.0.0.1:3002/video/bili_sports_1`。
3. 页面广告位加载后展示「云岚降噪耳机」商品广告；点右上角 ⋯ →「为什么看到这条广告」，理由应包含「你近期在淘宝宝浏览过『科技数码』类商品…」，且响应 `personalized:true`。页面主题没有参与个性化得分（页面是运动户外，广告是科技数码）。
4. 对比实验：用无痕窗口或 `xiaobai@zhitou.test` 登录，访问同一运动视频页：广告只按当前页面主题 sports 匹配，不出现商品兴趣理由，`personalized:false`。

## 3. 点击归因与双计费账本（演示第 3 步）

1. 在该广告上点击任意一条素材标题/按钮。浏览器调用媒体站同源 `/api/ads/clicks`（HTML 链接目标仍是 `/api/ads/click/:deliveryToken`；直接访问该同源路径会由媒体 BFF 返回 302），BFF 调 ads 的 `POST /api/ads/clicks` 后 302 回到淘宝宝「云岚降噪耳机」详情页。
2. 后台 →「数据报表」：今天的该媒体会员行应出现 **1 次有效曝光、1 次有效点击**；报表显示曝光扣费 2 分、点击扣费 20 分、总花费 22 分；按 70% 媒体分成应为 `floor(22×70%)=15` 分。
3. 后台 → 运营 →「对账」/ `GET /api/admin/reconcile`：`consistent:true`，`ledgerEntries=2`（一条 impression、一条 click），账本金额 2+20=22，已花费=22，预占=0（点击已结清）。
4. 重复点击同一条广告：不再扣费，返回原落地地址；在点击前未确认曝光则返回 `409 NOT_IMPRESSED`。

## 4. 管理员人工调整兴趣并立即影响排序（演示第 5 步）

1. 后台 →「用户兴趣档案」→ 选中该读者（`读者 #3` 或对应 uid）→ 在「旅行摄影」主题填写人工调整量 `20`，原因“人工提升旅行”，点「设置调整」。
2. 在下方的管理员操作审计中出现 `SET_MANUAL_WEIGHT`，`before=0 → after=20`、操作人、时间、原因；该主题 `S=20`，`I=20/(4+22)=0.77`。
3. 重新打开 bilili 的运动视频页（或后台「投放实验室」选择同一用户/广告位/内容）：个性化模式下广告变为旅行摄影类商品（如「行旅轻量登机箱」），理由显示旅行摄影兴趣。
4. 回到兴趣档案→「重置人工调整」：旅行摄影回到 0，下一次决策回到科技数码商品（仍有科技兴趣 0.33）。
5. 「清除该用户历史」：`consent_version` +1，商品浏览事件和兴趣贡献被删除，广告回到非个性化页面主题兜底；持旧 consentVersion 的 `POST /api/product-events` 返回 `409 STALE_CONSENT_VERSION`。曝光/点击账本不删除。

## 5. 商家新增商品 → 推广 → 管理员审核 → 媒体露出（演示第 6 步）

1. 打开淘宝宝 `/merchant`，用 `merchant@taobaobao.test` 登录（LoginPage 中也会列出该商家演示账号）。商家后台 →「新增商品」：填名称、分类、文化主题、价格、简介 →「保存并同步」；列表显示「已同步」。
2. 在该商品行点「推广此商品」：表单自动填入计划名、起止日期、预算、每日频次、优先级和全部广告位素材；可调整标题/正文/CTA/图片。点「创建并提交审核」→ 计划列表状态「待审核」。
3. 在 ads 后台用 `admin@zhitou.test` →「审核队列」审核该计划（通过并上线）。未通过前广告平台不会把它纳入决策。
4. 用无痕窗口（未登录或 `xiaobai`）打开 bilili 对应文化主题视频页（如 `/video/bili_culture_1`）：新的商品广告出现（优先级 1，页面主题文化）。
5. 用 `advertiser@zhitou.test` 登录 ads 后台「计划与素材」：能看到同一批淘宝宝商品广告；`publisher_bilili` 只能看 bilili 广告位/报表，`publisher_weibobo` 只能看微博博；管理员看全局。

## 6. 降级与独立进程（可选）

- 停止 ads：刷新 bilili 正文/淘宝宝商品页仍可看；广告位显示站内推荐或降级提示，不扣费。
- 停止 bilili：淘宝宝、微博博、ads 后台仍正常。
- 四个端口只监听 `127.0.0.1:3000–3003`；每个站点有独立 SQLite 和独立前端 dist。

## 7. 自动化浏览器验收

`npm run test:e2e` 等价于以上第 1–5 步的浏览器自动化（真实 Chrome headless，内存 SQLite、临时端口），共 9 步；截图在 `results/screenshots/e2e-*.png`。
