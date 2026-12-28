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
  return SITE_CONFIG.bilili.topicRoute(topicId);
}
</script>

<template>
  <div class="bili-shell theme-bilili">
    <header class="bili-header">
      <div class="bili-container bili-header-main">
        <RouterLink to="/" class="bili-brand" aria-label="bilili 首页">
          <svg class="bili-tv" viewBox="0 0 36 28" aria-hidden="true">
            <path d="M9 7 5 2M27 7l4-5" />
            <rect x="4" y="7" width="28" height="19" rx="6" />
            <circle cx="13" cy="15.5" r="2" />
            <circle cx="23" cy="15.5" r="2" />
            <path d="M13.5 21h9" />
          </svg>
          <strong class="bili-wordmark">bilili</strong>
        </RouterLink>

        <nav class="bili-primary-nav" aria-label="视频频道">
          <RouterLink
            to="/"
            class="bili-nav-link"
            :class="{ 'is-active': route.path === '/' && !route.query.q }"
          >
            首页
          </RouterLink>
          <RouterLink
            v-for="id in TOPIC_ORDER"
            :key="id"
            :to="topicRoute(id)"
            class="bili-nav-link"
            :class="{ 'is-active': isTopicActive(id) }"
          >
            {{ TOPIC_LABELS[id] }}
          </RouterLink>
        </nav>

        <form class="bili-search" role="search" @submit.prevent="submitSearch">
          <input
            v-model="searchText"
            type="search"
            placeholder="搜索视频、主题或 UP 主"
            aria-label="搜索视频"
          />
          <button type="submit" aria-label="搜索">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="10.5" cy="10.5" r="6.5" />
              <path d="m16 16 5 5" />
            </svg>
          </button>
        </form>

        <div class="bili-header-right">
          <span class="bili-header-mark">课程演示社区</span>
          <AccountMenu :site="'bilili'" @open-preferences="emit('open-preferences')" />
        </div>
      </div>

      <nav class="bili-topic-strip" aria-label="视频频道">
        <RouterLink to="/" :class="{ 'is-active': route.path === '/' }">首页</RouterLink>
        <RouterLink
          v-for="id in TOPIC_ORDER"
          :key="id"
          :to="topicRoute(id)"
          :class="{ 'is-active': isTopicActive(id) }"
        >
          {{ TOPIC_LABELS[id] }}
        </RouterLink>
      </nav>
    </header>

    <ConsentStrip :site="'bilili'" @open-preferences="emit('open-preferences')" />

    <main class="bili-main">
      <slot />
    </main>

    <footer class="bili-footer">
      <div class="bili-container bili-footer-grid">
        <div class="bili-footer-brand">
          <RouterLink to="/" class="bili-brand bili-brand--footer">
            <svg class="bili-tv" viewBox="0 0 36 28" aria-hidden="true">
              <path d="M9 7 5 2M27 7l4-5" />
              <rect x="4" y="7" width="28" height="19" rx="6" />
              <circle cx="13" cy="15.5" r="2" />
              <circle cx="23" cy="15.5" r="2" />
              <path d="M13.5 21h9" />
            </svg>
            <strong class="bili-wordmark">bilili</strong>
          </RouterLink>
          <p>刷到有趣，也看见所需。一个以视频为入口的课程演示内容社区。</p>
        </div>
        <div>
          <h4>视频频道</h4>
          <RouterLink to="/">推荐</RouterLink>
          <RouterLink to="/topic/tech">科技数码</RouterLink>
          <RouterLink to="/topic/culture">人文艺术</RouterLink>
          <RouterLink to="/topic/food">生活美食</RouterLink>
        </div>
        <div>
          <h4>四站广告生态</h4>
          <a :href="siteHomeUrl('taobaobao')">淘宝宝 · 电商</a>
          <a :href="siteHomeUrl('weibobo')">微博博 · 图文</a>
          <RouterLink to="/">bilili · 视频</RouterLink>
          <a :href="adsUrl('/admin')">知投广告平台</a>
        </div>
        <div>
          <h4>关于与规则</h4>
          <a :href="adsUrl('/admin/login')">广告位与投放</a>
          <RouterLink to="/topic/finance">财经商业</RouterLink>
          <RouterLink to="/topic/travel">旅行摄影</RouterLink>
          <RouterLink to="/topic/sports">运动户外</RouterLink>
        </div>
      </div>
      <div class="bili-container bili-footer-bottom">
        <span>© 2026 bilili · 知投四站广告生态课程实验</span>
        <span>页面风格参考 bilibili，非官方站点 · 视频为演示封面</span>
      </div>
    </footer>
  </div>
</template>

<style scoped>
.bili-shell {
  display: flex;
  flex-direction: column;
  min-height: 100vh;
  background: var(--bg);
  color: var(--ink);
  font-family: var(--font-sans);
}

.bili-container {
  width: min(1400px, calc(100% - 48px));
  margin-inline: auto;
}

.bili-main {
  flex: 1;
}

.bili-header {
  position: sticky;
  top: 0;
  z-index: 60;
  border-bottom: 1px solid #e3e5e7;
  background: rgba(255, 255, 255, 0.97);
  backdrop-filter: blur(14px);
}

.bili-header-main {
  display: flex;
  align-items: center;
  gap: 22px;
  height: 64px;
}

.bili-brand {
  display: inline-flex;
  align-items: center;
  flex: 0 0 auto;
  gap: 7px;
  color: var(--accent);
}

.bili-tv {
  width: 34px;
  height: 27px;
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.bili-tv rect {
  fill: currentColor;
  stroke: none;
}

.bili-tv circle {
  fill: #ffffff;
  stroke: none;
}

.bili-tv path:last-child {
  stroke: #ffffff;
  stroke-width: 1.6;
}

.bili-wordmark {
  color: var(--accent);
  font-size: 27px;
  font-weight: 900;
  letter-spacing: -0.055em;
  line-height: 1;
}

.bili-primary-nav {
  display: flex;
  align-items: center;
  gap: 2px;
  flex: 0 1 auto;
  white-space: nowrap;
}

.bili-nav-link {
  padding: 8px 9px;
  border-radius: 7px;
  color: #18191c;
  font-size: 14px;
  line-height: 1.4;
  white-space: nowrap;
  transition: color 0.15s, background 0.15s;
}

.bili-nav-link:hover {
  background: #f1f2f3;
  color: var(--accent);
}

.bili-nav-link.is-active {
  color: var(--accent);
  font-weight: 700;
}

.bili-search {
  display: flex;
  align-items: center;
  flex: 1 1 240px;
  min-width: 150px;
  max-width: 300px;
  height: 38px;
  margin-left: auto;
  border: 1px solid transparent;
  border-radius: 8px;
  background: #f1f2f3;
  transition: border-color 0.2s, background 0.2s, box-shadow 0.2s;
}

.bili-search:focus-within {
  border-color: var(--accent);
  background: #ffffff;
  box-shadow: 0 0 0 3px rgba(0, 174, 236, 0.09);
}

.bili-search input {
  flex: 1;
  min-width: 0;
  height: 36px;
  padding: 0 4px 0 13px;
  border: 0;
  outline: 0;
  background: transparent;
  color: var(--ink);
  font-size: 13px;
}

.bili-search input::placeholder {
  color: #9499a0;
}

.bili-search button {
  display: grid;
  flex: 0 0 auto;
  place-items: center;
  width: 36px;
  height: 36px;
  padding: 0;
  border: 0;
  border-radius: 0 7px 7px 0;
  background: transparent;
  color: #61666d;
}

.bili-search button:hover {
  color: var(--accent);
}

.bili-search button svg {
  width: 18px;
  height: 18px;
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
}

.bili-header-right {
  display: flex;
  align-items: center;
  flex: 0 0 auto;
  gap: 12px;
}

.bili-header-mark {
  color: #9499a0;
  font-size: 11px;
  white-space: nowrap;
}

.bili-header-right :deep(.account-login) {
  min-height: 34px;
  padding: 0 18px;
  border: 0;
  border-radius: 8px;
  background: var(--accent-2);
  box-shadow: none;
  color: #ffffff;
  font-size: 13px;
  font-weight: 600;
}

.bili-header-right :deep(.account-login:hover) {
  background: #fb85a7;
  color: #ffffff;
  transform: none;
}

.bili-header-right :deep(.account-trigger) {
  min-height: 36px;
  padding: 3px 8px 3px 3px;
  border: 0;
  background: transparent;
}

.bili-header-right :deep(.account-trigger:hover) {
  background: #f1f2f3;
}

.bili-header-right :deep(.account-avatar) {
  width: 31px;
  height: 31px;
  background: linear-gradient(135deg, #00aeec, #48d3ff 55%, #fb7299);
  font-family: var(--font-sans);
  font-size: 12px;
}

.bili-header-right :deep(.account-name) {
  font-size: 12px;
  font-weight: 600;
}

.bili-topic-strip {
  display: none;
  align-items: center;
  gap: 5px;
  height: 38px;
  padding: 0 24px;
  overflow-x: auto;
  border-top: 1px solid #f1f2f3;
  background: #ffffff;
  scrollbar-width: none;
}

.bili-topic-strip::-webkit-scrollbar {
  display: none;
}

.bili-topic-strip a {
  flex: 0 0 auto;
  padding: 4px 10px;
  border-radius: 6px;
  color: #61666d;
  font-size: 12px;
  white-space: nowrap;
}

.bili-topic-strip a.is-active {
  background: var(--accent-soft);
  color: var(--accent);
  font-weight: 700;
}

.bili-footer {
  margin-top: 58px;
  border-top: 1px solid #e3e5e7;
  background: #f6f7f8;
  color: #61666d;
}

.bili-footer-grid {
  display: grid;
  grid-template-columns: 1.5fr 0.7fr 0.9fr 0.8fr;
  gap: 34px;
  padding: 34px 0 30px;
}

.bili-brand--footer {
  gap: 5px;
}

.bili-brand--footer .bili-tv {
  width: 29px;
  height: 23px;
}

.bili-brand--footer .bili-wordmark {
  font-size: 24px;
}

.bili-footer-brand p {
  max-width: 320px;
  margin-top: 10px;
  color: #9499a0;
  font-size: 12px;
  line-height: 1.8;
}

.bili-footer-grid h4 {
  margin-bottom: 11px;
  color: #18191c;
  font-size: 13px;
  font-weight: 700;
}

.bili-footer-grid > div:not(.bili-footer-brand) a {
  display: block;
  margin: 8px 0;
  color: #61666d;
  font-size: 12px;
}

.bili-footer-grid > div:not(.bili-footer-brand) a:hover {
  color: var(--accent);
}

.bili-footer-bottom {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  padding: 15px 0 24px;
  border-top: 1px solid #e3e5e7;
  color: #9499a0;
  font-size: 11px;
}

@media (max-width: 1180px) {
  .bili-primary-nav {
    display: none;
  }

  .bili-topic-strip {
    display: flex;
  }

  .bili-search {
    margin-left: 0;
  }

  .bili-header-right {
    margin-left: auto;
  }
}

@media (max-width: 800px) {
  .bili-container {
    width: calc(100% - 28px);
  }

  .bili-header-main {
    gap: 12px;
    height: 56px;
  }

  .bili-header-mark {
    display: none;
  }

  .bili-wordmark {
    font-size: 23px;
  }

  .bili-tv {
    width: 29px;
    height: 23px;
  }

  .bili-topic-strip {
    padding-inline: 14px;
  }

  .bili-footer-grid {
    grid-template-columns: 1fr 1fr;
  }

  .bili-footer-bottom {
    flex-direction: column;
  }
}

@media (max-width: 540px) {
  .bili-brand {
    gap: 4px;
  }

  .bili-search {
    flex-basis: 80px;
    min-width: 0;
    height: 34px;
  }

  .bili-search input {
    height: 32px;
    padding-left: 9px;
    font-size: 12px;
  }

  .bili-search button {
    width: 31px;
    height: 32px;
  }

  .bili-header-right :deep(.account-login) {
    min-height: 31px;
    padding-inline: 11px;
    font-size: 12px;
  }

  .bili-footer-grid {
    grid-template-columns: 1fr;
    gap: 22px;
  }
}
</style>
