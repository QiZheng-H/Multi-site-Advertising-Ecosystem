<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { Campaign, MetaResponse, ProductInfo, SlotInfo } from '../types';
import { apiGet, apiPost, apiPut, errorMessage } from '../lib/api';
import { formatCents, addDays, todayBeijing } from '../lib/format';
import { toast } from '../lib/toast';

interface CreativeForm {
  slotId: string;
  enabled: boolean;
  title: string;
  body: string;
  ctaText: string;
  imageUrl: string;
}

const route = useRoute();
const router = useRouter();
const campaignId = computed(() => (route.params.campaignId ? String(route.params.campaignId) : ''));
const isEdit = computed(() => Boolean(campaignId.value));

const meta = ref<MetaResponse | null>(null);
const currentCampaign = ref<Campaign | null>(null);
const loading = ref(true);
const saving = ref(false);
const error = ref('');

const form = reactive({
  name: '',
  productId: '',
  startAt: todayBeijing(),
  endAt: addDays(todayBeijing(), 7),
  budgetYuan: '1000',
  frequencyPerDay: 3,
  priority: 0.5,
});
const creatives = ref<CreativeForm[]>([]);

const products = computed<ProductInfo[]>(() => {
  const list = [...(meta.value?.products || [])];
  const current = currentCampaign.value;
  if (current && !list.some((item) => item.productId === current.productId)) {
    list.unshift({
      productId: current.productId,
      name: current.productName || current.productId,
      category: '',
      topicId: current.topicId,
      topicLabel: current.topicLabel,
      description: '',
      priceCents: 0,
      imageUrl: '',
      status: 'active',
    });
  }
  return list;
});
const selectedProduct = computed(() => products.value.find((item) => item.productId === form.productId) || null);
const slots = computed<SlotInfo[]>(() => (meta.value?.slots || []).filter((slot) => slot.enabled));
const enabledCreativeCount = computed(() => creatives.value.filter((item) => item.enabled).length);

function beijingDateInput(value: string): string {
  const time = Date.parse(value);
  if (!Number.isFinite(time)) return todayBeijing();
  return new Date(time + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function applyProductDefaults(force = false): void {
  const product = selectedProduct.value;
  if (!product) return;
  for (const creative of creatives.value) {
    if (!creative.enabled) continue;
    if (force || !creative.title.trim()) creative.title = product.name;
    if (force || !creative.body.trim()) creative.body = product.description.slice(0, 120);
    if (force || !creative.ctaText.trim()) creative.ctaText = '去淘宝宝看看';
    if (force || !creative.imageUrl.trim()) creative.imageUrl = product.imageUrl || '';
  }
}

async function load(): Promise<void> {
  loading.value = true;
  error.value = '';
  try {
    const metaResponse = await apiGet<MetaResponse>('admin', '/api/meta');
    meta.value = metaResponse;
    creatives.value = (metaResponse.slots || [])
      .filter((slot) => slot.enabled)
      .map((slot) => ({
        slotId: slot.id,
        enabled: false,
        title: '',
        body: '',
        ctaText: '去淘宝宝看看',
        imageUrl: '',
      }));
    if (isEdit.value) {
      const campaign = await apiGet<Campaign>('admin', `/api/campaigns/${campaignId.value}`);
      currentCampaign.value = campaign;
      form.name = campaign.name;
      form.productId = campaign.productId;
      form.startAt = beijingDateInput(campaign.startAt);
      form.endAt = beijingDateInput(campaign.endAt);
      form.budgetYuan = (campaign.totalBudgetCents / 100).toFixed(2).replace(/\.00$/, '');
      form.frequencyPerDay = campaign.frequencyPerDay;
      form.priority = campaign.priority;
      for (const creative of creatives.value) {
        const existing = campaign.creatives.find((item) => item.slotId === creative.slotId);
        if (existing) {
          creative.enabled = true;
          creative.title = existing.title;
          creative.body = existing.body;
          creative.ctaText = existing.ctaText;
          creative.imageUrl = existing.imageUrl;
        }
      }
    } else if (products.value.length) {
      form.productId = products.value[0].productId;
    }
    if (!form.name && selectedProduct.value) form.name = `${selectedProduct.value.name} · 商品推广`;
  } catch (err) {
    error.value = errorMessage(err);
  } finally {
    loading.value = false;
  }
}

function onProductChange(): void {
  applyProductDefaults(false);
  if (!isEdit.value && selectedProduct.value) {
    form.name = `${selectedProduct.value.name} · 商品推广`;
  }
}

function toggleAll(checked: boolean): void {
  for (const creative of creatives.value) creative.enabled = checked;
  if (checked) applyProductDefaults(false);
}

function slotLabel(slotId: string): string {
  const slot = meta.value?.slots.find((item) => item.id === slotId);
  if (!slot) return slotId;
  return `${slot.memberName || slot.siteId} · ${slot.name}`;
}

async function save(submitAfter: boolean): Promise<void> {
  if (saving.value) return;
  error.value = '';
  if (!form.name.trim()) { error.value = '请填写计划名称'; return; }
  if (!form.productId) { error.value = '请选择绑定商品'; return; }
  if (form.endAt <= form.startAt) { error.value = '结束日期必须晚于开始日期'; return; }
  const budget = Number(form.budgetYuan);
  if (!Number.isFinite(budget) || budget <= 0) { error.value = '请填写正确的总预算'; return; }
  const chosen = creatives.value.filter((item) => item.enabled);
  if (!chosen.length) { error.value = '至少选择一个广告位并填写素材'; return; }
  for (const item of chosen) {
    if (item.title.trim().length < 2) { error.value = `${slotLabel(item.slotId)} 的素材标题过短`; return; }
    if (item.body.trim().length < 2) { error.value = `${slotLabel(item.slotId)} 的素材正文过短`; return; }
    if (!item.ctaText.trim()) { error.value = `${slotLabel(item.slotId)} 缺少按钮文案`; return; }
  }
  saving.value = true;
  try {
    const body = {
      name: form.name.trim(),
      productId: form.productId,
      startAt: form.startAt,
      endAt: form.endAt,
      totalBudgetCents: Math.round(budget * 100),
      frequencyPerDay: Number(form.frequencyPerDay),
      priority: Number(form.priority),
      creatives: chosen.map((item) => ({
        slotId: item.slotId,
        title: item.title.trim(),
        body: item.body.trim(),
        ctaText: item.ctaText.trim(),
        imageUrl: item.imageUrl.trim(),
      })),
    };
    const saved = isEdit.value
      ? await apiPut<Campaign>('admin', `/api/campaigns/${campaignId.value}`, body)
      : await apiPost<Campaign>('admin', '/api/campaigns', body);
    let finalCampaign = saved;
    if (submitAfter && ['DRAFT', 'REJECTED'].includes(saved.reviewStatus)) {
      finalCampaign = await apiPost<Campaign>('admin', `/api/campaigns/${saved.id}/submit`, {});
      toast('计划已保存并提交审核', 'success');
    } else if (saved.reviewStatus === 'PENDING_REVIEW') {
      toast('计划已保存；修改已通过的计划会自动重新送审', 'success');
    } else {
      toast('计划已保存为草稿', 'success');
    }
    await router.push(`/admin/campaigns/${finalCampaign.id}`);
  } catch (err) {
    error.value = errorMessage(err);
  } finally {
    saving.value = false;
  }
}

onMounted(() => void load());
</script>

<template>
  <div class="campaign-form-page">
    <div class="page-head">
      <div>
        <div class="eyebrow">AD CAMPAIGN</div>
        <h1>{{ isEdit ? '编辑商品广告计划' : '新建商品广告计划' }}</h1>
        <p>广告必须绑定一个已同步且已上架的淘宝宝商品，主题与落地页由服务端从商品快照推导。</p>
      </div>
      <RouterLink to="/admin/campaigns" class="btn">← 返回计划列表</RouterLink>
    </div>

    <div v-if="loading" class="surface-card loading">正在加载商品与广告位…</div>
    <div v-else-if="error && !meta" class="surface-card loading">{{ error }}</div>
    <template v-else-if="meta">
      <div v-if="error" class="inline-error">{{ error }}</div>

      <section class="surface-card">
        <h2>基本信息</h2>
        <div class="grid">
          <label>计划名称<input v-model="form.name" maxlength="80" placeholder="例如：云岚降噪耳机 · 商品推广" /></label>
          <label>绑定商品
            <select v-model="form.productId" @change="onProductChange">
              <option value="">请选择商品</option>
              <option v-for="product in products" :key="product.productId" :value="product.productId">
                {{ product.name }} · {{ product.topicLabel || product.topicId }}
              </option>
            </select>
          </label>
          <label>开始日期<input v-model="form.startAt" type="date" /></label>
          <label>结束日期<input v-model="form.endAt" type="date" /></label>
          <label>总预算（元）<input v-model="form.budgetYuan" inputmode="decimal" /></label>
          <label>每计划每日频次上限<input v-model.number="form.frequencyPerDay" type="number" min="1" max="50" /></label>
          <label>平台优先级（0–1）<input v-model.number="form.priority" type="number" min="0" max="1" step="0.05" /></label>
        </div>
        <div v-if="selectedProduct" class="product-box">
          <img v-if="selectedProduct.imageUrl" :src="selectedProduct.imageUrl" alt="" />
          <div>
            <strong>{{ selectedProduct.name }}（{{ selectedProduct.productId }}）</strong>
            <p>{{ selectedProduct.description }}</p>
            <small>主题：{{ selectedProduct.topicLabel || selectedProduct.topicId }} · 价格 {{ formatCents(selectedProduct.priceCents) }}</small>
            <p class="landing-note">落地页由服务端固定为：{{ selectedProduct.landingUrl || `淘宝宝 /products/${selectedProduct.productId}` }}</p>
          </div>
        </div>
        <p class="hint">预算至少需要覆盖一次曝光价 + 一次点击价（默认 {{ formatCents((meta.pricing.impressionPriceCents || 2) + (meta.pricing.clickPriceCents || 20)) }}）。决策时先预占曝光价与点击价，有效曝光确认后扣曝光费并保留点击预占，首次有效点击再扣点击费。</p>
      </section>

      <section class="surface-card">
        <div class="section-head">
          <div>
            <h2>广告位素材</h2>
            <p>每个选中的广告位生成一份素材；落地页固定为绑定商品的淘宝宝详情页。</p>
          </div>
          <div class="batch-actions">
            <button type="button" class="btn btn-sm" @click="toggleAll(true)">全选广告位</button>
            <button type="button" class="btn btn-sm" @click="toggleAll(false)">全部取消</button>
            <button type="button" class="btn btn-sm" @click="applyProductDefaults(true)">按商品填充文案</button>
          </div>
        </div>
        <div class="slot-list">
          <div v-for="creative in creatives" :key="creative.slotId" class="slot-card" :class="{ 'is-on': creative.enabled }">
            <label class="slot-head">
              <input v-model="creative.enabled" type="checkbox" @change="creative.enabled && applyProductDefaults(false)" />
              <span>{{ slotLabel(creative.slotId) }}</span>
              <code>{{ creative.slotId }}</code>
            </label>
            <div v-if="creative.enabled" class="grid">
              <label>素材标题<input v-model="creative.title" maxlength="80" /></label>
              <label>按钮文案<input v-model="creative.ctaText" maxlength="20" /></label>
              <label class="span-2">素材正文<textarea v-model="creative.body" rows="2" maxlength="300" /></label>
              <label class="span-2">素材图片 URL<input v-model="creative.imageUrl" placeholder="默认使用绑定商品主图" /></label>
            </div>
          </div>
        </div>
        <p class="hint">已选择 {{ enabledCreativeCount }} 个广告位。</p>
      </section>

      <div class="actions">
        <button type="button" class="btn btn-primary" :disabled="saving" @click="save(true)">
          {{ saving ? '保存中…' : isEdit ? '保存' : '保存并提交审核' }}
        </button>
        <button type="button" class="btn" :disabled="saving" @click="save(false)">仅保存草稿</button>
        <RouterLink to="/admin/campaigns" class="btn btn-ghost">取消</RouterLink>
      </div>
    </template>
  </div>
</template>

<style scoped>
.campaign-form-page { display: flex; flex-direction: column; gap: 18px; }
.page-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 20px; }
.eyebrow { font-size: 11px; letter-spacing: .14em; color: var(--accent); text-transform: uppercase; }
.page-head h1 { margin: 8px 0; font-size: 28px; }
.page-head p { margin: 0; color: var(--muted); line-height: 1.7; }
.surface-card { padding: 22px; border: 1px solid var(--line); border-radius: 18px; background: var(--surface); }
.surface-card h2 { margin: 0 0 10px; font-size: 19px; }
.section-head { display: flex; justify-content: space-between; gap: 18px; flex-wrap: wrap; }
.section-head p { margin: 0; color: var(--muted); font-size: 13px; }
.grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; margin-top: 14px; }
.grid label { display: flex; flex-direction: column; gap: 5px; font-size: 12px; color: var(--ink-soft); }
.grid .span-2 { grid-column: 1 / -1; }
.grid input, .grid select, .grid textarea { padding: 10px 12px; border: 1px solid var(--line); border-radius: 10px; background: var(--surface-2); color: var(--ink); font: inherit; font-size: 14px; }
.product-box { display: flex; gap: 16px; margin-top: 16px; padding: 14px; border-radius: 14px; background: var(--surface-2); }
.product-box img { width: 120px; height: 90px; object-fit: cover; border-radius: 10px; }
.product-box p { margin: 6px 0; color: var(--ink-soft); font-size: 13px; line-height: 1.6; }
.product-box small { color: var(--muted); }
.landing-note { font-size: 12px; color: var(--muted); }
.hint { margin: 14px 0 0; color: var(--muted); font-size: 12px; line-height: 1.8; }
.batch-actions { display: flex; flex-wrap: wrap; gap: 8px; }
.slot-list { display: grid; gap: 12px; margin-top: 14px; }
.slot-card { padding: 14px; border: 1px solid var(--line); border-radius: 14px; background: var(--surface-2); }
.slot-card.is-on { border-color: var(--accent); background: var(--accent-soft); }
.slot-head { display: flex; align-items: center; gap: 8px; font-weight: 600; cursor: pointer; }
.slot-head code { margin-left: auto; font-size: 11px; color: var(--muted); font-weight: 400; }
.actions { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
.loading { color: var(--muted); }
@media (max-width: 800px) { .grid { grid-template-columns: 1fr; } .page-head { flex-direction: column; } }
</style>
