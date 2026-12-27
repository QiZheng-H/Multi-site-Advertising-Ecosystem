# 四站广告生态验收与压测记录（v2）

- 执行日期：2026-12-27（Asia/Shanghai）
- 环境：Node.js v24.15.0，macOS arm64，本地 Chrome headless
- 被测版本：四站广告生态 v2（`docs/DEVELOPMENT.md` 定稿）
- 数据：所有自动化测试使用内存 SQLite / 临时端口，不触碰 `data/`

## 1. 自动化结果

| 命令 | 结果 |
| --- | --- |
| `npm test` | **33 / 33 通过**：推荐/兴趣纯函数 7、HTTP 集成 19、并发场景 7 |
| `npm run acceptance` | **7 / 7 项通过** |
| `npm run test:e2e` | **9 / 9 步通过**（真实 Chrome headless、1440×1000）；0 个页面脚本错误 |
| `npm run loadtest`（400 决策 / 并发 40） | **0 错误**，预算超支 0、重复账本 0、`reconcile.consistent=true` |

`npm run verify` 依次执行 test、acceptance、e2e、loadtest。

## 2. 测试覆盖

### 2.1 推荐/兴趣纯函数（7 项）

- 30 天窗口 + 7 天半衰期按实际 UTC 时间衰减；窗口外/未来贡献不入分
- `S_t=max(0, 自动分 + manualWeight)`，人工权重可正可负，`I=S/(4+ΣS)`
- `I≥0.10` 才进入个性化候选（用候选主题集合判断）
- `55I主题 + 25I商品类型 + 10近期同类型 + 10priority` 各分项正确；同商品不再单独加分
- 商品类型兴趣（`productCategoryInterestProfile`）与主题兴趣同一公式：浏览「锅具」累计同类型兴趣
- 非个性化兜底只看 `10×priority`；同分按当日曝光更少 → campaign id
- `profileWindowStart` 与 30 天窗口一致

### 2.2 HTTP 集成（19 项）

- 会员元数据：只有 `taobaobao`(ecommerce)、`bilili`、`weibobo`(media)，四个广告位，12 个商品种子
- 管理员会员管理：查看类型/关联账号、编辑展示信息、启停
- 同一邮箱三站同 uid=1；link 幂等；冲突 409；旧 `/api/events`、`/api/favorites/toggle` 404
- 商品 view → 科技数码贡献 → bilili 不同页面主题（sports）下仍 personalized=true 且商品为云岚降噪耳机
- 浏览 `一人食不粘锅` → 形成「锅具」类型兴趣 → 首屏推送同类型其他锅具「铸铁焖炖锅」，`咖啡器具` 仅同主题不同类型排后
- 访客/无兴趣用户 non-personalized，只按页面主题，无商品兴趣理由
- `eventId` 幂等、同用户/商品/业务日第二次 `counted:false`、事件冲突 409，数据库只有一条贡献
- 媒体阅读不涨兴趣分；`action` 只支持 `view`；请求体 topicId 不被信任
- 关闭个性化：新浏览 counted=false / PERSONALIZATION_OFF，广告只按页面主题；重新开启恢复；清除历史 consentVersion=2，旧事件 409
- 管理员兴趣档案：人工权重 +20（旅行）→ 下一次决策切换为旅行；重置回科技；清除历史清零且留 `interest_admin_log`
- 商家新增商品 → ads 快照 active → 同步状态；下架商品不能创建广告
- 商家创建计划 DRAFT → submit PENDING_REVIEW → preview 不可投 → admin APPROVE → preview 成为文化主题 winner；修改已通过计划自动重审；驳回必须填原因、驳回后重新提交恢复 PENDING_REVIEW
- 创建校验：缺 productId、外部 landingUrl、预算 <22、无效 slot、无关 topicId 均被拒绝；主题/落地页由商品推导
- 双计费：决策预占 2+20；未曝光先点击 409；曝光确认扣 2 保留点击预占；同源 302 首次点击扣 20；重复点击 0；两条账本；报表曝光/点击/花费/分成 15 分；reconcile 一致
- 未确认曝光过期释放；点击归因超期释放；晚到确认 409 / 晚到点击 410
- 角色权限：advertiser 仅淘宝宝报表、publisher 仅本媒体、admin 全局；越权 403
- 停用会员立即拒绝该媒体请求与淘宝宝商品同步；重新启用恢复
- ads 关闭：媒体正文仍 200，`/api/ads/decide` 返回 `filled:false,degraded:true,fallback`；商家仍能把商品保存到本地库，仅 `syncStatus=failed`

### 2.3 并发场景（7 项）

- 100 并发抢 22 分最后预算：仅 1 个计划预占成功，无超卖，reconcile 一致
- 同一 deliveryToken 100 并发确认曝光：仅 1 条曝光账本；100 并发首次点击：仅 1 条点击账本
- 同 requestId 20 并发决策返回同一个 deliveryToken，只 1 条投放
- 同 eventId 50 并发商品浏览：只 1 条事件、1 条贡献（2 分）
- 过期预占 30 并发确认：全部 409，无账本，预算归零
- 点击归因窗口到期释放，重复 releaseExpired 幂等，随后点击 410
- 预算 21 分计划不满足 2+20 预占，不参与投放

### 2.4 真实浏览器（9 步，scripts/e2e.mjs）

使用真实 Chrome headless、内存四库、临时端口，走完整演示：

1. 三站首页独立打开（淘宝宝商品、bilili 视频、微博博图文）
2. 同一邮箱 xiaolin 分别在三站登录
3. 打开云岚降噪耳机详情页 → 自动浏览上报 → 显示「科技数码」主题与「数码配件」同类型兴趣 +2
4. bilili 运动视频详情页 → 出现云岚降噪耳机广告 → 推荐理由含淘宝宝/科技数码/同类型，不含页面主题
5. 点击同源 `/api/ads/click/:token` → 302/跳转回淘宝宝同一商品详情
6. 管理员报表与对账：1+ 曝光、1+ 点击、曝光费 2、点击费 20、媒体分成 15、consistent
7. 兴趣档案可看到 `读者 #3` 的科技数码贡献与人工调整
8. 淘宝宝商家后台新增商品、同步、推广此商品并提交审核（待审核）
9. 管理员审核通过后，访客在 bilili 文化主题详情页看到新商品广告

截图：`results/screenshots/e2e-*.png`（8 张）。

### 2.5 压测（400 决策 / 并发 40，内存 SQLite）

| 指标 | 值 |
| --- | ---: |
| 决策请求 | 400 |
| 成功填充 | 212 |
| 有效曝光确认 | 120 |
| 有效点击 | 59 |
| 错误 | 0 |
| 账本条目 | 179（120 impression + 59 click） |
| 账本金额 | 1420 分（曝光 240 + 点击 1180） |
| 结束时点击预占 | 3060 分（等待归因窗口到期释放，对账已计入 reserved） |
| 已确认一致 | `reconcile.consistent=true` |

不变量：`noOvercommit=true`、`uniqueImpressionLedger=true`、`uniqueClickLedger=true`、`spentEqualsLedger=true`。原始汇总保存在 `results/loadtest-summary-four-site.json`（课程演示机自检，不代表生产容量）。

## 3. 结论

`docs/DEVELOPMENT.md` 的验收清单中，站点隔离、会员/角色、商品兴趣与推荐、双计费/预占/归因、后台兴趣档案、商品广告生命周期、种子与演示账号均已实现并由上述自动化与真实浏览器验收覆盖。`npm test` / `acceptance` / `test:e2e` / `loadtest` 均通过。
