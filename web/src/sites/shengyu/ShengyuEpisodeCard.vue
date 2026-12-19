<script setup lang="ts">
import type { ContentSummary } from '../../types';
import { formatDuration } from '../../lib/format';
import { SITE_CONFIG } from '../../lib/siteConfig';

defineProps<{ item: ContentSummary }>();
const config = SITE_CONFIG.shengyu;
</script>

<template>
  <RouterLink :to="config.contentRoute(item)" class="episode-card">
    <div class="episode-cover">
      <img :src="item.coverUrl" :alt="`${item.title}节目封面`" loading="lazy" />
      <span class="episode-duration">{{ formatDuration(item.meta.durationSeconds) }}</span>
      <span class="episode-play" aria-hidden="true">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
          <path d="M8 5.5v13l11-6.5-11-6.5Z" fill="currentColor" stroke="none" />
        </svg>
      </span>
    </div>
    <div class="episode-copy">
      <div class="episode-topline">
        <span>{{ item.meta.showName }}</span>
        <span class="dot" />
        <span>{{ item.category }}</span>
      </div>
      <h3>{{ item.title }}</h3>
      <p>{{ item.summary }}</p>
      <div class="episode-foot">
        <span>主播 {{ item.meta.host }}</span>
        <span class="episode-link">收听单集 <span aria-hidden="true">→</span></span>
      </div>
    </div>
  </RouterLink>
</template>

<style scoped>
.episode-card {
  display: flex;
  flex-direction: column;
  height: 100%;
  padding: 13px;
  border: 1px solid var(--line);
  border-radius: 23px;
  background: var(--surface);
  color: var(--ink);
  transition: transform 0.28s var(--ease), border-color 0.28s, background 0.28s;
}

.episode-card:hover {
  transform: translateY(-5px);
  border-color: rgba(79, 209, 197, 0.48);
  background: var(--surface-2);
}

.episode-cover {
  position: relative;
  overflow: hidden;
  border-radius: 15px;
  aspect-ratio: 4 / 5;
  background: var(--surface-2);
}

.episode-cover img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  transition: transform 0.7s var(--ease);
}

.episode-card:hover .episode-cover img {
  transform: scale(1.035);
}

.episode-duration {
  position: absolute;
  right: 11px;
  bottom: 11px;
  padding: 4px 8px;
  border-radius: 999px;
  background: rgba(5, 20, 22, 0.72);
  color: #f0f9f6;
  font-family: var(--font-mono);
  font-size: 10px;
  line-height: 1.3;
  backdrop-filter: blur(8px);
}

.episode-play {
  position: absolute;
  top: 11px;
  right: 11px;
  display: grid;
  place-items: center;
  width: 38px;
  height: 38px;
  border-radius: 50%;
  background: rgba(8, 28, 31, 0.58);
  color: #ecfaf7;
  backdrop-filter: blur(9px);
  transition: background 0.25s, color 0.25s, transform 0.25s;
}

.episode-play svg {
  width: 17px;
  height: 17px;
}

.episode-card:hover .episode-play {
  background: var(--accent);
  color: #062325;
  transform: scale(1.06);
}

.episode-copy {
  display: flex;
  flex-direction: column;
  flex: 1;
  padding: 15px 5px 6px;
}

.episode-topline {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 7px;
  color: var(--accent);
  font-size: 10px;
  font-weight: 650;
  letter-spacing: 0.03em;
}

.episode-topline .dot {
  width: 3px;
  height: 3px;
  border-radius: 50%;
  background: var(--accent-2);
}

.episode-topline span:last-child {
  color: var(--muted);
  font-weight: 500;
}

.episode-copy h3 {
  margin-top: 8px;
  font-size: 19px;
  font-weight: 650;
  line-height: 1.45;
  letter-spacing: -0.015em;
}

.episode-copy p {
  display: -webkit-box;
  margin-top: 8px;
  overflow: hidden;
  color: var(--muted);
  font-size: 12px;
  line-height: 1.7;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}

.episode-foot {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  margin-top: auto;
  padding-top: 17px;
  color: var(--muted);
  font-size: 10.5px;
}

.episode-link {
  color: var(--accent);
  font-weight: 650;
}

.episode-link span {
  display: inline-block;
  transition: transform 0.2s;
}

.episode-card:hover .episode-link span {
  transform: translateX(3px);
}

@media (max-width: 640px) {
  .episode-card {
    border-radius: 20px;
  }

  .episode-copy h3 {
    font-size: 18px;
  }
}
</style>
