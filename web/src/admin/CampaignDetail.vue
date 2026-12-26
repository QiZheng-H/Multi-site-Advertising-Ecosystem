<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { Campaign, Role } from '../types';
import { apiGet, apiPost, errorMessage } from '../lib/api';
import { authStore } from '../lib/auth';
import {
  formatCents,
  formatDate,
  formatDateTime,
  formatNumber,
  formatPct,
  percentOf,
} from '../lib/format';
import { toast } from '../lib/toast';
import AdminIcon from '../components/AdminIcon.vue';

const route = useRoute();
const router = useRouter();
const campaignId = Number(route.params.campaignId);

const campaign = ref<Campaign | null>(null);
const loading = ref(true);
const error = ref('');
const actionBusy = ref(false);

const user = computed(() => authStore.contexts.admin.session?.user || null);
const role = computed<Role>(() => (user.value?.role as Role) || 'reader');
const isAdvertiser = computed(() => role.value === 'advertiser');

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

const REVIEW_ACTION_LABELS: Record<string, string> = {
  CREATED: '创建草稿',
  SUBMITTED: '提交审核',
  APPROVED: '审核通过',
  REJECTED: '审核驳回',
  PAUSED: '暂停投放',
  RESUMED: '恢复投放',
  UPDATED: '修改草稿',
  UPDATED_NEEDS_REVIEW: '修改已审核计划',
  WITHDRAWN_FOR_EDIT: '撤回为草稿',
  UPDATED_AFTER_REJECTION: '驳回后修改',
};

const usagePercent = computed(() => {
  if (!campaign.value?.totalBudgetCents) return 0;
  return percentOf(campaign.value.spentCents + campaign.value.reservedCents, campaign.value.totalBudgetCents);
});

const statusClass = computed(() => STATUS_CLASS[campaign.value?.effectiveStatus || 'DRAFT'] || 'status-draft');
const hasReviewAction = computed(() => role.value === 'admin' && Boolean(campaign.value?.permissions?.canReview));

async function load(): Promise<void> {
  loading.value = true;
  error.value = '';
  try {
    campaign.value = await apiGet<Campaign>('admin', `/api/campaigns/${campaignId}`);
    document.title = `${campaign.value.name} · 计划详情`;
  } catch (err) {
    error.value = errorMessage(err);
  } finally {
    loading.value = false;
  }
}

async function act(action: 'submit' | 'pause' | 'resume'): Promise<void> {
  if (!campaign.value || actionBusy.value) return;
  actionBusy.value = true;
  try {
    const name = campaign.value.name;
    if (action === 'submit') {
      await apiPost('admin', `/api/campaigns/${campaignId}/submit`, {});
      toast(`「${name}」已提交审核`, 'success');
    } else {
      await apiPost('admin', `/api/campaigns/${campaignId}/${action}`, {});
      toast(`「${name}」已${action === 'pause' ? '暂停' : '恢复'}投放`, 'success');
    }
    await load();
  } catch (err) {
    toast(errorMessage(err), 'error');
  } finally {
    actionBusy.value = false;
  }
}

function openLanding(url: string): void {
  if (!url) return;
  window.open(url, '_blank', 'noopener');
}

onMounted(load);
</script>

<template>
  <div class="admin-page detail-page">
    <div class="page-head">
      <div class="page-head-copy">
        <RouterLink to="/admin/campaigns" class="back-link">← 全部计划</RouterLink>
        <div class="page-head-eyebrow">CAMPAIGN DETAIL</div>
        <h1>{{ campaign?.name || '投放计划详情' }}</h1>
      </div>
      <div class="page-head-actions">
        <RouterLink
          v-if="campaign"
          :to="{ path: '/admin/reports', query: { campaignId: campaign.id } }"
          class="btn"
        >
          <AdminIcon name="reports" :size="16" /> 计划报表
        </RouterLink>
        <template v-if="campaign">
          <RouterLink v-if="hasReviewAction" to="/admin/reviews" class="btn btn-primary">
            <AdminIcon name="reviews" :size="16" /> 去审核
          </RouterLink>
          <template v-if="isAdvertiser">
            <RouterLink
              v-if="campaign.permissions?.canEdit"
              :to="`/admin/campaigns/${campaign.id}/edit`"
              class="btn"
            >
              编辑计划
            </RouterLink>
            <button
              v-if="campaign.permissions?.canSubmit"
              type="button"
              class="btn btn-primary"
              :disabled="actionBusy"
              @click="act('submit')"
            >
              提交审核
            </button>
          </template>
          <button
            v-if="campaign.permissions?.canPause"
            type="button"
            class="btn"
            :disabled="actionBusy"
            @click="act('pause')"
          >
            暂停投放
          </button>
          <button
            v-if="campaign.permissions?.canResume"
            type="button"
            class="btn btn-primary"
            :disabled="actionBusy"
            @click="act('resume')"
          >
            恢复投放
          </button>
        </template>
      </div>
    </div>

    <div v-if="loading" class="detail-loading">
      <div class="skeleton detail-skeleton-head" />
      <div class="detail-loading-grid">
        <div class="skeleton detail-skeleton-card" />
        <div class="skeleton detail-skeleton-card" />
      </div>
    </div>

    <div v-else-if="error" class="inline-error">
      {{ error }}
      <button type="button" class="text-button" @click="load">重新加载</button>
    </div>

    <template v-else-if="campaign">
      <section class="surface-card campaign-hero">
        <div class="hero-main">
          <div class="hero-tags">
            <span class="status-badge" :class="statusClass">{{ campaign.effectiveStatusLabel }}</span>
            <span class="chip">{{ campaign.topicLabel }}</span>
            <span class="chip">素材 v{{ campaign.creativeVersion }}</span>
            <span class="chip">计划 #{{ campaign.id }}</span>
          </div>
          <div class="hero-advertiser">
            <span class="advertiser-avatar">{{ campaign.advertiserName.slice(0, 1) }}</span>
            <div>
              <strong>{{ campaign.advertiserName }}</strong>
              <small>{{ campaign.startAt ? `${formatDate(campaign.startAt)} 至 ${formatDate(campaign.endAt)}` : '' }}</small>
            </div>
          </div>
        </div>
        <div class="hero-budget">
          <div class="hero-budget-row">
            <span>已花费</span>
            <strong>{{ formatCents(campaign.spentCents) }}</strong>
          </div>
          <div class="hero-budget-row muted">
            <span>总预算</span>
            <strong>{{ formatCents(campaign.totalBudgetCents) }}</strong>
          </div>
          <div class="progress-bar">
            <div class="progress-fill" :class="{ warn: usagePercent > 85 }" :style="{ width: `${Math.min(100, usagePercent)}%` }" />
          </div>
          <div class="hero-budget-meta">
            <span>预占 {{ formatCents(campaign.reservedCents) }}</span>
            <span>剩余 {{ formatCents(campaign.remainingCents) }}</span>
          </div>
        </div>
      </section>

      <div v-if="campaign.rejectionNote && campaign.reviewStatus === 'REJECTED'" class="alert-banner danger">
        <AdminIcon name="shield" :size="17" />
        <div><strong>审核未通过：</strong>{{ campaign.rejectionNote }}</div>
      </div>
      <div v-if="campaign.effectiveStatus === 'PENDING_REVIEW'" class="alert-banner info">
        <AdminIcon name="clock" :size="17" />
        <div>
          {{ isAdvertiser ? '计划正在等待平台管理员审核，审核通过后才会参与推荐。' : '计划等待审核。管理员可在审核队列中查看素材和落地页并做出决定。' }}
        </div>
      </div>
      <div v-if="campaign.effectiveStatus === 'PAUSED'" class="alert-banner">
        <AdminIcon name="pause" :size="17" />
        <div>计划当前已暂停：不再产生新的预占，已发出的短期预占仍按原有效期处理。</div>
      </div>

      <div class="info-grid">
        <section class="surface-card">
          <div class="section-card-head">
            <div>
              <h2>投放设置</h2>
              <p>服务端在每次预占时复核这些条件。</p>
            </div>
          </div>
          <div class="section-card-body">
            <div class="detail-grid">
              <div class="detail-row">
                <span>投放时段</span>
                <span>{{ formatDate(campaign.startAt) }} → {{ formatDate(campaign.endAt) }}</span>
              </div>
              <div class="detail-row">
                <span>每人每日上限</span>
                <span>{{ campaign.frequencyPerDay }} 次有效曝光</span>
              </div>
              <div class="detail-row">
                <span>平台优先级</span>
                <span>{{ campaign.priority.toFixed(2) }} / 1.00</span>
              </div>
              <div class="detail-row">
                <span>预算占用</span>
                <span>{{ usagePercent.toFixed(1) }}%</span>
              </div>
              <div class="detail-row">
                <span>创建时间</span>
                <span>{{ formatDateTime(campaign.createdAt) }}</span>
              </div>
              <div class="detail-row">
                <span>最近更新</span>
                <span>{{ formatDateTime(campaign.updatedAt) }}</span>
              </div>
              <div class="detail-row">
                <span>提交审核时间</span>
                <span>{{ campaign.submittedAt ? formatDateTime(campaign.submittedAt) : '尚未提交' }}</span>
              </div>
              <div class="detail-row">
                <span>通过审核时间</span>
                <span>{{ campaign.approvedAt ? formatDateTime(campaign.approvedAt) : '尚未通过' }}</span>
              </div>
            </div>
          </div>
        </section>

        <section class="surface-card">
          <div class="section-card-head">
            <div>
              <h2>审核状态</h2>
              <p>审核通过后修改素材、落地页或投放设置都会重新送审。</p>
            </div>
          </div>
          <div class="section-card-body review-summary">
            <div class="review-state-row">
              <span>当前审核状态</span>
              <strong>{{ campaign.reviewStatus === 'APPROVED' ? '已通过审核' : campaign.effectiveStatusLabel }}</strong>
            </div>
            <div class="review-state-row">
              <span>已配置广告位</span>
              <strong>{{ campaign.slotCount }} 个</strong>
            </div>
            <div class="review-state-row">
              <span>素材版本</span>
              <strong>v{{ campaign.creativeVersion }}</strong>
            </div>
            <div class="review-state-row">
              <span>已花费与预占</span>
              <strong>{{ formatCents(campaign.spentCents + campaign.reservedCents) }}</strong>
            </div>
            <div class="review-progress">
              <div class="progress-bar">
                <div class="progress-fill" :style="{ width: `${Math.min(100, usagePercent)}%` }" />
              </div>
              <small>预算已使用 {{ formatPct(usagePercent / 100, 1) }}</small>
            </div>
          </div>
        </section>
      </div>

      <section class="creatives-section">
        <div class="section-topline">
          <div>
            <div class="page-head-eyebrow">CREATIVES · 素材</div>
            <h2>各广告位素材</h2>
            <p>同一个计划可以在不同站点、不同入口展示不同内容，但共享总预算。</p>
          </div>
          <span class="creative-count">{{ campaign.creatives.length }} 个广告位</span>
        </div>
        <div class="creative-grid">
          <article v-for="creative in campaign.creatives" :key="creative.slotId" class="creative-card surface-card">
            <div class="creative-image">
              <img v-if="creative.imageUrl" :src="creative.imageUrl" :alt="creative.title" />
              <div v-else class="creative-no-image">文字素材</div>
            </div>
            <div class="creative-body">
              <div class="creative-labels">
                <span class="chip chip-site" :class="`chip-site-${creative.siteId === 'taobaobao' ? 'sh' : creative.siteId === 'weibobo' ? 'zb' : 'sg'}`">
                  {{ creative.siteName }}
                </span>
                <span class="chip">{{ creative.slotName }}</span>
              </div>
              <h3>{{ creative.title }}</h3>
              <p class="creative-copy">{{ creative.body }}</p>
              <div class="creative-cta">{{ creative.ctaText }} <span aria-hidden="true">↗</span></div>
              <div class="creative-links">
                <button type="button" class="creative-link" @click="openLanding(creative.landingUrl)">
                  打开落地页 <span aria-hidden="true">↗</span>
                </button>
                <span v-if="creative.imageUrl" class="creative-image-path">{{ creative.imageUrl }}</span>
              </div>
            </div>
          </article>
        </div>
      </section>

      <section class="surface-card history-card">
        <div class="section-card-head">
          <div>
            <h2>审核与操作记录</h2>
            <p>计划状态、素材版本与每次决定的完整时间线。</p>
          </div>
        </div>
        <div class="section-card-body">
          <div v-if="campaign.reviews?.length" class="timeline">
            <div v-for="review in campaign.reviews" :key="review.id" class="timeline-item">
              <span class="timeline-dot" :class="`act-${review.action.toLowerCase()}`" />
              <div class="timeline-content">
                <div class="timeline-head">
                  <strong>{{ REVIEW_ACTION_LABELS[review.action] || review.action }}</strong>
                  <span>素材 v{{ review.creativeVersion }}</span>
                </div>
                <p v-if="review.note">{{ review.note }}</p>
                <div class="timeline-meta">{{ review.actorName }} · {{ formatDateTime(review.createdAt) }}</div>
              </div>
            </div>
          </div>
          <div v-else class="admin-empty">
            <AdminIcon name="clock" :size="22" />
            <strong>还没有操作记录</strong>
          </div>
        </div>
      </section>
    </template>
  </div>
</template>

<style scoped>
.detail-page {
  gap: 19px;
}

.back-link {
  display: inline-block;
  margin-bottom: 17px;
  color: var(--muted);
  font-size: 12px;
}

.back-link:hover {
  color: var(--accent);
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

.campaign-hero {
  display: grid;
  grid-template-columns: minmax(0, 1.2fr) minmax(290px, 0.75fr);
  align-items: center;
  gap: 35px;
  padding: 22px 24px;
}

.hero-tags {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 7px;
}

.hero-advertiser {
  display: flex;
  align-items: center;
  gap: 11px;
  margin-top: 17px;
}

.advertiser-avatar {
  display: grid;
  place-items: center;
  width: 37px;
  height: 37px;
  border-radius: 11px;
  background: var(--accent-soft);
  color: var(--accent);
  font-size: 15px;
  font-weight: 700;
}

.hero-advertiser strong {
  display: block;
  color: var(--ink);
  font-size: 13px;
  font-weight: 650;
}

.hero-advertiser small {
  color: var(--muted);
  font-size: 10.5px;
}

.hero-budget {
  padding-left: 25px;
  border-left: 1px solid var(--line);
}

.hero-budget-row {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: 12px;
}

.hero-budget-row span {
  color: var(--muted);
  font-size: 11px;
}

.hero-budget-row strong {
  color: var(--ink);
  font-family: var(--font-mono);
  font-size: 21px;
  font-weight: 700;
}

.hero-budget-row.muted strong {
  color: var(--ink-soft);
  font-size: 13px;
  font-weight: 500;
}

.hero-budget .progress-bar {
  height: 5px;
  margin-top: 10px;
}

.hero-budget-meta {
  display: flex;
  justify-content: space-between;
  gap: 10px;
  margin-top: 8px;
  color: var(--muted);
  font-size: 10px;
}

.info-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 16px;
}

.review-summary {
  display: grid;
  gap: 0;
}

.review-state-row {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: 18px;
  padding: 10px 0;
  border-bottom: 1px solid var(--line);
  font-size: 12px;
}

.review-state-row span {
  color: var(--muted);
}

.review-state-row strong {
  color: var(--ink);
  font-weight: 600;
  text-align: right;
}

.review-progress {
  padding-top: 15px;
}

.review-progress .progress-bar {
  height: 5px;
}

.review-progress small {
  display: block;
  margin-top: 7px;
  color: var(--muted);
  font-size: 10.5px;
}

.creatives-section {
  margin-top: 8px;
}

.section-topline {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 20px;
  margin-bottom: 14px;
}

.section-topline h2 {
  margin-top: 6px;
  font-size: 21px;
  letter-spacing: -0.02em;
}

.section-topline p {
  margin-top: 7px;
  color: var(--muted);
  font-size: 12px;
  line-height: 1.65;
}

.creative-count {
  color: var(--muted);
  font-size: 11px;
}

.creative-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 14px;
}

.creative-card {
  display: grid;
  grid-template-columns: 170px minmax(0, 1fr);
  overflow: hidden;
}

.creative-image {
  min-height: 180px;
  background: var(--surface-2);
}

.creative-image img {
  width: 100%;
  height: 100%;
  object-fit: contain;
  padding: 6px;
}

.creative-no-image {
  display: grid;
  place-items: center;
  height: 100%;
  color: var(--muted);
  font-size: 11px;
}

.creative-body {
  min-width: 0;
  padding: 16px 17px 14px;
}

.creative-labels {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}

.creative-body h3 {
  margin-top: 10px;
  color: var(--ink);
  font-size: 16px;
  font-weight: 700;
  line-height: 1.4;
}

.creative-copy {
  display: -webkit-box;
  margin-top: 6px;
  overflow: hidden;
  color: var(--muted);
  font-size: 11.5px;
  line-height: 1.65;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}

.creative-cta {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  margin-top: 10px;
  color: var(--accent);
  font-size: 11px;
  font-weight: 650;
}

.creative-links {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 15px;
  margin-top: 13px;
  padding-top: 11px;
  border-top: 1px solid var(--line);
}

.creative-link {
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--ink-soft);
  font-size: 10.5px;
  font-weight: 600;
}

.creative-link:hover {
  color: var(--accent);
}

.creative-image-path {
  overflow: hidden;
  color: var(--muted);
  font-family: var(--font-mono);
  font-size: 9px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.history-card {
  margin-top: 4px;
}

.timeline {
  display: grid;
  gap: 0;
}

.timeline-item {
  position: relative;
  display: flex;
  gap: 14px;
  padding: 0 0 22px;
}

.timeline-item:last-child {
  padding-bottom: 0;
}

.timeline-item::before {
  content: "";
  position: absolute;
  top: 13px;
  bottom: -6px;
  left: 4px;
  width: 1px;
  background: var(--line);
}

.timeline-item:last-child::before {
  display: none;
}

.timeline-dot {
  position: relative;
  z-index: 1;
  flex: 0 0 9px;
  width: 9px;
  height: 9px;
  margin-top: 5px;
  border: 2px solid var(--surface);
  border-radius: 50%;
  background: var(--accent);
  box-shadow: 0 0 0 1px var(--accent);
}

.timeline-dot.act-approved {
  background: #1d9c71;
  box-shadow: 0 0 0 1px #1d9c71;
}

.timeline-dot.act-rejected {
  background: #d24b4b;
  box-shadow: 0 0 0 1px #d24b4b;
}

.timeline-dot.act-paused {
  background: #8791aa;
  box-shadow: 0 0 0 1px #8791aa;
}

.timeline-content {
  min-width: 0;
}

.timeline-head {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 8px;
}

.timeline-head strong {
  color: var(--ink);
  font-size: 12.5px;
  font-weight: 650;
}

.timeline-head span {
  color: var(--muted);
  font-family: var(--font-mono);
  font-size: 9px;
}

.timeline-content p {
  margin-top: 4px;
  color: var(--ink-soft);
  font-size: 12px;
  line-height: 1.65;
}

.timeline-meta {
  margin-top: 5px;
  color: var(--muted);
  font-size: 10px;
}

.detail-loading {
  display: grid;
  gap: 16px;
}

.detail-skeleton-head {
  height: 180px;
  border-radius: 18px;
}

.detail-loading-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 16px;
}

.detail-skeleton-card {
  height: 250px;
  border-radius: 18px;
}

@media (max-width: 1020px) {
  .info-grid,
  .creative-grid {
    grid-template-columns: 1fr;
  }

  .campaign-hero {
    grid-template-columns: 1fr;
    gap: 20px;
  }

  .hero-budget {
    padding-top: 18px;
    padding-left: 0;
    border-top: 1px solid var(--line);
    border-left: 0;
  }
}

@media (max-width: 700px) {
  .creative-card {
    grid-template-columns: 1fr;
  }

  .creative-image {
    max-height: 190px;
  }

  .creative-image img {
    max-height: 190px;
  }

  .section-topline {
    align-items: flex-start;
    flex-direction: column;
    gap: 6px;
  }

  .detail-loading-grid {
    grid-template-columns: 1fr;
  }
}
</style>
