<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { ContentDetailResponse } from '../../types';
import { apiGet, apiPost, errorMessage, newEventId } from '../../lib/api';
import { authStore, updateUserForContext } from '../../lib/auth';
import { SITE_CONFIG, TOPIC_LABELS } from '../../lib/siteConfig';
import { useReadingTracker } from '../../lib/readingTracker';
import { toast } from '../../lib/toast';
import AdSlot from '../../components/AdSlot.vue';

const site = 'shiyue' as const;
const route = useRoute();
const router = useRouter();
const config = SITE_CONFIG[site];
const contentId = String(route.params.contentId || '');

const data = ref<ContentDetailResponse | null>(null);
const loading = ref(true);
const loadError = ref('');
const favorite = ref(false);
const favoriteBusy = ref(false);
const favoriteNote = ref('');

const trialOpen = ref(false);
const excerptRef = ref<HTMLElement | null>(null);
const readBusy = ref(false);
const readRecorded = ref(false);
const readDuplicate = ref(false);
const readMessage = ref('');

const session = computed(() => authStore.contexts[site].session);
const user = computed(() => session.value?.user || null);
const themeClass = computed(() => config.themeClass);
const canTrack = computed(() => Boolean(trialOpen.value && user.value?.personalizationEnabled));
const paragraphs = computed(() => (data.value?.content.body || '').split(/\n+/).filter(Boolean));
const previewText = computed(() => {
  const first = paragraphs.value[0] || '';
  return first.length > 180 ? `${first.slice(0, 180)}…` : first;
});
const meta = computed(() => data.value?.content.meta || {});
const topicLabel = computed(() => data.value?.content.topicLabel || TOPIC_LABELS[data.value?.content.topicId || ''] || '');
const loginLink = computed(() => ({ path: config.loginPath, query: { redirect: route.fullPath } }));

async function load(): Promise<void> {
  loading.value = true;
  loadError.value = '';
  try {
    const response = await apiGet<ContentDetailResponse>(site, `/api/content/${contentId}`);
    data.value = response;
    favorite.value = Boolean(response.content.favorite);
    document.title = `${response.content.title} · 拾页`;
  } catch (err) {
    loadError.value = errorMessage(err);
  } finally {
    loading.value = false;
  }
}

async function recordRead(seconds: number): Promise<void> {
  if (readBusy.value || readRecorded.value || readDuplicate.value) return;
  if (!user.value?.personalizationEnabled) return;
  readBusy.value = true;
  try {
    const response = await apiPost(site, '/api/events', {
      eventId: newEventId('read'),
      action: 'read',
      contentId,
      seconds: Math.min(30, Math.max(20, Math.round(seconds))),
      consentVersion: user.value.consentVersion,
    });
    if (response.counted) {
      readRecorded.value = true;
      readMessage.value = `已记录：${topicLabel.value} 兴趣 +1。可在右上角“偏好设置”中查看。`;
    } else {
      readDuplicate.value = true;
      readMessage.value = '这本书今天已经计过一次有效试读，重复阅读不会反复加分。';
    }
  } catch (err) {
    const message = errorMessage(err);
    readMessage.value = message;
    toast(message, 'error');
    if (err && typeof err === 'object' && 'code' in err && (err as any).code === 'STALE_CONSENT_VERSION') {
      // The account-wide consent version changed elsewhere; refresh the identity state.
      const me = await apiGet<{ session: { user: any } }>(site, '/api/auth/me').catch(() => null);
      if (me?.session?.user) updateUserForContext(site, me.session.user);
    }
  } finally {
    readBusy.value = false;
  }
}

const tracker = useReadingTracker({
  active: canTrack,
  target: excerptRef,
  seconds: 20,
  onComplete: recordRead,
});
const effectiveSeconds = tracker.elapsed;

watch(
  () => user.value?.consentVersion,
  async () => {
    tracker.reset();
    readRecorded.value = false;
    readDuplicate.value = false;
    readMessage.value = '';
    await load();
  },
);

watch(
  () => user.value?.personalizationEnabled,
  (enabled) => {
    if (!enabled) {
      tracker.reset();
      readRecorded.value = false;
      readDuplicate.value = false;
      readMessage.value = '';
    }
  },
);

async function toggleFavorite(): Promise<void> {
  if (!user.value) {
    toast('登录后才能收藏这本书', 'info');
    await router.push(loginLink.value);
    return;
  }
  if (favoriteBusy.value) return;
  favoriteBusy.value = true;
  favoriteNote.value = '';
  try {
    const next = !favorite.value;
    const response = await apiPost<{ favorite: boolean; counted: boolean; amount: number; reason?: string | null }>(
      site,
      '/api/favorites/toggle',
      {
        contentId,
        favorite: next,
        eventId: newEventId('fav'),
        consentVersion: user.value.consentVersion,
      },
    );
    favorite.value = response.favorite;
    if (next && response.counted) {
      favoriteNote.value = `已收藏，${topicLabel.value} 兴趣 +4`;
    } else if (next && response.reason === 'PERSONALIZATION_OFF') {
      favoriteNote.value = '已收藏；个性化关闭期间不会计入兴趣';
    } else if (next) {
      favoriteNote.value = '已收藏';
    } else if (response.counted) {
      favoriteNote.value = '已取消收藏，并移除了对应的兴趣贡献';
    } else {
      favoriteNote.value = '已取消收藏';
    }
  } catch (err) {
    const message = errorMessage(err);
    favoriteNote.value = message;
    toast(message, 'error');
  } finally {
    favoriteBusy.value = false;
  }
}

function startTrial(): void {
  trialOpen.value = true;
  nextTick(() => {
    excerptRef.value?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  });
}

function jumpToTrial(): void {
  trialOpen.value = true;
  nextTick(() => {
    excerptRef.value?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
}

async function shareCopy(): Promise<void> {
  try {
    await navigator.clipboard.writeText(window.location.href);
    toast('链接已复制', 'success');
  } catch {
    toast('当前浏览器不支持自动复制，请手动复制地址栏链接', 'info');
  }
}

load();
</script>

<template>
  <div class="theme-shiyue book-page" :class="themeClass">
    <div v-if="loading" class="site-container loading-wrap">
      <div class="skeleton skeleton-cover" />
      <div class="loading-copy">
        <div class="skeleton skeleton-line short" />
        <div class="skeleton skeleton-line title" />
        <div class="skeleton skeleton-line" />
        <div class="skeleton skeleton-line medium" />
      </div>
    </div>

    <div v-else-if="loadError" class="site-container">
      <div class="inline-error">
        {{ loadError }}
        <button type="button" class="text-btn" @click="load">重新加载</button>
      </div>
    </div>

    <template v-else-if="data">
      <div class="site-container">
        <nav class="breadcrumb" aria-label="面包屑">
          <RouterLink to="/shiyue">拾页</RouterLink>
          <span>/</span>
          <RouterLink :to="config.topicRoute(data.content.topicId)">{{ topicLabel }}</RouterLink>
          <span>/</span>
          <span class="current">{{ data.content.title }}</span>
        </nav>

        <section class="book-hero">
          <div class="cover-stage">
            <div class="cover-halo" aria-hidden="true" />
            <img class="book-cover" :src="data.content.coverUrl" :alt="`《${data.content.title}》封面`" />
            <div class="cover-caption">知投联盟 · 拾页图书</div>
          </div>

          <div class="book-info">
            <div class="book-tags">
              <span class="badge">{{ data.content.category }}</span>
              <span class="badge">{{ topicLabel }}</span>
              <span class="badge">{{ meta.year || '2025' }} 年</span>
            </div>
            <h1>{{ data.content.title }}</h1>
            <p class="book-subtitle">{{ data.content.subtitle }}</p>
            <div class="book-author">
              <span class="author-mark">{{ (meta.author || '拾').slice(0, 1) }}</span>
              <span>
                <strong>{{ meta.author || '拾页编辑部' }}</strong>
                <small>著 · {{ meta.publisher || '拾页文库' }}</small>
              </span>
            </div>
            <p class="book-summary">{{ data.content.summary }}</p>

            <dl class="book-meta">
              <div>
                <dt>页数</dt>
                <dd>{{ meta.pages || '—' }}</dd>
              </div>
              <div>
                <dt>有效试读</dt>
                <dd>20 秒起计</dd>
              </div>
              <div>
                <dt>收藏贡献</dt>
                <dd>+4 兴趣分</dd>
              </div>
            </dl>

            <div class="book-actions">
              <button
                type="button"
                class="btn btn-primary btn-lg"
                data-testid="start-trial"
                @click="jumpToTrial"
              >
                试读这一章
                <span aria-hidden="true">↓</span>
              </button>
              <button
                type="button"
                class="btn btn-lg favorite-btn"
                :class="{ 'is-active': favorite }"
                :disabled="favoriteBusy"
                data-testid="favorite"
                @click="toggleFavorite"
              >
                <span class="heart">{{ favorite ? '♥' : '♡' }}</span>
                {{ favorite ? '已收藏' : '收藏' }}
              </button>
              <button type="button" class="btn btn-ghost share-btn" @click="shareCopy">分享</button>
            </div>
            <p v-if="favoriteNote" class="favorite-note" data-testid="favorite-note">{{ favoriteNote }}</p>
            <p v-else class="favorite-hint">
              {{ user
                ? user.personalizationEnabled
                  ? '开启个性化时，收藏会为这本书的主题贡献 +4。'
                  : '个性化未开启：收藏会保留在书架，但不会进入兴趣画像。'
                : '登录并开启跨站个性化后，试读与收藏会影响你在其他站点的推荐。' }}
            </p>
          </div>
        </section>

        <AdSlot site="shiyue" :content-id="contentId" slot-id="shiyue_detail" variant="related" />

        <section id="trial" class="trial-section">
          <div class="section-head">
            <div>
              <div class="eyebrow">EXCERPT · 试读</div>
              <h2>先读一段，再决定要不要带走它</h2>
            </div>
            <div class="trial-status">
              <template v-if="user?.personalizationEnabled && trialOpen">
                <div class="trial-progress-label">
                  <span>前台有效试读</span>
                  <strong data-testid="read-seconds">{{ Math.floor(effectiveSeconds) }} / 20 秒</strong>
                </div>
                <div class="trial-progress">
                  <div class="trial-progress-fill" :style="{ width: `${Math.min(100, (effectiveSeconds / 20) * 100)}%` }" />
                </div>
              </template>
              <span v-else-if="trialOpen" class="trial-muted">
                {{ user ? '开启跨站个性化后，有效试读才会计入兴趣' : '登录并开启跨站个性化后，有效试读才会计入兴趣' }}
              </span>
              <span v-else class="trial-muted">点击开始试读，页面在前台阅读满 20 秒计一次</span>
            </div>
          </div>

          <div class="trial-paper">
            <template v-if="!trialOpen">
              <p class="trial-preview">{{ previewText }}</p>
              <div class="trial-fade" />
              <div class="trial-lock">
                <span class="lock-mark">“</span>
                <p>这一章还有更多内容。开始试读后，拾页会为你显示完整选段。</p>
                <button type="button" class="btn btn-primary" data-testid="trial-start" @click="startTrial">
                  开始试读 · 20 秒有效阅读
                </button>
              </div>
            </template>

            <template v-else>
              <div ref="excerptRef" class="trial-body" data-testid="excerpt">
                <p v-for="(paragraph, index) in paragraphs" :key="index" :class="{ 'drop-cap': index === 0 }">
                  {{ paragraph }}
                </p>
              </div>
              <div class="trial-foot">
                <div class="trial-foot-copy">
                  <span class="quote-mark">“</span>
                  <span>选段来自《{{ data.content.title }}》试读章节</span>
                </div>
                <div class="trial-foot-right">
                  <span v-if="readBusy" class="trial-reading"><span class="spinner" /> 正在记录行为…</span>
                  <span v-else-if="readRecorded" class="trial-done" data-testid="read-result">✓ {{ readMessage }}</span>
                  <span v-else-if="readDuplicate" class="trial-done" data-testid="read-result">{{ readMessage }}</span>
                  <span v-else-if="readMessage" class="trial-error">{{ readMessage }}</span>
                </div>
              </div>
            </template>
          </div>

          <p v-if="!user" class="login-hint">
            <RouterLink :to="loginLink">登录联盟账号</RouterLink>，让这次阅读参与三站推荐。
          </p>
          <p v-else-if="!user.personalizationEnabled" class="login-hint">
            个性化当前关闭。点击右上角头像中的“跨站个性化设置”，可了解数据用途并开启。
          </p>
        </section>

        <AdSlot site="shiyue" :content-id="contentId" slot-id="shiyue_excerpt" variant="excerpt" />

        <section v-if="data.related.length" class="related-section">
          <div class="section-head">
            <div>
              <div class="eyebrow">SAME SHELF</div>
              <h2>同一主题书架</h2>
            </div>
            <RouterLink :to="config.topicRoute(data.content.topicId)" class="section-link">
              查看全部{{ topicLabel }}图书 →
            </RouterLink>
          </div>
          <div class="related-grid">
            <RouterLink
              v-for="item in data.related"
              :key="item.id"
              :to="config.contentRoute(item)"
              class="related-card"
            >
              <img :src="item.coverUrl" :alt="`《${item.title}》封面`" loading="lazy" />
              <div class="related-copy">
                <div class="related-category">{{ item.category }}</div>
                <h3>{{ item.title }}</h3>
                <p>{{ item.summary }}</p>
              </div>
            </RouterLink>
          </div>
        </section>
      </div>
    </template>
  </div>
</template>

<style scoped>
.book-page {
  padding: 30px 0 20px;
}

.theme-shiyue.book-page {
  background:
    radial-gradient(circle at 10% 5%, rgba(179, 87, 50, 0.06), transparent 28%),
    var(--bg);
}

.loading-wrap {
  display: grid;
  grid-template-columns: 340px minmax(0, 1fr);
  gap: 58px;
  padding: 50px 0;
}

.skeleton-cover {
  height: 450px;
  border-radius: 16px;
}

.loading-copy {
  display: grid;
  align-content: start;
  gap: 16px;
  padding-top: 35px;
}

.skeleton-line {
  height: 14px;
  width: 80%;
}

.skeleton-line.short {
  width: 24%;
}

.skeleton-line.title {
  height: 54px;
  width: 75%;
}

.skeleton-line.medium {
  width: 55%;
}

.breadcrumb {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 9px;
  color: var(--muted);
  font-size: 12px;
}

.breadcrumb a:hover {
  color: var(--accent);
}

.breadcrumb .current {
  color: var(--ink-soft);
}

.book-hero {
  display: grid;
  grid-template-columns: minmax(250px, 340px) minmax(0, 1fr);
  gap: clamp(34px, 5.5vw, 78px);
  align-items: start;
  padding: 48px 0 34px;
}

.cover-stage {
  position: sticky;
  top: 112px;
}

.cover-halo {
  position: absolute;
  inset: 8% 0 -5% 8%;
  border: 1px solid var(--accent);
  border-radius: 50%;
  opacity: 0.18;
  transform: rotate(-8deg);
}

.book-cover {
  position: relative;
  z-index: 1;
  width: 100%;
  aspect-ratio: 4 / 5;
  object-fit: cover;
  border-radius: 10px 18px 18px 10px;
  box-shadow: 18px 28px 50px -22px rgba(40, 33, 24, 0.55), -7px 0 0 rgba(179, 87, 50, 0.34);
  transform: rotate(-1.4deg);
}

.cover-caption {
  margin-top: 22px;
  color: var(--muted);
  font-family: var(--font-mono);
  font-size: 10px;
  letter-spacing: 0.14em;
  text-align: center;
}

.book-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 7px;
}

.book-info h1 {
  max-width: 730px;
  margin: 22px 0 10px;
  font-family: var(--font-serif);
  font-size: clamp(40px, 5.2vw, 70px);
  font-weight: 700;
  letter-spacing: -0.035em;
  line-height: 1.12;
}

.book-subtitle {
  color: var(--ink-soft);
  font-family: var(--font-serif);
  font-size: clamp(18px, 2vw, 23px);
  line-height: 1.5;
}

.book-author {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-top: 25px;
}

.author-mark {
  display: grid;
  place-items: center;
  width: 37px;
  height: 37px;
  border-radius: 50%;
  background: var(--accent-2);
  color: #f9f4e9;
  font-family: var(--font-serif);
  font-size: 16px;
  font-weight: 700;
}

.book-author strong {
  display: block;
  font-size: 13px;
  line-height: 1.4;
}

.book-author small {
  color: var(--muted);
  font-size: 11px;
}

.book-summary {
  max-width: 720px;
  margin-top: 23px;
  color: var(--ink-soft);
  font-family: var(--font-serif);
  font-size: 17px;
  line-height: 1.9;
}

.book-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 24px 58px;
  margin: 30px 0 0;
  padding: 20px 0;
  border-top: 1px solid var(--line);
  border-bottom: 1px solid var(--line);
}

.book-meta div {
  min-width: 80px;
}

.book-meta dt {
  margin-bottom: 3px;
  color: var(--muted);
  font-size: 10px;
  letter-spacing: 0.09em;
}

.book-meta dd {
  color: var(--ink);
  font-size: 14px;
  font-weight: 650;
}

.book-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 11px;
  margin-top: 26px;
}

.favorite-btn {
  background: var(--surface);
  border-color: var(--line-strong);
}

.favorite-btn.is-active {
  border-color: var(--accent);
  color: var(--accent);
  background: var(--accent-soft);
}

.heart {
  font-size: 17px;
  line-height: 1;
}

.share-btn {
  margin-left: 4px;
}

.favorite-note {
  margin-top: 12px;
  color: var(--accent-2);
  font-size: 12px;
}

.favorite-hint,
.login-hint {
  margin-top: 12px;
  color: var(--muted);
  font-size: 11.5px;
  line-height: 1.7;
}

.login-hint a {
  color: var(--accent);
  font-weight: 650;
}

.section-head {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 30px;
  margin-bottom: 24px;
}

.eyebrow {
  color: var(--accent);
  font-family: var(--font-mono);
  font-size: 10px;
  letter-spacing: 0.15em;
}

.section-head h2 {
  margin-top: 8px;
  font-family: var(--font-serif);
  font-size: clamp(26px, 3vw, 38px);
  font-weight: 700;
  line-height: 1.25;
  letter-spacing: -0.025em;
}

.trial-section {
  margin-top: 42px;
}

.trial-status {
  flex: 0 0 auto;
  min-width: 220px;
  color: var(--muted);
  font-size: 11.5px;
  line-height: 1.6;
  text-align: right;
}

.trial-progress-label {
  display: flex;
  justify-content: space-between;
  gap: 24px;
}

.trial-progress-label strong {
  color: var(--accent);
  font-family: var(--font-mono);
  font-weight: 600;
}

.trial-progress {
  height: 4px;
  margin-top: 8px;
  overflow: hidden;
  border-radius: 999px;
  background: var(--line);
}

.trial-progress-fill {
  height: 100%;
  border-radius: inherit;
  background: var(--accent);
  transition: width 0.25s linear;
}

.trial-muted {
  display: inline-block;
  max-width: 330px;
}

.trial-paper {
  position: relative;
  overflow: hidden;
  padding: clamp(26px, 4vw, 48px);
  border: 1px solid var(--line);
  border-radius: 5px 18px 18px 5px;
  background:
    linear-gradient(90deg, rgba(179, 87, 50, 0.2) 0, rgba(179, 87, 50, 0.2) 3px, transparent 3px),
    var(--surface);
  box-shadow: 12px 24px 48px -38px rgba(30, 24, 17, 0.5);
}

.trial-preview {
  color: var(--ink-soft);
  font-family: var(--font-serif);
  font-size: 19px;
  line-height: 2;
}

.trial-fade {
  position: absolute;
  right: 0;
  bottom: 0;
  left: 0;
  height: 190px;
  background: linear-gradient(transparent, var(--surface) 76%);
}

.trial-lock {
  position: absolute;
  right: 0;
  bottom: 0;
  left: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 0 24px 34px;
  text-align: center;
}

.lock-mark {
  height: 44px;
  color: var(--accent);
  font-family: var(--font-serif);
  font-size: 92px;
  line-height: 1;
  opacity: 0.5;
}

.trial-lock p {
  max-width: 390px;
  margin: 6px 0 19px;
  color: var(--muted);
  font-size: 12.5px;
  line-height: 1.7;
}

.trial-body {
  max-width: 780px;
  margin-inline: auto;
}

.trial-body p {
  color: var(--ink-soft);
  font-family: var(--font-serif);
  font-size: clamp(18px, 1.7vw, 21px);
  line-height: 2;
  text-align: justify;
}

.trial-body p + p {
  margin-top: 1.2em;
}

.trial-body p.drop-cap::first-letter {
  float: left;
  margin: 6px 10px 0 0;
  color: var(--accent);
  font-size: 64px;
  font-weight: 700;
  line-height: 0.8;
}

.trial-foot {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 14px 30px;
  margin-top: 34px;
  padding-top: 18px;
  border-top: 1px solid var(--line);
  color: var(--muted);
  font-size: 11px;
}

.trial-foot-copy {
  display: flex;
  align-items: center;
  gap: 9px;
}

.quote-mark {
  color: var(--accent);
  font-family: var(--font-serif);
  font-size: 26px;
  line-height: 0.7;
}

.trial-reading,
.trial-done,
.trial-error {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  font-size: 11.5px;
}

.trial-done {
  color: var(--accent-2);
}

.trial-error {
  color: #a7392f;
}

.related-section {
  margin-top: 65px;
}

.section-link {
  color: var(--accent);
  font-size: 12px;
  font-weight: 650;
}

.related-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 20px;
}

.related-card {
  display: flex;
  gap: 17px;
  padding: 15px;
  border: 1px solid var(--line);
  border-radius: 15px;
  background: var(--surface);
  transition: border-color 0.2s, transform 0.2s;
}

.related-card:hover {
  border-color: var(--accent);
  transform: translateY(-3px);
}

.related-card img {
  flex: 0 0 94px;
  width: 94px;
  height: 126px;
  object-fit: cover;
  border-radius: 5px 9px 9px 5px;
  box-shadow: 5px 7px 18px -9px rgba(40, 33, 24, 0.55);
}

.related-category {
  color: var(--accent);
  font-size: 10px;
  font-weight: 650;
  letter-spacing: 0.05em;
}

.related-card h3 {
  margin: 5px 0 6px;
  font-family: var(--font-serif);
  font-size: 16px;
  line-height: 1.45;
}

.related-card p {
  display: -webkit-box;
  overflow: hidden;
  color: var(--muted);
  font-size: 11.5px;
  line-height: 1.65;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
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
  .book-hero {
    grid-template-columns: 230px minmax(0, 1fr);
    gap: 30px;
  }

  .related-grid {
    grid-template-columns: 1fr 1fr;
  }

  .section-head {
    align-items: flex-start;
    flex-direction: column;
    gap: 14px;
  }

  .trial-status {
    text-align: left;
    max-width: none;
    min-width: 0;
    width: 100%;
  }

  .trial-status .trial-progress {
    max-width: 300px;
  }
}

@media (max-width: 720px) {
  .book-page {
    padding-top: 20px;
  }

  .book-hero {
    grid-template-columns: 1fr;
    gap: 30px;
    padding-top: 25px;
  }

  .cover-stage {
    position: relative;
    top: 0;
    width: min(260px, 76%);
    margin: 0 auto;
  }

  .book-info h1 {
    font-size: 40px;
  }

  .book-summary {
    font-size: 15.5px;
  }

  .book-meta {
    gap: 16px 34px;
  }

  .related-grid {
    grid-template-columns: 1fr;
  }

  .trial-paper {
    padding: 26px 20px;
  }

  .trial-foot {
    align-items: flex-start;
    flex-direction: column;
  }

  .trial-lock {
    padding-bottom: 25px;
  }
}
</style>
