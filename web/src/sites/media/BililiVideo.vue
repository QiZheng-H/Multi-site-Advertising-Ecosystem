<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import type { ContentDetailResponse, ContentSummary } from '../../types';
import { apiGet, errorMessage } from '../../lib/api';
import { formatDateTime, formatDuration, formatShortDate } from '../../lib/format';
import { SITE_CONFIG, topicLabel } from '../../lib/siteConfig';
import { toast } from '../../lib/toast';
import AdSlot from '../../components/AdSlot.vue';

const route = useRoute();
const contentId = computed(() => String(route.params.contentId || ''));
const data = ref<ContentDetailResponse | null>(null);
const loading = ref(true);
const error = ref('');
const liked = ref(false);
const favorited = ref(false);
const followed = ref(false);

const content = computed(() => data.value?.content || null);
const related = computed(() => data.value?.related || []);
const paragraphs = computed(() =>
  (content.value?.body || '')
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean),
);
const author = computed(() =>
  String(content.value?.meta?.author || content.value?.meta?.uploader || 'bilili 创作者'),
);
const topic = computed(() =>
  content.value ? content.value.topicLabel || topicLabel(content.value.topicId) : '',
);

const viewCountBase = computed(() => 8200 + hashText(contentId.value) % 178000);
const likeCountBase = computed(() => 260 + hashText(`${contentId.value}-like`) % 6800);
const favCountBase = computed(() => 180 + hashText(`${contentId.value}-fav`) % 3900);
const viewLabel = computed(() => countLabel(viewCountBase.value));
const likeCount = computed(() => countLabel(likeCountBase.value + (liked.value ? 1 : 0)));
const favCount = computed(() => countLabel(favCountBase.value + (favorited.value ? 1 : 0)));

async function load(): Promise<void> {
  loading.value = true;
  error.value = '';
  try {
    data.value = await apiGet<ContentDetailResponse>('bilili', `/api/content/${encodeURIComponent(contentId.value)}`);
  } catch (err) {
    error.value = errorMessage(err);
  } finally {
    loading.value = false;
  }
}

watch(
  contentId,
  () => {
    liked.value = false;
    favorited.value = false;
    followed.value = false;
    void load();
  },
  { immediate: true },
);

function hashText(text: string): number {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return Math.abs(hash);
}

function countLabel(value: number): string {
  return value >= 10000 ? `${(value / 10000).toFixed(1)}万` : String(value);
}

function authorOf(item: ContentSummary): string {
  return String(item.meta?.author || item.meta?.uploader || 'bilili 创作者');
}

function durationOf(item: ContentSummary): string {
  const seconds = Number(item.meta?.durationSeconds || 0);
  return seconds ? formatDuration(seconds) : '';
}

function avatarColor(name: string): string {
  const palette = ['#ff9292', '#7bd2ef', '#89c88b', '#f3b45a', '#a39bef', '#f38bb2'];
  return palette[hashText(name) % palette.length];
}

function showPlayerNotice(): void {
  toast('课程演示：视频素材未接入，当前播放区展示视频封面。', 'info');
}

async function copyPageLink(): Promise<void> {
  try {
    await navigator.clipboard.writeText(window.location.href);
    toast('视频链接已复制', 'success');
  } catch {
    toast('复制失败，请手动复制浏览器地址栏链接', 'error');
  }
}

function toggleLike(): void {
  liked.value = !liked.value;
}

function toggleFavorite(): void {
  favorited.value = !favorited.value;
}
</script>

<template>
  <div class="bili-video-page">
    <div class="bili-video-container">
      <nav class="bv-crumbs" aria-label="面包屑">
        <RouterLink to="/">bilili</RouterLink>
        <span>›</span>
        <RouterLink v-if="content" :to="SITE_CONFIG.bilili.topicRoute(content.topicId)">{{ topic }}</RouterLink>
        <span v-else>›</span>
        <template v-if="content">
          <span>›</span>
          <span class="current">视频</span>
        </template>
      </nav>

      <div v-if="error" class="bv-state">
        <strong>视频详情没有加载出来</strong>
        <p>{{ error }}</p>
        <button type="button" @click="load">重新加载</button>
      </div>

      <div v-else-if="loading" class="bv-loading">
        <div class="skeleton bv-skeleton-title" />
        <div class="bv-loading-layout">
          <div class="skeleton bv-skeleton-player" />
          <div class="skeleton bv-skeleton-side" />
        </div>
      </div>

      <template v-else-if="content">
        <header class="bv-title-block">
          <h1>{{ content.title }}</h1>
          <div class="bv-title-meta">
            <span>{{ content.subtitle }}</span>
            <span>{{ content.category }}</span>
            <span>{{ viewLabel }}播放</span>
            <span>{{ content.meta?.publishedAt ? formatDateTime(content.meta.publishedAt) : '近期发布' }}</span>
          </div>
        </header>

        <div class="bv-layout">
          <main class="bv-main">
            <section class="bv-player" aria-label="视频封面预览">
              <img :src="content.coverUrl" :alt="content.title" />
              <span class="bv-player-shade" aria-hidden="true" />
              <span class="bv-player-mark">课程演示 · 视频封面预览</span>
              <button type="button" class="bv-play" aria-label="播放视频" @click="showPlayerNotice">
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m8 4 12 8-12 8z" /></svg>
              </button>
              <div class="bv-player-controls" aria-hidden="true">
                <div class="bv-progress"><span /></div>
                <div class="bv-control-row">
                  <span class="bv-control-play">▶</span>
                  <span>0:00</span>
                  <span class="bv-control-time">{{ formatDuration(Number(content.meta?.durationSeconds || 0)) }}</span>
                  <span class="bv-control-spacer" />
                  <span class="bv-control-icons">弹幕 · 清晰度 · 全屏</span>
                </div>
              </div>
            </section>

            <div class="bv-toolbar">
              <div class="bv-toolbar-meta">
                <span class="bv-toolbar-series">{{ content.subtitle }}</span>
                <span>{{ topic }}</span>
              </div>
              <div class="bv-toolbar-actions">
                <button type="button" :class="{ 'is-active': liked }" :aria-pressed="liked" @click="toggleLike">
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M7 10v10H4V10zM7 10l4-7c1.5 0 2.5 1.1 2.2 2.6L12.6 9H18a2 2 0 0 1 2 2.4l-1.4 6.8A2 2 0 0 1 16.6 20H7" />
                  </svg>
                  赞 {{ likeCount }}
                </button>
                <button type="button" :class="{ 'is-active': favorited }" :aria-pressed="favorited" @click="toggleFavorite">
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="m12 3 2.7 5.5 6 .9-4.3 4.2 1 6-5.4-2.8-5.4 2.8 1-6L3.3 9.4l6-.9z" />
                  </svg>
                  收藏 {{ favCount }}
                </button>
                <button type="button" @click="copyPageLink">
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <circle cx="18" cy="5" r="2.5" />
                    <circle cx="6" cy="12" r="2.5" />
                    <circle cx="18" cy="19" r="2.5" />
                    <path d="m8.2 10.8 7.6-4.5M8.2 13.2l7.6 4.5" />
                  </svg>
                  分享
                </button>
              </div>
            </div>

            <section class="bv-info-card">
              <div class="bv-info-head">
                <h2>简介</h2>
                <span>{{ viewLabel }}播放 · {{ content.meta?.publishedAt ? formatShortDate(content.meta.publishedAt) : '近期' }}</span>
              </div>
              <p class="bv-summary">{{ content.summary }}</p>
              <div class="detail-body bv-body">
                <p v-for="(paragraph, index) in paragraphs" :key="index">{{ paragraph }}</p>
              </div>
              <div class="bv-tags">
                <RouterLink :to="SITE_CONFIG.bilili.topicRoute(content.topicId)"># {{ topic }}</RouterLink>
                <span># {{ content.subtitle }}</span>
                <span># {{ content.category }}</span>
              </div>
            </section>

            <AdSlot
              :site="'bilili'"
              :content-id="content.id"
              slot-id="bilili_video"
              class="bv-ad"
            />
          </main>

          <aside class="bv-side" aria-label="作者与接下来播放">
            <section class="bv-uploader-card">
              <div class="bv-uploader-head">
                <span class="bv-uploader-avatar" :style="{ background: avatarColor(author) }">
                  {{ author.slice(0, 1) }}
                </span>
                <div>
                  <strong>{{ author }}</strong>
                  <small>{{ content.subtitle }} · UP 主</small>
                </div>
              </div>
              <p>持续分享「{{ topic }}」主题的视频内容。</p>
              <button type="button" class="bv-follow" :class="{ 'is-followed': followed }" @click="followed = !followed">
                {{ followed ? '已关注' : '关注 UP 主' }}
              </button>
            </section>

            <section class="bv-next-card">
              <header class="bv-next-head">
                <h2>接下来播放</h2>
                <span>同主题推荐</span>
              </header>
              <div v-if="related.length" class="bv-next-list">
                <RouterLink
                  v-for="item in related"
                  :key="item.id"
                  :to="SITE_CONFIG.bilili.contentRoute(item)"
                  class="bv-next-item"
                >
                  <span class="bv-next-thumb">
                    <img :src="item.coverUrl" :alt="item.title" loading="lazy" />
                    <small v-if="durationOf(item)">{{ durationOf(item) }}</small>
                  </span>
                  <span class="bv-next-copy">
                    <strong>{{ item.title }}</strong>
                    <small>{{ authorOf(item) }}</small>
                  </span>
                </RouterLink>
              </div>
              <p v-else class="bv-next-empty">这个主题暂时没有更多视频。</p>
            </section>
          </aside>
        </div>
      </template>
    </div>
  </div>
</template>

<style scoped>
.bili-video-page {
  padding: 14px 0 30px;
  background: #ffffff;
}

.bili-video-container {
  width: min(1360px, calc(100% - 48px));
  margin-inline: auto;
}

.bv-crumbs {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 7px;
  margin-bottom: 10px;
  color: #9499a0;
  font-size: 11px;
}

.bv-crumbs a {
  color: #61666d;
}

.bv-crumbs a:hover {
  color: var(--accent);
}

.bv-crumbs .current {
  color: #333333;
}

.bv-title-block {
  margin-bottom: 14px;
}

.bv-title-block h1 {
  color: #18191c;
  font-size: clamp(21px, 2vw, 27px);
  font-weight: 700;
  line-height: 1.4;
  letter-spacing: -0.01em;
}

.bv-title-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 5px 14px;
  margin-top: 8px;
  color: #9499a0;
  font-size: 11px;
}

.bv-title-meta span:first-child {
  color: #61666d;
}

.bv-layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 336px;
  align-items: start;
  gap: 22px;
}

.bv-main {
  min-width: 0;
}

.bv-player {
  position: relative;
  overflow: hidden;
  aspect-ratio: 16 / 9;
  border-radius: 10px;
  background: #0c0d0f;
  box-shadow: 0 14px 32px -22px rgba(0, 0, 0, 0.65);
}

.bv-player > img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.bv-player-shade {
  position: absolute;
  inset: 0;
  background: linear-gradient(180deg, rgba(0, 0, 0, 0.12), transparent 35%, rgba(0, 0, 0, 0.45) 100%);
}

.bv-player-mark {
  position: absolute;
  top: 12px;
  left: 12px;
  padding: 4px 9px;
  border-radius: 4px;
  background: rgba(0, 0, 0, 0.5);
  color: #ffffff;
  font-size: 10px;
  backdrop-filter: blur(5px);
}

.bv-play {
  position: absolute;
  top: 50%;
  left: 50%;
  display: grid;
  place-items: center;
  width: 68px;
  height: 68px;
  border: 2px solid rgba(255, 255, 255, 0.8);
  border-radius: 50%;
  background: rgba(0, 0, 0, 0.28);
  color: #ffffff;
  transform: translate(-50%, -50%);
  backdrop-filter: blur(5px);
  transition: background 0.2s, border-color 0.2s, transform 0.2s;
}

.bv-play:hover {
  border-color: #ffffff;
  background: rgba(0, 174, 236, 0.84);
  transform: translate(-50%, -50%) scale(1.04);
}

.bv-play svg {
  width: 28px;
  height: 28px;
  margin-left: 3px;
  fill: currentColor;
}

.bv-player-controls {
  position: absolute;
  right: 0;
  bottom: 0;
  left: 0;
  padding: 0 14px 9px;
  color: rgba(255, 255, 255, 0.9);
  font-size: 10px;
}

.bv-progress {
  height: 3px;
  overflow: hidden;
  border-radius: 3px;
  background: rgba(255, 255, 255, 0.28);
}

.bv-progress span {
  display: block;
  width: 32%;
  height: 100%;
  border-radius: inherit;
  background: var(--accent);
}

.bv-control-row {
  display: flex;
  align-items: center;
  gap: 9px;
  padding-top: 6px;
}

.bv-control-play {
  font-size: 11px;
}

.bv-control-spacer {
  flex: 1;
}

.bv-control-icons {
  opacity: 0.8;
}

.bv-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  padding: 11px 2px 12px;
  border-bottom: 1px solid #eef0f2;
}

.bv-toolbar-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 7px;
  color: #9499a0;
  font-size: 11px;
}

.bv-toolbar-series {
  padding: 3px 8px;
  border-radius: 4px;
  background: var(--accent-soft);
  color: var(--accent);
  font-weight: 600;
}

.bv-toolbar-actions {
  display: flex;
  align-items: center;
  gap: 5px;
  flex: 0 0 auto;
}

.bv-toolbar-actions button {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-height: 32px;
  padding: 0 9px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: #61666d;
  font-size: 11px;
  white-space: nowrap;
}

.bv-toolbar-actions button:hover {
  background: #f4f5f6;
  color: var(--accent);
}

.bv-toolbar-actions button.is-active {
  color: var(--accent);
  font-weight: 600;
}

.bv-toolbar-actions svg {
  width: 16px;
  height: 16px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.7;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.bv-toolbar-actions button.is-active svg {
  fill: currentColor;
}

.bv-info-card {
  padding: 16px 2px 0;
}

.bv-info-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
}

.bv-info-head h2 {
  color: #18191c;
  font-size: 16px;
  font-weight: 700;
}

.bv-info-head span {
  color: #9499a0;
  font-size: 10px;
}

.bv-summary {
  margin-top: 10px;
  padding: 10px 12px;
  border-left: 3px solid var(--accent);
  border-radius: 0 6px 6px 0;
  background: #f5fbff;
  color: #48606b;
  font-size: 12px;
  line-height: 1.7;
}

.bv-body {
  margin-top: 14px;
  color: #42464c;
  font-size: 13px;
  line-height: 1.9;
}

.bv-body p + p {
  margin-top: 9px;
}

.bv-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 7px;
  margin-top: 14px;
}

.bv-tags a,
.bv-tags span {
  padding: 4px 9px;
  border-radius: 999px;
  background: #f6f7f8;
  color: #61666d;
  font-size: 10px;
}

.bv-tags a:hover {
  background: var(--accent-soft);
  color: var(--accent);
}

.bv-ad {
  margin: 22px 0 0;
}

.bv-side {
  position: sticky;
  top: 82px;
  min-width: 0;
}

.bv-uploader-card,
.bv-next-card {
  border: 1px solid #eef0f2;
  border-radius: 10px;
  background: #ffffff;
}

.bv-uploader-card {
  padding: 14px;
}

.bv-uploader-head {
  display: flex;
  align-items: center;
  gap: 10px;
}

.bv-uploader-avatar {
  display: grid;
  flex: 0 0 auto;
  place-items: center;
  width: 42px;
  height: 42px;
  border-radius: 50%;
  color: #ffffff;
  font-size: 17px;
  font-weight: 700;
}

.bv-uploader-head > div {
  display: flex;
  flex-direction: column;
  min-width: 0;
  line-height: 1.45;
}

.bv-uploader-head strong {
  color: #18191c;
  font-size: 13px;
}

.bv-uploader-head small {
  overflow: hidden;
  color: #9499a0;
  font-size: 10px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.bv-uploader-card p {
  margin-top: 9px;
  color: #9499a0;
  font-size: 11px;
  line-height: 1.65;
}

.bv-follow {
  width: 100%;
  min-height: 34px;
  margin-top: 10px;
  border: 0;
  border-radius: 6px;
  background: var(--accent);
  color: #ffffff;
  font-size: 12px;
  font-weight: 600;
}

.bv-follow:hover {
  background: var(--accent-strong);
}

.bv-follow.is-followed {
  background: #f1f2f3;
  color: #61666d;
}

.bv-next-card {
  margin-top: 12px;
  padding: 14px 12px 8px;
}

.bv-next-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 5px;
  padding: 0 2px;
}

.bv-next-head h2 {
  color: #18191c;
  font-size: 14px;
  font-weight: 700;
}

.bv-next-head span {
  color: #9499a0;
  font-size: 9px;
}

.bv-next-list {
  display: grid;
}

.bv-next-item {
  display: flex;
  align-items: flex-start;
  gap: 9px;
  padding: 8px 2px;
  border-radius: 6px;
}

.bv-next-item:hover {
  background: #f8fbfd;
}

.bv-next-thumb {
  position: relative;
  display: block;
  flex: 0 0 auto;
  width: 122px;
  overflow: hidden;
  aspect-ratio: 16 / 9;
  border-radius: 6px;
  background: #f1f2f3;
}

.bv-next-thumb img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.bv-next-thumb small {
  position: absolute;
  right: 4px;
  bottom: 4px;
  padding: 1px 4px;
  border-radius: 3px;
  background: rgba(0, 0, 0, 0.45);
  color: #ffffff;
  font-size: 9px;
}

.bv-next-copy {
  display: flex;
  flex-direction: column;
  min-width: 0;
  line-height: 1.45;
}

.bv-next-copy strong {
  display: -webkit-box;
  overflow: hidden;
  color: #18191c;
  font-size: 11px;
  font-weight: 500;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}

.bv-next-item:hover strong {
  color: var(--accent);
}

.bv-next-copy small {
  margin-top: 4px;
  overflow: hidden;
  color: #9499a0;
  font-size: 9px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.bv-next-empty {
  padding: 12px 4px;
  color: #9499a0;
  font-size: 11px;
}

.bv-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  min-height: 300px;
  padding: 40px 20px;
  border: 1px solid #eef0f2;
  border-radius: 10px;
  color: #9499a0;
  text-align: center;
}

.bv-state strong {
  color: #333333;
  font-size: 16px;
}

.bv-state p {
  margin: 6px 0 14px;
  font-size: 12px;
}

.bv-state button {
  min-height: 34px;
  padding: 0 16px;
  border: 1px solid var(--accent);
  border-radius: 6px;
  background: #ffffff;
  color: var(--accent);
  font-size: 12px;
  font-weight: 600;
}

.bv-state button:hover {
  background: var(--accent);
  color: #ffffff;
}

.bv-loading {
  display: grid;
  gap: 14px;
}

.bv-skeleton-title {
  width: 58%;
  height: 31px;
}

.bv-loading-layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 336px;
  gap: 22px;
}

.bv-skeleton-player {
  aspect-ratio: 16 / 9;
  border-radius: 10px;
}

.bv-skeleton-side {
  height: 300px;
  border-radius: 10px;
}

@media (max-width: 1020px) {
  .bv-layout {
    grid-template-columns: 1fr;
  }

  .bv-side {
    position: static;
    display: grid;
    grid-template-columns: 1fr 1fr;
    align-items: start;
    gap: 12px;
  }

  .bv-next-card {
    margin-top: 0;
  }

  .bv-next-list {
    grid-template-columns: 1fr;
  }

  .bv-loading-layout {
    grid-template-columns: 1fr;
  }

  .bv-skeleton-side {
    height: 160px;
  }
}

@media (max-width: 760px) {
  .bili-video-container {
    width: calc(100% - 28px);
  }

  .bv-player {
    border-radius: 0;
    margin-inline: -14px;
  }

  .bv-play {
    width: 54px;
    height: 54px;
  }

  .bv-play svg {
    width: 22px;
    height: 22px;
  }

  .bv-toolbar {
    align-items: flex-start;
    flex-direction: column;
    gap: 4px;
  }

  .bv-toolbar-actions {
    width: 100%;
    justify-content: space-between;
  }

  .bv-toolbar-actions button {
    padding-inline: 5px;
  }

  .bv-side {
    display: block;
  }

  .bv-next-card {
    margin-top: 12px;
  }

  .bv-info-head {
    align-items: flex-start;
    flex-direction: column;
    gap: 2px;
  }

  .bv-title-meta {
    gap: 4px 9px;
  }
}

@media (max-width: 460px) {
  .bv-next-thumb {
    width: 112px;
  }
}
</style>
