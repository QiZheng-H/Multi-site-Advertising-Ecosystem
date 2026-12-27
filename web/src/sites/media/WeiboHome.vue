<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import type { SiteContentResponse } from '../../types';
import { apiGet, errorMessage } from '../../lib/api';
import { TOPIC_DESCRIPTIONS, topicLabel } from '../../lib/siteConfig';
import AdSlot from '../../components/AdSlot.vue';
import WeiboPostCard from './WeiboPostCard.vue';

const route = useRoute();
const topicId = computed(() => (typeof route.params.topicId === 'string' ? route.params.topicId : ''));
const keyword = computed(() => (typeof route.query.q === 'string' ? route.query.q.trim() : ''));
const hotMode = computed(() => route.query.sort === 'hot');
const data = ref<SiteContentResponse | null>(null);
const loading = ref(true);
const error = ref('');

const allContent = computed(() => data.value?.content || []);
const filteredContent = computed(() => {
  if (!keyword.value) return allContent.value;
  const needle = keyword.value.toLowerCase();
  return allContent.value.filter((item) =>
    [item.title, item.subtitle, item.summary, item.category, item.topicLabel, item.meta?.author, item.meta?.uploader]
      .filter(Boolean)
      .join(' ')
      .toLowerCase()
      .includes(needle),
  );
});
const visibleContent = computed(() => {
  const list = [...filteredContent.value];
  if (hotMode.value) list.sort((a, b) => hotScore(b.id) - hotScore(a.id));
  return list;
});

const adContentId = computed(() => visibleContent.value[0]?.id || allContent.value[0]?.id || '');
const topicName = computed(() => topicLabel(topicId.value));
const pageTitle = computed(() => {
  if (keyword.value) return `搜索「${keyword.value}」`;
  if (topicId.value) return `# ${topicName.value}`;
  if (hotMode.value) return '微博热门';
  return '微博推荐';
});
const pageHint = computed(() => {
  if (keyword.value) return `找到 ${visibleContent.value.length} 条相关微博`;
  if (topicId.value) return TOPIC_DESCRIPTIONS[topicId.value] || `正在浏览「${topicName.value}」主题`;
  if (hotMode.value) return '此刻大家都在看的内容 · 热度为演示数据';
  return '此刻发生，值得一刷';
});
const hasContext = computed(() => Boolean(keyword.value || topicId.value || hotMode.value));

const pinIndex = computed(() => {
  if (keyword.value || topicId.value || hotMode.value) return -1;
  return 0;
});
const adIndex = computed(() => Math.min(1, visibleContent.value.length - 1));

async function load(): Promise<void> {
  loading.value = true;
  error.value = '';
  try {
    const query = topicId.value ? `?topicId=${encodeURIComponent(topicId.value)}` : '';
    data.value = await apiGet<SiteContentResponse>('weibobo', `/api/content${query}`);
  } catch (err) {
    error.value = errorMessage(err);
  } finally {
    loading.value = false;
  }
}

watch(
  topicId,
  () => void load(),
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

function feedLink(hot: boolean): { path: string; query: Record<string, string> } {
  const query: Record<string, string> = {};
  if (keyword.value) query.q = keyword.value;
  if (hot) query.sort = 'hot';
  return { path: route.path, query };
}

</script>

<template>
  <div class="media-home weibo-home">
    <div class="wb-feed-header">
      <div class="wb-feed-tabs" aria-label="微博内容排序">
        <RouterLink :to="feedLink(false)" :class="{ 'is-active': !hotMode }">推荐</RouterLink>
        <RouterLink :to="feedLink(true)" :class="{ 'is-active': hotMode }">热门</RouterLink>
      </div>
      <span class="wb-feed-demo">演示数据 · 非实时内容</span>
    </div>

    <div v-if="hasContext" class="wb-result-head">
      <div>
        <span class="wb-result-kicker">WEIBO FEED</span>
        <h1>{{ pageTitle }}</h1>
        <p>{{ pageHint }}</p>
      </div>
      <RouterLink to="/">返回全部微博 →</RouterLink>
    </div>

    <div v-if="error" class="wb-state">
      <span class="wb-state-mark">微</span>
      <strong>微博内容没有加载出来</strong>
      <p>{{ error }}</p>
      <button type="button" @click="load">重新加载</button>
    </div>

    <div v-else-if="loading" class="wb-feed-skeleton" aria-label="正在加载微博">
      <div v-for="n in 3" :key="n" class="wb-skeleton-card">
        <div class="wb-skeleton-head">
          <div class="skeleton wb-skeleton-avatar" />
          <div>
            <div class="skeleton wb-skeleton-line short" />
            <div class="skeleton wb-skeleton-line tiny" />
          </div>
        </div>
        <div class="skeleton wb-skeleton-line title" />
        <div class="skeleton wb-skeleton-line" />
        <div class="skeleton wb-skeleton-cover" />
      </div>
    </div>

    <div v-else-if="visibleContent.length === 0" class="wb-state">
      <span class="wb-state-mark">微</span>
      <strong>没有找到相关微博</strong>
      <p>换个关键词，或者回到首页看看大家正在聊什么。</p>
      <RouterLink to="/" class="wb-state-link">查看全部微博</RouterLink>
    </div>

    <div v-else class="wb-feed-list">
      <template v-for="(item, index) in visibleContent" :key="item.id">
        <WeiboPostCard :item="item" :pinned="index === pinIndex" />
        <AdSlot
          v-if="adContentId && index === adIndex"
          :site="'weibobo'"
          :content-id="adContentId"
          slot-id="weibobo_feed"
          class="wb-feed-ad"
        />
      </template>
      <div class="wb-feed-end">
        <span />
        已经到底啦 · 共 {{ visibleContent.length }} 条微博
        <span />
      </div>
    </div>
  </div>
</template>

<style scoped>
.weibo-home {
  min-width: 0;
  padding-bottom: 20px;
}

.wb-feed-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  min-height: 50px;
  margin-bottom: 12px;
  padding: 0 18px;
  border: 1px solid #eeeeee;
  border-radius: 12px;
  background: #ffffff;
}

.wb-feed-tabs {
  display: flex;
  align-items: stretch;
  align-self: stretch;
  gap: 24px;
}

.wb-feed-tabs a {
  position: relative;
  display: inline-flex;
  align-items: center;
  color: #666666;
  font-size: 14px;
  font-weight: 600;
}

.wb-feed-tabs a:hover,
.wb-feed-tabs a.is-active {
  color: var(--accent);
}

.wb-feed-tabs a.is-active {
  font-weight: 800;
}

.wb-feed-tabs a.is-active::after {
  content: "";
  position: absolute;
  right: 0;
  bottom: 0;
  left: 0;
  height: 3px;
  border-radius: 3px 3px 0 0;
  background: var(--accent);
}

.wb-feed-demo {
  color: #bbbbbb;
  font-size: 10px;
  white-space: nowrap;
}

.wb-result-head {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 16px;
  margin-bottom: 12px;
  padding: 17px 18px;
  border: 1px solid #eeeeee;
  border-radius: 12px;
  background: linear-gradient(120deg, #fffaf3 0%, #ffffff 76%);
}

.wb-result-kicker {
  display: block;
  margin-bottom: 4px;
  color: #d8a36d;
  font-size: 9px;
  font-weight: 700;
  letter-spacing: 0.14em;
}

.wb-result-head h1 {
  color: #333333;
  font-size: 21px;
  font-weight: 800;
  line-height: 1.35;
}

.wb-result-head p {
  margin-top: 4px;
  color: #999999;
  font-size: 11px;
}

.wb-result-head > a {
  flex: 0 0 auto;
  color: #b28a65;
  font-size: 11px;
  white-space: nowrap;
}

.wb-result-head > a:hover {
  color: var(--accent);
}

.wb-feed-list {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.wb-feed-list > :deep(.media-card + .media-card) {
  margin-top: 0;
}

.wb-feed-list :deep(.wb-feed-ad) {
  margin: 0;
}

.wb-feed-end {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 12px;
  padding: 14px 0 4px;
  color: #bbbbbb;
  font-size: 11px;
  text-align: center;
}

.wb-feed-end span {
  width: 42px;
  height: 1px;
  background: #e6e6e6;
}

.wb-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  min-height: 300px;
  padding: 40px 20px;
  border: 1px solid #eeeeee;
  border-radius: 12px;
  background: #ffffff;
  color: #999999;
  text-align: center;
}

.wb-state-mark {
  display: grid;
  place-items: center;
  width: 54px;
  height: 54px;
  margin-bottom: 12px;
  border-radius: 50%;
  background: #fff2e2;
  color: var(--accent);
  font-size: 24px;
  font-weight: 800;
}

.wb-state strong {
  color: #444444;
  font-size: 16px;
}

.wb-state p {
  margin: 6px 0 14px;
  font-size: 12px;
}

.wb-state button,
.wb-state-link {
  display: inline-flex;
  align-items: center;
  min-height: 34px;
  padding: 0 16px;
  border: 1px solid var(--accent);
  border-radius: 5px;
  background: #ffffff;
  color: var(--accent);
  font-size: 12px;
  font-weight: 600;
}

.wb-state button:hover,
.wb-state-link:hover {
  background: var(--accent);
  color: #ffffff;
}

.wb-feed-skeleton {
  display: grid;
  gap: 12px;
}

.wb-skeleton-card {
  padding: 18px;
  border: 1px solid #eeeeee;
  border-radius: 12px;
  background: #ffffff;
}

.wb-skeleton-head {
  display: flex;
  align-items: center;
  gap: 10px;
}

.wb-skeleton-head > div {
  flex: 1;
}

.wb-skeleton-avatar {
  width: 40px;
  height: 40px;
  border-radius: 50%;
}

.wb-skeleton-line {
  width: 92%;
  height: 12px;
  margin-top: 13px;
}

.wb-skeleton-line.short {
  width: 24%;
  margin-top: 0;
}

.wb-skeleton-line.tiny {
  width: 36%;
  height: 9px;
  margin-top: 7px;
}

.wb-skeleton-line.title {
  width: 68%;
  height: 20px;
  margin-top: 18px;
}

.wb-skeleton-cover {
  width: 100%;
  aspect-ratio: 16 / 8;
  margin-top: 15px;
  border-radius: 8px;
}

@media (max-width: 540px) {
  .wb-feed-header {
    padding-inline: 13px;
    border-radius: 0;
    border-right: 0;
    border-left: 0;
  }

  .wb-feed-demo {
    display: none;
  }

  .wb-result-head {
    align-items: flex-start;
    flex-direction: column;
    gap: 7px;
    padding: 14px;
    border-radius: 0;
    border-right: 0;
    border-left: 0;
  }

  .wb-feed-list {
    gap: 8px;
  }
}
</style>
