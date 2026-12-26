<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import type { ProductInfo } from '../../types';
import { apiGet, errorMessage } from '../../lib/api';
import { TOPIC_LABELS, TOPIC_ORDER } from '../../lib/siteConfig';
import { formatCents } from '../../lib/format';

interface ProductsResponse {
  site: { id: string; name: string; tagline: string; description: string };
  topics: { id: string; label: string }[];
  categories: string[];
  products: ProductInfo[];
}

const route = useRoute();
const topicId = computed(() => (typeof route.params.topicId === 'string' ? route.params.topicId : ''));
const q = ref('');
const data = ref<ProductsResponse | null>(null);
const loading = ref(true);
const error = ref('');

async function load(): Promise<void> {
  loading.value = true;
  error.value = '';
  try {
    const params = new URLSearchParams();
    if (topicId.value) params.set('topicId', topicId.value);
    if (q.value.trim()) params.set('q', q.value.trim());
    const query = params.toString() ? `?${params.toString()}` : '';
    data.value = await apiGet<ProductsResponse>('taobaobao', `/api/products${query}`);
  } catch (err) {
    error.value = errorMessage(err);
  } finally {
    loading.value = false;
  }
}

watch(topicId, () => void load(), { immediate: true });

function search(): void {
  void load();
}
</script>

<template>
  <div class="taobao-home">
    <section class="tb-hero">
      <div class="site-container">
        <div class="hero-row">
          <div>
            <div class="hero-eyebrow">淘宝宝 · 电商会员站</div>
            <h1>把喜欢的商品，带进生活</h1>
            <p>浏览商品、留下真实兴趣。你在淘宝宝看过什么，之后访问 bilili 或微博博时，广告位会优先展示相关商品。</p>
          </div>
          <RouterLink to="/merchant" class="merchant-entry">商家后台 →</RouterLink>
        </div>
        <form class="search-row" @submit.prevent="search">
          <input v-model="q" type="search" placeholder="搜索商品名称或简介…" aria-label="搜索商品" />
          <button type="submit" class="btn btn-primary">搜索</button>
        </form>
        <div class="topic-row">
          <RouterLink to="/" class="topic-chip" :class="{ 'is-active': !topicId }">全部商品</RouterLink>
          <RouterLink
            v-for="id in TOPIC_ORDER"
            :key="id"
            :to="`/topic/${id}`"
            class="topic-chip"
            :class="{ 'is-active': topicId === id }"
          >{{ TOPIC_LABELS[id] }}</RouterLink>
        </div>
      </div>
    </section>

    <div class="site-container">
      <div v-if="error" class="tb-notice">{{ error }} <button type="button" @click="load">重试</button></div>
      <div v-else-if="loading" class="tb-empty">正在加载商品…</div>
      <div v-else-if="!data?.products?.length" class="tb-empty">没有找到商品，换个关键词或主题试试。</div>
      <div v-else class="product-grid">
        <RouterLink v-for="product in data.products" :key="product.productId" :to="`/products/${product.productId}`" class="product-card">
          <div class="product-cover">
            <img :src="product.imageUrl" :alt="product.name" loading="lazy" />
            <span class="product-topic">{{ product.topicLabel || TOPIC_LABELS[product.topicId] }}</span>
          </div>
          <div class="product-copy">
            <div class="product-category">{{ product.category }}</div>
            <h2>{{ product.name }}</h2>
            <p>{{ product.description }}</p>
            <div class="product-foot">
              <strong>{{ formatCents(product.priceCents) }}</strong>
              <span>查看详情 →</span>
            </div>
          </div>
        </RouterLink>
      </div>
    </div>
  </div>
</template>

<style scoped>
.taobao-home { padding-bottom: 50px; }
.tb-hero { padding: 44px 0 26px; border-bottom: 1px solid var(--line); margin-bottom: 28px; }
.hero-row { display: flex; align-items: flex-start; justify-content: space-between; gap: 24px; }
.hero-eyebrow { font-size: 11px; letter-spacing: .18em; text-transform: uppercase; color: var(--accent); }
.tb-hero h1 { margin: 10px 0 8px; font-family: var(--font-display); font-size: clamp(30px, 4vw, 46px); }
.tb-hero p { max-width: 740px; margin: 0; color: var(--ink-soft); line-height: 1.8; }
.merchant-entry { flex: 0 0 auto; padding: 10px 18px; border-radius: 999px; background: var(--accent); color: var(--button-ink); text-decoration: none; font-size: 14px; }
.search-row { display: flex; gap: 10px; max-width: 560px; margin: 22px 0 16px; }
.search-row input { flex: 1; min-width: 0; padding: 11px 14px; border: 1px solid var(--line); border-radius: 12px; background: var(--surface); color: var(--ink); font: inherit; }
.topic-row { display: flex; flex-wrap: wrap; gap: 8px; }
.topic-chip { padding: 7px 13px; border: 1px solid var(--line); border-radius: 999px; font-size: 13px; color: var(--ink-soft); text-decoration: none; }
.topic-chip:hover, .topic-chip.is-active { border-color: var(--accent); background: var(--accent-soft); color: var(--accent-strong); }
.product-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 22px; }
.product-card { display: flex; flex-direction: column; overflow: hidden; border: 1px solid var(--line); border-radius: 18px; background: var(--surface); text-decoration: none; color: var(--ink); transition: transform .2s ease, box-shadow .2s ease; }
.product-card:hover { transform: translateY(-2px); box-shadow: var(--shadow); }
.product-cover { position: relative; aspect-ratio: 4 / 3; background: var(--surface-2); overflow: hidden; }
.product-cover img { width: 100%; height: 100%; object-fit: cover; }
.product-topic { position: absolute; left: 10px; top: 10px; padding: 3px 8px; border-radius: 999px; background: rgba(255,255,255,.9); color: #3a2a1f; font-size: 11px; }
.product-copy { display: flex; flex-direction: column; gap: 6px; padding: 16px 18px 18px; flex: 1; }
.product-category { font-size: 11px; color: var(--accent); letter-spacing: .08em; }
.product-copy h2 { margin: 0; font-size: 18px; }
.product-copy p { margin: 0; color: var(--ink-soft); font-size: 13px; line-height: 1.7; flex: 1; }
.product-foot { display: flex; align-items: center; justify-content: space-between; margin-top: 6px; }
.product-foot strong { font-size: 20px; color: var(--accent-strong); }
.product-foot span { font-size: 12px; color: var(--muted); }
.tb-notice, .tb-empty { padding: 40px 0; text-align: center; color: var(--muted); }
@media (max-width: 950px) { .product-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 620px) { .product-grid { grid-template-columns: 1fr; } .hero-row { flex-direction: column; } }
</style>
