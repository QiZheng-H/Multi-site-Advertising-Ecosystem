<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import type { ProductInfo } from '../../types';
import { apiGet, apiPost, errorMessage, newEventId } from '../../lib/api';
import { authStore } from '../../lib/auth';
import { formatCents } from '../../lib/format';
import { TOPIC_DESCRIPTIONS, TOPIC_LABELS } from '../../lib/siteConfig';

interface ProductsResponse {
  products: ProductInfo[];
}

const route = useRoute();
const productId = computed(() => String(route.params.productId || ''));
const product = ref<ProductInfo | null>(null);
const related = ref<ProductInfo[]>([]);
const loading = ref(true);
const error = ref('');
const viewStatus = ref('');
const viewState = ref<'idle' | 'sending' | 'counted' | 'not-counted' | 'failed'>('idle');
let sentFor = '';

const user = computed(() => authStore.contexts.taobaobao.session?.user || null);
const isReader = computed(() => Boolean(user.value) && user.value?.role === 'reader');
const topicName = computed(() => {
  if (!product.value) return '';
  return product.value.topicLabel || TOPIC_LABELS[product.value.topicId] || product.value.topicId;
});
const topicDescription = computed(() => (product.value ? TOPIC_DESCRIPTIONS[product.value.topicId] || '' : ''));

async function load(): Promise<void> {
  loading.value = true;
  error.value = '';
  product.value = null;
  related.value = [];
  try {
    const [detail, all] = await Promise.all([
      apiGet<{ product: ProductInfo }>('taobaobao', `/api/products/${encodeURIComponent(productId.value)}`),
      apiGet<ProductsResponse>('taobaobao', '/api/products'),
    ]);
    product.value = detail.product;
    const others = all.products.filter((item) => item.productId !== detail.product.productId);
    const sameType = others.filter((item) => item.category === detail.product.category);
    const sameTopic = others.filter((item) => item.topicId === detail.product.topicId && item.category !== detail.product.category);
    const rest = others.filter((item) => item.topicId !== detail.product.topicId);
    related.value = [...sameType, ...sameTopic, ...rest].slice(0, 4);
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
    const result = await apiPost<{ counted: boolean; amount: number; topicId?: string; category?: string; reason?: string | null; degraded?: boolean }>(
      'taobaobao',
      `/api/products/${encodeURIComponent(productId.value)}/view`,
      { eventId: newEventId('view'), occurredAt: new Date().toISOString() },
    );
    if (result.counted) {
      viewState.value = 'counted';
      viewStatus.value = `本次浏览已计入「${TOPIC_LABELS[result.topicId || product.value.topicId] || result.topicId}」主题与「${result.category || product.value.category}」同类型兴趣 +${result.amount}`;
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

watch(
  () => [product.value, isReader.value] as const,
  () => void reportView(),
);

watch(
  productId,
  () => {
    sentFor = '';
    viewState.value = 'idle';
    viewStatus.value = '';
    void load();
  },
  { immediate: true },
);

function priceParts(cents: number): { whole: string; fraction: string } {
  const [whole, fraction] = (cents / 100).toFixed(2).split('.');
  return { whole, fraction };
}
</script>

<template>
  <div class="product-page">
    <div class="tb-container">
      <nav class="crumbs" aria-label="面包屑">
        <RouterLink to="/">淘宝宝</RouterLink>
        <span>/</span>
        <RouterLink v-if="product" :to="`/topic/${product.topicId}`">{{ topicName }}</RouterLink>
        <span v-else>/</span>
        <template v-if="product">
          <span>/</span>
          <span class="current">{{ product.name }}</span>
        </template>
      </nav>

      <div v-if="error" class="tb-state">
        <strong>商品没有加载出来</strong>
        <p>{{ error }}</p>
        <button type="button" class="tb-retry" @click="load">重新加载</button>
      </div>

      <div v-else-if="loading" class="product-layout">
        <div class="skeleton product-skeleton-media" />
        <div class="product-skeleton-copy">
          <div class="skeleton tb-line short" />
          <div class="skeleton tb-line title" />
          <div class="skeleton tb-line" />
          <div class="skeleton tb-line" />
          <div class="skeleton tb-line short" />
        </div>
      </div>

      <template v-else-if="product">
        <div class="product-layout">
          <div class="product-gallery">
            <div class="product-media">
              <img :src="product.imageUrl" :alt="product.name" />
              <span class="tb-media-tag">课程演示商品</span>
            </div>
            <div class="tb-gallery-foot">
              <span>商品展示图 · 来自本地演示数据</span>
              <span>编号 {{ product.productId }}</span>
            </div>
          </div>

          <div class="product-info">
            <div class="product-eyebrow">
              <span class="tb-eyebrow-tag">{{ product.category }}</span>
              <span>{{ topicName }}</span>
            </div>
            <h1>{{ product.name }}</h1>

            <div class="tb-price-panel">
              <span class="tb-price-label">价格</span>
              <div class="product-price">
                <span>¥</span><strong>{{ priceParts(product.priceCents).whole }}</strong><small>.{{ priceParts(product.priceCents).fraction }}</small>
              </div>
              <span class="tb-price-note">本地模拟价</span>
            </div>

            <p class="product-desc">{{ product.description }}</p>

            <div class="tb-service-line">
              <span>商品快照已同步</span>
              <span>推广素材可用</span>
              <span>跨站兴趣可关闭</span>
            </div>

            <dl class="tb-info-grid">
              <div>
                <dt>商品编号</dt>
                <dd>{{ product.productId }}</dd>
              </div>
              <div>
                <dt>所属主题</dt>
                <dd>{{ topicName }}</dd>
              </div>
              <div>
                <dt>商品分类</dt>
                <dd>{{ product.category }}</dd>
              </div>
              <div>
                <dt>商品状态</dt>
                <dd>{{ product.status === 'active' ? '展示中' : '已下架' }}</dd>
              </div>
            </dl>

            <div v-if="isReader" class="view-state" :class="`is-${viewState}`">
              <span class="tb-view-dot" aria-hidden="true" />
              {{ viewState === 'sending' ? '正在上报本次商品浏览…' : viewStatus }}
            </div>
            <p v-else-if="!user" class="view-hint">
              <RouterLink :to="{ path: '/login', query: { redirect: route.fullPath } }">登录淘宝宝</RouterLink>
              后，浏览行为才会计入商品兴趣并影响 bilili / 微博博 的广告。
            </p>
            <p v-else class="view-hint">当前是商家账号，浏览商品不会产生跨站商品兴趣。</p>

            <div class="tb-action-row">
              <RouterLink :to="`/topic/${product.topicId}`" class="tb-action tb-action--buy">逛逛同主题</RouterLink>
              <RouterLink to="/" class="tb-action tb-action--cart">返回全部商品</RouterLink>
            </div>
            <p class="tb-action-note">本页面为课程演示商品展示，不提供真实下单与支付功能。</p>
          </div>
        </div>

        <section class="tb-detail-card">
          <div class="tb-detail-main">
            <header class="tb-detail-head">
              <div>
                <span class="tb-detail-eyebrow">ITEM DETAILS</span>
                <h2>商品详情</h2>
              </div>
              <RouterLink :to="`/topic/${product.topicId}`">更多{{ topicName }}好物 →</RouterLink>
            </header>
            <div class="tb-detail-body">
              <p>{{ product.description }}</p>
              <p v-if="topicDescription">这件商品收录在「{{ topicName }}」主题中：{{ topicDescription }}。你可以从主题页发现更多同类好物。</p>
              <p>淘宝宝的商品资料来自本地课程演示数据库。商品快照会同步到广告平台，供已审核的商品推广计划选择使用；广告位由 bilili 与微博博提供。</p>
            </div>
            <div class="tb-detail-tags">
              <span># {{ product.category }}</span>
              <span># {{ topicName }}</span>
              <span># 淘宝宝好物</span>
            </div>
          </div>
          <aside class="tb-shop-card">
            <div class="tb-shop-head">
              <span class="tb-shop-logo">淘</span>
              <div>
                <strong>淘宝宝精选店</strong>
                <small>课程演示商家</small>
              </div>
            </div>
            <p>商品与推广计划都在本地模拟运行，不产生真实交易与扣款。</p>
            <RouterLink to="/merchant" class="tb-shop-link">进入商家后台 →</RouterLink>
            <div class="tb-shop-stats">
              <span><strong>4.9</strong><small>演示评分</small></span>
              <span><strong>{{ product.status === 'active' ? '在售' : '下架' }}</strong><small>商品状态</small></span>
              <span><strong>{{ product.category }}</strong><small>商品分类</small></span>
            </div>
          </aside>
        </section>

        <section v-if="related.length" class="tb-related">
          <header class="tb-related-head">
            <div>
              <span class="tb-detail-eyebrow">YOU MAY ALSO LIKE</span>
              <h2>看了又看</h2>
            </div>
            <RouterLink :to="`/topic/${product.topicId}`">更多{{ topicName }}好物 →</RouterLink>
          </header>
          <div class="tb-related-grid">
            <RouterLink
              v-for="item in related"
              :key="item.productId"
              :to="`/products/${item.productId}`"
              class="tb-related-card"
            >
              <div class="tb-related-cover">
                <img :src="item.imageUrl" :alt="item.name" loading="lazy" />
              </div>
              <div class="tb-related-copy">
                <h3>{{ item.name }}</h3>
                <span>{{ formatCents(item.priceCents) }}</span>
                <small>{{ item.category }} · {{ item.topicLabel || TOPIC_LABELS[item.topicId] }}</small>
              </div>
            </RouterLink>
          </div>
        </section>
      </template>
    </div>
  </div>
</template>

<style scoped>
.product-page {
  padding: 18px 0 40px;
}

.tb-container {
  width: min(1240px, calc(100% - 40px));
  margin-inline: auto;
}

.crumbs {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 7px;
  margin-bottom: 14px;
  color: #999999;
  font-size: 12px;
}

.crumbs a {
  color: #777777;
}

.crumbs a:hover {
  color: var(--accent);
}

.crumbs .current {
  color: #444444;
}

.tb-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  min-height: 280px;
  padding: 40px 20px;
  border: 1px solid #eeeeee;
  border-radius: 12px;
  background: #ffffff;
  color: #999999;
  text-align: center;
}

.tb-state strong {
  color: #444444;
  font-size: 16px;
}

.tb-state p {
  margin: 7px 0 14px;
  font-size: 12px;
}

.tb-retry {
  min-height: 34px;
  padding: 0 16px;
  border: 1px solid var(--accent);
  border-radius: 6px;
  background: #ffffff;
  color: var(--accent);
  font-size: 12px;
  font-weight: 600;
}

.tb-retry:hover {
  background: var(--accent);
  color: #ffffff;
}

.product-layout {
  display: grid;
  grid-template-columns: minmax(0, 0.96fr) minmax(0, 0.92fr);
  align-items: start;
  gap: 30px;
  padding: 22px;
  border: 1px solid #eeeeee;
  border-radius: 14px;
  background: #ffffff;
}

.product-skeleton-media {
  aspect-ratio: 1 / 0.85;
  border-radius: 10px;
}

.product-skeleton-copy {
  display: grid;
  align-content: center;
  gap: 16px;
}

.tb-line {
  height: 16px;
}

.tb-line.short {
  width: 28%;
}

.tb-line.title {
  width: 80%;
  height: 34px;
}

.product-gallery {
  min-width: 0;
}

.product-media {
  position: relative;
  overflow: hidden;
  border: 1px solid #f0f0f0;
  border-radius: 10px;
  background: #f5f5f5;
}

.product-media img {
  display: block;
  width: 100%;
  aspect-ratio: 1 / 0.86;
  object-fit: cover;
}

.tb-media-tag {
  position: absolute;
  top: 12px;
  left: 12px;
  padding: 3px 9px;
  border-radius: 4px;
  background: rgba(255, 255, 255, 0.9);
  color: #7b5a43;
  font-size: 10px;
  backdrop-filter: blur(4px);
}

.tb-gallery-foot {
  display: flex;
  justify-content: space-between;
  gap: 10px;
  margin-top: 9px;
  color: #aaaaaa;
  font-size: 10px;
}

.product-info {
  min-width: 0;
  padding: 2px 2px 0 0;
}

.product-eyebrow {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 7px;
  color: #9a8470;
  font-size: 12px;
}

.tb-eyebrow-tag {
  padding: 2px 7px;
  border-radius: 4px;
  background: #fff1e7;
  color: var(--accent);
  font-weight: 600;
}

.product-info h1 {
  margin: 11px 0 13px;
  color: #222222;
  font-size: clamp(24px, 2.35vw, 34px);
  font-weight: 900;
  line-height: 1.32;
  letter-spacing: -0.02em;
}

.tb-price-panel {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 11px;
  padding: 13px 15px;
  border-radius: 8px;
  background: linear-gradient(100deg, #fff5ed 0%, #fff9f4 55%, #ffffff 100%);
}

.tb-price-label {
  padding: 2px 7px;
  border-radius: 4px;
  background: #ffe1ca;
  color: #d65c1e;
  font-size: 10px;
  font-weight: 700;
}

.product-price {
  display: inline-flex;
  align-items: baseline;
  color: var(--accent);
  line-height: 1;
}

.product-price span {
  margin-right: 2px;
  font-size: 15px;
  font-weight: 700;
}

.product-price strong {
  font-size: 36px;
  font-weight: 900;
  letter-spacing: -0.03em;
}

.product-price small {
  font-size: 16px;
  font-weight: 700;
}

.tb-price-note {
  margin-left: auto;
  color: #bb9d86;
  font-size: 10px;
}

.product-desc {
  margin: 16px 0 0;
  color: #666666;
  font-size: 14px;
  line-height: 1.9;
}

.tb-service-line {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 18px;
  margin-top: 15px;
  padding-top: 13px;
  border-top: 1px dashed #eeeeee;
  color: #888888;
  font-size: 11px;
}

.tb-service-line span {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.tb-service-line span::before {
  content: "✓";
  display: grid;
  place-items: center;
  width: 15px;
  height: 15px;
  border-radius: 50%;
  background: #fff0e5;
  color: var(--accent);
  font-size: 10px;
  font-weight: 700;
}

.tb-info-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0;
  margin: 15px 0 0;
  border: 1px solid #f0f0f0;
  border-radius: 8px;
  overflow: hidden;
}

.tb-info-grid > div {
  display: flex;
  align-items: baseline;
  gap: 8px;
  padding: 8px 11px;
  font-size: 11px;
}

.tb-info-grid > div:nth-child(odd) {
  border-right: 1px solid #f2f2f2;
}

.tb-info-grid > div:nth-child(-n + 2) {
  border-bottom: 1px solid #f2f2f2;
}

.tb-info-grid dt {
  flex: 0 0 auto;
  color: #aaaaaa;
}

.tb-info-grid dd {
  margin: 0;
  overflow: hidden;
  color: #555555;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.view-state {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  margin: 14px 0 0;
  padding: 10px 12px;
  border-radius: 7px;
  background: #fff6ee;
  color: #c45c20;
  font-size: 12px;
  line-height: 1.6;
}

.tb-view-dot {
  flex: 0 0 auto;
  width: 7px;
  height: 7px;
  margin-top: 5px;
  border-radius: 50%;
  background: currentColor;
}

.view-state.is-failed {
  background: #f7f7f7;
  color: #888888;
}

.view-state.is-not-counted {
  background: #f7f7f7;
  color: #777777;
}

.view-hint {
  margin: 14px 0 0;
  padding: 10px 12px;
  border-radius: 7px;
  background: #fffaf4;
  color: #876b55;
  font-size: 12px;
  line-height: 1.7;
}

.view-hint a {
  color: var(--accent);
  font-weight: 700;
}

.tb-action-row {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  margin-top: 17px;
}

.tb-action {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 148px;
  min-height: 44px;
  padding: 0 22px;
  border-radius: 7px;
  font-size: 14px;
  font-weight: 700;
  transition: filter 0.2s, transform 0.2s;
}

.tb-action:hover {
  transform: translateY(-1px);
}

.tb-action--buy {
  background: linear-gradient(135deg, #ff831f, #ff5000);
  color: #ffffff;
}

.tb-action--cart {
  border: 1px solid #ffcc6a;
  background: #fff9e9;
  color: #d97900;
}

.tb-action-note {
  margin-top: 8px;
  color: #aaaaaa;
  font-size: 10px;
}

.tb-detail-card {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 270px;
  gap: 32px;
  margin-top: 18px;
  padding: 24px 26px;
  border: 1px solid #eeeeee;
  border-radius: 14px;
  background: #ffffff;
}

.tb-detail-head,
.tb-related-head {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 14px;
}

.tb-detail-eyebrow {
  display: block;
  margin-bottom: 4px;
  color: #d7996d;
  font-size: 9px;
  font-weight: 700;
  letter-spacing: 0.14em;
}

.tb-detail-head h2,
.tb-related-head h2 {
  color: #222222;
  font-size: 21px;
  font-weight: 900;
  line-height: 1.25;
}

.tb-detail-head a,
.tb-related-head a {
  color: #b0876c;
  font-size: 11px;
  white-space: nowrap;
}

.tb-detail-head a:hover,
.tb-related-head a:hover {
  color: var(--accent);
}

.tb-detail-body {
  margin-top: 14px;
  color: #666666;
  font-size: 13px;
  line-height: 1.95;
}

.tb-detail-body p + p {
  margin-top: 9px;
}

.tb-detail-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 7px;
  margin-top: 15px;
}

.tb-detail-tags span {
  padding: 4px 9px;
  border-radius: 999px;
  background: #fff5ed;
  color: #c46b33;
  font-size: 11px;
}

.tb-shop-card {
  padding: 15px;
  border: 1px solid #f0f0f0;
  border-radius: 10px;
  background: #fffdfb;
}

.tb-shop-head {
  display: flex;
  align-items: center;
  gap: 9px;
}

.tb-shop-logo {
  display: grid;
  flex: 0 0 auto;
  place-items: center;
  width: 38px;
  height: 38px;
  border-radius: 10px;
  background: linear-gradient(135deg, #ff8a2c, #ff5a09);
  color: #ffffff;
  font-size: 18px;
  font-weight: 900;
}

.tb-shop-head div {
  display: flex;
  flex-direction: column;
  line-height: 1.4;
}

.tb-shop-head strong {
  color: #333333;
  font-size: 13px;
}

.tb-shop-head small {
  color: #aaaaaa;
  font-size: 10px;
}

.tb-shop-card p {
  margin: 11px 0 0;
  color: #888888;
  font-size: 11px;
  line-height: 1.7;
}

.tb-shop-link {
  display: inline-block;
  margin-top: 11px;
  color: var(--accent);
  font-size: 12px;
  font-weight: 600;
}

.tb-shop-stats {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 6px;
  margin-top: 13px;
  padding-top: 12px;
  border-top: 1px dashed #eeeeee;
}

.tb-shop-stats span {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  min-width: 0;
  text-align: center;
}

.tb-shop-stats strong {
  max-width: 100%;
  overflow: hidden;
  color: #555555;
  font-size: 12px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tb-shop-stats small {
  color: #aaaaaa;
  font-size: 9px;
}

.tb-related {
  margin-top: 24px;
}

.tb-related-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 14px;
  margin-top: 12px;
}

.tb-related-card {
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border: 1px solid #eeeeee;
  border-radius: 10px;
  background: #ffffff;
  transition: border-color 0.2s, box-shadow 0.2s, transform 0.2s;
}

.tb-related-card:hover {
  border-color: #ffcdb0;
  box-shadow: 0 16px 24px -22px rgba(255, 80, 0, 0.5);
  transform: translateY(-2px);
}

.tb-related-cover {
  aspect-ratio: 16 / 10;
  overflow: hidden;
  background: #f5f5f5;
}

.tb-related-cover img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.tb-related-copy {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 10px 11px 11px;
}

.tb-related-copy h3 {
  overflow: hidden;
  color: #333333;
  font-size: 12px;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tb-related-copy > span {
  color: var(--accent);
  font-size: 16px;
  font-weight: 800;
}

.tb-related-copy small {
  overflow: hidden;
  color: #aaaaaa;
  font-size: 10px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

@media (max-width: 960px) {
  .product-layout {
    grid-template-columns: 1fr;
    gap: 22px;
  }

  .product-media img {
    aspect-ratio: 16 / 10;
  }

  .tb-detail-card {
    grid-template-columns: 1fr;
    gap: 20px;
  }

  .tb-related-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (max-width: 600px) {
  .tb-container {
    width: calc(100% - 28px);
  }

  .product-page {
    padding-top: 12px;
  }

  .product-layout {
    padding: 12px;
  }

  .product-info h1 {
    font-size: 24px;
  }

  .product-price strong {
    font-size: 31px;
  }

  .tb-price-note {
    width: 100%;
    margin-left: 0;
  }

  .tb-info-grid {
    grid-template-columns: 1fr;
  }

  .tb-info-grid > div:nth-child(odd) {
    border-right: 0;
  }

  .tb-info-grid > div:not(:last-child) {
    border-bottom: 1px solid #f2f2f2;
  }

  .tb-action {
    flex: 1;
    min-width: 0;
  }

  .tb-detail-card {
    padding: 18px 16px;
  }

  .tb-detail-head {
    align-items: flex-start;
    flex-direction: column;
    gap: 6px;
  }

  .tb-related-head {
    align-items: flex-start;
    flex-direction: column;
    gap: 6px;
  }

  .tb-related-grid {
    gap: 10px;
  }
}
</style>
