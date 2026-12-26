<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import type { ProductInfo } from '../../types';
import { apiGet, apiPost, errorMessage, newEventId } from '../../lib/api';
import { authStore } from '../../lib/auth';
import { formatCents } from '../../lib/format';
import { TOPIC_LABELS } from '../../lib/siteConfig';

const route = useRoute();
const productId = computed(() => String(route.params.productId || ''));
const product = ref<ProductInfo | null>(null);
const loading = ref(true);
const error = ref('');
const viewStatus = ref('');
const viewState = ref<'idle' | 'sending' | 'counted' | 'not-counted' | 'failed'>('idle');
let sentFor = '';

const user = computed(() => authStore.contexts.taobaobao.session?.user || null);
const isReader = computed(() => Boolean(user.value) && user.value?.role === 'reader');

async function load(): Promise<void> {
  loading.value = true;
  error.value = '';
  try {
    const response = await apiGet<{ product: ProductInfo }>('taobaobao', `/api/products/${encodeURIComponent(productId.value)}`);
    product.value = response.product;
  } catch (err) {
    error.value = errorMessage(err);
  } finally {
    loading.value = false;
  }
}

async function reportView(): Promise<void> {
  if (!product.value || !user.value || user.value.role !== 'reader') return;
  const key = `${productId.value}:${user.value.id}`;
  if (sentFor === key) return;
  sentFor = key;
  viewState.value = 'sending';
  try {
    const result = await apiPost<{ counted: boolean; amount: number; topicId?: string; reason?: string | null; degraded?: boolean }>(
      'taobaobao',
      `/api/products/${encodeURIComponent(productId.value)}/view`,
      { eventId: newEventId('view'), occurredAt: new Date().toISOString() },
    );
    if (result.counted) {
      viewState.value = 'counted';
      viewStatus.value = `本次浏览已计入「${TOPIC_LABELS[result.topicId || product.value.topicId] || result.topicId}」兴趣 +${result.amount}`;
    } else if (result.degraded) {
      viewState.value = 'failed';
      viewStatus.value = '广告服务暂时不可用，商品详情不受影响';
    } else {
      viewState.value = 'not-counted';
      viewStatus.value = result.reason === 'DUPLICATE_VIEW_TODAY'
        ? '今天已经浏览过这件商品，兴趣只计一次'
        : result.reason === 'PERSONALIZATION_OFF'
          ? '个性化已关闭，本次浏览不计入兴趣'
          : '本次浏览未计入兴趣';
    }
  } catch (err) {
    viewState.value = 'failed';
    viewStatus.value = `浏览已记录失败：${errorMessage(err)}`;
  }
}

watch([product, isReader], () => void reportView());
onMounted(() => void load());
watch(productId, () => {
  sentFor = '';
  viewState.value = 'idle';
  viewStatus.value = '';
  void load();
});
</script>

<template>
  <div class="site-container product-page">
    <div v-if="error" class="tb-notice">{{ error }} <button type="button" @click="load">重试</button></div>
    <div v-else-if="loading" class="tb-notice">正在加载商品…</div>
    <template v-else-if="product">
      <nav class="crumbs">
        <RouterLink to="/">淘宝宝</RouterLink><span>/</span>
        <RouterLink :to="`/topic/${product.topicId}`">{{ product.topicLabel || TOPIC_LABELS[product.topicId] }}</RouterLink>
        <span>/</span><span>{{ product.name }}</span>
      </nav>
      <div class="product-layout">
        <div class="product-media"><img :src="product.imageUrl" :alt="product.name" /></div>
        <div class="product-info">
          <div class="product-eyebrow">{{ product.category }} · {{ product.topicLabel || TOPIC_LABELS[product.topicId] }}</div>
          <h1>{{ product.name }}</h1>
          <div class="product-price">{{ formatCents(product.priceCents) }}</div>
          <p class="product-desc">{{ product.description }}</p>
          <div class="product-tags">
            <span>商品编号 {{ product.productId }}</span>
            <span>￥{{ (product.priceCents / 100).toFixed(2) }}</span>
          </div>
          <div v-if="isReader" class="view-state" :class="`is-${viewState}`">{{ viewState === 'sending' ? '正在上报本次商品浏览…' : viewStatus }}</div>
          <p v-else-if="!user" class="view-hint">
            <RouterLink :to="{ path: '/login', query: { redirect: route.fullPath } }">登录淘宝宝</RouterLink>
            后，浏览行为才会计入商品兴趣并影响 bilili / 微博博 的广告。
          </p>
          <p v-else class="view-hint">商家账号不会产生商品兴趣。</p>
          <RouterLink to="/" class="back-link">← 返回全部商品</RouterLink>
        </div>
      </div>
    </template>
  </div>
</template>

<style scoped>
.product-page { padding: 28px 0 40px; }
.crumbs { display: flex; gap: 8px; color: var(--muted); font-size: 12px; margin-bottom: 22px; }
.crumbs a { color: var(--accent-strong); text-decoration: none; }
.product-layout { display: grid; grid-template-columns: minmax(0, 1.1fr) minmax(0, 0.9fr); gap: 36px; align-items: start; }
.product-media { overflow: hidden; border-radius: 22px; border: 1px solid var(--line); background: var(--surface-2); }
.product-media img { display: block; width: 100%; height: auto; }
.product-info h1 { margin: 10px 0 12px; font-family: var(--font-display); font-size: clamp(28px, 4vw, 42px); }
.product-eyebrow { color: var(--accent); font-size: 12px; letter-spacing: .12em; text-transform: uppercase; }
.product-price { font-size: 32px; font-weight: 700; color: var(--accent-strong); }
.product-desc { margin: 18px 0; color: var(--ink-soft); font-size: 16px; line-height: 1.9; }
.product-tags { display: flex; flex-wrap: wrap; gap: 10px; color: var(--muted); font-size: 12px; }
.view-state { margin: 18px 0 0; padding: 12px 14px; border-radius: 12px; font-size: 13px; background: var(--accent-soft); color: var(--accent-strong); }
.view-state.is-failed { background: var(--surface-2); color: var(--muted); }
.view-hint { margin: 18px 0 0; color: var(--ink-soft); line-height: 1.8; font-size: 14px; }
.view-hint a { color: var(--accent-strong); }
.back-link { display: inline-block; margin-top: 24px; color: var(--accent-strong); text-decoration: none; font-size: 13px; }
.tb-notice { padding: 40px 0; text-align: center; color: var(--muted); }
@media (max-width: 800px) { .product-layout { grid-template-columns: 1fr; } }
</style>
