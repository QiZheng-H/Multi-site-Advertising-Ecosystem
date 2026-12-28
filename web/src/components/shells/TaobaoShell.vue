<script setup lang="ts">
import { ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { ContentSite } from '../../lib/format';
import { SITE_CONFIG, TOPIC_LABELS, TOPIC_ORDER, adsUrl, siteHomeUrl } from '../../lib/siteConfig';
import AccountMenu from '../AccountMenu.vue';
import ConsentStrip from '../ConsentStrip.vue';

defineProps<{ site: ContentSite }>();
const emit = defineEmits<{ (event: 'open-preferences'): void }>();

const route = useRoute();
const router = useRouter();
const searchText = ref(typeof route.query.q === 'string' ? route.query.q : '');
const hotWords = ['降噪耳机', '机械键盘', '登机箱', '手账'];

watch(
  () => route.query.q,
  (value) => {
    searchText.value = typeof value === 'string' ? value : '';
  },
);

function submitSearch(): void {
  const term = searchText.value.trim();
  void router.push({ path: '/', query: term ? { q: term } : {} });
}

function isTopicActive(topicId: string): boolean {
  return route.path === `/topic/${topicId}`;
}

function topicRoute(topicId: string): string {
  return SITE_CONFIG.taobaobao.topicRoute(topicId);
}
</script>

<template>
  <div class="tb-shell theme-taobaobao">
    <div class="tb-utility">
      <div class="tb-container tb-utility-inner">
        <div class="tb-utility-left">
          <RouterLink to="/" class="is-current">淘宝宝首页</RouterLink>
          <RouterLink to="/merchant">商家中心</RouterLink>
          <RouterLink to="/admin">商城管理</RouterLink>
          <RouterLink to="/">精选好物</RouterLink>
        </div>
        <div class="tb-utility-right">
          <span>课程演示商城 · 本地模拟数据</span>
          <a :href="adsUrl('/admin/login')">平台审核后台</a>
        </div>
      </div>
    </div>

    <header class="tb-header">
      <div class="tb-container tb-header-main">
        <RouterLink to="/" class="tb-brand" aria-label="淘宝宝首页">
          <span class="tb-logo-mark" aria-hidden="true">淘</span>
          <span class="tb-brand-copy">
            <strong>淘宝宝</strong>
            <small>淘你喜欢 · 发现好物</small>
          </span>
        </RouterLink>

        <div class="tb-search-wrap">
          <form class="tb-search" role="search" @submit.prevent="submitSearch">
            <span class="tb-search-scope">宝贝</span>
            <span class="tb-search-divider" aria-hidden="true" />
            <input
              v-model="searchText"
              type="search"
              placeholder="搜索商品名称、分类或主题"
              aria-label="搜索商品"
            />
            <svg class="tb-search-camera" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M4 8.5h3l1.4-2h7.2L17 8.5h3v9H4z" />
              <circle cx="12" cy="13" r="3.2" />
            </svg>
            <button type="submit" class="tb-search-btn">
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <circle cx="10.5" cy="10.5" r="6.5" />
                <path d="m16 16 5 5" />
              </svg>
              搜索
            </button>
          </form>
          <div class="tb-hotwords">
            <span>热搜</span>
            <RouterLink
              v-for="word in hotWords"
              :key="word"
              :to="{ path: '/', query: { q: word } }"
            >
              {{ word }}
            </RouterLink>
          </div>
        </div>

        <div class="tb-header-ops">
          <RouterLink to="/merchant" class="tb-merchant-link">
            <span class="tb-merchant-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24">
                <path d="M4 10h16l-1-5H5zM5 10v9h14v-9M9 19v-5h6v5" />
              </svg>
            </span>
            <span>
              <strong>商家后台</strong>
              <small>商品与推广</small>
            </span>
          </RouterLink>
          <AccountMenu :site="'taobaobao'" @open-preferences="emit('open-preferences')" />
        </div>
      </div>

      <nav class="tb-nav" aria-label="商品主题">
        <div class="tb-container tb-nav-inner">
          <RouterLink
            to="/"
            class="tb-nav-link"
            :class="{ 'is-active': route.path === '/' && !route.query.q }"
          >
            首页
          </RouterLink>
          <RouterLink
            v-for="id in TOPIC_ORDER"
            :key="id"
            :to="topicRoute(id)"
            class="tb-nav-link"
            :class="{ 'is-active': isTopicActive(id) }"
          >
            {{ TOPIC_LABELS[id] }}
          </RouterLink>
          <RouterLink to="/topic/tech" class="tb-nav-promo">
            <span class="tb-nav-promo-dot" aria-hidden="true" />
            数码好物周
          </RouterLink>
        </div>
      </nav>
    </header>

    <ConsentStrip :site="'taobaobao'" @open-preferences="emit('open-preferences')" />

    <main class="tb-main">
      <slot />
    </main>

    <footer class="tb-footer">
      <div class="tb-container tb-promises">
        <div class="tb-promise">
          <span class="tb-promise-icon">逛</span>
          <span><strong>好物随心逛</strong><small>按主题发现心仪商品</small></span>
        </div>
        <div class="tb-promise">
          <span class="tb-promise-icon">明</span>
          <span><strong>推广有标识</strong><small>广告与自然内容清晰区分</small></span>
        </div>
        <div class="tb-promise">
          <span class="tb-promise-icon">控</span>
          <span><strong>兴趣可管理</strong><small>随时关闭跨站个性化</small></span>
        </div>
        <div class="tb-promise">
          <span class="tb-promise-icon">真</span>
          <span><strong>本地演示数据</strong><small>课程实验，不产生真实交易</small></span>
        </div>
      </div>
      <div class="tb-container tb-footer-main">
        <div class="tb-footer-brand">
          <RouterLink to="/" class="tb-footer-logo">
            <span class="tb-logo-mark" aria-hidden="true">淘</span>
            <strong>淘宝宝</strong>
          </RouterLink>
          <p>把喜欢的商品，带进生活。浏览商品、留下真实兴趣，让下一站的推荐更懂所需。</p>
        </div>
        <div>
          <h4>逛淘宝宝</h4>
          <RouterLink to="/">全部商品</RouterLink>
          <RouterLink to="/topic/tech">科技数码</RouterLink>
          <RouterLink to="/topic/travel">旅行摄影</RouterLink>
          <RouterLink to="/topic/food">生活美食</RouterLink>
        </div>
        <div>
          <h4>四站广告生态</h4>
          <a :href="siteHomeUrl('bilili')">bilili · 视频</a>
          <a :href="siteHomeUrl('weibobo')">微博博 · 图文</a>
          <RouterLink to="/">淘宝宝 · 电商</RouterLink>
          <a :href="adsUrl('/admin')">知投广告平台</a>
        </div>
        <div>
          <h4>商家与规则</h4>
          <RouterLink to="/merchant">商家后台</RouterLink>
          <RouterLink to="/admin">商城管理后台</RouterLink>
          <a :href="adsUrl('/admin/login')">平台审核 / 广告位管理</a>
          <RouterLink to="/">精选好物</RouterLink>
        </div>
      </div>
      <div class="tb-container tb-footer-bottom">
        <span>© 2026 淘宝宝 · 知投四站广告生态课程实验</span>
        <span>页面风格参考淘宝，非官方站点</span>
      </div>
    </footer>
  </div>
</template>

<style scoped>
.tb-shell {
  display: flex;
  flex-direction: column;
  min-height: 100vh;
  background: var(--bg);
  color: var(--ink);
  font-family: var(--font-sans);
}

.tb-container {
  width: min(1240px, calc(100% - 40px));
  margin-inline: auto;
}

.tb-main {
  flex: 1;
}

.tb-utility {
  height: 32px;
  border-bottom: 1px solid #eeeeee;
  background: #f5f5f5;
  color: #6c6c6c;
  font-size: 12px;
}

.tb-utility-inner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: 32px;
}

.tb-utility-left,
.tb-utility-right {
  display: flex;
  align-items: center;
  gap: 18px;
  white-space: nowrap;
}

.tb-utility a:hover,
.tb-utility .is-current {
  color: var(--accent);
}

.tb-utility .is-current {
  font-weight: 700;
}

.tb-header {
  position: sticky;
  top: 0;
  z-index: 50;
  background: rgba(255, 255, 255, 0.98);
  box-shadow: 0 2px 14px rgba(0, 0, 0, 0.035);
  backdrop-filter: blur(12px);
}

.tb-header-main {
  display: grid;
  grid-template-columns: 190px minmax(0, 1fr) 260px;
  align-items: center;
  gap: 26px;
  padding: 14px 0 8px;
}

.tb-brand {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.tb-logo-mark {
  display: grid;
  flex: 0 0 auto;
  place-items: center;
  width: 44px;
  height: 44px;
  border-radius: 13px;
  background: linear-gradient(135deg, #ff7d1a 0%, #ff5000 65%, #f04400 100%);
  box-shadow: 0 8px 16px -8px rgba(255, 80, 0, 0.7);
  color: #ffffff;
  font-size: 24px;
  font-weight: 900;
  line-height: 1;
}

.tb-brand-copy {
  display: flex;
  flex-direction: column;
  min-width: 0;
  line-height: 1.15;
}

.tb-brand-copy strong {
  color: var(--accent);
  font-size: 25px;
  font-weight: 900;
  letter-spacing: 0.06em;
}

.tb-brand-copy small {
  margin-top: 4px;
  color: #999999;
  font-size: 10px;
  letter-spacing: 0.04em;
  white-space: nowrap;
}

.tb-search-wrap {
  min-width: 0;
}

.tb-search {
  display: flex;
  align-items: center;
  height: 42px;
  overflow: hidden;
  border: 2px solid var(--accent);
  border-radius: 9px;
  background: #ffffff;
  transition: box-shadow 0.2s;
}

.tb-search:focus-within {
  box-shadow: 0 0 0 3px rgba(255, 80, 0, 0.1);
}

.tb-search-scope {
  padding: 0 13px 0 14px;
  color: var(--accent);
  font-size: 13px;
  font-weight: 700;
  white-space: nowrap;
}

.tb-search-divider {
  width: 1px;
  height: 18px;
  background: #e5e5e5;
}

.tb-search input {
  flex: 1;
  min-width: 0;
  height: 38px;
  padding: 0 8px 0 13px;
  border: 0;
  outline: 0;
  background: transparent;
  color: #333333;
  font-size: 14px;
}

.tb-search input::-webkit-search-cancel-button {
  opacity: 0.45;
}

.tb-search input::placeholder {
  color: #aaaaaa;
}

.tb-search-camera {
  flex: 0 0 auto;
  width: 20px;
  height: 20px;
  margin: 0 7px 0 2px;
  fill: none;
  stroke: #c0c0c0;
  stroke-width: 1.6;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.tb-search-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 34px;
  margin: 0 2px;
  padding: 0 17px;
  border: 0;
  border-radius: 6px;
  background: linear-gradient(135deg, #ff8000, #ff5000);
  color: #ffffff;
  font-size: 14px;
  font-weight: 700;
  white-space: nowrap;
}

.tb-search-btn:hover {
  background: linear-gradient(135deg, #ff6500, #ed4500);
}

.tb-search-btn svg {
  width: 16px;
  height: 16px;
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
}

.tb-hotwords {
  display: flex;
  align-items: center;
  gap: 13px;
  min-height: 20px;
  margin-top: 4px;
  color: #aaaaaa;
  font-size: 11px;
  line-height: 1.5;
  white-space: nowrap;
  overflow: hidden;
}

.tb-hotwords span {
  color: var(--accent);
  font-weight: 700;
}

.tb-hotwords a:hover {
  color: var(--accent);
}

.tb-header-ops {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 15px;
  min-width: 0;
}

.tb-merchant-link {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  flex: 0 0 auto;
}

.tb-merchant-link:hover strong {
  color: var(--accent);
}

.tb-merchant-link > span:last-child {
  display: flex;
  flex-direction: column;
  line-height: 1.35;
}

.tb-merchant-link strong {
  color: #444444;
  font-size: 12px;
  transition: color 0.2s;
}

.tb-merchant-link small {
  color: #aaaaaa;
  font-size: 10px;
}

.tb-merchant-icon {
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  border: 1px solid #ffe0cc;
  border-radius: 8px;
  background: #fff6ef;
}

.tb-merchant-icon svg {
  width: 17px;
  height: 17px;
  fill: none;
  stroke: #ff6a13;
  stroke-width: 1.7;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.tb-header-ops :deep(.account-login) {
  min-height: 35px;
  padding: 0 18px;
  border: 1px solid var(--accent);
  border-radius: 7px;
  background: #ffffff;
  box-shadow: none;
  color: var(--accent);
  font-size: 13px;
  font-weight: 600;
}

.tb-header-ops :deep(.account-login:hover) {
  background: var(--accent);
  color: #ffffff;
  transform: none;
}

.tb-header-ops :deep(.account-trigger) {
  min-height: 35px;
  padding: 3px 9px 3px 4px;
  border-color: #eeeeee;
  border-radius: 7px;
  background: #ffffff;
}

.tb-header-ops :deep(.account-trigger:hover) {
  border-color: var(--accent);
}

.tb-header-ops :deep(.account-avatar) {
  width: 27px;
  height: 27px;
  border-radius: 6px;
  background: linear-gradient(135deg, #ff8f2d, #ff5000);
  font-family: var(--font-sans);
  font-size: 12px;
}

.tb-header-ops :deep(.account-name) {
  font-size: 12px;
  font-weight: 600;
}

.tb-nav {
  border-top: 1px solid #f4f4f4;
  background: #ffffff;
}

.tb-nav-inner {
  display: flex;
  align-items: center;
  height: 42px;
  overflow-x: auto;
  scrollbar-width: none;
}

.tb-nav-inner::-webkit-scrollbar {
  display: none;
}

.tb-nav-link {
  position: relative;
  display: inline-flex;
  align-items: center;
  flex: 0 0 auto;
  height: 42px;
  padding: 0 15px;
  color: #444444;
  font-size: 13px;
  white-space: nowrap;
}

.tb-nav-link:hover,
.tb-nav-link.is-active {
  color: var(--accent);
}

.tb-nav-link.is-active {
  font-weight: 700;
}

.tb-nav-link.is-active::after {
  content: "";
  position: absolute;
  right: 15px;
  bottom: 0;
  left: 15px;
  height: 3px;
  border-radius: 3px 3px 0 0;
  background: var(--accent);
}

.tb-nav-promo {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex: 0 0 auto;
  margin-left: auto;
  padding: 5px 11px;
  border-radius: 999px;
  background: #fff4eb;
  color: #e65300;
  font-size: 11px;
  font-weight: 700;
  white-space: nowrap;
}

.tb-nav-promo-dot {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--accent);
  box-shadow: 0 0 0 3px rgba(255, 80, 0, 0.12);
}

.tb-footer {
  margin-top: 58px;
  border-top: 1px solid #e8e8e8;
  background: #ffffff;
  color: #666666;
}

.tb-promises {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 18px;
  padding: 24px 0;
  border-bottom: 1px solid #f2f2f2;
}

.tb-promise {
  display: flex;
  align-items: center;
  gap: 10px;
}

.tb-promise-icon {
  display: grid;
  flex: 0 0 auto;
  place-items: center;
  width: 36px;
  height: 36px;
  border: 1px solid #ffd9bf;
  border-radius: 50%;
  background: #fff7f1;
  color: var(--accent);
  font-size: 14px;
  font-weight: 800;
}

.tb-promise > span:last-child {
  display: flex;
  flex-direction: column;
  line-height: 1.4;
}

.tb-promise strong {
  color: #333333;
  font-size: 13px;
}

.tb-promise small {
  color: #999999;
  font-size: 11px;
}

.tb-footer-main {
  display: grid;
  grid-template-columns: 1.45fr 0.7fr 0.85fr 0.85fr;
  gap: 34px;
  padding: 30px 0 34px;
}

.tb-footer-brand p {
  max-width: 330px;
  margin-top: 12px;
  color: #888888;
  font-size: 12px;
  line-height: 1.8;
}

.tb-footer-logo {
  display: inline-flex;
  align-items: center;
  gap: 9px;
}

.tb-footer-logo .tb-logo-mark {
  width: 32px;
  height: 32px;
  border-radius: 9px;
  font-size: 18px;
}

.tb-footer-logo strong {
  color: var(--accent);
  font-size: 20px;
  font-weight: 900;
}

.tb-footer-main h4 {
  margin-bottom: 11px;
  color: #333333;
  font-size: 13px;
  font-weight: 700;
}

.tb-footer-main > div:not(.tb-footer-brand) a {
  display: block;
  margin: 8px 0;
  color: #777777;
  font-size: 12px;
}

.tb-footer-main a:hover {
  color: var(--accent);
}

.tb-footer-bottom {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  padding: 15px 0 26px;
  border-top: 1px solid #f2f2f2;
  color: #aaaaaa;
  font-size: 11px;
}

@media (max-width: 1080px) {
  .tb-header-main {
    grid-template-columns: 170px minmax(0, 1fr) auto;
    gap: 16px;
  }

  .tb-merchant-link small {
    display: none;
  }

  .tb-hotwords {
    gap: 9px;
  }
}

@media (max-width: 820px) {
  .tb-utility {
    display: none;
  }

  .tb-header-main {
    grid-template-columns: minmax(0, 1fr) auto;
    padding: 11px 0 8px;
    gap: 8px 14px;
  }

  .tb-search-wrap {
    grid-column: 1 / -1;
    grid-row: 2;
  }

  .tb-hotwords {
    display: none;
  }

  .tb-merchant-link {
    display: none;
  }

  .tb-brand-copy small {
    display: none;
  }

  .tb-brand-copy strong {
    font-size: 22px;
  }

  .tb-container {
    width: calc(100% - 28px);
  }

  .tb-promises {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .tb-footer-main {
    grid-template-columns: 1fr 1fr;
  }

  .tb-footer-bottom {
    flex-direction: column;
  }
}

@media (max-width: 520px) {
  .tb-logo-mark {
    width: 38px;
    height: 38px;
    border-radius: 11px;
    font-size: 21px;
  }

  .tb-brand-copy strong {
    font-size: 20px;
  }

  .tb-search-scope {
    padding-inline: 10px;
  }

  .tb-search-camera {
    display: none;
  }

  .tb-search-btn {
    padding-inline: 12px;
    font-size: 13px;
  }

  .tb-search-btn svg {
    display: none;
  }

  .tb-nav-link {
    padding-inline: 12px;
  }

  .tb-nav-link.is-active::after {
    right: 12px;
    left: 12px;
  }

  .tb-nav-promo {
    display: none;
  }

  .tb-footer-main {
    grid-template-columns: 1fr;
    gap: 22px;
  }
}
</style>
