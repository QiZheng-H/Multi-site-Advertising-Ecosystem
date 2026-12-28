<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { ContentSummary, SiteContentResponse } from '../../types';
import { apiGet, errorMessage } from '../../lib/api';
import { formatShortDate } from '../../lib/format';
import { SITE_CONFIG, TOPIC_DESCRIPTIONS, TOPIC_LABELS, TOPIC_ORDER, topicLabel } from '../../lib/siteConfig';
import AdSlot from '../../components/AdSlot.vue';

const route = useRoute();
const router = useRouter();
const topicId = computed(() => (typeof route.params.topicId === 'string' ? route.params.topicId : ''));
const keyword = computed(() => (typeof route.query.q === 'string' ? route.query.q.trim().toLowerCase() : ''));
const order = ref<'recommend' | 'latest'>('recommend');
const data = ref<SiteContentResponse | null>(null);
const loading = ref(true);
const error = ref('');

const channelColors = [
  { bg: '#e7f7ff', color: '#00aeec' },
  { bg: '#fff0f4', color: '#fb7299' },
  { bg: '#eef8ed', color: '#58b957' },
  { bg: '#fff5de', color: '#f0a01e' },
  { bg: '#f1efff', color: '#7f6ff2' },
  { bg: '#fff0e7', color: '#ff7a30' },
];

const allContent = computed(() => data.value?.content || []);
const filteredContent = computed(() => {
  if (!keyword.value) return allContent.value;
  return allContent.value.filter((item) => {
    const haystack = [
      item.title,
      item.subtitle,
      item.summary,
      item.category,
      item.topicLabel,
      item.meta?.author,
      item.meta?.uploader,
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    return haystack.includes(keyword.value);
  });
});

const visibleContent = computed(() => {
  const list = [...filteredContent.value];
  if (order.value === 'latest') {
    list.sort((a, b) => Date.parse(String(b.meta?.publishedAt || 0)) - Date.parse(String(a.meta?.publishedAt || 0)));
  }
  return list;
});

const hero = computed(
  () => visibleContent.value.find((item) => item.id.startsWith('bili_0_')) || visibleContent.value[0] || null,
);
const sideHeroes = computed(() => {
  const source = visibleContent.value.filter((item) => item.id !== hero.value?.id);
  const curated = source.filter((item) => item.id.startsWith('bili_0_'));
  return (curated.length ? curated : source).slice(0, 2);
});
const adContentId = computed(() => visibleContent.value[0]?.id || '');
const topicInfo = computed(() => data.value?.topics.find((topic) => topic.id === topicId.value) || null);
const pageTitle = computed(() => {
  if (keyword.value) return `搜索「${keyword.value}」`;
  if (topicId.value) return topicInfo.value?.label || TOPIC_LABELS[topicId.value] || '视频主题';
  return '推荐';
});
const pageHint = computed(() => {
  if (keyword.value) return `在 bilili 找到 ${visibleContent.value.length} 个相关视频`;
  if (topicId.value) return TOPIC_DESCRIPTIONS[topicId.value] || `正在浏览「${pageTitle.value}」主题的视频`;
  return '你感兴趣的视频，都在这里';
});

const channels = computed(() =>
  TOPIC_ORDER.map((id, index) => ({
    id,
    label: TOPIC_LABELS[id],
    count: allContent.value.filter((item) => item.topicId === id).length,
    description: data.value?.topics.find((topic) => topic.id === id)?.description || TOPIC_DESCRIPTIONS[id] || '',
    colors: channelColors[index % channelColors.length],
  })),
);

const ranked = computed(() =>
  [...allContent.value]
    .sort((a, b) => hotScore(b.id) - hotScore(a.id))
    .slice(0, 8),
);

async function load(): Promise<void> {
  loading.value = true;
  error.value = '';
  try {
    const query = topicId.value ? `?topicId=${encodeURIComponent(topicId.value)}` : '';
    data.value = await apiGet<SiteContentResponse>('bilili', `/api/content${query}`);
  } catch (err) {
    error.value = errorMessage(err);
  } finally {
    loading.value = false;
  }
}

watch(
  [topicId],
  () => {
    order.value = 'recommend';
    void load();
  },
  { immediate: true },
);

function hotScore(text: string): number {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return Math.abs(hash);
}

function viewCount(item: ContentSummary): number {
  return 6200 + (hotScore(item.id) % 186000);
}

function viewLabel(item: ContentSummary): string {
  const count = viewCount(item);
  return count >= 10000 ? `${(count / 10000).toFixed(1)}万` : `${count}`;
}

function durationLabel(seconds?: number): string {
  if (!seconds) return '';
  const total = Math.max(1, Math.round(seconds));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

function authorOf(item: ContentSummary): string {
  return String(item.meta?.author || item.meta?.uploader || 'bilili 创作者');
}

function avatarColor(name: string): string {
  const palette = ['#ff9292', '#7bd2ef', '#89c88b', '#f3b45a', '#a39bef', '#f38bb2'];
  return palette[hotScore(name) % palette.length];
}

function topicRoute(id: string): string {
  return SITE_CONFIG.bilili.topicRoute(id);
}

function clearSearch(): void {
  void router.push(topicId.value ? topicRoute(topicId.value) : '/');
}

function isPhotoCover(item: ContentSummary): boolean {
  return item.id.startsWith('bili_0_');
}
</script>

<template>
  <div class="media-home bili-home">
    <div class="bili-home-container">
      <div v-if="error" class="bili-state">
        <strong>视频内容没有加载出来</strong>
        <p>{{ error }}</p>
        <button type="button" @click="load">重新加载</button>
      </div>

      <div v-else-if="loading" class="bili-home-skeleton" aria-label="正在加载视频">
        <div class="skeleton bili-skeleton-hero" />
        <div class="bili-skeleton-channels">
          <div v-for="n in 6" :key="n" class="skeleton bili-skeleton-channel" />
        </div>
        <div class="bili-skeleton-grid">
          <div v-for="n in 8" :key="n">
            <div class="skeleton bili-skeleton-thumb" />
            <div class="skeleton bili-skeleton-line" />
            <div class="skeleton bili-skeleton-line short" />
          </div>
        </div>
      </div>

      <template v-else>
        <section v-if="hero" class="bili-hero-section" aria-label="今日推荐">
          <RouterLink :to="SITE_CONFIG.bilili.contentRoute(hero)" class="bili-hero-main" :aria-label="hero.title">
            <img :src="hero.coverUrl" :alt="hero.title" />
            <span class="bili-hero-badge">今日推荐</span>
            <span v-if="isPhotoCover(hero)" class="bili-hero-caption">
              <strong>{{ hero.title }}</strong>
              <small>{{ hero.subtitle || hero.category }} · {{ authorOf(hero) }}</small>
            </span>
            <span class="bili-hero-cta">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m8 5 11 7-11 7z" /></svg>
              立即观看
            </span>
          </RouterLink>
          <div v-if="sideHeroes.length" class="bili-hero-side">
            <RouterLink
              v-for="item in sideHeroes"
              :key="item.id"
              :to="SITE_CONFIG.bilili.contentRoute(item)"
              class="bili-hero-side-card"
              :aria-label="item.title"
            >
              <img :src="item.coverUrl" :alt="item.title" />
              <strong v-if="isPhotoCover(item)" class="bili-hero-side-title">{{ item.title }}</strong>
              <span>{{ item.category }}</span>
            </RouterLink>
          </div>
        </section>

        <section class="bili-channel-section" aria-label="视频频道">
          <div class="bili-channel-head">
            <div>
              <span class="bili-kicker">CHANNELS</span>
              <h2>分区</h2>
            </div>
            <RouterLink to="/" :class="{ 'is-active': !topicId && !keyword }">全部视频 →</RouterLink>
          </div>
          <div class="bili-channel-grid">
            <RouterLink
              v-for="channel in channels"
              :key="channel.id"
              :to="topicRoute(channel.id)"
              class="bili-channel"
              :class="{ 'is-active': topicId === channel.id }"
            >
              <span class="bili-channel-icon" :style="{ background: channel.colors.bg, color: channel.colors.color }">
                {{ channel.label.slice(0, 1) }}
              </span>
              <span class="bili-channel-copy">
                <strong>{{ channel.label }}</strong>
                <small>{{ channel.count }} 个视频</small>
              </span>
            </RouterLink>
          </div>
        </section>

        <div class="bili-feed-head">
          <div class="bili-feed-tabs" role="tablist" aria-label="视频排序">
            <button type="button" role="tab" :aria-selected="order === 'recommend'" :class="{ 'is-active': order === 'recommend' }" @click="order = 'recommend'">
              推荐
            </button>
            <button type="button" role="tab" :aria-selected="order === 'latest'" :class="{ 'is-active': order === 'latest' }" @click="order = 'latest'">
              最新
            </button>
            <span class="bili-feed-divider" />
            <span class="bili-feed-count">{{ visibleContent.length }} 个视频</span>
          </div>
          <div class="bili-feed-context">
            <template v-if="keyword">
              <span>搜索：<strong>{{ keyword }}</strong></span>
              <button type="button" @click="clearSearch">清除搜索</button>
            </template>
          </div>
        </div>

        <section class="bili-page-intro">
          <div>
            <h1>{{ pageTitle }}</h1>
            <p>{{ pageHint }}</p>
          </div>
          <span v-if="topicId" class="bili-intro-chip">{{ topicLabel(topicId) }}</span>
        </section>

        <div class="bili-content-layout">
          <div class="bili-feed">
            <div v-if="visibleContent.length === 0" class="bili-state bili-empty">
              <span class="bili-empty-mark">b</span>
              <strong>这个主题暂时没有匹配的视频</strong>
              <p>换一个关键词，或者回到推荐页看看其他内容。</p>
              <RouterLink to="/" class="bili-state-link">回到推荐首页</RouterLink>
            </div>

            <div v-else class="bili-video-grid">
              <template v-for="(item, index) in visibleContent" :key="item.id">
                <article class="media-card bili-video-card">
                  <RouterLink :to="SITE_CONFIG.bilili.contentRoute(item)" class="bili-thumb" :aria-label="item.title">
                    <img :src="item.coverUrl" :alt="item.title" loading="lazy" />
                    <span class="bili-thumb-shade" aria-hidden="true" />
                    <span class="bili-thumb-views">
                      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m8 5 11 7-11 7z" /></svg>
                      {{ viewLabel(item) }}
                    </span>
                    <span v-if="item.meta?.durationSeconds" class="bili-thumb-duration">
                      {{ durationLabel(Number(item.meta.durationSeconds)) }}
                    </span>
                  </RouterLink>
                  <div class="bili-card-body">
                    <h2>
                      <RouterLink :to="SITE_CONFIG.bilili.contentRoute(item)">{{ item.title }}</RouterLink>
                    </h2>
                    <div class="bili-card-meta">
                      <span class="bili-card-category">{{ item.category }}</span>
                      <span>{{ formatShortDate(item.meta?.publishedAt) }}</span>
                    </div>
                    <div class="bili-card-author">
                      <span class="bili-author-avatar" :style="{ background: avatarColor(authorOf(item)) }">
                        {{ authorOf(item).slice(0, 1) }}
                      </span>
                      <span>{{ authorOf(item) }}</span>
                    </div>
                  </div>
                </article>
                <AdSlot
                  v-if="adContentId && index === 2"
                  :site="'bilili'"
                  :content-id="adContentId"
                  slot-id="bilili_feed"
                  class="bili-feed-ad"
                />
              </template>
            </div>
          </div>

          <aside class="bili-side" aria-label="热门视频">
            <section class="bili-rank-card">
              <header class="bili-rank-head">
                <div>
                  <span class="bili-kicker">TRENDING</span>
                  <h2>热门</h2>
                </div>
                <span>演示热度</span>
              </header>
              <div class="bili-rank-list">
                <RouterLink
                  v-for="(item, index) in ranked"
                  :key="item.id"
                  :to="SITE_CONFIG.bilili.contentRoute(item)"
                  class="bili-rank-item"
                >
                  <span class="bili-rank-num" :class="{ 'is-top': index < 3 }">{{ index + 1 }}</span>
                  <span class="bili-rank-copy">
                    <strong>{{ item.title }}</strong>
                    <small>{{ authorOf(item) }} · {{ viewLabel(item) }}播放</small>
                  </span>
                </RouterLink>
              </div>
            </section>

            <section class="bili-side-note">
              <span class="bili-side-note-icon">i</span>
              <div>
                <strong>推荐是怎么来的？</strong>
                <p>开启跨站个性化后，bilili 会参考你在淘宝宝浏览过的商品主题；关闭后只按当前页面主题推荐。可在右上角头像中随时管理。</p>
              </div>
            </section>
          </aside>
        </div>
      </template>
    </div>
  </div>
</template>

<style scoped>
.bili-home {
  padding: 18px 0 20px;
  background: #ffffff;
}

.bili-home-container {
  width: min(1400px, calc(100% - 48px));
  margin-inline: auto;
}

.bili-kicker {
  display: block;
  margin-bottom: 2px;
  color: #9499a0;
  font-size: 9px;
  font-weight: 700;
  letter-spacing: 0.14em;
}

.bili-hero-section {
  display: grid;
  grid-template-columns: minmax(0, 2.05fr) minmax(280px, 1fr);
  gap: 14px;
  min-height: 340px;
}

.bili-hero-main,
.bili-hero-side-card {
  position: relative;
  display: block;
  overflow: hidden;
  border-radius: 10px;
  background: #e3e5e7;
  color: #ffffff;
}

.bili-hero-main {
  min-width: 0;
}

.bili-hero-main img,
.bili-hero-side-card img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  transition: transform 0.55s ease;
}

.bili-hero-main:hover img,
.bili-hero-side-card:hover img {
  transform: scale(1.025);
}

.bili-hero-main::after {
  content: "";
  position: absolute;
  inset: 0;
  background: linear-gradient(180deg, rgba(0, 0, 0, 0.14) 0%, transparent 28%, transparent 64%, rgba(0, 0, 0, 0.3) 100%);
  pointer-events: none;
}

.bili-hero-badge {
  position: absolute;
  top: 14px;
  left: 14px;
  z-index: 2;
  padding: 4px 10px;
  border-radius: 5px;
  background: rgba(0, 0, 0, 0.52);
  color: #ffffff;
  font-size: 11px;
  backdrop-filter: blur(6px);
}

.bili-hero-caption {
  position: absolute;
  bottom: 38px;
  left: 22px;
  z-index: 2;
  display: flex;
  flex-direction: column;
  gap: 4px;
  width: min(690px, calc(100% - 170px));
  color: #ffffff;
  text-shadow: 0 2px 8px rgba(0, 0, 0, 0.45);
}

.bili-hero-caption strong {
  display: -webkit-box;
  overflow: hidden;
  font-size: clamp(20px, 2.15vw, 30px);
  font-weight: 800;
  line-height: 1.32;
  letter-spacing: -0.015em;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}

.bili-hero-caption small {
  color: rgba(255, 255, 255, 0.88);
  font-size: 12px;
}

.bili-hero-cta {
  position: absolute;
  right: 16px;
  bottom: 14px;
  z-index: 2;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 7px 13px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.94);
  color: #18191c;
  font-size: 12px;
  font-weight: 700;
  box-shadow: 0 8px 20px -12px rgba(0, 0, 0, 0.5);
}

.bili-hero-cta svg {
  width: 12px;
  height: 12px;
  fill: var(--accent);
}

.bili-hero-side {
  display: grid;
  grid-template-rows: repeat(2, minmax(0, 1fr));
  gap: 14px;
  min-width: 0;
}

.bili-hero-side-card {
  min-height: 0;
}

.bili-hero-side-card::after {
  content: "";
  position: absolute;
  inset: 0;
  background: linear-gradient(180deg, transparent 55%, rgba(0, 0, 0, 0.28) 100%);
  pointer-events: none;
}

.bili-hero-side-card > span {
  position: absolute;
  bottom: 10px;
  left: 11px;
  z-index: 2;
  padding: 2px 7px;
  border-radius: 4px;
  background: rgba(255, 255, 255, 0.9);
  color: #333333;
  font-size: 10px;
}

.bili-hero-side-title {
  position: absolute;
  right: 14px;
  bottom: 32px;
  left: 14px;
  z-index: 2;
  display: -webkit-box;
  overflow: hidden;
  color: #ffffff;
  font-size: 14px;
  font-weight: 700;
  line-height: 1.4;
  text-shadow: 0 2px 7px rgba(0, 0, 0, 0.55);
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}

.bili-channel-section {
  margin-top: 22px;
  padding: 15px 16px 16px;
  border: 1px solid #eef0f2;
  border-radius: 10px;
  background: #fafbfc;
}

.bili-channel-head {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 12px;
}

.bili-channel-head h2 {
  color: #18191c;
  font-size: 18px;
  font-weight: 700;
  line-height: 1.25;
}

.bili-channel-head > a {
  color: #9499a0;
  font-size: 11px;
}

.bili-channel-head > a:hover,
.bili-channel-head > a.is-active {
  color: var(--accent);
}

.bili-channel-grid {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  gap: 8px;
}

.bili-channel {
  display: flex;
  align-items: center;
  gap: 9px;
  min-width: 0;
  padding: 7px 8px;
  border-radius: 8px;
  transition: background 0.18s;
}

.bili-channel:hover,
.bili-channel.is-active {
  background: #ffffff;
  box-shadow: 0 3px 12px -9px rgba(0, 0, 0, 0.3);
}

.bili-channel-icon {
  display: grid;
  flex: 0 0 auto;
  place-items: center;
  width: 36px;
  height: 36px;
  border-radius: 11px;
  font-size: 15px;
  font-weight: 800;
}

.bili-channel-copy {
  display: flex;
  flex-direction: column;
  min-width: 0;
  line-height: 1.4;
}

.bili-channel-copy strong {
  overflow: hidden;
  color: #18191c;
  font-size: 12px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.bili-channel-copy small {
  color: #9499a0;
  font-size: 10px;
  white-space: nowrap;
}

.bili-feed-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  margin-top: 22px;
}

.bili-feed-tabs {
  display: flex;
  align-items: center;
  gap: 19px;
}

.bili-feed-tabs button {
  position: relative;
  padding: 0 0 9px;
  border: 0;
  background: transparent;
  color: #61666d;
  font-size: 16px;
  font-weight: 600;
}

.bili-feed-tabs button:hover,
.bili-feed-tabs button.is-active {
  color: var(--accent);
}

.bili-feed-tabs button.is-active {
  font-weight: 800;
}

.bili-feed-tabs button.is-active::after {
  content: "";
  position: absolute;
  right: 0;
  bottom: 0;
  left: 0;
  height: 3px;
  border-radius: 3px;
  background: var(--accent);
}

.bili-feed-divider {
  width: 1px;
  height: 14px;
  background: #e3e5e7;
}

.bili-feed-count {
  padding-bottom: 9px;
  color: #9499a0;
  font-size: 11px;
}

.bili-feed-context {
  display: flex;
  align-items: center;
  gap: 9px;
  color: #9499a0;
  font-size: 11px;
}

.bili-feed-context strong {
  color: #61666d;
}

.bili-feed-context button {
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--accent);
  font-size: 11px;
}

.bili-page-intro {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  margin: 7px 0 14px;
  padding: 14px 16px;
  border-radius: 8px;
  background: linear-gradient(100deg, #f4fbff 0%, #ffffff 70%);
}

.bili-page-intro h1 {
  color: #18191c;
  font-size: 19px;
  font-weight: 700;
  line-height: 1.35;
}

.bili-page-intro p {
  margin-top: 4px;
  color: #9499a0;
  font-size: 11px;
}

.bili-intro-chip {
  flex: 0 0 auto;
  padding: 4px 10px;
  border-radius: 999px;
  background: #e6f8ff;
  color: var(--accent);
  font-size: 11px;
  font-weight: 600;
}

.bili-content-layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 290px;
  align-items: start;
  gap: 24px;
}

.bili-feed {
  min-width: 0;
}

.bili-video-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 23px 15px;
  align-items: start;
}

.bili-video-card {
  min-width: 0;
}

.bili-thumb {
  position: relative;
  display: block;
  overflow: hidden;
  aspect-ratio: 16 / 9;
  border-radius: 8px;
  background: #f1f2f3;
}

.bili-thumb img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  transition: transform 0.4s ease;
}

.bili-thumb:hover img {
  transform: scale(1.035);
}

.bili-thumb-shade {
  position: absolute;
  inset: 0;
  background: linear-gradient(180deg, transparent 55%, rgba(0, 0, 0, 0.38) 100%);
}

.bili-thumb-views,
.bili-thumb-duration {
  position: absolute;
  bottom: 7px;
  z-index: 2;
  color: #ffffff;
  font-size: 10px;
  line-height: 1.3;
}

.bili-thumb-views {
  left: 8px;
  display: inline-flex;
  align-items: center;
  gap: 3px;
}

.bili-thumb-views svg {
  width: 10px;
  height: 10px;
  fill: currentColor;
}

.bili-thumb-duration {
  right: 8px;
  padding: 1px 4px;
  border-radius: 3px;
  background: rgba(0, 0, 0, 0.32);
}

.bili-card-body {
  padding: 9px 2px 0;
}

.bili-card-body h2 {
  display: -webkit-box;
  min-height: 2.9em;
  overflow: hidden;
  color: #18191c;
  font-size: 14px;
  font-weight: 500;
  line-height: 1.45;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}

.bili-card-body h2 a:hover {
  color: var(--accent);
}

.bili-card-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 5px;
  margin-top: 7px;
  color: #9499a0;
  font-size: 10px;
}

.bili-card-category {
  padding: 1px 4px;
  border: 1px solid #e3e5e7;
  border-radius: 3px;
  color: #9499a0;
  font-size: 9px;
  line-height: 1.4;
}

.bili-card-author {
  display: flex;
  align-items: center;
  gap: 5px;
  margin-top: 6px;
  color: #9499a0;
  font-size: 10px;
}

.bili-author-avatar {
  display: grid;
  flex: 0 0 auto;
  place-items: center;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  color: #ffffff;
  font-size: 8px;
  font-weight: 700;
}

.bili-feed-ad {
  grid-column: 1 / -1;
  margin: 8px 0 3px;
}

.bili-side {
  position: sticky;
  top: 82px;
  min-width: 0;
}

.bili-rank-card {
  padding: 16px 15px 13px;
  border: 1px solid #eef0f2;
  border-radius: 10px;
  background: #ffffff;
}

.bili-rank-head {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 10px;
}

.bili-rank-head h2 {
  color: #18191c;
  font-size: 18px;
  font-weight: 700;
  line-height: 1.25;
}

.bili-rank-head > span {
  color: #9499a0;
  font-size: 10px;
}

.bili-rank-list {
  display: grid;
  gap: 2px;
}

.bili-rank-item {
  display: flex;
  align-items: flex-start;
  gap: 9px;
  padding: 8px 2px;
  border-radius: 5px;
}

.bili-rank-item:hover {
  background: #f6fbff;
}

.bili-rank-num {
  flex: 0 0 auto;
  width: 18px;
  padding-top: 1px;
  color: #9499a0;
  font-size: 13px;
  font-weight: 800;
  text-align: center;
}

.bili-rank-num.is-top {
  color: var(--accent);
}

.bili-rank-num.is-top:first-child {
  color: var(--accent-2);
}

.bili-rank-copy {
  display: flex;
  flex-direction: column;
  min-width: 0;
  line-height: 1.45;
}

.bili-rank-copy strong {
  display: -webkit-box;
  overflow: hidden;
  color: #18191c;
  font-size: 12px;
  font-weight: 500;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}

.bili-rank-item:hover strong {
  color: var(--accent);
}

.bili-rank-copy small {
  margin-top: 3px;
  overflow: hidden;
  color: #9499a0;
  font-size: 10px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.bili-side-note {
  display: flex;
  align-items: flex-start;
  gap: 9px;
  margin-top: 12px;
  padding: 13px;
  border-radius: 10px;
  background: #f4fbff;
}

.bili-side-note-icon {
  display: grid;
  flex: 0 0 auto;
  place-items: center;
  width: 19px;
  height: 19px;
  border-radius: 50%;
  background: var(--accent);
  color: #ffffff;
  font-family: Georgia, serif;
  font-size: 13px;
  font-weight: 700;
  font-style: italic;
  line-height: 1;
}

.bili-side-note strong {
  color: #27647a;
  font-size: 11px;
}

.bili-side-note p {
  margin-top: 4px;
  color: #768f99;
  font-size: 10px;
  line-height: 1.7;
}

.bili-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  min-height: 280px;
  padding: 42px 20px;
  border: 1px solid #eef0f2;
  border-radius: 10px;
  color: #9499a0;
  text-align: center;
}

.bili-state strong {
  color: #333333;
  font-size: 16px;
}

.bili-state p {
  margin: 6px 0 14px;
  font-size: 12px;
}

.bili-state button,
.bili-state-link {
  min-height: 34px;
  padding: 0 16px;
  border: 1px solid var(--accent);
  border-radius: 6px;
  background: #ffffff;
  color: var(--accent);
  font-size: 12px;
  font-weight: 600;
}

.bili-state button:hover,
.bili-state-link:hover {
  background: var(--accent);
  color: #ffffff;
}

.bili-state-link {
  display: inline-flex;
  align-items: center;
}

.bili-empty {
  min-height: 340px;
}

.bili-empty-mark {
  display: grid;
  place-items: center;
  width: 54px;
  height: 54px;
  margin-bottom: 12px;
  border-radius: 16px;
  background: var(--accent-soft);
  color: var(--accent);
  font-size: 30px;
  font-weight: 900;
}

.bili-home-skeleton {
  display: grid;
  gap: 20px;
}

.bili-skeleton-hero {
  height: 330px;
  border-radius: 10px;
}

.bili-skeleton-channels {
  display: grid;
  grid-template-columns: repeat(6, 1fr);
  gap: 10px;
}

.bili-skeleton-channel {
  height: 54px;
  border-radius: 8px;
}

.bili-skeleton-grid {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 22px 16px;
}

.bili-skeleton-thumb {
  aspect-ratio: 16 / 9;
  border-radius: 8px;
}

.bili-skeleton-line {
  width: 88%;
  height: 12px;
  margin-top: 10px;
}

.bili-skeleton-line.short {
  width: 52%;
  margin-top: 8px;
}

@media (max-width: 1200px) {
  .bili-channel-grid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }

  .bili-video-grid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }

  .bili-skeleton-grid {
    grid-template-columns: repeat(3, 1fr);
  }
}

@media (max-width: 1020px) {
  .bili-content-layout {
    grid-template-columns: 1fr;
  }

  .bili-side {
    position: static;
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    gap: 14px;
    align-items: start;
  }

  .bili-side-note {
    margin-top: 0;
  }

  .bili-video-grid {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }

  .bili-skeleton-grid {
    grid-template-columns: repeat(4, 1fr);
  }
}

@media (max-width: 820px) {
  .bili-home-container {
    width: calc(100% - 28px);
  }

  .bili-hero-section {
    grid-template-columns: 1fr;
    min-height: auto;
  }

  .bili-hero-main {
    aspect-ratio: 16 / 7;
  }

  .bili-hero-side {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    grid-template-rows: none;
  }

  .bili-hero-side-card {
    aspect-ratio: 16 / 7;
  }

  .bili-video-grid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }

  .bili-skeleton-grid {
    grid-template-columns: repeat(3, 1fr);
  }
}

@media (max-width: 620px) {
  .bili-home {
    padding-top: 12px;
  }

  .bili-hero-main {
    aspect-ratio: 16 / 8.5;
  }

  .bili-hero-side {
    display: none;
  }

  .bili-channel-section {
    margin-top: 14px;
    padding: 12px;
  }

  .bili-channel-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .bili-channel {
    padding: 3px 2px;
  }

  .bili-channel-icon {
    width: 31px;
    height: 31px;
    border-radius: 9px;
    font-size: 13px;
  }

  .bili-feed-head {
    margin-top: 17px;
  }

  .bili-feed-tabs {
    gap: 15px;
  }

  .bili-page-intro {
    margin-bottom: 11px;
    padding: 11px 12px;
  }

  .bili-page-intro h1 {
    font-size: 17px;
  }

  .bili-video-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 18px 10px;
  }

  .bili-card-body h2 {
    font-size: 13px;
  }

  .bili-card-author {
    display: none;
  }

  .bili-side {
    display: block;
  }

  .bili-side-note {
    margin-top: 12px;
  }

  .bili-skeleton-grid {
    grid-template-columns: repeat(2, 1fr);
  }

  .bili-skeleton-channels {
    grid-template-columns: repeat(3, 1fr);
  }

  .bili-hero-cta {
    right: 9px;
    bottom: 9px;
    padding: 5px 9px;
    font-size: 10px;
  }

  .bili-hero-caption {
    bottom: 30px;
    left: 13px;
    width: calc(100% - 105px);
  }

  .bili-hero-caption strong {
    font-size: 18px;
  }

  .bili-hero-caption small {
    display: none;
  }
}

@media (max-width: 390px) {
  .bili-video-grid {
    grid-template-columns: 1fr;
  }

  .bili-skeleton-grid {
    grid-template-columns: 1fr;
  }
}
</style>
