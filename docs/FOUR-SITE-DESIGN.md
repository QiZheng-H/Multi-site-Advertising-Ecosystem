# 知投 · 四站广告生态设计（摘要）

> 本文件为历史设计入口；**完整最终开发依据与验收标准已统一到 [DEVELOPMENT.md](DEVELOPMENT.md)**，本文不再保留旧的三内容媒体 + 阅读兴趣方案。

## 目标

四个相互独立的站点：知投广告平台 `ads`（3000）、电商会员站淘宝宝（3001）、视频媒体站 bilili（3002）、图文媒体站微博博（3003）。四个独立 Node 进程、四个独立 SQLite、四套独立前端构建产物。

## 数据与边界

- 本地库：`data/taobaobao.sqlite`（商品、本地账号/会话、同步状态）、`data/bilili.sqlite`、`data/weibobo.sqlite`（本地账号/会话、视频/图文本地内容）。
- 权威库：`data/ads.sqlite`（会员、全局 uid/身份映射、商品快照与浏览事件、商品兴趣、广告计划/素材/审核、广告位、决策、两类预占、双计费账本、后台账号与审计）。
- 不允许跨库 JOIN/外键/事务；跨站只走带服务器端站点密钥的 API。浏览器只调用本站同源 BFF。
- 会员：`taobaobao`（ecommerce）、`bilili`、`weibobo`（media）；`advertiser` 绑定淘宝宝，`publisher` 绑定一个媒体会员，`admin` 全局。
- 淘宝宝另有本地三类账号：用户、电商商家、电商管理员；后两者是本地角色，管理账号与商品治理，不绑定跨站广告身份。详见 [SHOP-ADMIN.md](SHOP-ADMIN.md)。

## 产品与计费

- 广告计划必须绑定一个 active 商品；主题与落地页由服务端从 `product_ref` 推导；审核状态机。
- 兴趣只来自淘宝宝商品浏览；30 天窗口、7 天半衰期、阈值 0.10，人工调整有审计。
- 个性化：`55×I_topic + 25×I_商品类型 + 10×近期同类型浏览 + 10×priority`；同类型（`product_ref.category`，如锅具）优先，不再单独奖励同商品；非个性化仅页面主题兜底。
- 有效曝光 2 分 + 首次有效点击 20 分，两次预占（待曝光预占/已曝光待点击预占）严格满足预算上限；每 `delivery_id` 每 kind 至多一条账本；媒体分成按媒体会员 + 北京自然日 `floor(花费×70%)`。

详细接口、数据库、种子与验收清单见 [DEVELOPMENT.md](DEVELOPMENT.md)、[API.md](API.md)、[ARCHITECTURE.md](ARCHITECTURE.md)。
