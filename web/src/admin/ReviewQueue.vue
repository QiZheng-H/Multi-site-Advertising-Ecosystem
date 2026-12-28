<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type { Campaign } from '../types';
import { apiGet, apiPost, errorMessage } from '../lib/api';
import { formatCents, formatDate, formatDateTime } from '../lib/format';
import { REVIEW_STATUS_LABELS } from '../lib/siteConfig';
import { toast } from '../lib/toast';
import AdminIcon from '../components/AdminIcon.vue';

const campaigns = ref<Campaign[]>([]);
const loading = ref(true);
const error = ref('');
const submitting = ref(false);
const modal = ref<{ campaign: Campaign; decision: 'APPROVE' | 'REJECT' } | null>(null);
const note = ref('');
const modalError = ref('');

const pending = computed(() => campaigns.value.filter((item) => item.reviewStatus === 'PENDING_REVIEW'));
const recent = computed(() =>
  campaigns.value
    .filter((item) => ['APPROVED', 'REJECTED'].includes(item.reviewStatus))
    .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
    .slice(0, 6),
);

async function load(): Promise<void> {
  loading.value = true;
  error.value = '';
  try {
    const response = await apiGet<{ items: Campaign[] }>('admin', '/api/campaigns');
    campaigns.value = response.items;
  } catch (err) {
    error.value = errorMessage(err);
  } finally {
    loading.value = false;
  }
}

function openReview(campaign: Campaign, decision: 'APPROVE' | 'REJECT'): void {
  modal.value = { campaign, decision };
  note.value = '';
  modalError.value = '';
}

function closeModal(): void {
  if (submitting.value) return;
  modal.value = null;
  note.value = '';
  modalError.value = '';
}

async function confirmReview(): Promise<void> {
  if (!modal.value || submitting.value) return;
  const { campaign, decision } = modal.value;
  if (decision === 'REJECT' && !note.value.trim()) {
    modalError.value = '驳回时必须填写原因，广告主才能知道如何修改。';
    return;
  }
  submitting.value = true;
  modalError.value = '';
  try {
    await apiPost('admin', `/api/campaigns/${campaign.id}/review`, {
      decision,
      note: note.value.trim(),
    });
    toast(
      decision === 'APPROVE'
        ? `「${campaign.name}」已通过审核，进入投放时段后开始参与推荐`
        : `「${campaign.name}」已驳回`,
      'success',
    );
    modal.value = null;
    note.value = '';
    await load();
  } catch (err) {
    modalError.value = errorMessage(err);
  } finally {
    submitting.value = false;
  }
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') closeModal();
}

watch(
  () => modal.value,
  (value) => {
    if (value) document.body.style.overflow = 'hidden';
    else document.body.style.overflow = '';
  },
);

onMounted(() => {
  document.addEventListener('keydown', onKeydown);
  void load();
});

onBeforeUnmount(() => {
  document.removeEventListener('keydown', onKeydown);
  document.body.style.overflow = '';
});

function statusLabel(status: string): string {
  return REVIEW_STATUS_LABELS[status] || status;
}

function openLanding(url: string): void {
  if (!url) return;
  window.open(url, '_blank', 'noopener');
}
</script>

<template>
  <div class="admin-page review-page">
    <div class="page-head">
      <div class="page-head-copy">
        <div class="page-head-eyebrow">REVIEW QUEUE · 素材与落地页审核</div>
        <h1>审核队列</h1>
        <p>检查素材、落地页与投放范围。审核通过的计划才会在有效时段内参与推荐；修改已通过的计划会重新进入这里。</p>
      </div>
      <div class="page-head-actions">
        <span class="queue-count"><strong>{{ pending.length }}</strong> 个待审核</span>
        <RouterLink to="/admin/campaigns" class="btn">全部计划</RouterLink>
      </div>
    </div>

    <div v-if="loading" class="review-loading">
      <div v-for="n in 2" :key="n" class="skeleton review-skeleton" />
    </div>

    <div v-else-if="error" class="inline-error">
      {{ error }}
      <button type="button" class="text-button" @click="load">重新加载</button>
    </div>

    <template v-else>
      <div v-if="!pending.length" class="surface-card queue-empty">
        <div class="empty-mark"><AdminIcon name="check" :size="30" /></div>
        <h2>审核队列是空的</h2>
        <p>淘宝宝电商系统统一推送新计划、修改已通过的计划或替换落地页后，会重新出现在这里。</p>
        <div class="empty-actions">
          <RouterLink to="/admin/campaigns" class="btn btn-primary">查看全部计划</RouterLink>
          <RouterLink to="/admin/lab" class="btn">去投放实验室</RouterLink>
        </div>
      </div>

      <div v-else class="queue-list">
        <article v-for="campaign in pending" :key="campaign.id" class="surface-card review-card">
          <header class="review-card-head">
            <div class="review-title">
              <div class="review-tags">
                <span class="status-badge status-pending">{{ statusLabel(campaign.reviewStatus) }}</span>
                <span class="chip">{{ campaign.topicLabel }}</span>
                <span class="chip">计划 #{{ campaign.id }}</span>
                <span class="chip">素材 v{{ campaign.creativeVersion }}</span>
              </div>
              <h2>{{ campaign.name }}</h2>
              <p class="review-meta">
                {{ campaign.advertiserName }} · 提交于 {{ campaign.submittedAt ? formatDateTime(campaign.submittedAt) : '—' }}
              </p>
            </div>
            <div class="review-money">
              <span>总预算</span>
              <strong>{{ formatCents(campaign.totalBudgetCents) }}</strong>
              <small>{{ formatDate(campaign.startAt) }} → {{ formatDate(campaign.endAt) }}</small>
            </div>
          </header>

          <div class="review-facts">
            <div>
              <span>每人每日上限</span>
              <strong>{{ campaign.frequencyPerDay }} 次</strong>
            </div>
            <div>
              <span>平台优先级</span>
              <strong>{{ campaign.priority.toFixed(2) }}</strong>
            </div>
            <div>
              <span>广告位数量</span>
              <strong>{{ campaign.slotCount }} 个</strong>
            </div>
            <div>
              <span>已花费 / 预占</span>
              <strong>{{ formatCents(campaign.spentCents) }} / {{ formatCents(campaign.reservedCents) }}</strong>
            </div>
          </div>

          <div class="review-creatives">
            <div v-for="creative in campaign.creatives" :key="creative.slotId" class="review-creative">
              <div class="review-creative-image">
                <img v-if="creative.imageUrl" :src="creative.imageUrl" :alt="creative.title" loading="lazy" />
                <div v-else class="no-image">文字素材</div>
              </div>
              <div class="review-creative-copy">
                <div class="review-creative-tags">
                  <span class="chip chip-site" :class="`chip-site-${creative.siteId === 'taobaobao' ? 'sh' : creative.siteId === 'weibobo' ? 'zb' : 'sg'}`">
                    {{ creative.siteName }}
                  </span>
                  <span class="chip">{{ creative.slotName }}</span>
                </div>
                <h3>{{ creative.title }}</h3>
                <p>{{ creative.body }}</p>
                <div class="review-creative-foot">
                  <span class="cta-preview">{{ creative.ctaText }} ↗</span>
                  <button type="button" class="landing-link" @click="openLanding(creative.landingUrl)">
                    检查落地页 <span aria-hidden="true">↗</span>
                  </button>
                </div>
                <div class="review-landing-path">{{ creative.landingUrl }}</div>
              </div>
            </div>
          </div>

          <footer class="review-card-foot">
            <div class="review-guide">
              <AdminIcon name="shield" :size="16" />
              <span>核对：素材与落地页一致、无虚假收益承诺、落地页可访问、投放范围与主题匹配。</span>
            </div>
            <div class="review-actions">
              <button type="button" class="btn btn-sm reject" @click="openReview(campaign, 'REJECT')">驳回并填写原因</button>
              <button type="button" class="btn btn-sm btn-primary" @click="openReview(campaign, 'APPROVE')">通过并上线</button>
            </div>
          </footer>
        </article>
      </div>

      <section v-if="recent.length" class="surface-card recent-card">
        <div class="section-card-head">
          <div>
            <h2>最近完成的审核</h2>
            <p>按最近更新时间排列，保留完整审核历史。</p>
          </div>
          <RouterLink to="/admin/campaigns" class="section-link">查看全部计划 →</RouterLink>
        </div>
        <div class="section-card-body">
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>计划</th>
                  <th>广告主</th>
                  <th>结果</th>
                  <th>更新时间</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="item in recent" :key="item.id">
                  <td>
                    <RouterLink :to="`/admin/campaigns/${item.id}`" class="recent-link">{{ item.name }}</RouterLink>
                  </td>
                  <td>{{ item.advertiserName }}</td>
                  <td>
                    <span class="status-badge" :class="item.reviewStatus === 'APPROVED' ? 'status-active' : 'status-rejected'">
                      {{ statusLabel(item.reviewStatus) }}
                    </span>
                  </td>
                  <td>{{ formatDateTime(item.updatedAt) }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </template>

    <Teleport to="body">
      <Transition name="modal">
        <div
          v-if="modal"
          class="theme-admin review-modal-layer"
          role="dialog"
          aria-modal="true"
          :aria-label="modal.decision === 'APPROVE' ? '通过审核' : '驳回计划'"
          @click.self="closeModal"
        >
          <div class="review-modal-card">
            <div class="modal-head">
              <div>
                <div class="modal-eyebrow">{{ modal.decision === 'APPROVE' ? 'APPROVE CAMPAIGN' : 'REJECT CAMPAIGN' }}</div>
                <h2>{{ modal.decision === 'APPROVE' ? '确认通过这条计划？' : '驳回并说明修改要求' }}</h2>
                <p>{{ modal.campaign.name }} · {{ modal.campaign.advertiserName }}</p>
              </div>
              <button type="button" class="modal-close" aria-label="关闭" @click="closeModal">×</button>
            </div>
            <div v-if="modal.decision === 'APPROVE'" class="modal-body">
              <p class="modal-copy">
                通过后，计划会在投放时段内、预算与频次允许时参与推荐。它的素材版本为 v{{ modal.campaign.creativeVersion }}；之后的修改会自动重新进入审核。
              </p>
              <label class="field">
                <span class="field-label">审核备注（可选）</span>
                <textarea v-model="note" class="textarea" placeholder="例如：素材与落地页一致，允许上线。"></textarea>
              </label>
            </div>
            <div v-else class="modal-body">
              <p class="modal-copy">驳回后淘宝宝商家的广告会回传为“已驳回”，商家可在淘宝宝修改素材与落地页，再由电商系统统一重新送审。请写下具体原因，方便对方修改。</p>
              <label class="field">
                <span class="field-label">驳回原因（必填）</span>
                <textarea
                  v-model="note"
                  class="textarea"
                  placeholder="例如：素材出现“稳赚不赔”等收益承诺，缺少风险提示；落地页与素材内容不一致。"
                  autofocus
                ></textarea>
              </label>
            </div>
            <div v-if="modalError" class="inline-error">{{ modalError }}</div>
            <div class="modal-actions">
              <button type="button" class="btn btn-ghost" :disabled="submitting" @click="closeModal">取消</button>
              <button
                type="button"
                class="btn"
                :class="modal.decision === 'APPROVE' ? 'btn-primary' : 'btn-danger'"
                :disabled="submitting"
                @click="confirmReview"
              >
                <span v-if="submitting" class="spinner" />
                {{ submitting ? '正在提交…' : modal.decision === 'APPROVE' ? '确认通过' : '确认驳回' }}
              </button>
            </div>
          </div>
        </div>
      </Transition>
    </Teleport>
  </div>
</template>

<style scoped>
.queue-count {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  align-self: center;
  color: var(--muted);
  font-size: 12px;
}

.queue-count strong {
  color: var(--accent);
  font-size: 20px;
  font-weight: 700;
}

.review-loading {
  display: grid;
  gap: 16px;
}

.review-skeleton {
  height: 420px;
  border-radius: 18px;
}

.queue-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 65px 30px;
  text-align: center;
}

.empty-mark {
  display: grid;
  place-items: center;
  width: 66px;
  height: 66px;
  border-radius: 50%;
  background: rgba(28, 135, 94, 0.1);
  color: #18875e;
}

.queue-empty h2 {
  margin-top: 18px;
  color: var(--ink);
  font-size: 23px;
  letter-spacing: -0.02em;
}

.queue-empty p {
  max-width: 430px;
  margin-top: 8px;
  color: var(--muted);
  font-size: 12.5px;
  line-height: 1.75;
}

.empty-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 9px;
  margin-top: 22px;
}

.queue-list {
  display: grid;
  gap: 18px;
}

.review-card {
  overflow: hidden;
}

.review-card-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 24px;
  padding: 22px 24px 18px;
}

.review-tags {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.review-title h2 {
  margin-top: 12px;
  color: var(--ink);
  font-size: 23px;
  line-height: 1.25;
  letter-spacing: -0.025em;
}

.review-meta {
  margin-top: 6px;
  color: var(--muted);
  font-size: 11.5px;
}

.review-money {
  flex: 0 0 auto;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 2px;
}

.review-money span {
  color: var(--muted);
  font-size: 10.5px;
}

.review-money strong {
  color: var(--ink);
  font-family: var(--font-mono);
  font-size: 21px;
  font-weight: 700;
}

.review-money small {
  margin-top: 3px;
  color: var(--muted);
  font-size: 10px;
}

.review-facts {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 0;
  padding: 0 24px;
  border-top: 1px solid var(--line);
  border-bottom: 1px solid var(--line);
  background: var(--surface-2);
}

.review-facts > div {
  padding: 12px 18px 12px 0;
}

.review-facts > div + div {
  padding-left: 18px;
  border-left: 1px solid var(--line);
}

.review-facts span {
  display: block;
  color: var(--muted);
  font-size: 10px;
}

.review-facts strong {
  display: block;
  margin-top: 4px;
  color: var(--ink);
  font-size: 12px;
  font-weight: 650;
}

.review-creatives {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0;
  padding: 0 24px;
}

.review-creative {
  display: flex;
  gap: 15px;
  padding: 18px 0;
}

.review-creative:nth-child(odd) {
  padding-right: 20px;
}

.review-creative:nth-child(even) {
  padding-left: 20px;
  border-left: 1px solid var(--line);
}

.review-creative-image {
  flex: 0 0 130px;
  width: 130px;
  height: 94px;
  overflow: hidden;
  border-radius: 9px;
  background: var(--surface-2);
}

.review-creative-image img {
  width: 100%;
  height: 100%;
  object-fit: contain;
  padding: 4px;
}

.no-image {
  display: grid;
  place-items: center;
  height: 100%;
  color: var(--muted);
  font-size: 10px;
}

.review-creative-copy {
  min-width: 0;
}

.review-creative-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.review-creative-copy h3 {
  margin-top: 7px;
  color: var(--ink);
  font-size: 13.5px;
  line-height: 1.4;
}

.review-creative-copy p {
  display: -webkit-box;
  margin-top: 4px;
  overflow: hidden;
  color: var(--muted);
  font-size: 11px;
  line-height: 1.6;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}

.review-creative-foot {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 10px;
  margin-top: 8px;
}

.cta-preview {
  color: var(--accent);
  font-size: 10.5px;
  font-weight: 650;
}

.landing-link {
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--ink-soft);
  font-size: 10.5px;
  font-weight: 600;
}

.landing-link:hover {
  color: var(--accent);
}

.review-landing-path {
  margin-top: 4px;
  overflow: hidden;
  color: var(--muted);
  font-family: var(--font-mono);
  font-size: 9px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.review-card-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 20px;
  padding: 15px 24px;
  border-top: 1px solid var(--line);
  background: var(--surface-2);
}

.review-guide {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--muted);
  font-size: 10.5px;
  line-height: 1.6;
}

.review-guide svg {
  color: var(--accent-2);
}

.review-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 8px;
  flex: 0 0 auto;
}

.btn.reject {
  border-color: color-mix(in srgb, #cc4040 33%, var(--line));
  color: #a33636;
}

.recent-card {
  margin-top: 4px;
}

.recent-link {
  color: var(--ink);
  font-weight: 600;
}

.recent-link:hover {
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

.review-modal-layer {
  position: fixed;
  inset: 0;
  z-index: 220;
  display: grid;
  place-items: center;
  padding: 24px;
  background: rgba(8, 12, 22, 0.58);
  backdrop-filter: blur(7px);
}

.review-modal-card {
  width: min(560px, 100%);
  max-height: 90vh;
  overflow: auto;
  padding: 25px;
  border: 1px solid var(--line);
  border-radius: 20px;
  background: var(--surface);
  color: var(--ink);
  box-shadow: 0 45px 100px -35px rgba(0, 0, 0, 0.6);
}

.modal-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 20px;
}

.modal-eyebrow {
  color: var(--accent);
  font-family: var(--font-mono);
  font-size: 9px;
  font-weight: 600;
  letter-spacing: 0.14em;
}

.modal-head h2 {
  margin-top: 8px;
  color: var(--ink);
  font-size: 22px;
  line-height: 1.25;
  letter-spacing: -0.02em;
}

.modal-head p {
  margin-top: 6px;
  color: var(--muted);
  font-size: 11.5px;
}

.modal-close {
  width: 32px;
  height: 32px;
  flex: 0 0 auto;
  border: 1px solid var(--line);
  border-radius: 50%;
  background: transparent;
  color: var(--muted);
  font-size: 20px;
  line-height: 1;
}

.modal-body {
  display: grid;
  gap: 14px;
  margin-top: 18px;
}

.modal-copy {
  color: var(--ink-soft);
  font-size: 12px;
  line-height: 1.75;
}

.modal-actions {
  display: flex;
  justify-content: flex-end;
  gap: 9px;
  margin-top: 18px;
}

.review-modal-layer .inline-error {
  margin-top: 14px;
}

.modal-enter-active,
.modal-leave-active {
  transition: opacity 0.2s ease;
}

.modal-enter-active .review-modal-card,
.modal-leave-active .review-modal-card {
  transition: transform 0.24s var(--ease);
}

.modal-enter-from,
.modal-leave-to {
  opacity: 0;
}

.modal-enter-from .review-modal-card,
.modal-leave-to .review-modal-card {
  transform: translateY(14px) scale(0.98);
}

@media (max-width: 1000px) {
  .review-creatives {
    grid-template-columns: 1fr;
  }

  .review-creative:nth-child(odd),
  .review-creative:nth-child(even) {
    padding-right: 0;
    padding-left: 0;
  }

  .review-creative:nth-child(even) {
    border-left: 0;
    border-top: 1px solid var(--line);
  }

  .review-facts {
    grid-template-columns: 1fr 1fr;
  }

  .review-facts > div:nth-child(3) {
    padding-left: 0;
    border-left: 0;
  }
}

@media (max-width: 720px) {
  .review-card-head {
    flex-direction: column;
    gap: 12px;
    padding: 18px 16px 14px;
  }

  .review-money {
    align-items: flex-start;
  }

  .review-facts,
  .review-creatives {
    padding-inline: 16px;
  }

  .review-card-foot {
    align-items: flex-start;
    flex-direction: column;
    padding-inline: 16px;
  }

  .review-actions {
    justify-content: flex-start;
  }

  .review-creative {
    flex-direction: column;
  }

  .review-creative-image {
    flex-basis: auto;
    width: 100%;
    height: 150px;
  }

  .review-title h2 {
    font-size: 21px;
  }
}
</style>
