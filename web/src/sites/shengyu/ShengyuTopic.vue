<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';
import type { ContentSummary, SiteContentResponse, Topic } from '../../types';
import { apiGet, errorMessage } from '../../lib/api';
import { TOPIC_LABELS, TOPIC_ORDER } from '../../lib/siteConfig';
import ShengyuEpisodeCard from './ShengyuEpisodeCard.vue';

const site = 'shengyu' as const;
const route = useRoute();
const topicId = String(route.params.topicId || '');
const data = ref<SiteContentResponse | null>(null);
const loading = ref(true);
const error = ref('');

const topics = computed<Topic[]>(() =>
  [...(data.value?.topics || [])].sort((a, b) => TOPIC_ORDER.indexOf(a.id) - TOPIC_ORDER.indexOf(b.id)),
);
const episodes = computed<ContentSummary[]>(() => data.value?.content || []);
const topicLabel = computed(() => topics.value.find((topic) => topic.id === topicId)?.label || TOPIC_LABELS[topicId] || '节目分类');
const topicDescription = computed(
  () => topics.value.find((topic) => topic.id === topicId)?.description || '换一种声音，换一个角度看世界。',
);
const otherTopics = computed(() => topics.value.filter((topic) => topic.id !== topicId));

async function load(): Promise<void> {
  loading.value = true;
  error.value = '';
  try {
    data.value = await apiGet<SiteContentResponse>(site, `/api/content?site=shengyu&topicId=${encodeURIComponent(topicId)}`);
    document.title = `${topicLabel.value} · 节目分类 · 声屿`;
  } catch (err) {
    error.value = errorMessage(err);
  } finally {
    loading.value = false;
  }
}

onMounted(load);
</script>

<template>
  <div class="theme-shengyu topic-page">
    <section class="topic-hero">
      <div class="site-container topic-hero-inner">
        <div>
          <nav class="breadcrumb">
            <RouterLink to="/shengyu">声屿</RouterLink>
            <span>/</span>
            <span>节目分类</span>
          </nav>
          <div class="topic-eyebrow">SOUND ISLAND · {{ topicLabel }}</div>
          <h1>{{ topicLabel }}</h1>
          <p>{{ topicDescription }}</p>
          <div class="topic-meta">
            <span>{{ episodes.length }} 集节目</span>
            <span class="dot" />
            <span>播放达到 50% 计 +3</span>
          </div>
        </div>
        <div class="topic-number" aria-hidden="true">{{ String(TOPIC_ORDER.indexOf(topicId) + 1).padStart(2, '0') }}</div>
      </div>
    </section>

    <div class="site-container topic-body">
      <template v-if="loading">
        <div class="topic-grid">
          <div v-for="n in 2" :key="n" class="skeleton topic-skeleton" />
        </div>
      </template>

      <div v-else-if="error" class="inline-error load-error">
        {{ error }}
        <button type="button" class="text-btn" @click="load">重新加载</button>
      </div>

      <template v-else>
        <header class="section-head">
          <div>
            <div class="eyebrow">EPISODES · 这个分类下</div>
            <h2>{{ topicLabel }} · 声音列表</h2>
          </div>
          <span class="shelf-count">{{ episodes.length }} 集 / 本地可播放</span>
        </header>

        <div v-if="episodes.length" class="topic-grid">
          <ShengyuEpisodeCard v-for="item in episodes" :key="item.id" :item="item" />
        </div>
        <div v-else class="empty-topic">
          <h3>这个分类还在录制中</h3>
          <p>可以先去其他分类听听看，或者回到声屿首页。</p>
          <RouterLink to="/shengyu" class="btn btn-primary">回声屿首页</RouterLink>
        </div>
      </template>
    </div>

    <section class="other-section">
      <div class="site-container">
        <div class="eyebrow">CHANGE THE CHANNEL · 换一个频道</div>
        <div class="other-grid">
          <RouterLink
            v-for="topic in otherTopics"
            :key="topic.id"
            :to="`/shengyu/topic/${topic.id}`"
            class="other-link"
          >
            <span>{{ topic.label }}</span>
            <small>{{ topic.description }}</small>
            <span class="arrow" aria-hidden="true">→</span>
          </RouterLink>
        </div>
      </div>
    </section>

    <section class="cross-section">
      <div class="site-container cross-grid">
        <div>
          <div class="eyebrow">SAME THEME, ANOTHER SITE</div>
          <h2>这一段{{ topicLabel }}，也可以变成一本书或一篇报道</h2>
          <p>在声屿听完半集，兴趣会被同一联盟的拾页与昼报读到。广告总会明确标注“推广 / 广告 / 赞助”，推荐原因由服务端给出。</p>
        </div>
        <div class="cross-links">
          <RouterLink :to="`/shiyue/topic/${topicId}`" class="cross-link">
            <span class="cross-site">拾页</span>
            <span>去读{{ topicLabel }}图书</span>
            <small>有效试读 20 秒 +1</small>
            <span class="arrow" aria-hidden="true">↗</span>
          </RouterLink>
          <RouterLink :to="`/zhoubao/channel/${topicId}`" class="cross-link">
            <span class="cross-site">昼报</span>
            <span>去看{{ topicLabel }}新闻</span>
            <small>读完 +2，收藏 +4</small>
            <span class="arrow" aria-hidden="true">↗</span>
          </RouterLink>
        </div>
      </div>
    </section>
  </div>
</template>

<style scoped>
.topic-page {
  padding-bottom: 30px;
}

.topic-hero {
  position: relative;
  padding: 29px 0 58px;
  background:
    radial-gradient(circle at 85% 10%, rgba(79, 209, 197, 0.18), transparent 35%),
    var(--surface);
  border-bottom: 1px solid var(--line);
  overflow: hidden;
}

.topic-hero::after {
  content: "";
  position: absolute;
  right: 2%;
  bottom: -240px;
  width: 520px;
  height: 520px;
  border: 1px solid rgba(79, 209, 197, 0.17);
  border-radius: 50%;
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
  margin-top: 41px;
  color: var(--accent);
  font-family: var(--font-mono);
  font-size: 10px;
  letter-spacing: 0.14em;
}

.topic-hero h1 {
  margin-top: 11px;
  font-size: clamp(44px, 6.4vw, 80px);
  font-weight: 750;
  line-height: 1.08;
  letter-spacing: -0.05em;
}

.topic-hero p {
  max-width: 500px;
  margin-top: 14px;
  color: var(--muted);
  font-size: 15px;
  line-height: 1.8;
}

.topic-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  margin-top: 20px;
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
  font-size: clamp(110px, 19vw, 230px);
  font-weight: 750;
  line-height: 0.8;
  letter-spacing: -0.07em;
  opacity: 0.18;
}

.topic-body {
  padding-top: 52px;
}

.section-head {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 20px;
  margin-bottom: 23px;
}

.eyebrow {
  color: var(--accent);
  font-family: var(--font-mono);
  font-size: 10px;
  letter-spacing: 0.15em;
}

.section-head h2 {
  margin-top: 8px;
  font-size: clamp(28px, 3.4vw, 40px);
  line-height: 1.2;
  letter-spacing: -0.03em;
}

.shelf-count {
  color: var(--muted);
  font-size: 11px;
}

.topic-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 19px;
}

.topic-skeleton {
  aspect-ratio: 5 / 6;
  border-radius: 23px;
}

.empty-topic {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  padding: 60px 20px;
  border: 1px dashed var(--line-strong);
  border-radius: 20px;
  color: var(--muted);
  text-align: center;
}

.empty-topic h3 {
  color: var(--ink);
  font-size: 24px;
}

.empty-topic p {
  font-size: 13px;
}

.other-section {
  margin-top: 65px;
  padding: 42px 0;
  border-top: 1px solid var(--line);
}

.other-grid {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 11px;
  margin-top: 17px;
}

.other-link {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 5px;
  min-height: 106px;
  padding: 16px 15px;
  border: 1px solid var(--line);
  border-radius: 14px;
  background: var(--surface);
  transition: border-color 0.2s, transform 0.2s;
}

.other-link:hover {
  border-color: var(--accent);
  transform: translateY(-2px);
}

.other-link > span:first-child {
  font-size: 16px;
  font-weight: 650;
}

.other-link small {
  color: var(--muted);
  font-size: 11px;
  line-height: 1.5;
}

.other-link .arrow {
  position: absolute;
  right: 13px;
  bottom: 12px;
  color: var(--accent);
}

.cross-section {
  padding: 30px 0 30px;
}

.cross-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 0.9fr);
  align-items: center;
  gap: 55px;
}

.cross-grid h2 {
  margin-top: 10px;
  font-size: clamp(25px, 3vw, 37px);
  line-height: 1.33;
  letter-spacing: -0.03em;
}

.cross-grid p {
  max-width: 510px;
  margin-top: 14px;
  color: var(--muted);
  font-size: 13px;
  line-height: 1.85;
}

.cross-links {
  display: grid;
  gap: 10px;
}

.cross-link {
  position: relative;
  display: grid;
  grid-template-columns: 66px 1fr;
  grid-template-rows: auto auto;
  align-items: center;
  gap: 2px 14px;
  padding: 16px 47px 16px 18px;
  border: 1px solid var(--line);
  border-radius: 15px;
  background: var(--surface);
  transition: border-color 0.2s, transform 0.2s;
}

.cross-link:hover {
  border-color: var(--accent);
  transform: translateX(3px);
}

.cross-site {
  grid-row: span 2;
  color: var(--accent);
  font-size: 19px;
  font-weight: 700;
}

.cross-link > span:nth-child(2) {
  font-size: 13px;
  font-weight: 600;
}

.cross-link small {
  color: var(--muted);
  font-size: 11px;
}

.cross-link .arrow {
  position: absolute;
  top: 50%;
  right: 18px;
  color: var(--accent);
  font-size: 18px;
  transform: translateY(-50%);
}

.load-error {
  margin-top: 20px;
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

@media (max-width: 920px) {
  .other-grid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }

  .cross-grid {
    grid-template-columns: 1fr;
    gap: 24px;
  }
}

@media (max-width: 660px) {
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

  .section-head {
    align-items: flex-start;
    flex-direction: column;
    gap: 8px;
  }

  .topic-grid {
    grid-template-columns: 1fr;
  }

  .other-grid {
    grid-template-columns: 1fr 1fr;
  }

  .cross-link {
    grid-template-columns: 49px 1fr;
  }
}
</style>
