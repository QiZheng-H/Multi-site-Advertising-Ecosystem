<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { Campaign, DashboardResponse, ReportMetricRow } from '../types';
import { apiGet, errorMessage } from '../lib/api';
import { authStore } from '../lib/auth';
import {
  formatCents,
  formatCpc,
  formatDateTime,
  formatNumber,
  formatPct,
  percentOf,
} from '../lib/format';
import { ROLE_LABELS } from '../lib/siteConfig';
import AdminIcon from '../components/AdminIcon.vue';
import TrendChart from '../components/TrendChart.vue';

const route = useRoute();
const router = useRouter();
const data = ref<DashboardResponse | null>(null);
const loading = ref(true);
const error = ref('');

const user = computed(() => authStore.contexts.admin.session?.user || null);
const role = computed(() => user.value?.role || 'reader');
const denied = computed(() => route.query.denied === '1');

function num(key: string): number {
  const value = data.value?.metrics?.[key];
  return typeof value === 'number' ? value : 0;
}

function flag(key: string): boolean {
  return data.value?.metrics?.[key] === true;
}

const budgetTotal = computed(() => num('totalBudgetCents'));
const budgetSpent = computed(() => num('spentCents'));
const budgetReserved = computed(() => num('reservedCents'));
const budgetRemaining = computed(() => Math.max(0, budgetTotal.value - budgetSpent.value - budgetReserved.value));
const budgetUsedPercent = computed(() =>
  budgetTotal.value > 0 ? percentOf(budgetSpent.value + budgetReserved.value, budgetTotal.value) : 0,
);

interface KpiCard {
  label: string;
  value: string;
  unit?: string;
  sub: string;
  icon: string;
  tone: string;
  warn?: boolean;
}

const cards = computed<KpiCard[]>(() => {
  if (role.value === 'admin') {
    return [
      {
        label: '今日广告请求',
        value: formatNumber(num('todayRequests')),
        sub: `其中 ${formatNumber(num('todayFilledRequests'))} 次返回付费素材`,
        icon: 'target',
        tone: 'blue',
      },
      {
        label: '付费填充率',
        value: formatPct(num('fillRate')),
        sub: '已返回付费创意的请求占比',
        icon: 'check',
        tone: 'teal',
      },
      {
        label: '今日有效曝光',
        value: formatNumber(num('todayImpressions')),
        sub: '可见满 1 秒的确认曝光',
        icon: 'eye',
        tone: 'indigo',
      },
      {
        label: '今日点击',
        value: formatNumber(num('todayClicks')),
        sub: `点击率 ${formatPct(num('todayCtr'))}`,
        icon: 'click',
        tone: 'rose',
      },
      {
        label: '今日有效花费',
        value: formatCents(num('todaySpendCents')),
        sub: `平均点击成本 ${formatCpc(num('todayAvgCpcCents'))}`,
        icon: 'coins',
        tone: 'amber',
      },
      {
        label: '等待审核',
        value: formatNumber(num('pendingReviewCount')),
        sub: `投放中 ${num('activeCampaignCount')} · 已暂停 ${num('pausedCampaignCount')}`,
        icon: 'reviews',
        tone: 'violet',
        warn: num('pendingReviewCount') > 0,
      },
    ];
  }
  if (role.value === 'advertiser') {
    return [
      {
        label: '今日有效曝光',
        value: formatNumber(num('todayImpressions')),
        sub: '同一投放编号只确认一次',
        icon: 'eye',
        tone: 'indigo',
      },
      {
        label: '今日点击',
        value: formatNumber(num('todayClicks')),
        sub: `点击率 ${formatPct(num('todayCtr'))}`,
        icon: 'click',
        tone: 'rose',
      },
      {
        label: '今日花费',
        value: formatCents(num('todaySpendCents')),
        sub: `平均点击成本 ${formatCpc(num('todayAvgCpcCents'))}`,
        icon: 'coins',
        tone: 'amber',
      },
      {
        label: '投放中计划',
        value: formatNumber(num('activeCampaignCount')),
        sub: `待开始 ${num('scheduledCampaignCount')} · 已暂停 ${num('pausedCampaignCount')}`,
        icon: 'campaigns',
        tone: 'teal',
      },
      {
        label: '等待审核',
        value: formatNumber(num('pendingReviewCount')),
        sub: '通过后才会进入推荐候选',
        icon: 'reviews',
        tone: 'violet',
        warn: num('pendingReviewCount') > 0,
      },
      {
        label: '预算占用',
        value: `${budgetUsedPercent.value.toFixed(1)}%`,
        sub: `总预算 ${formatCents(budgetTotal.value)}`,
        icon: 'wallet',
        tone: 'blue',
        warn: budgetUsedPercent.value > 85,
      },
    ];
  }
  return [
    {
      label: '今日广告请求',
      value: formatNumber(num('todayRequests')),
      sub: `付费填充 ${formatNumber(num('todayFilledRequests'))} 次 · ${formatPct(num('fillRate'))}`,
      icon: 'target',
      tone: 'blue',
    },
    {
      label: '本站有效曝光',
      value: formatNumber(num('todayImpressions')),
      sub: '曝光 ¥0.02 / 首次点击 ¥0.20，双计费',
      icon: 'eye',
      tone: 'indigo',
    },
    {
      label: '本站点击',
      value: formatNumber(num('todayClicks')),
      sub: `点击率 ${formatPct(num('todayCtr'))}`,
      icon: 'click',
      tone: 'rose',
    },
    {
      label: '今日展示花费',
      value: formatCents(num('todaySpendCents')),
      sub: `平均点击成本 ${formatCpc(num('todayAvgCpcCents'))}`,
      icon: 'coins',
      tone: 'amber',
    },
    {
      label: '今日媒体分成',
      value: formatCents(num('todayMediaShareCents')),
      sub: `模拟比例 70% · 平台 ${formatCents(num('todayPlatformShareCents'))}`,
      icon: 'wallet',
      tone: 'teal',
    },
    {
      label: '启用广告位',
      value: formatNumber(num('enabledSlots')),
      sub: `共 ${num('totalSlots')} 个已登记位置`,
      icon: 'sites',
      tone: 'violet',
    },
  ];
});

const trend = computed(() => data.value?.trend || []);
const reconciliation = computed(() => data.value?.reconciliation || null);
const pending = computed<Campaign[]>(() => data.value?.pendingCampaigns || []);
const breakdownRows = computed<ReportMetricRow[]>(() => data.value?.breakdown?.rows || []);
const breakdownGroup = computed(() => data.value?.breakdown?.groupBy || 'site');
const roleLabel = computed(() => ROLE_LABELS[role.value] || '用户');

const heading = computed(() => {
  if (role.value === 'admin') return '今日投放总览';
  if (role.value === 'advertiser') return `${data.value?.organization?.name || '淘宝宝'} · 送审数据只读概览`;
  return `${data.value?.site?.name || '本站'} · 站长工作台`;
});

const insightText = computed(() => {
  if (role.value === 'admin') return '从请求、填充、曝光到扣费，所有数字都由服务端账本给出；所有金额统一按整数分记录。';
  if (role.value === 'advertiser') return '广告由淘宝宝电商系统统一创建、修改和送审；这里只读查看审核结果与投放数据。计划审核通过且预算、频次、时段满足条件时才会参与推荐。';
  return '这里只显示本站的汇总数据。媒体分成按站点每日有效花费的 70% 模拟，先汇总再取整到分。';
});

const breakdownTitle = computed(() => {
  if (breakdownGroup.value === 'site') return '近 7 天站点表现';
  if (breakdownGroup.value === 'campaign') return '近 7 天计划表现';
  if (breakdownGroup.value === 'slot') return '近 7 天广告位表现';
  if (breakdownGroup.value === 'creative') return '近 7 天素材表现';
  return '近 7 天表现';
});

const breakdownHead = computed(() => {
  if (breakdownGroup.value === 'site') return '站点';
  if (breakdownGroup.value === 'campaign') return '投放计划';
  if (breakdownGroup.value === 'slot') return '广告位';
  if (breakdownGroup.value === 'day') return '日期';
  return '维度';
});

const sharePercent = computed(() => data.value?.breakdown?.totals?.mediaSharePercent || 70);

function campaignLink(campaign: Campaign): string {
  return role.value === 'admin' ? '/admin/reviews' : `/admin/campaigns/${campaign.id}`;
}

async function load(): Promise<void> {
  loading.value = true;
  error.value = '';
  try {
    data.value = await apiGet<DashboardResponse>('admin', '/api/dashboard');
  } catch (err) {
    error.value = errorMessage(err);
  } finally {
    loading.value = false;
  }
}

function dismissDenied(): void {
  const query = { ...route.query };
  delete query.denied;
  router.replace({ path: route.path, query });
}

onMounted(load);
</script>

<template>
  <div class="admin-page dashboard-page">
    <div v-if="denied" class="alert-banner">
      <AdminIcon name="shield" :size="17" />
      <div>
        当前账号的角色不能访问刚刚请求的页面，已返回工作台。
        <button type="button" class="inline-link" @click="dismissDenied">知道了</button>
      </div>
    </div>

    <div class="page-head">
      <div class="page-head-copy">
        <div class="page-head-eyebrow">WORKBENCH · {{ roleLabel }}</div>
        <h1>{{ heading }}</h1>
        <p>{{ insightText }}</p>
      </div>
      <div class="page-head-actions">
        <template v-if="role === 'admin'">
          <RouterLink to="/admin/lab" class="btn btn-primary">
            <AdminIcon name="lab" :size="16" /> 打开投放实验室
          </RouterLink>
          <RouterLink to="/admin/reviews" class="btn">审核队列</RouterLink>
        </template>
        <template v-else-if="role === 'advertiser'">
          <RouterLink to="/admin/campaigns" class="btn btn-primary">
            <AdminIcon name="campaigns" :size="16" /> 查看送审计划
          </RouterLink>
          <RouterLink to="/admin/reports" class="btn">查看数据报表</RouterLink>
        </template>
        <template v-else>
          <RouterLink to="/admin/reports" class="btn btn-primary">查看本站报表</RouterLink>
          <RouterLink to="/admin/sites" class="btn">管理广告位</RouterLink>
        </template>
      </div>
    </div>

    <div v-if="loading" class="kpi-grid">
      <div v-for="n in 6" :key="n" class="skeleton dash-skeleton" />
    </div>

    <div v-else-if="error" class="inline-error">
      {{ error }}
      <button type="button" class="text-button" @click="load">重新加载</button>
    </div>

    <template v-else-if="data">
      <div class="kpi-grid">
        <article v-for="card in cards" :key="card.label" class="kpi-card" :class="[`tone-${card.tone}`, { 'is-warn': card.warn }]">
          <div class="kpi-top">
            <span class="kpi-label">{{ card.label }}</span>
            <span class="kpi-icon">
              <AdminIcon :name="card.icon" :size="15" />
            </span>
          </div>
          <div class="kpi-value">{{ card.value }}</div>
          <div class="kpi-sub" :class="{ warn: card.warn }">
            <span>{{ card.sub }}</span>
          </div>
        </article>
      </div>

      <div class="dashboard-split">
        <section class="surface-card trend-card">
          <div class="section-card-head">
            <div>
              <h2>近 7 天投放趋势</h2>
              <p>按北京时间统计有效曝光与有效点击，仅计算已确认曝光的投放。</p>
            </div>
            <RouterLink to="/admin/reports" class="section-link">查看明细 →</RouterLink>
          </div>
          <div class="section-card-body">
            <TrendChart :data="trend" />
          </div>
        </section>

        <section v-if="role === 'admin' && reconciliation" class="surface-card side-card">
          <div class="section-card-head">
            <div>
              <h2>账本对账</h2>
              <p>{{ formatDateTime(reconciliation.checkedAt) }} 实时核对</p>
            </div>
            <span class="status-badge" :class="reconciliation.consistent ? 'status-active' : 'status-rejected'">
              {{ reconciliation.consistent ? '账本一致' : '需要检查' }}
            </span>
          </div>
          <div class="section-card-body">
            <div class="ledger-hero">
              <div>
                <span>已花费与扣款流水</span>
                <strong>{{ formatCents(reconciliation.totals.campaignSpentCents) }}</strong>
              </div>
              <AdminIcon name="shield" :size="28" />
            </div>
            <div class="ledger-rows">
              <div>
                <span>计划已花费</span>
                <strong>{{ formatCents(reconciliation.totals.campaignSpentCents) }}</strong>
              </div>
              <div>
                <span>计费流水合计</span>
                <strong>{{ formatCents(reconciliation.totals.ledgerCents) }}</strong>
              </div>
              <div>
                <span>尚未确认的预占</span>
                <strong>{{ formatCents(reconciliation.totals.campaignReservedCents) }}</strong>
              </div>
              <div>
                <span>待确认投放数</span>
                <strong>{{ formatNumber(reconciliation.totals.pendingDeliveries) }}</strong>
              </div>
              <div>
                <span>唯一扣款流水数</span>
                <strong>{{ formatNumber(reconciliation.totals.ledgerEntries) }}</strong>
              </div>
            </div>
            <div v-if="reconciliation.issues.length" class="ledger-issues">
              <div v-for="issue in reconciliation.issues" :key="issue.message">· {{ issue.message }}</div>
            </div>
            <p class="ledger-note">
              每个投放编号最多对应一笔确认扣款；已花费、预占与流水随时可校对。
            </p>
          </div>
        </section>

        <section v-else-if="role === 'advertiser'" class="surface-card side-card">
          <div class="section-card-head">
            <div>
              <h2>预算脉搏</h2>
              <p>总预算、已花费与有效预占</p>
            </div>
            <span class="status-badge" :class="budgetUsedPercent > 85 ? 'status-pending' : 'status-active'">
              占用 {{ budgetUsedPercent.toFixed(1) }}%
            </span>
          </div>
          <div class="section-card-body">
            <div class="budget-hero">
              <span>剩余可用</span>
              <strong>{{ formatCents(budgetRemaining) }}</strong>
              <small>总预算 {{ formatCents(budgetTotal) }}</small>
            </div>
            <div class="budget-bar">
              <div class="progress-bar">
                <div class="progress-fill" :class="{ warn: budgetUsedPercent > 85 }" :style="{ width: `${budgetUsedPercent}%` }" />
              </div>
            </div>
            <div class="ledger-rows">
              <div>
                <span>已花费</span>
                <strong>{{ formatCents(budgetSpent) }}</strong>
              </div>
              <div>
                <span>有效预占</span>
                <strong>{{ formatCents(budgetReserved) }}</strong>
              </div>
              <div>
                <span>当前可投计划</span>
                <strong>{{ num('activeCampaignCount') }} 个</strong>
              </div>
            </div>
            <RouterLink to="/admin/campaigns" class="side-link">查看淘宝宝送审计划 →</RouterLink>
          </div>
        </section>

        <section v-else-if="role === 'publisher'" class="surface-card side-card">
          <div class="section-card-head">
            <div>
              <h2>媒体分成估算</h2>
              <p>{{ data.site?.name || '本站' }} · 今日有效花费</p>
            </div>
            <span class="status-badge status-active">{{ sharePercent }}% 分成</span>
          </div>
          <div class="section-card-body">
            <div class="budget-hero">
              <span>今日媒体分成</span>
              <strong>{{ formatCents(num('todayMediaShareCents')) }}</strong>
              <small>平台分成 {{ formatCents(num('todayPlatformShareCents')) }}</small>
            </div>
            <div class="ledger-rows">
              <div>
                <span>今日展示花费</span>
                <strong>{{ formatCents(num('todaySpendCents')) }}</strong>
              </div>
              <div>
                <span>请求与填充</span>
                <strong>{{ num('todayRequests') }} / {{ num('todayFilledRequests') }}</strong>
              </div>
              <div>
                <span>填充率</span>
                <strong>{{ formatPct(num('fillRate')) }}</strong>
              </div>
            </div>
            <p class="ledger-note">
              分成按站点每日实际花费的 {{ sharePercent }}% 模拟，先按站点汇总再取整到分，余数归平台。
            </p>
            <RouterLink to="/admin/reports" class="side-link">打开本站报表 →</RouterLink>
          </div>
        </section>
      </div>

      <div class="dashboard-lower" :class="{ single: role === 'publisher' }">
        <section v-if="role !== 'publisher'" class="surface-card pending-card">
          <div class="section-card-head">
            <div>
              <h2>{{ role === 'admin' ? '等待审核的计划' : '等待审核的我方计划' }}</h2>
              <p>{{ pending.length ? '通过审核后计划才会进入推荐候选。' : '当前没有待审核计划。' }}</p>
            </div>
            <RouterLink v-if="role === 'admin'" to="/admin/reviews" class="section-link">审核队列 →</RouterLink>
            <RouterLink v-else to="/admin/campaigns" class="section-link">全部计划 →</RouterLink>
          </div>
          <div class="section-card-body">
            <div v-if="pending.length" class="pending-list">
              <RouterLink
                v-for="campaign in pending"
                :key="campaign.id"
                :to="campaignLink(campaign)"
                class="pending-row"
              >
                <span class="pending-icon"><AdminIcon name="campaigns" :size="16" /></span>
                <div class="pending-copy">
                  <strong>{{ campaign.name }}</strong>
                  <small>{{ campaign.advertiserName }} · {{ campaign.topicLabel }} · 更新于 {{ formatDateTime(campaign.updatedAt) }}</small>
                </div>
                <div class="pending-budget">
                  <span>{{ formatCents(campaign.totalBudgetCents) }}</span>
                  <small>{{ campaign.slotCount }} 个广告位</small>
                </div>
                <AdminIcon name="chevron" :size="16" />
              </RouterLink>
            </div>
            <div v-else class="admin-empty">
              <AdminIcon name="check" :size="24" />
              <strong>审核队列是空的</strong>
              <span>淘宝宝电商系统推送新计划或修改已通过计划后，会出现在这里。</span>
            </div>
          </div>
        </section>

        <section class="surface-card breakdown-card">
          <div class="section-card-head">
            <div>
              <h2>{{ breakdownTitle }}</h2>
              <p>{{ data.range.from }} 至 {{ data.range.to }} · 总计 {{ formatNumber(data.breakdown.totals.impressions) }} 次有效曝光</p>
            </div>
            <RouterLink to="/admin/reports" class="section-link">完整报表 →</RouterLink>
          </div>
          <div class="section-card-body">
            <div v-if="breakdownRows.length" class="table-wrap">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>{{ breakdownHead }}</th>
                    <th class="num">有效曝光</th>
                    <th class="num">点击</th>
                    <th class="num">点击率</th>
                    <th class="num">花费</th>
                    <th v-if="breakdownGroup === 'site'" class="num">媒体分成</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="row in breakdownRows" :key="row.key">
                    <td class="strong">{{ row.label }}</td>
                    <td class="num">{{ formatNumber(row.impressions) }}</td>
                    <td class="num">{{ formatNumber(row.clicks) }}</td>
                    <td class="num">{{ formatPct(row.ctr) }}</td>
                    <td class="num">{{ formatCents(row.spendCents) }}</td>
                    <td v-if="breakdownGroup === 'site'" class="num">{{ formatCents(row.mediaShareCents) }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <div v-else class="admin-empty">
              <AdminIcon name="reports" :size="24" />
              <strong>还没有可汇总的展示数据</strong>
              <span>先在内容站产生一次有效的广告曝光，或打开投放实验室预览候选广告。</span>
            </div>
          </div>
        </section>
      </div>
    </template>
  </div>
</template>

<style scoped>
.dashboard-page {
  gap: 20px;
}

.dash-skeleton {
  height: 146px;
  border-radius: 17px;
}

.kpi-card.tone-blue .kpi-icon {
  background: rgba(63, 87, 232, 0.11);
  color: #3f57e8;
}

.kpi-card.tone-teal .kpi-icon {
  background: rgba(12, 152, 137, 0.12);
  color: #0b8d7f;
}

.kpi-card.tone-indigo .kpi-icon {
  background: rgba(88, 101, 242, 0.12);
  color: #4f5ee8;
}

.kpi-card.tone-rose .kpi-icon {
  background: rgba(215, 84, 100, 0.11);
  color: #c54d5b;
}

.kpi-card.tone-amber .kpi-icon {
  background: rgba(191, 122, 24, 0.13);
  color: #b47117;
}

.kpi-card.tone-violet .kpi-icon {
  background: rgba(135, 95, 208, 0.12);
  color: #7e58c3;
}

.kpi-card.is-warn {
  border-color: color-mix(in srgb, var(--warning) 30%, var(--line));
}

.dashboard-split {
  display: grid;
  grid-template-columns: minmax(0, 1.42fr) minmax(290px, 0.72fr);
  gap: 16px;
  align-items: stretch;
}

.trend-card,
.side-card {
  min-width: 0;
}

.side-card .section-card-body {
  display: flex;
  flex-direction: column;
  height: calc(100% - 70px);
}

.ledger-hero,
.budget-hero {
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 16px 17px 15px;
  border-radius: 14px;
  background:
    radial-gradient(circle at 95% 0%, rgba(18, 167, 150, 0.18), transparent 42%),
    var(--surface-2);
}

.ledger-hero {
  flex-direction: row;
  align-items: center;
  justify-content: space-between;
  gap: 15px;
}

.ledger-hero span,
.budget-hero span {
  color: var(--muted);
  font-size: 11px;
}

.ledger-hero strong,
.budget-hero strong {
  display: block;
  margin-top: 3px;
  color: var(--ink);
  font-size: 27px;
  font-weight: 750;
  line-height: 1.1;
  letter-spacing: -0.03em;
}

.ledger-hero svg {
  color: var(--accent-2);
  opacity: 0.75;
}

.budget-hero small {
  margin-top: 4px;
  color: var(--muted);
  font-size: 10.5px;
}

.budget-bar {
  margin: 14px 0 3px;
}

.budget-bar .progress-bar {
  height: 6px;
}

.ledger-rows {
  display: grid;
  gap: 0;
  margin-top: 12px;
}

.ledger-rows > div {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: 15px;
  padding: 8px 0;
  border-bottom: 1px solid var(--line);
  font-size: 12px;
}

.ledger-rows span {
  color: var(--muted);
}

.ledger-rows strong {
  color: var(--ink);
  font-weight: 600;
  text-align: right;
}

.ledger-note {
  margin-top: 13px;
  color: var(--muted);
  font-size: 10.5px;
  line-height: 1.65;
}

.ledger-issues {
  margin-top: 10px;
  padding: 9px 11px;
  border-radius: 9px;
  background: rgba(204, 64, 64, 0.08);
  color: #9b3636;
  font-size: 10.5px;
  line-height: 1.6;
}

.side-link {
  display: inline-block;
  margin-top: auto;
  padding-top: 16px;
  color: var(--accent);
  font-size: 11.5px;
  font-weight: 650;
}

.dashboard-lower {
  display: grid;
  grid-template-columns: minmax(0, 0.82fr) minmax(0, 1.18fr);
  gap: 16px;
  align-items: start;
}

.dashboard-lower.single {
  grid-template-columns: 1fr;
}

.pending-list {
  display: grid;
}

.pending-row {
  display: flex;
  align-items: center;
  gap: 11px;
  padding: 12px 0;
  border-bottom: 1px solid var(--line);
  color: var(--ink);
}

.pending-row:last-child {
  border-bottom: 0;
}

.pending-row:hover .pending-copy strong {
  color: var(--accent);
}

.pending-icon {
  display: grid;
  place-items: center;
  flex: 0 0 35px;
  width: 35px;
  height: 35px;
  border-radius: 10px;
  background: var(--accent-soft);
  color: var(--accent);
}

.pending-copy {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-width: 0;
  gap: 3px;
}

.pending-copy strong {
  overflow: hidden;
  font-size: 12.5px;
  font-weight: 650;
  text-overflow: ellipsis;
  white-space: nowrap;
  transition: color 0.2s;
}

.pending-copy small {
  overflow: hidden;
  color: var(--muted);
  font-size: 10.5px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.pending-budget {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  flex: 0 0 auto;
  gap: 2px;
}

.pending-budget span {
  color: var(--ink);
  font-family: var(--font-mono);
  font-size: 11px;
  font-weight: 600;
}

.pending-budget small {
  color: var(--muted);
  font-size: 10px;
}

.inline-link,
.text-button {
  padding: 0;
  border: 0;
  background: transparent;
  color: inherit;
  font-weight: 700;
  text-decoration: underline;
}

.text-button {
  margin-left: 10px;
}

@media (max-width: 1180px) {
  .dashboard-split {
    grid-template-columns: 1fr;
  }

  .dashboard-lower {
    grid-template-columns: 1fr;
  }
}

@media (max-width: 700px) {
  .pending-budget {
    display: none;
  }

  .pending-copy strong {
    white-space: normal;
  }
}
</style>
