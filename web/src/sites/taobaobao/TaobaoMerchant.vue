<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue';
import { apiGet, apiPost, apiPut, errorMessage } from '../../lib/api';
import { authStore } from '../../lib/auth';
import { addDays, formatCents, formatDateTime, todayBeijing } from '../../lib/format';
import { TOPIC_LABELS } from '../../lib/siteConfig';
import { toast } from '../../lib/toast';
import type { ProductInfo, SlotInfo } from '../../types';

interface CampaignItem {
  id: number;
  platformCampaignId?: number | null;
  name: string;
  productId: string;
  productName: string;
  reviewStatus: string;
  reviewStatusLabel?: string;
  effectiveStatus: string;
  effectiveStatusLabel: string;
  totalBudgetCents: number;
  spentCents: number;
  reservedCents: number;
  remainingCents: number;
  frequencyPerDay: number;
  priority: number;
  startAt: string;
  endAt: string;
  rejectionNote?: string | null;
  pushError?: string | null;
  platformUpdatedAt?: string | null;
  reviewRevision?: number;
  syncState?: string;
  creatives?: { slotId: string; title: string; body: string; ctaText: string; imageUrl: string }[];
}

const session = computed(() => authStore.contexts.taobaobao.session);
const user = computed(() => session.value?.user || null);
const isMerchant = computed(() => user.value?.role === 'merchant');

const loading = ref(false);
const error = ref('');
const tab = ref<'products' | 'campaigns'>('products');
const products = ref<ProductInfo[]>([]);
const campaigns = ref<CampaignItem[]>([]);
const topics = ref<{ id: string; label: string }[]>([]);
const slots = ref<SlotInfo[]>([]);
const pricing = ref<Record<string, number>>({});

const productFormOpen = ref(false);
const editingProductId = ref('');
const productBusy = ref(false);
const productForm = reactive({
  name: '',
  category: '',
  topicId: 'tech',
  description: '',
  priceYuan: '',
  imageUrl: '',
  status: 'active',
});

const promo = reactive({
  productId: '',
  productName: '',
  productImage: '',
  name: '',
  startAt: todayBeijing(),
  endAt: addDays(todayBeijing(), 7),
  budgetYuan: '300',
  frequencyPerDay: 3,
  priority: 0.5,
  slots: [] as string[],
  creativeTitle: '',
  creativeBody: '',
  ctaText: '去淘宝宝看看',
  imageUrl: '',
});
const promoBusy = ref(false);

const productStatuses = computed(() => ({
  active: products.value.filter((p) => p.status === 'active').length,
  failed: products.value.filter((p) => p.syncStatus === 'failed').length,
  pending: campaigns.value.filter((c) => c.reviewStatus === 'PENDING_REVIEW').length,
  approved: campaigns.value.filter((c) => c.reviewStatus === 'APPROVED').length,
}));

async function loadProducts(): Promise<void> {
  const response = await apiGet<{ products: ProductInfo[]; topics: { id: string; label: string }[] }>('taobaobao', '/api/merchant/products');
  products.value = response.products;
  topics.value = response.topics;
}

async function loadCampaigns(): Promise<void> {
  const response = await apiGet<{ items: CampaignItem[] }>('taobaobao', '/api/merchant/campaigns');
  campaigns.value = response.items;
}

async function loadOptions(): Promise<void> {
  const response = await apiGet<{ slots: SlotInfo[]; pricing: Record<string, number>; topics: { id: string; label: string }[] }>('taobaobao', '/api/merchant/options');
  slots.value = response.slots;
  pricing.value = response.pricing;
  if (response.topics?.length) topics.value = response.topics;
}

async function loadAll(): Promise<void> {
  if (!isMerchant.value) return;
  loading.value = true;
  error.value = '';
  try {
    await Promise.all([loadProducts(), loadOptions(), loadCampaigns()]);
  } catch (err) {
    error.value = errorMessage(err);
  } finally {
    loading.value = false;
  }
}

watch(isMerchant, (value) => { if (value) void loadAll(); else { products.value = []; campaigns.value = []; } }, { immediate: true });

function openProductForm(product?: ProductInfo): void {
  editingProductId.value = product?.productId || '';
  productForm.name = product?.name || '';
  productForm.category = product?.category || '';
  productForm.topicId = product?.topicId || topics.value[0]?.id || 'tech';
  productForm.description = product?.description || '';
  productForm.priceYuan = product ? (product.priceCents / 100).toFixed(2) : '';
  productForm.imageUrl = product?.imageUrl || '';
  productForm.status = product?.status || 'active';
  productFormOpen.value = true;
}

function closeProductForm(): void {
  if (productBusy.value) return;
  productFormOpen.value = false;
}

async function saveProduct(): Promise<void> {
  if (productBusy.value) return;
  const yuan = Number(productForm.priceYuan);
  if (!productForm.name.trim()) { toast('请填写商品名称', 'error'); return; }
  if (!Number.isFinite(yuan) || yuan < 0) { toast('请填写正确的商品价格（元）', 'error'); return; }
  productBusy.value = true;
  try {
    const body = {
      name: productForm.name.trim(),
      category: productForm.category.trim(),
      topicId: productForm.topicId,
      description: productForm.description.trim(),
      priceCents: Math.round(yuan * 100),
      imageUrl: productForm.imageUrl.trim(),
      status: productForm.status,
    };
    const result = editingProductId.value
      ? await apiPut<{ product: ProductInfo; synced: boolean; error?: string }>('taobaobao', `/api/merchant/products/${encodeURIComponent(editingProductId.value)}`, body)
      : await apiPost<{ product: ProductInfo; synced: boolean; error?: string }>('taobaobao', '/api/merchant/products', body);
    if (result.synced) toast('商品已保存并同步到广告平台', 'success');
    else toast(`商品已保存到本地，但暂未同步到广告平台：${result.error || '可在列表中重试'}`, 'error');
    productFormOpen.value = false;
    await loadProducts();
  } catch (err) {
    toast(errorMessage(err), 'error');
  } finally {
    productBusy.value = false;
  }
}

async function toggleProductStatus(product: ProductInfo): Promise<void> {
  try {
    const next = product.status === 'active' ? 'inactive' : 'active';
    const result = await apiPost<{ synced: boolean; error?: string }>('taobaobao', `/api/merchant/products/${encodeURIComponent(product.productId)}/status`, { status: next });
    toast(result.synced ? `商品已${next === 'active' ? '上架' : '下架'}并同步` : `商品已在本地${next === 'active' ? '上架' : '下架'}，但同步失败：${result.error || ''}`, result.synced ? 'success' : 'error');
    await loadProducts();
  } catch (err) {
    toast(errorMessage(err), 'error');
  }
}

async function retrySync(product: ProductInfo): Promise<void> {
  try {
    const result = await apiPost<{ synced: boolean; error?: string }>('taobaobao', `/api/merchant/products/${encodeURIComponent(product.productId)}/sync`, {});
    toast(result.synced ? '商品快照已重新同步' : `同步仍失败：${result.error || '请稍后重试'}`, result.synced ? 'success' : 'error');
    await loadProducts();
  } catch (err) {
    toast(errorMessage(err), 'error');
  }
}

function openPromo(product: ProductInfo): void {
  promo.productId = product.productId;
  promo.productName = product.name;
  promo.productImage = product.imageUrl;
  promo.name = `${product.name} · 商品推广`;
  promo.startAt = todayBeijing();
  promo.endAt = addDays(todayBeijing(), 7);
  promo.budgetYuan = '300';
  promo.frequencyPerDay = 3;
  promo.priority = 0.5;
  promo.slots = slots.value.map((slot) => slot.id);
  promo.creativeTitle = product.name;
  promo.creativeBody = product.description.slice(0, 110);
  promo.ctaText = '去淘宝宝看看';
  promo.imageUrl = product.imageUrl;
  tab.value = 'campaigns';
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

async function submitPromo(submitAfter: boolean): Promise<void> {
  if (promoBusy.value) return;
  const yuan = Number(promo.budgetYuan);
  if (!promo.productId) { toast('请选择要推广的商品', 'error'); return; }
  if (!promo.slots.length) { toast('至少选择一个广告位', 'error'); return; }
  if (!Number.isFinite(yuan) || yuan <= 0) { toast('请填写正确的总预算（元）', 'error'); return; }
  if (promo.endAt <= promo.startAt) { toast('结束日期必须晚于开始日期', 'error'); return; }
  promoBusy.value = true;
  try {
    const body = {
      name: promo.name.trim(),
      productId: promo.productId,
      startAt: promo.startAt,
      endAt: promo.endAt,
      totalBudgetCents: Math.round(yuan * 100),
      frequencyPerDay: Number(promo.frequencyPerDay),
      priority: Number(promo.priority),
      creatives: promo.slots.map((slotId) => ({
        slotId,
        title: promo.creativeTitle.trim(),
        body: promo.creativeBody.trim(),
        ctaText: promo.ctaText.trim(),
        imageUrl: promo.imageUrl.trim(),
      })),
    };
    const created = await apiPost<CampaignItem>('taobaobao', '/api/merchant/campaigns', body);
    let submitted = false;
    if (submitAfter) {
      try {
        await apiPost('taobaobao', `/api/merchant/campaigns/${created.id}/submit`, {});
        submitted = true;
        toast('广告已由淘宝宝统一推送至知投广告平台，等待平台审核', 'success');
      } catch (err) {
        toast(`广告已保存在淘宝宝，但推送平台失败：${errorMessage(err)}。请在“我的广告”中重试推送。`, 'error');
      }
    } else {
      toast('广告草稿已保存在淘宝宝电商系统', 'success');
    }
    promo.productId = '';
    await loadCampaigns();
    if (submitAfter && !submitted) tab.value = 'campaigns';
  } catch (err) {
    toast(errorMessage(err), 'error');
  } finally {
    promoBusy.value = false;
  }
}

async function submitCampaign(campaign: CampaignItem): Promise<void> {
  try {
    await apiPost('taobaobao', `/api/merchant/campaigns/${campaign.id}/submit`, {});
    toast(campaign.reviewStatus === 'PUSH_FAILED'
      ? '淘宝宝电商系统已重新推送，等待知投广告平台审核'
      : '淘宝宝电商系统已统一推送，等待知投广告平台审核', 'success');
    await loadCampaigns();
  } catch (err) {
    toast(errorMessage(err), 'error');
  }
}

function statusLabel(campaign: CampaignItem): string {
  return campaign.effectiveStatusLabel || campaign.reviewStatusLabel || campaign.effectiveStatus;
}
</script>

<template>
  <div class="site-container merchant-page">
    <template v-if="!isMerchant">
      <section class="merchant-gate">
        <div class="gate-eyebrow">淘宝宝 · 商家后台</div>
        <h1>电商商家登录</h1>
        <p>电商商家只需登录淘宝宝本地账号，即可管理商品并在淘宝宝创建广告。广告由淘宝宝电商系统统一推送知投广告平台审核，商家无需注册或登录广告平台。</p>
        <div class="gate-account">
          <span>演示商家</span>
          <strong>merchant@taobaobao.test</strong>
          <span>密码 demo123</span>
        </div>
        <RouterLink :to="{ path: '/login', query: { redirect: '/merchant' } }" class="btn btn-primary">去登录商家账号 →</RouterLink>
        <p v-if="user" class="gate-note">当前登录的是 {{ user.displayName }}（{{ user.roleLabel }}），请退出后使用商家账号登录。</p>
      </section>
    </template>

    <template v-else>
      <header class="merchant-head">
        <div>
          <div class="merchant-eyebrow">淘宝宝 · 本地商家后台</div>
          <h1>商品与推广</h1>
          <p>{{ user?.displayName }} · 广告草稿保存在淘宝宝，提交后由淘宝宝电商系统统一推送知投广告平台审核，审核结果自动回传。</p>
        </div>
        <div class="merchant-stats">
          <div><span>在售商品</span><strong>{{ productStatuses.active }}</strong></div>
          <div><span>待审核计划</span><strong>{{ productStatuses.pending }}</strong></div>
          <div><span>已通过计划</span><strong>{{ productStatuses.approved }}</strong></div>
        </div>
      </header>

      <div class="merchant-tabs">
        <button type="button" :class="{ 'is-active': tab === 'products' }" @click="tab = 'products'">商品管理</button>
        <button type="button" :class="{ 'is-active': tab === 'campaigns' }" @click="tab = 'campaigns'">我的广告</button>
        <button type="button" class="refresh-btn" :disabled="loading" @click="loadAll">{{ loading ? '刷新中…' : '刷新数据' }}</button>
      </div>
      <div v-if="error" class="merchant-error">{{ error }}</div>

      <template v-if="tab === 'products'">
        <div class="panel-head">
          <h2>商品列表</h2>
          <button type="button" class="btn btn-primary" @click="openProductForm()">＋ 新增商品</button>
        </div>
        <div v-if="productFormOpen" class="form-card">
          <h3>{{ editingProductId ? '编辑商品' : '新增商品' }}</h3>
          <div class="form-grid">
            <label>商品名称<input v-model="productForm.name" maxlength="120" /></label>
            <label>分类<input v-model="productForm.category" maxlength="60" placeholder="例如：数码配件" /></label>
            <label>主题
              <select v-model="productForm.topicId">
                <option v-for="topic in topics" :key="topic.id" :value="topic.id">{{ topic.label }}</option>
              </select>
            </label>
            <label>价格（元）<input v-model="productForm.priceYuan" inputmode="decimal" placeholder="例如 199.00" /></label>
            <label>主图 URL<input v-model="productForm.imageUrl" placeholder="/media/products/ 或 https://…" /></label>
            <label>状态
              <select v-model="productForm.status">
                <option value="active">上架</option>
                <option value="inactive">下架</option>
              </select>
            </label>
            <label class="span-2">商品简介<textarea v-model="productForm.description" rows="3" maxlength="600" /></label>
          </div>
          <div class="form-actions">
            <button type="button" class="btn btn-primary" :disabled="productBusy" @click="saveProduct">{{ productBusy ? '保存中…' : '保存并同步' }}</button>
            <button type="button" class="btn" :disabled="productBusy" @click="closeProductForm">取消</button>
          </div>
        </div>

        <div class="product-list">
          <article v-for="product in products" :key="product.productId" class="manage-card">
            <img :src="product.imageUrl" :alt="product.name" />
            <div class="manage-copy">
              <div class="manage-title">
                <h3>{{ product.name }}</h3>
                <span class="badge" :class="product.status === 'active' ? 'is-ok' : 'is-off'">{{ product.status === 'active' ? '在售' : '已下架' }}</span>
                <span class="badge" :class="product.syncStatus === 'synced' ? 'is-ok' : 'is-warn'">{{ product.syncStatus === 'synced' ? '已同步' : '未同步' }}</span>
              </div>
              <div class="manage-meta">{{ product.category || '未分类' }} · {{ product.topicLabel || TOPIC_LABELS[product.topicId] }} · {{ formatCents(product.priceCents) }} · {{ product.productId }}</div>
              <p>{{ product.description }}</p>
              <div v-if="product.syncStatus === 'failed'" class="sync-error">同步失败：{{ product.syncError || '广告平台暂不可用' }}</div>
              <div class="manage-actions">
                <button type="button" class="btn btn-sm" @click="openProductForm(product)">编辑</button>
                <button type="button" class="btn btn-sm" @click="toggleProductStatus(product)">{{ product.status === 'active' ? '下架' : '上架' }}</button>
                <button type="button" class="btn btn-sm" :disabled="product.syncStatus === 'synced'" @click="retrySync(product)">重试同步</button>
                <button type="button" class="btn btn-sm btn-primary" :disabled="product.status !== 'active' || product.syncStatus !== 'synced'" @click="openPromo(product)">推广此商品</button>
              </div>
            </div>
          </article>
          <div v-if="!products.length && !loading" class="empty-card">还没有商品，点击“新增商品”开始吧。</div>
        </div>
      </template>

      <template v-else>
        <div class="submission-flow">
          <strong>唯一送审入口</strong>
          <span>电商商家在淘宝宝创建</span>
          <i>→</i>
          <span>淘宝宝校验并统一推送</span>
          <i>→</i>
          <span>知投广告平台审核</span>
          <i>→</i>
          <span>审核结果回传淘宝宝</span>
        </div>
        <div v-if="promo.productId" class="form-card promo-form">
          <div class="promo-head">
            <h3>推广商品：{{ promo.productName }}</h3>
            <button type="button" class="btn btn-sm" :disabled="promoBusy" @click="promo.productId = ''">关闭</button>
          </div>
          <div class="form-grid">
            <label>计划名称<input v-model="promo.name" maxlength="80" /></label>
            <label>广告标题<input v-model="promo.creativeTitle" maxlength="80" /></label>
            <label>开始日期<input v-model="promo.startAt" type="date" /></label>
            <label>结束日期<input v-model="promo.endAt" type="date" /></label>
            <label>总预算（元）<input v-model="promo.budgetYuan" inputmode="decimal" /></label>
            <label>每日频次上限<input v-model.number="promo.frequencyPerDay" type="number" min="1" max="50" /></label>
            <label>平台优先级（0–1）<input v-model.number="promo.priority" type="number" min="0" max="1" step="0.05" /></label>
            <label>按钮文案<input v-model="promo.ctaText" maxlength="20" /></label>
            <label class="span-2">广告正文<textarea v-model="promo.creativeBody" rows="2" maxlength="300" /></label>
            <label class="span-2">素材图片 URL<input v-model="promo.imageUrl" /></label>
          </div>
          <div class="slot-picker">
            <span>投放广告位（每个选中广告位生成一份素材）</span>
            <label v-for="slot in slots" :key="slot.id" class="slot-check">
              <input v-model="promo.slots" type="checkbox" :value="slot.id" />
              <span>{{ slot.memberName || slot.siteId }} · {{ slot.name }}</span>
            </label>
          </div>
          <p class="form-note">广告会先保存在淘宝宝本地；点击“创建并提交审核”后，由淘宝宝电商系统以广告平台会员身份统一推送知投审核，审核结果回传后更新这里的状态。预算预占规则：每次决策先预占一次曝光价 + 一次点击价（{{ formatCents((pricing.impressionPriceCents || 2) + (pricing.clickPriceCents || 20)) }}），有效曝光与首次有效点击分别计费。广告主题由绑定商品自动推导，落地页固定为该商品的淘宝宝详情页。</p>
          <div class="form-actions">
            <button type="button" class="btn btn-primary" :disabled="promoBusy" @click="submitPromo(true)">{{ promoBusy ? '提交中…' : '创建并提交审核' }}</button>
            <button type="button" class="btn" :disabled="promoBusy" @click="submitPromo(false)">仅保存草稿</button>
          </div>
        </div>

        <div class="panel-head"><h2>我的商品广告</h2></div>
        <div v-if="!campaigns.length && !loading" class="empty-card">还没有广告计划。到“商品管理”里选一件已同步的在售商品，点击“推广此商品”，即可在淘宝宝创建并统一送审。</div>
        <div class="campaign-list">
          <article v-for="campaign in campaigns" :key="campaign.id" class="campaign-card">
            <div class="campaign-main">
              <div class="campaign-title">
                <h3>{{ campaign.name }}</h3>
                <span class="badge" :class="`status-${campaign.effectiveStatus}`">{{ statusLabel(campaign) }}</span>
              </div>
              <div class="manage-meta">商品 {{ campaign.productName }}（{{ campaign.productId }}） · 素材 {{ campaign.creatives?.length || 0 }} 个 · 频次 {{ campaign.frequencyPerDay }}/日 · 优先级 {{ campaign.priority }}</div>
              <div class="platform-link-note">
                <template v-if="campaign.platformCampaignId">已由淘宝宝推送至知投广告平台 · 平台计划 #{{ campaign.platformCampaignId }}</template>
                <template v-else>尚未推送至广告平台，仅在淘宝宝电商系统保存</template>
              </div>
              <div class="campaign-money">
                <span>预算 {{ formatCents(campaign.totalBudgetCents) }}</span>
                <span>已花费 {{ formatCents(campaign.spentCents) }}</span>
                <span>预占 {{ formatCents(campaign.reservedCents) }}</span>
                <span>剩余 {{ formatCents(campaign.remainingCents) }}</span>
              </div>
              <div v-if="campaign.rejectionNote" class="reject-note">驳回原因：{{ campaign.rejectionNote }}</div>
              <div v-if="campaign.pushError" class="reject-note">电商系统推送失败：{{ campaign.pushError }}。广告尚未确认进入平台审核，可重试推送。</div>
              <div class="manage-meta">投放期 {{ formatDateTime(campaign.startAt) }} 至 {{ formatDateTime(campaign.endAt) }}</div>
            </div>
            <div class="campaign-actions">
              <button v-if="['DRAFT','REJECTED','PUSH_FAILED'].includes(campaign.reviewStatus)" type="button" class="btn btn-sm btn-primary" @click="submitCampaign(campaign)">{{ campaign.reviewStatus === 'PUSH_FAILED' ? '重试推送审核' : '提交平台审核' }}</button>
              <span class="submit-channel">送审通道：淘宝宝电商系统</span>
            </div>
          </article>
        </div>
      </template>
    </template>
  </div>
</template>

<style scoped>
.merchant-page { padding: 30px 0 50px; }
.merchant-gate { max-width: 620px; margin: 30px auto; padding: 34px; border: 1px solid var(--line); border-radius: 22px; background: var(--surface); }
.gate-eyebrow, .merchant-eyebrow { font-size: 11px; letter-spacing: .16em; color: var(--accent); text-transform: uppercase; }
.merchant-gate h1 { margin: 10px 0; font-family: var(--font-display); font-size: 30px; }
.merchant-gate p { color: var(--ink-soft); line-height: 1.8; }
.gate-account { display: flex; flex-wrap: wrap; gap: 10px 18px; padding: 12px 14px; border-radius: 12px; background: var(--accent-soft); margin: 18px 0; font-size: 13px; }
.gate-note { font-size: 12px; color: var(--muted); }
.merchant-head { display: flex; justify-content: space-between; gap: 24px; align-items: flex-start; margin-bottom: 22px; }
.merchant-head h1 { margin: 8px 0; font-family: var(--font-display); font-size: 34px; }
.merchant-head p { margin: 0; color: var(--ink-soft); }
.submission-flow { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 10px; margin-bottom: 16px; padding: 12px 16px; border: 1px solid var(--line); border-radius: 14px; background: var(--surface); color: var(--ink-soft); font-size: 12px; }
.submission-flow strong { color: var(--accent-strong); }
.submission-flow i { color: var(--muted); font-style: normal; }
.merchant-stats { display: flex; gap: 10px; }
.merchant-stats div { min-width: 90px; padding: 12px 14px; border: 1px solid var(--line); border-radius: 14px; background: var(--surface); display: flex; flex-direction: column; gap: 4px; }
.merchant-stats span { font-size: 11px; color: var(--muted); }
.merchant-stats strong { font-size: 22px; }
.merchant-tabs { display: flex; gap: 8px; border-bottom: 1px solid var(--line); margin-bottom: 20px; }
.merchant-tabs button { padding: 10px 16px; border: 0; border-bottom: 2px solid transparent; background: none; color: var(--ink-soft); font: inherit; cursor: pointer; }
.merchant-tabs button.is-active { color: var(--accent-strong); border-bottom-color: var(--accent); font-weight: 600; }
.merchant-tabs .refresh-btn { margin-left: auto; font-size: 12px; }
.panel-head { display: flex; justify-content: space-between; align-items: center; margin: 8px 0 16px; }
.panel-head h2 { margin: 0; font-size: 20px; }
.form-card { padding: 20px; border: 1px solid var(--line); border-radius: 18px; background: var(--surface); margin-bottom: 20px; }
.form-card h3 { margin: 0 0 14px; }
.form-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; }
.form-grid label { display: flex; flex-direction: column; gap: 5px; font-size: 12px; color: var(--ink-soft); }
.form-grid .span-2 { grid-column: 1 / -1; }
.form-grid input, .form-grid select, .form-grid textarea { padding: 10px 12px; border: 1px solid var(--line); border-radius: 10px; background: var(--surface-2); color: var(--ink); font: inherit; font-size: 14px; }
.form-actions { display: flex; gap: 10px; margin-top: 16px; }
.form-note { margin: 12px 0 0; color: var(--muted); font-size: 12px; line-height: 1.7; }
.slot-picker { display: flex; flex-wrap: wrap; align-items: center; gap: 10px 16px; margin-top: 14px; font-size: 12px; color: var(--ink-soft); }
.slot-check { display: inline-flex; align-items: center; gap: 6px; }
.product-list, .campaign-list { display: grid; gap: 14px; }
.manage-card, .campaign-card { display: flex; gap: 18px; padding: 16px; border: 1px solid var(--line); border-radius: 18px; background: var(--surface); }
.manage-card > img { width: 150px; height: 110px; object-fit: cover; border-radius: 12px; flex: 0 0 auto; background: var(--surface-2); }
.manage-copy { min-width: 0; flex: 1; }
.manage-title, .campaign-title { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.manage-title h3, .campaign-title h3 { margin: 0; font-size: 18px; }
.manage-meta { margin: 6px 0; color: var(--muted); font-size: 12px; }
.platform-link-note { margin: 6px 0; color: var(--accent-strong); font-size: 12px; }
.manage-copy p { margin: 6px 0; color: var(--ink-soft); font-size: 13px; line-height: 1.6; }
.badge { padding: 2px 8px; border-radius: 999px; font-size: 11px; background: var(--surface-2); color: var(--ink-soft); }
.badge.is-ok, .badge.status-APPROVED, .badge.status-ACTIVE { background: var(--accent-soft); color: var(--accent-strong); }
.badge.is-warn, .badge.status-PENDING_REVIEW, .badge.status-PUSHING { background: #f7e9c5; color: #805a11; }
.badge.status-PUSH_FAILED { background: #f3e2df; color: #8a3b30; }
.badge.is-off, .badge.status-PAUSED, .badge.status-ENDED, .badge.status-REJECTED { background: #f3e2df; color: #8a3b30; }
.sync-error, .reject-note { margin: 6px 0; padding: 8px 10px; border-radius: 8px; background: #f7e9c5; color: #805a11; font-size: 12px; }
.manage-actions, .campaign-actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; align-items: center; }
.campaign-main { flex: 1; min-width: 0; }
.campaign-money { display: flex; flex-wrap: wrap; gap: 14px; margin: 8px 0; font-size: 12px; color: var(--ink-soft); }
.campaign-actions { flex-direction: column; align-items: stretch; justify-content: center; }
.submit-channel { color: var(--muted); font-size: 11px; text-align: center; }
.empty-card { padding: 40px; text-align: center; border: 1px dashed var(--line); border-radius: 16px; color: var(--muted); }
.merchant-error { padding: 14px; border-radius: 12px; background: #f3e2df; color: #8a3b30; margin-bottom: 14px; }
.promo-head { display: flex; justify-content: space-between; align-items: center; }
@media (max-width: 800px) {
  .merchant-head { flex-direction: column; }
  .merchant-stats { flex-wrap: wrap; }
  .form-grid { grid-template-columns: 1fr; }
  .manage-card, .campaign-card { flex-direction: column; }
  .manage-card > img { width: 100%; height: 190px; }
}
</style>
