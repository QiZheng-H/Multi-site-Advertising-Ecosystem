<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { apiGet, errorMessage } from '../../../lib/api';
import { formatDateTime, formatNumber } from '../../../lib/format';

interface AccountCounts {
  total: number;
  reader: number;
  merchant: number;
  admin: number;
  active: number;
  disabled: number;
}

interface ProductCounts {
  total: number;
  active: number;
  inactive: number;
  syncFailed: number;
}

interface TopicCount {
  id: string;
  label: string;
  count: number;
  active: number;
}

interface RecentUser {
  id: number;
  email: string;
  displayName: string;
  role: string;
  roleLabel: string;
  status: string;
  productCount: number;
  createdAt: string;
}

interface AuditLog {
  id: number;
  actorName: string;
  action: string;
  actionLabel: string;
  summary: string;
  createdAt: string;
}

interface Overview {
  accounts: AccountCounts;
  products: ProductCounts;
  byTopic: TopicCount[];
  recentUsers: RecentUser[];
  recentLogs: AuditLog[];
  generatedAt: string;
}

const data = ref<Overview | null>(null);
const loading = ref(true);
const error = ref('');

const maxTopicCount = computed(() =>
  Math.max(1, ...(data.value?.byTopic || []).map((topic) => topic.count)),
);

function topicBarWidth(count: number): string {
  return `${Math.max(0, Math.round((count / maxTopicCount.value) * 100))}%`;
}

async function load(): Promise<void> {
  loading.value = true;
  error.value = '';
  try {
    data.value = await apiGet<Overview>('taobaobao', '/api/admin/overview');
  } catch (err) {
    error.value = errorMessage(err);
  } finally {
    loading.value = false;
  }
}

onMounted(load);
</script>

<template>
  <div class="admin-page overview-page">
    <section class="ov-intro">
      <div>
        <div class="page-head-eyebrow">OVERVIEW · 商城治理总览</div>
        <h2>三类账号，一个清晰的治理台。</h2>
        <p>
          用户、电商商家、电商管理员都是淘宝宝本地账号。这里汇总账号状态与商家商品，平台管理员只做治理，不代替商家经营。
        </p>
      </div>
      <div class="page-head-actions">
        <button type="button" class="btn" :disabled="loading" @click="load">
          {{ loading ? '刷新中…' : '刷新数据' }}
        </button>
        <RouterLink to="/admin/users" class="btn btn-primary">管理账号 →</RouterLink>
      </div>
    </section>

    <div v-if="error" class="inline-error ov-error">
      {{ error }}
      <button type="button" class="ov-retry" @click="load">重新加载</button>
    </div>

    <template v-if="data">
      <section class="kpi-grid ov-kpis" aria-label="关键数据">
        <article class="kpi-card">
          <div class="kpi-top">
            <span class="kpi-label">平台账号</span>
            <span class="kpi-icon ov-kpi-icon">号</span>
          </div>
          <div class="kpi-value">{{ formatNumber(data.accounts.total) }}<small>个</small></div>
          <div class="kpi-sub">
            用户 {{ data.accounts.reader }} · 商家 {{ data.accounts.merchant }} · 管理员 {{ data.accounts.admin }}
          </div>
        </article>

        <article class="kpi-card">
          <div class="kpi-top">
            <span class="kpi-label">电商商家</span>
            <span class="kpi-icon ov-kpi-icon">商</span>
          </div>
          <div class="kpi-value">{{ formatNumber(data.accounts.merchant) }}<small>位</small></div>
          <div class="kpi-sub">商品归属商家，商家只能管理自己名下的商品与广告</div>
        </article>

        <article class="kpi-card">
          <div class="kpi-top">
            <span class="kpi-label">在售商品</span>
            <span class="kpi-icon ov-kpi-icon">品</span>
          </div>
          <div class="kpi-value">{{ formatNumber(data.products.active) }}<small>件</small></div>
          <div class="kpi-sub">
            全部 {{ data.products.total }} 件 · 已下架 {{ data.products.inactive }} 件
          </div>
        </article>

        <article class="kpi-card" :class="{ 'is-warn': data.accounts.disabled > 0 || data.products.syncFailed > 0 }">
          <div class="kpi-top">
            <span class="kpi-label">需要留意</span>
            <span class="kpi-icon ov-kpi-icon">!</span>
          </div>
          <div class="kpi-value">{{ formatNumber(data.accounts.disabled) }}<small>个停用账号</small></div>
          <div class="kpi-sub" :class="{ warn: data.products.syncFailed > 0 }">
            商品同步失败 <strong>{{ data.products.syncFailed }}</strong> 件
            <RouterLink v-if="data.products.syncFailed" to="/admin/products" class="ov-inline-link">
              去处理 →
            </RouterLink>
          </div>
        </article>
      </section>

      <div class="ov-grid">
        <section class="surface-card ov-panel">
          <div class="section-card-head">
            <div>
              <h2>商品主题分布</h2>
              <p>按淘宝宝商品的主题统计，不含广告曝光与投放数据。</p>
            </div>
            <RouterLink to="/admin/products" class="section-link">查看商品 →</RouterLink>
          </div>
          <div class="section-card-body">
            <div v-for="topic in data.byTopic" :key="topic.id" class="ov-topic-row">
              <span class="ov-topic-name">{{ topic.label }}</span>
              <span class="ov-topic-track">
                <i :style="{ width: topicBarWidth(topic.count) }" />
              </span>
              <span class="ov-topic-count">{{ topic.count }} 件</span>
            </div>
          </div>
        </section>

        <section class="surface-card ov-panel">
          <div class="section-card-head">
            <div>
              <h2>最近管理操作</h2>
              <p>账号启停、密码重置与商品治理的审计记录。</p>
            </div>
            <RouterLink to="/admin/logs" class="section-link">全部日志 →</RouterLink>
          </div>
          <div class="section-card-body ov-log-body">
            <div v-if="!data.recentLogs.length" class="ov-empty">
              <strong>还没有管理记录</strong>
              <span>创建账号或上下架商品后，操作会记录在这里。</span>
            </div>
            <div v-for="log in data.recentLogs" :key="log.id" class="ov-log-row">
              <span class="ov-log-dot" aria-hidden="true" />
              <div class="ov-log-copy">
                <div class="ov-log-head">
                  <strong>{{ log.actionLabel }}</strong>
                  <span>{{ log.actorName }}</span>
                </div>
                <p>{{ log.summary }}</p>
                <small>{{ formatDateTime(log.createdAt) }}</small>
              </div>
            </div>
          </div>
        </section>
      </div>

      <section class="surface-card ov-users-card">
        <div class="section-card-head">
          <div>
            <h2>最近加入的账号</h2>
            <p>最新创建的本地账号，按账号编号倒序排列。</p>
          </div>
          <RouterLink to="/admin/users" class="section-link">全部账号 →</RouterLink>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>账号</th>
                <th>角色</th>
                <th>状态</th>
                <th>商品</th>
                <th>创建时间</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="user in data.recentUsers" :key="user.id">
                <td>
                  <div class="ov-user-cell">
                    <span class="ov-avatar" :class="`role-${user.role}`">{{ user.displayName.slice(0, 1) }}</span>
                    <span>
                      <strong>{{ user.displayName }}</strong>
                      <small>{{ user.email }} · #{{ user.id }}</small>
                    </span>
                  </div>
                </td>
                <td><span class="ov-role-badge" :class="`role-${user.role}`">{{ user.roleLabel }}</span></td>
                <td>
                  <span class="ov-status" :class="user.status === 'active' ? 'is-on' : 'is-off'">
                    <i />{{ user.status === 'active' ? '启用' : '已停用' }}
                  </span>
                </td>
                <td class="ov-num">{{ user.role === 'merchant' ? `${user.productCount} 件` : '—' }}</td>
                <td class="ov-muted">{{ formatDateTime(user.createdAt) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <div class="ov-updated">数据生成于 {{ formatDateTime(data.generatedAt) }} · Asia/Shanghai</div>
    </template>

    <div v-else-if="loading" class="ov-loading">
      <div class="skeleton ov-skeleton" />
      <div class="skeleton ov-skeleton" />
    </div>
  </div>
</template>

<style scoped>
.overview-page {
  --ov-orange: #ff5000;
  --ov-border: #e9e1d8;
  --ov-muted: #8b8076;
  gap: 22px;
}

.ov-intro {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 28px;
}

.ov-intro h2 {
  margin: 7px 0 0;
  font-size: clamp(22px, 2.2vw, 30px);
  font-weight: 750;
  line-height: 1.25;
  letter-spacing: -0.035em;
}

.ov-intro p {
  max-width: 720px;
  margin-top: 8px;
  color: var(--ov-muted);
  font-size: 12.5px;
  line-height: 1.75;
}

.ov-error {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
}

.ov-retry {
  border: 0;
  background: transparent;
  color: inherit;
  font-size: 12px;
  font-weight: 650;
  text-decoration: underline;
}

.ov-kpis {
  grid-template-columns: repeat(4, minmax(0, 1fr));
}

.ov-kpi-icon {
  width: 31px;
  height: 31px;
  border-radius: 10px;
  background: #fff0e5;
  color: #d65312;
  font-family: var(--font-serif);
  font-size: 16px;
  font-weight: 800;
}

.ov-kpis .kpi-card {
  border-color: var(--ov-border);
  box-shadow: 0 22px 50px -46px rgba(72, 43, 20, 0.55);
}

.ov-kpis .kpi-value small {
  color: var(--ov-muted);
}

.ov-kpis .kpi-card.is-warn {
  background: linear-gradient(145deg, #fffaf6, #fff4ea);
}

.ov-kpis .kpi-sub {
  line-height: 1.55;
}

.ov-inline-link {
  color: var(--ov-orange);
  font-weight: 650;
}

.ov-grid {
  display: grid;
  grid-template-columns: minmax(0, 1.08fr) minmax(0, 0.92fr);
  gap: 20px;
}

.ov-panel {
  border-color: var(--ov-border);
  box-shadow: 0 26px 70px -60px rgba(72, 43, 20, 0.6);
}

.ov-topic-row {
  display: grid;
  grid-template-columns: 82px minmax(0, 1fr) 50px;
  align-items: center;
  gap: 13px;
  padding: 8px 0;
}

.ov-topic-name {
  font-size: 12px;
  font-weight: 600;
  color: #4a3b31;
}

.ov-topic-track {
  display: block;
  height: 7px;
  overflow: hidden;
  border-radius: 99px;
  background: #f0eae3;
}

.ov-topic-track i {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: linear-gradient(90deg, #ff9a62, #ff5000);
}

.ov-topic-count {
  color: var(--ov-muted);
  font-size: 11.5px;
  text-align: right;
}

.ov-log-body {
  max-height: 306px;
  overflow-y: auto;
}

.ov-log-row {
  display: flex;
  gap: 12px;
  padding: 11px 0;
  border-bottom: 1px solid #f1ebe4;
}

.ov-log-row:last-child {
  border-bottom: 0;
}

.ov-log-dot {
  flex: 0 0 auto;
  width: 7px;
  height: 7px;
  margin-top: 6px;
  border-radius: 50%;
  background: var(--ov-orange);
  box-shadow: 0 0 0 4px #fff1e6;
}

.ov-log-copy {
  min-width: 0;
  flex: 1;
}

.ov-log-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
}

.ov-log-head strong {
  font-size: 12.5px;
  color: #392a20;
}

.ov-log-head span {
  color: var(--ov-muted);
  font-size: 10.5px;
}

.ov-log-copy p {
  margin-top: 2px;
  color: #6f6258;
  font-size: 11.5px;
  line-height: 1.55;
  overflow-wrap: anywhere;
}

.ov-log-copy small {
  display: block;
  margin-top: 3px;
  color: #aea197;
  font-size: 10px;
}

.ov-empty {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 24px 0;
  color: var(--ov-muted);
  font-size: 12px;
}

.ov-empty strong {
  color: #4d3f34;
}

.ov-users-card {
  border-color: var(--ov-border);
  box-shadow: 0 26px 70px -60px rgba(72, 43, 20, 0.6);
  overflow: hidden;
}

.ov-users-card .table-wrap {
  margin-top: 12px;
}

.ov-users-card .data-table th {
  background: #fcfaf7;
}

.ov-user-cell {
  display: flex;
  align-items: center;
  gap: 10px;
}

.ov-avatar {
  display: grid;
  flex: 0 0 auto;
  place-items: center;
  width: 33px;
  height: 33px;
  border-radius: 11px;
  background: #f2ece5;
  color: #71513b;
  font-size: 13px;
  font-weight: 700;
}

.ov-avatar.role-merchant {
  background: #fff0e3;
  color: #9a4c19;
}

.ov-avatar.role-admin {
  background: #2b221d;
  color: #ffb788;
}

.ov-user-cell strong {
  display: block;
  color: #30241c;
  font-size: 12.5px;
  font-weight: 650;
}

.ov-user-cell small {
  display: block;
  color: #998b80;
  font-size: 10.5px;
}

.ov-role-badge {
  display: inline-flex;
  padding: 4px 9px;
  border-radius: 99px;
  background: #f5efe8;
  color: #6b5445;
  font-size: 10.5px;
  font-weight: 650;
}

.ov-role-badge.role-merchant {
  background: #fff0e1;
  color: #9c4d16;
}

.ov-role-badge.role-admin {
  background: #2b221d;
  color: #ffbc91;
}

.ov-status {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: #67594e;
  font-size: 11.5px;
}

.ov-status i {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: #9b8e82;
}

.ov-status.is-on i {
  background: #2d9a6a;
}

.ov-status.is-off i {
  background: #c4473e;
}

.ov-num {
  white-space: nowrap;
}

.ov-muted {
  color: var(--ov-muted);
  white-space: nowrap;
}

.ov-updated {
  color: #aaa096;
  font-size: 10.5px;
  text-align: right;
}

.ov-loading {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 20px;
}

.ov-skeleton {
  height: 220px;
  border-radius: 18px;
}

@media (max-width: 1100px) {
  .ov-kpis {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .ov-grid {
    grid-template-columns: 1fr;
  }
}

@media (max-width: 720px) {
  .ov-intro {
    align-items: flex-start;
    flex-direction: column;
    gap: 14px;
  }

  .ov-kpis {
    grid-template-columns: 1fr;
  }
}
</style>
