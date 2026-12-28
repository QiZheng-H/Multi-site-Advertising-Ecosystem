<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { ProductInfo } from '../../types';
import { apiGet, errorMessage } from '../../lib/api';
import { authStore } from '../../lib/auth';
import { TOPIC_DESCRIPTIONS, TOPIC_LABELS, TOPIC_ORDER, adsUrl, siteHomeUrl } from '../../lib/siteConfig';

interface ProductsResponse {
  site: { id: string; name: string; tagline: string; description: string };
  topics: { id: string; label: string; description?: string }[];
  categories: string[];
  products: ProductInfo[];
}

const route = useRoute();
const router = useRouter();
const topicId = computed(() => (typeof route.params.topicId === 'string' ? route.params.topicId : ''));
const keyword = computed(() => (typeof route.query.q === 'string' ? route.query.q.trim() : ''));
const sort = ref<'default' | 'price-asc' | 'price-desc'>('default');
const data = ref<ProductsResponse | null>(null);
const loading = ref(true);
const error = ref('');
const user = computed(() => authStore.contexts.taobaobao.session?.user || null);
const isReader = computed(() => user.value?.role === 'reader');

const topicList = computed(() =>
  TOPIC_ORDER.map((id) => ({
    id,
    label: data.value?.topics.find((topic) => topic.id === id)?.label || TOPIC_LABELS[id],
    description: data.value?.topics.find((topic) => topic.id === id)?.description || TOPIC_DESCRIPTIONS[id] || '',
  })),
);

const products = computed(() => {
  const list = [...(data.value?.products || [])];
  if (sort.value === 'price-asc') list.sort((a, b) => a.priceCents - b.priceCents);
  if (sort.value === 'price-desc') list.sort((a, b) => b.priceCents - a.priceCents);
  return list;
});

const heroProduct = computed(
  () =>
    data.value?.products.find((product) => product.productId === 'tb_p_016') ||
    data.value?.products.find((product) => product.productId === 'tb_p_003') ||
    data.value?.products[0] ||
    null,
);

const topicName = computed(
  () => topicList.value.find((topic) => topic.id === topicId.value)?.label || '',
);
const viewTitle = computed(() => {
  if (keyword.value) return `搜索「${keyword.value}」`;
  if (topicId.value) return topicName.value || '商品主题';
  return '猜你喜欢';
});
const viewHint = computed(() => {
  if (keyword.value) return `找到 ${products.value.length} 件相关商品`;
  if (topicId.value) return TOPIC_DESCRIPTIONS[topicId.value] || `正在浏览「${topicName.value}」主题`;
  return '根据本页主题与你的浏览兴趣，为你整理了一份好物清单';
});
const hasFilter = computed(() => Boolean(keyword.value || topicId.value));

const promos = [
  { label: '数码好物周', sub: '键盘 · 耳机 · 桌面', topicId: 'tech', mark: '数', color: '#e8f6ff' },
  { label: '周末去走走', sub: '轻装出发，去看风景', topicId: 'travel', mark: '游', color: '#edf8ee' },
  { label: '认真吃顿饭', sub: '从一餐一饭发现生活', topicId: 'food', mark: '食', color: '#fff5df' },
  { label: '给生活留白', sub: '书、手账与博物馆', topicId: 'culture', mark: '读', color: '#f8f0ff' },
];

async function load(): Promise<void> {
  loading.value = true;
  error.value = '';
  try {
    const params = new URLSearchParams();
    if (topicId.value) params.set('topicId', topicId.value);
    if (keyword.value) params.set('q', keyword.value);
    const query = params.toString() ? `?${params.toString()}` : '';
    data.value = await apiGet<ProductsResponse>('taobaobao', `/api/products${query}`);
  } catch (err) {
    error.value = errorMessage(err);
  } finally {
    loading.value = false;
  }
}

watch(
  [topicId, keyword],
  () => {
    sort.value = 'default';
    void load();
  },
  { immediate: true },
);

function clearFilter(): void {
  void router.push({ path: '/' });
}

function topicRoute(id: string): string {
  return `/topic/${id}`;
}

function priceParts(cents: number): { whole: string; fraction: string } {
  const [whole, fraction] = (cents / 100).toFixed(2).split('.');
  return { whole, fraction };
}

function loginLink() {
  return { path: '/login', query: { redirect: route.fullPath } };
}
</script>

<template>
  <div class="taobao-home">
    <div class="tb-container tb-home-stage">
      <aside class="tb-category-panel" aria-label="商品分类">
        <div class="tb-category-head">
          <strong>商品分类</strong>
          <RouterLink to="/">全部好物 →</RouterLink>
        </div>
        <div class="tb-category-list">
          <RouterLink
            v-for="topic in topicList"
            :key="topic.id"
            :to="topicRoute(topic.id)"
            class="tb-category-item"
            :class="{ 'is-active': topicId === topic.id }"
          >
            <span class="tb-category-glyph">{{ topic.label.slice(0, 1) }}</span>
            <span class="tb-category-copy">
              <strong>{{ topic.label }}</strong>
              <small>{{ topic.description }}</small>
            </span>
            <span class="tb-category-arrow" aria-hidden="true">›</span>
          </RouterLink>
        </div>
        <div class="tb-category-foot">
          <RouterLink to="/merchant">我是商家，去发布商品 →</RouterLink>
        </div>
      </aside>

      <section class="tb-hero-center" aria-label="淘宝宝精选">
        <div class="tb-banner">
          <div class="tb-banner-copy">
            <span class="tb-banner-kicker"><i /> 今日好物</span>
            <h1>把喜欢的商品<br /><em>带进生活</em></h1>
            <p>从数码到户外，从一餐一饭到一段旅程，慢慢逛，总会遇见刚好需要的那一件。</p>
            <div class="tb-banner-actions">
              <RouterLink to="/topic/tech" class="tb-banner-primary">逛逛数码好物</RouterLink>
              <RouterLink to="/" class="tb-banner-secondary">全部商品 →</RouterLink>
            </div>
            <div class="tb-banner-trust">
              <span>真实商品快照</span>
              <span>推广清晰标识</span>
              <span>兴趣随时可控</span>
            </div>
          </div>
          <div class="tb-banner-art" aria-hidden="true">
            <span class="tb-banner-orbit tb-banner-orbit-a" />
            <span class="tb-banner-orbit tb-banner-orbit-b" />
            <span class="tb-banner-dot tb-banner-dot-a" />
            <span class="tb-banner-dot tb-banner-dot-b" />
            <RouterLink
              v-if="heroProduct"
              :to="`/products/${heroProduct.productId}`"
              class="tb-banner-product"
              :aria-label="`查看 ${heroProduct.name}`"
            >
              <img :src="heroProduct.imageUrl" :alt="heroProduct.name" />
              <span class="tb-banner-product-copy">
                <small>本周精选</small>
                <strong>{{ heroProduct.name }}</strong>
                <em>¥{{ (heroProduct.priceCents / 100).toFixed(2) }}</em>
              </span>
            </RouterLink>
            <div v-else class="tb-banner-placeholder">
              <span>淘</span>
              <small>淘你喜欢</small>
            </div>
          </div>
        </div>

        <div class="tb-promo-row">
          <RouterLink
            v-for="promo in promos"
            :key="promo.topicId"
            :to="topicRoute(promo.topicId)"
            class="tb-promo"
            :style="{ background: promo.color }"
          >
            <span class="tb-promo-mark">{{ promo.mark }}</span>
            <span class="tb-promo-copy">
              <strong>{{ promo.label }}</strong>
              <small>{{ promo.sub }}</small>
            </span>
          </RouterLink>
        </div>
      </section>

      <aside class="tb-user-panel" aria-label="会员与快捷入口">
        <template v-if="user">
          <div class="tb-user-head">
            <span class="tb-user-avatar">{{ user.displayName.slice(0, 1) }}</span>
            <div>
              <strong>你好，{{ user.displayName }}</strong>
              <small>{{ user.roleLabel }} · {{ user.email }}</small>
            </div>
          </div>
          <div v-if="isReader" class="tb-pref-chip" :class="{ 'is-on': user.personalizationEnabled }">
            <i />
            跨站个性化{{ user.personalizationEnabled ? '已开启' : '未开启' }}
          </div>
          <p class="tb-user-note">
            {{ isReader
              ? '浏览商品详情后，兴趣会同步到 bilili 与微博博的广告推荐。可在右上角头像中管理个性化。'
              : user.role === 'merchant'
                ? '当前为电商商家账号，可管理自己名下的商品并提交商品推广计划。'
                : '当前为电商管理员账号，可维护本地账号与平台商品；广告投放由知投广告平台独立管理。' }}
          </p>
          <RouterLink v-if="user.role === 'merchant'" to="/merchant" class="tb-user-main-btn">进入商家后台</RouterLink>
          <RouterLink v-else-if="user.role === 'admin'" to="/admin" class="tb-user-main-btn">进入电商管理后台</RouterLink>
        </template>
        <template v-else>
          <div class="tb-user-head">
            <span class="tb-user-avatar tb-user-avatar--guest">淘</span>
            <div>
              <strong>Hi，欢迎逛淘宝宝</strong>
              <small>登录后发现更多好物</small>
            </div>
          </div>
          <p class="tb-user-note">登录后，浏览过的商品主题会进入你的兴趣档案，让 bilili 与微博博的推荐更贴近所需。</p>
          <RouterLink :to="loginLink()" class="tb-user-main-btn">登录淘宝宝</RouterLink>
        </template>

        <div class="tb-user-services">
          <RouterLink to="/merchant">
            <span class="tb-service-icon">商</span>
            <small>商家<br />后台</small>
          </RouterLink>
          <a :href="siteHomeUrl('bilili')">
            <span class="tb-service-icon">看</span>
            <small>去<br />bilili</small>
          </a>
          <a :href="siteHomeUrl('weibobo')">
            <span class="tb-service-icon">读</span>
            <small>去<br />微博博</small>
          </a>
          <a :href="adsUrl('/admin/login')">
            <span class="tb-service-icon">广</span>
            <small>广告<br />平台</small>
          </a>
        </div>

        <div class="tb-user-tip">
          <span>淘</span>
          <p>同一联盟邮箱，三站独立会话；商品兴趣只来自你在淘宝宝的真实浏览。</p>
        </div>
      </aside>
    </div>

    <div class="tb-container tb-mobile-topics" aria-label="商品主题">
      <RouterLink to="/" :class="{ 'is-active': !topicId }">全部</RouterLink>
      <RouterLink
        v-for="topic in topicList"
        :key="topic.id"
        :to="topicRoute(topic.id)"
        :class="{ 'is-active': topicId === topic.id }"
      >
        {{ topic.label }}
      </RouterLink>
    </div>

    <section class="tb-container tb-feed">
      <div class="tb-feed-head">
        <div class="tb-feed-heading">
          <span class="tb-feed-eyebrow">TAOBAO PICKS</span>
          <h2>{{ viewTitle }}</h2>
          <p>{{ viewHint }}</p>
        </div>
        <div class="tb-sort-tabs" role="group" aria-label="商品排序">
          <button type="button" :class="{ 'is-active': sort === 'default' }" @click="sort = 'default'">综合</button>
          <button type="button" :class="{ 'is-active': sort === 'price-asc' }" @click="sort = 'price-asc'">价格 ↑</button>
          <button type="button" :class="{ 'is-active': sort === 'price-desc' }" @click="sort = 'price-desc'">价格 ↓</button>
        </div>
      </div>

      <div v-if="hasFilter && !loading" class="tb-filter-note">
        <span v-if="keyword">搜索词：<strong>{{ keyword }}</strong></span>
        <span v-if="topicId">主题：<strong>{{ topicName }}</strong></span>
        <button type="button" @click="clearFilter">清除筛选</button>
      </div>

      <div v-if="error" class="tb-state">
        <strong>商品加载失败</strong>
        <p>{{ error }}</p>
        <button type="button" class="tb-retry" @click="load">重新加载</button>
      </div>

      <div v-else-if="loading" class="tb-product-grid" aria-label="正在加载商品">
        <div v-for="n in 8" :key="n" class="tb-product-skeleton">
          <div class="skeleton tb-skeleton-cover" />
          <div class="skeleton tb-skeleton-line" />
          <div class="skeleton tb-skeleton-line short" />
          <div class="skeleton tb-skeleton-price" />
        </div>
      </div>

      <div v-else-if="products.length === 0" class="tb-state">
        <span class="tb-state-mark">淘</span>
        <strong>没有找到相关商品</strong>
        <p>换个关键词，或者回到全部商品里慢慢逛逛。</p>
        <button type="button" class="tb-retry" @click="clearFilter">查看全部商品</button>
      </div>

      <div v-else class="tb-product-grid">
        <RouterLink
          v-for="product in products"
          :key="product.productId"
          :to="`/products/${product.productId}`"
          class="product-card"
        >
          <div class="product-cover">
            <img :src="product.imageUrl" :alt="product.name" loading="lazy" />
            <span class="product-topic">{{ product.topicLabel || TOPIC_LABELS[product.topicId] }}</span>
          </div>
          <div class="product-copy">
            <h2>{{ product.name }}</h2>
            <p class="product-desc">{{ product.description }}</p>
            <div class="product-foot">
              <div class="product-price">
                <span>¥</span><strong>{{ priceParts(product.priceCents).whole }}</strong><small>.{{ priceParts(product.priceCents).fraction }}</small>
              </div>
              <span class="product-go">进店看看</span>
            </div>
            <div class="product-tags">
              <span>{{ product.category }}</span>
              <span>课程演示商品</span>
            </div>
          </div>
        </RouterLink>
      </div>
    </section>
  </div>
</template>

<style scoped>
.taobao-home {
  padding-bottom: 20px;
}

.tb-container {
  width: min(1240px, calc(100% - 40px));
  margin-inline: auto;
}

.tb-home-stage {
  display: grid;
  grid-template-columns: 218px minmax(0, 1fr) 236px;
  align-items: stretch;
  gap: 14px;
  padding-top: 18px;
}

.tb-category-panel,
.tb-user-panel {
  overflow: hidden;
  border: 1px solid #eeeeee;
  border-radius: 12px;
  background: #ffffff;
  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.02);
}

.tb-category-panel {
  display: flex;
  flex-direction: column;
}

.tb-category-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 13px 14px 10px;
}

.tb-category-head strong {
  color: #222222;
  font-size: 15px;
  font-weight: 800;
}

.tb-category-head a {
  color: #aaaaaa;
  font-size: 11px;
}

.tb-category-head a:hover {
  color: var(--accent);
}

.tb-category-list {
  flex: 1;
  padding: 0 6px;
}

.tb-category-item {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 8px 8px;
  border-radius: 8px;
  color: #333333;
  transition: background 0.15s;
}

.tb-category-item:hover,
.tb-category-item.is-active {
  background: #fff4ec;
}

.tb-category-glyph {
  display: grid;
  flex: 0 0 auto;
  place-items: center;
  width: 28px;
  height: 28px;
  border-radius: 8px;
  background: #fff4ec;
  color: var(--accent);
  font-size: 12px;
  font-weight: 800;
}

.tb-category-item.is-active .tb-category-glyph {
  background: var(--accent);
  color: #ffffff;
}

.tb-category-copy {
  display: flex;
  flex-direction: column;
  min-width: 0;
  line-height: 1.35;
}

.tb-category-copy strong {
  font-size: 12px;
  font-weight: 600;
}

.tb-category-copy small {
  overflow: hidden;
  color: #aaaaaa;
  font-size: 10px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tb-category-arrow {
  margin-left: auto;
  color: #c9c9c9;
  font-size: 17px;
  line-height: 1;
}

.tb-category-foot {
  padding: 10px 14px 12px;
  border-top: 1px solid #f5f5f5;
  background: #fffaf6;
  font-size: 11px;
}

.tb-category-foot a {
  color: #d9692d;
}

.tb-category-foot a:hover {
  color: var(--accent);
}

.tb-hero-center {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-width: 0;
}

.tb-banner {
  position: relative;
  display: flex;
  flex: 1 1 auto;
  min-height: 280px;
  overflow: hidden;
  border-radius: 18px;
  background:
    radial-gradient(circle at 92% 12%, rgba(255, 159, 59, 0.28), transparent 30%),
    linear-gradient(120deg, #fff7ec 0%, #ffe8d2 48%, #ffd5aa 100%);
  color: #4f2f16;
}

.tb-banner::before {
  content: "";
  position: absolute;
  top: -60px;
  right: 30%;
  width: 220px;
  height: 220px;
  border: 1px solid rgba(255, 255, 255, 0.5);
  border-radius: 50%;
}

.tb-banner-copy {
  position: relative;
  z-index: 2;
  display: flex;
  flex: 1 1 58%;
  flex-direction: column;
  align-items: flex-start;
  justify-content: center;
  padding: 28px 0 28px 32px;
  min-width: 0;
}

.tb-banner-kicker {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: #c15a1a;
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.1em;
}

.tb-banner-kicker i {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: currentColor;
}

.tb-banner h1 {
  margin: 12px 0 10px;
  color: #3f2716;
  font-size: clamp(31px, 3.15vw, 44px);
  font-weight: 900;
  line-height: 1.24;
  letter-spacing: -0.02em;
}

.tb-banner h1 em {
  color: var(--accent);
  font-style: normal;
}

.tb-banner p {
  max-width: 390px;
  margin: 0;
  color: #7e6149;
  font-size: 13px;
  line-height: 1.75;
}

.tb-banner-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 14px;
  margin-top: 18px;
}

.tb-banner-primary {
  display: inline-flex;
  align-items: center;
  min-height: 36px;
  padding: 0 19px;
  border-radius: 999px;
  background: linear-gradient(135deg, #ff7a1a, #ff5000);
  box-shadow: 0 10px 18px -10px rgba(255, 80, 0, 0.65);
  color: #ffffff;
  font-size: 13px;
  font-weight: 700;
}

.tb-banner-primary:hover {
  background: linear-gradient(135deg, #ff6b0d, #e74700);
}

.tb-banner-secondary {
  color: #a14b16;
  font-size: 12px;
  font-weight: 600;
}

.tb-banner-secondary:hover {
  color: var(--accent);
}

.tb-banner-trust {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 12px;
  margin-top: 14px;
  color: #a27c5e;
  font-size: 10px;
}

.tb-banner-trust span {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}

.tb-banner-trust span::before {
  content: "✓";
  color: #d86b25;
  font-weight: 700;
}

.tb-banner-art {
  position: relative;
  flex: 0 0 36%;
  min-width: 190px;
}

.tb-banner-orbit {
  position: absolute;
  border: 1px solid rgba(255, 255, 255, 0.65);
  border-radius: 50%;
}

.tb-banner-orbit-a {
  top: 22px;
  right: -38px;
  width: 200px;
  height: 200px;
}

.tb-banner-orbit-b {
  right: 56px;
  bottom: -70px;
  width: 190px;
  height: 190px;
  border-color: rgba(255, 150, 60, 0.22);
  background: rgba(255, 255, 255, 0.18);
}

.tb-banner-dot {
  position: absolute;
  border-radius: 50%;
  background: #ff8a2a;
}

.tb-banner-dot-a {
  top: 30px;
  right: 52px;
  width: 9px;
  height: 9px;
  opacity: 0.7;
}

.tb-banner-dot-b {
  right: 16px;
  bottom: 58px;
  width: 5px;
  height: 5px;
  opacity: 0.5;
}

.tb-banner-product {
  position: absolute;
  top: 50%;
  right: 18px;
  z-index: 2;
  display: flex;
  flex-direction: column;
  width: min(180px, calc(100% - 12px));
  padding: 7px 7px 10px;
  border: 4px solid rgba(255, 255, 255, 0.8);
  border-radius: 20px;
  background: #ffffff;
  box-shadow: 0 20px 30px -18px rgba(117, 66, 22, 0.45);
  transform: translateY(-50%) rotate(3deg);
  transition: transform 0.25s ease, box-shadow 0.25s ease;
}

.tb-banner-product:hover {
  box-shadow: 0 24px 32px -16px rgba(117, 66, 22, 0.5);
  transform: translateY(-52%) rotate(0deg);
}

.tb-banner-product img {
  width: 100%;
  aspect-ratio: 4 / 3;
  border-radius: 13px;
  object-fit: cover;
}

.tb-banner-product-copy {
  display: flex;
  flex-direction: column;
  padding: 7px 4px 0;
  line-height: 1.4;
}

.tb-banner-product-copy small {
  color: #c2865c;
  font-size: 9px;
}

.tb-banner-product-copy strong {
  overflow: hidden;
  color: #3d2b1c;
  font-size: 12px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tb-banner-product-copy em {
  color: var(--accent);
  font-size: 14px;
  font-style: normal;
  font-weight: 800;
}

.tb-banner-placeholder {
  position: absolute;
  top: 50%;
  left: 50%;
  display: grid;
  place-items: center;
  width: 120px;
  height: 120px;
  border: 6px solid rgba(255, 255, 255, 0.7);
  border-radius: 30px;
  background: #ffffff;
  box-shadow: 0 20px 30px -18px rgba(117, 66, 22, 0.45);
  color: var(--accent);
  transform: translate(-50%, -50%) rotate(5deg);
}

.tb-banner-placeholder span {
  font-size: 48px;
  font-weight: 900;
  line-height: 1;
}

.tb-banner-placeholder small {
  color: #c2865c;
  font-size: 10px;
}

.tb-promo-row {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 10px;
}

.tb-promo {
  display: flex;
  align-items: center;
  gap: 9px;
  min-width: 0;
  padding: 12px 11px;
  border: 1px solid rgba(0, 0, 0, 0.035);
  border-radius: 12px;
  transition: transform 0.2s ease, box-shadow 0.2s ease;
}

.tb-promo:hover {
  box-shadow: 0 12px 20px -16px rgba(0, 0, 0, 0.28);
  transform: translateY(-2px);
}

.tb-promo-mark {
  display: grid;
  flex: 0 0 auto;
  place-items: center;
  width: 33px;
  height: 33px;
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.8);
  color: #7d552b;
  font-size: 13px;
  font-weight: 800;
}

.tb-promo-copy {
  display: flex;
  flex-direction: column;
  min-width: 0;
  line-height: 1.45;
}

.tb-promo-copy strong {
  overflow: hidden;
  color: #4c381f;
  font-size: 12px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tb-promo-copy small {
  overflow: hidden;
  color: #95795b;
  font-size: 10px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tb-user-panel {
  display: flex;
  flex-direction: column;
  padding: 16px 15px 13px;
}

.tb-user-head {
  display: flex;
  align-items: center;
  gap: 10px;
}

.tb-user-avatar {
  display: grid;
  flex: 0 0 auto;
  place-items: center;
  width: 44px;
  height: 44px;
  border-radius: 50%;
  background: linear-gradient(135deg, #ffb154, #ff6a1a 68%, #ef4b00);
  box-shadow: 0 6px 12px -7px rgba(255, 80, 0, 0.65);
  color: #ffffff;
  font-size: 17px;
  font-weight: 800;
}

.tb-user-avatar--guest {
  background: linear-gradient(135deg, #ffd5aa, #ffb276);
}

.tb-user-head > div {
  display: flex;
  flex-direction: column;
  min-width: 0;
  line-height: 1.4;
}

.tb-user-head strong {
  overflow: hidden;
  color: #333333;
  font-size: 13px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tb-user-head small {
  overflow: hidden;
  color: #aaaaaa;
  font-size: 10px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tb-user-note {
  margin: 10px 0 0;
  color: #888888;
  font-size: 11px;
  line-height: 1.65;
}

.tb-pref-chip {
  display: inline-flex;
  align-items: center;
  align-self: flex-start;
  gap: 5px;
  margin-top: 10px;
  padding: 4px 8px;
  border-radius: 999px;
  background: #f5f5f5;
  color: #999999;
  font-size: 10px;
}

.tb-pref-chip i {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: currentColor;
}

.tb-pref-chip.is-on {
  background: #f0faf2;
  color: #5daf68;
}

.tb-user-main-btn {
  display: block;
  margin-top: 11px;
  padding: 9px 10px;
  border-radius: 8px;
  background: linear-gradient(135deg, #ff7a1a, #ff5000);
  color: #ffffff;
  font-size: 12px;
  font-weight: 700;
  text-align: center;
}

.tb-user-main-btn:hover {
  background: linear-gradient(135deg, #ff6b0d, #e74700);
}

.tb-user-services {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 4px;
  margin-top: 15px;
  padding-top: 13px;
  border-top: 1px solid #f3f3f3;
}

.tb-user-services a {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  min-width: 0;
  padding: 4px 0;
  text-align: center;
}

.tb-user-services a:hover small {
  color: var(--accent);
}

.tb-service-icon {
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  border-radius: 9px;
  background: #fff5ed;
  color: #e7762f;
  font-size: 12px;
  font-weight: 800;
}

.tb-user-services small {
  color: #888888;
  font-size: 10px;
  line-height: 1.25;
}

.tb-user-tip {
  display: flex;
  align-items: flex-start;
  gap: 7px;
  margin-top: auto;
  padding-top: 12px;
  border-top: 1px dashed #f0f0f0;
}

.tb-user-tip > span {
  display: grid;
  flex: 0 0 auto;
  place-items: center;
  width: 18px;
  height: 18px;
  border-radius: 6px;
  background: #fff0e4;
  color: var(--accent);
  font-size: 10px;
  font-weight: 800;
}

.tb-user-tip p {
  color: #aaaaaa;
  font-size: 10px;
  line-height: 1.6;
}

.tb-mobile-topics {
  display: none;
}

.tb-feed {
  margin-top: 26px;
}

.tb-feed-head {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 18px;
  margin-bottom: 14px;
}

.tb-feed-eyebrow {
  display: block;
  margin-bottom: 3px;
  color: #d28b5d;
  font-size: 9px;
  font-weight: 700;
  letter-spacing: 0.14em;
}

.tb-feed-heading h2 {
  color: #222222;
  font-size: 23px;
  font-weight: 900;
  line-height: 1.25;
  letter-spacing: -0.015em;
}

.tb-feed-heading p {
  margin-top: 4px;
  color: #999999;
  font-size: 12px;
}

.tb-sort-tabs {
  display: inline-flex;
  flex: 0 0 auto;
  align-items: center;
  padding: 3px;
  border: 1px solid #e9e9e9;
  border-radius: 8px;
  background: #ffffff;
}

.tb-sort-tabs button {
  min-height: 29px;
  padding: 0 12px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: #777777;
  font-size: 12px;
}

.tb-sort-tabs button:hover {
  color: var(--accent);
}

.tb-sort-tabs button.is-active {
  background: var(--accent-soft);
  color: var(--accent);
  font-weight: 700;
}

.tb-filter-note {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px 16px;
  margin-bottom: 13px;
  padding: 10px 13px;
  border-radius: 8px;
  background: #fff7f0;
  color: #8d6d56;
  font-size: 12px;
}

.tb-filter-note strong {
  color: var(--accent-strong);
}

.tb-filter-note button {
  margin-left: auto;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--accent-strong);
  font-size: 12px;
  font-weight: 600;
}

.tb-product-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 16px;
}

.product-card {
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border: 1px solid #efefef;
  border-radius: 12px;
  background: #ffffff;
  color: #333333;
  transition: border-color 0.2s ease, box-shadow 0.2s ease, transform 0.2s ease;
}

.product-card:hover {
  border-color: #ffceb2;
  box-shadow: 0 18px 28px -22px rgba(255, 80, 0, 0.5);
  transform: translateY(-3px);
}

.product-cover {
  position: relative;
  aspect-ratio: 1 / 0.84;
  overflow: hidden;
  background: #f6f6f6;
}

.product-cover img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  transition: transform 0.45s ease;
}

.product-card:hover .product-cover img {
  transform: scale(1.035);
}

.product-topic {
  position: absolute;
  top: 9px;
  left: 9px;
  padding: 2px 7px;
  border-radius: 4px;
  background: rgba(255, 255, 255, 0.88);
  color: #6d5a4c;
  font-size: 10px;
  backdrop-filter: blur(4px);
}

.product-copy {
  display: flex;
  flex: 1;
  flex-direction: column;
  padding: 11px 12px 12px;
}

.product-copy h2 {
  display: -webkit-box;
  min-height: 2.85em;
  overflow: hidden;
  color: #333333;
  font-size: 14px;
  font-weight: 600;
  line-height: 1.42;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}

.product-card:hover .product-copy h2 {
  color: var(--accent);
}

.product-desc {
  display: -webkit-box;
  margin: 5px 0 0;
  overflow: hidden;
  color: #999999;
  font-size: 11px;
  line-height: 1.55;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 1;
}

.product-foot {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 8px;
  margin-top: 11px;
}

.product-price {
  display: inline-flex;
  align-items: baseline;
  color: var(--accent);
  line-height: 1;
}

.product-price span {
  margin-right: 1px;
  font-size: 12px;
  font-weight: 700;
}

.product-price strong {
  font-size: 23px;
  font-weight: 900;
  letter-spacing: -0.02em;
}

.product-price small {
  font-size: 12px;
  font-weight: 700;
}

.product-go {
  padding-bottom: 2px;
  color: #b0b0b0;
  font-size: 10px;
  white-space: nowrap;
}

.product-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin-top: 9px;
}

.product-tags span {
  padding: 2px 5px;
  border-radius: 3px;
  background: #fff4ed;
  color: #cc6b2f;
  font-size: 9px;
  line-height: 1.4;
}

.product-tags span:last-child {
  background: #f7f7f7;
  color: #aaaaaa;
}

.tb-product-skeleton {
  padding: 0 0 13px;
  overflow: hidden;
  border: 1px solid #efefef;
  border-radius: 12px;
  background: #ffffff;
}

.tb-skeleton-cover {
  aspect-ratio: 1 / 0.84;
  border-radius: 0;
}

.tb-skeleton-line {
  height: 12px;
  margin: 12px 12px 0;
}

.tb-skeleton-line.short {
  width: 55%;
  margin-top: 8px;
}

.tb-skeleton-price {
  width: 36%;
  height: 20px;
  margin: 14px 12px 0;
}

.tb-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  min-height: 280px;
  padding: 40px 20px;
  border: 1px solid #efefef;
  border-radius: 14px;
  background: #ffffff;
  color: #999999;
  text-align: center;
}

.tb-state-mark {
  display: grid;
  place-items: center;
  width: 54px;
  height: 54px;
  margin-bottom: 12px;
  border-radius: 18px;
  background: #fff1e6;
  color: var(--accent);
  font-size: 25px;
  font-weight: 900;
}

.tb-state strong {
  color: #444444;
  font-size: 16px;
}

.tb-state p {
  margin: 6px 0 15px;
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

@media (max-width: 1180px) {
  .tb-home-stage {
    grid-template-columns: 208px minmax(0, 1fr);
  }

  .tb-user-panel {
    display: none;
  }
}

@media (max-width: 900px) {
  .tb-home-stage {
    display: block;
    padding-top: 14px;
  }

  .tb-category-panel {
    display: none;
  }

  .tb-mobile-topics {
    display: flex;
    gap: 7px;
    margin-top: 14px;
    overflow-x: auto;
    scrollbar-width: none;
  }

  .tb-mobile-topics::-webkit-scrollbar {
    display: none;
  }

  .tb-mobile-topics a {
    flex: 0 0 auto;
    padding: 6px 12px;
    border: 1px solid #e8e8e8;
    border-radius: 999px;
    background: #ffffff;
    color: #666666;
    font-size: 12px;
  }

  .tb-mobile-topics a.is-active {
    border-color: var(--accent);
    background: var(--accent-soft);
    color: var(--accent);
    font-weight: 700;
  }

  .tb-banner {
    min-height: 250px;
  }
}

@media (max-width: 760px) {
  .tb-container {
    width: calc(100% - 28px);
  }

  .tb-promo-row {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .tb-feed-head {
    align-items: flex-start;
    flex-direction: column;
    gap: 10px;
  }

  .tb-product-grid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}

@media (max-width: 600px) {
  .tb-banner-copy {
    padding: 24px 20px 24px;
  }

  .tb-banner-art {
    display: none;
  }

  .tb-banner p {
    max-width: none;
  }

  .tb-banner-trust {
    display: none;
  }

  .tb-feed {
    margin-top: 20px;
  }

  .tb-feed-heading h2 {
    font-size: 21px;
  }

  .tb-product-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px;
  }

  .product-copy {
    padding: 9px 9px 10px;
  }

  .product-copy h2 {
    font-size: 13px;
  }

  .product-desc {
    display: none;
  }

  .product-price strong {
    font-size: 20px;
  }

  .product-go {
    display: none;
  }
}
</style>
