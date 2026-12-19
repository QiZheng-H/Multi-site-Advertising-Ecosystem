<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import type { ContentSummary, SiteContentResponse, Topic } from '../../types';
import { apiGet, errorMessage } from '../../lib/api';
import { TOPIC_LABELS, TOPIC_ORDER } from '../../lib/siteConfig';
import ShiyueBookCard from './ShiyueBookCard.vue';

const site = 'shiyue' as const;
const data = ref<SiteContentResponse | null>(null);
const loading = ref(true);
const error = ref('');

const topics = computed<Topic[]>(() => {
  const list = data.value?.topics || [];
  return [...list].sort((a, b) => TOPIC_ORDER.indexOf(a.id) - TOPIC_ORDER.indexOf(b.id));
});
const sections = computed(() => {
  const content = data.value?.content || [];
  return topics.value.map((topic) => ({
    ...topic,
    books: content.filter((item) => item.topicId === topic.id),
  }));
});
const featured = computed(() => data.value?.content[0] || null);
const heroCovers = computed(() => {
  const list = data.value?.content || [];
  const seen = new Set<string>();
  const picks: ContentSummary[] = [];
  for (const item of list) {
    if (seen.has(item.topicId)) continue;
    seen.add(item.topicId);
    picks.push(item);
    if (picks.length === 3) break;
  }
  return picks;
});
const totalBooks = computed(() => data.value?.content.length || 0);

async function load(): Promise<void> {
  loading.value = true;
  error.value = '';
  try {
    data.value = await apiGet<SiteContentResponse>(site, '/api/content?site=shiyue');
    document.title = '拾页 · 把一本好书，翻到下一章';
  } catch (err) {
    error.value = errorMessage(err);
  } finally {
    loading.value = false;
  }
}

onMounted(load);

function scrollToShelves(): void {
  document.getElementById('shelves')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}
</script>

<template>
  <div class="theme-shiyue home-page">
    <section class="hero">
      <div class="site-container hero-grid">
        <div class="hero-copy">
          <div class="hero-kicker">
            <span class="kicker-line" />
            拾页 · 慢读计划
          </div>
          <h1>
            把一本好书，<br />
            <em>翻到下一章。</em>
          </h1>
          <p class="hero-lead">
            在这里找一本真正想读的书：看简介、翻开一段试读，再把它放进书架。你的阅读偏好会与联盟里的昼报、声屿相连，但连接与断开都由你决定。
          </p>
          <div class="hero-actions">
            <RouterLink v-if="featured" :to="`/shiyue/book/${featured.id}`" class="btn btn-primary btn-lg">
              本期特藏 · {{ featured.title }}
            </RouterLink>
            <button type="button" class="btn btn-lg" @click="scrollToShelves">
              按主题找书 <span aria-hidden="true">↓</span>
            </button>
          </div>
          <div class="hero-note">
            <span class="hero-note-mark">6</span>
            <span>个共同主题 · {{ totalBooks }} 本可试读书目 · 每本至少 20 秒有效试读</span>
          </div>
        </div>

        <div class="hero-art" aria-hidden="true">
          <div class="hero-orbit hero-orbit-one" />
          <div class="hero-orbit hero-orbit-two" />
          <div class="hero-shelf" v-if="heroCovers.length">
            <RouterLink
              v-for="(cover, index) in heroCovers"
              :key="cover.id"
              :to="`/shiyue/book/${cover.id}`"
              class="hero-book"
              :class="`hero-book-${index + 1}`"
              :style="{ zIndex: 3 - index }"
            >
              <img :src="cover.coverUrl" :alt="`《${cover.title}》封面`" />
            </RouterLink>
          </div>
          <div class="hero-quote">
            <span>“</span>
            一本书不是逃离生活，<br />而是让生活多出一种看法。
          </div>
          <div class="hero-stamp">知投联盟<br />合作站点</div>
        </div>
      </div>
    </section>

    <div class="topic-ribbon">
      <div class="site-container topic-ribbon-inner">
        <span class="ribbon-label">共同主题</span>
        <RouterLink
          v-for="topic in topics"
          :key="topic.id"
          :to="`/shiyue/topic/${topic.id}`"
          class="ribbon-link"
        >
          {{ topic.label }}
        </RouterLink>
      </div>
    </div>

    <div v-if="loading" class="site-container shelves loading-state">
      <div v-for="n in 3" :key="n" class="loading-shelf">
        <div class="skeleton loading-title" />
        <div class="loading-cards">
          <div class="skeleton loading-card" />
          <div class="skeleton loading-card" />
        </div>
      </div>
    </div>

    <div v-else-if="error" class="site-container">
      <div class="inline-error load-error">
        {{ error }}
        <button type="button" class="text-btn" @click="load">重新加载</button>
      </div>
    </div>

    <template v-else>
      <section id="shelves" class="site-container shelves">
        <div class="shelves-intro">
          <div class="eyebrow">SIX SHELVES · 主题书架</div>
          <h2>从你此刻想读的东西开始</h2>
          <p>每个共同主题下有两本可试读的书，同一主题也贯穿昼报的频道与声屿的节目分类。</p>
        </div>

        <div class="shelf-list">
          <section v-for="(section, index) in sections" :key="section.id" class="shelf">
            <header class="shelf-head">
              <div class="shelf-number">{{ String(index + 1).padStart(2, '0') }}</div>
              <div class="shelf-title">
                <div class="shelf-label">{{ section.label }}</div>
                <p>{{ section.description }}</p>
              </div>
              <RouterLink :to="`/shiyue/topic/${section.id}`" class="shelf-link">
                浏览{{ section.label }}书架 →
              </RouterLink>
            </header>
            <div class="shelf-grid">
              <ShiyueBookCard v-for="book in section.books" :key="book.id" :item="book" />
              <div v-if="!section.books.length" class="shelf-empty">这个主题暂未上架图书。</div>
            </div>
          </section>
        </div>
      </section>

      <section class="signal-band">
        <div class="site-container signal-inner">
          <div class="signal-copy">
            <div class="eyebrow">YOUR READING, YOUR CHOICE</div>
            <h2>阅读如何变成推荐信号</h2>
            <p>只有登录并主动开启跨站个性化后，有效试读与收藏才会汇入统一画像；它们在近 30 天里按 7 天半衰期衰减，在另一座站点被用于推荐。</p>
            <RouterLink to="/shiyue/login" class="btn btn-primary">登录后管理我的偏好</RouterLink>
          </div>
          <div class="signal-rules">
            <div class="signal-rule">
              <strong>+1</strong>
              <span>在前台有效试读 20 秒</span>
              <small>同一本书、同一天只计一次</small>
            </div>
            <div class="signal-rule">
              <strong>+4</strong>
              <span>收藏一本书</span>
              <small>取消收藏时移除原贡献</small>
            </div>
            <div class="signal-rule">
              <strong>0</strong>
              <span>广告曝光与点击</span>
              <small>只用于效果统计，不参与兴趣</small>
            </div>
          </div>
        </div>
      </section>

      <section class="closing">
        <div class="site-container closing-inner">
          <span class="closing-quote">“</span>
          <p>我们相信，推荐不是替你做决定，<br />而是在你想读点什么的时候，刚好递来一本合适书。</p>
          <span class="closing-sign">拾页编辑部</span>
        </div>
      </section>
    </template>
  </div>
</template>

<style scoped>
.home-page {
  overflow: hidden;
}

.hero {
  position: relative;
  padding: 56px 0 68px;
  background:
    radial-gradient(circle at 84% 28%, rgba(179, 87, 50, 0.14), transparent 28%),
    linear-gradient(120deg, #f7f2e7 0%, #f2eadb 58%, #eee1cc 100%);
}

.hero::before {
  content: "";
  position: absolute;
  inset: 0;
  background-image: repeating-linear-gradient(0deg, transparent 0, transparent 33px, rgba(33, 48, 39, 0.035) 34px);
  pointer-events: none;
}

.hero-grid {
  position: relative;
  display: grid;
  grid-template-columns: minmax(0, 1.05fr) minmax(420px, 0.95fr);
  align-items: center;
  gap: 40px;
  min-height: 530px;
}

.hero-kicker {
  display: flex;
  align-items: center;
  gap: 12px;
  color: var(--accent);
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.16em;
}

.kicker-line {
  width: 36px;
  height: 1px;
  background: var(--accent);
}

.hero-copy h1 {
  margin-top: 25px;
  font-family: var(--font-serif);
  font-size: clamp(52px, 6.8vw, 94px);
  font-weight: 700;
  line-height: 1.07;
  letter-spacing: -0.055em;
}

.hero-copy h1 em {
  color: var(--accent);
  font-style: normal;
}

.hero-lead {
  max-width: 530px;
  margin-top: 28px;
  color: var(--ink-soft);
  font-size: 15px;
  line-height: 1.95;
}

.hero-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
  margin-top: 32px;
}

.hero-note {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-top: 25px;
  color: var(--muted);
  font-size: 11.5px;
}

.hero-note-mark {
  display: grid;
  place-items: center;
  width: 31px;
  height: 31px;
  border: 1px solid var(--accent);
  border-radius: 50%;
  color: var(--accent);
  font-family: var(--font-serif);
  font-size: 17px;
  font-weight: 700;
}

.hero-art {
  position: relative;
  height: 500px;
}

.hero-orbit {
  position: absolute;
  border: 1px solid var(--accent);
  border-radius: 50%;
  opacity: 0.2;
}

.hero-orbit-one {
  top: 10%;
  right: 7%;
  width: 380px;
  height: 380px;
}

.hero-orbit-two {
  top: 23%;
  right: 21%;
  width: 210px;
  height: 210px;
}

.hero-shelf {
  position: absolute;
  inset: 0;
}

.hero-book {
  position: absolute;
  display: block;
  transition: transform 0.5s var(--ease);
}

.hero-book img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  border-radius: 6px 13px 13px 6px;
  box-shadow: 18px 30px 42px -24px rgba(35, 27, 17, 0.6);
}

.hero-book-1 {
  top: 73px;
  left: 28%;
  width: 230px;
  height: 288px;
  transform: rotate(2deg);
}

.hero-book-2 {
  top: 120px;
  left: 6%;
  width: 175px;
  height: 219px;
  transform: rotate(-9deg);
}

.hero-book-3 {
  top: 205px;
  left: 48%;
  width: 175px;
  height: 219px;
  transform: rotate(9deg);
}

.hero-book:hover {
  animation: float-book 2.6s ease-in-out infinite;
}

@keyframes float-book {
  50% {
    translate: 0 -8px;
  }
}

.hero-quote {
  position: absolute;
  right: 0;
  bottom: 5px;
  width: 204px;
  padding: 17px 17px 16px;
  border-left: 2px solid var(--accent);
  background: rgba(251, 247, 238, 0.8);
  color: var(--ink-soft);
  font-family: var(--font-serif);
  font-size: 13px;
  line-height: 1.8;
  backdrop-filter: blur(8px);
}

.hero-quote span {
  display: block;
  height: 17px;
  color: var(--accent);
  font-size: 40px;
  line-height: 0.8;
}

.hero-stamp {
  position: absolute;
  top: 34px;
  right: 24px;
  width: 58px;
  height: 58px;
  display: grid;
  place-items: center;
  border: 1px solid var(--accent);
  border-radius: 50%;
  color: var(--accent);
  font-family: var(--font-serif);
  font-size: 9px;
  line-height: 1.45;
  text-align: center;
  transform: rotate(10deg);
}

.topic-ribbon {
  border-top: 1px solid var(--line);
  border-bottom: 1px solid var(--line);
  background: var(--surface);
}

.topic-ribbon-inner {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 5px 22px;
  min-height: 58px;
}

.ribbon-label {
  margin-right: 7px;
  color: var(--accent);
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.12em;
}

.ribbon-link {
  color: var(--ink-soft);
  font-family: var(--font-serif);
  font-size: 14px;
  transition: color 0.2s;
}

.ribbon-link:hover {
  color: var(--accent);
}

.shelves {
  padding-top: 88px;
}

.shelves-intro {
  max-width: 650px;
  margin-bottom: 28px;
}

.eyebrow {
  color: var(--accent);
  font-family: var(--font-mono);
  font-size: 10px;
  letter-spacing: 0.16em;
}

.shelves-intro h2,
.signal-copy h2 {
  margin-top: 12px;
  font-family: var(--font-serif);
  font-size: clamp(32px, 4.2vw, 48px);
  font-weight: 700;
  line-height: 1.2;
  letter-spacing: -0.03em;
}

.shelves-intro p {
  max-width: 540px;
  margin-top: 14px;
  color: var(--muted);
  font-size: 14px;
  line-height: 1.8;
}

.shelf-list {
  display: grid;
  gap: 60px;
}

.shelf-head {
  display: flex;
  align-items: flex-end;
  gap: 19px;
  padding-bottom: 15px;
  border-bottom: 1px solid var(--line-strong);
  margin-bottom: 22px;
}

.shelf-number {
  flex: 0 0 auto;
  color: var(--accent);
  font-family: var(--font-serif);
  font-size: 33px;
  font-weight: 700;
  line-height: 0.9;
  opacity: 0.85;
}

.shelf-title {
  flex: 1;
}

.shelf-label {
  font-family: var(--font-serif);
  font-size: 26px;
  font-weight: 700;
  line-height: 1.2;
}

.shelf-title p {
  margin-top: 5px;
  color: var(--muted);
  font-size: 12px;
}

.shelf-link {
  flex: 0 0 auto;
  color: var(--accent);
  font-size: 12px;
  font-weight: 650;
}

.shelf-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 18px;
}

.shelf-empty {
  grid-column: 1 / -1;
  padding: 30px;
  border: 1px dashed var(--line-strong);
  border-radius: 14px;
  color: var(--muted);
  text-align: center;
}

.signal-band {
  margin-top: 100px;
  padding: 78px 0;
  background: var(--accent-2);
  color: #f6f0e4;
}

.signal-inner {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1.05fr);
  align-items: center;
  gap: 70px;
}

.signal-band .eyebrow {
  color: #e8b576;
}

.signal-copy h2 {
  color: #f9f3e8;
}

.signal-copy p {
  max-width: 480px;
  margin-top: 18px;
  color: rgba(246, 240, 228, 0.72);
  font-size: 13px;
  line-height: 1.9;
}

.signal-copy .btn {
  margin-top: 25px;
  border-color: #f5ede0;
  background: #f5ede0;
  color: #23352b;
}

.signal-rules {
  display: grid;
  gap: 0;
  border-top: 1px solid rgba(246, 240, 228, 0.22);
}

.signal-rule {
  display: grid;
  grid-template-columns: 70px 1fr;
  align-items: center;
  gap: 0 20px;
  padding: 19px 0;
  border-bottom: 1px solid rgba(246, 240, 228, 0.18);
}

.signal-rule strong {
  grid-row: span 2;
  color: #e8b576;
  font-family: var(--font-serif);
  font-size: 37px;
  font-weight: 600;
  line-height: 1;
}

.signal-rule span {
  font-size: 14px;
  font-weight: 600;
}

.signal-rule small {
  color: rgba(246, 240, 228, 0.6);
  font-size: 11px;
}

.closing {
  padding: 110px 0 100px;
  text-align: center;
}

.closing-inner {
  display: flex;
  flex-direction: column;
  align-items: center;
}

.closing-quote {
  color: var(--accent);
  font-family: var(--font-serif);
  font-size: 90px;
  line-height: 0.6;
  opacity: 0.55;
}

.closing p {
  margin-top: 16px;
  font-family: var(--font-serif);
  font-size: clamp(24px, 3vw, 36px);
  font-weight: 600;
  line-height: 1.55;
  letter-spacing: -0.02em;
}

.closing-sign {
  margin-top: 22px;
  color: var(--muted);
  font-size: 11px;
  letter-spacing: 0.1em;
}

.loading-state {
  padding-top: 70px;
}

.loading-shelf + .loading-shelf {
  margin-top: 50px;
}

.loading-title {
  width: 210px;
  height: 38px;
  margin-bottom: 20px;
}

.loading-cards {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 18px;
}

.loading-card {
  height: 240px;
}

.load-error {
  margin-top: 50px;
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

@media (max-width: 1040px) {
  .hero-grid {
    grid-template-columns: 1fr;
    gap: 20px;
    min-height: 0;
  }

  .hero-art {
    height: 380px;
    max-width: 560px;
    margin: 0 auto;
    width: 100%;
  }

  .hero-book-1 {
    top: 20px;
  }

  .hero-book-2 {
    top: 75px;
  }

  .hero-book-3 {
    top: 150px;
  }

  .hero-quote {
    bottom: -12px;
  }

  .signal-inner {
    grid-template-columns: 1fr;
    gap: 35px;
  }
}

@media (max-width: 760px) {
  .hero {
    padding: 38px 0 44px;
  }

  .hero-copy h1 {
    font-size: clamp(45px, 12vw, 62px);
  }

  .hero-lead {
    font-size: 13.5px;
  }

  .hero-art {
    height: 300px;
  }

  .hero-book-1 {
    left: 27%;
    width: 170px;
    height: 213px;
  }

  .hero-book-2 {
    left: 1%;
    width: 130px;
    height: 163px;
  }

  .hero-book-3 {
    left: 52%;
    top: 118px;
    width: 130px;
    height: 163px;
  }

  .hero-orbit-one {
    width: 270px;
    height: 270px;
  }

  .hero-quote {
    display: none;
  }

  .hero-stamp {
    top: 10px;
  }

  .shelf-head {
    flex-wrap: wrap;
    gap: 10px 15px;
  }

  .shelf-link {
    flex-basis: 100%;
  }

  .shelf-grid,
  .loading-cards {
    grid-template-columns: 1fr;
  }

  .shelves {
    padding-top: 55px;
  }

  .shelf-list {
    gap: 46px;
  }

  .signal-band {
    margin-top: 65px;
    padding: 50px 0;
  }

  .closing {
    padding: 70px 0 70px;
  }
}
</style>
