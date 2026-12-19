<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { ContentDetailResponse } from '../../types';
import { apiGet, apiPost, errorMessage, newEventId } from '../../lib/api';
import { authStore, updateUserForContext } from '../../lib/auth';
import { useFavorite } from '../../lib/favorite';
import { formatDuration, formatShortDate } from '../../lib/format';
import { SITE_CONFIG } from '../../lib/siteConfig';
import { toast } from '../../lib/toast';
import AdSlot from '../../components/AdSlot.vue';
import ShengyuEpisodeCard from './ShengyuEpisodeCard.vue';

const site = 'shengyu' as const;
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
const meta = computed(() => data.value?.content.meta || {});
const paragraphs = computed(() => (data.value?.content.body || '').split(/\n+/).filter(Boolean));
const loginLink = computed(() => ({ path: config.loginPath, query: { redirect: route.fullPath } }));

const audioRef = ref<HTMLAudioElement | null>(null);
const audioDuration = ref(0);
const currentTime = ref(0);
const isPlaying = ref(false);
const audioError = ref('');

const listenSeconds = ref(0);
const listenBusy = ref(false);
const listenSent = ref(false);
const listenDone = ref(false);
const listenMessage = ref('');
let ticker: number | null = null;
let lastAccumAt = 0;
let lastAttemptAt = 0;

const contentDuration = computed(() => Number(meta.value.durationSeconds) || audioDuration.value || 0);
const threshold = computed(() => contentDuration.value * 0.5);
const displayDuration = computed(() => audioDuration.value || contentDuration.value);
const progressPercent = computed(() =>
  displayDuration.value > 0 ? Math.min(100, (currentTime.value / displayDuration.value) * 100) : 0,
);
const listenDisplay = computed(() => Math.min(threshold.value, listenSeconds.value));
const listenPercent = computed(() =>
  threshold.value > 0 ? Math.min(100, (listenDisplay.value / threshold.value) * 100) : 0,
);
const remainingForListen = computed(() => Math.max(0, threshold.value - listenSeconds.value));

function nowMs(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

function accumulate(): void {
  const now = nowMs();
  const delta = (now - lastAccumAt) / 1000;
  lastAccumAt = now;
  if (!delta || delta <= 0) return;
  if (!isPlaying.value || !enabled.value || listenDone.value || listenSent.value) return;
  // Wall-clock time in the playing state is the "actual listened time".
  // Seeking changes audio.currentTime but cannot increase this accumulator.
  listenSeconds.value += Math.min(delta, 60);
  void checkListenThreshold();
}

async function sendListen(): Promise<void> {
  if (listenBusy.value || listenSent.value || listenDone.value) return;
  if (!user.value?.personalizationEnabled) return;
  if (threshold.value <= 0 || listenSeconds.value < threshold.value) return;
  if (nowMs() - lastAttemptAt < 4000 && listenMessage.value) return;
  listenBusy.value = true;
  listenSent.value = true;
  lastAttemptAt = nowMs();
  try {
    const response = await apiPost(site, '/api/events', {
      eventId: newEventId('listen'),
      action: 'listen',
      contentId,
      listenedSeconds: Math.min(contentDuration.value, Math.ceil(listenSeconds.value * 10) / 10),
      consentVersion: user.value.consentVersion,
    });
    listenDone.value = true;
    listenMessage.value = response.counted
      ? `有效收听已记录：${data.value?.content.topicLabel || '主题'} 兴趣 +3`
      : '这一集今天已计过有效收听，不会重复加分';
  } catch (err) {
    listenSent.value = false;
    const message = errorMessage(err);
    listenMessage.value = `收听行为未计入：${message}`;
    if (err && typeof err === 'object' && 'code' in err && (err as any).code === 'STALE_CONSENT_VERSION') {
      await refreshIdentity();
    }
  } finally {
    listenBusy.value = false;
  }
}

function checkListenThreshold(): void {
  if (!enabled.value || listenDone.value || listenSent.value) return;
  if (threshold.value > 0 && listenSeconds.value >= threshold.value) {
    void sendListen();
  }
}

async function refreshIdentity(): Promise<void> {
  const me = await apiGet<{ session: { user: any } | null }>(site, '/api/auth/me').catch(() => null);
  if (me?.session?.user) updateUserForContext(site, me.session.user);
}

function onPlay(): void {
  isPlaying.value = true;
  lastAccumAt = nowMs();
  audioError.value = '';
}

function onPause(): void {
  accumulate();
  isPlaying.value = false;
}

function onEnded(): void {
  accumulate();
  isPlaying.value = false;
  currentTime.value = displayDuration.value;
  void checkListenThreshold();
}

function onTimeUpdate(): void {
  const audio = audioRef.value;
  if (!audio) return;
  currentTime.value = audio.currentTime || 0;
  if (!audioDuration.value && Number.isFinite(audio.duration) && audio.duration > 0) {
    audioDuration.value = audio.duration;
  }
}

function onLoadedMetadata(): void {
  const audio = audioRef.value;
  if (!audio) return;
  if (Number.isFinite(audio.duration) && audio.duration > 0) {
    audioDuration.value = audio.duration;
  }
}

async function togglePlay(): Promise<void> {
  const audio = audioRef.value;
  if (!audio) return;
  audioError.value = '';
  if (isPlaying.value) {
    audio.pause();
    return;
  }
  try {
    await audio.play();
  } catch (err) {
    isPlaying.value = false;
    audioError.value = err instanceof Error ? err.message : '音频暂时无法播放，请稍后重试';
  }
}

function seekBy(seconds: number): void {
  const audio = audioRef.value;
  if (!audio) return;
  const next = Math.max(0, Math.min(displayDuration.value || 0, audio.currentTime + seconds));
  audio.currentTime = next;
  currentTime.value = next;
}

function onSeekInput(event: Event): void {
  const audio = audioRef.value;
  const target = event.target as HTMLInputElement;
  const value = Number(target.value);
  if (audio) audio.currentTime = value;
  currentTime.value = value;
}

function onAudioError(): void {
  audioError.value = '音频文件加载失败。请确认本地音频资源可访问，或刷新页面重试。';
  isPlaying.value = false;
}

function resetListenState(): void {
  listenSeconds.value = 0;
  listenSent.value = false;
  listenDone.value = false;
  listenMessage.value = '';
  listenBusy.value = false;
  lastAccumAt = nowMs();
}

function shareCopy(): void {
  if (navigator.clipboard) {
    navigator.clipboard.writeText(window.location.href).catch(() => undefined);
  }
  toast('链接已复制', 'success');
}

async function load(): Promise<void> {
  loading.value = true;
  loadError.value = '';
  try {
    const response = await apiGet<ContentDetailResponse>(site, `/api/content/${contentId}`);
    data.value = response;
    syncFromServer(Boolean(response.content.favorite));
    document.title = `${response.content.title} · 声屿`;
    await nextTick();
  } catch (err) {
    loadError.value = errorMessage(err);
  } finally {
    loading.value = false;
  }
}

watch(
  () => user.value?.consentVersion,
  async () => {
    resetListenState();
    const response = await apiGet<ContentDetailResponse>(site, `/api/content/${contentId}`).catch(() => null);
    if (response) syncFromServer(Boolean(response.content.favorite));
  },
);

onMounted(() => {
  lastAccumAt = nowMs();
  ticker = window.setInterval(accumulate, 250);
  void load();
});

onBeforeUnmount(() => {
  if (ticker !== null) window.clearInterval(ticker);
  const audio = audioRef.value;
  if (audio) audio.pause();
});

function goToTopic(): void {
  if (data.value) router.push(config.topicRoute(data.value.content.topicId));
}
</script>

<template>
  <div class="theme-shengyu episode-page">
    <div v-if="loading" class="site-container loading-wrap">
      <div class="skeleton loading-cover" />
      <div class="loading-copy">
        <div class="skeleton loading-line short" />
        <div class="skeleton loading-title" />
        <div class="skeleton loading-line" />
        <div class="skeleton loading-line medium" />
        <div class="skeleton loading-player" />
      </div>
    </div>

    <div v-else-if="loadError" class="site-container">
      <div class="inline-error load-error">
        {{ loadError }}
        <button type="button" class="text-btn" @click="load">重新加载</button>
      </div>
    </div>

    <template v-else-if="data">
      <section class="episode-hero">
        <div class="hero-glow" aria-hidden="true" />
        <div class="site-container hero-grid">
          <div class="hero-cover-wrap">
            <div class="hero-cover-ring" aria-hidden="true" />
            <button type="button" class="hero-cover" aria-label="滚动到播放器" @click="togglePlay">
              <img :src="data.content.coverUrl" :alt="`${data.content.title}封面`" />
              <span class="hero-cover-play" :class="{ playing: isPlaying }">
                <span v-if="isPlaying" class="pause-bars"><i /><i /></span>
                <span v-else class="play-triangle" />
              </span>
            </button>
            <div class="hero-cover-caption">
              <span>{{ data.content.meta.showName }}</span>
              <span>{{ formatDuration(displayDuration) }}</span>
            </div>
          </div>

          <div class="hero-copy">
            <nav class="breadcrumb">
              <button type="button" @click="goToTopic">← {{ data.content.topicLabel }}</button>
            </nav>
            <div class="hero-topline">
              <span class="play-pill">{{ data.content.meta.showName }}</span>
              <span class="dot" />
              <span>{{ data.content.category }}</span>
            </div>
            <h1>{{ data.content.title }}</h1>
            <p class="hero-subtitle">{{ data.content.subtitle }}</p>
            <p class="hero-summary">{{ data.content.summary }}</p>
            <div class="hero-byline">
              <span class="host-avatar">{{ (data.content.meta.host || '声').slice(0, 1) }}</span>
              <div>
                <strong>主播 {{ data.content.meta.host }}</strong>
                <small>{{ data.content.meta.showName }} · {{ formatShortDate(data.content.meta.publishedAt) }} 播出</small>
              </div>
              <div class="hero-actions">
                <button
                  type="button"
                  class="btn btn-sm favorite-button"
                  :class="{ 'is-active': favorite }"
                  :disabled="favoriteBusy"
                  data-testid="favorite"
                  @click="toggleFavorite"
                >
                  <span>{{ favorite ? '♥' : '♡' }}</span>
                  {{ favorite ? '已收藏' : '收藏单集' }}
                </button>
                <button type="button" class="icon-action" aria-label="复制链接" @click="shareCopy">↗</button>
              </div>
            </div>
            <p v-if="favoriteNote" class="favorite-note" data-testid="favorite-note">{{ favoriteNote }}</p>
            <p v-else class="hero-hint">
              {{ user
                ? user.personalizationEnabled
                  ? '收藏会为这一集的主题贡献 +4；收听达到 50% 再 +3。'
                  : '个性化已关闭：播放和收藏仍然可用，但不会进入兴趣画像。'
                : '登录并开启跨站个性化后，听完半集会让其他站点的推荐更贴近你。' }}
            </p>
          </div>
        </div>
      </section>

      <section class="player-band">
        <div class="site-container">
          <audio
            ref="audioRef"
            :src="data.content.meta.audioUrl"
            preload="metadata"
            @play="onPlay"
            @pause="onPause"
            @ended="onEnded"
            @timeupdate="onTimeUpdate"
            @loadedmetadata="onLoadedMetadata"
            @error="onAudioError"
          />

          <div class="player-card" :class="{ playing: isPlaying }">
            <div class="player-top">
              <div class="player-show">
                <div class="mini-cover">
                  <img :src="data.content.coverUrl" alt="" />
                </div>
                <div>
                  <div class="player-kicker">NOW PLAYING · {{ data.content.meta.showName }}</div>
                  <div class="player-title">{{ data.content.title }}</div>
                </div>
              </div>
              <div class="player-badge">本地演示音频 · 约 {{ formatDuration(displayDuration) }}</div>
            </div>

            <div class="player-controls">
              <div class="player-wave" aria-hidden="true">
                <span v-for="n in 26" :key="n" :class="{ active: progressPercent > (n / 26) * 100 }" :style="{ height: `${20 + ((n * 37) % 70)}%` }" />
              </div>
              <button
                type="button"
                class="player-main-button"
                :aria-label="isPlaying ? '暂停播放' : '播放单集'"
                :disabled="!data.content.meta.audioUrl"
                data-testid="play"
                @click="togglePlay"
              >
                <span v-if="isPlaying" class="pause-bars"><i /><i /></span>
                <span v-else class="play-triangle" />
              </button>
              <div class="player-side-actions">
                <button type="button" class="skip-button" @click="seekBy(-15)">−15s</button>
                <button type="button" class="skip-button" @click="seekBy(15)">+15s</button>
              </div>
            </div>

            <div class="player-timeline">
              <span class="time-current">{{ formatDuration(currentTime) }}</span>
              <input
                class="player-range"
                type="range"
                min="0"
                :max="displayDuration || 0"
                step="0.05"
                :value="currentTime"
                aria-label="播放进度"
                :style="{ '--range-fill': `${progressPercent}%` }"
                @input="onSeekInput"
              />
              <span class="time-total">{{ formatDuration(displayDuration) }}</span>
            </div>

            <div v-if="audioError" class="inline-error player-error">{{ audioError }}</div>

            <div class="listen-box">
              <template v-if="user && enabled">
                <div class="listen-track">
                  <div class="listen-head">
                    <span class="listen-label">
                      <span class="listen-dot" />
                      有效收听
                    </span>
                    <span class="listen-values">
                      <strong data-testid="listen-seconds">{{ listenDisplay.toFixed(1) }}</strong>
                      / {{ threshold.toFixed(1) }} 秒
                    </span>
                  </div>
                  <div class="listen-bar">
                    <div class="listen-fill" :style="{ width: `${listenPercent}%` }" />
                  </div>
                  <div class="listen-foot">
                    <span v-if="listenDone" class="listen-done" data-testid="listen-result" :title="listenMessage">✓ {{ listenMessage }}</span>
                    <span v-else-if="listenMessage" class="listen-error">{{ listenMessage }}</span>
                    <span v-else>
                      {{ remainingForListen > 0 ? `还需实际播放约 ${remainingForListen.toFixed(1)} 秒` : '正在记录有效收听…' }}
                    </span>
                    <span>拖动进度条不增加有效时长</span>
                  </div>
                </div>
              </template>
              <template v-else-if="user">
                <div class="listen-off">
                  <strong>跨站个性化关闭中</strong>
                  <span>播放与收藏仍会正常保存，但不会写入兴趣画像。可在右上角头像中开启。</span>
                </div>
              </template>
              <template v-else>
                <div class="listen-off">
                  <strong>听完半集，让推荐记住这次收听</strong>
                  <span><RouterLink :to="loginLink">登录联盟账号</RouterLink>并开启跨站个性化，实际播放达到 50% 记 +3。</span>
                </div>
              </template>
            </div>
          </div>
        </div>
      </section>

      <section class="episode-content site-container">
        <div class="notes">
          <div class="eyebrow">SHOW NOTES · 节目笔记</div>
          <h2>这一集，我们聊了这些</h2>
          <div class="notes-body">
            <p v-for="(paragraph, index) in paragraphs" :key="index">{{ paragraph }}</p>
          </div>
        </div>
        <aside class="episode-meta-card">
          <div class="meta-row">
            <span>节目</span>
            <strong>{{ data.content.meta.showName }}</strong>
          </div>
          <div class="meta-row">
            <span>主播</span>
            <strong>{{ data.content.meta.host }}</strong>
          </div>
          <div class="meta-row">
            <span>分类</span>
            <strong>{{ data.content.category }}</strong>
          </div>
          <div class="meta-row">
            <span>时长</span>
            <strong>{{ formatDuration(displayDuration) }}</strong>
          </div>
          <div class="meta-row">
            <span>主题</span>
            <strong>{{ data.content.topicLabel }}</strong>
          </div>
          <div class="meta-rule" />
          <p>本音频为课程演示用本地合成语音，可在脱网环境播放。</p>
        </aside>
      </section>

      <div class="site-container">
        <AdSlot site="shengyu" :content-id="contentId" slot-id="shengyu_episode" variant="sponsor" />
      </div>

      <section v-if="data.related.length" class="related-section">
        <div class="site-container">
          <header class="related-head">
            <div>
              <div class="eyebrow">NEXT ON THIS ISLAND</div>
              <h2>同一个主题，换一个声音</h2>
            </div>
            <RouterLink :to="config.topicRoute(data.content.topicId)" class="related-link">查看全部 →</RouterLink>
          </header>
          <div class="related-grid">
            <ShengyuEpisodeCard v-for="item in data.related" :key="item.id" :item="item" />
          </div>
        </div>
      </section>

      <div class="site-container">
        <AdSlot site="shengyu" :content-id="contentId" slot-id="shengyu_notes" variant="extend" />
      </div>
    </template>
  </div>
</template>

<style scoped>
.episode-page {
  background:
    radial-gradient(ellipse at 75% 0%, rgba(79, 209, 197, 0.13), transparent 30%),
    var(--bg);
  padding-bottom: 30px;
}

.loading-wrap {
  display: grid;
  grid-template-columns: 300px minmax(0, 1fr);
  gap: 50px;
  padding-top: 55px;
}

.loading-cover {
  aspect-ratio: 4 / 5;
  border-radius: 24px;
}

.loading-copy {
  display: grid;
  align-content: start;
  gap: 14px;
  padding-top: 18px;
}

.loading-line {
  height: 14px;
  width: 72%;
}

.loading-line.short {
  width: 22%;
}

.loading-line.medium {
  width: 50%;
}

.loading-title {
  height: 72px;
  width: 88%;
}

.loading-player {
  height: 150px;
  margin-top: 24px;
  border-radius: 24px;
}

.episode-hero {
  position: relative;
  padding: 35px 0 55px;
  border-bottom: 1px solid var(--line);
}

.hero-glow {
  position: absolute;
  top: -160px;
  right: 0;
  width: 560px;
  height: 560px;
  border-radius: 50%;
  background: rgba(63, 182, 180, 0.15);
  filter: blur(100px);
  pointer-events: none;
}

.hero-grid {
  position: relative;
  display: grid;
  grid-template-columns: minmax(240px, 310px) minmax(0, 1fr);
  align-items: center;
  gap: clamp(35px, 5vw, 70px);
}

.hero-cover-wrap {
  position: relative;
}

.hero-cover-ring {
  position: absolute;
  inset: -15% -15% -10%;
  border: 1px solid rgba(79, 209, 197, 0.22);
  border-radius: 50%;
  transform: rotate(-8deg);
}

.hero-cover {
  position: relative;
  display: block;
  width: 100%;
  padding: 0;
  border: 1px solid var(--line);
  border-radius: 26px;
  background: transparent;
  overflow: hidden;
  box-shadow: 0 35px 70px -35px rgba(0, 0, 0, 0.9);
  cursor: pointer;
}

.hero-cover img {
  width: 100%;
  aspect-ratio: 4 / 5;
  object-fit: cover;
  transition: transform 0.8s var(--ease);
}

.hero-cover:hover img {
  transform: scale(1.025);
}

.hero-cover-play {
  position: absolute;
  right: 15px;
  bottom: 15px;
  display: grid;
  place-items: center;
  width: 48px;
  height: 48px;
  border-radius: 50%;
  background: var(--accent);
  color: #062325;
  box-shadow: 0 12px 28px -10px rgba(79, 209, 197, 0.9);
}

.hero-cover-play.playing {
  background: #f1faf6;
}

.play-triangle {
  width: 0;
  height: 0;
  margin-left: 3px;
  border-top: 7px solid transparent;
  border-bottom: 7px solid transparent;
  border-left: 11px solid currentColor;
}

.pause-bars {
  display: flex;
  gap: 3px;
}

.pause-bars i {
  display: block;
  width: 3px;
  height: 14px;
  border-radius: 2px;
  background: currentColor;
}

.hero-cover-caption {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  margin-top: 17px;
  padding: 0 8px;
  color: var(--muted);
  font-size: 10.5px;
}

.hero-cover-caption span:first-child {
  color: var(--accent);
  font-weight: 600;
}

.breadcrumb {
  margin-bottom: 25px;
}

.breadcrumb button {
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--muted);
  font-size: 12px;
}

.breadcrumb button:hover {
  color: var(--accent);
}

.hero-topline {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  color: var(--muted);
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.04em;
}

.play-pill {
  padding: 4px 10px;
  border-radius: 999px;
  background: var(--accent-soft);
  color: var(--accent);
  font-size: 10px;
}

.hero-topline .dot {
  width: 3px;
  height: 3px;
  border-radius: 50%;
  background: var(--muted);
}

.hero-copy h1 {
  max-width: 800px;
  margin-top: 15px;
  font-size: clamp(37px, 5vw, 66px);
  font-weight: 750;
  line-height: 1.17;
  letter-spacing: -0.045em;
}

.hero-subtitle {
  margin-top: 11px;
  color: var(--accent);
  font-size: clamp(16px, 1.8vw, 21px);
  font-weight: 500;
  line-height: 1.5;
}

.hero-summary {
  max-width: 690px;
  margin-top: 16px;
  color: var(--ink-soft);
  font-size: 14px;
  line-height: 1.85;
}

.hero-byline {
  display: flex;
  align-items: center;
  gap: 11px;
  margin-top: 26px;
}

.host-avatar {
  display: grid;
  place-items: center;
  width: 37px;
  height: 37px;
  border-radius: 50%;
  background: var(--accent);
  color: #062325;
  font-size: 15px;
  font-weight: 700;
}

.hero-byline strong {
  display: block;
  font-size: 12.5px;
  line-height: 1.4;
}

.hero-byline small {
  color: var(--muted);
  font-size: 10.5px;
}

.hero-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-left: auto;
}

.favorite-button {
  border-color: var(--line-strong);
  background: transparent;
}

.favorite-button.is-active {
  border-color: var(--accent);
  background: var(--accent-soft);
  color: var(--accent);
}

.icon-action {
  display: grid;
  place-items: center;
  width: 34px;
  height: 34px;
  border: 1px solid var(--line);
  border-radius: 50%;
  background: transparent;
  color: var(--ink-soft);
  font-size: 15px;
}

.icon-action:hover {
  border-color: var(--accent);
  color: var(--accent);
}

.favorite-note {
  margin-top: 11px;
  color: var(--accent-2);
  font-size: 11.5px;
}

.hero-hint {
  margin-top: 10px;
  color: var(--muted);
  font-size: 11.5px;
  line-height: 1.7;
}

.player-band {
  padding: 33px 0 15px;
}

.player-card {
  padding: 22px 25px 20px;
  border: 1px solid var(--line);
  border-radius: 27px;
  background:
    radial-gradient(circle at 95% 0%, rgba(79, 209, 197, 0.11), transparent 36%),
    var(--surface);
  box-shadow: var(--shadow);
}

.player-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 20px;
}

.player-show {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
}

.mini-cover {
  flex: 0 0 46px;
  width: 46px;
  height: 46px;
  overflow: hidden;
  border-radius: 11px;
}

.mini-cover img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.player-kicker {
  color: var(--accent);
  font-family: var(--font-mono);
  font-size: 9px;
  letter-spacing: 0.1em;
}

.player-title {
  margin-top: 4px;
  overflow: hidden;
  font-size: 14px;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.player-badge {
  flex: 0 0 auto;
  padding: 6px 11px;
  border: 1px solid var(--line);
  border-radius: 999px;
  color: var(--muted);
  font-size: 10px;
}

.player-controls {
  display: flex;
  align-items: center;
  gap: 22px;
  margin-top: 23px;
}

.player-wave {
  display: flex;
  align-items: center;
  gap: 3px;
  flex: 1;
  height: 47px;
  min-width: 0;
}

.player-wave span {
  flex: 1;
  max-width: 7px;
  border-radius: 99px;
  background: var(--line-strong);
  transition: background 0.3s;
}

.player-wave span.active {
  background: linear-gradient(180deg, var(--accent), rgba(79, 209, 197, 0.35));
}

.player-main-button {
  display: grid;
  place-items: center;
  flex: 0 0 62px;
  width: 62px;
  height: 62px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: var(--accent);
  color: #062325;
  box-shadow: 0 16px 34px -14px rgba(79, 209, 197, 0.8);
  transition: transform 0.2s, background 0.2s;
}

.player-main-button:hover {
  transform: scale(1.04);
  background: #75e0d7;
}

.player-main-button:disabled {
  opacity: 0.45;
}

.player-main-button .play-triangle {
  margin-left: 4px;
  border-top-width: 9px;
  border-bottom-width: 9px;
  border-left-width: 14px;
}

.player-main-button .pause-bars i {
  width: 4px;
  height: 18px;
}

.player-side-actions {
  display: flex;
  gap: 7px;
  flex: 0 0 auto;
}

.skip-button {
  min-width: 45px;
  height: 32px;
  padding: 0 9px;
  border: 1px solid var(--line);
  border-radius: 999px;
  background: transparent;
  color: var(--muted);
  font-family: var(--font-mono);
  font-size: 10px;
}

.skip-button:hover {
  border-color: var(--accent);
  color: var(--accent);
}

.player-timeline {
  display: flex;
  align-items: center;
  gap: 13px;
  margin-top: 20px;
  color: var(--muted);
  font-family: var(--font-mono);
  font-size: 10px;
}

.player-timeline .time-total {
  color: var(--ink-soft);
}

.player-range {
  flex: 1;
  height: 18px;
  margin: 0;
  padding: 0;
  appearance: none;
  background: transparent;
  cursor: pointer;
}

.player-range::-webkit-slider-runnable-track {
  height: 4px;
  border-radius: 999px;
  background: linear-gradient(90deg, var(--accent) 0 var(--range-fill), var(--line-strong) var(--range-fill) 100%);
}

.player-range::-webkit-slider-thumb {
  appearance: none;
  width: 14px;
  height: 14px;
  margin-top: -5px;
  border: 3px solid var(--surface);
  border-radius: 50%;
  background: var(--accent);
  box-shadow: 0 0 0 1px var(--accent);
}

.player-range::-moz-range-track {
  height: 4px;
  border-radius: 999px;
  background: var(--line-strong);
}

.player-range::-moz-range-progress {
  height: 4px;
  border-radius: 999px;
  background: var(--accent);
}

.player-range::-moz-range-thumb {
  width: 9px;
  height: 9px;
  border: 2px solid var(--surface);
  border-radius: 50%;
  background: var(--accent);
}

.player-error {
  margin-top: 16px;
}

.listen-box {
  margin-top: 19px;
  padding-top: 16px;
  border-top: 1px solid var(--line);
}

.listen-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 18px;
}

.listen-label {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  color: var(--ink-soft);
  font-size: 11.5px;
  font-weight: 650;
}

.listen-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--accent);
  box-shadow: 0 0 0 4px var(--accent-soft);
}

.listen-values {
  color: var(--muted);
  font-family: var(--font-mono);
  font-size: 10px;
}

.listen-values strong {
  color: var(--accent);
  font-weight: 650;
}

.listen-bar {
  height: 4px;
  margin-top: 10px;
  overflow: hidden;
  border-radius: 999px;
  background: var(--line);
}

.listen-fill {
  height: 100%;
  border-radius: inherit;
  background: linear-gradient(90deg, var(--accent), var(--accent-2));
  transition: width 0.25s linear;
}

.listen-foot {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 5px 17px;
  margin-top: 9px;
  color: var(--muted);
  font-size: 10px;
  line-height: 1.55;
}

.listen-done {
  color: var(--accent);
  font-size: 11px;
  font-weight: 600;
}

.listen-error {
  color: #f1a79d;
}

.listen-off {
  display: flex;
  flex-direction: column;
  gap: 3px;
  color: var(--muted);
  font-size: 11.5px;
  line-height: 1.65;
}

.listen-off strong {
  color: var(--ink-soft);
  font-size: 12.5px;
}

.listen-off a {
  color: var(--accent);
  font-weight: 650;
}

.episode-content {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 260px;
  align-items: start;
  gap: 60px;
  padding-top: 38px;
}

.eyebrow {
  color: var(--accent);
  font-family: var(--font-mono);
  font-size: 10px;
  letter-spacing: 0.15em;
}

.notes h2,
.related-head h2 {
  margin-top: 10px;
  font-size: clamp(27px, 3.4vw, 40px);
  line-height: 1.22;
  letter-spacing: -0.03em;
}

.notes-body {
  max-width: 760px;
  margin-top: 20px;
  color: var(--ink-soft);
  font-size: 15px;
  line-height: 1.95;
}

.notes-body p + p {
  margin-top: 1em;
}

.episode-meta-card {
  padding: 19px;
  border: 1px solid var(--line);
  border-radius: 18px;
  background: var(--surface);
}

.meta-row {
  display: flex;
  justify-content: space-between;
  gap: 15px;
  padding: 9px 0;
  border-bottom: 1px solid var(--line);
  font-size: 11.5px;
}

.meta-row span {
  color: var(--muted);
}

.meta-row strong {
  font-weight: 600;
  text-align: right;
}

.meta-rule {
  height: 1px;
  margin: 11px 0;
  background: var(--line);
}

.episode-meta-card p {
  color: var(--muted);
  font-size: 11px;
  line-height: 1.7;
}

.related-section {
  margin-top: 55px;
  padding: 45px 0 15px;
  border-top: 1px solid var(--line);
}

.related-head {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 20px;
  margin-bottom: 22px;
}

.related-link {
  color: var(--accent);
  font-size: 11.5px;
  font-weight: 650;
}

.related-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 19px;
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

@media (max-width: 940px) {
  .episode-content {
    grid-template-columns: 1fr;
    gap: 30px;
  }

  .episode-meta-card {
    max-width: 420px;
  }

  .related-grid {
    grid-template-columns: 1fr 1fr;
  }
}

@media (max-width: 760px) {
  .episode-hero {
    padding: 22px 0 35px;
  }

  .hero-grid {
    grid-template-columns: 1fr;
    gap: 25px;
  }

  .hero-cover-wrap {
    width: min(250px, 68%);
    margin: 0 auto;
  }

  .hero-copy h1 {
    font-size: clamp(33px, 9.6vw, 48px);
  }

  .hero-byline {
    flex-wrap: wrap;
  }

  .hero-actions {
    margin-left: 0;
    flex-basis: 100%;
  }

  .player-card {
    padding: 17px 16px 15px;
    border-radius: 22px;
  }

  .player-top {
    align-items: flex-start;
    flex-direction: column;
  }

  .player-badge {
    display: none;
  }

  .player-controls {
    align-items: center;
    flex-wrap: wrap;
    gap: 13px;
  }

  .player-wave {
    order: 2;
    flex-basis: 100%;
    height: 32px;
  }

  .player-main-button {
    flex-basis: 55px;
    width: 55px;
    height: 55px;
  }

  .player-side-actions {
    margin-left: auto;
  }

  .listen-foot {
    flex-direction: column;
  }

  .related-grid {
    grid-template-columns: 1fr;
  }

  .related-head {
    align-items: flex-start;
    flex-direction: column;
    gap: 9px;
  }

  .loading-wrap {
    grid-template-columns: 1fr;
    gap: 25px;
  }
}
</style>
