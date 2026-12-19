<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { Campaign, CampaignInput, MetaResponse } from '../types';
import { apiGet, apiPost, apiPut, errorMessage } from '../lib/api';
import { addDays, dateInputValue, formatCents, formatYuanInput, todayBeijing } from '../lib/format';
import { toast } from '../lib/toast';
import AdminIcon from '../components/AdminIcon.vue';

interface CreativeDraft {
  slotId: string;
  title: string;
  body: string;
  ctaText: string;
  landingUrl: string;
  imageUrl: string;
}

interface SlotView {
  id: string;
  siteId: string;
  siteName: string;
  name: string;
  spec: string;
  placement: string;
  pageType: string;
  enabled: boolean;
}

const route = useRoute();
const router = useRouter();
const campaignId = computed(() => (route.params.campaignId ? Number(route.params.campaignId) : null));
const isEdit = computed(() => campaignId.value !== null);

const loading = ref(true);
const saving = ref(false);
const loadError = ref('');
const error = ref('');
const meta = ref<MetaResponse | null>(null);
const campaign = ref<Campaign | null>(null);

const name = ref('');
const topicId = ref('');
const startDate = ref('');
const endDate = ref('');
const budgetYuan = ref('');
const frequencyPerDay = ref(3);
const priority = ref(0.5);
const selectedSlotIds = ref<string[]>([]);
const activeSlotId = ref('');
const creativeDrafts = reactive<Record<string, CreativeDraft>>({});

const themeSites = computed(() => meta.value?.sites || []);
const topics = computed(() => meta.value?.topics || []);
const originalStatus = computed(() => campaign.value?.reviewStatus || 'DRAFT');

const slotViews = computed<SlotView[]>(() => {
  if (!meta.value) return [];
  const siteNames = new Map(meta.value.sites.map((site) => [site.id, site.name]));
  const slots: SlotView[] = meta.value.slots.map((slot) => ({
    id: slot.id,
    siteId: slot.siteId,
    siteName: siteNames.get(slot.siteId) || slot.siteId,
    name: slot.name,
    spec: slot.spec,
    placement: slot.placement,
    pageType: slot.pageType,
    enabled: slot.enabled !== false,
  }));
  if (campaign.value) {
    for (const creative of campaign.value.creatives) {
      if (!slots.some((slot) => slot.id === creative.slotId)) {
        slots.push({
          id: creative.slotId,
          siteId: creative.siteId || '',
          siteName: creative.siteName || '未知站点',
          name: creative.slotName || creative.slotId,
          spec: '已停用的广告位',
          placement: '',
          pageType: '',
          enabled: false,
        });
      }
    }
  }
  return slots;
});

const slotById = computed(() => new Map(slotViews.value.map((slot) => [slot.id, slot])));
const groupedSlots = computed(() =>
  themeSites.value.map((site) => ({
    ...site,
    slots: slotViews.value.filter((slot) => slot.siteId === site.id).sort((a, b) => a.id.localeCompare(b.id)),
  })),
);
const selectedSlots = computed(() =>
  slotViews.value.filter((slot) => selectedSlotIds.value.includes(slot.id)),
);
const activeSlot = computed(() => (activeSlotId.value ? slotById.value.get(activeSlotId.value) : null));
const activeDraft = computed(() => (activeSlotId.value ? creativeDrafts[activeSlotId.value] : null));

const allSelectedComplete = computed(() =>
  selectedSlotIds.value.every((slotId) => {
    const draft = creativeDrafts[slotId];
    return Boolean(
      draft &&
        draft.title.trim().length >= 2 &&
        draft.body.trim().length >= 2 &&
        draft.ctaText.trim().length >= 1 &&
        draft.landingUrl.trim().length >= 1,
    );
  }),
);
const completedCount = computed(() =>
  selectedSlotIds.value.filter((slotId) => {
    const draft = creativeDrafts[slotId];
    return Boolean(
      draft &&
        draft.title.trim().length >= 2 &&
        draft.body.trim().length >= 2 &&
        draft.ctaText.trim().length >= 1 &&
        draft.landingUrl.trim().length >= 1,
    );
  }).length,
);

const budgetCents = computed(() => {
  const value = Number(budgetYuan.value);
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Math.round(value * 100);
});
const estimatedImpressions = computed(() => {
  const price = meta.value?.pricing.impressionPriceCents || 2;
  return budgetCents.value > 0 ? Math.floor(budgetCents.value / price) : 0;
});
const imagePresets = [
  { label: '财经周刊 · 简报', path: '/media/ads/finance-weekly.svg' },
  { label: '码上学院 · 编程课', path: '/media/ads/code-course.svg' },
  { label: '一帧摄影 · 工作坊', path: '/media/ads/photo-workshop.svg' },
  { label: '纸间文化 · 读书会', path: '/media/ads/culture-club.svg' },
  { label: '山野装备 · 徒步清单', path: '/media/ads/trail-gear.svg' },
  { label: '工作日厨房 · 轻食', path: '/media/ads/kitchen-plan.svg' },
  { label: '码上学院 · AI 启蒙营', path: '/media/ads/ai-camp.svg' },
];

const formTitle = computed(() => (isEdit.value ? '编辑投放计划' : '新建投放计划'));
const backTarget = computed(() => (campaign.value ? `/admin/campaigns/${campaign.value.id}` : '/admin/campaigns'));
const primaryLabel = computed(() => {
  if (isEdit.value && originalStatus.value === 'APPROVED') return '保存并重新提交审核';
  return '保存并提交审核';
});
const showDraftButton = computed(() => !(isEdit.value && originalStatus.value === 'APPROVED'));

function prepareCreativeDrafts(list: Campaign['creatives']): void {
  for (const creative of list) {
    creativeDrafts[creative.slotId] = {
      slotId: creative.slotId,
      title: creative.title,
      body: creative.body,
      ctaText: creative.ctaText,
      landingUrl: creative.landingUrl,
      imageUrl: creative.imageUrl || '',
    };
  }
}

function ensureDraft(slotId: string): void {
  if (creativeDrafts[slotId]) return;
  creativeDrafts[slotId] = {
    slotId,
    title: '',
    body: '',
    ctaText: '查看详情',
    landingUrl: '',
    imageUrl: '',
  };
}

function toggleSlot(slotId: string): void {
  if (selectedSlotIds.value.includes(slotId)) {
    selectedSlotIds.value = selectedSlotIds.value.filter((id) => id !== slotId);
    if (activeSlotId.value === slotId) {
      activeSlotId.value = selectedSlots.value[0]?.id || '';
    }
  } else {
    ensureDraft(slotId);
    selectedSlotIds.value = [...selectedSlotIds.value, slotId];
    activeSlotId.value = slotId;
  }
}

function selectActive(slotId: string): void {
  activeSlotId.value = slotId;
}

function slotHasErrors(slotId: string): boolean {
  const draft = creativeDrafts[slotId];
  return Boolean(
    (draft?.title.trim().length || 0) < 2 ||
      (draft?.body.trim().length || 0) < 2 ||
      (draft?.ctaText.trim().length || 0) < 1 ||
      (draft?.landingUrl.trim().length || 0) < 1,
  );
}

function fillSampleLanding(): void {
  if (!activeDraft.value) return;
  const suffix = Math.random().toString(36).slice(2, 6);
  activeDraft.value.landingUrl = `/landing/${activeSlotId.value.replaceAll('_', '-')}-${suffix}`;
}

async function load(): Promise<void> {
  loading.value = true;
  loadError.value = '';
  try {
    const metaResponse = await apiGet<MetaResponse>('admin', '/api/meta');
    meta.value = metaResponse;
    let existing: Campaign | null = null;
    if (campaignId.value) {
      existing = await apiGet<Campaign>('admin', `/api/campaigns/${campaignId.value}`);
      if (!existing.permissions?.canEdit) {
        loadError.value = '当前计划不能编辑，或你不具备该广告主计划的编辑权限。';
        return;
      }
      campaign.value = existing;
      name.value = existing.name;
      topicId.value = existing.topicId;
      startDate.value = dateInputValue(existing.startAt);
      endDate.value = dateInputValue(existing.endAt);
      budgetYuan.value = formatYuanInput(existing.totalBudgetCents);
      frequencyPerDay.value = existing.frequencyPerDay;
      priority.value = existing.priority;
      prepareCreativeDrafts(existing.creatives);
      selectedSlotIds.value = existing.creatives.map((creative) => creative.slotId);
      activeSlotId.value = selectedSlotIds.value[0] || '';
    } else {
      name.value = '';
      topicId.value = metaResponse.topics[0]?.id || '';
      startDate.value = todayBeijing();
      endDate.value = addDays(todayBeijing(), 30);
      budgetYuan.value = '';
      frequencyPerDay.value = 3;
      priority.value = 0.5;
      selectedSlotIds.value = [];
      activeSlotId.value = '';
    }
  } catch (err) {
    loadError.value = errorMessage(err);
  } finally {
    loading.value = false;
  }
}

function validate(): string {
  if (name.value.trim().length < 2) return '请填写计划名称（至少 2 个字符）。';
  if (!topicId.value) return '请选择一个共同主题。';
  if (!startDate.value || !endDate.value) return '请填写投放的开始和结束日期。';
  if (Date.parse(`${endDate.value}T00:00:00Z`) <= Date.parse(`${startDate.value}T00:00:00Z`)) {
    return '结束日期必须晚于开始日期。';
  }
  if (!/^\d+(\.\d{1,2})?$/.test(budgetYuan.value.trim()) || budgetCents.value <= 0) {
    return '请输入大于 0 的总预算（最多两位小数）。';
  }
  if (!Number.isInteger(Number(frequencyPerDay.value)) || frequencyPerDay.value < 1 || frequencyPerDay.value > 50) {
    return '每人每日频次上限需为 1 到 50 的整数。';
  }
  if (!Number.isFinite(priority.value) || priority.value < 0 || priority.value > 1) {
    return '平台优先级需在 0 到 1 之间。';
  }
  if (!selectedSlotIds.value.length) return '至少选择一个广告位，并填写对应素材。';
  const missing = selectedSlotIds.value.find((slotId) => {
    const draft = creativeDrafts[slotId];
    return (
      !draft ||
      draft.title.trim().length < 2 ||
      draft.body.trim().length < 2 ||
      draft.ctaText.trim().length < 1 ||
      draft.landingUrl.trim().length < 1
    );
  });
  if (missing) {
    activeSlotId.value = missing;
    const slot = slotById.value.get(missing);
    return `请补全「${slot?.name || missing}」的素材标题、正文、按钮文案和落地页。`;
  }
  return '';
}

function buildInput(): CampaignInput {
  return {
    name: name.value.trim(),
    topicId: topicId.value,
    startAt: startDate.value,
    endAt: endDate.value,
    totalBudgetCents: budgetCents.value,
    frequencyPerDay: Number(frequencyPerDay.value),
    priority: Number(priority.value),
    creatives: selectedSlotIds.value.map((slotId) => {
      const draft = creativeDrafts[slotId];
      return {
        slotId,
        title: draft.title.trim(),
        body: draft.body.trim(),
        ctaText: draft.ctaText.trim(),
        landingUrl: draft.landingUrl.trim(),
        imageUrl: draft.imageUrl.trim(),
      };
    }),
  };
}

async function save(submitAfter: boolean): Promise<void> {
  if (saving.value) return;
  error.value = validate();
  if (error.value) {
    window.scrollTo({ top: 0, behavior: 'smooth' });
    return;
  }
  saving.value = true;
  try {
    const payload = buildInput();
    let saved: Campaign;
    if (campaignId.value) {
      saved = await apiPut<Campaign>('admin', `/api/campaigns/${campaignId.value}`, payload);
    } else {
      saved = await apiPost<Campaign>('admin', '/api/campaigns', payload);
    }
    let finalCampaign = saved;
    if (submitAfter && ['DRAFT', 'REJECTED'].includes(saved.reviewStatus)) {
      finalCampaign = await apiPost<Campaign>('admin', `/api/campaigns/${saved.id}/submit`, {});
      toast(`「${saved.name}」已提交审核，等待平台管理员处理`, 'success');
    } else if (saved.reviewStatus === 'PENDING_REVIEW') {
      toast(
        isEdit.value && originalStatus.value === 'APPROVED'
          ? '计划已修改并自动重新进入待审核'
          : '草稿已保存',
        'success',
      );
    } else {
      toast('草稿已保存', 'success');
    }
    await router.push(`/admin/campaigns/${finalCampaign.id}`);
  } catch (err) {
    error.value = errorMessage(err);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  } finally {
    saving.value = false;
  }
}

onMounted(load);
</script>

<template>
  <div class="admin-page campaign-form-page">
    <div class="page-head">
      <div class="page-head-copy">
        <div class="page-head-eyebrow">CAMPAIGN BUILDER · {{ isEdit ? 'EDIT' : 'NEW' }}</div>
        <h1>{{ formTitle }}</h1>
        <p v-if="isEdit">
          修改已通过审核的计划后会自动进入待审核；修改审核中的计划会先撤回为草稿。广告主只能编辑自己的计划。
        </p>
        <p v-else>创建一次投放计划，可同时为多个站点的广告位分别提供素材。提交审核并通过后，计划才会参与推荐。</p>
      </div>
      <div class="page-head-actions">
        <RouterLink :to="backTarget" class="btn btn-ghost">← 返回</RouterLink>
      </div>
    </div>

    <div v-if="loading" class="form-loading">
      <div class="skeleton form-loading-big" />
      <div class="skeleton form-loading-small" />
    </div>

    <div v-else-if="loadError" class="inline-error">
      {{ loadError }}
      <RouterLink to="/admin/campaigns" class="inline-link">返回计划列表</RouterLink>
    </div>

    <template v-else>
      <div v-if="error" class="inline-error">
        {{ error }}
      </div>

      <form class="form-layout" @submit.prevent="save(false)">
        <section class="surface-card form-card">
          <div class="section-card-head">
            <div>
              <h2>基本信息</h2>
              <p>名称、主题、投放时段、总预算与频次上限。</p>
            </div>
            <span class="step-tag">STEP 01</span>
          </div>
          <div class="section-card-body">
            <div class="form-grid">
              <label class="field field-full">
                <span class="field-label">计划名称</span>
                <input v-model="name" class="input" maxlength="80" placeholder="例如：每天十分钟读懂财经" />
              </label>
              <label class="field">
                <span class="field-label">投放主题</span>
                <select v-model="topicId" class="select">
                  <option disabled value="">请选择主题</option>
                  <option v-for="topic in topics" :key="topic.id" :value="topic.id">{{ topic.label }}</option>
                </select>
                <span class="field-hint">主题与页面主题一致时按页面匹配，跨主题则需要足够强的兴趣值。</span>
              </label>
              <label class="field">
                <span class="field-label">平台优先级（0 到 1）</span>
                <div class="priority-control">
                  <input v-model.number="priority" type="range" min="0" max="1" step="0.05" />
                  <input v-model.number="priority" type="number" min="0" max="1" step="0.05" class="priority-number" />
                </div>
                <span class="field-hint">在得分中占 10 × 优先级；默认 0.5 对应 5 分。</span>
              </label>
              <label class="field">
                <span class="field-label">开始日期</span>
                <input v-model="startDate" type="date" class="input" />
                <span class="field-hint">按北京时间 00:00 起投。</span>
              </label>
              <label class="field">
                <span class="field-label">结束日期</span>
                <input v-model="endDate" type="date" class="input" />
                <span class="field-hint">按北京时间当日 23:59:59 结束。</span>
              </label>
              <label class="field">
                <span class="field-label">总预算（元）</span>
                <div class="money-input">
                  <span>¥</span>
                  <input v-model="budgetYuan" inputmode="decimal" class="input" placeholder="例如 20.00" />
                </div>
                <span class="field-hint">
                  每次有效曝光 {{ formatCents(meta?.pricing.impressionPriceCents || 2) }}，当前预算约可购买
                  {{ estimatedImpressions.toLocaleString('zh-CN') }} 次有效曝光。
                </span>
              </label>
              <label class="field">
                <span class="field-label">每人每日最多有效曝光（跨站共享）</span>
                <input v-model.number="frequencyPerDay" type="number" min="1" max="50" step="1" class="input" />
                <span class="field-hint">授权用户三站共享同一频次；关闭个性化的用户只按本站会话计数。</span>
              </label>
            </div>
            <div v-if="isEdit && originalStatus === 'APPROVED'" class="alert-banner info form-note">
              <AdminIcon name="shield" :size="17" />
              <div>保存后计划会自动进入待审核并停止新的预占。已发出的短期预占仍可确认曝光，直到原有效期结束。</div>
            </div>
            <div v-else-if="isEdit && originalStatus === 'PENDING_REVIEW'" class="alert-banner info form-note">
              <AdminIcon name="shield" :size="17" />
              <div>该计划正在审核中。保存修改会将其撤回为草稿；点击“保存并提交审核”可立即重新送审。</div>
            </div>
          </div>
        </section>

        <section class="surface-card form-card">
          <div class="section-card-head">
            <div>
              <h2>选择广告位</h2>
              <p>可同时选择多个站点、多个位置的广告位；每个位置都有一套独立素材与落地页。</p>
            </div>
            <span class="step-tag">STEP 02</span>
          </div>
          <div class="section-card-body">
            <div class="slot-groups">
              <div v-for="site in groupedSlots" :key="site.id" class="slot-group">
                <div class="slot-group-head">
                  <div>
                    <div class="slot-site-name">{{ site.fullName }}</div>
                    <small>{{ site.tagline }}</small>
                  </div>
                  <span class="slot-group-count">
                    {{ site.slots.filter((slot) => selectedSlotIds.includes(slot.id)).length }} / {{ site.slots.length }}
                  </span>
                </div>
                <div class="slot-options">
                  <button
                    v-for="slot in site.slots"
                    :key="slot.id"
                    type="button"
                    class="slot-option"
                    :class="{ selected: selectedSlotIds.includes(slot.id), disabled: !slot.enabled }"
                    :aria-pressed="selectedSlotIds.includes(slot.id)"
                    @click="toggleSlot(slot.id)"
                  >
                    <span class="slot-check"><AdminIcon v-if="selectedSlotIds.includes(slot.id)" name="check" :size="12" /></span>
                    <span class="slot-option-copy">
                      <strong>{{ slot.name }}</strong>
                      <small>{{ slot.spec }} · {{ slot.placement || '已停用' }}{{ slot.enabled ? '' : ' · 已停用' }}</small>
                    </span>
                  </button>
                </div>
              </div>
            </div>
            <p v-if="!selectedSlotIds.length" class="slot-empty-hint">至少选择一个广告位。选中后会在下方出现对应的素材编辑页。</p>
          </div>
        </section>

        <section class="surface-card form-card">
          <div class="section-card-head">
            <div>
              <h2>素材配置</h2>
              <p>每套素材包括标题、正文、按钮、落地页与可选图片。素材版本会随修改递增。</p>
            </div>
            <span class="step-tag">STEP 03</span>
          </div>
          <div class="section-card-body">
            <div v-if="!selectedSlots.length" class="admin-empty">
              <AdminIcon name="campaigns" :size="24" />
              <strong>先选择一个广告位</strong>
              <span>计划可以只投一个位置，也可以同时覆盖三站多个位置。</span>
            </div>
            <template v-else>
              <div class="creative-tabs" role="tablist" aria-label="已选广告位素材">
                <button
                  v-for="slot in selectedSlots"
                  :key="slot.id"
                  type="button"
                  class="creative-tab"
                  :class="{ active: slot.id === activeSlotId, incomplete: slotHasErrors(slot.id) }"
                  role="tab"
                  :aria-selected="slot.id === activeSlotId"
                  @click="selectActive(slot.id)"
                >
                  <span class="tab-site" :class="`site-${slot.siteId}`">{{ slot.siteName }}</span>
                  <span class="tab-name">{{ slot.name }}</span>
                  <span class="tab-dot" />
                </button>
              </div>
              <div class="creative-progress">
                <span>{{ completedCount }} / {{ selectedSlots.length }} 套素材已完整</span>
                <div class="progress-bar">
                  <div class="progress-fill" :style="{ width: `${selectedSlots.length ? (completedCount / selectedSlots.length) * 100 : 0}%` }" />
                </div>
              </div>
              <div v-if="activeDraft && activeSlot" class="creative-editor">
                <div class="creative-preview">
                  <div class="preview-frame">
                    <img v-if="activeDraft.imageUrl" :src="activeDraft.imageUrl" alt="素材图片预览" />
                    <div v-else class="preview-placeholder">无图片素材<br /><small>可选择下方预设图片或站内素材路径</small></div>
                  </div>
                  <div class="preview-caption">
                    <span class="badge">{{ activeSlot.siteName }}</span>
                    <span>{{ activeSlot.name }}</span>
                  </div>
                </div>
                <div class="creative-fields">
                  <label class="field">
                    <span class="field-label">素材标题</span>
                    <input v-model="activeDraft.title" class="input" maxlength="80" placeholder="例如：订阅每日财经简报" />
                  </label>
                  <label class="field">
                    <span class="field-label">素材正文</span>
                    <textarea v-model="activeDraft.body" class="textarea" maxlength="300" rows="3" placeholder="用两句话说明为什么值得点击。"></textarea>
                  </label>
                  <div class="form-grid">
                    <label class="field">
                      <span class="field-label">按钮文案</span>
                      <input v-model="activeDraft.ctaText" class="input" maxlength="20" placeholder="例如：免费试读" />
                    </label>
                    <label class="field">
                      <span class="field-label">素材图片（可选）</span>
                      <input
                        v-model="activeDraft.imageUrl"
                        class="input"
                        list="ad-image-presets"
                        placeholder="/media/ads/finance-weekly.svg"
                      />
                    </label>
                  </div>
                  <label class="field">
                    <span class="field-label">已审核落地页</span>
                    <div class="landing-row">
                      <input
                        v-model="activeDraft.landingUrl"
                        class="input"
                        placeholder="/landing/your-campaign 或 https://…"
                      />
                      <button type="button" class="btn btn-sm" @click="fillSampleLanding">生成站内路径</button>
                    </div>
                    <span class="field-hint">点击广告会先经过平台 `/go/{投放编号}` 记录，再跳转到这里保存的已审核地址。支持 http(s) 或站内 `/landing/...`。</span>
                  </label>
                </div>
              </div>
              <datalist id="ad-image-presets">
                <option v-for="preset in imagePresets" :key="preset.path" :value="preset.path">{{ preset.label }}</option>
              </datalist>
            </template>
          </div>
        </section>

        <div class="form-footer">
          <div class="form-footer-copy">
            <strong>{{ allSelectedComplete && name ? '可以保存' : '还有信息待补全' }}</strong>
            <span>保存草稿不会进入审核；提交后由平台管理员审核素材与落地页。</span>
          </div>
          <div class="form-actions">
            <RouterLink :to="backTarget" class="btn btn-ghost">取消</RouterLink>
            <button v-if="showDraftButton" type="button" class="btn" :disabled="saving" @click="save(false)">
              {{ saving ? '正在保存…' : '保存草稿' }}
            </button>
            <button type="button" class="btn btn-primary" :disabled="saving" @click="save(true)">
              <span v-if="saving" class="spinner" />
              {{ saving ? '正在保存…' : primaryLabel }}
            </button>
          </div>
        </div>
      </form>
    </template>
  </div>
</template>

<style scoped>
.form-layout {
  display: grid;
  gap: 17px;
}

.form-card .section-card-body {
  padding-top: 16px;
}

.step-tag {
  flex: 0 0 auto;
  color: var(--accent);
  font-family: var(--font-mono);
  font-size: 10px;
  letter-spacing: 0.08em;
}

.priority-control {
  display: flex;
  align-items: center;
  gap: 12px;
}

.priority-control input[type="range"] {
  flex: 1;
  accent-color: var(--accent);
}

.priority-number {
  flex: 0 0 76px;
  min-height: 40px;
  padding: 7px 9px;
  border: 1px solid var(--line-strong);
  border-radius: 10px;
  background: var(--surface);
  text-align: center;
  font-weight: 600;
}

.money-input {
  position: relative;
}

.money-input > span {
  position: absolute;
  top: 50%;
  left: 12px;
  color: var(--muted);
  font-family: var(--font-mono);
  font-size: 12px;
  transform: translateY(-50%);
}

.money-input .input {
  padding-left: 27px;
  font-family: var(--font-mono);
  font-weight: 600;
}

.form-note {
  margin-top: 17px;
}

.slot-groups {
  display: grid;
  gap: 14px;
}

.slot-group {
  padding: 15px;
  border: 1px solid var(--line);
  border-radius: 14px;
  background: var(--surface-2);
}

.slot-group-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 14px;
  margin-bottom: 11px;
}

.slot-site-name {
  color: var(--ink);
  font-size: 13px;
  font-weight: 700;
}

.slot-group-head small {
  color: var(--muted);
  font-size: 10.5px;
}

.slot-group-count {
  color: var(--muted);
  font-family: var(--font-mono);
  font-size: 10.5px;
}

.slot-options {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}

.slot-option {
  display: flex;
  align-items: flex-start;
  gap: 9px;
  padding: 10px 11px;
  border: 1px solid var(--line);
  border-radius: 10px;
  background: var(--surface);
  text-align: left;
  transition: border-color 0.2s, background 0.2s, box-shadow 0.2s;
}

.slot-option:hover {
  border-color: var(--accent);
}

.slot-option.selected {
  border-color: var(--accent);
  background: var(--accent-soft);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--accent) 14%, transparent);
}

.slot-check {
  display: grid;
  place-items: center;
  flex: 0 0 17px;
  width: 17px;
  height: 17px;
  margin-top: 1px;
  border: 1px solid var(--line-strong);
  border-radius: 5px;
  background: var(--surface);
  color: #fff;
}

.slot-option.selected .slot-check {
  border-color: var(--accent);
  background: var(--accent);
}

.slot-option-copy {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}

.slot-option-copy strong {
  color: var(--ink);
  font-size: 11.5px;
  font-weight: 650;
  line-height: 1.35;
}

.slot-option-copy small {
  color: var(--muted);
  font-size: 10px;
  line-height: 1.45;
}

.slot-empty-hint {
  margin-top: 13px;
  color: var(--muted);
  font-size: 11.5px;
}

.creative-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 7px;
  padding-bottom: 3px;
}

.creative-tab {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  min-height: 35px;
  padding: 0 11px;
  border: 1px solid var(--line);
  border-radius: 10px;
  background: var(--surface);
  color: var(--muted);
  font-size: 11px;
  font-weight: 600;
  transition: border-color 0.2s, background 0.2s, color 0.2s;
}

.creative-tab:hover {
  border-color: var(--accent);
}

.creative-tab.active {
  border-color: var(--accent);
  background: var(--accent-soft);
  color: var(--ink);
}

.tab-site {
  padding: 2px 6px;
  border-radius: 5px;
  background: #eef1fa;
  color: #4c5d86;
  font-size: 9px;
  font-weight: 650;
}

.tab-site.site-shiyue {
  background: rgba(179, 87, 50, 0.12);
  color: #98491f;
}

.tab-site.site-zhoubao {
  background: rgba(185, 46, 42, 0.11);
  color: #a62a27;
}

.tab-site.site-shengyu {
  background: rgba(31, 169, 161, 0.18);
  color: #0a766f;
}

.tab-dot {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: #3aa77d;
}

.creative-tab.incomplete .tab-dot {
  background: #d3912e;
}

.creative-progress {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-top: 13px;
  color: var(--muted);
  font-size: 10.5px;
}

.creative-progress .progress-bar {
  width: 140px;
}

.creative-editor {
  display: grid;
  grid-template-columns: minmax(220px, 300px) minmax(0, 1fr);
  gap: 24px;
  margin-top: 19px;
  padding-top: 19px;
  border-top: 1px solid var(--line);
}

.creative-preview {
  align-self: start;
}

.preview-frame {
  overflow: hidden;
  border: 1px solid var(--line);
  border-radius: 14px;
  background: var(--surface-2);
}

.preview-frame img {
  width: 100%;
  aspect-ratio: 16 / 9;
  object-fit: cover;
}

.preview-placeholder {
  display: grid;
  place-items: center;
  align-content: center;
  gap: 8px;
  aspect-ratio: 16 / 9;
  padding: 20px;
  color: var(--muted);
  font-size: 11px;
  line-height: 1.6;
  text-align: center;
}

.preview-placeholder small {
  color: #a5adbf;
  font-size: 10px;
}

.preview-caption {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 7px;
  margin-top: 9px;
  color: var(--muted);
  font-size: 10.5px;
}

.creative-fields {
  display: grid;
  gap: 14px;
  min-width: 0;
}

.landing-row {
  display: flex;
  gap: 8px;
}

.landing-row .input {
  flex: 1;
}

.landing-row .btn {
  flex: 0 0 auto;
}

.form-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 25px;
  padding: 17px 20px;
  border: 1px solid var(--line);
  border-radius: 16px;
  background: rgba(255, 255, 255, 0.82);
  backdrop-filter: blur(12px);
}

.form-footer-copy {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.form-footer-copy strong {
  color: var(--ink);
  font-size: 12.5px;
}

.form-footer-copy span {
  color: var(--muted);
  font-size: 11px;
}

.form-footer .form-actions {
  justify-content: flex-end;
}

.form-loading {
  display: grid;
  gap: 15px;
}

.form-loading-big {
  height: 280px;
  border-radius: 18px;
}

.form-loading-small {
  height: 140px;
  border-radius: 18px;
}

.inline-link {
  margin-left: 10px;
  color: inherit;
  font-weight: 700;
  text-decoration: underline;
}

@media (max-width: 900px) {
  .creative-editor {
    grid-template-columns: 1fr;
  }

  .creative-preview {
    max-width: 320px;
  }
}

@media (max-width: 760px) {
  .slot-options {
    grid-template-columns: 1fr;
  }

  .form-footer {
    align-items: flex-start;
    flex-direction: column;
  }

  .form-footer .form-actions {
    justify-content: flex-start;
    width: 100%;
  }

  .landing-row {
    flex-direction: column;
  }

  .landing-row .btn {
    align-self: flex-start;
  }
}
</style>
