<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import type {
  FallbackContent,
  InterestTopicView,
  LabCandidate,
  LabOptionsResponse,
  LabPreviewResponse,
  LabSiteOption,
  LabUserOption,
} from '../types';
import { apiGet, apiPost, errorMessage } from '../lib/api';
import { formatCents, formatDateTime, formatPct } from '../lib/format';
import { TOPIC_LABELS } from '../lib/siteConfig';
import AdminIcon from '../components/AdminIcon.vue';

const loading = ref(true);
const loadError = ref('');
const options = ref<LabOptionsResponse | null>(null);
const preview = ref<LabPreviewResponse | null>(null);
const previewLoading = ref(false);
const previewError = ref('');

const selection = reactive({
  userId: 0,
  siteId: '',
  contentId: '',
  slotId: '',
});
const includedSiteIds = ref<string[]>([]);
const comparison = ref<{ previous: string; current: string } | null>(null);
let previewSeq = 0;

const users = computed<LabUserOption[]>(() => options.value?.users || []);
const sites = computed<LabSiteOption[]>(() => options.value?.sites || []);
const selectedUser = computed(() => users.value.find((user) => user.id === selection.userId) || null);
const selectedSite = computed(() => sites.value.find((site) => site.id === selection.siteId) || null);
const selectedContent = computed(() =>
  selectedSite.value?.content.find((content) => content.id === selection.contentId) || null,
);
const selectedSlot = computed(() =>
  selectedSite.value?.slots.find((slot) => slot.id === selection.slotId) || null,
);

const SLOT_CONTENT_TYPE: Record<string, string> = {
  book_detail: 'book',
  channel_feed: 'article',
  article_detail: 'article',
  episode_detail: 'podcast',
};

const contentOptions = computed(() => selectedSite.value?.content || []);
const slotOptions = computed(() => {
  const content = selectedContent.value;
  if (!selectedSite.value) return [];
  if (!content) return selectedSite.value.slots;
  return selectedSite.value.slots.filter((slot) => SLOT_CONTENT_TYPE[slot.pageType] === content.type);
});

const excludedSiteIds = computed(() => sites.value.map((site) => site.id).filter((id) => !includedSiteIds.value.includes(id)));
const excludedSiteSet = computed(() => new Set(excludedSiteIds.value));

const profileBaselineTopics = computed<InterestTopicView[]>(() => {
  const baseline = preview.value?.profile.baseline?.topics;
  const topics = baseline || preview.value?.profile.topics || [];
  return topics.filter((topic) => topic.raw > 0).sort((a, b) => b.raw - a.raw);
});
const currentTopicRaw = (topicId: string): number =>
  preview.value?.profile.topics.find((topic) => topic.id === topicId)?.raw || 0;
const currentTopicInterest = (topicId: string): number =>
  preview.value?.profile.topics.find((topic) => topic.id === topicId)?.interest || 0;

const siteTotals = computed<Record<string, number>>(() => {
  const totals: Record<string, number> = {};
  for (const topic of profileBaselineTopics.value) {
    for (const site of topic.bySite) totals[site.siteId] = (totals[site.siteId] || 0) + site.raw;
  }
  return totals;
});

const countBehaviorEvents = computed(() =>
  (preview.value?.recentEvents || []).filter((event) => event.counted).slice(0, 7),
);

const winner = computed(() => preview.value?.winner || null);
const candidates = computed<LabCandidate[]>(() => preview.value?.candidates || []);
const eligibleCandidates = computed(() => candidates.value.filter((candidate) => candidate.eligible));
const blockedCandidates = computed(() => candidates.value.filter((candidate) => !candidate.eligible));

const fallback = computed<FallbackContent | null>(() => preview.value?.fallback || null);
const previewSiteClass = computed(() => `preview-${selection.siteId}`);
const selectedSiteName = computed(() => selectedSite.value?.fullName || selectedSlot.value?.name || '');
const personalizationDisabled = computed(
  () => Boolean(preview.value && !preview.value.personalization.enabled),
);
const currentTotalRaw = computed(() => preview.value?.profile.totalRaw ?? 0);
const currentDenominator = computed(() => preview.value?.profile.denominator ?? 4);
const pageTopicLabel = computed(() => preview.value?.pageTopic.label || '页面主题');

function summarize(result: LabPreviewResponse | null): string {
  if (!result) return '';
  if (result.winner) return `${result.winner.campaignName}（${result.winner.topicLabel}推广）`;
  if (result.fallback) return `${result.fallback.label} · ${result.fallback.content.title}`;
  return '无填充';
}

function selectDefaults(): void {
  if (!options.value) return;
  const user = options.value.users.find((item) => item.username === 'xiaolin') || options.value.users[0];
  const site = options.value.sites.find((item) => item.id === 'zhoubao') || options.value.sites[0];
  if (!user || !site) return;
  selection.userId = user.id;
  selection.siteId = site.id;
  const content =
    site.content.find((item) => item.id === 'zhoubao-tech-1') ||
    site.content.find((item) => item.topicId === 'tech') ||
    site.content[0];
  selection.contentId = content?.id || '';
  selection.slotId =
    site.slots.find((slot) => slot.pageType === (content?.type === 'book' ? 'book_detail' : content?.type === 'podcast' ? 'episode_detail' : 'channel_feed'))?.id ||
    site.slots[0]?.id ||
    '';
  includedSiteIds.value = options.value.sites.map((item) => item.id);
}

function resetDefaults(): void {
  selectDefaults();
  void runPreview({ compare: true });
}

function chooseFirstContentAndSlot(site: LabSiteOption): void {
  const content = site.content[0];
  selection.contentId = content?.id || '';
  const types = content ? content.type : '';
  const pageType = types === 'book' ? 'book_detail' : types === 'podcast' ? 'episode_detail' : 'channel_feed';
  selection.slotId = site.slots.find((slot) => slot.pageType === pageType)?.id || site.slots[0]?.id || '';
}

function onUserChange(): void {
  void runPreview({ compare: true });
}

function onSiteChange(): void {
  const site = selectedSite.value;
  if (!site) return;
  chooseFirstContentAndSlot(site);
  void runPreview({ compare: true });
}

function onContentChange(): void {
  if (!slotOptions.value.some((slot) => slot.id === selection.slotId)) {
    selection.slotId = slotOptions.value[0]?.id || '';
  }
  void runPreview({ compare: true });
}

function onSlotChange(): void {
  void runPreview({ compare: true });
}

function toggleIncludedSite(siteId: string): void {
  if (includedSiteIds.value.includes(siteId)) {
    includedSiteIds.value = includedSiteIds.value.filter((id) => id !== siteId);
  } else {
    includedSiteIds.value = [...includedSiteIds.value, siteId];
  }
  void runPreview({ compare: true });
}

async function runPreview({ compare = false } = {}): Promise<void> {
  if (!selection.userId || !selection.siteId || !selection.contentId || !selection.slotId) return;
  const previous = compare ? summarize(preview.value) : '';
  const seq = ++previewSeq;
  previewLoading.value = true;
  previewError.value = '';
  try {
    const result = await apiPost<LabPreviewResponse>('admin', '/api/admin/preview', {
      userId: selection.userId,
      siteId: selection.siteId,
      slotId: selection.slotId,
      contentId: selection.contentId,
      excludeSites: excludedSiteIds.value,
    });
    if (seq !== previewSeq) return;
    preview.value = result;
    const current = summarize(result);
    comparison.value = previous && previous !== current ? { previous, current } : null;
  } catch (err) {
    if (seq !== previewSeq) return;
    previewError.value = errorMessage(err);
    comparison.value = null;
  } finally {
    if (seq === previewSeq) previewLoading.value = false;
  }
}

async function init(): Promise<void> {
  loading.value = true;
  loadError.value = '';
  try {
    options.value = await apiGet<LabOptionsResponse>('admin', '/api/admin/lab-options');
    selectDefaults();
    await runPreview();
  } catch (err) {
    loadError.value = errorMessage(err);
  } finally {
    loading.value = false;
  }
}

function scorePoints(value: number | null | undefined): string {
  return value === null || value === undefined ? '0.00' : value.toFixed(2);
}

function candidateStatus(candidate: LabCandidate): string {
  if (candidate.selected) return '预览选中';
  if (candidate.eligible) return candidate.rank ? `得分排第 ${candidate.rank}` : '可投';
  return '淘汰';
}

function candidateReasons(candidate: LabCandidate): string[] {
  if (candidate.selected) return candidate.previewReasons?.length ? candidate.previewReasons : ['命中页面主题'];
  if (candidate.eligible) return candidate.previewReasons?.length ? candidate.previewReasons : [candidateStatus(candidate)];
  return candidate.blockingReasons || [];
}

function candidateTone(candidate: LabCandidate): string {
  if (candidate.selected) return 'selected';
  if (candidate.eligible) return 'eligible';
  return 'blocked';
}

watch(
  () => selection.siteId,
  () => {
    // The explicit handler selects a compatible content and slot.
  },
);

onMounted(init);
onBeforeUnmount(() => {
  previewSeq += 1;
});
</script>

<template>
  <div class="admin-page lab-page">
    <div class="page-head">
      <div class="page-head-copy">
        <div class="page-head-eyebrow">DELIVERY LAB · 只读预览</div>
        <h1>投放实验室</h1>
        <p>用正式的筛选与排序逻辑，预演“为什么最终是它”。预览不会写入画像、不占预算、不计曝光，也不会创建决策记录。</p>
      </div>
      <div class="page-head-actions">
        <span class="readonly-badge"><AdminIcon name="shield" :size="14" /> 只读预览</span>
        <button type="button" class="btn" :disabled="loading || previewLoading" @click="resetDefaults">
          <AdminIcon name="refresh" :size="15" /> 恢复演示默认
        </button>
      </div>
    </div>

    <div v-if="loading" class="lab-loading">
      <div class="skeleton lab-loading-controls" />
      <div class="lab-loading-grid">
        <div class="skeleton lab-loading-col" />
        <div class="skeleton lab-loading-col" />
        <div class="skeleton lab-loading-col" />
      </div>
    </div>

    <div v-else-if="loadError" class="inline-error">
      {{ loadError }}
      <button type="button" class="text-button" @click="init">重新加载</button>
    </div>

    <template v-else-if="options">
      <section class="surface-card lab-controls">
        <div class="control-grid">
          <label class="field">
            <span class="field-label">演示账号</span>
            <select v-model.number="selection.userId" class="select" @change="onUserChange">
              <option v-for="user in users" :key="user.id" :value="user.id">
                {{ user.displayName }} · @{{ user.username }}{{ user.personalizationEnabled ? '' : '（未开启个性化）' }}
              </option>
            </select>
            <span class="field-hint">
              {{ selectedUser?.personalizationEnabled ? '已授权跨站个性化，画像可参与排序' : '未授权，跨站画像不参与排序，仅页面匹配' }}
            </span>
          </label>
          <label class="field">
            <span class="field-label">站点</span>
            <select v-model="selection.siteId" class="select" @change="onSiteChange">
              <option v-for="site in sites" :key="site.id" :value="site.id">{{ site.fullName }}</option>
            </select>
            <span class="field-hint">身份、内容主题与广告位归属均由服务端确认。</span>
          </label>
          <label class="field">
            <span class="field-label">页面 / 内容上下文</span>
            <select v-model="selection.contentId" class="select" @change="onContentChange">
              <option v-for="content in contentOptions" :key="content.id" :value="content.id">
                {{ content.title }}
              </option>
            </select>
            <span class="field-hint">当前页面主题：{{ selectedContent?.topicLabel || TOPIC_LABELS[selectedContent?.topicId || ''] || '—' }}</span>
          </label>
          <label class="field">
            <span class="field-label">广告位</span>
            <select v-model="selection.slotId" class="select" @change="onSlotChange">
              <option v-for="slot in slotOptions" :key="slot.id" :value="slot.id">
                {{ slot.name }}{{ slot.enabled ? '' : '（已停用）' }}
              </option>
            </select>
            <span class="field-hint">只展示与当前内容类型兼容的广告位。</span>
          </label>
        </div>
        <div class="control-meta">
          <span><AdminIcon name="target" :size="14" /> 页面主题 · {{ pageTopicLabel }}</span>
          <span><AdminIcon name="lab" :size="14" /> 规则版本 {{ options.ruleVersion }}</span>
          <span>得分 = {{ options.weights.interest }} × 兴趣 + {{ options.weights.pageMatch }} × 页面匹配 + {{ options.weights.priority }} × 优先级</span>
          <span>非页面主题需兴趣 ≥ {{ options.threshold }}</span>
        </div>
      </section>

      <div v-if="previewError" class="inline-error">
        {{ previewError }}
        <button type="button" class="text-button" @click="runPreview({ compare: true })">重试预览</button>
      </div>
      <div v-if="personalizationDisabled" class="alert-banner info">
        <AdminIcon name="shield" :size="17" />
        <div>{{ selectedUser?.displayName }} 尚未开启跨站个性化，因此本次只按当前页面主题匹配；左侧画像不会被读取。</div>
      </div>

      <div class="lab-grid" :class="{ 'is-loading': previewLoading }">
        <section class="lab-column surface-card interest-column">
          <header class="column-head">
            <div>
              <div class="column-step">01</div>
              <div>
                <h2>兴趣从哪来</h2>
                <p>按站点拆分的有效行为贡献</p>
              </div>
            </div>
            <span v-if="preview" class="column-count">{{ profileBaselineTopics.length }} 个主题</span>
          </header>

          <div v-if="previewLoading && !preview" class="column-loading"><span class="spinner" /> 正在展开画像…</div>
          <template v-else-if="preview">
            <div class="profile-summary">
              <div>
                <span class="summary-label">当前计入的原始分合计</span>
                <strong>{{ currentTotalRaw.toFixed(2) }}</strong>
              </div>
              <div class="summary-side">
                <span>分母 = 4 + 原始分合计 = {{ currentDenominator.toFixed(2) }}</span>
                <small>{{ preview.profile.todayDate }} · 近 {{ preview.profile.windowDays }} 天 / {{ preview.profile.halfLifeDays }} 天半衰期</small>
              </div>
            </div>

            <div class="exclude-box">
              <div class="exclude-head">
                <span>临时去掉某站贡献</span>
                <small>仅本次预览，不改写真实画像</small>
              </div>
              <div class="site-toggles">
                <button
                  v-for="site in sites"
                  :key="site.id"
                  type="button"
                  class="site-toggle"
                  :class="{ included: includedSiteIds.includes(site.id) }"
                  :aria-pressed="includedSiteIds.includes(site.id)"
                  @click="toggleIncludedSite(site.id)"
                >
                  <span class="site-toggle-check"><AdminIcon v-if="includedSiteIds.includes(site.id)" name="check" :size="11" /></span>
                  <span class="site-toggle-name">{{ site.name }}</span>
                  <span class="site-toggle-value">{{ (siteTotals[site.id] || 0).toFixed(2) }}</span>
                </button>
              </div>
              <p v-if="excludedSiteIds.length" class="exclude-note">
                已临时排除：{{ sites.filter((site) => excludedSiteSet.has(site.id)).map((site) => site.name).join('、') }}。重新排序结果在右侧立即生效。
              </p>
              <p v-else class="exclude-note muted">提示：取消勾选“拾页”，看看财经推广失去兴趣依据后的排序变化。</p>
            </div>

            <div v-if="!preview.profile.enabled" class="profile-empty">
              <strong>画像未启用</strong>
              <span>该账号没有开启跨站个性化，服务端不会读取其历史行为。</span>
            </div>
            <template v-else>
              <div v-if="profileBaselineTopics.length" class="topic-list">
                <div v-for="topic in profileBaselineTopics" :key="topic.id" class="topic-block">
                  <div class="topic-head">
                    <div>
                      <strong>{{ topic.label }}</strong>
                      <small>兴趣值 {{ currentTopicInterest(topic.id).toFixed(2) }} · 计入原始分 {{ currentTopicRaw(topic.id).toFixed(2) }}</small>
                    </div>
                    <span class="topic-raw">{{ currentTopicRaw(topic.id).toFixed(2) }}</span>
                  </div>
                  <div class="topic-breakdown">
                    <div v-for="site in topic.bySite" :key="site.siteId" class="breakdown-row" :class="{ removed: excludedSiteSet.has(site.siteId) }">
                      <div>
                        <span class="breakdown-site">{{ site.siteName }}</span>
                        <small>
                          {{ site.actions.map((action) => `${action.label} ${action.amount.toFixed(2)}`).join(' · ') }}
                        </small>
                      </div>
                      <span class="breakdown-value">+{{ site.raw.toFixed(2) }}</span>
                    </div>
                  </div>
                </div>
              </div>
              <div v-else class="profile-empty">
                <strong>还没有有效行为</strong>
                <span>这位账号已授权，但还没有试读、收藏、读完或收听记录。</span>
              </div>
            </template>

            <div v-if="preview.profile.enabled && countBehaviorEvents.length" class="behavior-list">
              <div class="behavior-head">
                <span>最近有效行为</span>
                <small>只展示计入当前版本的事件</small>
              </div>
              <div v-for="event in countBehaviorEvents" :key="event.id" class="behavior-row">
                <span class="behavior-point">+{{ event.amount }}</span>
                <div>
                  <strong>{{ event.actionLabel }} · {{ event.contentTitle }}</strong>
                  <small>{{ event.siteName }} · {{ formatDateTime(event.createdAt) }}</small>
                </div>
              </div>
            </div>
          </template>
        </section>

        <section class="lab-column surface-card why-column">
          <header class="column-head">
            <div>
              <div class="column-step">02</div>
              <div>
                <h2>为什么选它</h2>
                <p>候选计划、得分分解与淘汰原因</p>
              </div>
            </div>
            <span v-if="preview" class="column-count">{{ eligibleCandidates.length }} / {{ candidates.length }} 可投</span>
          </header>

          <div v-if="previewLoading && !preview" class="column-loading"><span class="spinner" /> 正在计算候选得分…</div>
          <template v-else-if="preview">
            <div v-if="winner" class="winner-card">
              <div class="winner-topline">
                <span class="winner-badge">排名 #1 · 预览选中</span>
                <span class="winner-topic">{{ winner.topicLabel }}</span>
              </div>
              <h3>{{ winner.campaignName }}</h3>
              <p>{{ winner.advertiserName }} · 优先级 {{ winner.score.priority.toFixed(2) }}</p>
              <div class="winner-formula">
                <div class="formula-cell">
                  <span>兴趣分</span>
                  <strong>{{ winner.score.interest.toFixed(2) }}</strong>
                  <small>× {{ options.weights.interest }} = {{ scorePoints(winner.score.interestPoints) }}</small>
                </div>
                <div class="formula-cell">
                  <span>页面匹配</span>
                  <strong>{{ winner.score.pageMatch ? '是' : '否' }}</strong>
                  <small>+{{ scorePoints(winner.score.pageMatchPoints) }}</small>
                </div>
                <div class="formula-cell">
                  <span>平台优先级</span>
                  <strong>{{ winner.score.priority.toFixed(2) }}</strong>
                  <small>× {{ options.weights.priority }} = {{ scorePoints(winner.score.priorityPoints) }}</small>
                </div>
                <div class="formula-cell total">
                  <span>广告得分</span>
                  <strong>{{ winner.score.total.toFixed(2) }}</strong>
                  <small>最高且可预占</small>
                </div>
              </div>
              <div class="winner-reasons">
                <div v-for="reason in winner.previewReasons" :key="reason">{{ reason }}</div>
              </div>
            </div>
            <div v-else class="winner-card empty-winner">
              <div class="winner-badge muted">没有可投放的付费计划</div>
              <h3>{{ fallback ? `将显示站内推荐：${fallback.content.title}` : '广告位将收起' }}</h3>
              <p>{{ fallback ? '按规则没有可预占的付费推广，右侧预览为“推荐阅读”，不扣广告主预算。' : '当前广告位没有任何可投计划，也没有可用的站内替代内容。' }}</p>
            </div>

            <div class="candidate-section">
              <div class="candidate-section-head">
                <span>候选计划</span>
                <small>同分时优先今日看得更少，再按计划编号</small>
              </div>
              <div v-for="candidate in candidates" :key="candidate.campaignId" class="candidate-item" :class="candidateTone(candidate)">
                <div class="candidate-top">
                  <div class="candidate-title">
                    <span class="candidate-rank">{{ candidate.rank ? `#${candidate.rank}` : '—' }}</span>
                    <div>
                      <strong>{{ candidate.campaignName }}</strong>
                      <small>{{ candidate.topicLabel }} · {{ candidate.advertiserName }}</small>
                    </div>
                  </div>
                  <div class="candidate-score">
                    <strong>{{ candidate.score.total.toFixed(2) }}</strong>
                    <small>分</small>
                  </div>
                </div>
                <div class="candidate-points">
                  <span>兴趣 {{ candidate.score.interest.toFixed(2) }} × {{ options.weights.interest }} = {{ scorePoints(candidate.score.interestPoints) }}</span>
                  <span>页面 {{ scorePoints(candidate.score.pageMatchPoints) }}</span>
                  <span>优先级 {{ scorePoints(candidate.score.priorityPoints) }}</span>
                </div>
                <div class="candidate-meta">
                  <span>今日 {{ candidate.usageToday }} / {{ candidate.frequencyLimit }}</span>
                  <span>剩余预算 {{ formatCents(candidate.budgetRemainingCents) }}</span>
                  <span v-if="candidate.eligible">{{ candidate.selected ? '已选中' : '可投但排名靠后' }}</span>
                </div>
                <div class="candidate-reasons" :class="{ blocked: !candidate.eligible }">
                  <span v-for="reason in candidateReasons(candidate)" :key="reason" class="reason-pill">{{ reason }}</span>
                </div>
              </div>
              <div v-if="!candidates.length" class="profile-empty">
                <strong>这个广告位没有候选计划</strong>
                <span>换一个广告位，或让广告主为它创建计划后提交审核。</span>
              </div>
            </div>
          </template>
        </section>

        <section class="lab-column surface-card result-column">
          <header class="column-head">
            <div>
              <div class="column-step">03</div>
              <div>
                <h2>最后看到什么</h2>
                <p>按目标站点样式渲染的只读预览</p>
              </div>
            </div>
            <span v-if="preview" class="column-count">不占预算</span>
          </header>

          <div v-if="comparison" class="comparison-banner">
            <span class="comparison-label">调整前后</span>
            <span class="comparison-previous">{{ comparison.previous }}</span>
            <span class="comparison-arrow" aria-hidden="true">→</span>
            <span class="comparison-current">{{ comparison.current }}</span>
          </div>

          <div v-if="previewLoading && !preview" class="column-loading"><span class="spinner" /> 正在准备预览…</div>
          <template v-else-if="preview">
            <div class="preview-frame" :class="previewSiteClass">
              <div class="preview-frame-bar">
                <div class="preview-frame-site">
                  <span class="preview-site-dot" />
                  <span>{{ selectedSiteName }}</span>
                </div>
                <span class="preview-frame-label">广告位预览 · {{ selectedSlot?.name }}</span>
              </div>
              <div class="preview-stage">
                <template v-if="winner">
                  <div class="preview-ad">
                    <div v-if="winner.creative.imageUrl" class="preview-ad-image">
                      <img :src="winner.creative.imageUrl" :alt="winner.creative.title" />
                    </div>
                    <div class="preview-ad-topline">
                      <span class="preview-ad-label">{{ winner.adLabel }}</span>
                      <span class="preview-advertiser">{{ winner.advertiserName }}</span>
                    </div>
                    <h3>{{ winner.creative.title }}</h3>
                    <p>{{ winner.creative.body }}</p>
                    <div class="preview-ad-footer">
                      <span class="preview-ad-cta">{{ winner.creative.ctaText }} ↗</span>
                      <span class="preview-ad-more">广告</span>
                    </div>
                    <div class="preview-why">
                      <strong>为什么看到</strong>
                      <span v-for="reason in winner.previewReasons" :key="reason">{{ reason }}</span>
                    </div>
                  </div>
                </template>
                <template v-else-if="fallback">
                  <div class="preview-fallback">
                    <div class="preview-fallback-label">{{ fallback.label }} <span>站内自有推荐 · 不扣预算</span></div>
                    <h3>{{ fallback.content.title }}</h3>
                    <p>{{ fallback.content.summary }}</p>
                    <div class="preview-ad-footer">
                      <span class="preview-ad-cta">继续阅读 →</span>
                      <span class="preview-ad-more">无付费填充</span>
                    </div>
                  </div>
                </template>
                <template v-else>
                  <div class="preview-empty">
                    <AdminIcon name="search" :size="26" />
                    <strong>广告位将收起</strong>
                    <span>没有可展示的付费素材，也没有可用的站内替代内容。</span>
                  </div>
                </template>
              </div>
              <div class="preview-frame-foot">
                <span>{{ selectedSiteName }}</span>
                <span>{{ selectedSlot?.spec }}</span>
              </div>
            </div>

            <div class="preview-note">
              <AdminIcon name="shield" :size="16" />
              <div>
                <strong>预览 ≠ 正式投放</strong>
                <span>本次预览没有预留预算、没有写入画像、没有生成投放编号，也没有产生可上报的曝光。</span>
              </div>
            </div>

            <div class="preview-summary">
              <div>
                <span>页面上下文</span>
                <strong>{{ preview.content.title }}</strong>
              </div>
              <div>
                <span>页面主题</span>
                <strong>{{ preview.pageTopic.label }}</strong>
              </div>
              <div>
                <span>演示账号</span>
                <strong>{{ preview.user.displayName }} · @{{ preview.user.username }}</strong>
              </div>
              <div>
                <span>个性化状态</span>
                <strong>{{ preview.personalization.enabled ? '已开启' : '未开启' }}</strong>
              </div>
            </div>
          </template>
          <div v-else class="column-loading">请选择演示条件以查看预览。</div>
        </section>
      </div>
    </template>
  </div>
</template>

<style scoped>
.lab-page {
  gap: 16px;
}

.readonly-badge {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 34px;
  padding: 0 12px;
  border-radius: 999px;
  background: rgba(28, 135, 94, 0.1);
  color: #157252;
  font-size: 11.5px;
  font-weight: 650;
}

.lab-loading {
  display: grid;
  gap: 15px;
}

.lab-loading-controls {
  height: 160px;
  border-radius: 18px;
}

.lab-loading-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 14px;
}

.lab-loading-col {
  height: 620px;
  border-radius: 18px;
}

.lab-controls {
  padding: 17px 20px 13px;
}

.control-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 15px;
}

.control-grid .field {
  min-width: 0;
}

.control-grid .select {
  max-width: 100%;
}

.control-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 7px 20px;
  margin-top: 13px;
  padding-top: 12px;
  border-top: 1px solid var(--line);
  color: var(--muted);
  font-size: 10.5px;
}

.control-meta span {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}

.control-meta span:nth-child(2) {
  color: var(--accent);
}

.lab-grid {
  display: grid;
  grid-template-columns: minmax(270px, 0.88fr) minmax(330px, 1.08fr) minmax(300px, 1fr);
  gap: 14px;
  align-items: start;
  transition: opacity 0.2s;
}

.lab-grid.is-loading {
  opacity: 0.72;
}

.lab-column {
  min-width: 0;
  overflow: hidden;
}

.column-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
  padding: 16px 16px 13px;
  border-bottom: 1px solid var(--line);
}

.column-head > div {
  display: flex;
  align-items: flex-start;
  gap: 10px;
}

.column-step {
  display: grid;
  place-items: center;
  flex: 0 0 29px;
  width: 29px;
  height: 29px;
  border-radius: 9px;
  background: var(--accent-soft);
  color: var(--accent);
  font-family: var(--font-mono);
  font-size: 10px;
  font-weight: 650;
}

.column-head h2 {
  color: var(--ink);
  font-size: 15px;
  font-weight: 700;
  line-height: 1.3;
}

.column-head p {
  margin-top: 3px;
  color: var(--muted);
  font-size: 10.5px;
  line-height: 1.5;
}

.column-count {
  flex: 0 0 auto;
  padding: 3px 7px;
  border-radius: 6px;
  background: var(--surface-2);
  color: var(--muted);
  font-size: 9.5px;
  font-weight: 600;
  white-space: nowrap;
}

.column-loading {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 35px 18px;
  color: var(--muted);
  font-size: 11.5px;
}

.interest-column > .profile-summary {
  margin: 14px 16px 0;
}

.profile-summary {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 11px 13px;
  border: 1px solid var(--line);
  border-radius: 11px;
  background: var(--surface-2);
}

.profile-summary > div:first-child {
  flex: 0 0 auto;
}

.summary-label {
  display: block;
  color: var(--muted);
  font-size: 9.5px;
}

.profile-summary strong {
  display: block;
  margin-top: 3px;
  color: var(--ink);
  font-family: var(--font-mono);
  font-size: 21px;
  font-weight: 700;
}

.summary-side {
  display: flex;
  flex-direction: column;
  gap: 3px;
  color: var(--muted);
  font-size: 9.5px;
  line-height: 1.5;
  text-align: right;
}

.exclude-box {
  margin: 12px 16px 0;
  padding: 11px 12px;
  border: 1px solid var(--line);
  border-radius: 11px;
  background: var(--surface);
}

.exclude-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 10px;
  color: var(--ink-soft);
  font-size: 11px;
  font-weight: 650;
}

.exclude-head small {
  color: var(--muted);
  font-size: 9.5px;
  font-weight: 450;
}

.site-toggles {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 6px;
  margin-top: 9px;
}

.site-toggle {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 7px 8px;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: var(--surface-2);
  color: var(--muted);
  font-size: 10.5px;
  font-weight: 600;
  text-align: left;
  transition: border-color 0.2s, background 0.2s;
}

.site-toggle.included {
  border-color: color-mix(in srgb, var(--accent) 32%, var(--line));
  background: var(--accent-soft);
  color: var(--ink);
}

.site-toggle-check {
  display: grid;
  place-items: center;
  flex: 0 0 14px;
  width: 14px;
  height: 14px;
  border: 1px solid var(--line-strong);
  border-radius: 4px;
  background: var(--surface);
  color: #fff;
}

.site-toggle.included .site-toggle-check {
  border-color: var(--accent);
  background: var(--accent);
}

.site-toggle-name {
  flex: 1;
}

.site-toggle-value {
  font-family: var(--font-mono);
  font-size: 9px;
}

.exclude-note {
  margin-top: 9px;
  color: var(--accent);
  font-size: 9.5px;
  line-height: 1.55;
}

.exclude-note.muted {
  color: var(--muted);
}

.topic-list {
  display: grid;
  gap: 0;
  margin: 15px 16px 0;
}

.topic-block {
  padding: 11px 0;
  border-top: 1px solid var(--line);
}

.topic-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}

.topic-head strong {
  display: block;
  color: var(--ink);
  font-size: 12px;
  font-weight: 650;
}

.topic-head small {
  display: block;
  margin-top: 2px;
  color: var(--muted);
  font-size: 9.5px;
}

.topic-raw {
  color: var(--accent);
  font-family: var(--font-mono);
  font-size: 12px;
  font-weight: 650;
}

.topic-breakdown {
  display: grid;
  gap: 0;
  margin-top: 8px;
}

.breakdown-row {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
  padding: 6px 7px;
  border-radius: 6px;
  background: var(--surface-2);
}

.breakdown-row + .breakdown-row {
  margin-top: 4px;
}

.breakdown-row.removed {
  opacity: 0.55;
}

.breakdown-row.removed .breakdown-value {
  text-decoration: line-through;
}

.breakdown-site {
  display: block;
  color: var(--ink-soft);
  font-size: 10px;
  font-weight: 600;
}

.breakdown-row small {
  display: block;
  margin-top: 2px;
  color: var(--muted);
  font-size: 8.5px;
  line-height: 1.5;
}

.breakdown-value {
  flex: 0 0 auto;
  color: var(--accent-2);
  font-family: var(--font-mono);
  font-size: 9.5px;
  font-weight: 600;
}

.profile-empty {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin: 14px 16px 0;
  padding: 12px;
  border: 1px dashed var(--line);
  border-radius: 10px;
  color: var(--muted);
  font-size: 10.5px;
  line-height: 1.65;
}

.profile-empty strong {
  color: var(--ink-soft);
  font-size: 11.5px;
}

.behavior-list {
  margin: 15px 16px 0;
  padding-top: 13px;
  border-top: 1px solid var(--line);
}

.behavior-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 10px;
  color: var(--ink-soft);
  font-size: 10.5px;
  font-weight: 600;
}

.behavior-head small {
  color: var(--muted);
  font-size: 9px;
  font-weight: 450;
}

.behavior-row {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  margin-top: 8px;
}

.behavior-point {
  flex: 0 0 25px;
  padding: 1px 0;
  border-radius: 5px;
  background: var(--accent-soft);
  color: var(--accent);
  font-family: var(--font-mono);
  font-size: 9px;
  font-weight: 650;
  text-align: center;
}

.behavior-row div {
  min-width: 0;
}

.behavior-row strong {
  display: block;
  overflow: hidden;
  color: var(--ink-soft);
  font-size: 10px;
  font-weight: 550;
  line-height: 1.4;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.behavior-row small {
  display: block;
  margin-top: 1px;
  color: var(--muted);
  font-size: 8.5px;
}

.why-column {
  min-height: 600px;
}

.winner-card {
  margin: 14px 16px 0;
  padding: 14px;
  border: 1px solid color-mix(in srgb, var(--accent) 28%, var(--line));
  border-radius: 13px;
  background:
    radial-gradient(circle at 95% 0%, rgba(63, 87, 232, 0.09), transparent 40%),
    var(--surface);
}

.winner-card.empty-winner {
  border-style: dashed;
  background: var(--surface-2);
}

.winner-topline {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.winner-badge {
  padding: 3px 7px;
  border-radius: 5px;
  background: var(--accent);
  color: #fff;
  font-size: 9px;
  font-weight: 650;
}

.winner-badge.muted {
  background: var(--line-strong);
  color: var(--ink-soft);
}

.winner-topic {
  color: var(--muted);
  font-size: 9.5px;
}

.winner-card h3 {
  margin-top: 10px;
  color: var(--ink);
  font-size: 17px;
  font-weight: 700;
  line-height: 1.3;
}

.winner-card > p {
  margin-top: 4px;
  color: var(--muted);
  font-size: 10px;
}

.winner-formula {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 7px;
  margin-top: 12px;
}

.formula-cell {
  padding: 8px 7px;
  border-radius: 8px;
  background: var(--surface-2);
}

.formula-cell span {
  display: block;
  color: var(--muted);
  font-size: 9px;
  line-height: 1.4;
}

.formula-cell strong {
  display: block;
  margin-top: 4px;
  color: var(--ink);
  font-family: var(--font-mono);
  font-size: 12px;
  font-weight: 650;
}

.formula-cell small {
  display: block;
  margin-top: 3px;
  color: var(--muted);
  font-family: var(--font-mono);
  font-size: 8px;
  line-height: 1.4;
}

.formula-cell.total {
  background: var(--accent-soft);
}

.formula-cell.total strong {
  color: var(--accent);
}

.winner-reasons {
  display: grid;
  gap: 5px;
  margin-top: 11px;
  padding-top: 10px;
  border-top: 1px dashed var(--line);
}

.winner-reasons div {
  padding-left: 10px;
  border-left: 2px solid var(--accent-2);
  color: var(--ink-soft);
  font-size: 10px;
  line-height: 1.6;
}

.candidate-section {
  margin: 16px 16px 0;
}

.candidate-section-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 10px;
  color: var(--ink-soft);
  font-size: 10.5px;
  font-weight: 650;
}

.candidate-section-head small {
  color: var(--muted);
  font-size: 8.5px;
  font-weight: 450;
  text-align: right;
}

.candidate-item {
  margin-top: 8px;
  padding: 10px 11px 9px;
  border: 1px solid var(--line);
  border-radius: 10px;
  background: var(--surface);
}

.candidate-item.selected {
  border-color: color-mix(in srgb, var(--accent) 40%, var(--line));
  background: color-mix(in srgb, var(--accent-soft) 55%, var(--surface));
}

.candidate-item.blocked {
  background: var(--surface-2);
}

.candidate-top {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
}

.candidate-title {
  display: flex;
  align-items: flex-start;
  gap: 7px;
  min-width: 0;
}

.candidate-rank {
  flex: 0 0 24px;
  padding-top: 1px;
  color: var(--accent);
  font-family: var(--font-mono);
  font-size: 9.5px;
  font-weight: 650;
}

.candidate-title strong {
  display: block;
  color: var(--ink);
  font-size: 11px;
  font-weight: 650;
  line-height: 1.4;
}

.candidate-title small {
  display: block;
  margin-top: 1px;
  color: var(--muted);
  font-size: 9px;
}

.candidate-score {
  flex: 0 0 auto;
  display: flex;
  align-items: baseline;
  gap: 2px;
}

.candidate-score strong {
  color: var(--ink);
  font-family: var(--font-mono);
  font-size: 15px;
  font-weight: 700;
}

.candidate-score small {
  color: var(--muted);
  font-size: 8.5px;
}

.candidate-points {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin-top: 7px;
}

.candidate-points span {
  padding: 2px 5px;
  border-radius: 4px;
  background: var(--surface-2);
  color: var(--muted);
  font-family: var(--font-mono);
  font-size: 8px;
  line-height: 1.4;
}

.candidate-item.selected .candidate-points span {
  background: var(--surface);
}

.candidate-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 3px 10px;
  margin-top: 7px;
  color: var(--muted);
  font-size: 8.5px;
}

.candidate-reasons {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin-top: 7px;
}

.reason-pill {
  padding: 2px 6px;
  border-radius: 4px;
  background: rgba(28, 135, 94, 0.09);
  color: #196c52;
  font-size: 8.5px;
  line-height: 1.5;
}

.candidate-reasons.blocked .reason-pill {
  background: rgba(204, 64, 64, 0.08);
  color: #9e3d3d;
}

.result-column {
  min-height: 600px;
}

.comparison-banner {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 5px 7px;
  margin: 13px 16px 0;
  padding: 9px 10px;
  border: 1px solid color-mix(in srgb, var(--accent) 25%, var(--line));
  border-radius: 9px;
  background: var(--accent-soft);
  font-size: 9.5px;
  line-height: 1.5;
}

.comparison-label {
  margin-right: 3px;
  color: var(--accent-strong);
  font-family: var(--font-mono);
  font-size: 8.5px;
  font-weight: 650;
  letter-spacing: 0.04em;
}

.comparison-previous {
  color: var(--muted);
  text-decoration: line-through;
}

.comparison-arrow {
  color: var(--accent);
}

.comparison-current {
  color: var(--ink);
  font-weight: 650;
}

.preview-frame {
  margin: 14px 16px 0;
  overflow: hidden;
  border: 1px solid var(--line);
  border-radius: 14px;
  background: #f5f2ee;
  color: #22201c;
  box-shadow: 0 20px 40px -32px rgba(22, 27, 40, 0.45);
}

.preview-frame.preview-zhoubao {
  background: #f7f6f2;
}

.preview-frame.preview-shengyu {
  border-color: rgba(26, 90, 83, 0.45);
  background: #0d2023;
  color: #edf6f3;
}

.preview-frame-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 9px 12px;
  border-bottom: 1px solid rgba(30, 28, 24, 0.13);
  background: rgba(255, 255, 255, 0.6);
  font-size: 9px;
}

.preview-shengyu .preview-frame-bar {
  border-bottom-color: rgba(235, 247, 243, 0.13);
  background: rgba(255, 255, 255, 0.05);
}

.preview-frame-site {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-weight: 650;
}

.preview-site-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: #b35732;
}

.preview-zhoubao .preview-site-dot {
  background: #b92e2a;
}

.preview-shengyu .preview-site-dot {
  background: #4fd1c5;
}

.preview-frame-label {
  color: rgba(34, 32, 28, 0.55);
  font-size: 8.5px;
}

.preview-shengyu .preview-frame-label {
  color: rgba(235, 247, 243, 0.56);
}

.preview-stage {
  padding: 18px 15px;
}

.preview-ad-image {
  margin-bottom: 13px;
  overflow: hidden;
  border-radius: 9px;
}

.preview-ad-image img {
  width: 100%;
  aspect-ratio: 16 / 9;
  object-fit: cover;
}

.preview-ad-topline {
  display: flex;
  align-items: center;
  gap: 8px;
}

.preview-ad-label {
  padding: 2px 6px;
  border-radius: 4px;
  background: #22201c;
  color: #fff;
  font-size: 8px;
  font-weight: 650;
  letter-spacing: 0.06em;
}

.preview-zhoubao .preview-ad-label {
  background: #b92e2a;
}

.preview-shengyu .preview-ad-label {
  background: rgba(79, 209, 197, 0.18);
  color: #71e1d6;
}

.preview-advertiser {
  color: rgba(34, 32, 28, 0.55);
  font-size: 9px;
}

.preview-shengyu .preview-advertiser {
  color: rgba(235, 247, 243, 0.55);
}

.preview-ad h3,
.preview-fallback h3 {
  margin-top: 9px;
  font-size: 20px;
  font-weight: 700;
  line-height: 1.3;
  letter-spacing: -0.02em;
}

.preview-ad p,
.preview-fallback p {
  margin-top: 7px;
  color: rgba(34, 32, 28, 0.67);
  font-size: 11px;
  line-height: 1.75;
}

.preview-shengyu .preview-ad p,
.preview-shengyu .preview-fallback p {
  color: rgba(235, 247, 243, 0.68);
}

.preview-ad-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-top: 13px;
  padding-top: 11px;
  border-top: 1px solid rgba(30, 28, 24, 0.12);
}

.preview-shengyu .preview-ad-footer {
  border-top-color: rgba(235, 247, 243, 0.13);
}

.preview-ad-cta {
  color: #b35732;
  font-size: 10.5px;
  font-weight: 700;
}

.preview-zhoubao .preview-ad-cta {
  color: #b92e2a;
}

.preview-shengyu .preview-ad-cta {
  color: #4fd1c5;
}

.preview-ad-more {
  color: rgba(34, 32, 28, 0.4);
  font-size: 8.5px;
}

.preview-shengyu .preview-ad-more {
  color: rgba(235, 247, 243, 0.38);
}

.preview-why {
  margin-top: 13px;
  padding: 9px 10px;
  border-left: 2px solid #b35732;
  border-radius: 0 7px 7px 0;
  background: rgba(179, 87, 50, 0.06);
  color: rgba(34, 32, 28, 0.66);
  font-size: 9px;
  line-height: 1.6;
}

.preview-zhoubao .preview-why {
  border-left-color: #b92e2a;
  background: rgba(185, 46, 42, 0.06);
}

.preview-shengyu .preview-why {
  border-left-color: #4fd1c5;
  background: rgba(79, 209, 197, 0.08);
  color: rgba(235, 247, 243, 0.6);
}

.preview-why strong {
  display: block;
  margin-bottom: 4px;
  color: inherit;
  font-size: 9px;
  font-weight: 650;
}

.preview-why span {
  display: block;
}

.preview-fallback {
  padding: 2px 0;
}

.preview-fallback-label {
  color: #b35732;
  font-size: 9px;
  font-weight: 650;
  letter-spacing: 0.04em;
}

.preview-fallback-label span {
  margin-left: 5px;
  color: rgba(34, 32, 28, 0.45);
  font-size: 8px;
  font-weight: 450;
  letter-spacing: 0;
}

.preview-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  padding: 28px 10px;
  color: rgba(34, 32, 28, 0.55);
  font-size: 10.5px;
  text-align: center;
}

.preview-empty strong {
  color: #22201c;
  font-size: 12px;
}

.preview-frame-foot {
  display: flex;
  justify-content: space-between;
  gap: 10px;
  padding: 8px 12px;
  border-top: 1px solid rgba(30, 28, 24, 0.1);
  background: rgba(255, 255, 255, 0.4);
  color: rgba(34, 32, 28, 0.45);
  font-size: 8.5px;
}

.preview-shengyu .preview-frame-foot {
  border-top-color: rgba(235, 247, 243, 0.11);
  background: rgba(255, 255, 255, 0.04);
  color: rgba(235, 247, 243, 0.4);
}

.preview-note {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  margin: 12px 16px 0;
  padding: 10px;
  border-radius: 9px;
  background: var(--surface-2);
  color: var(--muted);
  font-size: 9.5px;
  line-height: 1.6;
}

.preview-note svg {
  flex: 0 0 auto;
  margin-top: 1px;
  color: var(--accent-2);
}

.preview-note strong {
  display: block;
  color: var(--ink-soft);
  font-size: 10px;
}

.preview-summary {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0 15px;
  margin: 13px 16px 17px;
  border-top: 1px solid var(--line);
}

.preview-summary div {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 8px 0;
  border-bottom: 1px solid var(--line);
}

.preview-summary span {
  color: var(--muted);
  font-size: 9px;
}

.preview-summary strong {
  color: var(--ink-soft);
  font-size: 10px;
  font-weight: 550;
  line-height: 1.45;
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

@media (max-width: 1320px) {
  .lab-grid {
    grid-template-columns: minmax(0, 1fr) minmax(0, 1.1fr);
  }

  .result-column {
    grid-column: 1 / -1;
    min-height: 0;
  }

  .result-column .column-head {
    border-bottom: 0;
  }

  .result-column .preview-frame,
  .result-column .comparison-banner,
  .result-column .preview-note,
  .result-column .preview-summary {
    max-width: none;
  }
}

@media (max-width: 1060px) {
  .control-grid {
    grid-template-columns: 1fr 1fr;
  }
}

@media (max-width: 860px) {
  .lab-grid {
    grid-template-columns: 1fr;
  }

  .result-column {
    grid-column: auto;
  }

  .lab-loading-grid {
    grid-template-columns: 1fr;
  }

  .why-column,
  .result-column {
    min-height: 0;
  }
}

@media (max-width: 600px) {
  .control-grid {
    grid-template-columns: 1fr;
  }

  .winner-formula {
    grid-template-columns: 1fr 1fr;
  }

  .preview-summary {
    grid-template-columns: 1fr;
  }

  .profile-summary {
    align-items: flex-start;
    flex-direction: column;
  }

  .summary-side {
    text-align: left;
  }
}
</style>
