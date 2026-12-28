<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { apiGet, apiPost, errorMessage } from '../lib/api';

interface LabContent {
  id: string;
  title: string;
  type: string;
  topicId: string;
  topicLabel?: string;
}
interface LabSite {
  id: string;
  name: string;
  fullName?: string;
  kind: string;
  slots: { id: string; name: string; pageType: string; enabled: boolean }[];
  content: LabContent[];
}
interface LabOptions {
  users: { id: number; displayName: string; personalizationEnabled: boolean; consentVersion: number }[];
  sites: LabSite[];
  topics: { id: string; label: string }[];
  weights: Record<string, number>;
  threshold: number;
  interest: Record<string, number>;
  pricing: Record<string, number>;
}

const options = ref<LabOptions | null>(null);
const loadingOptions = ref(true);
const error = ref('');
const preview = ref<any>(null);
const previewing = ref(false);
const form = reactive({ userId: 0, siteId: '', slotId: '', contentId: '' });

const labSites = computed(() => (options.value?.sites || []).filter((site) => site.slots.length > 0));
const currentSite = computed(() => labSites.value.find((site) => site.id === form.siteId) || null);
const currentUser = computed(() => options.value?.users.find((user) => user.id === form.userId) || null);

function pickDefaults(): void {
  if (!options.value) return;
  if (!form.userId && options.value.users.length) form.userId = options.value.users[0].id;
  if (!labSites.value.some((site) => site.id === form.siteId)) form.siteId = labSites.value[0]?.id || '';
  const site = currentSite.value;
  if (site) {
    if (!site.slots.some((slot) => slot.id === form.slotId)) form.slotId = site.slots.find((slot) => slot.enabled)?.id || site.slots[0]?.id || '';
    if (!site.content.some((item) => item.id === form.contentId)) form.contentId = site.content[0]?.id || '';
  }
}

function onSiteChange(): void {
  form.slotId = '';
  form.contentId = '';
  pickDefaults();
}

async function loadOptions(): Promise<void> {
  loadingOptions.value = true;
  error.value = '';
  try {
    options.value = await apiGet<LabOptions>('admin', '/api/admin/lab-options');
    pickDefaults();
  } catch (err) {
    error.value = errorMessage(err);
  } finally {
    loadingOptions.value = false;
  }
}

async function runPreview(): Promise<void> {
  if (previewing.value) return;
  if (!form.userId || !form.siteId || !form.slotId || !form.contentId) {
    error.value = '请选择用户、媒体、广告位和内容';
    return;
  }
  previewing.value = true;
  error.value = '';
  try {
    preview.value = await apiPost('admin', '/api/admin/preview', { ...form });
  } catch (err) {
    error.value = errorMessage(err);
  } finally {
    previewing.value = false;
  }
}

watch(() => form.siteId, () => { if (options.value) pickDefaults(); });
onMounted(() => void loadOptions());

function num(value: unknown): string {
  return typeof value === 'number' && Number.isFinite(value) ? value.toFixed(3) : '—';
}
function breakdown(score: any): { label: string; value: string }[] {
  if (!score) return [];
  if (score.interestPoints !== undefined) {
    return [
      { label: '主题兴趣 55×I主题', value: num(score.interestPoints) },
      { label: '同类型兴趣 25×I类型', value: num(score.categoryInterestPoints) },
      { label: '近期同类型浏览 +10', value: num(score.recentCategoryPoints) },
      { label: '平台优先级 10×priority', value: num(score.priorityPoints) },
    ];
  }
  return [];
}
</script>

<template>
  <div class="lab-page">
    <div class="page-head">
      <div>
        <div class="eyebrow">AD LAB</div>
        <h1>投放实验室</h1>
        <p>只读预览一次广告决策：不预占预算、不写频次、不产生账本。选择已登录的全局用户与媒体内容，查看个性化排序与拦截原因。</p>
      </div>
      <RouterLink to="/admin/interest" class="btn">调整用户兴趣档案 →</RouterLink>
    </div>

    <div v-if="error" class="inline-error">{{ error }}</div>
    <div v-if="loadingOptions" class="surface-card muted">正在加载实验室选项…</div>
    <template v-else-if="options">
      <section class="surface-card controls">
        <label>演示用户
          <select v-model.number="form.userId">
            <option v-for="user in options.users" :key="user.id" :value="user.id">
              {{ user.displayName }} · 个性化{{ user.personalizationEnabled ? '开启' : '关闭' }} · v{{ user.consentVersion }}
            </option>
          </select>
        </label>
        <label>媒体会员
          <select v-model="form.siteId" @change="onSiteChange">
            <option v-for="site in labSites" :key="site.id" :value="site.id">{{ site.name }}</option>
          </select>
        </label>
        <label>广告位
          <select v-model="form.slotId">
            <option v-for="slot in currentSite?.slots || []" :key="slot.id" :value="slot.id">{{ slot.name }}（{{ slot.id }}）</option>
          </select>
        </label>
        <label>页面内容
          <select v-model="form.contentId">
            <option v-for="item in currentSite?.content || []" :key="item.id" :value="item.id">
              [{{ item.type }}] {{ item.title }} · {{ item.topicLabel || item.topicId }}
            </option>
          </select>
        </label>
        <button type="button" class="btn btn-primary" :disabled="previewing" @click="runPreview">{{ previewing ? '预览中…' : '预览广告决策' }}</button>
      </section>

      <section class="surface-card summary">
        <div><span>兴趣窗口</span><strong>{{ options.interest.windowDays }} 天</strong></div>
        <div><span>半衰期</span><strong>{{ options.interest.halfLifeDays }} 天</strong></div>
        <div><span>主题 / 类型兴趣门槛</span><strong>{{ options.threshold }}</strong></div>
        <div><span>商品浏览权重</span><strong>+{{ options.interest.productViewWeight || 2 }}</strong></div>
        <div><span>曝光 / 点击价</span><strong>¥{{ ((options.pricing.impressionPriceCents || 2) / 100).toFixed(2) }} / ¥{{ ((options.pricing.clickPriceCents || 20) / 100).toFixed(2) }}</strong></div>
      </section>

      <template v-if="preview">
        <section class="surface-card result-head">
          <div>
            <div class="eyebrow">RESULT</div>
            <h2>{{ preview.winner ? '有填充：' + preview.winner.campaignName : '未填充' }}</h2>
            <p>用户：{{ preview.user.displayName }}（{{ preview.user.personalizationEnabled ? '个性化开启' : '个性化关闭' }}） · 页面主题：{{ preview.pageTopic.label }} · 决策模式：<strong>{{ preview.personalizedMode ? '个性化模式' : '非个性化兜底（仅页面主题）' }}</strong></p>
          </div>
          <div class="mode-badge" :class="{ on: preview.personalizedMode }">{{ preview.personalizedMode ? 'personalized' : 'fallback' }}</div>
        </section>

        <div class="two-col">
          <section class="surface-card">
            <h2>用户商品兴趣</h2>
            <p class="muted">I = S ÷ (4 + ΣS)；主题或商品类型 I ≥ {{ preview.threshold }} 即可进入个性化候选，同类型商品优先。</p>
            <table v-if="preview.profile?.topics?.length" class="data-table">
              <thead><tr><th>主题</th><th class="num">自动分</th><th class="num">人工调整</th><th class="num">S</th><th class="num">I</th></tr></thead>
              <tbody>
                <tr v-for="topic in preview.profile.topics.filter((item: any) => item.raw > 0)" :key="topic.id">
                  <td>{{ topic.label }}</td>
                  <td class="num">{{ num(topic.automaticRaw) }}</td>
                  <td class="num">{{ topic.manualWeight ?? 0 }}</td>
                  <td class="num">{{ num(topic.raw) }}</td>
                  <td class="num">{{ num(topic.interest) }}</td>
                </tr>
              </tbody>
            </table>
            <div v-if="preview.profile?.categories?.length" class="recent-events">
              <h3>商品类型兴趣（同类型推荐依据）</h3>
              <table class="data-table">
                <thead><tr><th>类型</th><th class="num">S</th><th class="num">I</th><th class="num">商品数</th></tr></thead>
                <tbody>
                  <tr v-for="category in preview.profile.categories" :key="category.id">
                    <td>{{ category.label }}</td>
                    <td class="num">{{ num(category.raw) }}</td>
                    <td class="num">{{ num(category.interest) }}</td>
                    <td class="num">{{ category.productCount }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p v-if="!preview.profile?.topics?.length" class="muted">暂无商品浏览贡献，全部走非个性化页面主题兜底。</p>
            <div class="recent-events">
              <h3>最近商品浏览</h3>
              <div v-if="preview.recentEvents?.length" class="event-list">
                <div v-for="event in preview.recentEvents.slice(0, 8)" :key="event.eventId" class="event-row">
                  <span>{{ event.productName || event.productId }}</span>
                  <span class="muted">{{ event.topicLabel }} · {{ event.counted ? '已计分' : (event.reason || '未计分') }}</span>
                </div>
              </div>
              <p v-else class="muted">暂无浏览事件。</p>
            </div>
          </section>

          <section class="surface-card">
            <h2>{{ preview.winner ? '胜出广告' : '兜底结果' }}</h2>
            <template v-if="preview.winner">
              <div class="winner-card">
                <div class="eyebrow">WINNER · 第 1 名</div>
                <h3>{{ preview.winner.creative?.title || preview.winner.campaignName }}</h3>
                <p>{{ preview.winner.creative?.body }}</p>
                <p class="muted">商品：{{ preview.winner.productName }}（{{ preview.winner.productId }}） · 类型：{{ preview.winner.category }} · 主题：{{ preview.winner.topicLabel }}</p>
                <ul class="reason-list"><li v-for="reason in preview.winner.previewReasons" :key="reason">{{ reason }}</li></ul>
                <div class="score-table">
                  <div v-for="item in breakdown(preview.winner.score)" :key="item.label"><span>{{ item.label }}</span><strong>{{ item.value }}</strong></div>
                  <div class="score-total"><span>总分</span><strong>{{ num(preview.winner.score?.total) }}</strong></div>
                </div>
              </div>
            </template>
            <template v-else>
              <p>没有符合条件的付费商品广告。</p>
              <div v-if="preview.fallback" class="fallback-box">
                <strong>{{ preview.fallback.label }}：{{ preview.fallback.content?.title }}</strong>
                <p>{{ preview.fallback.content?.summary }}</p>
                <small>{{ preview.fallback.note }}</small>
              </div>
            </template>
          </section>
        </div>

        <section class="surface-card">
          <h2>候选计划（{{ preview.candidates?.length || 0 }} 个）</h2>
          <table class="data-table candidates">
            <thead><tr><th>计划 / 商品</th><th>主题</th><th>商品类型</th><th class="num">总分</th><th>资格</th><th>得分构成</th><th>拦截 / 说明</th></tr></thead>
            <tbody>
              <tr v-for="candidate in preview.candidates" :key="candidate.campaignId" :class="{ selected: candidate.selected }">
                <td>
                  <strong>{{ candidate.campaignName }}</strong>
                  <div class="muted">{{ candidate.productName }}（{{ candidate.productId }}）</div>
                </td>
                <td>{{ candidate.topicLabel }}</td>
                <td>{{ candidate.category || '—' }}</td>
                <td class="num">{{ num(candidate.score?.total) }}</td>
                <td><span class="badge" :class="candidate.eligible ? 'ok' : 'no'">{{ candidate.eligible ? '可投放' : '不可投放' }}</span><span v-if="candidate.selected" class="badge on">已选中</span></td>
                <td>
                  <div v-for="item in breakdown(candidate.score)" :key="item.label" class="score-line"><span>{{ item.label }}</span><span>{{ item.value }}</span></div>
                </td>
                <td>
                  <ul v-if="candidate.blockingReasons?.length" class="block-list"><li v-for="reason in candidate.blockingReasons" :key="reason">{{ reason }}</li></ul>
                  <span v-else class="muted">通过全部校验</span>
                  <small v-if="candidate.rank" class="rank">排序 #{{ candidate.rank }} · 今日曝光 {{ candidate.impressionsToday }}</small>
                </td>
              </tr>
            </tbody>
          </table>
        </section>
      </template>
    </template>
  </div>
</template>

<style scoped>
.lab-page { display: flex; flex-direction: column; gap: 18px; }
.page-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 20px; }
.eyebrow { font-size: 11px; letter-spacing: .14em; color: var(--accent); text-transform: uppercase; }
.page-head h1 { margin: 8px 0; font-size: 28px; }
.page-head p { margin: 0; color: var(--muted); line-height: 1.7; }
.surface-card { padding: 20px; border: 1px solid var(--line); border-radius: 18px; background: var(--surface); }
.surface-card h2 { margin: 0 0 8px; font-size: 19px; }
.controls { display: grid; grid-template-columns: repeat(2, minmax(200px, 1fr)); gap: 14px; align-items: end; }
.controls label { display: flex; flex-direction: column; gap: 5px; font-size: 12px; color: var(--ink-soft); }
.controls select { padding: 10px 12px; border: 1px solid var(--line); border-radius: 10px; background: var(--surface-2); font: inherit; }
.summary { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 10px; }
.summary div { display: flex; flex-direction: column; gap: 4px; padding: 10px; border-radius: 10px; background: var(--surface-2); }
.summary span { font-size: 11px; color: var(--muted); }
.summary strong { font-size: 16px; }
.result-head { display: flex; justify-content: space-between; align-items: center; gap: 18px; }
.result-head h2 { margin: 6px 0; }
.result-head p { margin: 0; color: var(--ink-soft); }
.mode-badge { padding: 8px 14px; border-radius: 999px; background: var(--surface-2); font-size: 12px; }
.mode-badge.on { background: var(--accent-soft); color: var(--accent-strong); }
.two-col { display: grid; grid-template-columns: 1fr 1fr; gap: 18px; align-items: start; }
.data-table { width: 100%; border-collapse: collapse; font-size: 13px; }
.data-table th, .data-table td { padding: 8px 10px; border-bottom: 1px solid var(--line); text-align: left; vertical-align: top; }
.data-table .num { text-align: right; white-space: nowrap; }
.data-table tr.selected { background: var(--accent-soft); }
.candidates td { font-size: 12px; }
.recent-events { margin-top: 16px; }
.recent-events h3 { font-size: 14px; margin: 0 0 8px; }
.event-list { display: grid; gap: 6px; }
.event-row { display: flex; justify-content: space-between; gap: 12px; font-size: 12px; }
.winner-card { padding: 14px; border-radius: 14px; background: var(--surface-2); }
.winner-card h3 { margin: 6px 0; }
.winner-card p { margin: 4px 0; color: var(--ink-soft); font-size: 13px; line-height: 1.6; }
.reason-list, .block-list { margin: 8px 0 0; padding-left: 18px; font-size: 12px; color: var(--ink-soft); line-height: 1.7; }
.score-table { display: grid; gap: 4px; margin-top: 12px; font-size: 12px; }
.score-table > div { display: flex; justify-content: space-between; gap: 12px; }
.score-total { border-top: 1px solid var(--line); padding-top: 4px; font-weight: 700; }
.score-line { display: flex; justify-content: space-between; gap: 8px; color: var(--muted); }
.fallback-box { padding: 14px; border-radius: 12px; background: var(--surface-2); }
.fallback-box p { color: var(--ink-soft); font-size: 13px; }
.badge { display: inline-block; margin-right: 4px; padding: 2px 7px; border-radius: 999px; font-size: 10px; background: var(--surface-2); }
.badge.ok { background: var(--accent-soft); color: var(--accent-strong); }
.badge.no { background: #f3e2df; color: #8a3b30; }
.badge.on { background: var(--accent); color: var(--button-ink); }
.rank { display: block; margin-top: 6px; color: var(--muted); }
.muted { color: var(--muted); }
@media (max-width: 1000px) { .controls { grid-template-columns: 1fr; } .summary { grid-template-columns: repeat(2, 1fr); } .two-col { grid-template-columns: 1fr; } .candidates { display: block; overflow-x: auto; } }
</style>
