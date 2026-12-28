<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue';
import { apiGet, apiPost, apiPut, errorMessage, request } from '../lib/api';
import { formatDateTime } from '../lib/format';
import { toast } from '../lib/toast';

interface ProfileSummary {
  uid: number;
  displayName: string;
  personalizationEnabled: boolean;
  consentVersion: number;
  contributionCount: number;
  eventCount: number;
  lastEventAt: string | null;
  identityCount: number;
  topTopics: { id: string; label: string; raw: number; interest: number; manualWeight: number }[];
  recentViews: { productName: string; topicLabel: string; occurredAt: string; counted: boolean }[];
}

interface ProfileDetail {
  uid: number;
  displayName: string;
  enabled: boolean;
  consentVersion: number;
  todayDate: string;
  windowDays: number;
  windowStart: string;
  halfLifeDays: number;
  threshold: number;
  totalRaw: number;
  denominator: number;
  topics: any[];
  categories?: { id: string; label: string; raw: number; automaticRaw: number; interest: number; contributionCount: number; productCount: number }[];
  identities: { memberId: string; memberName: string; memberKind: string; localUserId: number; linkedAt: string }[];
  recentEvents: any[];
  recentProducts: any[];
  adminLogs: any[];
}

const profiles = ref<ProfileSummary[]>([]);
const selectedUid = ref<number | null>(null);
const detail = ref<ProfileDetail | null>(null);
const loading = ref(true);
const detailLoading = ref(false);
const savingTopic = ref<string | null>(null);
const clearing = ref(false);
const error = ref('');
const confirmClear = ref(false);
const clearNote = ref('');
const weightDraft = reactive<Record<string, string>>({});
const noteDraft = reactive<Record<string, string>>({});

const activeTopics = computed(() => (detail.value?.topics || []).filter((topic) => topic.raw > 0 || topic.manualWeight));

async function loadProfiles(): Promise<void> {
  loading.value = true;
  error.value = '';
  try {
    const response = await apiGet<{ profiles: ProfileSummary[] }>('admin', '/api/admin/interest-profiles');
    profiles.value = response.profiles;
    if (!selectedUid.value && profiles.value.length) await selectUser(profiles.value[0].uid);
  } catch (err) {
    error.value = errorMessage(err);
  } finally {
    loading.value = false;
  }
}

function syncDrafts(profile: ProfileDetail): void {
  for (const topic of profile.topics || []) {
    weightDraft[topic.id] = String(topic.manualWeight ?? 0);
    noteDraft[topic.id] = topic.adjustment?.note || '';
  }
}

async function selectUser(uid: number): Promise<void> {
  selectedUid.value = uid;
  detailLoading.value = true;
  error.value = '';
  confirmClear.value = false;
  try {
    const profile = await apiGet<ProfileDetail>('admin', `/api/admin/interest-profiles/${uid}`);
    detail.value = profile;
    syncDrafts(profile);
  } catch (err) {
    error.value = errorMessage(err);
  } finally {
    detailLoading.value = false;
  }
}

async function refreshSummary(): Promise<void> {
  const response = await apiGet<{ profiles: ProfileSummary[] }>('admin', '/api/admin/interest-profiles');
  profiles.value = response.profiles;
}

async function saveWeight(topic: any): Promise<void> {
  if (selectedUid.value === null || savingTopic.value) return;
  const value = Number(weightDraft[topic.id]);
  if (!Number.isFinite(value)) { toast('人工调整量必须为数字', 'error'); return; }
  savingTopic.value = topic.id;
  try {
    detail.value = await apiPut<ProfileDetail>('admin', `/api/admin/interest-profiles/${selectedUid.value}/topics/${topic.id}`, {
      manualWeight: value,
      note: noteDraft[topic.id] || '',
    });
    syncDrafts(detail.value);
    await refreshSummary();
    toast(`已设置「${topic.label}」人工调整量为 ${value}，下一次广告决策立即生效`, 'success');
  } catch (err) {
    toast(errorMessage(err), 'error');
  } finally {
    savingTopic.value = null;
  }
}

async function resetWeight(topic: any): Promise<void> {
  if (selectedUid.value === null || savingTopic.value) return;
  savingTopic.value = topic.id;
  try {
    detail.value = await apiDelete<ProfileDetail>('admin', `/api/admin/interest-profiles/${selectedUid.value}/topics/${topic.id}`, {
      note: noteDraft[topic.id] || '管理员重置人工调整',
    });
    syncDrafts(detail.value);
    await refreshSummary();
    toast(`已重置「${topic.label}」的人工调整`, 'success');
  } catch (err) {
    toast(errorMessage(err), 'error');
  } finally {
    savingTopic.value = null;
  }
}

async function apiDelete<T>(context: 'admin', path: string, body: unknown): Promise<T> {
  return request<T>(path, { context, method: 'DELETE', body });
}

async function clearHistory(): Promise<void> {
  if (selectedUid.value === null || clearing.value) return;
  clearing.value = true;
  try {
    detail.value = await apiPost<ProfileDetail>('admin', `/api/admin/interest-profiles/${selectedUid.value}/clear-history`, {
      note: clearNote.value || '管理员清除该用户商品兴趣历史',
    });
    syncDrafts(detail.value);
    confirmClear.value = false;
    clearNote.value = '';
    await refreshSummary();
    toast('已清除该用户的商品浏览事件与兴趣贡献，consent_version 已递增', 'success');
  } catch (err) {
    toast(errorMessage(err), 'error');
  } finally {
    clearing.value = false;
  }
}

function num(value: unknown): string {
  return typeof value === 'number' && Number.isFinite(value) ? value.toFixed(3) : '—';
}

onMounted(() => void loadProfiles());
</script>

<template>
  <div class="interest-page">
    <div class="page-head">
      <div>
        <div class="eyebrow">AUDIENCE</div>
        <h1>用户兴趣档案</h1>
        <p>只显示不透明用户编号。兴趣只来自淘宝宝商品浏览；人工调整与清除都会记录操作人、时间、修改前后值和原因。</p>
      </div>
      <RouterLink to="/admin/lab" class="btn">去投放实验室验证 →</RouterLink>
    </div>

    <div v-if="error" class="inline-error">{{ error }}</div>

    <div class="layout">
      <aside class="profile-list surface-card">
        <h2>全局用户</h2>
        <div v-if="loading" class="muted">加载中…</div>
        <div v-else-if="!profiles.length" class="muted">暂无用户。</div>
        <button
          v-for="item in profiles"
          :key="item.uid"
          type="button"
          class="profile-item"
          :class="{ 'is-active': selectedUid === item.uid }"
          @click="selectUser(item.uid)"
        >
          <span class="profile-name">{{ item.displayName }}</span>
          <span class="profile-meta">
            个性化{{ item.personalizationEnabled ? '开启' : '关闭' }} · v{{ item.consentVersion }} · {{ item.contributionCount }} 条贡献 · {{ item.identityCount }} 个身份
          </span>
          <span class="profile-topics">
            <span v-for="topic in item.topTopics.slice(0, 3)" :key="topic.id">{{ topic.label }} {{ topic.interest.toFixed(2) }}</span>
            <span v-if="!item.topTopics.length" class="muted">暂无主题兴趣</span>
          </span>
        </button>
      </aside>

      <main class="detail-col">
        <div v-if="detailLoading" class="surface-card muted">正在读取兴趣档案…</div>
        <template v-else-if="detail">
          <section class="surface-card">
            <div class="detail-head">
              <div>
                <div class="eyebrow">USER PROFILE</div>
                <h2>{{ detail.displayName }}</h2>
                <p class="muted">
                  个性化{{ detail.enabled ? '开启' : '关闭' }} · consent {{ detail.consentVersion }} ·
                  {{ detail.todayDate }} · {{ detail.windowDays }} 天窗口（{{ detail.windowStart }} 起）· 半衰期 {{ detail.halfLifeDays }} 天
                </p>
              </div>
              <div class="formula">
                <span>原始分合计 S={{ num(detail.totalRaw) }}</span>
                <span>分母 4+ΣS={{ num(detail.denominator) }}</span>
                <span>门槛 I≥{{ detail.threshold }}</span>
              </div>
            </div>
            <div class="identities">
              <span class="identities-label">身份映射</span>
              <span v-for="item in detail.identities" :key="item.memberId" class="identity-chip">
                {{ item.memberName }} #{{ item.localUserId }}
              </span>
            </div>
          </section>

          <section class="surface-card">
            <h2>主题兴趣与人工调整</h2>
            <p class="muted">S = max(0, Σ(2 × 0.5^(距今天数 ÷ 7)) + manualWeight)，I = S ÷ (4 + ΣS)。人工调整可为正负。</p>
            <div v-if="!detail.topics.length" class="muted">暂无主题数据。</div>
            <div v-for="topic in detail.topics" :key="topic.id" class="topic-card">
              <div class="topic-head">
                <div>
                  <strong>{{ topic.label }}</strong>
                  <small class="muted">自动 {{ num(topic.automaticRaw) }} · 人工 {{ topic.manualWeight ?? 0 }} · S {{ num(topic.raw) }} · <strong>I {{ num(topic.interest) }}</strong></small>
                </div>
                <span v-if="topic.adjustment" class="adjust-note">{{ topic.adjustment.note || '人工调整' }}</span>
              </div>
              <div class="topic-form">
                <label>人工调整量
                  <input v-model="weightDraft[topic.id]" type="number" step="0.5" />
                </label>
                <label class="note-label">原因
                  <input v-model="noteDraft[topic.id]" maxlength="300" placeholder="审计记录会保存这条原因" />
                </label>
                <button type="button" class="btn btn-sm btn-primary" :disabled="savingTopic === topic.id" @click="saveWeight(topic)">
                  {{ savingTopic === topic.id ? '保存中…' : '设置调整' }}
                </button>
                <button type="button" class="btn btn-sm" :disabled="!topic.adjustment || savingTopic === topic.id" @click="resetWeight(topic)">
                  重置人工调整
                </button>
              </div>
            </div>
          </section>

          <section class="surface-card">
            <h2>商品类型兴趣（同类型推荐）</h2>
            <p class="muted">
              商品类型取商品分类（如「锅具」）。浏览一口不粘锅会让同属「锅具」的煎锅、炖锅、奶锅一起成为同类型候选；
              类型兴趣与主题兴趣使用同一套 30 天窗口、7 天半衰期公式。
            </p>
            <div v-if="!detail.categories?.length" class="muted">暂无商品类型兴趣。</div>
            <table v-else class="type-table">
              <thead><tr><th>商品类型</th><th class="num">自动分</th><th class="num">S</th><th class="num">I</th><th class="num">浏览商品数</th></tr></thead>
              <tbody>
                <tr v-for="category in detail.categories" :key="category.id">
                  <td><strong>{{ category.label }}</strong></td>
                  <td class="num">{{ num(category.automaticRaw) }}</td>
                  <td class="num">{{ num(category.raw) }}</td>
                  <td class="num">{{ num(category.interest) }}</td>
                  <td class="num">{{ category.productCount }}</td>
                </tr>
              </tbody>
            </table>
          </section>

          <section class="surface-card danger-zone">
            <h2>清除该用户的商品兴趣历史</h2>
            <p>会删除该用户的商品浏览事件与兴趣贡献，并把 consent_version +1，旧版本事件返回 409；广告曝光与计费账本不会删除。</p>
            <template v-if="!confirmClear">
              <button type="button" class="btn btn-danger" @click="confirmClear = true">我想清除该用户历史</button>
            </template>
            <template v-else>
              <input v-model="clearNote" maxlength="300" placeholder="清除原因（可选）" class="clear-note" />
              <div class="clear-actions">
                <button type="button" class="btn btn-danger" :disabled="clearing" @click="clearHistory">{{ clearing ? '清除中…' : '确认清除商品兴趣历史' }}</button>
                <button type="button" class="btn" :disabled="clearing" @click="confirmClear = false">取消</button>
              </div>
            </template>
          </section>

          <div class="two-col">
            <section class="surface-card">
              <h2>最近商品浏览</h2>
              <div v-if="!detail.recentEvents.length" class="muted">暂无浏览事件。</div>
              <div v-for="event in detail.recentEvents.slice(0, 20)" :key="event.eventId" class="event-row">
                <div>
                  <strong>{{ event.productName }}</strong>
                  <span class="muted">{{ event.topicLabel }} · {{ formatDateTime(event.occurredAt) }}</span>
                </div>
                <span class="badge" :class="event.counted ? 'ok' : 'no'">{{ event.counted ? '已计分' : (event.reason || '未计分') }}</span>
              </div>
            </section>
            <section class="surface-card">
              <h2>管理员操作审计</h2>
              <div v-if="!detail.adminLogs.length" class="muted">暂无管理员操作记录。</div>
              <div v-for="log in detail.adminLogs" :key="log.id" class="log-row">
                <strong>{{ log.action }}</strong>
                <span class="muted">{{ log.actorName }} · {{ formatDateTime(log.createdAt) }}{{ log.topicLabel ? ' · ' + log.topicLabel : '' }}</span>
                <span v-if="log.beforeWeight !== null || log.afterWeight !== null" class="muted">{{ log.beforeWeight }} → {{ log.afterWeight }}</span>
                <p v-if="log.note">{{ log.note }}</p>
              </div>
            </section>
          </div>
        </template>
      </main>
    </div>
  </div>
</template>

<style scoped>
.interest-page { display: flex; flex-direction: column; gap: 18px; }
.page-head { display: flex; justify-content: space-between; gap: 20px; align-items: flex-start; }
.eyebrow { font-size: 11px; letter-spacing: .14em; color: var(--accent); text-transform: uppercase; }
.page-head h1 { margin: 8px 0; font-size: 28px; }
.page-head p { margin: 0; color: var(--muted); line-height: 1.7; }
.layout { display: grid; grid-template-columns: 300px minmax(0, 1fr); gap: 18px; align-items: start; }
.surface-card { padding: 20px; border: 1px solid var(--line); border-radius: 18px; background: var(--surface); }
.surface-card h2 { margin: 0 0 10px; font-size: 18px; }
.profile-list { display: flex; flex-direction: column; gap: 8px; position: sticky; top: 14px; }
.profile-item { display: flex; flex-direction: column; gap: 4px; padding: 11px 12px; border: 1px solid var(--line); border-radius: 12px; background: var(--surface-2); text-align: left; font: inherit; color: var(--ink); cursor: pointer; }
.profile-item.is-active { border-color: var(--accent); background: var(--accent-soft); }
.profile-name { font-weight: 700; }
.profile-meta, .profile-topics { font-size: 11px; color: var(--muted); }
.profile-topics { display: flex; flex-wrap: wrap; gap: 6px; }
.detail-col { display: flex; flex-direction: column; gap: 18px; min-width: 0; }
.detail-head { display: flex; justify-content: space-between; gap: 18px; flex-wrap: wrap; }
.detail-head h2 { margin: 6px 0; font-size: 24px; }
.formula { display: flex; flex-direction: column; gap: 4px; padding: 10px 14px; border-radius: 12px; background: var(--surface-2); font-size: 12px; }
.identities { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-top: 12px; }
.identities-label { font-size: 12px; color: var(--muted); }
.identity-chip { padding: 4px 10px; border-radius: 999px; background: var(--accent-soft); color: var(--accent-strong); font-size: 12px; }
.topic-card { padding: 14px; margin-top: 10px; border: 1px solid var(--line); border-radius: 14px; background: var(--surface-2); }
.topic-head { display: flex; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.topic-head small { margin-left: 8px; }
.adjust-note { font-size: 12px; color: var(--muted); }
.topic-form { display: flex; flex-wrap: wrap; align-items: flex-end; gap: 10px; margin-top: 10px; }
.topic-form label { display: flex; flex-direction: column; gap: 4px; font-size: 11px; color: var(--muted); }
.topic-form input { padding: 8px 10px; border: 1px solid var(--line); border-radius: 8px; background: var(--surface); color: var(--ink); font: inherit; }
.topic-form .note-label { flex: 1; min-width: 180px; }
.type-table { width: 100%; border-collapse: collapse; font-size: 13px; }
.type-table th, .type-table td { padding: 8px 10px; border-bottom: 1px solid var(--line); text-align: left; }
.type-table .num { text-align: right; white-space: nowrap; }
.danger-zone p { color: var(--ink-soft); font-size: 13px; line-height: 1.7; }
.clear-note { padding: 8px 10px; border: 1px solid var(--line); border-radius: 8px; width: 100%; max-width: 420px; margin: 8px 0; font: inherit; }
.clear-actions { display: flex; gap: 8px; }
.two-col { display: grid; grid-template-columns: 1fr 1fr; gap: 18px; }
.event-row, .log-row { display: flex; justify-content: space-between; gap: 10px; padding: 8px 0; border-bottom: 1px solid var(--line); font-size: 12px; flex-wrap: wrap; }
.log-row { flex-direction: column; align-items: flex-start; }
.log-row p { margin: 0; color: var(--ink-soft); }
.badge { padding: 2px 8px; border-radius: 999px; font-size: 10px; background: var(--surface-2); }
.badge.ok { background: var(--accent-soft); color: var(--accent-strong); }
.badge.no { background: #f3e2df; color: #8a3b30; }
.muted { color: var(--muted); }
@media (max-width: 1000px) { .layout { grid-template-columns: 1fr; } .profile-list { position: static; } .two-col { grid-template-columns: 1fr; } .page-head { flex-direction: column; } }
</style>
