<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';
import type { ContentSummary, SiteContentResponse, Topic } from '../../types';
import { apiGet, errorMessage } from '../../lib/api';
import { formatShortDate } from '../../lib/format';
import { TOPIC_LABELS, TOPIC_ORDER } from '../../lib/siteConfig';
import AdSlot from '../../components/AdSlot.vue';

const site = 'zhoubao' as const;
const route = useRoute();
const topicId = String(route.params.topicId || '');
const data = ref<SiteContentResponse | null>(null);
const loading = ref(true);
const error = ref('');

const topics = computed<Topic[]>(() =>
  [...(data.value?.topics || [])].sort((a, b) => TOPIC_ORDER.indexOf(a.id) - TOPIC_ORDER.indexOf(b.id)),
);
const items = computed<ContentSummary[]>(() => data.value?.content || []);
const topicLabel = computed(() => topics.value.find((topic) => topic.id === topicId)?.label || TOPIC_LABELS[topicId] || '频道');
const topicDescription = computed(
  () => topics.value.find((topic) => topic.id === topicId)?.description || '在同一个频道里，把今天发生的事读完整。',
);
const adContextId = computed(() => items.value[2]?.id || items.value[items.value.length - 1]?.id || '');
const otherTopics = computed(() => topics.value.filter((topic) => topic.id !== topicId));

async function load(): Promise<void> {
  loading.value = true;
  error.value = '';
  try {
    data.value = await apiGet<SiteContentResponse>(
      site,
      `/api/content?site=zhoubao&topicId=${encodeURIComponent(topicId)}`,
    );
    document.title = `${topicLabel.value} · 昼报`;
  } catch (err) {
    error.value = errorMessage(err);
  } finally {
    loading.value = false;
  }
}

onMounted(load);
</script>

<template>
  <div class="theme-zhoubao channel-page">
    <div class="channel-masthead">
      <div class="site-container channel-head-inner">
        <div class="channel-heading">
          <div class="channel-eyebrow">DAYLIGHT CHANNEL · {{ topicLabel }}</div>
          <h1>{{ topicLabel }}</h1>
          <p>{{ topicDescription }}</p>
          <div class="channel-meta">
            <span>今日 {{ items.length }} 篇</span>
            <span class="dot" />
            <span>信息流广告固定在第 3 条之后</span>
          </div>
        </div>
        <div class="channel-mark" aria-hidden="true">
          <span>{{ String(TOPIC_ORDER.indexOf(topicId) + 1).padStart(2, '0') }}</span>
          <small>CHANNEL</small>
        </div>
      </div>
    </div>

    <div class="site-container channel-layout">
      <main class="feed">
        <template v-if="loading">
          <div v-for="n in 3" :key="n" class="feed-skeleton">
            <div class="skeleton feed-skeleton-text" />
            <div class="skeleton feed-skeleton-image" />
          </div>
        </template>

        <div v-else-if="error" class="inline-error">
          {{ error }}
          <button type="button" class="text-btn" @click="load">重新加载</button>
        </div>

        <template v-else>
          <div v-if="!items.length" class="feed-empty">
            <h2>这个频道暂时没有更新</h2>
            <p>可以先去其他频道看看。</p>
          </div>

          <div v-else class="feed-list">
            <template v-for="(item, index) in items" :key="item.id">
              <article class="feed-item" :class="{ 'is-lead': index === 0 }">
                <RouterLink :to="`/zhoubao/article/${item.id}`" class="feed-link">
                  <div class="feed-copy">
                    <div class="feed-topline">
                      <span class="feed-number">{{ String(index + 1).padStart(2, '0') }}</span>
                      <span class="feed-category">{{ item.category }}</span>
                    </div>
                    <h2>{{ item.title }}</h2>
                    <p class="feed-summary">{{ item.summary }}</p>
                    <div class="feed-byline">
                      <span>{{ item.meta.author }}</span>
                      <span>·</span>
                      <span>{{ formatShortDate(item.meta.publishedAt) }}</span>
                      <span>·</span>
                      <span>约 {{ item.meta.readingMinutes }} 分钟</span>
                    </div>
                  </div>
                  <div class="feed-image">
                    <img :src="item.coverUrl" :alt="item.title" loading="lazy" />
                  </div>
                </RouterLink>
              </article>
              <AdSlot
                v-if="index === 2 && adContextId"
                :site="site"
                :content-id="adContextId"
                slot-id="zhoubao_feed"
                variant="feed"
              />
            </template>
          </div>
        </template>
      </main>

      <aside class="channel-aside">
        <div class="aside-block">
          <div class="aside-title">全部频道</div>
          <div class="aside-channels">
            <RouterLink
              v-for="topic in topics"
              :key="topic.id"
              :to="`/zhoubao/channel/${topic.id}`"
              class="aside-channel"
              :class="{ current: topic.id === topicId }"
            >
              <span>{{ topic.label }}</span>
              <span aria-hidden="true">{{ topic.id === topicId ? '●' : '→' }}</span>
            </RouterLink>
          </div>
        </div>

        <div class="aside-block aside-editor">
          <div class="aside-title">值班编辑</div>
          <div class="editor-row">
            <span class="editor-avatar">昼</span>
            <div>
              <strong>昼报编辑部</strong>
              <small>把今天的事情，讲完整</small>
            </div>
          </div>
          <p>频道里的自然内容由昼报提供。信息流中的付费推广会明确标注“广告”，你可以查看推荐原因，也可以选择“不感兴趣”。</p>
        </div>

        <div class="aside-block aside-quote">
          <span class="aside-quote-mark">“</span>
          <p>让新闻先发生，让观点慢慢来。</p>
        </div>
      </aside>
    </div>

    <section class="more-channels">
      <div class="site-container">
        <div class="ed-eyebrow">KEEP READING · 继续阅读</div>
        <div class="more-grid">
          <RouterLink
            v-for="topic in otherTopics"
            :key="topic.id"
            :to="`/zhoubao/channel/${topic.id}`"
            class="more-card"
          >
            <h3>{{ topic.label }}</h3>
            <p>{{ topic.description }}</p>
            <span>进入频道 →</span>
          </RouterLink>
        </div>
        <RouterLink
          v-if="!topics.length || topics.length <= 1"
          to="/zhoubao"
          class="more-back"
        >
          返回昼报首页 →
        </RouterLink>
      </div>
    </section>
  </div>
</template>

<style scoped>
.channel-page {
  padding-bottom: 20px;
}

.channel-masthead {
  padding: 28px 0 39px;
  border-bottom: 1px solid var(--line-strong);
  background:
    linear-gradient(90deg, rgba(23, 23, 21, 0.035) 1px, transparent 1px),
    var(--bg-soft);
  background-size: 44px 100%;
}

.channel-head-inner {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 30px;
}

.channel-eyebrow {
  color: var(--accent);
  font-family: var(--font-mono);
  font-size: 10px;
  font-weight: 650;
  letter-spacing: 0.13em;
}

.channel-heading h1 {
  margin-top: 13px;
  font-family: var(--font-serif);
  font-size: clamp(44px, 6vw, 78px);
  font-weight: 800;
  line-height: 1.1;
  letter-spacing: -0.045em;
}

.channel-heading p {
  max-width: 520px;
  margin-top: 13px;
  color: var(--ink-soft);
  font-family: var(--font-serif);
  font-size: 16px;
  line-height: 1.75;
}

.channel-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 9px;
  margin-top: 17px;
  color: var(--muted);
  font-size: 11px;
}

.channel-meta .dot {
  width: 4px;
  height: 4px;
  border-radius: 50%;
  background: var(--accent);
}

.channel-mark {
  flex: 0 0 auto;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  color: var(--accent);
  line-height: 1;
}

.channel-mark span {
  font-family: var(--font-serif);
  font-size: clamp(86px, 12vw, 150px);
  font-weight: 700;
  letter-spacing: -0.05em;
  opacity: 0.19;
}

.channel-mark small {
  margin-top: 7px;
  color: var(--muted);
  font-family: var(--font-mono);
  font-size: 9px;
  letter-spacing: 0.16em;
}

.channel-layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 270px;
  align-items: start;
  gap: 60px;
  padding-top: 36px;
}

.feed {
  min-width: 0;
}

.feed-list {
  border-top: 2px solid var(--ink);
}

.feed-item {
  border-bottom: 1px solid var(--line);
}

.feed-link {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 215px;
  gap: 27px;
  align-items: start;
  padding: 27px 0;
  color: var(--ink);
}

.feed-copy {
  min-width: 0;
}

.feed-topline {
  display: flex;
  align-items: center;
  gap: 9px;
}

.feed-number {
  color: var(--accent);
  font-family: var(--font-serif);
  font-size: 19px;
  font-weight: 700;
  line-height: 1;
}

.feed-category {
  color: var(--muted);
  font-size: 10px;
  font-weight: 600;
  letter-spacing: 0.06em;
}

.feed-item h2 {
  margin-top: 9px;
  font-family: var(--font-serif);
  font-size: clamp(23px, 2.5vw, 31px);
  font-weight: 700;
  line-height: 1.3;
  letter-spacing: -0.02em;
  transition: color 0.2s;
}

.feed-item.is-lead h2 {
  font-size: clamp(30px, 3.6vw, 43px);
  line-height: 1.2;
}

.feed-link:hover h2 {
  color: var(--accent);
}

.feed-summary {
  display: -webkit-box;
  max-width: 640px;
  margin-top: 10px;
  overflow: hidden;
  color: var(--ink-soft);
  font-family: var(--font-serif);
  font-size: 14px;
  line-height: 1.8;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}

.feed-item.is-lead .feed-summary {
  -webkit-line-clamp: 3;
  font-size: 15px;
}

.feed-byline {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 13px;
  color: var(--muted);
  font-size: 10.5px;
}

.feed-image {
  overflow: hidden;
  aspect-ratio: 4 / 3;
  border: 1px solid var(--line);
  background: var(--surface);
}

.feed-image img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  transition: transform 0.65s var(--ease);
}

.feed-link:hover .feed-image img {
  transform: scale(1.04);
}

.feed-skeleton {
  display: grid;
  grid-template-columns: 1fr 215px;
  gap: 27px;
  padding: 27px 0;
  border-bottom: 1px solid var(--line);
}

.feed-skeleton-text {
  height: 170px;
}

.feed-skeleton-image {
  height: 160px;
}

.feed-empty {
  padding: 80px 0;
  text-align: center;
}

.feed-empty h2 {
  font-family: var(--font-serif);
  font-size: 28px;
}

.feed-empty p {
  margin-top: 9px;
  color: var(--muted);
  font-size: 13px;
}

.channel-aside {
  position: sticky;
  top: 28px;
}

.aside-block {
  padding: 21px 0;
  border-top: 1px solid var(--line-strong);
}

.aside-block:first-child {
  border-top: 2px solid var(--ink);
}

.aside-title {
  margin-bottom: 14px;
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.06em;
}

.aside-channels {
  display: grid;
}

.aside-channel {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 9px 0;
  border-bottom: 1px solid var(--line);
  color: var(--ink-soft);
  font-family: var(--font-serif);
  font-size: 15px;
  transition: color 0.2s;
}

.aside-channel:hover,
.aside-channel.current {
  color: var(--accent);
}

.aside-channel span:last-child {
  font-family: var(--font-sans);
  font-size: 11px;
  opacity: 0.6;
}

.aside-editor p {
  margin-top: 13px;
  color: var(--muted);
  font-size: 11.5px;
  line-height: 1.75;
}

.editor-row {
  display: flex;
  align-items: center;
  gap: 10px;
}

.editor-avatar {
  display: grid;
  place-items: center;
  width: 36px;
  height: 36px;
  border-radius: 50%;
  background: var(--ink);
  color: var(--bg);
  font-family: var(--font-serif);
  font-size: 15px;
}

.editor-row strong {
  display: block;
  font-size: 12.5px;
}

.editor-row small {
  color: var(--muted);
  font-size: 10.5px;
}

.aside-quote {
  border-top-color: var(--line);
}

.aside-quote-mark {
  display: block;
  height: 23px;
  color: var(--accent);
  font-family: var(--font-serif);
  font-size: 56px;
  line-height: 0.7;
  opacity: 0.65;
}

.aside-quote p {
  font-family: var(--font-serif);
  font-size: 15px;
  line-height: 1.7;
}

.more-channels {
  margin-top: 55px;
  padding: 45px 0 20px;
  border-top: 1px solid var(--line);
}

.ed-eyebrow {
  color: var(--accent);
  font-family: var(--font-mono);
  font-size: 10px;
  letter-spacing: 0.14em;
}

.more-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
  margin-top: 17px;
}

.more-card {
  padding: 17px;
  border: 1px solid var(--line);
  background: var(--surface);
  transition: border-color 0.2s, transform 0.2s;
}

.more-card:hover {
  border-color: var(--accent);
  transform: translateY(-2px);
}

.more-card h3 {
  font-family: var(--font-serif);
  font-size: 20px;
}

.more-card p {
  margin-top: 5px;
  color: var(--muted);
  font-size: 11.5px;
  line-height: 1.55;
}

.more-card span {
  display: inline-block;
  margin-top: 11px;
  color: var(--accent);
  font-size: 11px;
  font-weight: 650;
}

.more-back {
  display: inline-block;
  margin-top: 15px;
  color: var(--accent);
  font-size: 12px;
  font-weight: 650;
}

.text-btn {
  margin-left: 10px;
  padding: 0;
  border: 0;
  background: transparent;
  color: inherit;
  font-weight: 700;
  text-decoration: underline;
}

@media (max-width: 1000px) {
  .channel-layout {
    grid-template-columns: 1fr;
    gap: 35px;
  }

  .channel-aside {
    position: relative;
    top: 0;
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 0 30px;
    order: 2;
  }

  .aside-editor {
    grid-column: 1 / -1;
  }

  .aside-quote {
    display: none;
  }

  .feed {
    order: 1;
  }
}

@media (max-width: 760px) {
  .channel-masthead {
    padding: 19px 0 28px;
  }

  .channel-head-inner {
    align-items: flex-start;
  }

  .channel-mark {
    display: none;
  }

  .channel-heading h1 {
    font-size: 49px;
  }

  .channel-layout {
    padding-top: 22px;
  }

  .feed-link,
  .feed-skeleton {
    grid-template-columns: 1fr;
    gap: 13px;
    padding: 21px 0;
  }

  .feed-image {
    order: -1;
    aspect-ratio: 16 / 9;
    max-height: 220px;
  }

  .feed-item h2,
  .feed-item.is-lead h2 {
    font-size: 25px;
  }

  .more-grid {
    grid-template-columns: 1fr 1fr;
  }
}

@media (max-width: 520px) {
  .channel-aside {
    grid-template-columns: 1fr;
  }

  .channel-meta {
    font-size: 10px;
  }

  .more-grid {
    grid-template-columns: 1fr;
  }
}
</style>
