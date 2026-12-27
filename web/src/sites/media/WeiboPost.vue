<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import type { ContentDetailResponse } from '../../types';
import { apiGet, errorMessage } from '../../lib/api';
import { formatDateTime } from '../../lib/format';
import { SITE_CONFIG, topicLabel } from '../../lib/siteConfig';
import { authStore } from '../../lib/auth';
import { toast } from '../../lib/toast';
import AdSlot from '../../components/AdSlot.vue';
import WeiboPostCard from './WeiboPostCard.vue';

const route = useRoute();
const contentId = computed(() => String(route.params.contentId || ''));
const data = ref<ContentDetailResponse | null>(null);
const loading = ref(true);
const error = ref('');
const liked = ref(false);
const favorited = ref(false);
const followed = ref(false);

const user = computed(() => authStore.contexts.weibobo.session?.user || null);
const content = computed(() => data.value?.content || null);
const related = computed(() => data.value?.related || []);
const paragraphs = computed(() =>
  (content.value?.body || '')
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean),
);
const author = computed(() =>
  String(content.value?.meta?.author || content.value?.meta?.uploader || '微博博用户'),
);
const topic = computed(() =>
  content.value ? content.value.topicLabel || topicLabel(content.value.topicId) : '',
);
const avatarTone = computed(() => avatarColor(author.value));
const likeBase = computed(() => 48 + (hashText(`${contentId.value}-like`) % 3200));
const favBase = computed(() => 12 + (hashText(`${contentId.value}-fav`) % 860));
const likeLabel = computed(() => countLabel(likeBase.value + (liked.value ? 1 : 0)));
const favLabel = computed(() => countLabel(favBase.value + (favorited.value ? 1 : 0)));

async function load(): Promise<void> {
  loading.value = true;
  error.value = '';
  try {
    data.value = await apiGet<ContentDetailResponse>('weibobo', `/api/content/${encodeURIComponent(contentId.value)}`);
  } catch (err) {
    error.value = errorMessage(err);
  } finally {
    loading.value = false;
  }
}

watch(
  contentId,
  () => {
    liked.value = false;
    favorited.value = false;
    followed.value = false;
    void load();
  },
  { immediate: true },
);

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

async function sharePost(): Promise<void> {
  try {
    await navigator.clipboard.writeText(window.location.href);
    toast('微博链接已复制', 'success');
  } catch {
    toast('复制失败，请手动复制浏览器地址栏链接', 'error');
  }
}
</script>

<template>
  <div class="weibo-detail">
    <RouterLink to="/" class="wb-detail-back">← 返回微博首页</RouterLink>

    <div v-if="error" class="wb-state">
      <span class="wb-state-mark">微</span>
      <strong>微博正文没有加载出来</strong>
      <p>{{ error }}</p>
      <button type="button" @click="load">重新加载</button>
    </div>

    <div v-else-if="loading" class="wb-detail-skeleton">
      <div class="skeleton wb-detail-skeleton-head" />
      <div class="skeleton wb-detail-skeleton-title" />
      <div class="skeleton wb-detail-skeleton-cover" />
      <div class="skeleton wb-detail-skeleton-line" />
      <div class="skeleton wb-detail-skeleton-line" />
    </div>

    <template v-else-if="content">
      <article class="wb-detail-card">
        <header class="wb-detail-author">
          <span class="wb-detail-avatar" :style="{ background: avatarTone }">{{ author.slice(0, 1) }}</span>
          <div class="wb-detail-author-copy">
            <strong>{{ author }}</strong>
            <small>
              {{ content.meta?.publishedAt ? formatDateTime(content.meta.publishedAt) : '近期发布' }} · 来自 {{ topic }}
            </small>
          </div>
          <span class="wb-detail-category">{{ content.category }}</span>
          <button
            type="button"
            class="wb-follow"
            :class="{ 'is-followed': followed }"
            @click="followed = !followed"
          >
            {{ followed ? '已关注' : '+ 关注' }}
          </button>
        </header>

        <div class="wb-detail-content">
          <h1>{{ content.title }}</h1>
          <p class="wb-detail-subtitle">{{ content.subtitle }}</p>

          <div class="wb-detail-cover">
            <img :src="content.coverUrl" :alt="content.title" />
            <span>长文配图 · 课程演示</span>
          </div>

          <div class="wb-detail-summary">{{ content.summary }}</div>

          <div class="detail-body wb-detail-body">
            <p v-for="(paragraph, index) in paragraphs" :key="index">{{ paragraph }}</p>
          </div>

          <div class="wb-detail-tags">
            <RouterLink :to="SITE_CONFIG.weibobo.topicRoute(content.topicId)"># {{ topic }}</RouterLink>
            <span># {{ content.subtitle }}</span>
            <span># {{ content.category }}</span>
          </div>
        </div>

        <footer class="wb-detail-actions">
          <span class="wb-detail-action">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M4 6h16M4 12h16M4 18h9" />
              <path d="m15 17 4 4 1-8" />
            </svg>
            转发
          </span>
          <span class="wb-detail-action">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M20 11a8 8 0 0 1-8 8H6l-3 2 1-5a8 8 0 1 1 16-6Z" />
            </svg>
            评论
          </span>
          <button
            type="button"
            class="wb-detail-action wb-detail-like"
            :class="{ 'is-active': liked }"
            :aria-pressed="liked"
            @click="liked = !liked"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M12 20s-7-4.3-7-10a4 4 0 0 1 7-2.5A4 4 0 0 1 19 10c0 5.7-7 10-7 10Z" />
            </svg>
            赞 {{ likeLabel }}
          </button>
          <button
            type="button"
            class="wb-detail-action"
            :class="{ 'is-active': favorited }"
            :aria-pressed="favorited"
            @click="favorited = !favorited"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="m12 3 2.7 5.5 6 .9-4.3 4.2 1 6-5.4-2.8-5.4 2.8 1-6L3.3 9.4l6-.9z" />
            </svg>
            收藏 {{ favLabel }}
          </button>
          <button type="button" class="wb-detail-action" @click="sharePost">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="18" cy="5" r="2.5" />
              <circle cx="6" cy="12" r="2.5" />
              <circle cx="18" cy="19" r="2.5" />
              <path d="m8.2 10.8 7.6-4.5M8.2 13.2l7.6 4.5" />
            </svg>
            分享
          </button>
        </footer>
      </article>

      <AdSlot
        :site="'weibobo'"
        :content-id="content.id"
        slot-id="weibobo_post"
        class="wb-detail-ad"
      />

      <section class="wb-comment-card">
        <header>
          <h2>评论</h2>
          <span>课程演示不开放评论发布</span>
        </header>
        <div class="wb-comment-prompt">
          <span class="wb-comment-avatar">{{ user ? user.displayName.slice(0, 1) : '微' }}</span>
          <p>{{ user ? '当前为课程演示页面，暂不支持发布评论。' : '登录后可以体验跨站个性化；评论发布不在本次演示范围内。' }}</p>
          <RouterLink
            v-if="!user"
            :to="{ path: '/login', query: { redirect: route.fullPath } }"
          >
            登录
          </RouterLink>
        </div>
      </section>

      <section v-if="related.length" class="wb-related">
        <header class="wb-related-head">
          <div>
            <span>RELATED POSTS</span>
            <h2>相关推荐</h2>
          </div>
          <RouterLink :to="SITE_CONFIG.weibobo.topicRoute(content.topicId)">更多{{ topic }}内容 →</RouterLink>
        </header>
        <div class="wb-related-list">
          <WeiboPostCard v-for="item in related.slice(0, 4)" :key="item.id" :item="item" compact />
        </div>
      </section>
    </template>
  </div>
</template>

<style scoped>
.weibo-detail {
  min-width: 0;
}

.wb-detail-back {
  display: inline-block;
  margin-bottom: 9px;
  color: #999999;
  font-size: 11px;
}

.wb-detail-back:hover {
  color: var(--accent);
}

.wb-detail-card {
  padding: 20px 22px 14px;
  border: 1px solid #eeeeee;
  border-radius: 12px;
  background: #ffffff;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.025);
}

.wb-detail-author {
  display: flex;
  align-items: center;
  gap: 10px;
}

.wb-detail-avatar {
  display: grid;
  flex: 0 0 auto;
  place-items: center;
  width: 44px;
  height: 44px;
  border-radius: 50%;
  color: #ffffff;
  font-size: 17px;
  font-weight: 800;
}

.wb-detail-author-copy {
  display: flex;
  flex-direction: column;
  min-width: 0;
  line-height: 1.45;
}

.wb-detail-author-copy strong {
  color: #333333;
  font-size: 14px;
  font-weight: 700;
}

.wb-detail-author-copy small {
  overflow: hidden;
  color: #aaaaaa;
  font-size: 10px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.wb-detail-category {
  flex: 0 0 auto;
  margin-left: auto;
  padding: 2px 8px;
  border-radius: 999px;
  background: #fff6ea;
  color: #d99a50;
  font-size: 10px;
}

.wb-follow {
  flex: 0 0 auto;
  min-height: 30px;
  padding: 0 13px;
  border: 1px solid #ffb777;
  border-radius: 5px;
  background: #fff9f2;
  color: var(--accent);
  font-size: 11px;
  font-weight: 600;
}

.wb-follow:hover {
  background: var(--accent);
  color: #ffffff;
}

.wb-follow.is-followed {
  border-color: #e5e5e5;
  background: #f7f7f7;
  color: #999999;
}

.wb-detail-content {
  padding-top: 18px;
}

.wb-detail-content h1 {
  color: #333333;
  font-size: clamp(22px, 2.1vw, 28px);
  font-weight: 800;
  line-height: 1.45;
  letter-spacing: -0.01em;
}

.wb-detail-subtitle {
  margin-top: 6px;
  color: #d4904b;
  font-size: 12px;
}

.wb-detail-cover {
  position: relative;
  overflow: hidden;
  margin-top: 16px;
  border-radius: 8px;
  background: #f4f4f4;
}

.wb-detail-cover img {
  display: block;
  width: 100%;
  aspect-ratio: 16 / 9;
  object-fit: cover;
}

.wb-detail-cover span {
  position: absolute;
  top: 10px;
  left: 10px;
  padding: 3px 8px;
  border-radius: 4px;
  background: rgba(0, 0, 0, 0.45);
  color: #ffffff;
  font-size: 9px;
  backdrop-filter: blur(4px);
}

.wb-detail-summary {
  margin-top: 16px;
  padding: 11px 13px;
  border-left: 3px solid var(--accent);
  border-radius: 0 5px 5px 0;
  background: #fff8f0;
  color: #725c48;
  font-size: 13px;
  line-height: 1.75;
}

.wb-detail-body {
  margin-top: 17px;
  color: #444444;
  font-size: 14px;
  line-height: 2;
}

.wb-detail-body p + p {
  margin-top: 12px;
}

.wb-detail-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 17px;
}

.wb-detail-tags a,
.wb-detail-tags span {
  color: #e39c4f;
  font-size: 11px;
}

.wb-detail-tags a:hover {
  color: var(--accent);
}

.wb-detail-actions {
  display: flex;
  align-items: center;
  gap: 4px;
  margin-top: 18px;
  padding-top: 11px;
  border-top: 1px solid #f2f2f2;
}

.wb-detail-action {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  flex: 1;
  min-height: 32px;
  padding: 0 4px;
  border: 0;
  border-radius: 5px;
  background: transparent;
  color: #999999;
  font-size: 11px;
  white-space: nowrap;
}

.wb-detail-action svg {
  width: 15px;
  height: 15px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.6;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.wb-detail-action:hover {
  background: #fff8ef;
  color: var(--accent);
}

.wb-detail-action.is-active {
  color: var(--accent);
  font-weight: 700;
}

.wb-detail-action.is-active svg {
  fill: currentColor;
}

.wb-detail-ad {
  margin: 12px 0 0;
}

.wb-comment-card {
  margin-top: 12px;
  padding: 15px 18px;
  border: 1px solid #eeeeee;
  border-radius: 12px;
  background: #ffffff;
}

.wb-comment-card header {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 11px;
}

.wb-comment-card h2 {
  color: #333333;
  font-size: 15px;
  font-weight: 700;
}

.wb-comment-card header span {
  color: #bbbbbb;
  font-size: 10px;
}

.wb-comment-prompt {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 9px 10px;
  border-radius: 7px;
  background: #f8f8f8;
}

.wb-comment-avatar {
  display: grid;
  flex: 0 0 auto;
  place-items: center;
  width: 28px;
  height: 28px;
  border-radius: 50%;
  background: #ffd6ad;
  color: #cc7c2d;
  font-size: 11px;
  font-weight: 700;
}

.wb-comment-prompt p {
  flex: 1;
  color: #999999;
  font-size: 11px;
  line-height: 1.5;
}

.wb-comment-prompt a {
  flex: 0 0 auto;
  padding: 4px 10px;
  border-radius: 4px;
  background: var(--accent);
  color: #ffffff;
  font-size: 11px;
}

.wb-related {
  margin-top: 20px;
}

.wb-related-head {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 14px;
  margin-bottom: 10px;
}

.wb-related-head > div > span {
  display: block;
  margin-bottom: 3px;
  color: #d7a571;
  font-size: 9px;
  font-weight: 700;
  letter-spacing: 0.14em;
}

.wb-related-head h2 {
  color: #333333;
  font-size: 19px;
  font-weight: 800;
  line-height: 1.25;
}

.wb-related-head > a {
  color: #b28a65;
  font-size: 11px;
  white-space: nowrap;
}

.wb-related-head > a:hover {
  color: var(--accent);
}

.wb-related-list {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.wb-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  min-height: 300px;
  padding: 40px 20px;
  border: 1px solid #eeeeee;
  border-radius: 12px;
  background: #ffffff;
  color: #999999;
  text-align: center;
}

.wb-state-mark {
  display: grid;
  place-items: center;
  width: 54px;
  height: 54px;
  margin-bottom: 12px;
  border-radius: 50%;
  background: #fff2e2;
  color: var(--accent);
  font-size: 24px;
  font-weight: 800;
}

.wb-state strong {
  color: #444444;
  font-size: 16px;
}

.wb-state p {
  margin: 6px 0 14px;
  font-size: 12px;
}

.wb-state button {
  min-height: 34px;
  padding: 0 16px;
  border: 1px solid var(--accent);
  border-radius: 5px;
  background: #ffffff;
  color: var(--accent);
  font-size: 12px;
  font-weight: 600;
}

.wb-detail-skeleton {
  display: grid;
  gap: 14px;
  padding: 20px;
  border: 1px solid #eeeeee;
  border-radius: 12px;
  background: #ffffff;
}

.wb-detail-skeleton-head {
  width: 50%;
  height: 44px;
}

.wb-detail-skeleton-title {
  width: 80%;
  height: 30px;
}

.wb-detail-skeleton-cover {
  width: 100%;
  aspect-ratio: 16 / 8;
  border-radius: 8px;
}

.wb-detail-skeleton-line {
  width: 92%;
  height: 12px;
}

@media (max-width: 540px) {
  .wb-detail-card {
    padding: 15px 12px 11px;
    border-radius: 0;
    border-right: 0;
    border-left: 0;
  }

  .wb-detail-content h1 {
    font-size: 22px;
  }

  .wb-detail-category {
    display: none;
  }

  .wb-detail-actions {
    flex-wrap: wrap;
  }

  .wb-detail-action {
    flex: 1 0 30%;
  }

  .wb-comment-card {
    border-radius: 0;
    border-right: 0;
    border-left: 0;
  }

  .wb-related-head {
    align-items: flex-start;
    flex-direction: column;
    gap: 5px;
  }
}
</style>
