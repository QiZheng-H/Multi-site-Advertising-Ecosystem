<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import type { ContentSite } from '../../lib/format';
import type { ContentDetailResponse } from '../../types';
import { apiGet, errorMessage } from '../../lib/api';
import { SITE_CONFIG, topicLabel } from '../../lib/siteConfig';
import { formatDateTime } from '../../lib/format';
import AdSlot from '../../components/AdSlot.vue';

const route = useRoute();
const site = computed(() => route.meta.context as ContentSite);
const config = computed(() => SITE_CONFIG[site.value]);
const contentId = computed(() => String(route.params.contentId || ''));
const data = ref<ContentDetailResponse | null>(null);
const loading = ref(true);
const error = ref('');

const content = computed(() => data.value?.content || null);
const slotId = computed(() => (site.value === 'bilili' ? 'bilili_video' : 'weibobo_post'));
const paragraphs = computed(() => (content.value?.body || '').split(/\n+/).map((line) => line.trim()).filter(Boolean));
const typeLabel = computed(() => (site.value === 'bilili' ? '视频' : '图文'));

async function load(): Promise<void> {
  loading.value = true;
  error.value = '';
  try {
    data.value = await apiGet<ContentDetailResponse>(site.value, `/api/content/${encodeURIComponent(contentId.value)}`);
  } catch (err) {
    error.value = errorMessage(err);
  } finally {
    loading.value = false;
  }
}

watch([site, contentId], () => void load(), { immediate: true });
</script>

<template>
  <div class="media-detail">
    <div class="site-container detail-wrap">
      <div v-if="error" class="detail-error">{{ error }} <button type="button" @click="load">重试</button></div>
      <div v-else-if="loading" class="detail-loading">正在加载内容…</div>
      <template v-else-if="content">
        <nav class="detail-crumbs">
          <RouterLink to="/">首页</RouterLink>
          <span>/</span>
          <RouterLink :to="config.topicRoute(content.topicId)">{{ content.topicLabel || topicLabel(content.topicId) }}</RouterLink>
          <span>/</span>
          <span>{{ typeLabel }}</span>
        </nav>
        <article class="detail-article">
          <header class="detail-head">
            <div class="detail-eyebrow">{{ content.category }} · {{ content.topicLabel }}</div>
            <h1>{{ content.title }}</h1>
            <p class="detail-subtitle">{{ content.subtitle }}</p>
            <div class="detail-byline">
              <span>{{ content.meta?.author || content.meta?.uploader || '知投媒体' }}</span>
              <span v-if="content.meta?.publishedAt">{{ formatDateTime(content.meta.publishedAt) }}</span>
              <span v-if="site === 'bilili' && content.meta?.durationSeconds">{{ Math.round(Number(content.meta.durationSeconds)) }} 秒视频</span>
            </div>
          </header>
          <div class="detail-cover">
            <img :src="content.coverUrl" :alt="content.title" />
            <span v-if="site === 'bilili'" class="play-badge">▶ 视频内容</span>
          </div>
          <div class="detail-summary">{{ content.summary }}</div>
          <div class="detail-body">
            <p v-for="(paragraph, index) in paragraphs" :key="index">{{ paragraph }}</p>
          </div>
        </article>

        <AdSlot :site="site" :content-id="content.id" :slot-id="slotId" class="detail-ad" />

        <section v-if="data?.related?.length" class="detail-related">
          <h2>更多{{ content.topicLabel }}内容</h2>
          <div class="related-grid">
            <RouterLink v-for="item in data.related" :key="item.id" :to="config.contentRoute(item)" class="related-card">
              <img :src="item.coverUrl" :alt="item.title" loading="lazy" />
              <span>{{ item.title }}</span>
            </RouterLink>
          </div>
        </section>
      </template>
    </div>
  </div>
</template>

<style scoped>
.detail-wrap { max-width: 900px; padding-top: 30px; }
.detail-crumbs { display: flex; gap: 8px; color: var(--muted); font-size: 12px; margin-bottom: 24px; }
.detail-crumbs a { color: var(--accent-strong); text-decoration: none; }
.detail-article { border-bottom: 1px solid var(--line); padding-bottom: 20px; }
.detail-eyebrow { color: var(--accent); letter-spacing: .12em; font-size: 12px; text-transform: uppercase; }
.detail-head h1 { margin: 12px 0 10px; font-family: var(--font-display); font-size: clamp(28px, 4vw, 42px); line-height: 1.3; }
.detail-subtitle { margin: 0 0 14px; color: var(--ink-soft); font-size: 17px; }
.detail-byline { display: flex; flex-wrap: wrap; gap: 14px; color: var(--muted); font-size: 12px; }
.detail-cover { position: relative; margin: 24px 0; border-radius: 18px; overflow: hidden; background: var(--surface-2); }
.detail-cover img { display: block; width: 100%; max-height: 520px; object-fit: cover; }
.play-badge { position: absolute; left: 18px; bottom: 18px; padding: 8px 14px; border-radius: 999px; background: rgba(0,0,0,.68); color: #fff; font-size: 13px; }
.detail-summary { padding: 16px 20px; border-left: 3px solid var(--accent); background: var(--accent-soft); border-radius: 0 12px 12px 0; color: var(--ink-soft); line-height: 1.8; }
.detail-body { margin-top: 24px; font-size: 17px; line-height: 2; color: var(--ink); }
.detail-body p { margin: 0 0 20px; white-space: pre-wrap; }
.detail-ad { margin: 30px 0; }
.detail-related h2 { font-size: 20px; margin: 26px 0 14px; }
.related-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 16px; }
.related-card { display: flex; flex-direction: column; gap: 8px; text-decoration: none; color: var(--ink); font-size: 13px; line-height: 1.5; }
.related-card img { width: 100%; aspect-ratio: 16 / 9; object-fit: cover; border-radius: 12px; }
.detail-error, .detail-loading { padding: 40px 0; color: var(--muted); }
@media (max-width: 700px) { .related-grid { grid-template-columns: 1fr; } }
</style>
