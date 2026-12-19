<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { ContentDetailResponse } from '../../types';
import { apiGet, apiPost, errorMessage, newEventId } from '../../lib/api';
import { authStore, updateUserForContext } from '../../lib/auth';
import { useFavorite } from '../../lib/favorite';
import { formatShortDate } from '../../lib/format';
import { SITE_CONFIG } from '../../lib/siteConfig';
import { useReadingTracker } from '../../lib/readingTracker';
import AdSlot from '../../components/AdSlot.vue';

const site = 'zhoubao' as const;
const route = useRoute();
const router = useRouter();
const config = SITE_CONFIG[site];
const contentId = String(route.params.contentId || '');

const data = ref<ContentDetailResponse | null>(null);
const loading = ref(true);
const loadError = ref('');
const favoriteInitial = ref(false);
const { favorite, busy: favoriteBusy, note: favoriteNote, toggle: toggleFavorite, syncFromServer } = useFavorite({
  site,
  contentId,
  initial: favoriteInitial,
});

const session = computed(() => authStore.contexts[site].session);
const user = computed(() => session.value?.user || null);
const enabled = computed(() => Boolean(user.value?.personalizationEnabled));
const paragraphs = computed(() => (data.value?.content.body || '').split(/\n+/).filter(Boolean));
const meta = computed(() => data.value?.content.meta || {});
const loginLink = computed(() => ({ path: config.loginPath, query: { redirect: route.fullPath } }));

const articleRef = ref<HTMLElement | null>(null);
const scrollPercent = ref(0);
const readBusy = ref(false);
const readDone = ref(false);
const readMessage = ref('');
const finishBusy = ref(false);
const finishSent = ref(false);
const finishDone = ref(false);
const finishMessage = ref('');

const canTrack = computed(() => enabled.value && Boolean(data.value));

async function handleReadComplete(seconds: number): Promise<void> {
  if (!user.value?.personalizationEnabled || readDone.value || readBusy.value) return;
  readBusy.value = true;
  try {
    const response = await apiPost(site, '/api/events', {
      eventId: newEventId('news-read'),
      action: 'read',
      contentId,
      seconds: Math.max(20, Math.round(seconds)),
      consentVersion: user.value.consentVersion,
    });
    readDone.value = true;
    readMessage.value = response.counted
      ? '已记录有效阅读：+1'
      : '这篇文章今天已计过有效阅读，不会重复加分';
    void maybeFinish();
  } catch (err) {
    const message = errorMessage(err);
    readMessage.value = `阅读行为未计入：${message}`;
    if (err && typeof err === 'object' && 'code' in err && (err as any).code === 'STALE_CONSENT_VERSION') {
      await refreshIdentity();
    }
  } finally {
    readBusy.value = false;
  }
}

const tracker = useReadingTracker({
  active: canTrack,
  target: articleRef,
  seconds: 20,
  onComplete: handleReadComplete,
});
const effectiveSeconds = tracker.elapsed;
const timeReady = computed(() => effectiveSeconds.value >= 20);

async function maybeFinish(): Promise<void> {
  if (!finishSent.value && !finishBusy.value && !finishDone.value && readDone.value) {
    if (!user.value?.personalizationEnabled) return;
    if (scrollPercent.value < 0.9 || effectiveSeconds.value < 20) return;
    finishSent.value = true;
    finishBusy.value = true;
    try {
      const response = await apiPost(site, '/api/events', {
        eventId: newEventId('news-finish'),
        action: 'finish',
        contentId,
        seconds: Math.max(20, Math.round(effectiveSeconds.value)),
        progressPercent: Math.min(100, Math.max(90, Math.round(scrollPercent.value * 100))),
        consentVersion: user.value.consentVersion,
      });
      finishDone.value = true;
      finishMessage.value = response.counted
        ? '已记录读完：额外 +2'
        : '今天已经记录过读完，不会重复加分';
    } catch (err) {
      const message = errorMessage(err);
      finishMessage.value = `读完记录失败：${message}`;
      finishSent.value = false;
    } finally {
      finishBusy.value = false;
    }
  }
}

watch([scrollPercent, timeReady, readDone], () => {
  void maybeFinish();
});

function updateProgress(): void {
  const element = articleRef.value;
  if (!element) {
    scrollPercent.value = 0;
    return;
  }
  const viewport = window.innerHeight || 1;
  const rect = element.getBoundingClientRect();
  const atBottom =
    Math.ceil(window.scrollY + viewport) >= document.documentElement.scrollHeight - 4;
  if (atBottom) {
    scrollPercent.value = 1;
    return;
  }
  const visible = viewport - rect.top;
  const ratio = visible / Math.max(1, rect.height);
  scrollPercent.value = Math.max(0, Math.min(1, ratio));
}

function onScroll(): void {
  updateProgress();
}

function resetReadingState(): void {
  tracker.reset();
  readDone.value = false;
  readMessage.value = '';
  finishDone.value = false;
  finishSent.value = false;
  finishMessage.value = '';
}

async function refreshIdentity(): Promise<void> {
  const me = await apiGet<{ session: { user: any } | null }>(site, '/api/auth/me').catch(() => null);
  if (me?.session?.user) updateUserForContext(site, me.session.user);
}

async function load(): Promise<void> {
  loading.value = true;
  loadError.value = '';
  try {
    const response = await apiGet<ContentDetailResponse>(site, `/api/content/${contentId}`);
    data.value = response;
    syncFromServer(Boolean(response.content.favorite));
    document.title = `${response.content.title} · 昼报`;
    await nextTick();
    updateProgress();
  } catch (err) {
    loadError.value = errorMessage(err);
  } finally {
    loading.value = false;
  }
}

watch(
  () => user.value?.consentVersion,
  async () => {
    resetReadingState();
    await load();
  },
);

watch(
  () => user.value?.personalizationEnabled,
  (value) => {
    if (!value && !finishDone.value) {
      finishMessage.value = '';
    }
  },
);

function shareCopy(): void {
  if (navigator.clipboard) {
    navigator.clipboard.writeText(window.location.href).catch(() => undefined);
  }
  import('../../lib/toast').then(({ toast }) => toast('链接已复制', 'success'));
}

function goToChannel(): void {
  if (data.value) router.push(config.topicRoute(data.value.content.topicId));
}

onMounted(() => {
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onScroll);
  void load();
});

onBeforeUnmount(() => {
  window.removeEventListener('scroll', onScroll);
  window.removeEventListener('resize', onScroll);
});

const timeWidth = computed(() => `${Math.min(100, (effectiveSeconds.value / 20) * 100)}%`);
const progressWidth = computed(() => `${Math.min(100, scrollPercent.value * 100)}%`);
</script>

<template>
  <div class="theme-zhoubao article-page">
    <div v-if="loading" class="site-container article-loading">
      <div class="skeleton loading-line short" />
      <div class="skeleton loading-title" />
      <div class="skeleton loading-line medium" />
      <div class="skeleton loading-cover" />
      <div class="skeleton loading-line" />
      <div class="skeleton loading-line" />
      <div class="skeleton loading-line short" />
    </div>

    <div v-else-if="loadError" class="site-container">
      <div class="inline-error load-error">
        {{ loadError }}
        <button type="button" class="text-btn" @click="load">重新加载</button>
      </div>
    </div>

    <template v-else-if="data">
      <article class="article-body-wrap">
        <header class="article-head site-container">
          <button type="button" class="back-channel" @click="goToChannel">
            ← {{ data.content.topicLabel || '频道' }}
          </button>
          <div class="article-kicker">
            <span class="article-category">{{ data.content.category }}</span>
            <span class="article-slash">/</span>
            <span>{{ data.content.topicLabel }}</span>
          </div>
          <h1>{{ data.content.title }}</h1>
          <p class="article-subtitle">{{ data.content.subtitle }}</p>
          <div class="article-byline">
            <span class="byline-avatar">{{ (meta.author || '昼').slice(0, 1) }}</span>
            <div class="byline-copy">
              <strong>{{ meta.author || '昼报编辑部' }}</strong>
              <small>{{ meta.role || '记者' }} · {{ formatShortDate(meta.publishedAt) }} · 约 {{ meta.readingMinutes || 4 }} 分钟</small>
            </div>
            <div class="article-actions">
              <button
                type="button"
                class="btn btn-sm favorite-button"
                :class="{ 'is-active': favorite }"
                :disabled="favoriteBusy"
                data-testid="favorite"
                @click="toggleFavorite"
              >
                <span>{{ favorite ? '♥' : '♡' }}</span>
                {{ favorite ? '已收藏' : '收藏' }}
              </button>
              <button type="button" class="icon-action" aria-label="复制文章链接" @click="shareCopy">↗</button>
            </div>
          </div>
          <p v-if="favoriteNote" class="favorite-note" data-testid="favorite-note">{{ favoriteNote }}</p>
          <figure class="article-cover">
            <img :src="data.content.coverUrl" :alt="data.content.title" />
          </figure>
        </header>

        <div class="article-column site-container">
          <div class="reading-strip" :class="{ 'is-off': user && !enabled }">
            <template v-if="user && enabled">
              <div class="reading-top">
                <div class="reading-title">
                  <span class="reading-pulse" />
                  <span>有效阅读</span>
                  <strong data-testid="read-seconds">{{ Math.floor(effectiveSeconds) }} / 20 秒</strong>
                </div>
                <div class="reading-title right">
                  <span>已读正文</span>
                  <strong data-testid="scroll-progress">{{ Math.round(scrollPercent * 100) }}%</strong>
                </div>
              </div>
              <div class="reading-bars">
                <div class="reading-bar">
                  <div class="reading-fill" :style="{ width: timeWidth }" />
                </div>
                <div class="reading-bar reading-bar-scroll">
                  <div class="reading-fill" :style="{ width: progressWidth }" />
                </div>
              </div>
              <div class="reading-foot">
                <span>正文在前台可见时计时，隐藏在后台自动暂停。</span>
                <span>读完至 90% 且阅读满 20 秒，额外 +2。</span>
              </div>
            </template>
            <template v-else-if="user">
              <div class="reading-off">
                <strong>跨站个性化当前关闭</strong>
                <span>这篇新闻不会写入兴趣画像，广告只会按页面主题匹配。可在右上角头像中重新开启。</span>
              </div>
            </template>
            <template v-else>
              <div class="reading-off">
                <strong>把这次阅读变成下一站的线索</strong>
                <span><RouterLink :to="loginLink">登录联盟账号</RouterLink>并开启跨站个性化，有效阅读 20 秒记 +1，读到 90% 再 +2。</span>
              </div>
            </template>
          </div>

          <div v-if="readMessage || finishMessage" class="reading-messages">
            <span v-if="readMessage" class="reading-message" :class="{ success: readDone }">{{ readMessage }}</span>
            <span v-if="finishMessage" class="reading-message" :class="{ success: finishDone }">{{ finishMessage }}</span>
            <span v-if="readBusy || finishBusy" class="reading-saving"><span class="spinner" /> 正在写入行为…</span>
          </div>

          <div ref="articleRef" class="article-text" data-testid="article-body">
            <p v-for="(paragraph, index) in paragraphs" :key="index" :class="{ 'drop-cap': index === 0 }">{{ paragraph }}</p>
          </div>

          <div class="article-end">
            <span class="end-mark" />
            <span>全文完</span>
            <span class="end-mark" />
          </div>

          <div class="article-tags">
            <span>{{ data.content.category }}</span>
            <span>{{ data.content.topicLabel }}</span>
          </div>
        </div>

        <div class="article-ad site-container">
          <AdSlot site="zhoubao" :content-id="contentId" slot-id="zhoubao_article" variant="footer" />
        </div>
      </article>

      <section v-if="data.related.length" class="related-section">
        <div class="site-container">
          <header class="related-head">
            <div>
              <div class="related-eyebrow">MORE FROM THIS CHANNEL</div>
              <h2>继续读 {{ data.content.topicLabel }}</h2>
            </div>
            <RouterLink :to="config.topicRoute(data.content.topicId)" class="related-link">查看更多 →</RouterLink>
          </header>
          <div class="related-grid">
            <RouterLink
              v-for="item in data.related"
              :key="item.id"
              :to="config.contentRoute(item)"
              class="related-card"
            >
              <div class="related-image">
                <img :src="item.coverUrl" :alt="item.title" loading="lazy" />
              </div>
              <div class="related-copy">
                <div class="related-category">{{ item.category }}</div>
                <h3>{{ item.title }}</h3>
                <p>{{ item.summary }}</p>
              </div>
            </RouterLink>
          </div>
        </div>
      </section>
    </template>
  </div>
</template>

<style scoped>
.article-page {
  padding-bottom: 20px;
  background:
    linear-gradient(90deg, transparent 0, transparent calc(100% - 1px), rgba(23, 23, 21, 0.035) calc(100% - 1px)),
    var(--bg);
}

.article-loading {
  display: grid;
  gap: 17px;
  padding-top: 55px;
  padding-bottom: 60px;
}

.loading-line {
  height: 14px;
  width: 78%;
}

.loading-line.short {
  width: 26%;
}

.loading-line.medium {
  width: 60%;
}

.loading-title {
  height: 82px;
  width: 88%;
}

.loading-cover {
  height: 380px;
  margin: 14px 0;
}

.article-head {
  max-width: 980px;
  padding-top: 29px;
}

.back-channel {
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--muted);
  font-size: 12px;
}

.back-channel:hover {
  color: var(--accent);
}

.article-kicker {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 34px;
  color: var(--muted);
  font-size: 11px;
  font-weight: 650;
  letter-spacing: 0.07em;
}

.article-category {
  color: var(--accent);
}

.article-slash {
  color: var(--line-strong);
}

.article-head h1 {
  margin-top: 16px;
  font-family: var(--font-serif);
  font-size: clamp(40px, 5.6vw, 74px);
  font-weight: 800;
  line-height: 1.14;
  letter-spacing: -0.048em;
}

.article-subtitle {
  max-width: 760px;
  margin-top: 15px;
  color: var(--ink-soft);
  font-family: var(--font-serif);
  font-size: clamp(18px, 2vw, 23px);
  line-height: 1.55;
}

.article-byline {
  display: flex;
  align-items: center;
  gap: 11px;
  margin-top: 25px;
  padding-top: 17px;
  border-top: 1px solid var(--line);
}

.byline-avatar {
  display: grid;
  place-items: center;
  width: 37px;
  height: 37px;
  border-radius: 50%;
  background: var(--ink);
  color: var(--bg);
  font-family: var(--font-serif);
  font-size: 15px;
  font-weight: 700;
}

.byline-copy strong {
  display: block;
  font-size: 12.5px;
  line-height: 1.4;
}

.byline-copy small {
  color: var(--muted);
  font-size: 11px;
}

.article-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-left: auto;
}

.favorite-button {
  background: var(--surface);
}

.favorite-button.is-active {
  border-color: var(--accent);
  color: var(--accent);
  background: var(--accent-soft);
}

.icon-action {
  display: grid;
  place-items: center;
  width: 34px;
  height: 34px;
  border: 1px solid var(--line);
  border-radius: 50%;
  background: var(--surface);
  color: var(--ink-soft);
  font-size: 15px;
}

.icon-action:hover {
  border-color: var(--accent);
  color: var(--accent);
}

.favorite-note {
  margin-top: 9px;
  color: var(--accent-2);
  font-size: 11.5px;
}

.article-cover {
  margin-top: 20px;
  overflow: hidden;
  max-height: 500px;
  border: 1px solid var(--line);
  background: var(--surface);
}

.article-cover img {
  width: 100%;
  height: 100%;
  max-height: 500px;
  object-fit: cover;
  object-position: center 25%;
}

.article-column {
  max-width: 810px;
  padding-top: 25px;
}

.reading-strip {
  position: sticky;
  top: 12px;
  z-index: 15;
  margin-bottom: 27px;
  padding: 13px 17px 11px;
  border: 1px solid var(--line);
  border-left: 3px solid var(--accent);
  background: color-mix(in srgb, var(--surface) 93%, transparent);
  box-shadow: 0 14px 34px -28px rgba(20, 19, 15, 0.55);
  backdrop-filter: blur(14px);
}

.reading-strip.is-off {
  border-left-color: var(--muted);
}

.reading-top {
  display: flex;
  justify-content: space-between;
  gap: 16px;
}

.reading-title {
  display: flex;
  align-items: center;
  gap: 7px;
  color: var(--muted);
  font-size: 11px;
}

.reading-title strong {
  color: var(--ink);
  font-family: var(--font-mono);
  font-size: 11px;
  font-weight: 650;
}

.reading-title.right strong {
  color: var(--accent);
}

.reading-pulse {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--accent);
  box-shadow: 0 0 0 4px var(--accent-soft);
}

.reading-bars {
  display: grid;
  gap: 5px;
  margin-top: 10px;
}

.reading-bar {
  height: 4px;
  overflow: hidden;
  border-radius: 999px;
  background: var(--line);
}

.reading-bar-scroll {
  height: 2px;
}

.reading-fill {
  height: 100%;
  border-radius: inherit;
  background: var(--accent);
  transition: width 0.22s linear;
}

.reading-bar-scroll .reading-fill {
  background: var(--ink);
  opacity: 0.6;
}

.reading-foot {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 5px 15px;
  margin-top: 9px;
  color: var(--muted);
  font-size: 10px;
  line-height: 1.5;
}

.reading-off {
  display: flex;
  flex-direction: column;
  gap: 3px;
  color: var(--muted);
  font-size: 11.5px;
  line-height: 1.6;
}

.reading-off strong {
  color: var(--ink-soft);
  font-size: 12.5px;
}

.reading-off a {
  color: var(--accent);
  font-weight: 650;
}

.reading-messages {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 14px;
  margin: -12px 0 22px;
  font-size: 11.5px;
}

.reading-message {
  color: var(--muted);
}

.reading-message.success {
  color: var(--success, #277155);
}

.reading-saving {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--muted);
}

.article-text {
  color: var(--ink);
  font-family: var(--font-serif);
  font-size: clamp(18px, 1.6vw, 20px);
  line-height: 2.05;
  letter-spacing: 0.005em;
}

.article-text p + p {
  margin-top: 1.1em;
}

.article-text p.drop-cap::first-letter {
  float: left;
  margin: 8px 9px 0 0;
  color: var(--accent);
  font-size: 68px;
  font-weight: 800;
  line-height: 0.78;
}

.article-end {
  display: flex;
  align-items: center;
  gap: 13px;
  margin-top: 39px;
  color: var(--muted);
  font-size: 10px;
  letter-spacing: 0.1em;
}

.end-mark {
  flex: 1;
  height: 1px;
  background: var(--line);
}

.article-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 22px;
}

.article-tags span {
  padding: 5px 11px;
  border: 1px solid var(--line);
  border-radius: 999px;
  color: var(--muted);
  font-size: 11px;
}

.article-ad {
  max-width: 980px;
  padding-top: 15px;
}

.related-section {
  margin-top: 35px;
  padding: 45px 0 25px;
  border-top: 1px solid var(--line);
  background: var(--surface);
}

.related-head {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 20px;
  padding-bottom: 21px;
  border-bottom: 2px solid var(--ink);
}

.related-eyebrow {
  color: var(--accent);
  font-family: var(--font-mono);
  font-size: 10px;
  letter-spacing: 0.13em;
}

.related-head h2 {
  margin-top: 9px;
  font-family: var(--font-serif);
  font-size: clamp(27px, 3.3vw, 39px);
  line-height: 1.2;
  letter-spacing: -0.025em;
}

.related-link {
  color: var(--accent);
  font-size: 11.5px;
  font-weight: 650;
}

.related-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 20px;
  margin-top: 23px;
}

.related-card {
  display: flex;
  flex-direction: column;
  border: 1px solid var(--line);
  background: var(--bg);
  transition: border-color 0.2s, transform 0.2s;
}

.related-card:hover {
  border-color: var(--accent);
  transform: translateY(-3px);
}

.related-image {
  overflow: hidden;
  aspect-ratio: 16 / 10;
}

.related-image img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  object-position: center 25%;
  transition: transform 0.6s var(--ease);
}

.related-card:hover .related-image img {
  transform: scale(1.04);
}

.related-copy {
  padding: 15px 16px 17px;
}

.related-category {
  color: var(--accent);
  font-size: 10px;
  font-weight: 650;
  letter-spacing: 0.05em;
}

.related-copy h3 {
  margin-top: 6px;
  font-family: var(--font-serif);
  font-size: 19px;
  line-height: 1.4;
}

.related-copy p {
  display: -webkit-box;
  margin-top: 7px;
  overflow: hidden;
  color: var(--muted);
  font-size: 11.5px;
  line-height: 1.65;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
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

@media (max-width: 800px) {
  .article-head {
    padding-top: 22px;
  }

  .article-head h1 {
    font-size: clamp(37px, 9vw, 50px);
  }

  .article-cover img {
    max-height: 300px;
  }

  .article-actions {
    gap: 5px;
  }

  .article-actions .favorite-button {
    padding-inline: 11px;
  }

  .reading-strip {
    top: 7px;
    padding: 11px 13px 10px;
  }

  .reading-foot {
    display: none;
  }

  .related-grid {
    grid-template-columns: 1fr;
  }

  .article-byline {
    flex-wrap: wrap;
  }

  .article-actions {
    margin-left: 48px;
    flex-basis: 100%;
  }
}

@media (max-width: 500px) {
  .article-byline {
    align-items: flex-start;
  }

  .article-actions {
    margin-left: 0;
  }

  .reading-title {
    font-size: 10px;
  }

  .reading-top {
    gap: 8px;
  }
}
</style>
