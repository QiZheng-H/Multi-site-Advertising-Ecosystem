<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';
import type { ContentSummary, SiteContentResponse, Topic } from '../../types';
import { apiGet, errorMessage } from '../../lib/api';
import { TOPIC_LABELS, TOPIC_ORDER } from '../../lib/siteConfig';
import ShiyueBookCard from './ShiyueBookCard.vue';

const site = 'shiyue' as const;
const route = useRoute();
const topicId = String(route.params.topicId || '');
const data = ref<SiteContentResponse | null>(null);
const loading = ref(true);
const error = ref('');

const topicLabel = computed(() => data.value?.topics.find((topic) => topic.id === topicId)?.label || TOPIC_LABELS[topicId] || '主题书架');
const topicDescription = computed(() => data.value?.topics.find((topic) => topic.id === topicId)?.description || '');
const books = computed<ContentSummary[]>(() => data.value?.content || []);
const topics = computed<Topic[]>(() => [...(data.value?.topics || [])].sort((a, b) => TOPIC_ORDER.indexOf(a.id) - TOPIC_ORDER.indexOf(b.id)));
const otherTopics = computed(() => topics.value.filter((topic) => topic.id !== topicId));

async function load(): Promise<void> {
  loading.value = true;
  error.value = '';
  try {
    data.value = await apiGet<SiteContentResponse>(site, `/api/content?site=shiyue&topicId=${encodeURIComponent(topicId)}`);
    document.title = `${topicLabel.value} · 主题书架 · 拾页`;
  } catch (err) {
    error.value = errorMessage(err);
  } finally {
    loading.value = false;
  }
}

onMounted(load);
</script>

<template>
  <div class="theme-shiyue topic-page">
    <section class="topic-hero">
      <div class="site-container topic-hero-inner">
        <div>
          <div class="breadcrumb">
            <RouterLink to="/shiyue">拾页</RouterLink>
            <span>/</span>
            <span>主题书架</span>
          </div>
          <div class="topic-eyebrow">SHELF · {{ topicLabel }}</div>
          <h1>{{ topicLabel }}</h1>
          <p>{{ topicDescription || '在这一主题下，挑一本想读的书，翻开一段试读。' }}</p>
          <div class="topic-meta">
            <span>{{ books.length }} 本可试读书目</span>
            <span class="dot" />
            <span>有效试读 20 秒 +1 · 收藏 +4</span>
          </div>
        </div>
        <div class="topic-number" aria-hidden="true">{{ String(TOPIC_ORDER.indexOf(topicId) + 1).padStart(2, '0') }}</div>
      </div>
    </section>

    <div v-if="loading" class="site-container topic-loading">
      <div class="skeleton topic-skeleton" />
      <div class="skeleton topic-skeleton" />
    </div>

    <div v-else-if="error" class="site-container">
      <div class="inline-error load-error">
        {{ error }}
        <button type="button" class="text-btn" @click="load">重新加载</button>
      </div>
    </div>

    <template v-else>
      <section class="site-container topic-books">
        <div class="section-head">
          <div>
            <div class="eyebrow">PICK UP A BOOK</div>
            <h2>{{ topicLabel }}书架</h2>
          </div>
          <span class="shelf-count">{{ books.length }} / {{ topicLabel }}</span>
        </div>
        <div v-if="books.length" class="topic-book-list">
          <ShiyueBookCard v-for="book in books" :key="book.id" :item="book" featured />
        </div>
        <div v-else class="empty-shelf">
          <h3>这个书架还在整理中</h3>
          <p>可以先看看其他主题，或者回到首页继续浏览。</p>
          <RouterLink to="/shiyue" class="btn btn-primary">回首页</RouterLink>
        </div>
      </section>

      <section class="other-topics">
        <div class="site-container">
          <div class="eyebrow">KEEP WANDERING</div>
          <div class="other-topic-grid">
            <RouterLink
              v-for="topic in otherTopics"
              :key="topic.id"
              :to="`/shiyue/topic/${topic.id}`"
              class="other-topic-card"
            >
              <span>{{ topic.label }}</span>
              <small>{{ topic.description }}</small>
              <span class="arrow" aria-hidden="true">→</span>
            </RouterLink>
          </div>
        </div>
      </section>

      <section class="cross-site">
        <div class="site-container cross-inner">
          <div>
            <div class="eyebrow">SAME THEME, ANOTHER SITE</div>
            <h2>同一个主题，还在联盟的另外两个站点继续</h2>
            <p>在拾页读到的{{ topicLabel }}，会成为你在昼报、声屿的推荐线索。广告上会清楚标注“广告”或“赞助”，并能看到推荐原因。</p>
          </div>
          <div class="cross-links">
            <RouterLink :to="{ path: `/zhoubao/channel/${topicId}` }" class="cross-link">
              <span class="cross-site-name">昼报</span>
              <span>看{{ topicLabel }}频道</span>
              <small>新闻 · 读完 +2</small>
              <span class="arrow" aria-hidden="true">↗</span>
            </RouterLink>
            <RouterLink :to="{ path: `/shengyu/topic/${topicId}` }" class="cross-link">
              <span class="cross-site-name">声屿</span>
              <span>听{{ topicLabel }}节目</span>
              <small>播客 · 收听 50% +3</small>
              <span class="arrow" aria-hidden="true">↗</span>
            </RouterLink>
          </div>
        </div>
      </section>
    </template>
  </div>
</template>

<style scoped>
.topic-page {
  padding-bottom: 10px;
}

.topic-hero {
  position: relative;
  padding: 30px 0 60px;
  background:
    radial-gradient(circle at 82% 8%, rgba(179, 87, 50, 0.16), transparent 32%),
    var(--bg-soft);
  overflow: hidden;
}

.topic-hero::after {
  content: "";
  position: absolute;
  right: -120px;
  bottom: -160px;
  width: 400px;
  height: 400px;
  border: 1px solid var(--accent);
  border-radius: 50%;
  opacity: 0.15;
}

.topic-hero-inner {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 30px;
  min-height: 250px;
}

.breadcrumb {
  display: flex;
  gap: 8px;
  color: var(--muted);
  font-size: 12px;
}

.breadcrumb a:hover {
  color: var(--accent);
}

.topic-eyebrow {
  margin-top: 43px;
  color: var(--accent);
  font-family: var(--font-mono);
  font-size: 10px;
  letter-spacing: 0.14em;
}

.topic-hero h1 {
  margin-top: 10px;
  font-family: var(--font-serif);
  font-size: clamp(42px, 6vw, 76px);
  font-weight: 700;
  line-height: 1.1;
  letter-spacing: -0.04em;
}

.topic-hero p {
  max-width: 500px;
  margin-top: 14px;
  color: var(--ink-soft);
  font-size: 15px;
  line-height: 1.8;
}

.topic-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  margin-top: 19px;
  color: var(--muted);
  font-size: 11.5px;
}

.topic-meta .dot {
  width: 4px;
  height: 4px;
  border-radius: 50%;
  background: var(--accent);
}

.topic-number {
  flex: 0 0 auto;
  color: var(--accent);
  font-family: var(--font-serif);
  font-size: clamp(110px, 19vw, 230px);
  font-weight: 700;
  line-height: 0.8;
  opacity: 0.13;
}

.topic-books {
  padding-top: 64px;
}

.section-head {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 20px;
  margin-bottom: 24px;
}

.eyebrow {
  color: var(--accent);
  font-family: var(--font-mono);
  font-size: 10px;
  letter-spacing: 0.16em;
}

.section-head h2 {
  margin-top: 8px;
  font-family: var(--font-serif);
  font-size: clamp(29px, 3.4vw, 40px);
  font-weight: 700;
  line-height: 1.2;
}

.shelf-count {
  color: var(--muted);
  font-size: 11px;
  letter-spacing: 0.05em;
}

.topic-book-list {
  display: grid;
  gap: 18px;
}

.empty-shelf {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  padding: 60px 20px;
  border: 1px dashed var(--line-strong);
  border-radius: 18px;
  color: var(--muted);
  text-align: center;
}

.empty-shelf h3 {
  color: var(--ink);
  font-family: var(--font-serif);
  font-size: 25px;
}

.empty-shelf p {
  font-size: 13px;
}

.other-topics {
  margin-top: 65px;
  padding: 52px 0;
  border-top: 1px solid var(--line);
  background: var(--surface);
}

.other-topic-grid {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 12px;
  margin-top: 18px;
}

.other-topic-card {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-height: 115px;
  padding: 17px 16px;
  border: 1px solid var(--line);
  border-radius: 12px;
  background: var(--bg);
  transition: border-color 0.2s, transform 0.2s;
}

.other-topic-card:hover {
  border-color: var(--accent);
  transform: translateY(-2px);
}

.other-topic-card > span:first-child {
  font-family: var(--font-serif);
  font-size: 18px;
  font-weight: 700;
}

.other-topic-card small {
  color: var(--muted);
  font-size: 11px;
  line-height: 1.5;
}

.other-topic-card .arrow {
  position: absolute;
  right: 14px;
  bottom: 13px;
  color: var(--accent);
}

.cross-site {
  margin-top: 0;
  padding: 58px 0 30px;
}

.cross-inner {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 0.9fr);
  align-items: center;
  gap: 50px;
}

.cross-inner h2 {
  margin-top: 10px;
  font-family: var(--font-serif);
  font-size: clamp(25px, 3vw, 35px);
  line-height: 1.35;
}

.cross-inner p {
  max-width: 520px;
  margin-top: 14px;
  color: var(--muted);
  font-size: 13px;
  line-height: 1.8;
}

.cross-links {
  display: grid;
  gap: 11px;
}

.cross-link {
  position: relative;
  display: grid;
  grid-template-columns: 72px 1fr auto;
  grid-template-rows: auto auto;
  align-items: center;
  gap: 2px 14px;
  padding: 17px 54px 17px 18px;
  border: 1px solid var(--line);
  border-radius: 13px;
  background: var(--surface);
  color: var(--ink-soft);
  transition: border-color 0.2s, transform 0.2s;
}

.cross-link:hover {
  border-color: var(--accent);
  transform: translateX(3px);
}

.cross-site-name {
  grid-row: span 2;
  color: var(--accent);
  font-family: var(--font-serif);
  font-size: 21px;
  font-weight: 700;
}

.cross-link > span:nth-child(2) {
  font-size: 13px;
  font-weight: 650;
}

.cross-link small {
  color: var(--muted);
  font-size: 11px;
}

.cross-link .arrow {
  position: absolute;
  top: 50%;
  right: 19px;
  color: var(--accent);
  font-size: 18px;
  transform: translateY(-50%);
}

.topic-loading {
  display: grid;
  gap: 18px;
  padding-top: 50px;
}

.topic-skeleton {
  height: 235px;
}

.load-error {
  margin-top: 40px;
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

@media (max-width: 900px) {
  .other-topic-grid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }

  .cross-inner {
    grid-template-columns: 1fr;
    gap: 24px;
  }
}

@media (max-width: 620px) {
  .topic-hero {
    padding-bottom: 34px;
  }

  .topic-hero-inner {
    min-height: 0;
  }

  .topic-number {
    display: none;
  }

  .topic-eyebrow {
    margin-top: 31px;
  }

  .topic-books {
    padding-top: 42px;
  }

  .section-head {
    align-items: flex-start;
    flex-direction: column;
    gap: 8px;
  }

  .other-topic-grid {
    grid-template-columns: 1fr 1fr;
  }

  .other-topic-card {
    min-height: 104px;
  }

  .cross-link {
    grid-template-columns: 54px 1fr;
    padding-right: 42px;
  }

  .cross-site-name {
    font-size: 18px;
  }
}
</style>
