<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import type { Campaign } from '../types';
import type { Role } from '../types';
import { apiGet, errorMessage } from '../lib/api';
import { authStore } from '../lib/auth';
import { formatCents, formatDate, formatDateTime, percentOf } from '../lib/format';
import { SITE_ORIGINS } from '../lib/siteConfig';
import AdminIcon from '../components/AdminIcon.vue';

const list = ref<Campaign[]>([]);
const loading = ref(true);
const error = ref('');
const search = ref('');
const statusFilter = ref('ALL');

const user = computed(() => authStore.contexts.admin.session?.user || null);
const role = computed<Role>(() => (user.value?.role as Role) || 'reader');
const isAdmin = computed(() => role.value === 'admin');
const isAdvertiser = computed(() => role.value === 'advertiser');

const STATUS_OPTIONS = [
  { value: 'ALL', label: '全部状态' },
  { value: 'ACTIVE', label: '投放中' },
  { value: 'PENDING_REVIEW', label: '待审核' },
  { value: 'SCHEDULED', label: '待开始' },
  { value: 'PAUSED', label: '已暂停' },
  { value: 'DRAFT', label: '草稿' },
  { value: 'REJECTED', label: '已驳回' },
  { value: 'ENDED', label: '已结束' },
];

const STATUS_CLASS: Record<string, string> = {
  ACTIVE: 'status-active',
  APPROVED: 'status-approved',
  PENDING_REVIEW: 'status-pending',
  DRAFT: 'status-draft',
  REJECTED: 'status-rejected',
  PAUSED: 'status-paused',
  SCHEDULED: 'status-scheduled',
  ENDED: 'status-ended',
};

const filtered = computed(() => {
  const q = search.value.trim().toLowerCase();
  return list.value.filter((campaign) => {
    if (statusFilter.value !== 'ALL' && campaign.effectiveStatus !== statusFilter.value) return false;
    if (!q) return true;
    return (
      campaign.name.toLowerCase().includes(q) ||
      campaign.advertiserName.toLowerCase().includes(q) ||
      campaign.topicLabel.toLowerCase().includes(q) ||
      campaign.creatives.some((creative) => creative.title.toLowerCase().includes(q))
    );
  });
});

const countSummary = computed(() => {
  const active = list.value.filter((item) => item.effectiveStatus === 'ACTIVE').length;
  const pending = list.value.filter((item) => item.effectiveStatus === 'PENDING_REVIEW').length;
  return { active, pending };
});

async function load(): Promise<void> {
  loading.value = true;
  error.value = '';
  try {
    const response = await apiGet<{ items: Campaign[]; total: number }>('admin', '/api/campaigns');
    list.value = response.items;
  } catch (err) {
    error.value = errorMessage(err);
  } finally {
    loading.value = false;
  }
}

function statusClass(campaign: Campaign): string {
  return STATUS_CLASS[campaign.effectiveStatus] || 'status-draft';
}

function budgetUsage(campaign: Campaign): number {
  if (!campaign.totalBudgetCents) return 0;
  return percentOf(campaign.spentCents + campaign.reservedCents, campaign.totalBudgetCents);
}

function siteSummaries(campaign: Campaign): { siteId: string; siteName: string; count: number }[] {
  const counts = new Map<string, { siteId: string; siteName: string; count: number }>();
  for (const creative of campaign.creatives) {
    const key = creative.siteId || creative.slotId;
    if (!counts.has(key)) {
      counts.set(key, { siteId: creative.siteId || '', siteName: creative.siteName || '未知站点', count: 0 });
    }
    counts.get(key)!.count += 1;
  }
  return [...counts.values()];
}

onMounted(load);
</script>

<template>
  <div class="admin-page">
    <div class="page-head">
      <div class="page-head-copy">
        <div class="page-head-eyebrow">CAMPAIGNS · 计划与素材</div>
        <h1>{{ isAdmin ? '全部投放计划' : '淘宝宝送审计划（只读）' }}</h1>
        <p>
          {{ isAdmin
            ? '查看淘宝宝电商系统统一推送的计划、素材版本与预算占用；待审核计划可进入审核队列处理。'
            : '这里只读展示淘宝宝电商系统统一推送的计划。广告的创建、修改与提交审核全部在淘宝宝商家后台完成，本账号不直接创建广告。' }}
        </p>
      </div>
      <div class="page-head-actions">
        <RouterLink v-if="isAdmin" to="/admin/reviews" class="btn">审核队列</RouterLink>
        <a v-if="isAdvertiser" :href="`${SITE_ORIGINS.taobaobao}/merchant`" class="btn">前往淘宝宝商家后台</a>
      </div>
    </div>

    <div v-if="isAdvertiser" class="alert-banner info">
      <AdminIcon name="shield" :size="17" />
      <div>广告平台后台只负责审核与投放管理。淘宝宝电商系统是唯一创建、修改和送审入口；这里的计划、素材和报表仅供查看。</div>
    </div>

    <div class="admin-toolbar">
      <label class="field field-grow">
        <span class="field-label">搜索计划</span>
        <span class="search-wrap">
          <AdminIcon name="search" :size="15" />
          <input v-model="search" class="input" type="search" placeholder="计划名称、广告主、主题或素材标题" />
        </span>
      </label>
      <label class="field">
        <span class="field-label">状态</span>
        <select v-model="statusFilter" class="select">
          <option v-for="option in STATUS_OPTIONS" :key="option.value" :value="option.value">{{ option.label }}</option>
        </select>
      </label>
      <div class="toolbar-summary">
        <span><strong>{{ countSummary.active }}</strong> 个投放中</span>
        <span><strong>{{ countSummary.pending }}</strong> 个待审核</span>
        <span>共 {{ list.length }} 个计划</span>
      </div>
    </div>

    <div v-if="loading" class="surface-card loading-table">
      <div v-for="n in 5" :key="n" class="skeleton loading-row" />
    </div>

    <div v-else-if="error" class="inline-error">
      {{ error }}
      <button type="button" class="text-button" @click="load">重新加载</button>
    </div>

    <section v-else class="surface-card">
      <div v-if="filtered.length" class="table-wrap">
        <table class="data-table campaigns-table">
          <thead>
            <tr>
              <th>计划与素材</th>
              <th v-if="isAdmin">广告主</th>
              <th>广告位</th>
              <th>预算与占用</th>
              <th>状态</th>
              <th>投放时段</th>
              <th class="num">操作</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="campaign in filtered" :key="campaign.id">
              <td>
                <RouterLink :to="`/admin/campaigns/${campaign.id}`" class="campaign-name-link">
                  <strong>{{ campaign.name }}</strong>
                  <small>{{ campaign.topicLabel }} · 素材 v{{ campaign.creativeVersion }} · {{ formatDateTime(campaign.updatedAt) }} 更新</small>
                </RouterLink>
              </td>
              <td v-if="isAdmin">
                <span class="advertiser-cell">{{ campaign.advertiserName }}</span>
              </td>
              <td>
                <div class="slot-chips">
                  <span
                    v-for="group in siteSummaries(campaign)"
                    :key="group.siteId"
                    class="chip"
                    :class="`chip-site-${group.siteId === 'taobaobao' ? 'sh' : group.siteId === 'weibobo' ? 'zb' : 'sg'}`"
                  >
                    {{ group.siteName }} ×{{ group.count }}
                  </span>
                  <span class="chip">{{ campaign.slotCount }} 个位置</span>
                </div>
              </td>
              <td>
                <div class="budget-cell">
                  <div class="budget-line">
                    <strong>{{ formatCents(campaign.spentCents) }}</strong>
                    <span>/ {{ formatCents(campaign.totalBudgetCents) }}</span>
                  </div>
                  <div class="progress-bar">
                    <div class="progress-fill" :style="{ width: `${Math.min(100, budgetUsage(campaign))}%` }" />
                  </div>
                  <small v-if="campaign.reservedCents > 0">含预占 {{ formatCents(campaign.reservedCents) }}</small>
                  <small v-else>剩余 {{ formatCents(campaign.remainingCents) }}</small>
                </div>
              </td>
              <td>
                <span class="status-badge" :class="statusClass(campaign)">{{ campaign.effectiveStatusLabel }}</span>
                <div v-if="campaign.reviewStatus === 'REJECTED' && campaign.rejectionNote" class="reject-note">
                  {{ campaign.rejectionNote }}
                </div>
              </td>
              <td class="date-cell">
                <span>{{ formatDate(campaign.startAt) }}</span>
                <small>至 {{ formatDate(campaign.endAt) }}</small>
              </td>
              <td class="num">
                <div class="row-actions">
                  <RouterLink :to="`/admin/campaigns/${campaign.id}`" class="row-link">查看</RouterLink>
                  <template v-if="isAdmin">
                    <RouterLink v-if="campaign.permissions?.canReview" to="/admin/reviews" class="row-link accent">审核</RouterLink>
                  </template>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <div v-else class="admin-empty">
        <AdminIcon name="campaigns" :size="26" />
        <strong>{{ list.length ? '没有符合筛选条件的计划' : '还没有投放计划' }}</strong>
        <span v-if="list.length">尝试清空搜索词或切换状态筛选。</span>
        <span v-else-if="isAdvertiser">淘宝宝电商系统尚未推送任何计划；请商家在淘宝宝商家后台创建并送审。</span>
        <span v-else>淘宝宝电商系统推送计划后会出现在这里。</span>
      </div>
    </section>
  </div>
</template>

<style scoped>
.search-wrap {
  position: relative;
  display: block;
}

.search-wrap svg {
  position: absolute;
  top: 50%;
  left: 12px;
  color: var(--muted);
  transform: translateY(-50%);
}

.search-wrap .input {
  padding-left: 34px;
}

.toolbar-summary {
  display: flex;
  flex-wrap: wrap;
  gap: 7px 16px;
  margin-left: auto;
  padding: 0 4px 8px;
  color: var(--muted);
  font-size: 11px;
}

.toolbar-summary strong {
  color: var(--ink);
  font-weight: 650;
}

.loading-table {
  display: grid;
  gap: 12px;
  padding: 22px;
}

.loading-row {
  height: 58px;
}

.campaigns-table th:first-child,
.campaigns-table td:first-child {
  min-width: 230px;
  padding-left: 22px;
}

.campaigns-table th:last-child,
.campaigns-table td:last-child {
  padding-right: 22px;
}

.campaign-name-link {
  display: flex;
  flex-direction: column;
  gap: 4px;
  color: var(--ink);
}

.campaign-name-link strong {
  font-size: 13px;
  font-weight: 650;
  line-height: 1.4;
}

.campaign-name-link small {
  color: var(--muted);
  font-size: 10.5px;
}

.campaign-name-link:hover strong {
  color: var(--accent);
}

.advertiser-cell {
  font-size: 11.5px;
  color: var(--ink-soft);
}

.slot-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  max-width: 230px;
}

.budget-cell {
  min-width: 160px;
  max-width: 220px;
}

.budget-line {
  display: flex;
  align-items: baseline;
  gap: 5px;
  font-family: var(--font-mono);
  font-size: 10.5px;
  white-space: nowrap;
}

.budget-line strong {
  color: var(--ink);
  font-weight: 650;
}

.budget-line span {
  color: var(--muted);
}

.budget-cell .progress-bar {
  height: 4px;
  margin: 7px 0 5px;
}

.budget-cell small {
  color: var(--muted);
  font-size: 10px;
}

.reject-note {
  max-width: 210px;
  margin-top: 7px;
  color: var(--muted);
  font-size: 10px;
  line-height: 1.5;
}

.date-cell {
  display: flex;
  flex-direction: column;
  gap: 3px;
  white-space: nowrap;
  font-size: 11px;
}

.date-cell small {
  color: var(--muted);
  font-size: 10px;
}

.row-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 5px 9px;
  min-width: 110px;
}

.row-link {
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--muted);
  font-size: 11px;
  font-weight: 600;
  white-space: nowrap;
}

.row-link:hover,
.row-link.accent {
  color: var(--accent);
}

.row-link:disabled {
  opacity: 0.5;
}

.text-button {
  margin-left: 10px;
  padding: 0;
  border: 0;
  background: transparent;
  color: inherit;
  font-weight: 700;
  text-decoration: underline;
}
</style>
