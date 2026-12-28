<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { apiGet, errorMessage } from '../../../lib/api';
import { formatDateTime } from '../../../lib/format';

interface AuditLog {
  id: number;
  actorId: number | null;
  actorName: string;
  action: string;
  actionLabel: string;
  targetType: string;
  targetId: string;
  summary: string;
  createdAt: string;
}

const logs = ref<AuditLog[]>([]);
const loading = ref(true);
const error = ref('');
const keyword = ref('');
const actionFilter = ref('all');

const actionOptions = computed(() => {
  const map = new Map<string, string>();
  for (const log of logs.value) map.set(log.action, log.actionLabel);
  return [...map.entries()].map(([value, label]) => ({ value, label }));
});

const filteredLogs = computed(() => {
  const q = keyword.value.trim().toLowerCase();
  return logs.value.filter((log) => {
    if (actionFilter.value !== 'all' && log.action !== actionFilter.value) return false;
    if (!q) return true;
    return (
      log.summary.toLowerCase().includes(q) ||
      log.actorName.toLowerCase().includes(q) ||
      log.actionLabel.toLowerCase().includes(q) ||
      log.targetId.toLowerCase().includes(q)
    );
  });
});

const hasFilter = computed(() => Boolean(keyword.value.trim() || actionFilter.value !== 'all'));

async function load(): Promise<void> {
  loading.value = true;
  error.value = '';
  try {
    const result = await apiGet<{ logs: AuditLog[] }>('taobaobao', '/api/admin/audit-logs?limit=100');
    logs.value = result.logs;
  } catch (err) {
    error.value = errorMessage(err);
  } finally {
    loading.value = false;
  }
}

onMounted(load);

function clearFilters(): void {
  keyword.value = '';
  actionFilter.value = 'all';
}

function actionTone(log: AuditLog): string {
  if (log.action.startsWith('USER_')) return 'user';
  if (log.action.startsWith('PRODUCT_')) return 'product';
  return 'other';
}

function targetLabel(log: AuditLog): string {
  const type = log.targetType === 'user' ? '账号' : log.targetType === 'product' ? '商品' : log.targetType;
  return `${type} #${log.targetId}`;
}
</script>

<template>
  <div class="admin-page logs-page">
    <header class="al-head">
      <div>
        <div class="page-head-eyebrow">AUDIT TRAIL · 操作审计</div>
        <h2>每一次管理动作，都有迹可循。</h2>
        <p>记录电商管理员在账号与商品治理上的实际操作。日志保存操作人、动作、目标和摘要，便于回溯；最多显示最近 100 条。</p>
      </div>
      <div class="page-head-actions">
        <button type="button" class="btn" :disabled="loading" @click="load">
          {{ loading ? '刷新中…' : '刷新日志' }}
        </button>
        <RouterLink to="/admin/overview" class="btn">返回管理概览 →</RouterLink>
      </div>
    </header>

    <div v-if="error" class="inline-error al-error">
      {{ error }}
      <button type="button" class="al-text-btn" @click="load">重试</button>
    </div>

    <section class="surface-card al-filter-card" aria-label="日志筛选">
      <div class="al-meta">
        <span class="al-meta-dot" aria-hidden="true" />
        最近 {{ logs.length }} 条审计记录 · {{ logs.length ? formatDateTime(logs[0].createdAt) : '暂无' }}
      </div>
      <div class="al-toolbar">
        <label class="al-search">
          <span class="sr-only">搜索管理日志</span>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="10.5" cy="10.5" r="6.5" />
            <path d="m16 16 5 5" />
          </svg>
          <input v-model="keyword" type="search" placeholder="搜索操作人、摘要或对象编号" />
        </label>
        <select v-model="actionFilter" class="select al-action-select" aria-label="按操作类型筛选">
          <option value="all">全部操作</option>
          <option v-for="option in actionOptions" :key="option.value" :value="option.value">{{ option.label }}</option>
        </select>
        <button v-if="hasFilter" type="button" class="al-clear-filter" @click="clearFilters">清除筛选</button>
      </div>
    </section>

    <div v-if="loading && !logs.length" class="surface-card al-loading">
      <span class="spinner" /> 正在读取管理日志…
    </div>

    <section v-else-if="!logs.length" class="surface-card al-empty">
      <strong>还没有管理操作记录</strong>
      <p>创建账号、修改显示名称、重置密码、启停账号或上下架商品后，这里会出现审计记录。</p>
      <RouterLink to="/admin/users" class="btn btn-sm">去账号管理 →</RouterLink>
    </section>

    <section v-else-if="!filteredLogs.length" class="surface-card al-empty">
      <strong>没有符合条件的日志</strong>
      <p>换一个关键词或操作类型筛选。</p>
      <button type="button" class="btn btn-sm" @click="clearFilters">查看全部日志</button>
    </section>

    <section v-else class="surface-card al-list">
      <div class="al-list-head">
        <span>操作时间</span>
        <span>操作与对象</span>
        <span>执行人</span>
      </div>
      <article v-for="log in filteredLogs" :key="log.id" class="al-row">
        <time class="al-time">{{ formatDateTime(log.createdAt) }}</time>
        <span class="al-timeline" aria-hidden="true">
          <i :class="`tone-${actionTone(log)}`" />
        </span>
        <div class="al-copy">
          <div class="al-copy-head">
            <span class="al-action" :class="`tone-${actionTone(log)}`">{{ log.actionLabel }}</span>
            <span class="al-target">{{ targetLabel(log) }}</span>
          </div>
          <p>{{ log.summary }}</p>
        </div>
        <div class="al-actor">
          <span class="al-actor-avatar">{{ log.actorName.slice(0, 1) }}</span>
          <span>
            <strong>{{ log.actorName }}</strong>
            <small>电商管理员</small>
          </span>
        </div>
      </article>
    </section>

    <p class="al-footnote">
      审计日志只增不删，用于课程演示与问题排查。日志中的账号 ID 与本地 users.local_user_id 对应；管理员操作不会修改广告平台账本。
    </p>
  </div>
</template>

<style scoped>
.logs-page {
  --al-border: #e9e1d8;
  --al-muted: #8b8076;
  --al-ink: #2d221b;
}

.al-head {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 28px;
}

.al-head h2 {
  margin: 6px 0 0;
  font-size: clamp(24px, 2.4vw, 32px);
  font-weight: 750;
  line-height: 1.15;
  letter-spacing: -0.04em;
}

.al-head p {
  max-width: 760px;
  margin-top: 8px;
  color: var(--al-muted);
  font-size: 12.5px;
  line-height: 1.75;
}

.al-error {
  display: flex;
  justify-content: space-between;
  gap: 16px;
}

.al-text-btn {
  border: 0;
  background: transparent;
  color: inherit;
  font-size: 12px;
  font-weight: 650;
  text-decoration: underline;
}

.al-filter-card {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  padding: 13px 18px;
  border-color: var(--al-border);
}

.al-meta {
  display: flex;
  align-items: center;
  gap: 8px;
  color: #7b6c5f;
  font-size: 11.5px;
  white-space: nowrap;
}

.al-meta-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #ff6a25;
  box-shadow: 0 0 0 4px #fff1e6;
}

.al-toolbar {
  display: flex;
  flex: 1;
  align-items: center;
  justify-content: flex-end;
  gap: 9px;
  min-width: 270px;
}

.al-search {
  position: relative;
  flex: 1;
  max-width: 300px;
}

.al-search svg {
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

.al-search input {
  width: 100%;
  height: 37px;
  padding: 0 12px 0 35px;
  border: 1px solid #e4d8cc;
  border-radius: 10px;
  background: #fff;
  color: var(--al-ink);
  font-size: 12px;
  outline: none;
}

.al-search input:focus {
  border-color: #ffae7a;
  box-shadow: 0 0 0 3px rgba(255, 80, 0, 0.08);
}

.al-action-select {
  width: 127px;
  height: 37px;
  padding: 0 8px;
  border-radius: 10px;
  font-size: 12px;
}

.al-clear-filter {
  border: 0;
  background: transparent;
  color: #b06934;
  font-size: 11.5px;
  text-decoration: underline;
  white-space: nowrap;
}

.al-loading {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 28px;
  color: var(--al-muted);
  font-size: 12px;
}

.al-empty {
  display: flex;
  align-items: center;
  flex-direction: column;
  gap: 7px;
  padding: 52px 20px;
  border-color: var(--al-border);
  color: var(--al-muted);
  text-align: center;
  font-size: 12px;
}

.al-empty strong {
  color: var(--al-ink);
  font-size: 15px;
}

.al-empty p {
  max-width: 500px;
  margin-bottom: 8px;
}

.al-list {
  border-color: var(--al-border);
  overflow: hidden;
  box-shadow: 0 24px 70px -58px rgba(72, 43, 20, 0.5);
}

.al-list-head {
  display: grid;
  grid-template-columns: 128px 20px minmax(0, 1fr) 170px;
  gap: 14px;
  padding: 12px 22px;
  border-bottom: 1px solid var(--al-border);
  background: #fcfaf7;
  color: #9d9084;
  font-size: 10px;
  font-weight: 650;
  letter-spacing: 0.05em;
}

.al-list-head span:nth-child(2) {
  grid-column: 3;
}

.al-list-head span:nth-child(3) {
  grid-column: 4;
}

.al-row {
  display: grid;
  grid-template-columns: 128px 20px minmax(0, 1fr) 170px;
  align-items: start;
  gap: 14px;
  padding: 17px 22px;
  border-bottom: 1px solid #f0e9e1;
}

.al-row:last-child {
  border-bottom: 0;
}

.al-time {
  padding-top: 2px;
  color: #a2968a;
  font-size: 10.5px;
  white-space: nowrap;
}

.al-timeline {
  position: relative;
  display: flex;
  justify-content: center;
  align-self: stretch;
}

.al-timeline::before {
  content: "";
  position: absolute;
  top: 14px;
  bottom: -34px;
  width: 1px;
  background: #efe6dc;
}

.al-row:last-child .al-timeline::before {
  display: none;
}

.al-timeline i {
  position: relative;
  z-index: 1;
  width: 9px;
  height: 9px;
  margin-top: 5px;
  border: 2px solid #fffaf5;
  border-radius: 50%;
  background: #ff7a34;
  box-shadow: 0 0 0 1px #ffc6a0;
}

.al-timeline i.tone-product {
  background: #2c9168;
  box-shadow: 0 0 0 1px #a9d7c1;
}

.al-timeline i.tone-other {
  background: #7e8a9e;
  box-shadow: 0 0 0 1px #c7cfdb;
}

.al-copy {
  min-width: 0;
}

.al-copy-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 7px;
}

.al-action {
  color: #ad4b16;
  font-size: 12.5px;
  font-weight: 700;
}

.al-action.tone-product {
  color: #287554;
}

.al-action.tone-other {
  color: #6d788a;
}

.al-target {
  padding: 1px 6px;
  border-radius: 5px;
  background: #f3ede7;
  color: #93877b;
  font-family: var(--font-mono);
  font-size: 9.5px;
}

.al-copy p {
  margin-top: 3px;
  color: #65584d;
  font-size: 11.5px;
  line-height: 1.6;
  overflow-wrap: anywhere;
}

.al-actor {
  display: flex;
  align-items: center;
  gap: 8px;
}

.al-actor-avatar {
  display: grid;
  flex: 0 0 auto;
  place-items: center;
  width: 28px;
  height: 28px;
  border-radius: 9px;
  background: #2e241e;
  color: #ffb98d;
  font-size: 11px;
  font-weight: 700;
}

.al-actor strong {
  display: block;
  color: #514034;
  font-size: 11px;
  font-weight: 650;
}

.al-actor small {
  display: block;
  color: #a4978b;
  font-size: 10px;
}

.al-footnote {
  color: #a0958b;
  font-size: 11px;
  line-height: 1.7;
}

@media (max-width: 1040px) {
  .al-filter-card {
    align-items: flex-start;
    flex-direction: column;
  }

  .al-toolbar {
    width: 100%;
    justify-content: flex-start;
    min-width: 0;
  }

  .al-search {
    max-width: none;
  }

  .al-list-head {
    display: none;
  }

  .al-row {
    grid-template-columns: 20px minmax(0, 1fr);
  }

  .al-time {
    grid-column: 2;
    grid-row: 1;
    padding-top: 0;
  }

  .al-timeline {
    grid-column: 1;
    grid-row: 1 / span 3;
  }

  .al-copy {
    grid-column: 1 / -1;
  }

  .al-actor {
    grid-column: 1 / -1;
    padding-left: 34px;
  }
}

@media (max-width: 720px) {
  .al-head {
    align-items: flex-start;
    flex-direction: column;
    gap: 14px;
  }

  .al-toolbar {
    flex-wrap: wrap;
  }
}
</style>
