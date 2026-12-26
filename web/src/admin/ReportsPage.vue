<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';
import type { Campaign, MetaResponse, ReportMetricRow, ReportResponse, Role, SlotInfo } from '../types';
import { apiGet, errorMessage, queryString } from '../lib/api';
import { authStore } from '../lib/auth';
import {
  addDays,
  formatCents,
  formatCpc,
  formatDateTime,
  formatNumber,
  formatPct,
  todayBeijing,
} from '../lib/format';
import AdminIcon from '../components/AdminIcon.vue';

interface SiteOption {
  id: string;
  name: string;
}

const route = useRoute();
const user = computed(() => authStore.contexts.admin.session?.user || null);
const role = computed<Role>(() => (user.value?.role as Role) || 'reader');
const isPublisher = computed(() => role.value === 'publisher');

const loading = ref(true);
const reportLoading = ref(false);
const error = ref('');
const meta = ref<MetaResponse | null>(null);
const campaigns = ref<Campaign[]>([]);
const report = ref<ReportResponse | null>(null);

const today = todayBeijing();
const from = ref(addDays(today, -6));
const to = ref(today);
const siteId = ref<string>(isPublisher.value ? user.value?.siteId || '' : (route.query.siteId as string) || '');
const slotId = ref<string>((route.query.slotId as string) || '');
const campaignId = ref<string>((route.query.campaignId as string) || '');
const groupBy = ref<string>(isPublisher.value ? 'slot' : 'site');
const activePreset = ref('7d');

const GROUP_LABELS: Record<string, string> = {
  site: '站点',
  slot: '广告位',
  campaign: '计划',
  creative: '素材',
  day: '日期',
};

const roleGroupOptions = computed(() => (isPublisher.value ? ['site', 'slot', 'day'] : ['site', 'slot', 'campaign', 'creative', 'day']));
const sites = computed<SiteOption[]>(() => meta.value?.sites || []);
const allSlots = computed<SlotInfo[]>(() => meta.value?.slots || []);
const slotOptions = computed<SlotInfo[]>(() => {
  if (siteId.value) return allSlots.value.filter((slot) => slot.siteId === siteId.value);
  return allSlots.value;
});
const visibleCampaigns = computed(() => campaigns.value);

const totals = computed(() => report.value?.totals || null);
const rows = computed<ReportMetricRow[]>(() => report.value?.rows || []);
const activeSiteName = computed(() => sites.value.find((site) => site.id === siteId.value)?.name || siteId.value);
const activeSlotName = computed(() => allSlots.value.find((slot) => slot.id === slotId.value)?.name || slotId.value);
const activeCampaignName = computed(() => campaigns.value.find((campaign) => String(campaign.id) === campaignId.value)?.name || campaignId.value);
const scopeText = computed(() => {
  if (isPublisher.value) return `${user.value?.siteName || '本站'} · 仅本站数据`;
  if (role.value === 'advertiser') return `${user.value?.organizationName || '本方'} · 仅本方计划`;
  return '平台全局数据';
});

const tableTitle = computed(() => {
  if (groupBy.value === 'creative') return '素材明细';
  if (groupBy.value === 'campaign') return '计划明细';
  if (groupBy.value === 'slot') return '广告位明细';
  if (groupBy.value === 'day') return '每日趋势';
  return '站点表现';
});

const tableDimension = computed(() => GROUP_LABELS[groupBy.value] || '维度');
const canDrill = computed(() => {
  if (groupBy.value === 'site' || groupBy.value === 'slot') return true;
  return groupBy.value === 'campaign' && !isPublisher.value;
});

const sourceSitesText = (row: ReportResponse['interestSources'][number]): string => {
  if (!row.sourceSites.length) return row.sourceLabel;
  return row.sourceSites.map((site) => site.name).join(' + ');
};

function canDrillRow(): boolean {
  return canDrill.value && rows.value.length > 0;
}

function drill(row: ReportMetricRow): void {
  if (!canDrill.value) return;
  if (groupBy.value === 'site' && row.siteId) {
    siteId.value = row.siteId;
    slotId.value = '';
    campaignId.value = '';
    groupBy.value = 'slot';
  } else if (groupBy.value === 'slot' && row.slotId) {
    slotId.value = row.slotId;
    if (isPublisher.value) {
      groupBy.value = 'day';
    } else {
      campaignId.value = '';
      groupBy.value = 'campaign';
    }
  } else if (groupBy.value === 'campaign' && row.campaignId) {
    campaignId.value = String(row.campaignId);
    groupBy.value = 'creative';
  }
  void loadReport();
}

function makePreset(days: number): void {
  activePreset.value = days === 0 ? 'today' : days === 6 ? '7d' : days === 29 ? '30d' : 'custom';
  to.value = todayBeijing();
  from.value = addDays(to.value, -Math.max(0, days));
  void loadReport();
}

function onDateChange(): void {
  activePreset.value = 'custom';
  if (from.value > to.value) {
    error.value = '开始日期不能晚于结束日期。';
    return;
  }
  error.value = '';
  void loadReport();
}

function onSiteFilterChange(): void {
  if (slotId.value && !slotOptions.value.some((slot) => slot.id === slotId.value)) slotId.value = '';
  void loadReport();
}

function clearSite(): void {
  siteId.value = '';
  slotId.value = '';
  void loadReport();
}

function clearSlot(): void {
  slotId.value = '';
  void loadReport();
}

function clearCampaign(): void {
  campaignId.value = '';
  void loadReport();
}

function switchGroup(value: string): void {
  if (groupBy.value === value) return;
  groupBy.value = value;
  void loadReport();
}

async function loadReport(): Promise<void> {
  reportLoading.value = true;
  error.value = '';
  try {
    const query = queryString({
      from: from.value,
      to: to.value,
      groupBy: groupBy.value,
      siteId: isPublisher.value ? undefined : siteId.value || undefined,
      slotId: slotId.value || undefined,
      campaignId: isPublisher.value ? undefined : campaignId.value || undefined,
    });
    report.value = await apiGet<ReportResponse>('admin', `/api/reports${query}`);
  } catch (err) {
    error.value = errorMessage(err);
  } finally {
    reportLoading.value = false;
  }
}

async function init(): Promise<void> {
  loading.value = true;
  error.value = '';
  try {
    const metaResponse = await apiGet<MetaResponse>('admin', '/api/meta');
    meta.value = metaResponse;
    if (!['site', 'slot', 'campaign', 'creative', 'day'].includes(groupBy.value)) groupBy.value = 'site';
    if (isPublisher.value) siteId.value = user.value?.siteId || '';
    if (!isPublisher.value) {
      const campaignResponse = await apiGet<{ items: Campaign[] }>('admin', '/api/campaigns');
      campaigns.value = campaignResponse.items;
      if (campaignId.value && !campaigns.value.some((campaign) => String(campaign.id) === campaignId.value)) {
        campaignId.value = '';
      }
    }
    if (groupBy.value === 'site' && siteId.value && !slotId.value) {
      // Keep the initial site filter; no automatic drill until the user clicks a row.
    }
    await loadReport();
  } catch (err) {
    error.value = errorMessage(err);
  } finally {
    loading.value = false;
  }
}

onMounted(init);
</script>

<template>
  <div class="admin-page reports-page">
    <div class="page-head">
      <div class="page-head-copy">
        <div class="page-head-eyebrow">REPORTS · 结算数据</div>
        <h1>数据报表</h1>
        <p>
          所有指标都由有效曝光与首次有效点击两条扣款流水汇总（每条投放至多一条曝光账本、一条点击账本），可按站点、广告位、计划、素材与日期下钻；金额统一以整数分记录。
        </p>
      </div>
      <div class="page-head-actions reports-meta">
        <span class="scope-pill"><AdminIcon name="shield" :size="14" /> {{ scopeText }}</span>
        <span v-if="report" class="refresh-time">统计更新：{{ formatDateTime(report.generatedAt) }}</span>
      </div>
    </div>

    <div v-if="loading" class="report-loading">
      <div v-for="n in 6" :key="n" class="skeleton report-skeleton-kpi" />
      <div class="skeleton report-skeleton-card" />
    </div>

    <div v-else-if="!report" class="inline-error">
      {{ error }}
      <button type="button" class="text-button" @click="init">重新加载</button>
    </div>

    <template v-else>
      <div class="report-kpis">
        <article class="kpi-card">
          <div class="kpi-top"><span class="kpi-label">有效曝光</span><span class="kpi-icon"><AdminIcon name="eye" :size="15" /></span></div>
          <div class="kpi-value">{{ formatNumber(totals?.impressions) }}</div>
          <div class="kpi-sub">{{ from }} 至 {{ to }} · 已确认曝光</div>
        </article>
        <article class="kpi-card">
          <div class="kpi-top"><span class="kpi-label">有效点击</span><span class="kpi-icon icon-click"><AdminIcon name="click" :size="15" /></span></div>
          <div class="kpi-value">{{ formatNumber(totals?.clicks) }}</div>
          <div class="kpi-sub">每次有效曝光最多归因一次点击</div>
        </article>
        <article class="kpi-card">
          <div class="kpi-top"><span class="kpi-label">点击率</span><span class="kpi-icon icon-ctr"><AdminIcon name="target" :size="15" /></span></div>
          <div class="kpi-value">{{ formatPct(totals?.ctr) }}</div>
          <div class="kpi-sub">有效点击 ÷ 有效曝光，零曝光显示“—”</div>
        </article>
        <article class="kpi-card">
          <div class="kpi-top"><span class="kpi-label">花费</span><span class="kpi-icon icon-spend"><AdminIcon name="coins" :size="15" /></span></div>
          <div class="kpi-value">{{ formatCents(totals?.spendCents) }}</div>
          <div class="kpi-sub">曝光 {{ formatCents(totals?.impressionSpendCents) }} + 点击 {{ formatCents(totals?.clickSpendCents) }} = {{ formatCents(totals?.ledgerCents) }}</div>
        </article>
        <article class="kpi-card">
          <div class="kpi-top"><span class="kpi-label">平均点击成本</span><span class="kpi-icon icon-cpc"><AdminIcon name="wallet" :size="15" /></span></div>
          <div class="kpi-value">{{ formatCpc(totals?.avgCpcCents) }}</div>
          <div class="kpi-sub">花费 ÷ 有效点击，点击为零显示“—”</div>
        </article>
        <article class="kpi-card">
          <div class="kpi-top"><span class="kpi-label">媒体分成（{{ totals?.mediaSharePercent || 70 }}%）</span><span class="kpi-icon icon-share"><AdminIcon name="users" :size="15" /></span></div>
          <div class="kpi-value">{{ formatCents(totals?.mediaShareCents) }}</div>
          <div class="kpi-sub">平台留存 {{ formatCents(totals?.platformShareCents) }} · 按站/日先汇总再取整</div>
        </article>
      </div>

      <section class="surface-card filter-card">
        <div class="filter-presets">
          <span class="filter-label">时间范围</span>
          <button type="button" class="preset-chip" :class="{ active: activePreset === 'today' }" @click="makePreset(0)">今天</button>
          <button type="button" class="preset-chip" :class="{ active: activePreset === '7d' }" @click="makePreset(6)">近 7 天</button>
          <button type="button" class="preset-chip" :class="{ active: activePreset === '30d' }" @click="makePreset(29)">近 30 天</button>
        </div>
        <div class="filter-row">
          <label class="field">
            <span class="field-label">开始日期</span>
            <input v-model="from" type="date" class="input" :max="to" @change="onDateChange" />
          </label>
          <label class="field">
            <span class="field-label">结束日期</span>
            <input v-model="to" type="date" class="input" :min="from" :max="today" @change="onDateChange" />
          </label>
          <label v-if="!isPublisher" class="field">
            <span class="field-label">展示站点</span>
            <select v-model="siteId" class="select" @change="onSiteFilterChange">
              <option value="">全部站点</option>
              <option v-for="site in sites" :key="site.id" :value="site.id">{{ site.name }}</option>
            </select>
          </label>
          <label class="field">
            <span class="field-label">广告位</span>
            <select v-model="slotId" class="select" @change="loadReport()">
              <option value="">全部广告位</option>
              <option v-for="slot in slotOptions" :key="slot.id" :value="slot.id">{{ sites.find((site) => site.id === slot.siteId)?.name || slot.siteId }} · {{ slot.name }}</option>
            </select>
          </label>
          <label v-if="!isPublisher" class="field">
            <span class="field-label">投放计划</span>
            <select v-model="campaignId" class="select" @change="loadReport()">
              <option value="">全部计划</option>
              <option v-for="campaign in visibleCampaigns" :key="campaign.id" :value="String(campaign.id)">{{ campaign.name }}</option>
            </select>
          </label>
          <div class="filter-refresh">
            <span v-if="reportLoading" class="loading-inline"><span class="spinner" /> 更新中</span>
            <button type="button" class="btn btn-sm" :disabled="reportLoading" @click="loadReport">刷新</button>
          </div>
        </div>
        <div class="filter-chips">
          <span v-if="isPublisher" class="active-filter">
            本站：{{ user?.siteName }}
          </span>
          <button v-if="!isPublisher && siteId" type="button" class="active-filter" @click="clearSite">
            站点：{{ activeSiteName }} <span>×</span>
          </button>
          <button v-if="slotId" type="button" class="active-filter" @click="clearSlot">
            广告位：{{ activeSlotName }} <span>×</span>
          </button>
          <button v-if="!isPublisher && campaignId" type="button" class="active-filter" @click="clearCampaign">
            计划：{{ activeCampaignName }} <span>×</span>
          </button>
          <span v-if="error" class="filter-error">{{ error }}</span>
        </div>
      </section>

      <div class="report-toolbar">
        <div class="group-tabs" role="tablist" aria-label="分组维度">
          <button
            v-for="option in roleGroupOptions"
            :key="option"
            type="button"
            class="group-tab"
            :class="{ active: groupBy === option }"
            role="tab"
            :aria-selected="groupBy === option"
            @click="switchGroup(option)"
          >
            {{ GROUP_LABELS[option] }}
          </button>
        </div>
        <div class="report-toolbar-right">
          <span class="drill-tip" v-if="canDrill">点击行可下钻：{{ groupBy === 'site' ? '站点 → 广告位' : groupBy === 'slot' ? (isPublisher ? '广告位 → 每日' : '广告位 → 计划') : '计划 → 素材' }}</span>
          <span class="report-count">{{ rows.length }} 行 · {{ reportLoading ? '更新中…' : '已是最新' }}</span>
        </div>
      </div>

      <section class="surface-card report-table-card">
        <div class="section-card-head">
          <div>
            <h2>{{ tableTitle }}</h2>
            <p>统计区间 {{ from }} 至 {{ to }} · 总计 {{ formatNumber(totals?.impressions) }} 次有效曝光、{{ formatNumber(totals?.clicks) }} 次点击。</p>
          </div>
          <span class="status-badge status-active">{{ report.ledgerCheck.consistent ? '报表与流水一致' : '需核对' }}</span>
        </div>
        <div class="section-card-body table-body">
          <div v-if="rows.length" class="table-wrap">
            <table class="data-table report-table" :class="{ 'is-loading': reportLoading }">
              <thead>
                <tr>
                  <th>{{ tableDimension }}</th>
                  <th class="num">有效曝光</th>
                  <th class="num">点击</th>
                  <th class="num">点击率</th>
                  <th class="num">花费</th>
                  <th class="num">点击成本</th>
                  <th v-if="groupBy === 'site'" class="num">媒体分成</th>
                  <th v-if="canDrill" class="num">下钻</th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="row in rows"
                  :key="row.key"
                  :class="{ 'is-clickable': canDrill }"
                  :tabindex="canDrill ? 0 : undefined"
                  @click="canDrill && drill(row)"
                  @keydown.enter="canDrill && drill(row)"
                >
                  <td class="strong">
                    <div class="dimension-cell">
                      <span>{{ row.label }}</span>
                      <small v-if="groupBy === 'slot'">{{ row.siteName }}</small>
                      <small v-else-if="groupBy === 'creative'">{{ row.campaignName }} · v{{ row.creativeVersion }}</small>
                      <small v-else-if="groupBy === 'campaign'">{{ row.advertiserName }}</small>
                      <small v-else-if="groupBy === 'site'">{{ row.siteId }}</small>
                    </div>
                  </td>
                  <td class="num">{{ formatNumber(row.impressions) }}</td>
                  <td class="num">{{ formatNumber(row.clicks) }}</td>
                  <td class="num">{{ formatPct(row.ctr) }}</td>
                  <td class="num">{{ formatCents(row.spendCents) }}</td>
                  <td class="num">{{ formatCpc(row.avgCpcCents) }}</td>
                  <td v-if="groupBy === 'site'" class="num">{{ formatCents(row.mediaShareCents) }}</td>
                  <td v-if="canDrill" class="num drill-cell"><AdminIcon name="chevron" :size="14" /></td>
                </tr>
              </tbody>
              <tfoot>
                <tr>
                  <td>合计</td>
                  <td class="num">{{ formatNumber(totals?.impressions) }}</td>
                  <td class="num">{{ formatNumber(totals?.clicks) }}</td>
                  <td class="num">{{ formatPct(totals?.ctr) }}</td>
                  <td class="num">{{ formatCents(totals?.spendCents) }}</td>
                  <td class="num">{{ formatCpc(totals?.avgCpcCents) }}</td>
                  <td v-if="groupBy === 'site'" class="num">{{ formatCents(totals?.mediaShareCents) }}</td>
                  <td v-if="canDrill" class="num"></td>
                </tr>
              </tfoot>
            </table>
          </div>
          <div v-else class="admin-empty">
            <AdminIcon name="reports" :size="26" />
            <strong>所选范围内还没有有效曝光</strong>
            <span>调整日期或筛选项，或先在内容站产生一次可见满 1 秒的付费展示。</span>
          </div>
        </div>
      </section>

      <div class="report-lower">
        <section class="surface-card">
          <div class="section-card-head">
            <div>
              <h2>兴趣来源 × 展示站</h2>
              <p>只按展示站结算；兴趣来源仅用于解释“是哪一站的偏好带来了这次曝光”。</p>
            </div>
          </div>
          <div class="section-card-body table-body">
            <div v-if="report.interestSources.length" class="table-wrap">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>展示站</th>
                    <th>兴趣来源组合</th>
                    <th class="num">有效曝光</th>
                    <th class="num">点击</th>
                    <th class="num">花费</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="row in report.interestSources" :key="`${row.siteId}-${row.sourceKey}`">
                    <td class="strong">{{ row.siteName }}</td>
                    <td>
                      <span class="source-label" :class="{ page: !row.sourceSites.length }">{{ sourceSitesText(row) }}</span>
                    </td>
                    <td class="num">{{ formatNumber(row.impressions) }}</td>
                    <td class="num">{{ formatNumber(row.clicks) }}</td>
                    <td class="num">{{ formatCents(row.spendCents) }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <div v-else class="admin-empty slim">
              <AdminIcon name="users" :size="22" />
              <strong>暂无兴趣来源汇总</strong>
              <span>当有效曝光来自跨站兴趣或页面匹配时，会在此按展示站分别列出。</span>
            </div>
          </div>
        </section>

        <section class="surface-card">
          <div class="section-card-head">
            <div>
              <h2>媒体分成明细</h2>
              <p>按站点、按自然日先汇总花费，再按 {{ totals?.mediaSharePercent || 70 }}% 取整到分，余数归平台。</p>
            </div>
          </div>
          <div class="section-card-body table-body">
            <div v-if="report.revenueShare.length" class="table-wrap revenue-wrap">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>日期</th>
                    <th>展示站</th>
                    <th class="num">花费</th>
                    <th class="num">媒体分成</th>
                    <th class="num">平台留存</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="row in report.revenueShare" :key="`${row.date}-${row.siteId}`">
                    <td class="mono">{{ row.date }}</td>
                    <td class="strong">{{ row.siteName }}</td>
                    <td class="num">{{ formatCents(row.spendCents) }}</td>
                    <td class="num">{{ formatCents(row.mediaShareCents) }}</td>
                    <td class="num">{{ formatCents(row.platformShareCents) }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <div v-else class="admin-empty slim">
              <AdminIcon name="wallet" :size="22" />
              <strong>暂无分成数据</strong>
              <span>有效曝光产生扣款后，这里会按站点与日期列出分成。</span>
            </div>
          </div>
        </section>
      </div>

      <div class="report-footnote">
        <AdminIcon name="shield" :size="14" />
        数据口径：有效曝光与首次有效点击分别产生一笔账本；每个投放编号最多一条曝光账本和一条点击账本，且每次有效曝光最多归因一次点击。
      </div>
    </template>
  </div>
</template>

<style scoped>
.reports-page {
  gap: 18px;
}

.report-loading {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 14px;
}

.report-skeleton-kpi {
  height: 146px;
  border-radius: 17px;
}

.report-skeleton-card {
  grid-column: 1 / -1;
  height: 420px;
  border-radius: 18px;
}

.reports-meta {
  align-items: flex-end;
  flex-direction: column;
  gap: 7px;
}

.scope-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 11px;
  border-radius: 999px;
  background: var(--accent-soft);
  color: var(--accent-strong);
  font-size: 11px;
  font-weight: 650;
}

.refresh-time {
  color: var(--muted);
  font-size: 10.5px;
}

.report-kpis {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 13px;
}

.report-kpis .kpi-card {
  min-height: 136px;
}

.kpi-icon.icon-click {
  background: rgba(215, 84, 100, 0.11);
  color: #c54d5b;
}

.kpi-icon.icon-ctr {
  background: rgba(63, 87, 232, 0.1);
  color: #4159df;
}

.kpi-icon.icon-spend {
  background: rgba(191, 122, 24, 0.13);
  color: #b47117;
}

.kpi-icon.icon-cpc {
  background: rgba(135, 95, 208, 0.12);
  color: #7e58c3;
}

.kpi-icon.icon-share {
  background: rgba(12, 152, 137, 0.12);
  color: #0b8d7f;
}

.kpi-sub {
  align-items: flex-start;
  font-size: 10.5px;
}

.filter-card {
  padding: 16px 20px 13px;
}

.filter-presets {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 7px;
  margin-bottom: 13px;
}

.filter-label {
  margin-right: 4px;
  color: var(--muted);
  font-size: 11px;
  font-weight: 600;
}

.preset-chip {
  min-height: 29px;
  padding: 0 11px;
  border: 1px solid var(--line);
  border-radius: 999px;
  background: transparent;
  color: var(--muted);
  font-size: 11px;
  font-weight: 600;
}

.preset-chip:hover {
  border-color: var(--accent);
  color: var(--ink);
}

.preset-chip.active {
  border-color: var(--accent);
  background: var(--accent-soft);
  color: var(--accent-strong);
}

.filter-row {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: 12px;
}

.filter-row .field {
  flex: 1 1 150px;
  max-width: 235px;
}

.filter-row .input,
.filter-row .select {
  min-height: 38px;
  font-size: 12.5px;
}

.filter-refresh {
  display: flex;
  align-items: center;
  gap: 9px;
  margin-left: auto;
  padding-bottom: 3px;
}

.loading-inline {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--muted);
  font-size: 10.5px;
}

.filter-chips {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 7px;
  min-height: 22px;
  margin-top: 13px;
}

.active-filter {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 10px;
  border: 1px solid var(--line);
  border-radius: 999px;
  background: var(--surface-2);
  color: var(--ink-soft);
  font-size: 10.5px;
  font-weight: 550;
}

button.active-filter:hover {
  border-color: var(--accent);
  color: var(--accent);
}

.active-filter span {
  font-weight: 700;
}

.filter-error {
  color: #a33030;
  font-size: 11px;
}

.report-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-top: 3px;
}

.group-tabs {
  display: inline-flex;
  flex-wrap: wrap;
  gap: 3px;
  padding: 4px;
  border: 1px solid var(--line);
  border-radius: 12px;
  background: var(--surface);
}

.group-tab {
  min-height: 31px;
  padding: 0 14px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--muted);
  font-size: 11.5px;
  font-weight: 600;
  transition: background 0.2s, color 0.2s;
}

.group-tab:hover {
  color: var(--ink);
}

.group-tab.active {
  background: var(--accent);
  color: #fff;
}

.report-toolbar-right {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 15px;
  color: var(--muted);
  font-size: 10.5px;
}

.drill-tip {
  color: var(--accent);
}

.report-table-card {
  overflow: hidden;
}

.report-table-card .section-card-body.table-body {
  padding: 12px 0 0;
}

.table-body {
  padding: 0;
}

.report-table th:first-child,
.report-table td:first-child {
  padding-left: 22px;
}

.report-table th:last-child,
.report-table td:last-child {
  padding-right: 22px;
}

.report-table tr.is-clickable {
  cursor: pointer;
}

.report-table tr.is-clickable:hover td {
  background: color-mix(in srgb, var(--accent) 5%, var(--surface));
}

.report-table tr.is-clickable:focus-visible {
  outline-offset: -2px;
}

.dimension-cell {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.dimension-cell span {
  color: var(--ink);
  font-size: 12.5px;
  font-weight: 650;
}

.dimension-cell small {
  color: var(--muted);
  font-size: 10px;
  font-weight: 450;
}

.drill-cell svg {
  color: var(--muted);
  margin-left: auto;
}

.report-table tfoot td {
  padding-top: 13px;
  padding-bottom: 14px;
  border-top: 1px solid var(--line-strong);
  color: var(--ink);
  font-weight: 650;
  background: var(--surface-2);
}

.report-table.is-loading {
  opacity: 0.55;
}

.report-lower {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 16px;
}

.report-lower .section-card-body.table-body {
  padding: 10px 0 0;
}

.report-lower .table-wrap {
  max-height: 330px;
  overflow: auto;
}

.source-label {
  display: inline-block;
  padding: 3px 8px;
  border-radius: 6px;
  background: var(--accent-soft);
  color: var(--accent-strong);
  font-size: 10.5px;
  font-weight: 600;
}

.source-label.page {
  background: var(--surface-2);
  color: var(--muted);
}

.revenue-wrap {
  max-height: 360px;
}

.admin-empty.slim {
  min-height: 150px;
  margin-bottom: 17px;
}

.report-footnote {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 0 4px;
  color: var(--muted);
  font-size: 10.5px;
  line-height: 1.65;
}

.report-footnote svg {
  margin-top: 2px;
  color: var(--accent-2);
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

@media (max-width: 1100px) {
  .report-kpis {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .report-lower {
    grid-template-columns: 1fr;
  }
}

@media (max-width: 760px) {
  .reports-meta {
    align-items: flex-start;
  }

  .filter-row .field {
    max-width: none;
    flex-basis: 150px;
  }

  .filter-refresh {
    margin-left: 0;
  }

  .report-toolbar {
    align-items: flex-start;
    flex-direction: column;
  }

  .report-lower {
    grid-template-columns: 1fr;
  }
}

@media (max-width: 520px) {
  .report-kpis {
    grid-template-columns: 1fr;
  }

  .filter-row .field {
    flex-basis: 100%;
  }
}
</style>
