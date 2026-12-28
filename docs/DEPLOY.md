# 四站上线手册（systemd + Nginx + HTTPS）

本手册面向一台 Ubuntu 24.04（2 核 2G 足够课程演示）服务器。四个 Node 服务都在 `127.0.0.1` 监听，由 Nginx 按域名反代并终结 HTTPS。**开发期间不要连接或修改线上服务器；以下命令只在部署时执行。**

## 0. 拓扑与域名

| 站点 | 建议域名 | 端口 | 数据库 | systemd | 入口 |
| --- | --- | ---: | --- | --- | --- |
| ads | `ads.huangqizheng.space` | 3000 | `/var/lib/zhitou/ads.sqlite` | `zhitou-ads` | `apps/ads/server/index.js` |
| 淘宝宝 | `taobaobao.huangqizheng.space` | 3001 | `/var/lib/zhitou/taobaobao.sqlite` | `zhitou-taobaobao` | `apps/taobaobao/server/index.js` |
| bilili | `bilili.huangqizheng.space` | 3002 | `/var/lib/zhitou/bilili.sqlite` | `zhitou-bilili` | `apps/bilili/server/index.js` |
| 微博博 | `weibobo.huangqizheng.space` | 3003 | `/var/lib/zhitou/weibobo.sqlite` | `zhitou-weibobo` | `apps/weibobo/server/index.js` |

域名、证书 SAN、`*_PUBLIC_BASE_URL`、`VITE_*_ORIGIN` 必须一起改；生产不能只改其中一处。

## 1. 服务器准备

```bash
# Node.js >= 24；确认 node -v
# 建运行用户与目录
sudo useradd --system --home /opt/zhitou --shell /usr/sbin/nologin zhitou
sudo mkdir -p /opt/zhitou /var/lib/zhitou /etc/zhitou /var/log/nginx
sudo chown -R zhitou:zhitou /opt/zhitou /var/lib/zhitou
```

1. 将仓库代码部署到 `/opt/zhitou`（`git archive` 或 `rsync --exclude .env --exclude data`）；不要提交 `.env`、私钥和 `data/*.sqlite`。
2. 安装依赖并构建四套前端：

```bash
cd /opt/zhitou
npm install
npm --prefix web install
cp .env.example .env     # 仅本地；服务器用 /etc/zhitou/zhitou.env
sudo cp deploy/zhitou.env.example /etc/zhitou/zhitou.env
sudo chown root:zhitou /etc/zhitou/zhitou.env
sudo chmod 640 /etc/zhitou/zhitou.env
```

3. 编辑 `/etc/zhitou/zhitou.env`：至少替换
   - `TAOBAOBAO_SITE_KEY`、`BILILI_SITE_KEY`、`WEIBOBO_SITE_KEY`（各 32 字节以上随机十六进制，`openssl rand -hex 32`）；
   - `EMAIL_HASH_SECRET`（改后既有 email_hash 失效，需要重置演示库）；
   - `ADS_REVIEW_CALLBACK_SECRET`（ads 审核回调淘宝宝的内部接口密钥，ads 与淘宝宝两个进程必须使用同一个随机值，至少 32 字节）；
   - 四个域名 `ADS_PUBLIC_BASE_URL`、`TAOBAOBAO_PUBLIC_BASE_URL`、`BILILI_PUBLIC_BASE_URL`、`WEIBOBO_PUBLIC_BASE_URL`、`ADS_BASE_URL`、`VITE_*_ORIGIN`；
   - `HOST=127.0.0.1`，四个端口与数据库路径保持 3000–3003 / `/var/lib/zhitou/*.sqlite`。

4. 以环境文件构建四套前端（Vite 读取 `VITE_*_ORIGIN`）：

```bash
set -a; . /etc/zhitou/zhitou.env; set +a
npm run build
```

5. 首次初始化四个数据库（此时先不要启动服务）：

```bash
cd /opt/zhitou
sudo -u zhitou node --env-file=/etc/zhitou/zhitou.env scripts/reset-demo.mjs
```

6. 安装并启动 systemd（4 个独立 unit）：

```bash
sudo cp deploy/systemd/zhitou-*.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now zhitou-ads zhitou-taobaobao zhitou-bilili zhitou-weibobo
systemctl status zhitou-ads zhitou-taobaobao zhitou-bilili zhitou-weibobo
```

7. 安装 Nginx 配置：

```bash
# 首次证书签发的 HTTP 引导
sudo cp deploy/nginx/zhitou-http.conf /etc/nginx/sites-available/zhitou.conf
sudo ln -sf /etc/nginx/sites-available/zhitou.conf /etc/nginx/sites-enabled/zhitou.conf
sudo nginx -t && sudo systemctl reload nginx

# 证书（SAN 包含四个域名）
sudo certbot certonly --nginx --cert-name zhitou \
  -d ads.huangqizheng.space -d taobaobao.huangqizheng.space \
  -d bilili.huangqizheng.space -d weibobo.huangqizheng.space

# 换成正式 HTTPS 配置
sudo cp deploy/nginx/zhitou.conf /etc/nginx/sites-available/zhitou.conf
sudo nginx -t && sudo systemctl reload nginx
```

## 2. 升级与重新构建

```bash
cd /opt/zhitou
git pull                               # 或解压新版本
npm install && npm --prefix web install
set -a; . /etc/zhitou/zhitou.env; set +a
npm run build
sudo systemctl restart zhitou-ads zhitou-taobaobao zhitou-bilili zhitou-weibobo
```

发布前先备份四个 SQLite：

```bash
sudo systemctl stop zhitou-ads zhitou-taobaobao zhitou-bilili zhitou-weibobo
sudo cp -a /var/lib/zhitou /var/lib/zhitou.backup.$(date +%F-%H%M)
sudo systemctl start zhitou-ads zhitou-taobaobao zhitou-bilili zhitou-weibobo
```

**数据库迁移说明**：v2 schema 迁移 `ads_002_four_site_ecosystem` 会删除旧的 `sites/advertiser_orgs/behavior_events/favorites/...` 与旧 `content_ref` 结构（不迁移旧数据）；`data/shiyue.sqlite`、`data/zhoubao.sqlite`、`data/shengyu.sqlite` 不再使用。旧方向线上库不要原地升级；按课程要求直接用新四库与种子。如需保留旧数据请自行先备份。

`ads_003_product_type_interest` 是只增列的迁移：为 `product_view_events` / `interest_contributions` 增加 `category` 并用 `product_ref.category` 回填旧行，重启 ads 时自动执行。它把规则版本升到 `product-interest-v2`；要获得新增的 3 件同类型锅具演示商品与 3 个广告计划，请停止服务后执行 `npm run reset-demo`（会清空四个演示库）。

**电商统一送审升级（2026-12-28）**：重启后自动执行 `ads_004_ecommerce_campaign_submission`（`campaigns.source_ref`、`review_revision`、`campaign_review_callbacks`）和 `commerce_003_merchant_campaigns`（淘宝宝广告单与平台快照）。已有淘宝宝库若本地广告单为空，会按种子回填 30 条与平台种子计划对应的广告单；不需要 `reset-demo`，也不会丢账号、商品或历史计划。上线前务必给 `ADS_REVIEW_CALLBACK_SECRET` 配置同一个新随机值，然后重启 ads 与淘宝宝；否则 ads 无法回调，列表稍后仍可刷新平台快照但状态不会实时同步。

## 3. 环境变量摘要

| 变量 | 说明 |
| --- | --- |
| `TAOBAOBAO_SITE_KEY` / `BILILI_SITE_KEY` / `WEIBOBO_SITE_KEY` | 服务器端站点密钥（`X-Site-Key`），不进浏览器、不进 git、不进日志 |
| `EMAIL_HASH_SECRET` | 全局用户邮箱 HMAC secret |
| `ADS_REVIEW_CALLBACK_SECRET` | ads → 淘宝宝审核回调的内部共享密钥（`X-Review-Callback-Key`）；不进入浏览器 |
| `ADS_PORT` / `TAOBAOBAO_PORT` / `BILILI_PORT` / `WEIBOBO_PORT` | 3000 / 3001 / 3002 / 3003 |
| `ADS_DATABASE_PATH` / ... | 四个独立 SQLite 路径 |
| `ADS_PUBLIC_BASE_URL` / `TAOBAOBAO_PUBLIC_BASE_URL` / ... | 站点对外域名（商品落地 URL 由 `members.base_url` + detailPath 生成） |
| `ADS_BASE_URL` | 会员站 BFF 调 ads 的服务器地址（生产 HTTPS） |
| `VITE_ADS_ORIGIN` / `VITE_TAOBAOBAO_ORIGIN` / `VITE_BILILI_ORIGIN` / `VITE_WEIBOBO_ORIGIN` | 构建期公开 origin，用于跨站链接与后台入口 |
| `IMPRESSION_PRICE_CENTS` / `CLICK_PRICE_CENTS` | 2 / 20 分 |
| `RESERVATION_SECONDS` / `CLICK_ATTRIBUTION_SECONDS` | 120 / 1800 秒 |
| `INTEREST_WINDOW_DAYS` / `INTEREST_HALF_LIFE_DAYS` / `INTEREST_THRESHOLD` | 30 / 7 / 0.10 |
| `RECENT_INTEREST_HOURS` / `PRODUCT_VIEW_WEIGHT` / `MEDIA_SHARE_RATE` | 24 / 2 / 70 |
| `RELEASE_INTERVAL_MS` / `CONTENT_SYNC_INTERVAL_MS` / `ADS_REQUEST_TIMEOUT_MS` | 5000 / 30000 / 3000 ms |
| `ADS_REVIEW_CALLBACK_INTERVAL_MS` / `ADS_REVIEW_CALLBACK_TIMEOUT_MS` / `ADS_REVIEW_CALLBACK_RETRY_MS` | 审核回调重试周期 / 单次超时 / 重试退避基数（默认 5000 / 2000 / 5000 ms） |
| `HOST` | 必须 `127.0.0.1`（代码默认也是） |

`deploy/zhitou.env.example` 提供生产模板；`.env.example` 提供本地模板。**不要把任何真实密钥写进示例或仓库**。

## 4. 自检

```bash
curl -s http://127.0.0.1:3000/api/meta | head -c 400
sudo ss -ltnp | grep -E ':(3000|3001|3002|3003)\b'     # 只应看到 127.0.0.1
curl -sI https://ads.huangqizheng.space/admin/login | head -1
# 用 admin@zhitou.test 登录后台，访问 /admin 各页；再按 docs/DEMO.md 走 6 步演示
```

## 5. 常见问题

- **站点 403 `MEMBER_DISABLED`**：在 ads 后台「会员与广告位」中该会员被停用，重新启用即可；种子默认全部 active。
- **商品详情落地域名不对**：检查 `TAOBAOBAO_PUBLIC_BASE_URL` 与 ads 库 `members.base_url`；启动时 `syncBaseUrls` 会用 env 更新会员地址，但仍需重启 ads。
- **CORS/跨站脚本错误**：检查四份前端是否用同一份 `.env` 构建，`VITE_*_ORIGIN` 是否与 Nginx 域名一致。
- **广告不显示**：检查预算（≥22 分）、投放时段、审核状态、频次、会员状态、商品状态，以及是否被“不感兴趣”屏蔽 7 天；后台投放实验室可只读预览每个候选的拦截原因。
- **账本不一致**：`GET /api/admin/reconcile` 的 `issues` 会列出具体 campaign；确认没有手工改表；恢复用 `npm run reset-demo`（先停服务）。
