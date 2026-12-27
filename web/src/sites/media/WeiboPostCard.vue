<script setup lang="ts">
import { computed, ref } from 'vue';
import type { ContentSummary } from '../../types';
import { formatShortDate } from '../../lib/format';
import { SITE_CONFIG, topicLabel } from '../../lib/siteConfig';

const props = withDefaults(
  defineProps<{
    item: ContentSummary;
    pinned?: boolean;
    compact?: boolean;
  }>(),
  { pinned: false, compact: false },
);

const liked = ref(false);
const author = computed(() => String(props.item.meta?.author || props.item.meta?.uploader || '微博博用户'));
const topic = computed(() => props.item.topicLabel || topicLabel(props.item.topicId));
const likeBase = computed(() => 36 + (hashText(`${props.item.id}-like`) % 2600));
const likeLabel = computed(() => countLabel(likeBase.value + (liked.value ? 1 : 0)));
const avatarTone = computed(() => avatarColor(author.value));

function hashText(text: string): number {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return Math.abs(hash);
}

function countLabel(value: number): string {
  return value >= 10000 ? `${(value / 10000).toFixed(1)}万` : String(value);
}

function avatarColor(name: string): string {
  const palette = ['#ffa43d', '#6bc6e8', '#7dc483', '#f28e9d', '#a295ea', '#f0b452'];
  return palette[hashText(name) % palette.length];
}
</script>

<template>
  <article class="wb-post media-card" :class="{ 'wb-post--compact': compact }">
    <header class="wb-post-head">
      <span class="wb-post-avatar" :style="{ background: avatarTone }">{{ author.slice(0, 1) }}</span>
      <div class="wb-post-author">
        <div>
          <strong>{{ author }}</strong>
          <span v-if="pinned" class="wb-pinned">置顶</span>
        </div>
        <small>{{ formatShortDate(item.meta?.publishedAt) }} · 来自 {{ topic }}</small>
      </div>
      <span class="wb-post-category">{{ item.category }}</span>
    </header>

    <div class="wb-post-main">
      <RouterLink :to="SITE_CONFIG.weibobo.contentRoute(item)" class="wb-post-title">
        <h2>{{ item.title }}</h2>
      </RouterLink>
      <p class="wb-post-text">{{ item.summary }}</p>
      <RouterLink :to="SITE_CONFIG.weibobo.contentRoute(item)" class="wb-post-media" :aria-label="item.title">
        <img :src="item.coverUrl" :alt="item.title" loading="lazy" />
        <span>图文</span>
      </RouterLink>
      <div class="wb-post-tags">
        <RouterLink :to="SITE_CONFIG.weibobo.topicRoute(item.topicId)"># {{ topic }}</RouterLink>
        <span># {{ item.subtitle }}</span>
      </div>
    </div>

    <footer class="wb-post-actions">
      <span class="wb-post-action">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M4 6h16M4 12h16M4 18h9" />
          <path d="m15 17 4 4 1-8" />
        </svg>
        转发
      </span>
      <span class="wb-post-action">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M20 11a8 8 0 0 1-8 8H6l-3 2 1-5a8 8 0 1 1 16-6Z" />
        </svg>
        评论
      </span>
      <button
        type="button"
        class="wb-post-action wb-like"
        :class="{ 'is-active': liked }"
        :aria-pressed="liked"
        @click="liked = !liked"
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M12 20s-7-4.3-7-10a4 4 0 0 1 7-2.5A4 4 0 0 1 19 10c0 5.7-7 10-7 10Z" />
        </svg>
        赞 {{ likeLabel }}
      </button>
    </footer>
  </article>
</template>

<style scoped>
.wb-post {
  padding: 17px 19px 13px;
  border: 1px solid #eeeeee;
  border-radius: 12px;
  background: #ffffff;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.025);
}

.wb-post + .wb-post {
  margin-top: 12px;
}

.wb-post-head {
  display: flex;
  align-items: center;
  gap: 9px;
}

.wb-post-avatar {
  display: grid;
  flex: 0 0 auto;
  place-items: center;
  width: 40px;
  height: 40px;
  border-radius: 50%;
  color: #ffffff;
  font-size: 15px;
  font-weight: 800;
}

.wb-post-author {
  display: flex;
  flex-direction: column;
  min-width: 0;
  line-height: 1.45;
}

.wb-post-author > div {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}

.wb-post-author strong {
  color: #333333;
  font-size: 13px;
  font-weight: 700;
}

.wb-pinned {
  padding: 1px 5px;
  border-radius: 3px;
  background: #fff1e1;
  color: var(--accent);
  font-size: 9px;
  font-weight: 600;
}

.wb-post-author small {
  overflow: hidden;
  color: #aaaaaa;
  font-size: 10px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.wb-post-category {
  flex: 0 0 auto;
  margin-left: auto;
  padding: 2px 7px;
  border-radius: 999px;
  background: #fff6ea;
  color: #d99a50;
  font-size: 10px;
}

.wb-post-main {
  padding: 10px 0 0 49px;
}

.wb-post-title h2 {
  color: #333333;
  font-size: 17px;
  font-weight: 700;
  line-height: 1.5;
  letter-spacing: -0.01em;
}

.wb-post-title:hover h2 {
  color: var(--accent);
}

.wb-post-text {
  margin-top: 7px;
  color: #555555;
  font-size: 13px;
  line-height: 1.8;
}

.wb-post-media {
  position: relative;
  display: block;
  overflow: hidden;
  margin-top: 11px;
  aspect-ratio: 16 / 9;
  border-radius: 8px;
  background: #f4f4f4;
}

.wb-post-media img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  transition: transform 0.45s ease;
}

.wb-post-media:hover img {
  transform: scale(1.025);
}

.wb-post-media > span {
  position: absolute;
  top: 8px;
  left: 8px;
  padding: 2px 7px;
  border-radius: 4px;
  background: rgba(0, 0, 0, 0.45);
  color: #ffffff;
  font-size: 9px;
  backdrop-filter: blur(4px);
}

.wb-post-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 7px;
  margin-top: 9px;
}

.wb-post-tags a,
.wb-post-tags span {
  color: #e39c4f;
  font-size: 11px;
}

.wb-post-tags a:hover {
  color: var(--accent);
}

.wb-post-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 12px;
  margin-left: 49px;
  padding-top: 9px;
  border-top: 1px solid #f3f3f3;
}

.wb-post-action {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex: 1;
  justify-content: center;
  padding: 5px 2px;
  border: 0;
  border-radius: 5px;
  background: transparent;
  color: #999999;
  font-size: 11px;
  white-space: nowrap;
}

.wb-post-action svg {
  width: 15px;
  height: 15px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.6;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.wb-post-action:hover {
  background: #fff8ef;
  color: var(--accent);
}

button.wb-like {
  cursor: pointer;
}

button.wb-like.is-active {
  color: var(--accent);
  font-weight: 700;
}

button.wb-like.is-active svg {
  fill: currentColor;
}

.wb-post--compact {
  padding: 14px 15px 11px;
}

.wb-post--compact .wb-post-main {
  padding-left: 0;
}

.wb-post--compact .wb-post-title h2 {
  font-size: 15px;
}

.wb-post--compact .wb-post-text {
  display: -webkit-box;
  overflow: hidden;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}

.wb-post--compact .wb-post-actions {
  margin-left: 0;
}

@media (max-width: 540px) {
  .wb-post {
    padding: 14px 12px 11px;
    border-radius: 0;
    border-right: 0;
    border-left: 0;
  }

  .wb-post + .wb-post {
    margin-top: 8px;
  }

  .wb-post-main {
    padding-left: 0;
  }

  .wb-post-title h2 {
    font-size: 16px;
  }

  .wb-post-actions {
    margin-left: 0;
  }
}
</style>
