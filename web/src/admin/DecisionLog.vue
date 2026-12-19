<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type { DecisionLogDetail, DecisionLogItem, MetaResponse } from '../types';
import { apiGet, errorMessage, queryString } from '../lib/api';
import { formatCents, formatDateTime, formatNumber } from '../lib/format';
import AdminIcon from '../components/AdminIcon.vue';

const loading = ref(true);
const error = ref('');
const items = ref<DecisionLogItem[]>([]);
const total = ref(0);
const sites = ref<{ id: string; name: string }[]>([]);

const searchNo = ref('');
const siteFilter = ref('');
const statusFilter = ref('');
const applied = ref({ decisionNo: '', siteId: '', status: '' });

const drawerOpen = ref(false);
const detailLoading = ref(false);
const detailError = ref('');
const detail = ref<DecisionLogDetail | null>(null);
const selectedNo = ref('');

const DELIVERY_LABELS: Record<string, string> = {
  PENDING: '待确认',
  IMPRESSED: '已曝光',
  RELEASED: '已释放',
};

const RESULT_LABELS: Record<string, string> = {
  FILLED: '付费填充',
  NO_FILL: '无填充',
};

const hasMore = computed(() => total.value > items.value.length);
const subjectHint = computed(() =>
  applied.value.decisionNo ? `按编号查看：${applied.value.decisionNo}` : '按最新决策排序',
);

async function load(): Promise<void> {
  loading.value = true;
  error.value = '';
  try {
    const query = queryString({
      limit: 100,
      siteId: applied.value.siteId || undefined,
      status: applied.value.status || undefined,
      decisionNo: applied.value.decisionNo || undefined,
    });
    const response = await apiGet<{ items: DecisionLogItem[]; total: number }>('admin', `/api/admin/decisions${query}`);
    items.value = response.items;
    total.value = response.total;
  } catch (err) {
    error.value = errorMessage(err);
  } finally {
    loading.value = false;
  }
}

function applyFilters(): void {
  applied.value = {
    decisionNo: searchNo.value.trim(),
    siteId: siteFilter.value,
    status: statusFilter.value,
  };
  void load();
}

function clearFilters(): void {
  searchNo.value = '';
  siteFilter.value = '';
  statusFilter.value = '';
  applied.value = { decisionNo: '', siteId: '', status: '' };
  void load();
}

function openDetail(item: DecisionLogItem): void {
  selectedNo.value = item.decisionNo;
  drawerOpen.value = true;
  detail.value = null;
  detailError.value = '';
  void loadDetail(item.decisionNo);
}

async function loadDetail(decisionNo: string): Promise<void> {
  if (!decisionNo) return;
  detailLoading.value = true;
  detailError.value = '';
  try {
    detail.value = await apiGet<DecisionLogDetail>('admin', `/api/admin/decisions/${encodeURIComponent(decisionNo)}`);
  } catch (err) {
    detailError.value = errorMessage(err);
  } finally {
    detailLoading.value = false;
  }
}

function closeDrawer(): void {
  drawerOpen.value = false;
  detail.value = null;
  detailError.value = '';
  selectedNo.value = '';
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape' && drawerOpen.value) closeDrawer();
}

watch(
  () => drawerOpen.value,
  (open) => {
    document.body.style.overflow = open ? 'hidden' : '';
  },
);

onMounted(async () => {
  document.addEventListener('keydown', onKeydown);
  try {
    const meta = await apiGet<MetaResponse>('admin', '/api/meta');
    sites.value = meta.sites.map((site) => ({ id: site.id, name: site.name }));
  } catch {
    // The list can still be loaded without site filter labels.
  }
  await load();
});

onBeforeUnmount(() => {
  document.removeEventListener('keydown', onKeydown);
  document.body.style.overflow = '';
});

function isCandidateSelected(candidate: any): boolean {
  return Boolean(candidate?.selected) || detail.value?.winner?.campaignId === candidate?.campaignId;
}
</script>

<template>
  <div class="admin-page decisions-page">
    <div class="page-head">
      <div class="page-head-copy">
        <div class="page-head-eyebrow">DECISION LOG · 脱敏审计</div>
        <h1>决策记录</h1>
        <p>每次真实广告请求都保留决策编号、规则版本、候选计划的得分分解与胜出素材；仅平台管理员可回看，身份以脱敏编号展示。</p>
      </div>
      <div class="page-head-actions">
        <span class="log-total"><strong>{{ total }}</strong> 条记录</span>
      </div>
    </div>

    <div class="admin-toolbar">
      <label class="field field-grow">
        <span class="field-label">决策编号</span>
        <span class="search-wrap">
          <AdminIcon name="search" :size="15" />
          <input v-model="searchNo" class="input" type="text" placeholder="例如 ZT-20261217-XXXXXXXX" @keydown.enter="applyFilters" />
        </span>
      </label>
      <label class="field">
        <span class="field-label">站点</span>
        <select v-model="siteFilter" class="select" @change="applyFilters">
          <option value="">全部站点</option>
          <option v-for="site in sites" :key="site.id" :value="site.id">{{ site.name }}</option>
        </select>
      </label>
      <label class="field">
        <span class="field-label">结果</span>
        <select v-model="statusFilter" class="select" @change="applyFilters">
          <option value="">全部结果</option>
          <option value="FILLED">付费填充</option>
          <option value="NO_FILL">无填充</option>
        </select>
      </label>
      <button type="button" class="btn btn-sm btn-primary" @click="applyFilters">查询</button>
      <button type="button" class="btn btn-sm btn-ghost" @click="clearFilters">清空</button>
    </div>

    <div v-if="loading" class="surface-card log-loading">
      <div v-for="n in 6" :key="n" class="skeleton log-row" />
    </div>

    <div v-else-if="error" class="inline-error">
      {{ error }}
      <button type="button" class="text-button" @click="load">重新加载</button>
    </div>

    <section v-else class="surface-card">
      <div class="section-card-head">
        <div>
          <h2>广告请求决策</h2>
          <p>{{ subjectHint }} · 最近 100 条</p>
        </div>
        <span class="section-link" @click="load">刷新</span>
      </div>
      <div class="section-card-body log-card-body">
        <div v-if="items.length" class="table-wrap">
          <table class="data-table decision-table">
            <thead>
              <tr>
                <th>时间 / 决策编号</th>
                <th>站点与广告位</th>
                <th>结果</th>
                <th>胜出计划</th>
                <th>候选</th>
                <th>投放状态</th>
                <th>脱敏身份</th>
                <th class="num">操作</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="item in items" :key="item.decisionNo" class="decision-row" @click="openDetail(item)">
                <td>
                  <div class="decision-no">
                    <code>{{ item.decisionNo }}</code>
                    <small>{{ formatDateTime(item.createdAt) }} · {{ item.businessDate }}</small>
                  </div>
                </td>
                <td>
                  <div class="site-slot">
                    <strong>{{ item.siteName }} · {{ item.slotName }}</strong>
                    <small>{{ item.contentTitle }}</small>
                  </div>
                </td>
                <td>
                  <span class="status-badge" :class="item.status === 'FILLED' ? 'status-active' : 'status-draft'">
                    {{ RESULT_LABELS[item.status] }}
                  </span>
                </td>
                <td>
                  <div v-if="item.winner" class="winner-cell">
                    <strong>{{ item.winner.campaignName }}</strong>
                    <small v-if="item.winner.totalScore !== null">得分 {{ item.winner.totalScore.toFixed(2) }}</small>
                  </div>
                  <span v-else class="muted">—</span>
                </td>
                <td>
                  <span class="candidate-count">{{ item.eligibleCount }} / {{ item.candidateCount }} 可投</span>
                </td>
                <td>
                  <span v-if="item.deliveryStatus" class="delivery-state" :class="`delivery-${item.deliveryStatus.toLowerCase()}`">
                    {{ DELIVERY_LABELS[item.deliveryStatus] || item.deliveryStatus }}
                  </span>
                  <span v-else class="muted">—</span>
                </td>
                <td>
                  <span class="subject-label">{{ item.subject.label }}</span>
                </td>
                <td class="num">
                  <button type="button" class="row-link" @click.stop="openDetail(item)">查看明细</button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <div v-else class="admin-empty">
          <AdminIcon name="decisions" :size="26" />
          <strong>没有符合条件的决策记录</strong>
          <span>调整站点、结果筛选，或检查决策编号是否完整。真实广告请求发生后会记录在这里。</span>
        </div>
        <p v-if="hasMore" class="log-more">匹配到 {{ total }} 条记录，当前展示最新 {{ items.length }} 条；可用编号或站点缩小范围。</p>
      </div>
    </section>

    <Teleport to="body">
      <Transition name="drawer">
        <div v-if="drawerOpen" class="theme-admin decision-layer" @click.self="closeDrawer">
          <aside class="decision-drawer" role="dialog" aria-modal="true" aria-label="决策明细">
            <header class="drawer-head">
              <div>
                <div class="drawer-eyebrow">DECISION DETAIL</div>
                <h2>决策明细</h2>
                <p>{{ selectedNo }}</p>
              </div>
              <button type="button" class="drawer-close" aria-label="关闭" @click="closeDrawer">×</button>
            </header>

            <div v-if="detailLoading" class="drawer-body">
              <div class="skeleton drawer-skeleton" />
              <div class="skeleton drawer-skeleton short" />
            </div>
            <div v-else-if="detailError" class="drawer-body">
              <div class="inline-error">
                {{ detailError }}
                <button type="button" class="text-button" @click="loadDetail(selectedNo)">重试</button>
              </div>
            </div>
            <div v-else-if="detail" class="drawer-body">
              <div class="drawer-summary">
                <span class="status-badge" :class="detail.status === 'FILLED' ? 'status-active' : 'status-draft'">
                  {{ RESULT_LABELS[detail.status] }}
                </span>
                <span class="chip">{{ detail.siteName }} · {{ detail.slotName }}</span>
                <span class="chip">规则 {{ detail.ruleVersion }}</span>
              </div>

              <div class="drawer-grid">
                <div class="drawer-fact">
                  <span>请求时间</span>
                  <strong>{{ formatDateTime(detail.createdAt) }}</strong>
                </div>
                <div class="drawer-fact">
                  <span>脱敏身份</span>
                  <strong>{{ detail.subject.label }}</strong>
                </div>
                <div class="drawer-fact">
                  <span>页面上下文</span>
                  <strong>{{ detail.contentTitle }}</strong>
                </div>
                <div class="drawer-fact">
                  <span>页面主题</span>
                  <strong>{{ detail.pageTopic }}</strong>
                </div>
              </div>

              <div v-if="detail.decided.ad" class="result-ad">
                <div class="result-ad-head">
                  <div>
                    <div class="result-eyebrow">WINNING CREATIVE</div>
                    <h3>{{ detail.decided.ad.title }}</h3>
                  </div>
                  <span class="ad-label">{{ detail.decided.ad.label }}</span>
                </div>
                <p>{{ detail.decided.ad.body }}</p>
                <div class="result-ad-meta">
                  <span>{{ detail.decided.ad.advertiserName }}</span>
                  <span>·</span>
                  <span>{{ detail.decided.ad.campaignName }}</span>
                  <span>·</span>
                  <span>{{ detail.decided.ad.topicLabel }}</span>
                </div>
                <div v-if="detail.decided.ad.reasons?.length" class="result-reasons">
                  <div v-for="reason in detail.decided.ad.reasons" :key="reason">{{ reason }}</div>
                </div>
                <div class="result-timeline">
                  <span>预占</span>
                  <i />
                  <span>{{ detail.delivery?.impressionAt ? `曝光 ${formatDateTime(detail.delivery.impressionAt)}` : DELIVERY_LABELS[detail.delivery?.status || 'PENDING'] }}</span>
                  <i />
                  <span>{{ detail.delivery?.firstClickAt ? `点击 ${formatDateTime(detail.delivery.firstClickAt)}` : '尚未点击' }}</span>
                </div>
              </div>
              <div v-else class="result-empty">
                <AdminIcon name="search" :size="22" />
                <div>
                  <strong>本次请求没有返回付费推广</strong>
                  <span>{{ detail.decided.fallback ? `降级为：${detail.decided.fallback.label} · ${detail.decided.fallback.content.title}` : '未返回替代内容。' }}</span>
                </div>
              </div>

              <div class="drawer-section-head">
                <h3>候选计划与得分分解</h3>
                <span>{{ detail.candidates.length }} 个候选</span>
              </div>
              <div class="score-formula">
                广告得分 = 60 × 用户兴趣 I(t) + 30 × 页面匹配 + 10 × 平台优先级
              </div>
              <div class="candidate-list">
                <article
                  v-for="candidate in detail.candidates"
                  :key="candidate.campaignId"
                  class="candidate-card"
                  :class="{ selected: isCandidateSelected(candidate), blocked: !candidate.eligible }"
                >
                  <div class="candidate-head">
                    <div class="candidate-title">
                      <span class="candidate-rank">{{ candidate.rank ? `#${candidate.rank}` : '—' }}</span>
                      <div>
                        <strong>{{ candidate.campaignName }}</strong>
                        <small>{{ candidate.advertiserName }} · {{ candidate.topicLabel }}</small>
                      </div>
                    </div>
                    <span v-if="isCandidateSelected(candidate)" class="winner-tag">胜出</span>
                    <span v-else-if="candidate.eligible" class="eligible-tag">可投</span>
                    <span v-else class="blocked-tag">淘汰</span>
                  </div>
                  <div class="candidate-score">
                    <div>
                      <span>兴趣 {{ candidate.score?.interest?.toFixed(2) ?? '0.00' }} × 60</span>
                      <strong>+{{ candidate.score?.interestPoints?.toFixed(2) ?? '0.00' }}</strong>
                    </div>
                    <div>
                      <span>页面匹配 × 30</span>
                      <strong>+{{ candidate.score?.pageMatchPoints?.toFixed(2) ?? '0.00' }}</strong>
                    </div>
                    <div>
                      <span>优先级 {{ candidate.priority?.toFixed(2) ?? '—' }} × 10</span>
                      <strong>+{{ candidate.score?.priorityPoints?.toFixed(2) ?? '0.00' }}</strong>
                    </div>
                    <div class="score-total">
                      <span>合计</span>
                      <strong>{{ candidate.score?.total?.toFixed(2) ?? '0.00' }}</strong>
                    </div>
                  </div>
                  <div class="candidate-meta">
                    <span>今日已用 {{ candidate.usageToday }} / {{ candidate.frequencyLimit }}</span>
                    <span>剩余预算 {{ formatCents(candidate.budgetRemainingCents) }}</span>
                    <span v-if="candidate.attempt">{{ candidate.attempt.attempted ? (candidate.attempt.result === 'SUCCESS' ? '预占成功' : '预占失败') : '未尝试' }}</span>
                  </div>
                  <div v-if="!candidate.eligible" class="candidate-reasons">
                    {{ (candidate.blockingReasons || []).join('；') }}
                  </div>
                  <div v-else-if="!isCandidateSelected(candidate)" class="candidate-reasons soft">
                    {{
                      candidate.attempt
                        ? '已尝试但未成功预占，继续尝试下一位'
                        : candidate.rank && candidate.rank <= 3
                          ? '本轮前序候选已成功预占，未轮到尝试'
                          : `得分排第 ${candidate.rank || '—'}，超出本轮最多尝试的前三名`
                    }}
                  </div>
                </article>
              </div>

              <div v-if="detail.delivery" class="drawer-facts-bottom">
                <div><span>投放状态</span><strong>{{ DELIVERY_LABELS[detail.delivery.status] || detail.delivery.status }}</strong></div>
                <div><span>预占单价</span><strong>{{ formatCents(detail.delivery.priceCents) }}</strong></div>
                <div><span>预占到期</span><strong>{{ formatDateTime(detail.delivery.expiresAt) }}</strong></div>
                <div><span>素材版本</span><strong>v{{ detail.delivery.creativeVersion }}</strong></div>
              </div>

              <p class="drawer-footnote">
                本页已移除投放凭据、会话标识与账号 ID；曝光和点击只作为效果记录，不写入兴趣画像。
              </p>
            </div>
          </aside>
        </div>
      </Transition>
    </Teleport>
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

.log-total {
  color: var(--muted);
  font-size: 11.5px;
}

.log-total strong {
  color: var(--ink);
  font-size: 20px;
  font-weight: 700;
}

.log-loading {
  display: grid;
  gap: 11px;
  padding: 22px;
}

.log-row {
  height: 47px;
}

.log-card-body {
  padding: 0 !important;
}

.decision-table th:first-child,
.decision-table td:first-child {
  padding-left: 22px;
}

.decision-table th:last-child,
.decision-table td:last-child {
  padding-right: 22px;
}

.decision-row {
  cursor: pointer;
}

.decision-row:hover td {
  background: color-mix(in srgb, var(--accent) 5%, var(--surface));
}

.decision-no {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.decision-no code {
  color: var(--accent);
  font-family: var(--font-mono);
  font-size: 10.5px;
  font-weight: 600;
}

.decision-no small {
  color: var(--muted);
  font-size: 10px;
}

.site-slot,
.winner-cell {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.site-slot strong,
.winner-cell strong {
  color: var(--ink);
  font-size: 12px;
  font-weight: 650;
}

.site-slot small,
.winner-cell small {
  color: var(--muted);
  font-size: 10px;
}

.candidate-count {
  color: var(--ink-soft);
  font-family: var(--font-mono);
  font-size: 10px;
}

.delivery-state {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 10.5px;
  font-weight: 600;
  white-space: nowrap;
}

.delivery-state::before {
  content: "";
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: currentColor;
}

.delivery-impressed {
  color: #18875e;
}

.delivery-pending {
  color: #b47117;
}

.delivery-released {
  color: #8b93a5;
}

.subject-label {
  color: var(--muted);
  font-family: var(--font-mono);
  font-size: 10px;
  white-space: nowrap;
}

.row-link {
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--accent);
  font-size: 11px;
  font-weight: 600;
  white-space: nowrap;
}

.row-link:hover {
  text-decoration: underline;
}

.section-link {
  cursor: pointer;
}

.log-more {
  padding: 13px 22px 15px;
  border-top: 1px solid var(--line);
  color: var(--muted);
  font-size: 10.5px;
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

.decision-layer {
  position: fixed;
  inset: 0;
  z-index: 230;
  display: flex;
  justify-content: flex-end;
  background: rgba(8, 12, 22, 0.55);
  backdrop-filter: blur(6px);
}

.decision-drawer {
  display: flex;
  flex-direction: column;
  width: min(690px, 100vw);
  height: 100%;
  border-left: 1px solid var(--line);
  background: var(--surface);
  color: var(--ink);
  box-shadow: -35px 0 90px -35px rgba(0, 0, 0, 0.55);
}

.drawer-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 20px;
  padding: 24px 25px 17px;
  border-bottom: 1px solid var(--line);
}

.drawer-eyebrow {
  color: var(--accent);
  font-family: var(--font-mono);
  font-size: 9px;
  font-weight: 600;
  letter-spacing: 0.14em;
}

.drawer-head h2 {
  margin-top: 7px;
  font-size: 25px;
  line-height: 1.2;
  letter-spacing: -0.025em;
}

.drawer-head p {
  margin-top: 5px;
  color: var(--accent);
  font-family: var(--font-mono);
  font-size: 10px;
}

.drawer-close {
  display: grid;
  place-items: center;
  flex: 0 0 auto;
  width: 34px;
  height: 34px;
  border: 1px solid var(--line);
  border-radius: 50%;
  background: transparent;
  color: var(--muted);
  font-size: 21px;
  line-height: 1;
}

.drawer-body {
  flex: 1;
  overflow-y: auto;
  padding: 20px 25px 32px;
}

.drawer-skeleton {
  height: 150px;
  border-radius: 14px;
}

.drawer-skeleton.short {
  width: 60%;
  height: 80px;
  margin-top: 14px;
}

.drawer-summary {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 7px;
}

.drawer-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0 22px;
  margin-top: 15px;
  border-top: 1px solid var(--line);
}

.drawer-fact {
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 11px 0;
  border-bottom: 1px solid var(--line);
}

.drawer-fact span {
  color: var(--muted);
  font-size: 10px;
}

.drawer-fact strong {
  color: var(--ink);
  font-size: 11.5px;
  font-weight: 600;
  line-height: 1.45;
}

.result-ad {
  margin-top: 17px;
  padding: 17px;
  border: 1px solid var(--line);
  border-radius: 15px;
  background: var(--surface-2);
}

.result-ad-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
}

.result-eyebrow {
  color: var(--accent);
  font-family: var(--font-mono);
  font-size: 9px;
  letter-spacing: 0.1em;
}

.result-ad h3 {
  margin-top: 5px;
  font-size: 17px;
  font-weight: 700;
  line-height: 1.4;
}

.ad-label {
  flex: 0 0 auto;
  padding: 2px 7px;
  border-radius: 4px;
  background: var(--accent-soft);
  color: var(--accent);
  font-size: 9px;
  font-weight: 700;
  letter-spacing: 0.06em;
}

.result-ad > p {
  margin-top: 8px;
  color: var(--ink-soft);
  font-size: 12px;
  line-height: 1.7;
}

.result-ad-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  margin-top: 9px;
  color: var(--muted);
  font-size: 10px;
}

.result-reasons {
  display: flex;
  flex-direction: column;
  gap: 5px;
  margin-top: 13px;
  padding-top: 12px;
  border-top: 1px dashed var(--line);
}

.result-reasons div {
  padding-left: 12px;
  border-left: 2px solid var(--accent);
  color: var(--ink-soft);
  font-size: 11px;
  line-height: 1.65;
}

.result-timeline {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 14px;
  color: var(--muted);
  font-size: 10px;
}

.result-timeline i {
  width: 22px;
  height: 1px;
  background: var(--line-strong);
}

.result-empty {
  display: flex;
  align-items: flex-start;
  gap: 11px;
  margin-top: 17px;
  padding: 15px;
  border: 1px dashed var(--line-strong);
  border-radius: 14px;
  color: var(--muted);
}

.result-empty strong {
  display: block;
  color: var(--ink-soft);
  font-size: 12.5px;
}

.result-empty span {
  display: block;
  margin-top: 3px;
  font-size: 11px;
  line-height: 1.6;
}

.drawer-section-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 15px;
  margin-top: 23px;
}

.drawer-section-head h3 {
  font-size: 14px;
  font-weight: 700;
}

.drawer-section-head span {
  color: var(--muted);
  font-size: 10px;
}

.score-formula {
  margin-top: 7px;
  padding: 9px 12px;
  border-radius: 9px;
  background: var(--surface-2);
  color: var(--muted);
  font-family: var(--font-mono);
  font-size: 9.5px;
  line-height: 1.55;
}

.candidate-list {
  display: grid;
  gap: 8px;
  margin-top: 12px;
}

.candidate-card {
  padding: 12px 13px 11px;
  border: 1px solid var(--line);
  border-radius: 12px;
  background: var(--surface);
}

.candidate-card.selected {
  border-color: color-mix(in srgb, var(--accent) 35%, var(--line));
  background: color-mix(in srgb, var(--accent-soft) 50%, var(--surface));
}

.candidate-card.blocked {
  background: var(--surface-2);
  opacity: 0.82;
}

.candidate-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}

.candidate-title {
  display: flex;
  align-items: flex-start;
  gap: 9px;
  min-width: 0;
}

.candidate-rank {
  flex: 0 0 26px;
  padding-top: 1px;
  color: var(--accent);
  font-family: var(--font-mono);
  font-size: 10px;
  font-weight: 650;
}

.candidate-title strong {
  display: block;
  color: var(--ink);
  font-size: 12px;
  font-weight: 650;
  line-height: 1.4;
}

.candidate-title small {
  display: block;
  margin-top: 2px;
  color: var(--muted);
  font-size: 9.5px;
}

.winner-tag,
.eligible-tag,
.blocked-tag {
  flex: 0 0 auto;
  padding: 2px 6px;
  border-radius: 5px;
  font-size: 9px;
  font-weight: 650;
}

.winner-tag {
  background: var(--accent);
  color: #fff;
}

.eligible-tag {
  background: rgba(28, 135, 94, 0.1);
  color: #157252;
}

.blocked-tag {
  background: rgba(204, 64, 64, 0.1);
  color: #a73737;
}

.candidate-score {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 8px;
  margin-top: 11px;
  padding-top: 10px;
  border-top: 1px dashed var(--line);
}

.candidate-score > div {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.candidate-score span {
  color: var(--muted);
  font-size: 9px;
  line-height: 1.4;
}

.candidate-score strong {
  color: var(--ink-soft);
  font-family: var(--font-mono);
  font-size: 10px;
  font-weight: 600;
}

.candidate-score .score-total strong {
  color: var(--accent);
}

.candidate-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 5px 12px;
  margin-top: 9px;
  color: var(--muted);
  font-size: 9.5px;
}

.candidate-reasons {
  margin-top: 8px;
  color: #9e3d3d;
  font-size: 10.5px;
  line-height: 1.6;
}

.candidate-reasons.soft {
  color: var(--muted);
}

.drawer-facts-bottom {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0 22px;
  margin-top: 19px;
  padding-top: 12px;
  border-top: 1px solid var(--line);
}

.drawer-facts-bottom > div {
  display: flex;
  justify-content: space-between;
  gap: 10px;
  padding: 7px 0;
  border-bottom: 1px solid var(--line);
  font-size: 10.5px;
}

.drawer-facts-bottom span {
  color: var(--muted);
}

.drawer-facts-bottom strong {
  font-weight: 600;
}

.drawer-footnote {
  margin-top: 17px;
  color: var(--muted);
  font-size: 10px;
  line-height: 1.65;
}

.drawer-enter-active,
.drawer-leave-active {
  transition: opacity 0.22s ease;
}

.drawer-enter-active .decision-drawer,
.drawer-leave-active .decision-drawer {
  transition: transform 0.28s var(--ease);
}

.drawer-enter-from,
.drawer-leave-to {
  opacity: 0;
}

.drawer-enter-from .decision-drawer,
.drawer-leave-to .decision-drawer {
  transform: translateX(100%);
}

@media (max-width: 700px) {
  .drawer-head {
    padding: 20px 18px 14px;
  }

  .drawer-body {
    padding: 16px 18px 28px;
  }

  .drawer-grid {
    grid-template-columns: 1fr;
  }

  .candidate-score {
    grid-template-columns: 1fr 1fr;
  }

  .drawer-facts-bottom {
    grid-template-columns: 1fr;
  }
}
</style>
