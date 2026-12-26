<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import type { ContentSite } from '../../lib/format';
import type { SiteContentResponse } from '../../types';
import { apiGet, errorMessage } from '../../lib/api';
import { SITE_CONFIG, TOPIC_LABELS, TOPIC_ORDER } from '../../lib/siteConfig';
import AdSlot from '../../components/AdSlot.vue';

const route = useRoute();
const site = computed(() => route.meta.context as ContentSite);
const config = computed(() => SITE_CONFIG[site.value]);
const topicId = computed(() => (typeof route.params.topicId === 'string' ? route.params.topicId : ''));
const data = ref<SiteContentResponse | null>(null);
const loading = ref(true);
const error = ref('');

const content = computed(() => data.value?.content || []);
const adSlotId = computed(() => (site.value === 'bilili' ? 'bilili_feed' : 'weibobo_feed'));
const adContentId = computed(() => content.value[0]?.id || '');
const topicTitle = computed(() => topicId.value ? TOPIC_LABELS[topicId.value] || topicId.value : '');

async function load(): Promise<void> {
  loading.value = true;
  error.value = '';
  try {
    const query = topicId.value ? `?topicId=${encodeURIComponent(topicId.value)}` : '';
    data.value = await apiGet<SiteContentResponse>(site.value, `/api/content${query}`);
  } catch (err) {
    error.value = errorMessage(err);
  } finally {
    loading.value = false;
  }
}

watch([site, topicId], () => void load(), { immediate: true });

function mediaLabel(type: string): string {
  return type === 'video' ? '视频' : '图文';
}
function durationLabel(seconds?: number): string {
  if (!seconds) return '';
  const total = Math.max(1, Math.round(seconds));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}
</script>

<template>
  <div class="media-home">
    <section class="media-hero">
      <div class="site-container">
        <div class="hero-eyebrow">知投 · 媒体会员站</div>
        <h1>{{ topicTitle || config.fullName }}</h1>
        <p>{{ topicTitle ? `正在查看「${topicTitle}」主题的${site === 'bilili' ? '视频' : '图文'}内容。` : config.tagline + '。' }}</p>
        <div class="topic-row">
          <RouterLink to="/" class="topic-chip" :class="{ 'is-active': !topicId }">全部</RouterLink>
          <RouterLink
            v-for="id in TOPIC_ORDER"
            :key="id"
            :to="`/topic/${id}`"
            class="topic-chip"
            :class="{ 'is-active': topicId === id }"
          >{{ TOPIC_LABELS[id] }}</RouterLink>
        </div>
      </div>
    </section>

    <div class="site-container">
      <div v-if="error" class="media-error">{{ error }} <button type="button" @click="load">重试</button></div>
      <div v-else-if="loading" class="media-loading">正在加载内容…</div>
      <div v-else-if="content.length === 0" class="media-empty">这个主题暂时没有内容，换一个主题看看吧。</div>
      <div v-else class="media-grid">
        <template v-for="(item, index) in content" :key="item.id">
          <article class="media-card">
            <RouterLink :to="config.contentRoute(item)" class="media-cover" :aria-label="item.title">
              <img :src="item.coverUrl" :alt="item.title" loading="lazy" />
              <span class="media-type">{{ mediaLabel(item.type) }}</span>
              <span v-if="item.type === 'video' && item.meta?.durationSeconds" class="media-duration">
                {{ durationLabel(Number(item.meta.durationSeconds)) }}
              </span>
            </RouterLink>
            <div class="media-copy">
              <div class="media-meta">{{ item.category }} · {{ item.topicLabel }}</div>
              <h2><RouterLink :to="config.contentRoute(item)">{{ item.title }}</RouterLink></h2>
              <p class="media-summary">{{ item.summary }}</p>
              <div class="media-author">{{ item.meta?.author || item.meta?.uploader || '知投媒体' }}</div>
            </div>
          </article>
          <AdSlot
            v-if="adContentId && index === 2"
            :site="site"
            :content-id="adContentId"
            :slot-id="adSlotId"
            class="media-ad"
          />
        </template>
      </div>
    </div>
  </div>
</template>

<style scoped>
.media-home { padding-bottom: 50px; }
.media-hero { padding: 46px 0 28px; border-bottom: 1px solid var(--line); margin-bottom: 30px; }
.hero-eyebrow { font-size: 11px; letter-spacing: .18em; text-transform: uppercase; color: var(--accent); }
.media-hero h1 { margin: 10px 0 8px; font-family: var(--font-display); font-size: clamp(30px, 4vw, 46px); }
.media-hero p { color: var(--ink-soft); margin: 0 0 18px; }
.topic-row { display: flex; flex-wrap: wrap; gap: 8px; }
.topic-chip { padding: 7px 13px; border: 1px solid var(--line); border-radius: 999px; font-size: 13px; color: var(--ink-soft); text-decoration: none; }
.topic-chip:hover, .topic-chip.is-active { border-color: var(--accent); background: var(--accent-soft); color: var(--accent-strong); }
.media-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 26px; align-items: start; }
.media-card { display: flex; flex-direction: column; overflow: hidden; border: 1px solid var(--line); border-radius: 18px; background: var(--surface); }
.media-cover { position: relative; display: block; aspect-ratio: 16 / 9; overflow: hidden; background: var(--surface-2); }
.media-cover img { width: 100%; height: 100%; object-fit: cover; transition: transform .4s ease; }
.media-cover:hover img { transform: scale(1.03); }
.media-type, .media-duration { position: absolute; bottom: 10px; padding: 3px 8px; border-radius: 6px; background: rgba(0,0,0,.64); color: #fff; font-size: 11px; }
.media-type { left: 10px; }
.media-duration { right: 10px; }
.media-copy { padding: 16px 18px 20px; }
.media-meta { font-size: 11px; letter-spacing: .08em; color: var(--accent); text-transform: uppercase; }
.media-copy h2 { margin: 8px 0; font-size: 20px; line-height: 1.45; }
.media-copy h2 a { color: var(--ink); text-decoration: none; }
.media-copy h2 a:hover { color: var(--accent-strong); }
.media-summary { margin: 0; color: var(--ink-soft); line-height: 1.7; font-size: 14px; }
.media-author { margin-top: 12px; color: var(--muted); font-size: 12px; }
.media-ad { grid-column: 1 / -1; margin: 6px 0; }
.media-error { padding: 20px; border: 1px solid var(--line); border-radius: 14px; }
.media-loading, .media-empty { padding: 50px 0; text-align: center; color: var(--muted); }
@media (max-width: 780px) { .media-grid { grid-template-columns: 1fr; } }
</style>
