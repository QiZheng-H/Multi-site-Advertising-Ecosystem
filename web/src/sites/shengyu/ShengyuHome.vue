<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import type { ContentSummary, SiteContentResponse, Topic } from '../../types';
import { apiGet, errorMessage } from '../../lib/api';
import { formatDuration } from '../../lib/format';
import { TOPIC_LABELS, TOPIC_ORDER } from '../../lib/siteConfig';
import ShengyuEpisodeCard from './ShengyuEpisodeCard.vue';

const site = 'shengyu' as const;
const data = ref<SiteContentResponse | null>(null);
const loading = ref(true);
const error = ref('');
const selectedTopic = ref('all');

const topics = computed<Topic[]>(() =>
  [...(data.value?.topics || [])].sort((a, b) => TOPIC_ORDER.indexOf(a.id) - TOPIC_ORDER.indexOf(b.id)),
);
const episodes = computed<ContentSummary[]>(() => data.value?.content || []);
const hero = computed(() => episodes.value.find((item) => item.id === 'shengyu-tech-1') || episodes.value[0] || null);
const filtered = computed(() =>
  selectedTopic.value === 'all' ? episodes.value : episodes.value.filter((item) => item.topicId === selectedTopic.value),
);
const barHeights = [22, 40, 58, 34, 76, 52, 92, 44, 64, 30, 48, 70, 38, 26, 54, 42, 28];

async function load(): Promise<void> {
  loading.value = true;
  error.value = '';
  try {
    data.value = await apiGet<SiteContentResponse>(site, '/api/content?site=shengyu');
    document.title = '声屿 · 让声音，带你抵达另一座岛';
  } catch (err) {
    error.value = errorMessage(err);
  } finally {
    loading.value = false;
  }
}

onMounted(load);

function selectTopic(id: string): void {
  selectedTopic.value = id;
  document.getElementById('all-episodes')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}
</script>

<template>
  <div class="theme-shengyu home-page">
    <section class="hero">
      <div class="hero-glow" aria-hidden="true" />
      <div class="site-container hero-grid">
        <div class="hero-copy">
          <div class="hero-kicker">
            <span class="kicker-dot" />
            SHENGYU ORIGINALS · 声屿独家
          </div>
          <h1>让声音，<br /><em>带你抵达另一座岛。</em></h1>
          <p class="hero-lead">
            节目、片段与收藏都在这里。当你真正听进去一段声音，兴趣画像会与拾页、昼报相连——下一页该遇见什么，由你的耳朵决定。
          </p>
          <div class="hero-actions">
            <RouterLink v-if="hero" :to="`/shengyu/episode/${hero.id}`" class="btn btn-primary btn-lg">
              <span class="play-icon">▶</span> 收听本期 · {{ hero.title }}
            </RouterLink>
            <a href="#all-episodes" class="btn btn-lg hero-ghost">浏览全部节目</a>
          </div>
          <div class="hero-footnote">
            <span><i /> 本地可播放音频</span>
            <span><i /> 听完 50% 打一次有效收听</span>
            <span><i /> 三站共用兴趣画像</span>
          </div>
        </div>

        <div class="hero-art" v-if="hero">
          <div class="art-orbit art-orbit-1" />
          <div class="art-orbit art-orbit-2" />
          <div class="art-orbit art-orbit-3" />
          <div class="art-cover">
            <RouterLink :to="`/shengyu/episode/${hero.id}`" class="art-cover-link">
              <img :src="hero.coverUrl" :alt="hero.title" />
              <span class="art-cover-play">▶</span>
            </RouterLink>
            <div class="art-cover-meta">
              <span>{{ hero.meta.showName }}</span>
              <span>{{ formatDuration(hero.meta.durationSeconds) }}</span>
            </div>
          </div>
          <div class="art-wave" aria-hidden="true">
            <span v-for="(height, index) in barHeights" :key="index" :style="{ height: `${height}%` }" />
          </div>
          <div class="art-caption">
            <small>NOW HEARING</small>
            <strong>{{ hero.title }}</strong>
          </div>
        </div>
      </div>
    </section>

    <template v-if="loading">
      <div class="site-container loading-state">
        <div class="skeleton loading-filter" />
        <div class="loading-grid">
          <div v-for="n in 6" :key="n" class="skeleton loading-card" />
        </div>
      </div>
    </template>

    <div v-else-if="error" class="site-container">
      <div class="inline-error load-error">
        {{ error }}
        <button type="button" class="text-btn" @click="load">重新加载</button>
      </div>
    </div>

    <template v-else>
      <section id="all-episodes" class="episodes site-container">
        <header class="episodes-head">
          <div>
            <div class="eyebrow">ALL EPISODES · 全部节目</div>
            <h2>挑一个声音，陪今天一会儿</h2>
          </div>
          <p>六个共同主题，每类两集；每一集都有可以本地播放的短音频。</p>
        </header>

        <div class="filter-row" role="tablist" aria-label="按主题筛选节目">
          <button
            type="button"
            class="filter-chip"
            :class="{ active: selectedTopic === 'all' }"
            role="tab"
            :aria-selected="selectedTopic === 'all'"
            @click="selectedTopic = 'all'"
          >
            全部 <span>{{ episodes.length }}</span>
          </button>
          <button
            v-for="topic in topics"
            :key="topic.id"
            type="button"
            class="filter-chip"
            :class="{ active: selectedTopic === topic.id }"
            role="tab"
            :aria-selected="selectedTopic === topic.id"
            @click="selectTopic(topic.id)"
          >
            {{ topic.label }}
            <span>{{ episodes.filter((item) => item.topicId === topic.id).length }}</span>
          </button>
        </div>

        <div class="episode-grid">
          <ShengyuEpisodeCard v-for="item in filtered" :key="item.id" :item="item" />
        </div>
        <p v-if="!filtered.length" class="empty-filter">这个分类下暂时没有单集，换一个主题试试。</p>
      </section>

      <section class="signal-band">
        <div class="site-container signal-grid">
          <div class="signal-copy">
            <div class="eyebrow light">LISTEN, THEN IT CHANGES</div>
            <h2>听完半集，<br />另一座岛的推荐就会改变。</h2>
            <p>
              只有登录并主动开启跨站个性化后，声屿才会把有效收听计入兴趣画像。实际播放时长达到单集一半记 +3；拖动进度条不会增加有效时长。你也可以随时关闭或清除。
            </p>
            <RouterLink to="/shengyu/login" class="btn btn-primary">登录后管理我的收听偏好</RouterLink>
          </div>
          <div class="signal-visual">
            <div class="signal-card signal-card-top">
              <span class="signal-card-index">01</span>
              <div>
                <strong>实际播放 ≥ 50%</strong>
                <small>同一单集每天只计一次</small>
              </div>
              <span class="signal-point">+3</span>
            </div>
            <div class="signal-card">
              <span class="signal-card-index">02</span>
              <div>
                <strong>收藏这一集</strong>
                <small>取消收藏移除原贡献</small>
              </div>
              <span class="signal-point">+4</span>
            </div>
            <div class="signal-card">
              <span class="signal-card-index">03</span>
              <div>
                <strong>在昼报看到变化</strong>
                <small>兴趣按 7 天半衰期衰减</small>
              </div>
              <span class="signal-arrow">→</span>
            </div>
          </div>
        </div>
      </section>

      <section class="closing site-container">
        <span class="closing-mark">~</span>
        <p>“把耳朵借给一段声音，<br />也是把今天还给自己。”</p>
        <span class="closing-sign">声屿编辑部</span>
      </section>
    </template>
  </div>
</template>

<style scoped>
.home-page {
  background:
    radial-gradient(ellipse at 78% 3%, rgba(79, 209, 197, 0.13), transparent 34%),
    var(--bg);
  overflow: hidden;
}

.hero {
  position: relative;
  padding: 50px 0 78px;
}

.hero-glow {
  position: absolute;
  top: -180px;
  right: 8%;
  width: 600px;
  height: 600px;
  border-radius: 50%;
  background: rgba(39, 153, 158, 0.16);
  filter: blur(100px);
  pointer-events: none;
}

.hero-grid {
  position: relative;
  display: grid;
  grid-template-columns: minmax(0, 1.02fr) minmax(390px, 0.98fr);
  align-items: center;
  gap: 40px;
  min-height: 580px;
}

.hero-kicker {
  display: flex;
  align-items: center;
  gap: 10px;
  color: var(--accent);
  font-family: var(--font-mono);
  font-size: 10px;
  font-weight: 600;
  letter-spacing: 0.14em;
}

.kicker-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--accent);
  box-shadow: 0 0 0 5px rgba(79, 209, 197, 0.12);
}

.hero-copy h1 {
  margin-top: 25px;
  font-size: clamp(48px, 6.4vw, 88px);
  font-weight: 750;
  line-height: 1.08;
  letter-spacing: -0.055em;
}

.hero-copy h1 em {
  color: var(--accent);
  font-style: normal;
}

.hero-lead {
  max-width: 530px;
  margin-top: 26px;
  color: var(--ink-soft);
  font-size: 15px;
  line-height: 1.95;
}

.hero-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 11px;
  margin-top: 31px;
}

.play-icon {
  display: inline-grid;
  place-items: center;
  width: 22px;
  height: 22px;
  border-radius: 50%;
  background: rgba(5, 35, 37, 0.16);
  font-size: 9px;
}

.hero-ghost {
  border-color: var(--line-strong);
  color: var(--ink);
}

.hero-ghost:hover {
  border-color: var(--accent);
  background: var(--accent-soft);
}

.hero-footnote {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 22px;
  margin-top: 27px;
  color: var(--muted);
  font-size: 11px;
}

.hero-footnote span {
  display: inline-flex;
  align-items: center;
  gap: 7px;
}

.hero-footnote i {
  width: 4px;
  height: 4px;
  border-radius: 50%;
  background: var(--accent);
}

.hero-art {
  position: relative;
  height: 510px;
}

.art-orbit {
  position: absolute;
  border: 1px solid rgba(79, 209, 197, 0.22);
  border-radius: 50%;
}

.art-orbit-1 {
  top: 5%;
  right: 2%;
  width: 400px;
  height: 400px;
}

.art-orbit-2 {
  top: 18%;
  right: 14%;
  width: 280px;
  height: 280px;
}

.art-orbit-3 {
  top: 31%;
  right: 27%;
  width: 160px;
  height: 160px;
  background: rgba(79, 209, 197, 0.04);
}

.art-cover {
  position: absolute;
  top: 32px;
  right: 17%;
  width: 280px;
  padding: 11px;
  border: 1px solid var(--line);
  border-radius: 29px;
  background: rgba(18, 44, 48, 0.9);
  box-shadow: 0 38px 80px -36px rgba(0, 0, 0, 0.8);
  transform: rotate(3deg);
}

.art-cover-link {
  position: relative;
  display: block;
  overflow: hidden;
  border-radius: 19px;
  aspect-ratio: 4 / 5;
}

.art-cover-link img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.art-cover-play {
  position: absolute;
  right: 15px;
  bottom: 15px;
  display: grid;
  place-items: center;
  width: 50px;
  height: 50px;
  border-radius: 50%;
  background: var(--accent);
  color: #062325;
  font-size: 14px;
  box-shadow: 0 10px 26px -10px rgba(79, 209, 197, 0.9);
}

.art-cover-meta {
  display: flex;
  justify-content: space-between;
  gap: 10px;
  padding: 12px 5px 3px;
  color: var(--muted);
  font-size: 10px;
}

.art-cover-meta span:first-child {
  color: var(--accent);
  font-weight: 650;
}

.art-wave {
  position: absolute;
  right: 0;
  bottom: 91px;
  display: flex;
  align-items: center;
  gap: 4px;
  width: 190px;
  height: 72px;
  transform: rotate(-4deg);
  opacity: 0.75;
}

.art-wave span {
  flex: 1;
  border-radius: 99px;
  background: linear-gradient(180deg, rgba(79, 209, 197, 0.9), rgba(79, 209, 197, 0.18));
}

.art-caption {
  position: absolute;
  bottom: 5px;
  left: 0;
  display: flex;
  flex-direction: column;
  gap: 7px;
  max-width: 280px;
}

.art-caption small {
  color: var(--accent);
  font-family: var(--font-mono);
  font-size: 9px;
  letter-spacing: 0.15em;
}

.art-caption strong {
  font-size: 21px;
  font-weight: 650;
  line-height: 1.35;
}

.episodes {
  padding-top: 25px;
}

.episodes-head {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 30px;
  padding-bottom: 22px;
  border-bottom: 1px solid var(--line-strong);
}

.eyebrow {
  color: var(--accent);
  font-family: var(--font-mono);
  font-size: 10px;
  letter-spacing: 0.15em;
}

.episodes-head h2,
.signal-copy h2 {
  margin-top: 11px;
  font-size: clamp(31px, 4vw, 48px);
  font-weight: 700;
  line-height: 1.18;
  letter-spacing: -0.035em;
}

.episodes-head p {
  max-width: 330px;
  color: var(--muted);
  font-size: 12.5px;
  line-height: 1.75;
  text-align: right;
}

.filter-row {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin: 24px 0 26px;
}

.filter-chip {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  min-height: 36px;
  padding: 0 15px;
  border: 1px solid var(--line);
  border-radius: 999px;
  background: transparent;
  color: var(--ink-soft);
  font-size: 12px;
  font-weight: 600;
  transition: background 0.2s, border-color 0.2s, color 0.2s;
}

.filter-chip span {
  color: var(--muted);
  font-family: var(--font-mono);
  font-size: 9px;
}

.filter-chip:hover {
  border-color: var(--accent);
  color: var(--ink);
}

.filter-chip.active {
  border-color: var(--accent);
  background: var(--accent);
  color: #062325;
}

.filter-chip.active span {
  color: rgba(6, 35, 37, 0.65);
}

.episode-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 19px;
}

.empty-filter {
  padding: 40px;
  color: var(--muted);
  text-align: center;
  font-size: 13px;
}

.signal-band {
  margin-top: 90px;
  padding: 75px 0;
  background:
    radial-gradient(circle at 80% 20%, rgba(79, 209, 197, 0.16), transparent 30%),
    var(--surface);
  border-top: 1px solid var(--line);
  border-bottom: 1px solid var(--line);
}

.signal-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 0.95fr);
  align-items: center;
  gap: 80px;
}

.eyebrow.light {
  color: var(--accent);
}

.signal-copy p {
  max-width: 500px;
  margin-top: 18px;
  color: var(--muted);
  font-size: 13px;
  line-height: 1.9;
}

.signal-copy .btn {
  margin-top: 25px;
}

.signal-visual {
  display: grid;
  gap: 10px;
}

.signal-card {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 18px 20px;
  border: 1px solid var(--line);
  border-radius: 16px;
  background: var(--bg-soft);
}

.signal-card-top {
  border-color: rgba(79, 209, 197, 0.28);
  background: rgba(79, 209, 197, 0.06);
}

.signal-card-index {
  color: var(--accent);
  font-family: var(--font-mono);
  font-size: 11px;
}

.signal-card div {
  flex: 1;
}

.signal-card strong {
  display: block;
  font-size: 14px;
  font-weight: 600;
}

.signal-card small {
  color: var(--muted);
  font-size: 11px;
}

.signal-point {
  color: var(--accent);
  font-family: var(--font-mono);
  font-size: 17px;
  font-weight: 650;
}

.signal-arrow {
  color: var(--accent);
  font-size: 19px;
}

.closing {
  padding: 105px 0 110px;
  text-align: center;
}

.closing-mark {
  color: var(--accent);
  font-size: 54px;
  line-height: 0.5;
  opacity: 0.6;
}

.closing p {
  margin-top: 14px;
  font-size: clamp(24px, 3vw, 38px);
  font-weight: 600;
  line-height: 1.55;
  letter-spacing: -0.025em;
}

.closing-sign {
  display: block;
  margin-top: 20px;
  color: var(--muted);
  font-size: 11px;
  letter-spacing: 0.08em;
}

.loading-state {
  padding-top: 40px;
}

.loading-filter {
  width: 380px;
  max-width: 100%;
  height: 38px;
  margin-bottom: 25px;
  border-radius: 999px;
}

.loading-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 19px;
}

.loading-card {
  aspect-ratio: 3 / 4;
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

@media (max-width: 1030px) {
  .hero-grid {
    grid-template-columns: 1fr;
    gap: 20px;
    min-height: 0;
  }

  .hero-art {
    height: 450px;
    max-width: 540px;
    margin: 0 auto;
    width: 100%;
  }

  .art-cover {
    right: 20%;
  }

  .art-caption {
    left: 4%;
  }

  .art-wave {
    right: 1%;
  }

  .signal-grid {
    grid-template-columns: 1fr;
    gap: 32px;
  }
}

@media (max-width: 800px) {
  .episode-grid,
  .loading-grid {
    grid-template-columns: 1fr 1fr;
  }

  .episodes-head {
    align-items: flex-start;
    flex-direction: column;
    gap: 10px;
  }

  .episodes-head p {
    text-align: left;
  }
}

@media (max-width: 640px) {
  .hero {
    padding-top: 34px;
    padding-bottom: 45px;
  }

  .hero-copy h1 {
    font-size: clamp(43px, 12vw, 58px);
  }

  .hero-lead {
    font-size: 13.5px;
  }

  .hero-art {
    height: 350px;
  }

  .art-cover {
    top: 14px;
    right: 19%;
    width: 190px;
    padding: 8px;
    border-radius: 22px;
  }

  .art-cover-link {
    border-radius: 14px;
  }

  .art-cover-play {
    width: 37px;
    height: 37px;
    font-size: 11px;
  }

  .art-wave {
    bottom: 58px;
    width: 130px;
    height: 48px;
  }

  .art-caption {
    bottom: 0;
    max-width: 190px;
  }

  .art-caption strong {
    font-size: 16px;
  }

  .art-orbit-1 {
    width: 280px;
    height: 280px;
  }

  .art-orbit-2 {
    width: 200px;
    height: 200px;
  }

  .art-orbit-3 {
    width: 115px;
    height: 115px;
  }

  .episode-grid,
  .loading-grid {
    grid-template-columns: 1fr;
  }

  .filter-row {
    flex-wrap: nowrap;
    overflow-x: auto;
    margin-inline: -16px;
    padding: 0 16px 5px;
    scrollbar-width: none;
  }

  .filter-row::-webkit-scrollbar {
    display: none;
  }

  .filter-chip {
    flex: 0 0 auto;
  }

  .signal-band {
    margin-top: 60px;
    padding: 50px 0;
  }

  .closing {
    padding: 70px 0;
  }
}
</style>
