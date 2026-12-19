<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import type { ContentSummary, SiteContentResponse, Topic } from '../../types';
import { apiGet, errorMessage } from '../../lib/api';
import { formatShortDate } from '../../lib/format';
import { TOPIC_LABELS, TOPIC_ORDER } from '../../lib/siteConfig';

const site = 'zhoubao' as const;
const data = ref<SiteContentResponse | null>(null);
const loading = ref(true);
const error = ref('');

const topics = computed<Topic[]>(() =>
  [...(data.value?.topics || [])].sort((a, b) => TOPIC_ORDER.indexOf(a.id) - TOPIC_ORDER.indexOf(b.id)),
);
const articles = computed<ContentSummary[]>(() => data.value?.content || []);
const lead = computed(() => articles.value[0] || null);
const secondary = computed(() => articles.value.slice(1, 5));
const channelBlocks = computed(() =>
  topics.value.map((topic) => ({
    ...topic,
    items: articles.value.filter((item) => item.topicId === topic.id),
  })),
);

async function load(): Promise<void> {
  loading.value = true;
  error.value = '';
  try {
    data.value = await apiGet<SiteContentResponse>(site, '/api/content?site=zhoubao');
    document.title = '昼报 · 白天发生的，值得被认真读完';
  } catch (err) {
    error.value = errorMessage(err);
  } finally {
    loading.value = false;
  }
}

onMounted(load);
</script>

<template>
  <div class="theme-zhoubao home-page">
    <template v-if="loading">
      <div class="site-container loading-wrap">
        <div class="loading-front">
          <div class="skeleton loading-kicker" />
          <div class="skeleton loading-headline" />
          <div class="skeleton loading-headline short" />
          <div class="skeleton loading-copy" />
          <div class="skeleton loading-copy short" />
        </div>
        <div class="skeleton loading-cover" />
      </div>
    </template>

    <div v-else-if="error" class="site-container">
      <div class="inline-error load-error">
        {{ error }}
        <button type="button" class="text-btn" @click="load">重新加载</button>
      </div>
    </div>

    <template v-else-if="lead">
      <section class="front">
        <div class="site-container">
          <div class="front-topline">
            <span class="front-tag">今日头版</span>
            <span class="front-rule" />
            <span class="front-date">文明 · 克制 · 把事情讲完</span>
          </div>

          <div class="front-grid">
            <article class="lead-story">
              <RouterLink :to="`/zhoubao/article/${lead.id}`" class="lead-link">
                <div class="lead-copy">
                  <div class="lead-kicker">
                    <span>{{ lead.category }}</span>
                    <span class="kicker-divider">/</span>
                    <span>{{ lead.topicLabel }}</span>
                  </div>
                  <h1>{{ lead.title }}</h1>
                  <p class="lead-summary">{{ lead.summary }}</p>
                  <div class="lead-meta">
                    <span>{{ lead.meta.author }}</span>
                    <span>·</span>
                    <span>{{ lead.meta.role }}</span>
                    <span>·</span>
                    <span>{{ formatShortDate(lead.meta.publishedAt) }}</span>
                    <span>·</span>
                    <span>约 {{ lead.meta.readingMinutes }} 分钟</span>
                  </div>
                  <span class="lead-cta">阅读全文 <span aria-hidden="true">→</span></span>
                </div>
                <div class="lead-image">
                  <img :src="lead.coverUrl" :alt="lead.title" />
                  <span class="lead-image-label">HEADLINE</span>
                </div>
              </RouterLink>
            </article>

            <aside class="front-aside">
              <div class="aside-head">
                <span>编辑选读</span>
                <span class="aside-en">EDITOR'S PICKS</span>
              </div>
              <RouterLink
                v-for="(item, index) in secondary"
                :key="item.id"
                :to="`/zhoubao/article/${item.id}`"
                class="aside-item"
              >
                <span class="aside-number">{{ String(index + 2).padStart(2, '0') }}</span>
                <div class="aside-copy">
                  <div class="aside-cat">{{ item.category }}</div>
                  <h2>{{ item.title }}</h2>
                  <p>{{ item.summary }}</p>
                  <div class="aside-meta">{{ item.meta.author }} · {{ item.meta.readingMinutes }} 分钟</div>
                </div>
              </RouterLink>
              <div class="aside-note">
                <span class="aside-note-mark">“</span>
                <p>我们相信，新闻不是把声音放得更大，而是把事情讲完整。</p>
                <small>昼报编辑部</small>
              </div>
            </aside>
          </div>
        </div>
      </section>

      <section class="channel-section">
        <div class="site-container">
          <header class="channel-header">
            <div>
              <div class="ed-eyebrow">CHANNELS · 频道速览</div>
              <h2>六个频道，今天各有三篇</h2>
            </div>
            <p>从宏观经济到一顿晚饭，我们只保留值得被读完的内容。</p>
          </header>

          <div class="channel-grid">
            <article v-for="(block, index) in channelBlocks" :key="block.id" class="channel-block">
              <header class="channel-block-head">
                <div class="channel-index">{{ String(index + 1).padStart(2, '0') }}</div>
                <div>
                  <h3>{{ block.label }}</h3>
                  <p>{{ block.description }}</p>
                </div>
              </header>
              <div class="channel-items">
                <RouterLink
                  v-for="(item, itemIndex) in block.items"
                  :key="item.id"
                  :to="`/zhoubao/article/${item.id}`"
                  class="channel-item"
                  :class="{ 'is-first': itemIndex === 0 }"
                >
                  <span class="channel-item-cat">{{ item.category }}</span>
                  <span class="channel-item-title">{{ item.title }}</span>
                </RouterLink>
              </div>
              <RouterLink :to="`/zhoubao/channel/${block.id}`" class="channel-more">
                进入{{ block.label }}频道 <span aria-hidden="true">→</span>
              </RouterLink>
            </article>
          </div>
        </div>
      </section>

      <section class="cross-band">
        <div class="site-container cross-grid">
          <div class="cross-copy">
            <div class="ed-eyebrow light">THE SAME DAY, ELSEWHERE</div>
            <h2>读完一篇新闻，广告会换一种方式理解你</h2>
            <p>
              在昼报有效阅读、读完一篇新闻或收藏，会成为联盟共同画像的一部分。它可能在拾页让你遇见一本相关的书，也可能让声屿推来一期对应的播客。只有登录且主动开启跨站个性化后，这一切才会发生。
            </p>
            <RouterLink to="/zhoubao/login" class="btn btn-primary">登录并管理偏好</RouterLink>
          </div>
          <div class="cross-quote">
            <div class="cross-quote-mark">“</div>
            <p>广告应该是一项可以被解释、可以被拒绝的服务，<br />而不是一则无法关闭的背景噪音。</p>
            <small>知投联盟 · 推荐声明</small>
          </div>
        </div>
      </section>
    </template>

    <div v-else class="site-container empty-state">
      <h2>今天还没有新闻</h2>
      <p>请稍后再来，或者前往另一个联盟站点。</p>
    </div>
  </div>
</template>

<style scoped>
.home-page {
  background: var(--bg);
}

.front {
  padding: 28px 0 68px;
  border-bottom: 1px solid var(--line-strong);
  background:
    linear-gradient(90deg, transparent 0, transparent calc(100% - 1px), rgba(23, 23, 21, 0.05) calc(100% - 1px)),
    var(--bg);
}

.front-topline {
  display: flex;
  align-items: center;
  gap: 15px;
  margin-bottom: 32px;
  color: var(--muted);
  font-size: 10px;
  letter-spacing: 0.1em;
}

.front-tag {
  color: var(--accent);
  font-weight: 700;
}

.front-rule {
  flex: 1;
  height: 1px;
  background: var(--line-strong);
}

.front-grid {
  display: grid;
  grid-template-columns: minmax(0, 1.6fr) minmax(310px, 0.85fr);
  gap: clamp(30px, 4vw, 62px);
}

.lead-link {
  display: grid;
  grid-template-columns: minmax(0, 1.1fr) minmax(210px, 0.78fr);
  gap: clamp(22px, 3vw, 38px);
  align-items: start;
  color: var(--ink);
}

.lead-kicker {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--accent);
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.08em;
}

.kicker-divider {
  color: var(--line-strong);
}

.lead-story h1 {
  margin-top: 18px;
  font-family: var(--font-serif);
  font-size: clamp(38px, 4.8vw, 66px);
  font-weight: 800;
  line-height: 1.1;
  letter-spacing: -0.045em;
  text-wrap: balance;
}

.lead-summary {
  max-width: 560px;
  margin-top: 22px;
  color: var(--ink-soft);
  font-family: var(--font-serif);
  font-size: 17px;
  line-height: 1.9;
}

.lead-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 7px;
  margin-top: 23px;
  color: var(--muted);
  font-size: 11px;
}

.lead-cta {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  margin-top: 25px;
  padding-bottom: 4px;
  border-bottom: 2px solid var(--accent);
  color: var(--accent);
  font-size: 13px;
  font-weight: 700;
}

.lead-image {
  position: relative;
  overflow: hidden;
  min-height: 430px;
  border: 1px solid var(--line);
  background: var(--surface);
}

.lead-image img {
  width: 100%;
  height: 100%;
  min-height: 430px;
  object-fit: cover;
  transition: transform 0.7s var(--ease);
}

.lead-link:hover .lead-image img {
  transform: scale(1.03);
}

.lead-image-label {
  position: absolute;
  right: 14px;
  bottom: 12px;
  padding: 4px 8px;
  background: var(--ink);
  color: var(--bg);
  font-family: var(--font-mono);
  font-size: 9px;
  letter-spacing: 0.12em;
}

.front-aside {
  padding-left: 4px;
}

.aside-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 16px;
  padding-bottom: 10px;
  border-bottom: 2px solid var(--ink);
  font-size: 13px;
  font-weight: 700;
}

.aside-en {
  color: var(--muted);
  font-family: var(--font-mono);
  font-size: 9px;
  font-weight: 500;
  letter-spacing: 0.12em;
}

.aside-item {
  display: flex;
  gap: 15px;
  padding: 18px 0;
  border-bottom: 1px solid var(--line);
  color: var(--ink);
}

.aside-item:hover h2 {
  color: var(--accent);
}

.aside-number {
  flex: 0 0 auto;
  color: var(--accent);
  font-family: var(--font-serif);
  font-size: 27px;
  font-weight: 700;
  line-height: 1;
  opacity: 0.7;
}

.aside-copy {
  min-width: 0;
}

.aside-cat {
  color: var(--muted);
  font-size: 10px;
  font-weight: 650;
  letter-spacing: 0.05em;
}

.aside-copy h2 {
  margin-top: 5px;
  font-family: var(--font-serif);
  font-size: 19px;
  font-weight: 700;
  line-height: 1.38;
  transition: color 0.2s;
}

.aside-copy p {
  display: -webkit-box;
  margin-top: 6px;
  overflow: hidden;
  color: var(--muted);
  font-size: 11.5px;
  line-height: 1.65;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}

.aside-meta {
  margin-top: 7px;
  color: var(--muted);
  font-size: 10px;
}

.aside-note {
  margin-top: 24px;
  padding: 17px 18px 16px;
  background: var(--surface);
  border: 1px solid var(--line);
  border-left: 3px solid var(--accent);
}

.aside-note-mark {
  display: block;
  height: 26px;
  color: var(--accent);
  font-family: var(--font-serif);
  font-size: 48px;
  line-height: 0.7;
}

.aside-note p {
  font-family: var(--font-serif);
  font-size: 13px;
  line-height: 1.8;
}

.aside-note small {
  display: block;
  margin-top: 9px;
  color: var(--muted);
  font-size: 10px;
}

.channel-section {
  padding: 65px 0 20px;
}

.channel-header {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 30px;
  padding-bottom: 23px;
  border-bottom: 2px solid var(--ink);
}

.ed-eyebrow {
  color: var(--accent);
  font-family: var(--font-mono);
  font-size: 10px;
  letter-spacing: 0.14em;
}

.channel-header h2 {
  margin-top: 10px;
  font-family: var(--font-serif);
  font-size: clamp(31px, 3.8vw, 46px);
  line-height: 1.2;
  letter-spacing: -0.03em;
}

.channel-header p {
  max-width: 320px;
  color: var(--muted);
  font-size: 12.5px;
  line-height: 1.7;
  text-align: right;
}

.channel-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  border-left: 1px solid var(--line);
}

.channel-block {
  display: flex;
  flex-direction: column;
  min-height: 305px;
  padding: 24px 24px 20px;
  border-right: 1px solid var(--line);
  border-bottom: 1px solid var(--line);
  background: var(--surface);
}

.channel-block-head {
  display: flex;
  align-items: flex-start;
  gap: 14px;
  min-height: 93px;
}

.channel-index {
  color: var(--accent);
  font-family: var(--font-serif);
  font-size: 29px;
  font-weight: 700;
  line-height: 1;
  opacity: 0.55;
}

.channel-block h3 {
  font-family: var(--font-serif);
  font-size: 24px;
  line-height: 1.2;
}

.channel-block-head p {
  margin-top: 5px;
  color: var(--muted);
  font-size: 11px;
  line-height: 1.55;
}

.channel-items {
  display: grid;
  gap: 0;
  margin-top: 14px;
}

.channel-item {
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 10px 0;
  border-top: 1px solid var(--line);
  transition: color 0.2s;
}

.channel-item:hover {
  color: var(--accent);
}

.channel-item-cat {
  color: var(--muted);
  font-size: 9px;
  font-weight: 600;
  letter-spacing: 0.06em;
}

.channel-item-title {
  font-family: var(--font-serif);
  font-size: 14px;
  font-weight: 600;
  line-height: 1.5;
}

.channel-item.is-first .channel-item-title {
  font-size: 16.5px;
}

.channel-more {
  margin-top: auto;
  padding-top: 16px;
  color: var(--accent);
  font-size: 11px;
  font-weight: 700;
}

.channel-more span {
  display: inline-block;
  margin-left: 4px;
  transition: transform 0.2s;
}

.channel-more:hover span {
  transform: translateX(3px);
}

.cross-band {
  margin-top: 90px;
  padding: 70px 0;
  background: var(--ink);
  color: #f5f0e6;
}

.cross-grid {
  display: grid;
  grid-template-columns: minmax(0, 1.15fr) minmax(0, 0.85fr);
  align-items: center;
  gap: 65px;
}

.ed-eyebrow.light {
  color: #e4b079;
}

.cross-copy h2 {
  margin-top: 11px;
  font-family: var(--font-serif);
  font-size: clamp(27px, 3.4vw, 43px);
  line-height: 1.25;
  letter-spacing: -0.025em;
}

.cross-copy p {
  max-width: 560px;
  margin-top: 17px;
  color: rgba(245, 240, 230, 0.66);
  font-size: 13px;
  line-height: 1.9;
}

.cross-copy .btn {
  margin-top: 25px;
  border-color: #f5f0e6;
  background: #f5f0e6;
  color: var(--ink);
}

.cross-quote {
  padding-left: 30px;
  border-left: 1px solid rgba(245, 240, 230, 0.22);
}

.cross-quote-mark {
  color: #e4b079;
  font-family: var(--font-serif);
  font-size: 80px;
  line-height: 0.6;
  opacity: 0.7;
}

.cross-quote p {
  font-family: var(--font-serif);
  font-size: clamp(21px, 2.2vw, 29px);
  line-height: 1.65;
}

.cross-quote small {
  display: block;
  margin-top: 17px;
  color: rgba(245, 240, 230, 0.46);
  font-size: 10px;
  letter-spacing: 0.1em;
}

.loading-wrap {
  display: grid;
  grid-template-columns: 1.1fr 0.75fr;
  gap: 40px;
  padding: 50px 0 80px;
}

.loading-front {
  display: grid;
  align-content: start;
  gap: 14px;
}

.loading-kicker {
  width: 130px;
  height: 18px;
}

.loading-headline {
  width: 96%;
  height: 72px;
}

.loading-headline.short {
  width: 74%;
}

.loading-copy {
  width: 92%;
  height: 16px;
}

.loading-copy.short {
  width: 62%;
}

.loading-cover {
  min-height: 400px;
}

.load-error {
  margin-top: 45px;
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

@media (max-width: 1100px) {
  .front-grid {
    grid-template-columns: 1fr;
    gap: 35px;
  }

  .front-aside {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 0 30px;
  }

  .aside-head,
  .aside-note {
    grid-column: 1 / -1;
  }

  .aside-note {
    margin-top: 20px;
  }

  .channel-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (max-width: 760px) {
  .front {
    padding-top: 20px;
    padding-bottom: 45px;
  }

  .front-grid {
    display: block;
  }

  .lead-link {
    grid-template-columns: 1fr;
  }

  .lead-story h1 {
    font-size: clamp(36px, 9vw, 48px);
  }

  .lead-summary {
    font-size: 15px;
  }

  .lead-image {
    order: -1;
    min-height: 260px;
    max-height: 360px;
  }

  .lead-image img {
    min-height: 260px;
  }

  .front-aside {
    grid-template-columns: 1fr;
    margin-top: 26px;
  }

  .aside-note {
    display: none;
  }

  .channel-header {
    align-items: flex-start;
    flex-direction: column;
    gap: 12px;
  }

  .channel-header p {
    text-align: left;
  }

  .channel-grid {
    grid-template-columns: 1fr;
    border-left: 0;
  }

  .channel-block {
    min-height: 0;
    border-left: 1px solid var(--line);
  }

  .cross-band {
    margin-top: 60px;
    padding: 50px 0;
  }

  .cross-grid {
    grid-template-columns: 1fr;
    gap: 34px;
  }

  .cross-quote {
    padding-left: 20px;
  }

  .cross-quote p {
    font-size: 21px;
  }

  .loading-wrap {
    grid-template-columns: 1fr;
  }
}
</style>
