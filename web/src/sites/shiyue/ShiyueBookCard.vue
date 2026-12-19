<script setup lang="ts">
import type { ContentSummary } from '../../types';
import { SITE_CONFIG } from '../../lib/siteConfig';

defineProps<{ item: ContentSummary; featured?: boolean }>();
const config = SITE_CONFIG.shiyue;
</script>

<template>
  <RouterLink :to="config.contentRoute(item)" class="book-card" :class="{ 'is-featured': featured }">
    <div class="book-card-cover">
      <img :src="item.coverUrl" :alt="`《${item.title}》封面`" loading="lazy" />
    </div>
    <div class="book-card-copy">
      <div class="book-card-meta">
        <span>{{ item.category }}</span>
        <span class="dot" />
        <span>{{ item.topicLabel }}</span>
      </div>
      <h3>{{ item.title }}</h3>
      <p class="book-card-subtitle">{{ item.subtitle }}</p>
      <p class="book-card-summary">{{ item.summary }}</p>
      <div class="book-card-foot">
        <span>{{ item.meta.author || '拾页编辑部' }} 著</span>
        <span class="book-card-link">去试读 <span aria-hidden="true">↗</span></span>
      </div>
    </div>
  </RouterLink>
</template>

<style scoped>
.book-card {
  display: flex;
  gap: 19px;
  height: 100%;
  padding: 16px;
  border: 1px solid var(--line);
  border-radius: 6px 17px 17px 6px;
  background: var(--surface);
  box-shadow: 9px 20px 36px -34px rgba(46, 37, 23, 0.45);
  transition: transform 0.25s var(--ease), border-color 0.25s, box-shadow 0.25s;
}

.book-card:hover {
  transform: translateY(-4px);
  border-color: var(--accent);
  box-shadow: 12px 26px 44px -30px rgba(46, 37, 23, 0.4);
}

.book-card-cover {
  flex: 0 0 122px;
  width: 122px;
}

.book-card-cover img {
  width: 100%;
  aspect-ratio: 4 / 5;
  object-fit: cover;
  border-radius: 3px 8px 8px 3px;
  box-shadow: 5px 8px 16px -9px rgba(40, 33, 24, 0.55);
}

.book-card-copy {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.book-card-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 7px;
  color: var(--accent);
  font-size: 10px;
  font-weight: 650;
  letter-spacing: 0.06em;
}

.book-card-meta .dot {
  width: 3px;
  height: 3px;
  border-radius: 50%;
  background: var(--accent);
  opacity: 0.7;
}

.book-card-meta span:last-child {
  color: var(--muted);
  font-weight: 500;
}

.book-card h3 {
  margin-top: 7px;
  font-family: var(--font-serif);
  font-size: 20px;
  font-weight: 700;
  line-height: 1.35;
  letter-spacing: -0.01em;
}

.book-card-subtitle {
  margin-top: 4px;
  color: var(--ink-soft);
  font-family: var(--font-serif);
  font-size: 12px;
  line-height: 1.5;
}

.book-card-summary {
  display: -webkit-box;
  margin-top: 9px;
  overflow: hidden;
  color: var(--muted);
  font-size: 11.5px;
  line-height: 1.65;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
}

.book-card-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-top: auto;
  padding-top: 10px;
  color: var(--muted);
  font-size: 10.5px;
}

.book-card-link {
  color: var(--accent);
  font-weight: 650;
}

.book-card-link span {
  display: inline-block;
  margin-left: 2px;
  transition: transform 0.2s;
}

.book-card:hover .book-card-link span {
  transform: translate(2px, -2px);
}

.book-card.is-featured {
  gap: 26px;
  padding: 22px;
}

.book-card.is-featured .book-card-cover {
  flex-basis: 180px;
  width: 180px;
}

.book-card.is-featured h3 {
  font-size: 28px;
}

.book-card.is-featured .book-card-summary {
  -webkit-line-clamp: 4;
  font-size: 13px;
}

@media (max-width: 620px) {
  .book-card {
    gap: 15px;
    padding: 13px;
  }

  .book-card-cover {
    flex-basis: 94px;
    width: 94px;
  }

  .book-card h3 {
    font-size: 17px;
  }

  .book-card-summary {
    display: none;
  }

  .book-card-foot {
    padding-top: 5px;
  }

  .book-card.is-featured {
    gap: 18px;
    padding: 16px;
  }

  .book-card.is-featured .book-card-cover {
    flex-basis: 120px;
    width: 120px;
  }

  .book-card.is-featured h3 {
    font-size: 21px;
  }

  .book-card.is-featured .book-card-summary {
    display: -webkit-box;
    -webkit-line-clamp: 3;
    font-size: 11.5px;
  }
}
</style>
