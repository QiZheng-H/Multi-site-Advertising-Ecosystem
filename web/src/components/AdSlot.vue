<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue';
import type { ContentSite } from '../lib/format';
import type { AdCreative, AdDecision, FallbackContent } from '../types';
import { apiPost, errorMessage } from '../lib/api';
import { SITE_CONFIG } from '../lib/siteConfig';
import { toast } from '../lib/toast';

const props = withDefaults(
  defineProps<{
    site: ContentSite;
    contentId: string;
    slotId: string;
    variant?: string;
  }>(),
  { variant: 'default' },
);

type Stage = 'idle' | 'loading' | 'ad' | 'fallback' | 'empty' | 'error' | 'blocked' | 'expired';

const config = computed(() => SITE_CONFIG[props.site]);
const themeClass = computed(() => config.value.themeClass);
const stage = ref<Stage>('idle');
const ad = ref<AdCreative | null>(null);
const fallback = ref<FallbackContent | null>(null);
const error = ref('');
const menuOpen = ref(false);
const reasonsOpen = ref(false);
const feedbackBusy = ref(false);
const impressionNow = ref(false);
const clickBusy = ref(false);

const sentinelRef = ref<HTMLElement | null>(null);
const adCardRef = ref<HTMLElement | null>(null);
const menuRef = ref<HTMLElement | null>(null);

let sentinelObserver: IntersectionObserver | null = null;
let impressionObserver: IntersectionObserver | null = null;
let impressionTimer: number | null = null;
let expiryTimer: number | null = null;
let adVisible = false;
let impressionSent = false;
let impressionPromise: Promise<boolean> | null = null;
let loading = false;
let destroyed = false;

function newRequestId(): string {
  try {
    return `ad-${crypto.randomUUID()}`;
  } catch {
    return `ad-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  }
}

function stopImpressionTimer(): void {
  if (impressionTimer !== null) {
    window.clearTimeout(impressionTimer);
    impressionTimer = null;
  }
}

function teardownImpression(): void {
  stopImpressionTimer();
  if (impressionObserver) {
    impressionObserver.disconnect();
    impressionObserver = null;
  }
  document.removeEventListener('visibilitychange', onVisibilityChange);
  adVisible = false;
}

function cleanupTimers(): void {
  if (expiryTimer !== null) {
    window.clearTimeout(expiryTimer);
    expiryTimer = null;
  }
  teardownImpression();
}

function scheduleImpression(): void {
  stopImpressionTimer();
  if (impressionSent || !adVisible || document.visibilityState !== 'visible') return;
  impressionTimer = window.setTimeout(() => {
    impressionTimer = null;
    if (impressionSent || !adVisible || document.visibilityState !== 'visible') {
      scheduleImpression();
      return;
    }
    void confirmImpression();
  }, 1000);
}

async function handleAdClick(event: MouseEvent): Promise<void> {
  event.preventDefault();
  if (clickBusy.value || !ad.value?.deliveryToken) return;
  clickBusy.value = true;
  try {
    // A click can arrive during the one-second exposure window. Confirm the
    // impression first so the click is never rejected by the billing service.
    if (!impressionNow.value) {
      const confirmed = await confirmImpression();
      if (!confirmed) {
        toast('广告正在确认有效曝光，请稍候再试', 'info');
        return;
      }
    }
    const result = await apiPost<{ landingUrl: string }>(props.site, '/api/ads/clicks', {
      deliveryToken: ad.value.deliveryToken,
    });
    if (result?.landingUrl) window.location.href = result.landingUrl;
  } catch (err) {
    toast(errorMessage(err), 'error');
  } finally {
    clickBusy.value = false;
  }
}

function onVisibilityChange(): void {
  if (document.visibilityState !== 'visible') {
    stopImpressionTimer();
  } else {
    scheduleImpression();
  }
}

function setupImpressionTracking(): void {
  teardownImpression();
  if (!adCardRef.value) return;
  if (!('IntersectionObserver' in window)) {
    adVisible = true;
    document.addEventListener('visibilitychange', onVisibilityChange);
    scheduleImpression();
    return;
  }
  impressionObserver = new IntersectionObserver(
    (entries) => {
      const entry = entries[entries.length - 1];
      adVisible = Boolean(entry?.isIntersecting && entry.intersectionRatio >= 0.5);
      if (adVisible) scheduleImpression();
      else stopImpressionTimer();
    },
    { threshold: [0, 0.25, 0.5, 0.75, 1] },
  );
  impressionObserver.observe(adCardRef.value);
  document.addEventListener('visibilitychange', onVisibilityChange);
}

async function confirmImpression(): Promise<boolean> {
  if (!ad.value?.deliveryToken) return impressionNow.value;
  if (impressionNow.value) return true;
  if (impressionPromise) return impressionPromise;
  if (!adVisible || document.visibilityState !== 'visible') return false;
  impressionSent = true;
  const pending = (async () => {
    try {
      await apiPost(props.site, '/api/ads/impressions', { deliveryToken: ad.value!.deliveryToken });
      impressionNow.value = true;
      teardownImpression();
      return true;
    } catch (err) {
      teardownImpression();
      if (err && typeof err === 'object' && 'code' in err && (err as any).code === 'DELIVERY_EXPIRED') {
        stage.value = 'expired';
      } else {
        impressionSent = false;
        // A network hiccup does not remove content; leave the ad visible but do not spin forever.
      }
      return false;
    } finally {
      impressionPromise = null;
    }
  })();
  impressionPromise = pending;
  return pending;
}

function scheduleExpiry(): void {
  if (expiryTimer !== null) window.clearTimeout(expiryTimer);
  if (!ad.value?.expiresAt) return;
  const remaining = Date.parse(ad.value.expiresAt) - Date.now();
  if (!Number.isFinite(remaining)) return;
  if (remaining <= 0) {
    handleExpired();
    return;
  }
  expiryTimer = window.setTimeout(handleExpired, remaining + 20);
}

function handleExpired(): void {
  if (stage.value !== 'ad') return;
  teardownImpression();
  stage.value = 'expired';
}

async function loadAd(force = false): Promise<void> {
  if (loading) return;
  if (!force && !['idle', 'error', 'expired'].includes(stage.value)) return;
  loading = true;
  stage.value = 'loading';
  error.value = '';
  menuOpen.value = false;
  impressionSent = false;
  impressionNow.value = false;
  ad.value = null;
  fallback.value = null;
  try {
    const decision = await apiPost<AdDecision>(props.site, '/api/ads/decide', {
      slotId: props.slotId,
      contentId: props.contentId,
      requestId: newRequestId(),
    });
    if (destroyed) return;
    if (decision.filled && decision.ad) {
      ad.value = decision.ad;
      stage.value = 'ad';
      await nextTick();
      if (destroyed) return;
      setupImpressionTracking();
      scheduleExpiry();
    } else if (decision.fallback) {
      fallback.value = decision.fallback;
      stage.value = 'fallback';
    } else {
      stage.value = 'empty';
    }
  } catch (err) {
    if (destroyed) return;
    error.value = errorMessage(err);
    stage.value = 'error';
  } finally {
    loading = false;
  }
}

function retry(): void {
  cleanupTimers();
  impressionSent = false;
  void loadAd(true);
}

async function notInterested(): Promise<void> {
  if (!ad.value?.deliveryToken || feedbackBusy.value) return;
  menuOpen.value = false;
  reasonsOpen.value = false;
  feedbackBusy.value = true;
  try {
    await apiPost(props.site, '/api/ads/feedback', { deliveryToken: ad.value.deliveryToken });
    cleanupTimers();
    stage.value = 'blocked';
    toast('已屏蔽该计划 7 天，之后的广告请求会立即避开它', 'success');
  } catch (err) {
    toast(errorMessage(err), 'error');
  } finally {
    feedbackBusy.value = false;
  }
}

function openReasons(): void {
  menuOpen.value = false;
  reasonsOpen.value = true;
}

function onDocumentClick(event: MouseEvent): void {
  if (!menuOpen.value) return;
  if (menuRef.value && !menuRef.value.contains(event.target as Node)) menuOpen.value = false;
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key !== 'Escape') return;
  if (reasonsOpen.value) reasonsOpen.value = false;
  if (menuOpen.value) menuOpen.value = false;
}

function setupSentinel(): void {
  if (!sentinelRef.value) return;
  if (!('IntersectionObserver' in window)) {
    void loadAd();
    return;
  }
  sentinelObserver = new IntersectionObserver(
    (entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        sentinelObserver?.disconnect();
        sentinelObserver = null;
        void loadAd();
      }
    },
    { rootMargin: '260px 0px', threshold: 0.01 },
  );
  sentinelObserver.observe(sentinelRef.value);
}

onMounted(() => {
  document.addEventListener('click', onDocumentClick, true);
  document.addEventListener('keydown', onKeydown);
  setupSentinel();
});

onBeforeUnmount(() => {
  destroyed = true;
  sentinelObserver?.disconnect();
  sentinelObserver = null;
  cleanupTimers();
  document.removeEventListener('click', onDocumentClick, true);
  document.removeEventListener('keydown', onKeydown);
});

const fallbackLink = computed(() => {
  if (!fallback.value) return '';
  return config.value.contentRoute(fallback.value.content);
});

const contentImage = computed(() => ad.value?.imageUrl || '');
const siteLabel = computed(() => ad.value?.label || (props.site === 'bilili' ? '推广' : '广告'));
</script>

<template>
  <div
    ref="sentinelRef"
    class="ad-sentinel"
    :class="[themeClass, `ad-slot--${site}`, `ad-slot--${variant}`, `is-${stage}`]"
    :data-ad-slot="slotId"
    :data-ad-state="stage"
  >
    <div v-if="stage === 'idle'" class="ad-idle-placeholder" aria-hidden="true" />
    <div v-else-if="stage === 'loading'" class="ad-skeleton" aria-label="正在加载推广内容">
      <div class="skeleton ad-skeleton-media" />
      <div class="ad-skeleton-copy">
        <div class="skeleton ad-skeleton-line short" />
        <div class="skeleton ad-skeleton-line title" />
        <div class="skeleton ad-skeleton-line" />
        <div class="skeleton ad-skeleton-line medium" />
      </div>
    </div>

    <article
      v-else-if="stage === 'ad' && ad"
      ref="adCardRef"
      class="ad-card"
      :class="[`ad-card--${site}`, `ad-card--${variant}`]"
      :aria-label="`${siteLabel}：${ad.title}`"
    >
      <a
        v-if="contentImage"
        class="ad-media"
        :href="ad.clickUrl"
        rel="sponsored"
        tabindex="-1"
        aria-hidden="true"
        @click="handleAdClick"
      >
        <img :src="contentImage" alt="" loading="lazy" />
      </a>
      <div class="ad-content">
        <div class="ad-topline">
          <span class="ad-label">{{ siteLabel }}</span>
          <span class="ad-advertiser">{{ ad.advertiserName }}</span>
          <div ref="menuRef" class="ad-menu">
            <button
              type="button"
              class="ad-menu-trigger"
              aria-label="广告选项"
              :aria-expanded="menuOpen"
              data-ad-action="menu"
              @click.stop="menuOpen = !menuOpen"
            >
              <span />
              <span />
              <span />
            </button>
            <Transition name="ad-menu-pop">
              <div v-if="menuOpen" class="ad-menu-panel" role="menu" @click.stop>
                <button type="button" class="ad-menu-item" role="menuitem" @click="openReasons">
                  为什么看到这条广告
                </button>
                <button type="button" class="ad-menu-item danger" role="menuitem" :disabled="feedbackBusy" @click="notInterested">
                  不感兴趣
                </button>
              </div>
            </Transition>
          </div>
        </div>
        <a class="ad-main" :href="ad.clickUrl" rel="sponsored" data-ad-action="click" @click="handleAdClick">
          <h3 class="ad-title">{{ ad.title }}</h3>
          <p class="ad-body">{{ ad.body }}</p>
          <span class="ad-cta">
            {{ ad.ctaText }}
            <span aria-hidden="true">↗</span>
          </span>
        </a>
        <div class="ad-footnote">
          <span>{{ ad.advertiserName }} · {{ ad.topicLabel }}</span>
          <span v-if="impressionNow" class="ad-visible-mark">已计一次有效曝光</span>
        </div>
      </div>
    </article>

    <RouterLink
      v-else-if="stage === 'fallback' && fallback"
      :to="fallbackLink"
      class="fallback-card"
      :class="[`fallback-card--${site}`]"
    >
      <div v-if="fallback.content.coverUrl" class="fallback-cover">
        <img :src="fallback.content.coverUrl" alt="" loading="lazy" />
      </div>
      <div class="fallback-copy">
        <div class="fallback-label">
          {{ fallback.label }}
          <span>站内自有 · 不扣预算</span>
        </div>
        <h3>{{ fallback.content.title }}</h3>
        <p>{{ fallback.content.summary }}</p>
        <span class="fallback-cta">继续浏览 {{ fallback.content.topicLabel ? `· ${fallback.content.topicLabel}` : '' }} →</span>
      </div>
    </RouterLink>

    <div v-else-if="stage === 'error'" class="ad-notice" role="status">
      <div>
        <strong>推广内容暂时没有加载出来</strong>
        <p>正文不受影响。{{ error }}</p>
      </div>
      <button type="button" class="btn btn-sm" @click="retry">重新加载</button>
    </div>

    <div v-else-if="stage === 'expired'" class="ad-notice" role="status">
      <div>
        <strong>这条推广已过期，正文不受影响</strong>
        <p>广告预占到期后不再展示，也不会产生新的扣费。</p>
      </div>
      <button type="button" class="btn btn-sm" @click="retry">换一条</button>
    </div>

    <div v-else-if="stage === 'blocked'" class="ad-notice ad-blocked" role="status">
      <div>
        <strong>已记下你的选择</strong>
        <p>该计划 7 天内不会再出现在你的广告位里。继续浏览时不会重复打扰。</p>
      </div>
    </div>

    <Teleport to="body">
      <Transition name="why">
        <div v-if="reasonsOpen && ad" class="why-backdrop" @click.self="reasonsOpen = false">
          <div class="why-card" :class="themeClass" role="dialog" aria-modal="true" aria-label="为什么看到这条广告">
            <div class="why-head">
              <div>
                <div class="why-eyebrow">WHY THIS AD</div>
                <h2>为什么看到这条广告</h2>
              </div>
              <button type="button" class="why-close" aria-label="关闭" @click="reasonsOpen = false">×</button>
            </div>
            <div class="why-ad">
              <span class="ad-label">{{ siteLabel }}</span>
              <span>{{ ad.advertiserName }} · {{ ad.campaignName }}</span>
            </div>
            <ul class="why-reasons">
              <li v-for="reason in ad.reasons || []" :key="reason">{{ reason }}</li>
            </ul>
            <div class="why-policy">
              推荐理由由投放服务在请求时给出。广告曝光与点击只用于效果统计，不会反过来增加你的兴趣。
            </div>
            <div class="why-meta">
              <span>决策编号 {{ ad.decisionNo }}</span>
              <span v-if="ad.topicLabel">主题 · {{ ad.topicLabel }}</span>
            </div>
            <div class="why-actions">
              <button type="button" class="btn btn-sm btn-ghost" @click="reasonsOpen = false">知道了</button>
              <button type="button" class="btn btn-sm" :disabled="feedbackBusy" @click="notInterested">
                不感兴趣，屏蔽该计划
              </button>
            </div>
          </div>
        </div>
      </Transition>
    </Teleport>
  </div>
</template>

<style scoped>
.ad-sentinel {
  width: 100%;
  margin: 26px 0;
  color: var(--ink);
}

.ad-sentinel.is-empty,
.ad-sentinel.is-idle {
  margin: 0;
}

.ad-idle-placeholder {
  min-height: 1px;
}

.ad-skeleton {
  display: grid;
  grid-template-columns: 250px minmax(0, 1fr);
  gap: 20px;
  padding: 18px;
  border: 1px solid var(--line);
  border-radius: 17px;
  background: var(--surface-2);
}

.ad-skeleton-media {
  min-height: 160px;
}

.ad-skeleton-copy {
  display: grid;
  align-content: center;
  gap: 12px;
}

.ad-skeleton-line {
  height: 12px;
  border-radius: 6px;
}

.ad-skeleton-line.short {
  width: 22%;
}

.ad-skeleton-line.title {
  width: 62%;
  height: 28px;
}

.ad-skeleton-line.medium {
  width: 45%;
}

.ad-card {
  position: relative;
  display: grid;
  grid-template-columns: 290px minmax(0, 1fr);
  overflow: visible;
  border: 1px solid var(--line);
  border-radius: 18px;
  background: var(--surface);
  box-shadow: 0 22px 42px -34px rgba(20, 20, 18, 0.45);
}

.ad-card--taobaobao {
  border-radius: 12px;
  background: #ffffff;
  border-color: #eeeeee;
  box-shadow: 0 12px 32px -24px rgba(255, 80, 0, 0.4);
}

.ad-card--taobaobao::before {
  content: "";
  position: absolute;
  top: 0;
  bottom: 0;
  left: 0;
  width: 4px;
  border-radius: 12px 0 0 12px;
  background: var(--accent);
}

.ad-card--weibobo {
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border: 1px solid #eeeeee;
  border-radius: 12px;
  background: #ffffff;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.025);
}

.ad-card--weibobo::before {
  display: none;
}

.ad-card--bilili {
  grid-template-columns: 230px minmax(0, 1fr);
  border-color: #e3e5e7;
  background: #ffffff;
  box-shadow: none;
  border-radius: 8px;
}

.ad-card--footer {
  grid-template-columns: 220px minmax(0, 1fr);
}

.ad-media {
  display: block;
  min-height: 220px;
  overflow: hidden;
  border-radius: 17px 0 0 17px;
  background: var(--surface-2);
}

.ad-media img {
  width: 100%;
  height: 100%;
  min-height: 220px;
  object-fit: contain;
  padding: 8px;
  transition: transform 0.6s var(--ease);
}

.ad-card:hover .ad-media img {
  transform: scale(1.025);
}

.ad-card--weibobo .ad-media {
  order: 2;
  min-height: 0;
  margin: 0 19px 17px;
  border-radius: 8px;
}

.ad-card--weibobo .ad-media img {
  min-height: 0;
  aspect-ratio: 16 / 9;
  padding: 0;
  object-fit: cover;
}

.ad-card--weibobo .ad-content {
  order: 1;
  padding: 17px 19px 8px;
}

.ad-card--bilili .ad-media {
  min-height: 188px;
  border-radius: 8px 0 0 8px;
}

.ad-card--bilili .ad-media img {
  min-height: 188px;
  padding: 0;
  object-fit: cover;
}

.ad-content {
  display: flex;
  flex-direction: column;
  min-width: 0;
  padding: 20px 22px 15px;
}

.ad-topline {
  display: flex;
  align-items: center;
  gap: 9px;
  min-height: 28px;
}

.ad-label {
  display: inline-flex;
  align-items: center;
  padding: 2px 7px;
  border-radius: 4px;
  background: var(--surface);
  color: var(--ink-soft);
  font-size: 10px;
  font-weight: 700;
  line-height: 1.5;
  letter-spacing: 0.08em;
}

.ad-card--weibobo .ad-label {
  background: var(--accent);
  color: var(--button-ink);
}

.ad-card--bilili .ad-label {
  background: var(--accent-soft);
  color: var(--accent);
}

.ad-card--taobaobao .ad-label {
  background: var(--accent);
  color: #ffffff;
}

.ad-advertiser {
  min-width: 0;
  overflow: hidden;
  color: var(--muted);
  font-size: 11px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ad-menu {
  position: relative;
  margin-left: auto;
}

.ad-menu-trigger {
  display: flex;
  align-items: center;
  justify-content: center;
  flex-direction: column;
  gap: 3px;
  width: 30px;
  height: 30px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: transparent;
  color: var(--muted);
  transition: background 0.2s, color 0.2s;
}

.ad-menu-trigger span {
  width: 3px;
  height: 3px;
  border-radius: 50%;
  background: currentColor;
}

.ad-menu-trigger:hover {
  background: var(--accent-soft);
  color: var(--ink);
}

.ad-menu-panel {
  position: absolute;
  top: calc(100% + 7px);
  right: 0;
  z-index: 20;
  width: 190px;
  padding: 6px;
  border: 1px solid var(--line);
  border-radius: 12px;
  background: var(--surface);
  box-shadow: var(--shadow);
}

.ad-menu-item {
  display: block;
  width: 100%;
  padding: 9px 10px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--ink-soft);
  font-size: 12px;
  line-height: 1.4;
  text-align: left;
}

.ad-menu-item:hover {
  background: var(--accent-soft);
  color: var(--ink);
}

.ad-menu-item.danger:hover {
  background: rgba(196, 62, 55, 0.1);
  color: #ad3b35;
}

.ad-main {
  display: block;
  margin-top: 10px;
}

.ad-title {
  font-family: var(--font-display);
  font-size: clamp(20px, 2vw, 25px);
  font-weight: 700;
  line-height: 1.32;
  letter-spacing: -0.015em;
  color: var(--ink);
}

.ad-card--taobaobao .ad-title,
.ad-card--weibobo .ad-title,
.ad-card--bilili .ad-title {
  font-family: var(--font-sans);
}

.ad-card--weibobo .ad-title {
  font-size: 18px;
  line-height: 1.5;
}

.ad-card--bilili .ad-title {
  font-size: 18px;
  line-height: 1.45;
}

.ad-card--weibobo .ad-main {
  margin-top: 8px;
}

.ad-card--taobaobao .ad-cta {
  border-bottom: 0;
  padding: 6px 12px;
  border-radius: 5px;
  background: var(--accent);
  color: #ffffff;
}

.ad-card--bilili .ad-cta {
  padding: 6px 12px;
  border-bottom: 0;
  border-radius: 5px;
  background: var(--accent);
  color: #ffffff;
}

.ad-card--weibobo .ad-cta {
  border-bottom: 0;
  padding: 5px 0;
}

.ad-body {
  margin-top: 8px;
  color: var(--ink-soft);
  font-size: 13px;
  line-height: 1.75;
}

.ad-cta {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin-top: 13px;
  padding-bottom: 3px;
  border-bottom: 1px solid var(--accent);
  color: var(--accent);
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.02em;
}

.ad-cta span {
  font-size: 13px;
  transition: transform 0.2s;
}

.ad-main:hover .ad-cta span {
  transform: translate(2px, -2px);
}

.ad-footnote {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  margin-top: auto;
  padding-top: 16px;
  color: var(--muted);
  font-size: 10px;
}

.ad-visible-mark {
  color: var(--accent-2);
}

.ad-card--bilili .ad-visible-mark {
  color: var(--accent);
}

.ad-slot--weibobo {
  margin: 12px 0 0;
}

.ad-slot--bilili {
  margin: 18px 0;
}

.ad-notice {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 20px;
  padding: 15px 18px;
  border: 1px dashed var(--line-strong);
  border-radius: 14px;
  background: var(--surface-2);
  color: var(--ink-soft);
  font-size: 12px;
  line-height: 1.65;
}

.ad-notice strong {
  display: block;
  margin-bottom: 3px;
  color: var(--ink);
  font-size: 13px;
}

.ad-notice p {
  color: var(--muted);
}

.ad-blocked {
  border-style: solid;
  border-color: var(--line);
}

.fallback-card {
  display: grid;
  grid-template-columns: 150px minmax(0, 1fr);
  gap: 20px;
  padding: 15px;
  border: 1px solid var(--line);
  border-radius: 16px;
  background: var(--surface);
  transition: border-color 0.2s, transform 0.2s;
}

.fallback-card:hover {
  border-color: var(--accent);
  transform: translateY(-2px);
}

.fallback-cover {
  min-height: 130px;
  overflow: hidden;
  border-radius: 10px;
  background: var(--surface-2);
}

.fallback-cover img {
  width: 100%;
  height: 100%;
  min-height: 130px;
  object-fit: cover;
}

.fallback-copy {
  min-width: 0;
  align-self: center;
}

.fallback-label {
  color: var(--accent);
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.12em;
}

.fallback-label span {
  margin-left: 7px;
  color: var(--muted);
  font-weight: 500;
  letter-spacing: 0;
}

.fallback-copy h3 {
  margin-top: 8px;
  font-family: var(--font-display);
  font-size: 21px;
  font-weight: 700;
  line-height: 1.35;
}

.fallback-copy p {
  margin-top: 7px;
  color: var(--ink-soft);
  font-size: 12.5px;
  line-height: 1.7;
}

.fallback-cta {
  display: inline-block;
  margin-top: 12px;
  color: var(--accent);
  font-size: 12px;
  font-weight: 700;
}

/* 为什么看到 */
.why-backdrop {
  position: fixed;
  inset: 0;
  z-index: 210;
  display: grid;
  place-items: center;
  padding: 22px;
  background: rgba(8, 12, 10, 0.55);
  backdrop-filter: blur(8px);
}

.why-card {
  width: min(540px, 100%);
  max-height: min(86vh, 760px);
  overflow: auto;
  padding: 28px;
  border: 1px solid var(--line);
  border-radius: var(--radius-lg);
  background: var(--surface);
  color: var(--ink);
  box-shadow: 0 40px 100px -30px rgba(0, 0, 0, 0.6);
}

.why-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 20px;
}

.why-eyebrow {
  margin-bottom: 6px;
  color: var(--accent);
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.18em;
}

.why-card h2 {
  font-family: var(--font-display);
  font-size: 28px;
  line-height: 1.25;
}

.why-close {
  width: 36px;
  height: 36px;
  flex: 0 0 auto;
  border: 1px solid var(--line);
  border-radius: 50%;
  background: transparent;
  color: inherit;
  font-size: 22px;
  line-height: 1;
}

.why-ad {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 16px;
  padding-bottom: 14px;
  border-bottom: 1px solid var(--line);
  color: var(--muted);
  font-size: 12px;
}

.why-reasons {
  display: grid;
  gap: 9px;
  margin: 18px 0 0;
  padding: 0;
  list-style: none;
}

.why-reasons li {
  position: relative;
  padding: 11px 12px 11px 24px;
  border-radius: 10px;
  background: var(--accent-soft);
  color: var(--ink-soft);
  font-size: 13px;
  line-height: 1.65;
}

.why-reasons li::before {
  content: "";
  position: absolute;
  top: 19px;
  left: 12px;
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--accent);
}

.why-policy {
  margin-top: 15px;
  color: var(--muted);
  font-size: 12px;
  line-height: 1.7;
}

.why-meta {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 8px 16px;
  margin-top: 16px;
  padding-top: 12px;
  border-top: 1px dashed var(--line);
  color: var(--muted);
  font-family: var(--font-mono);
  font-size: 10px;
  line-height: 1.5;
}

.why-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 20px;
}

.ad-menu-pop-enter-active,
.ad-menu-pop-leave-active {
  transition: opacity 0.15s ease, transform 0.15s ease;
}

.ad-menu-pop-enter-from,
.ad-menu-pop-leave-to {
  opacity: 0;
  transform: translateY(-5px);
}

.why-enter-active,
.why-leave-active {
  transition: opacity 0.2s ease;
}

.why-enter-from,
.why-leave-to {
  opacity: 0;
}

@media (max-width: 780px) {
  .ad-card {
    grid-template-columns: 1fr;
  }

  .ad-media {
    min-height: 190px;
    max-height: 240px;
    border-radius: 16px 16px 0 0;
  }

  .ad-media img {
    min-height: 190px;
  }

  .ad-card--weibobo .ad-media {
    order: 2;
    border-radius: 0;
  }

  .ad-content {
    padding: 17px 18px 14px;
  }

  .ad-card--weibobo .ad-media {
    order: 2;
  }

  .ad-skeleton {
    grid-template-columns: 1fr;
  }

  .fallback-card {
    grid-template-columns: 1fr;
    gap: 12px;
  }

  .fallback-cover {
    max-height: 180px;
  }

  .why-card {
    padding: 22px;
  }
}

@media (max-width: 520px) {
  .ad-notice {
    align-items: flex-start;
    flex-direction: column;
    gap: 10px;
  }

  .ad-footnote {
    flex-direction: column;
    gap: 3px;
  }
}

@media (max-width: 780px) {
  .ad-card--bilili .ad-media {
    min-height: 190px;
    max-height: 240px;
    border-radius: 16px 16px 0 0;
  }

  .ad-card--weibobo .ad-media {
    min-height: 0;
    max-height: none;
    margin: 0 16px 15px;
    border-radius: 8px;
  }

  .ad-card--weibobo .ad-media img {
    min-height: 0;
  }
}
</style>
