<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { apiGet, apiPost, errorMessage } from '../../../lib/api';
import { formatCents, formatDateTime } from '../../../lib/format';
import { toast } from '../../../lib/toast';

interface AdminProduct {
  productId: string;
  name: string;
  category: string;
  topicId: string;
  topicLabel?: string;
  description: string;
  priceCents: number;
  imageUrl: string;
  status: 'active' | 'inactive';
  syncStatus: 'synced' | 'failed';
  syncError?: string | null;
  syncedAt?: string | null;
  updatedAt?: string;
  ownerUserId: number | null;
  ownerName?: string;
  ownerEmail?: string | null;
  ownerStatus?: string | null;
}

interface ProductCounts {
  total: number;
  active: number;
  inactive: number;
  syncFailed: number;
}

interface Topic {
  id: string;
  label: string;
}

type ProductFilter = 'all' | 'active' | 'inactive' | 'failed';

const products = ref<AdminProduct[]>([]);
const topics = ref<Topic[]>([]);
const counts = ref<ProductCounts>({ total: 0, active: 0, inactive: 0, syncFailed: 0 });
const loading = ref(true);
const error = ref('');
const keyword = ref('');
const topicFilter = ref('all');
const filter = ref<ProductFilter>('all');
const actionBusyId = ref<string | null>(null);

const filterTabs = computed(() => [
  { value: 'all' as const, label: '全部商品', count: counts.value.total },
  { value: 'active' as const, label: '在售', count: counts.value.active },
  { value: 'inactive' as const, label: '已下架', count: counts.value.inactive },
  { value: 'failed' as const, label: '同步失败', count: counts.value.syncFailed },
]);

const filteredProducts = computed(() => {
  const q = keyword.value.trim().toLowerCase();
  return products.value.filter((product) => {
    if (filter.value === 'active' && product.status !== 'active') return false;
    if (filter.value === 'inactive' && product.status !== 'inactive') return false;
    if (filter.value === 'failed' && product.syncStatus !== 'failed') return false;
    if (topicFilter.value !== 'all' && product.topicId !== topicFilter.value) return false;
    if (!q) return true;
    return (
      product.name.toLowerCase().includes(q) ||
      product.productId.toLowerCase().includes(q) ||
      product.category.toLowerCase().includes(q) ||
      (product.ownerName || '').toLowerCase().includes(q) ||
      (product.ownerEmail || '').toLowerCase().includes(q)
    );
  });
});

const hasFilter = computed(() => Boolean(keyword.value || topicFilter.value !== 'all' || filter.value !== 'all'));

async function load(): Promise<void> {
  loading.value = true;
  error.value = '';
  try {
    const result = await apiGet<{ products: AdminProduct[]; topics: Topic[]; counts: ProductCounts }>(
      'taobaobao',
      '/api/admin/products',
    );
    products.value = result.products;
    topics.value = result.topics;
    counts.value = result.counts;
  } catch (err) {
    error.value = errorMessage(err);
  } finally {
    loading.value = false;
  }
}

onMounted(load);

function clearFilters(): void {
  keyword.value = '';
  topicFilter.value = 'all';
  filter.value = 'all';
}

async function changeStatus(product: AdminProduct): Promise<void> {
  if (actionBusyId.value) return;
  actionBusyId.value = product.productId;
  const next = product.status === 'active' ? 'inactive' : 'active';
  try {
    const result = await apiPost<{ synced: boolean; error?: string }>(
      'taobaobao',
      `/api/admin/products/${encodeURIComponent(product.productId)}/status`,
      { status: next },
    );
    if (result.synced) {
      toast(`已将「${product.name}」${next === 'active' ? '恢复上架' : '下架'}并同步到广告平台`, 'success');
    } else {
      toast(`商品已在本地${next === 'active' ? '上架' : '下架'}，但同步广告平台失败：${result.error || '请稍后重试'}`, 'error');
    }
    await load();
  } catch (err) {
    toast(errorMessage(err), 'error');
  } finally {
    actionBusyId.value = null;
  }
}

async function retrySync(product: AdminProduct): Promise<void> {
  if (actionBusyId.value) return;
  actionBusyId.value = product.productId;
  try {
    const result = await apiPost<{ synced: boolean; error?: string }>(
      'taobaobao',
      `/api/admin/products/${encodeURIComponent(product.productId)}/sync`,
      {},
    );
    if (result.synced) toast(`「${product.name}」已重新同步到广告平台`, 'success');
    else toast(`同步仍失败：${result.error || '请稍后重试'}`, 'error');
    await load();
  } catch (err) {
    toast(errorMessage(err), 'error');
  } finally {
    actionBusyId.value = null;
  }
}

function topicName(product: AdminProduct): string {
  return product.topicLabel || topics.value.find((topic) => topic.id === product.topicId)?.label || product.topicId;
}
</script>

<template>
  <div class="admin-page products-page">
    <header class="ap-head">
      <div>
        <div class="page-head-eyebrow">CATALOGUE · 平台商品治理</div>
        <h2>商家经营商品，管理员守住平台边界。</h2>
        <p>商品由电商商家创建并维护。管理员可以查看全部商品、做平台侧上下架，并在商品同步失败时重试同步；管理员不代替商家新增商品。</p>
      </div>
      <div class="page-head-actions">
        <button type="button" class="btn" :disabled="loading" @click="load">
          {{ loading ? '刷新中…' : '刷新数据' }}
        </button>
        <RouterLink to="/admin/users" class="btn">管理商家账号 →</RouterLink>
      </div>
    </header>

    <div v-if="error" class="inline-error ap-error">
      {{ error }}
      <button type="button" class="ap-text-btn" @click="load">重试</button>
    </div>

    <section class="ap-filter-row" aria-label="商品筛选">
      <div class="ap-filter-tabs">
        <button
          v-for="tab in filterTabs"
          :key="tab.value"
          type="button"
          class="ap-filter-tab"
          :class="{ 'is-active': filter === tab.value, 'is-alert': tab.value === 'failed' && tab.count > 0 }"
          @click="filter = tab.value"
        >
          {{ tab.label }} <strong>{{ tab.count }}</strong>
        </button>
      </div>
      <div class="ap-toolbar">
        <label class="ap-search">
          <span class="sr-only">搜索商品</span>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="10.5" cy="10.5" r="6.5" />
            <path d="m16 16 5 5" />
          </svg>
          <input v-model="keyword" type="search" placeholder="搜索商品、分类、商家或商品编号" />
        </label>
        <select v-model="topicFilter" class="select ap-topic-select" aria-label="按主题筛选">
          <option value="all">全部主题</option>
          <option v-for="topic in topics" :key="topic.id" :value="topic.id">{{ topic.label }}</option>
        </select>
        <button v-if="hasFilter" type="button" class="ap-clear-filter" @click="clearFilters">清除筛选</button>
      </div>
    </section>

    <div v-if="loading && !products.length" class="surface-card ap-loading">
      <span class="spinner" /> 正在读取商品与商家归属…
    </div>

    <section v-else-if="!filteredProducts.length" class="surface-card ap-empty">
      <strong>没有符合条件的商品</strong>
      <p>换一个关键词或筛选条件，或者让商家在商家后台新建商品。</p>
      <button type="button" class="btn btn-sm" @click="clearFilters">查看全部商品</button>
    </section>

    <section v-else class="surface-card ap-table-card">
      <div class="ap-list-meta">
        <span>显示 {{ filteredProducts.length }} / {{ products.length }} 件商品</span>
        <span>共 {{ counts.active }} 件在售 · {{ counts.inactive }} 件已下架</span>
      </div>
      <div class="table-wrap">
        <table class="data-table ap-table">
          <thead>
            <tr>
              <th>商品</th>
              <th>归属商家</th>
              <th>价格</th>
              <th>状态</th>
              <th>广告平台同步</th>
              <th>最近更新</th>
              <th class="ap-actions-head">管理员操作</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="product in filteredProducts" :key="product.productId">
              <td>
                <div class="ap-product-cell">
                  <span class="ap-thumb">
                    <img v-if="product.imageUrl" :src="product.imageUrl" :alt="product.name" loading="lazy" />
                    <span v-else aria-hidden="true">品</span>
                  </span>
                  <span class="ap-product-copy">
                    <strong>{{ product.name }}</strong>
                    <small>{{ product.productId }} · {{ product.category || '未分类' }} · {{ topicName(product) }}</small>
                  </span>
                </div>
              </td>
              <td>
                <div class="ap-owner">
                  <span class="ap-owner-avatar">{{ (product.ownerName || '未').slice(0, 1) }}</span>
                  <span>
                    <strong>{{ product.ownerName || '未分配商家' }}</strong>
                    <small>{{ product.ownerEmail || '无商家归属' }}</small>
                  </span>
                </div>
              </td>
              <td class="ap-price">{{ formatCents(product.priceCents) }}</td>
              <td>
                <span class="ap-status-pill" :class="product.status === 'active' ? 'is-on' : 'is-off'">
                  <i />{{ product.status === 'active' ? '在售' : '已下架' }}
                </span>
              </td>
              <td>
                <span v-if="product.syncStatus === 'synced'" class="ap-sync is-ok">已同步</span>
                <span v-else class="ap-sync is-failed" :title="product.syncError || '同步失败'">同步失败</span>
                <small v-if="product.syncStatus === 'failed' && product.syncError" class="ap-sync-error">
                  {{ product.syncError }}
                </small>
              </td>
              <td class="ap-updated">{{ formatDateTime(product.updatedAt) }}</td>
              <td>
                <div class="ap-actions">
                  <button
                    v-if="product.syncStatus === 'failed'"
                    type="button"
                    class="ap-action is-sync"
                    :disabled="actionBusyId === product.productId"
                    @click="retrySync(product)"
                  >
                    {{ actionBusyId === product.productId ? '处理中…' : '重试同步' }}
                  </button>
                  <button
                    type="button"
                    class="ap-action"
                    :class="product.status === 'active' ? 'is-danger' : 'is-enable'"
                    :disabled="actionBusyId === product.productId"
                    @click="changeStatus(product)"
                  >
                    {{
                      actionBusyId === product.productId
                        ? '处理中…'
                        : product.status === 'active'
                          ? '平台下架'
                          : '恢复上架'
                    }}
                  </button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <p class="ap-footnote">
      商品上下架会通过淘宝宝 BFF 同步到知投广告平台的商品快照。广告计划的审核、投放与计费仍由知投广告平台独立管理。
    </p>
  </div>
</template>

<style scoped>
.products-page {
  --ap-border: #e9e1d8;
  --ap-muted: #8b8076;
  --ap-ink: #2d221b;
}

.ap-head {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 28px;
}

.ap-head h2 {
  margin: 6px 0 0;
  font-size: clamp(24px, 2.4vw, 32px);
  font-weight: 750;
  line-height: 1.15;
  letter-spacing: -0.04em;
}

.ap-head p {
  max-width: 760px;
  margin-top: 8px;
  color: var(--ap-muted);
  font-size: 12.5px;
  line-height: 1.75;
}

.ap-error {
  display: flex;
  justify-content: space-between;
  gap: 16px;
}

.ap-text-btn {
  border: 0;
  background: transparent;
  color: inherit;
  font-size: 12px;
  font-weight: 650;
  text-decoration: underline;
}

.ap-filter-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 15px;
  padding: 13px 17px;
  border: 1px solid var(--ap-border);
  border-radius: 17px;
  background: #fffdfa;
}

.ap-filter-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.ap-filter-tab {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 7px 12px;
  border: 1px solid transparent;
  border-radius: 99px;
  background: transparent;
  color: #806f61;
  font-size: 12px;
  transition: background 0.2s, border-color 0.2s, color 0.2s;
}

.ap-filter-tab strong {
  padding: 0 5px;
  border-radius: 99px;
  background: #f3ece4;
  color: #8d7a6b;
  font-size: 10px;
  font-weight: 700;
  line-height: 17px;
}

.ap-filter-tab.is-active {
  border-color: #f4c8a8;
  background: #fff2e6;
  color: #9e4510;
  font-weight: 650;
}

.ap-filter-tab.is-active strong {
  background: #ffdec4;
  color: #9d4312;
}

.ap-filter-tab.is-alert strong {
  background: #ffe2dd;
  color: #c3453d;
}

.ap-toolbar {
  display: flex;
  flex: 1;
  align-items: center;
  justify-content: flex-end;
  gap: 9px;
  min-width: 270px;
}

.ap-search {
  position: relative;
  flex: 1;
  max-width: 320px;
}

.ap-search svg {
  position: absolute;
  top: 50%;
  left: 12px;
  width: 15px;
  height: 15px;
  fill: none;
  stroke: #a99b8e;
  stroke-width: 1.8;
  stroke-linecap: round;
  transform: translateY(-50%);
}

.ap-search input {
  width: 100%;
  height: 37px;
  padding: 0 12px 0 35px;
  border: 1px solid #e4d8cc;
  border-radius: 10px;
  background: #fff;
  color: var(--ap-ink);
  font-size: 12px;
  outline: none;
}

.ap-search input:focus {
  border-color: #ffae7a;
  box-shadow: 0 0 0 3px rgba(255, 80, 0, 0.08);
}

.ap-topic-select {
  width: 105px;
  height: 37px;
  padding: 0 8px;
  border-radius: 10px;
  font-size: 12px;
}

.ap-clear-filter {
  border: 0;
  background: transparent;
  color: #b06934;
  font-size: 11.5px;
  text-decoration: underline;
  white-space: nowrap;
}

.ap-loading {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 28px;
  color: var(--ap-muted);
  font-size: 12px;
}

.ap-empty {
  display: flex;
  align-items: center;
  flex-direction: column;
  gap: 7px;
  padding: 52px 20px;
  color: var(--ap-muted);
  text-align: center;
  font-size: 12px;
}

.ap-empty strong {
  color: var(--ap-ink);
  font-size: 15px;
}

.ap-empty p {
  margin-bottom: 8px;
}

.ap-table-card {
  border-color: var(--ap-border);
  overflow: hidden;
  box-shadow: 0 24px 70px -58px rgba(72, 43, 20, 0.5);
}

.ap-list-meta {
  display: flex;
  justify-content: space-between;
  gap: 15px;
  padding: 15px 20px;
  border-bottom: 1px solid var(--ap-border);
  color: var(--ap-muted);
  font-size: 11px;
}

.ap-table th:first-child,
.ap-table td:first-child {
  padding-left: 20px;
}

.ap-table th:last-child,
.ap-table td:last-child {
  padding-right: 20px;
}

.ap-product-cell {
  display: flex;
  align-items: center;
  gap: 11px;
  min-width: 260px;
}

.ap-thumb {
  display: grid;
  flex: 0 0 auto;
  place-items: center;
  width: 46px;
  height: 46px;
  overflow: hidden;
  border-radius: 11px;
  background: #f5eee6;
  color: #b19c8a;
  font-size: 16px;
}

.ap-thumb img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.ap-product-copy {
  display: flex;
  min-width: 0;
  flex-direction: column;
  line-height: 1.5;
}

.ap-product-copy strong {
  color: #302218;
  font-size: 12.5px;
  font-weight: 700;
}

.ap-product-copy small {
  color: #998b80;
  font-size: 10.5px;
  overflow-wrap: anywhere;
}

.ap-owner {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 150px;
}

.ap-owner-avatar {
  display: grid;
  flex: 0 0 auto;
  place-items: center;
  width: 28px;
  height: 28px;
  border-radius: 9px;
  background: #ffefe1;
  color: #9c4a15;
  font-size: 11px;
  font-weight: 700;
}

.ap-owner strong {
  display: block;
  color: #534235;
  font-size: 11.5px;
  font-weight: 650;
}

.ap-owner small {
  display: block;
  color: #a09387;
  font-size: 10px;
  overflow-wrap: anywhere;
}

.ap-price {
  color: #4c3929;
  font-size: 12px;
  font-weight: 650;
  white-space: nowrap;
}

.ap-status-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 11.5px;
  white-space: nowrap;
}

.ap-status-pill i {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #aaa096;
}

.ap-status-pill.is-on i {
  background: #2c986a;
  box-shadow: 0 0 0 3px rgba(44, 152, 106, 0.12);
}

.ap-status-pill.is-off {
  color: #a0795d;
}

.ap-sync {
  display: inline-block;
  padding: 3px 8px;
  border-radius: 99px;
  font-size: 10px;
  font-weight: 650;
  white-space: nowrap;
}

.ap-sync.is-ok {
  background: #eaf6ef;
  color: #247b58;
}

.ap-sync.is-failed {
  background: #ffebe7;
  color: #bb3f36;
}

.ap-sync-error {
  display: block;
  max-width: 160px;
  margin-top: 4px;
  overflow: hidden;
  color: #bb6b5a;
  font-size: 10px;
  line-height: 1.4;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ap-updated {
  color: #9d9084;
  font-size: 10.5px;
  white-space: nowrap;
}

.ap-actions-head {
  text-align: right !important;
}

.ap-actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: 4px;
  min-width: 118px;
}

.ap-action {
  padding: 5px 8px;
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: #80634e;
  font-size: 11px;
  white-space: nowrap;
  transition: background 0.2s, color 0.2s;
}

.ap-action:hover {
  background: #f8eee4;
  color: #b54c15;
}

.ap-action.is-danger:hover {
  background: #fff0ed;
  color: #c3493e;
}

.ap-action.is-enable,
.ap-action.is-sync {
  color: #2c825e;
  font-weight: 650;
}

.ap-action:disabled {
  opacity: 0.5;
}

.ap-footnote {
  color: #a0958b;
  font-size: 11px;
  line-height: 1.7;
}

@media (max-width: 1040px) {
  .ap-filter-row {
    align-items: flex-start;
    flex-direction: column;
  }

  .ap-toolbar {
    width: 100%;
    justify-content: flex-start;
    min-width: 0;
  }

  .ap-search {
    max-width: none;
  }
}

@media (max-width: 720px) {
  .ap-head {
    align-items: flex-start;
    flex-direction: column;
    gap: 14px;
  }

  .ap-toolbar {
    flex-wrap: wrap;
  }
}
</style>
