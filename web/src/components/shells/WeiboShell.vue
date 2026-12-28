<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { ContentSite } from '../../lib/format';
import { SITE_CONFIG, TOPIC_LABELS, TOPIC_ORDER, adsUrl, siteHomeUrl } from '../../lib/siteConfig';
import { authStore } from '../../lib/auth';
import AccountMenu from '../AccountMenu.vue';
import ConsentStrip from '../ConsentStrip.vue';

defineProps<{ site: ContentSite }>();
const emit = defineEmits<{ (event: 'open-preferences'): void }>();

const route = useRoute();
const router = useRouter();
const searchText = ref(typeof route.query.q === 'string' ? route.query.q : '');
const user = computed(() => authStore.contexts.weibobo.session?.user || null);
const hotTopics = TOPIC_ORDER.map((id, index) => ({
  id,
  label: TOPIC_LABELS[id],
  heat: ['328.6万', '214.2万', '186.5万', '152.9万', '98.3万', '76.1万'][index],
}));
const authors = ['林知远', '阿澄', '阿岸', '闻溪'];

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
  return SITE_CONFIG.weibobo.topicRoute(topicId);
}

function loginLink(): { path: string; query: { redirect: string } } {
  return { path: '/login', query: { redirect: route.fullPath } };
}
</script>

<template>
  <div class="wb-shell theme-weibobo">
    <header class="wb-header">
      <div class="wb-container wb-header-main">
        <RouterLink to="/" class="wb-brand" aria-label="微博博首页">
          <svg class="wb-eye" viewBox="0 0 58 38" aria-hidden="true">
            <path d="M2 21C9 11 19 7 29 9c9 2 17 8 25 14-8 9-19 12-31 9C12 29 6 25 2 21Z" fill="currentColor" />
            <circle cx="28" cy="21" r="8.5" fill="#ffffff" />
            <circle cx="28.5" cy="21.5" r="4.2" fill="#333333" />
            <circle cx="30" cy="20" r="1.3" fill="#ffffff" />
            <path d="M43 6c4-3 9-2 11 2-3-1-6 0-8 3" fill="currentColor" />
          </svg>
          <span class="wb-wordmark">
            <strong>微博博</strong>
            <small>weibo community</small>
          </span>
        </RouterLink>

        <nav class="wb-primary-nav" aria-label="微博频道">
          <RouterLink
            to="/"
            class="wb-nav-link"
            :class="{ 'is-active': route.path === '/' && route.query.sort !== 'hot' && !route.query.q }"
          >
            首页
          </RouterLink>
          <RouterLink
            :to="{ path: '/', query: { sort: 'hot' } }"
            class="wb-nav-link"
            :class="{ 'is-active': route.path === '/' && route.query.sort === 'hot' }"
          >
            热门
          </RouterLink>
          <RouterLink
            v-for="id in TOPIC_ORDER"
            :key="id"
            :to="topicRoute(id)"
            class="wb-nav-link"
            :class="{ 'is-active': isTopicActive(id) }"
          >
            {{ TOPIC_LABELS[id] }}
          </RouterLink>
        </nav>

        <form class="wb-search" role="search" @submit.prevent="submitSearch">
          <input
            v-model="searchText"
            type="search"
            placeholder="搜索微博、话题或用户"
            aria-label="搜索微博"
          />
          <button type="submit" aria-label="搜索">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="10.5" cy="10.5" r="6.5" />
              <path d="m16 16 5 5" />
            </svg>
          </button>
        </form>

        <div class="wb-header-right">
          <AccountMenu :site="'weibobo'" @open-preferences="emit('open-preferences')" />
        </div>
      </div>

      <nav class="wb-mobile-nav" aria-label="微博频道">
        <RouterLink to="/" :class="{ 'is-active': route.path === '/' }">首页</RouterLink>
        <RouterLink :to="{ path: '/', query: { sort: 'hot' } }">热门</RouterLink>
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

    <ConsentStrip :site="'weibobo'" @open-preferences="emit('open-preferences')" />

    <div class="wb-container wb-body">
      <aside class="wb-left" aria-label="微博导航">
        <div class="wb-left-card">
          <nav class="wb-left-nav">
            <RouterLink
              to="/"
              class="wb-left-link"
              :class="{ 'is-active': route.path === '/' && route.query.sort !== 'hot' && !route.query.q }"
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="m3 11 9-8 9 8v9h-6v-6h-6v6H3z" />
              </svg>
              首页
            </RouterLink>
            <RouterLink
              :to="{ path: '/', query: { sort: 'hot' } }"
              class="wb-left-link"
              :class="{ 'is-active': route.path === '/' && route.query.sort === 'hot' }"
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M13 2c1 5-2 7-2 10 2-1 3-2 4-4 3 4 4 6 4 9a7 7 0 0 1-14 0c0-4 3-7 5-9 0 2 1 3 3 4-1-4 0-7 0-10Z" />
              </svg>
              热门
            </RouterLink>
          </nav>
          <div class="wb-left-title">内容频道</div>
          <nav class="wb-left-nav wb-left-topics">
            <RouterLink
              v-for="(topic, index) in hotTopics"
              :key="topic.id"
              :to="topicRoute(topic.id)"
              class="wb-left-link wb-topic-link"
              :class="{ 'is-active': isTopicActive(topic.id) }"
            >
              <span class="wb-topic-dot" :style="{ background: ['#ff8200', '#00aeec', '#6ac36a', '#e6162d', '#8e7cf4', '#f2a100'][index] }" />
              {{ topic.label }}
            </RouterLink>
          </nav>
        </div>
        <div class="wb-left-tip">
          <strong>发现此刻</strong>
          <p>热门话题与推荐内容均来自本课程演示数据。</p>
        </div>
      </aside>

      <main class="wb-main">
        <slot />
      </main>

      <aside class="wb-right" aria-label="微博侧栏">
        <section class="wb-side-card wb-user-card">
          <template v-if="user">
            <div class="wb-user-head">
              <span class="wb-user-avatar">{{ user.displayName.slice(0, 1) }}</span>
              <div>
                <strong>{{ user.displayName }}</strong>
                <small>{{ user.roleLabel }} · {{ user.email }}</small>
              </div>
            </div>
            <div v-if="user.role === 'reader'" class="wb-pref-state" :class="{ 'is-on': user.personalizationEnabled }">
              <span />
              跨站个性化{{ user.personalizationEnabled ? '已开启' : '未开启' }}
            </div>
            <p class="wb-user-note">点击右上角头像，可打开跨站个性化设置或退出登录。</p>
          </template>
          <template v-else>
            <div class="wb-user-head">
              <span class="wb-user-avatar wb-user-avatar--guest">微</span>
              <div>
                <strong>登录微博博</strong>
                <small>发现更多有趣内容</small>
              </div>
            </div>
            <p class="wb-user-note">登录后可开启跨站个性化，让推荐更贴近你在淘宝宝浏览过的商品。</p>
            <RouterLink :to="loginLink()" class="wb-side-login">立即登录</RouterLink>
          </template>
        </section>

        <section class="wb-side-card">
          <div class="wb-side-title">
            <h3>微博热搜</h3>
            <span>演示热度</span>
          </div>
          <div class="wb-hot-list">
            <RouterLink
              v-for="(topic, index) in hotTopics"
              :key="topic.id"
              :to="topicRoute(topic.id)"
              class="wb-hot-item"
            >
              <span class="wb-hot-rank" :class="{ 'is-top': index < 3 }">{{ index + 1 }}</span>
              <span class="wb-hot-name">{{ topic.label }}</span>
              <small>{{ topic.heat }}</small>
            </RouterLink>
          </div>
          <RouterLink :to="{ path: '/', query: { sort: 'hot' } }" class="wb-side-more">查看热门内容 →</RouterLink>
        </section>

        <section class="wb-side-card">
          <div class="wb-side-title">
            <h3>推荐关注</h3>
            <span>内容作者</span>
          </div>
          <div class="wb-author-list">
            <RouterLink
              v-for="author in authors"
              :key="author"
              :to="{ path: '/', query: { q: author } }"
              class="wb-author-item"
            >
              <span class="wb-author-avatar">{{ author.slice(0, 1) }}</span>
              <span>
                <strong>{{ author }}</strong>
                <small>查看 TA 的内容</small>
              </span>
              <span class="wb-author-arrow">→</span>
            </RouterLink>
          </div>
        </section>
      </aside>
    </div>

    <footer class="wb-footer">
      <div class="wb-container wb-footer-inner">
        <span>© 2026 微博博 · 知投四站广告生态课程实验</span>
        <span>页面风格参考微博，非官方站点</span>
        <a :href="siteHomeUrl('taobaobao')">淘宝宝</a>
        <a :href="siteHomeUrl('bilili')">bilili</a>
        <a :href="adsUrl('/admin/login')">广告平台后台</a>
      </div>
    </footer>
  </div>
</template>

<style scoped>
.wb-shell {
  display: flex;
  flex-direction: column;
  min-height: 100vh;
  background: var(--bg);
  color: var(--ink);
  font-family: var(--font-sans);
}

.wb-container {
  width: min(1200px, calc(100% - 32px));
  margin-inline: auto;
}

.wb-header {
  position: sticky;
  top: 0;
  z-index: 60;
  border-bottom: 1px solid #eeeeee;
  background: rgba(255, 255, 255, 0.98);
  box-shadow: 0 1px 6px rgba(0, 0, 0, 0.025);
  backdrop-filter: blur(14px);
}

.wb-header-main {
  display: flex;
  align-items: center;
  gap: 20px;
  height: 58px;
}

.wb-brand {
  display: inline-flex;
  align-items: center;
  flex: 0 0 auto;
  gap: 7px;
}

.wb-eye {
  width: 46px;
  height: 32px;
  color: var(--accent);
}

.wb-wordmark {
  display: flex;
  flex-direction: column;
  line-height: 1.05;
}

.wb-wordmark strong {
  color: #333333;
  font-size: 22px;
  font-weight: 900;
  letter-spacing: 0.03em;
}

.wb-wordmark small {
  margin-top: 3px;
  color: #aaaaaa;
  font-size: 9px;
  letter-spacing: 0.03em;
}

.wb-primary-nav {
  display: flex;
  align-items: center;
  gap: 1px;
  flex: 0 1 auto;
  white-space: nowrap;
}

.wb-nav-link {
  padding: 7px 8px;
  border-radius: 4px;
  color: #444444;
  font-size: 13px;
  line-height: 1.4;
  white-space: nowrap;
}

.wb-nav-link:hover {
  background: #fff4e6;
  color: var(--accent);
}

.wb-nav-link.is-active {
  color: var(--accent);
  font-weight: 700;
}

.wb-search {
  display: flex;
  align-items: center;
  flex: 1 1 220px;
  min-width: 130px;
  max-width: 260px;
  height: 36px;
  margin-left: auto;
  border: 1px solid transparent;
  border-radius: 18px;
  background: #f3f3f3;
  transition: background 0.2s, border-color 0.2s, box-shadow 0.2s;
}

.wb-search:focus-within {
  border-color: #ffc68e;
  background: #ffffff;
  box-shadow: 0 0 0 3px rgba(255, 130, 0, 0.08);
}

.wb-search input {
  flex: 1;
  min-width: 0;
  height: 34px;
  padding: 0 4px 0 14px;
  border: 0;
  outline: 0;
  background: transparent;
  color: #333333;
  font-size: 12px;
}

.wb-search input::placeholder {
  color: #aaaaaa;
}

.wb-search button {
  display: grid;
  flex: 0 0 auto;
  place-items: center;
  width: 36px;
  height: 34px;
  padding: 0;
  border: 0;
  border-radius: 0 18px 18px 0;
  background: transparent;
  color: #999999;
}

.wb-search button:hover {
  color: var(--accent);
}

.wb-search button svg {
  width: 17px;
  height: 17px;
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
}

.wb-header-right {
  flex: 0 0 auto;
}

.wb-header-right :deep(.account-login) {
  min-height: 32px;
  padding: 0 17px;
  border: 0;
  border-radius: 4px;
  background: var(--accent);
  box-shadow: none;
  color: #ffffff;
  font-size: 13px;
  font-weight: 600;
}

.wb-header-right :deep(.account-login:hover) {
  background: var(--accent-strong);
  color: #ffffff;
  transform: none;
}

.wb-header-right :deep(.account-trigger) {
  min-height: 34px;
  padding: 3px 8px 3px 3px;
  border: 0;
  background: transparent;
}

.wb-header-right :deep(.account-trigger:hover) {
  background: #fff4e6;
}

.wb-header-right :deep(.account-avatar) {
  width: 28px;
  height: 28px;
  background: linear-gradient(135deg, #ffa21c, #ff8200 55%, #e6162d);
  font-family: var(--font-sans);
  font-size: 12px;
}

.wb-header-right :deep(.account-name) {
  font-size: 12px;
  font-weight: 600;
}

.wb-mobile-nav {
  display: none;
  align-items: center;
  gap: 5px;
  height: 38px;
  padding: 0 16px;
  overflow-x: auto;
  border-top: 1px solid #f3f3f3;
  scrollbar-width: none;
}

.wb-mobile-nav::-webkit-scrollbar {
  display: none;
}

.wb-mobile-nav a {
  flex: 0 0 auto;
  padding: 3px 10px;
  border-radius: 12px;
  color: #666666;
  font-size: 12px;
  white-space: nowrap;
}

.wb-mobile-nav a.is-active {
  background: var(--accent-soft);
  color: var(--accent);
  font-weight: 700;
}

.wb-body {
  display: grid;
  grid-template-columns: 170px minmax(0, 1fr) 288px;
  align-items: start;
  gap: 20px;
  padding: 18px 0 32px;
}

.wb-left,
.wb-right {
  position: sticky;
  top: 74px;
  min-width: 0;
}

.wb-left-card,
.wb-side-card {
  border: 1px solid #eeeeee;
  border-radius: 12px;
  background: #ffffff;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.015);
}

.wb-left-card {
  padding: 8px;
}

.wb-left-nav {
  display: grid;
  gap: 2px;
}

.wb-left-link {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 9px 10px;
  border-radius: 8px;
  color: #444444;
  font-size: 13px;
  line-height: 1.4;
}

.wb-left-link svg {
  width: 17px;
  height: 17px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.7;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.wb-left-link:hover {
  background: #fafafa;
  color: var(--accent);
}

.wb-left-link.is-active {
  background: var(--accent-soft);
  color: var(--accent);
  font-weight: 700;
}

.wb-left-title {
  margin: 13px 10px 5px;
  padding-top: 12px;
  border-top: 1px solid #f2f2f2;
  color: #aaaaaa;
  font-size: 11px;
}

.wb-topic-link {
  padding-top: 8px;
  padding-bottom: 8px;
  font-size: 12px;
}

.wb-topic-dot {
  width: 6px;
  height: 6px;
  margin: 0 5px 0 5px;
  border-radius: 50%;
}

.wb-left-tip {
  margin-top: 12px;
  padding: 13px;
  border-radius: 12px;
  background: linear-gradient(145deg, #fff8ee, #fff1df);
  color: #8e6b3b;
}

.wb-left-tip strong {
  font-size: 12px;
}

.wb-left-tip p {
  margin-top: 5px;
  color: #aa8b63;
  font-size: 11px;
  line-height: 1.65;
}

.wb-main {
  min-width: 0;
}

.wb-side-card {
  margin-bottom: 12px;
  padding: 14px;
}

.wb-user-head {
  display: flex;
  align-items: center;
  gap: 10px;
}

.wb-user-avatar {
  display: grid;
  flex: 0 0 auto;
  place-items: center;
  width: 42px;
  height: 42px;
  border-radius: 50%;
  background: linear-gradient(135deg, #ffa62b, #ff8200 55%, #e6162d);
  color: #ffffff;
  font-size: 16px;
  font-weight: 800;
}

.wb-user-avatar--guest {
  background: linear-gradient(135deg, #ffc46b, #ff9d3f);
}

.wb-user-head > div {
  display: flex;
  flex-direction: column;
  min-width: 0;
  line-height: 1.45;
}

.wb-user-head strong {
  color: #333333;
  font-size: 14px;
}

.wb-user-head small {
  overflow: hidden;
  color: #999999;
  font-size: 11px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.wb-user-note {
  margin-top: 10px;
  color: #888888;
  font-size: 11px;
  line-height: 1.65;
}

.wb-pref-state {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin-top: 10px;
  padding: 4px 8px;
  border-radius: 4px;
  background: #f7f7f7;
  color: #999999;
  font-size: 11px;
}

.wb-pref-state span {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: currentColor;
}

.wb-pref-state.is-on {
  background: #f0faf2;
  color: #5daf68;
}

.wb-side-login {
  display: block;
  margin-top: 12px;
  padding: 7px 10px;
  border-radius: 5px;
  background: var(--accent);
  color: #ffffff;
  font-size: 12px;
  font-weight: 600;
  text-align: center;
}

.wb-side-login:hover {
  background: var(--accent-strong);
}

.wb-side-title {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 9px;
}

.wb-side-title h3 {
  color: #333333;
  font-size: 14px;
  font-weight: 700;
}

.wb-side-title span {
  color: #aaaaaa;
  font-size: 10px;
}

.wb-hot-list {
  display: grid;
  gap: 2px;
}

.wb-hot-item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 2px;
  border-radius: 5px;
  color: #444444;
  font-size: 12px;
}

.wb-hot-item:hover {
  color: var(--accent);
}

.wb-hot-rank {
  width: 16px;
  color: #bbbbbb;
  font-size: 12px;
  font-weight: 700;
  text-align: center;
}

.wb-hot-rank.is-top {
  color: #ff8200;
}

.wb-hot-name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.wb-hot-item small {
  flex: 0 0 auto;
  margin-left: auto;
  color: #aaaaaa;
  font-size: 10px;
  white-space: nowrap;
}

.wb-side-more {
  display: block;
  margin-top: 8px;
  padding-top: 10px;
  border-top: 1px solid #f2f2f2;
  color: #999999;
  font-size: 11px;
}

.wb-side-more:hover {
  color: var(--accent);
}

.wb-author-list {
  display: grid;
  gap: 3px;
}

.wb-author-item {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 7px 2px;
}

.wb-author-avatar {
  display: grid;
  flex: 0 0 auto;
  place-items: center;
  width: 30px;
  height: 30px;
  border-radius: 50%;
  background: #fff2df;
  color: #e78a21;
  font-size: 12px;
  font-weight: 700;
}

.wb-author-item > span:nth-child(2) {
  display: flex;
  flex-direction: column;
  min-width: 0;
  line-height: 1.4;
}

.wb-author-item strong {
  color: #444444;
  font-size: 12px;
}

.wb-author-item small {
  color: #aaaaaa;
  font-size: 10px;
}

.wb-author-arrow {
  margin-left: auto;
  color: #cccccc;
  font-size: 12px;
}

.wb-author-item:hover strong,
.wb-author-item:hover .wb-author-arrow {
  color: var(--accent);
}

.wb-footer {
  margin-top: auto;
  padding: 16px 0 22px;
  border-top: 1px solid #ececec;
  background: #fafafa;
  color: #999999;
  font-size: 11px;
}

.wb-footer-inner {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 18px;
}

.wb-footer-inner a:hover {
  color: var(--accent);
}

@media (max-width: 1120px) {
  .wb-primary-nav {
    display: none;
  }

  .wb-mobile-nav {
    display: flex;
  }

  .wb-body {
    grid-template-columns: 160px minmax(0, 1fr);
  }

  .wb-right {
    display: none;
  }
}

@media (max-width: 780px) {
  .wb-container {
    width: calc(100% - 20px);
  }

  .wb-body {
    display: block;
    padding-top: 10px;
  }

  .wb-left {
    display: none;
  }

  .wb-header-main {
    gap: 12px;
    height: 54px;
  }

  .wb-wordmark small {
    display: none;
  }

  .wb-wordmark strong {
    font-size: 20px;
  }

  .wb-eye {
    width: 38px;
    height: 27px;
  }

  .wb-search {
    flex: 1;
    max-width: none;
    min-width: 0;
    height: 33px;
  }

  .wb-search input {
    height: 31px;
    padding-left: 11px;
    font-size: 11px;
  }
}

@media (max-width: 520px) {
  .wb-header-main {
    gap: 8px;
  }

  .wb-wordmark {
    display: none;
  }

  .wb-search input::placeholder {
    color: transparent;
  }

  .wb-search button {
    width: 30px;
  }

  .wb-header-right :deep(.account-login) {
    min-height: 30px;
    padding-inline: 11px;
    font-size: 12px;
  }

  .wb-mobile-nav {
    padding-inline: 10px;
  }
}
</style>
