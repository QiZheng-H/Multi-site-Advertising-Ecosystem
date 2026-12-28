<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue';
import type { AdminSite, Role, SlotInfo, Topic } from '../types';
import { apiGet, apiPatch, apiPost, apiPut, errorMessage } from '../lib/api';
import { authStore } from '../lib/auth';
import { formatDateTime } from '../lib/format';
import { SITE_CONFIG, TOPIC_ORDER } from '../lib/siteConfig';
import { toast } from '../lib/toast';
import AdminIcon from '../components/AdminIcon.vue';

interface SlotFormState {
  siteId: string;
  name: string;
  pageType: string;
  placement: string;
  spec: string;
  width: number;
  height: number;
  enabled: boolean;
}

const SITE_PAGE_TYPES: Record<string, { value: string; label: string }[]> = {
  taobaobao: [],
  weibobo: [
    { value: 'post_feed', label: '图文信息流' },
    { value: 'post_detail', label: '图文详情页' },
  ],
  bilili: [
    { value: 'video_feed', label: '视频推荐流' },
    { value: 'video_detail', label: '视频播放页' },
  ],
};

const PAGE_TYPE_LABELS: Record<string, string> = {
  video_feed: '视频推荐流',
  video_detail: '视频播放页',
  post_feed: '图文信息流',
  post_detail: '图文详情页',
};

const sites = ref<AdminSite[]>([]);
const topics = ref<Topic[]>([]);
const loading = ref(true);
const error = ref('');
const toggleBusy = ref<string | null>(null);
const mappingBusy = ref<number | null>(null);

const user = computed(() => authStore.contexts.admin.session?.user || null);
const role = computed<Role>(() => (user.value?.role as Role) || 'reader');
const isAdmin = computed(() => role.value === 'admin');

const modalOpen = ref(false);
const modalMode = ref<'create' | 'edit'>('create');
const editingSlotId = ref('');
const modalError = ref('');
const saving = ref(false);
const slotForm = reactive<SlotFormState>({
  siteId: '',
  name: '',
  pageType: 'video_feed',
  placement: '',
  spec: '16:9 图文卡片',
  width: 960,
  height: 540,
  enabled: true,
});

const modalSite = computed(() => sites.value.find((site) => site.id === slotForm.siteId) || null);
const pageTypeOptions = computed(() => SITE_PAGE_TYPES[slotForm.siteId] || []);
const availableModalSites = computed(() => (isAdmin.value ? sites.value.filter((site) => site.kind === 'media') : sites.value.slice(0, 1)));

async function load(): Promise<void> {
  loading.value = true;
  error.value = '';
  try {
    const [sitesResponse, meta] = await Promise.all([
      apiGet<{ sites: AdminSite[] }>('admin', '/api/backoffice/sites'),
      apiGet<{ topics: { id: string; label: string; description: string }[] }>('admin', '/api/meta'),
    ]);
    sites.value = sitesResponse.sites;
    topics.value = meta.topics;
  } catch (err) {
    error.value = errorMessage(err);
  } finally {
    loading.value = false;
  }
}

function siteThemeClass(siteId: string): string {
  return SITE_CONFIG[siteId as keyof typeof SITE_CONFIG]?.themeClass || '';
}

function pageTypeLabel(value: string): string {
  return PAGE_TYPE_LABELS[value] || value;
}

function openCreate(siteId?: string): void {
  modalMode.value = 'create';
  editingSlotId.value = '';
  modalError.value = '';
  const targetSite = siteId || availableModalSites.value[0]?.id || '';
  slotForm.siteId = targetSite;
  slotForm.name = '';
  slotForm.pageType = (SITE_PAGE_TYPES[targetSite] || [{ value: 'video_feed' }])[0]?.value || 'video_feed';
  slotForm.placement = '';
  slotForm.spec = '16:9 图文卡片';
  slotForm.width = 960;
  slotForm.height = 540;
  slotForm.enabled = true;
  modalOpen.value = true;
}

function openEdit(site: AdminSite, slot: SlotInfo): void {
  modalMode.value = 'edit';
  editingSlotId.value = slot.id;
  modalError.value = '';
  slotForm.siteId = site.id;
  slotForm.name = slot.name;
  slotForm.pageType = slot.pageType;
  slotForm.placement = slot.placement;
  slotForm.spec = slot.spec;
  slotForm.width = slot.width;
  slotForm.height = slot.height;
  slotForm.enabled = slot.enabled;
  modalOpen.value = true;
}

function closeModal(): void {
  if (saving.value) return;
  modalOpen.value = false;
  modalError.value = '';
}

function onSiteChange(): void {
  if (modalMode.value !== 'create') return;
  const options = pageTypeOptions.value;
  if (!options.some((option) => option.value === slotForm.pageType)) {
    slotForm.pageType = options[0]?.value || 'video_feed';
  }
}

function validateSlotForm(): string {
  if (!slotForm.siteId) return '请选择站点。';
  if (slotForm.name.trim().length < 2) return '请填写广告位名称。';
  if (!slotForm.pageType) return '请选择页面类型。';
  if (slotForm.placement.trim().length < 2) return '请填写广告位位置标识。';
  if (slotForm.spec.trim().length < 2) return '请填写素材规格。';
  if (!Number.isInteger(Number(slotForm.width)) || Number(slotForm.width) <= 0) return '宽度需为正整数。';
  if (!Number.isInteger(Number(slotForm.height)) || Number(slotForm.height) <= 0) return '高度需为正整数。';
  return '';
}

async function saveSlot(): Promise<void> {
  if (saving.value) return;
  modalError.value = validateSlotForm();
  if (modalError.value) return;
  saving.value = true;
  try {
    if (modalMode.value === 'create') {
      const created = await apiPost<SlotInfo>('admin', '/api/slots', {
        siteId: slotForm.siteId,
        name: slotForm.name.trim(),
        pageType: slotForm.pageType,
        placement: slotForm.placement.trim(),
        spec: slotForm.spec.trim(),
        width: Number(slotForm.width),
        height: Number(slotForm.height),
        enabled: slotForm.enabled,
      });
      toast(`广告位已登记：${created.id}`, 'success');
    } else {
      await apiPut('admin', `/api/slots/${editingSlotId.value}`, {
        name: slotForm.name.trim(),
        placement: isAdmin.value ? slotForm.placement.trim() : undefined,
        spec: slotForm.spec.trim(),
        width: Number(slotForm.width),
        height: Number(slotForm.height),
        enabled: slotForm.enabled,
      });
      toast('广告位信息已保存', 'success');
    }
    modalOpen.value = false;
    await load();
  } catch (err) {
    modalError.value = errorMessage(err);
  } finally {
    saving.value = false;
  }
}

async function toggleSlot(site: AdminSite, slot: SlotInfo): Promise<void> {
  if (toggleBusy.value) return;
  toggleBusy.value = `${site.id}:${slot.id}`;
  try {
    const changed = await apiPut<SlotInfo>('admin', `/api/slots/${slot.id}`, { enabled: !slot.enabled });
    slot.enabled = changed.enabled;
    toast(`${slot.name} 已${changed.enabled ? '启用' : '停用'}`, 'success');
  } catch (err) {
    toast(errorMessage(err), 'error');
  } finally {
    toggleBusy.value = null;
  }
}

async function updateMapping(site: AdminSite, mapping: AdminSite['mappings'][number], event: Event): Promise<void> {
  const select = event.target as HTMLSelectElement;
  const nextTopic = select.value;
  if (nextTopic === mapping.topicId) return;
  mappingBusy.value = mapping.id;
  try {
    const result = await apiPut<{ topicId: string; affectedContent: number }>(
      'admin',
      `/api/admin/topic-mappings/${mapping.id}`,
      { topicId: nextTopic },
    );
    mapping.topicId = result.topicId;
    mapping.topicLabel = topics.value.find((topic) => topic.id === result.topicId)?.label || result.topicId;
    mapping.updatedAt = new Date().toISOString();
    toast(`已将「${mapping.category}」映射到新的主题，并更新 ${result.affectedContent} 条内容`, 'success');
  } catch (err) {
    select.value = mapping.topicId;
    toast(errorMessage(err), 'error');
  } finally {
    mappingBusy.value = null;
  }
}

const memberBusy = ref<string | null>(null);

async function toggleMember(site: AdminSite): Promise<void> {
  if (memberBusy.value) return;
  memberBusy.value = site.id;
  try {
    const next = site.status === 'disabled' ? 'active' : 'disabled';
    await apiPatch('admin', `/api/admin/members/${site.id}`, { status: next });
    toast(next === 'active' ? `${site.name} 已启用` : `${site.name} 已停用`, 'success');
    await load();
  } catch (err) {
    toast(errorMessage(err), 'error');
  } finally {
    memberBusy.value = null;
  }
}

async function editMember(site: AdminSite): Promise<void> {
  const name = window.prompt('会员对外名称', site.name);
  if (name === null) return;
  const tagline = window.prompt('一句话介绍', site.tagline);
  if (tagline === null) return;
  try {
    await apiPatch('admin', `/api/admin/members/${site.id}`, { name: name.trim() || site.name, tagline });
    toast('会员展示信息已更新', 'success');
    await load();
  } catch (err) {
    toast(errorMessage(err), 'error');
  }
}

function memberKindLabel(kind?: string): string {
  return kind === 'ecommerce' ? '电商会员' : '媒体会员';
}

function sortedTopics(): Topic[] {
  return [...topics.value].sort((a, b) => TOPIC_ORDER.indexOf(a.id) - TOPIC_ORDER.indexOf(b.id));
}

const sortedTopicList = computed(sortedTopics);

onMounted(load);
onBeforeUnmount(() => {
  document.body.style.overflow = '';
});
</script>

<template>
  <div class="admin-page site-page">
    <div class="page-head">
      <div class="page-head-copy">
        <div class="page-head-eyebrow">MEMBERS &amp; SLOTS · 会员与广告位</div>
        <h1>会员与广告位</h1>
        <p v-if="isAdmin">
          维护三个会员的展示信息、启停状态、广告位与分类到共同主题的映射。电商会员淘宝宝拥有商品与广告计划；只有媒体会员可以拥有广告位。
        </p>
        <p v-else>登记并管理本站的广告位与素材规格。分类主题映射由平台管理员统一维护，广告位提供者只读。</p>
      </div>
      <div class="page-head-actions">
        <button v-if="isAdmin || sites.some((site) => site.kind === 'media')" type="button" class="btn btn-primary" @click="openCreate()">
          <AdminIcon name="plus" :size="16" /> 登记广告位
        </button>
      </div>
    </div>

    <div v-if="loading" class="site-loading">
      <div class="skeleton site-loading-card" />
      <div class="skeleton site-loading-card" />
    </div>

    <div v-else-if="error" class="inline-error">
      {{ error }}
      <button type="button" class="text-button" @click="load">重新加载</button>
    </div>

    <template v-else>
      <div v-if="isAdmin" class="alert-banner info">
        <AdminIcon name="shield" :size="17" />
        <div>修改主题映射会同步更新该分类下已入库内容的主题；已经形成的历史兴趣贡献保持原主题，不会被追溯改写。</div>
      </div>

      <div v-for="site in sites" :key="site.id" class="surface-card site-card">
        <header class="site-card-head">
          <div class="site-identity">
            <span class="site-avatar" :class="siteThemeClass(site.id)">{{ site.name.slice(0, 1) }}</span>
            <div>
              <div class="site-title-row">
                <h2>{{ site.fullName }}</h2>
                <span class="chip">{{ site.id }}</span>
                <span class="chip">{{ memberKindLabel(site.kind) }}</span>
                <span class="chip" :class="{ 'chip-disabled': site.status === 'disabled' }">{{ site.status === 'disabled' ? '已停用' : '已启用' }}</span>
              </div>
              <p>{{ site.tagline }} · {{ site.contentCount }} 条内容 · {{ site.slots.length }} 个广告位{{ site.linkedAccountCount !== undefined ? ` · ${site.linkedAccountCount} 个关联本地账号` : '' }}</p>
              <p v-if="site.adminUsers?.length">后台关联账号：{{ site.adminUsers.map((account) => `${account.displayName}（${account.roleLabel}）`).join('、') }}</p>
            </div>
          </div>
          <div class="site-head-actions">
            <button v-if="isAdmin" type="button" class="btn btn-sm" @click="editMember(site)">编辑展示信息</button>
            <button v-if="isAdmin" type="button" class="btn btn-sm" :disabled="memberBusy === site.id" @click="toggleMember(site)">
              {{ site.status === 'disabled' ? '启用会员' : '停用会员' }}
            </button>
            <button v-if="site.kind === 'media'" type="button" class="btn btn-sm" @click="openCreate(site.id)">
              <AdminIcon name="plus" :size="14" /> 为本站登记广告位
            </button>
          </div>
        </header>

        <div class="site-card-body">
          <div class="site-section">
            <div class="site-section-title">
              <span>广告位</span>
              <small>停用后不再返回填充，也不会被新请求预占</small>
            </div>
            <div class="slot-table-wrap">
              <table class="data-table slots-table">
                <thead>
                  <tr>
                    <th>广告位</th>
                    <th>页面类型</th>
                    <th>位置标识</th>
                    <th>素材规格</th>
                    <th>状态</th>
                    <th class="num">操作</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="slot in site.slots" :key="slot.id">
                    <td>
                      <strong class="slot-name">{{ slot.name }}</strong>
                      <code>{{ slot.id }}</code>
                    </td>
                    <td>{{ pageTypeLabel(slot.pageType) }}</td>
                    <td><code>{{ slot.placement }}</code></td>
                    <td>
                      <span>{{ slot.spec }}</span>
                      <small class="slot-size">{{ slot.width }} × {{ slot.height }}</small>
                    </td>
                    <td>
                      <button
                        type="button"
                        class="state-switch"
                        :class="{ on: slot.enabled }"
                        :disabled="toggleBusy === `${site.id}:${slot.id}`"
                        :aria-pressed="slot.enabled"
                        @click="toggleSlot(site, slot)"
                      >
                        <span class="state-knob" />
                        {{ slot.enabled ? '启用' : '停用' }}
                      </button>
                    </td>
                    <td class="num">
                      <button type="button" class="row-link" @click="openEdit(site, slot)">编辑</button>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          <div class="site-section mapping-section">
            <div class="site-section-title">
              <span>主题映射</span>
              <small>统一将各站分类翻译成联盟的六个共同主题</small>
            </div>
            <div class="mapping-grid">
              <div v-for="mapping in site.mappings" :key="mapping.id" class="mapping-row">
                <span class="mapping-category">{{ mapping.category }}</span>
                <span class="mapping-arrow" aria-hidden="true">→</span>
                <template v-if="isAdmin">
                  <select
                    class="select mapping-select"
                    :value="mapping.topicId"
                    :disabled="mappingBusy === mapping.id"
                    @change="updateMapping(site, mapping, $event)"
                  >
                    <option v-for="topic in sortedTopicList" :key="topic.id" :value="topic.id">{{ topic.label }}</option>
                  </select>
                </template>
                <template v-else>
                  <span class="mapping-topic">{{ mapping.topicLabel }}</span>
                </template>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div v-if="!sites.length" class="admin-empty">
        <AdminIcon name="sites" :size="26" />
        <strong>尚无可用站点</strong>
      </div>
    </template>

    <Teleport to="body">
      <Transition name="slot-modal">
        <div v-if="modalOpen" class="theme-admin slot-modal-layer" role="dialog" aria-modal="true" @click.self="closeModal">
          <div class="slot-modal-card">
            <div class="modal-head">
              <div>
                <div class="modal-eyebrow">{{ modalMode === 'create' ? 'NEW SLOT' : 'EDIT SLOT' }}</div>
                <h2>{{ modalMode === 'create' ? '登记广告位' : '编辑广告位' }}</h2>
                <p v-if="modalMode === 'edit'">广告位编号：{{ editingSlotId }}</p>
                <p v-else>编号由平台自动发放，登记后即可在淘宝宝商家创建广告时选择。</p>
              </div>
              <button type="button" class="modal-close" aria-label="关闭" @click="closeModal">×</button>
            </div>

            <div v-if="modalError" class="inline-error modal-error">{{ modalError }}</div>

            <div class="form-grid slot-form">
              <label class="field">
                <span class="field-label">所属站点</span>
                <select
                  v-model="slotForm.siteId"
                  class="select"
                  :disabled="modalMode === 'edit' || !isAdmin"
                  @change="onSiteChange"
                >
                  <option v-for="site in availableModalSites" :key="site.id" :value="site.id">{{ site.fullName }}</option>
                </select>
                <span v-if="modalSite" class="field-hint">当前站点：{{ modalSite.name }}</span>
              </label>
              <label class="field">
                <span class="field-label">页面类型</span>
                <select v-model="slotForm.pageType" class="select" :disabled="modalMode === 'edit'">
                  <option v-for="option in pageTypeOptions" :key="option.value" :value="option.value">{{ option.label }}</option>
                </select>
                <span class="field-hint">页面类型决定广告位能服务哪类内容，登记后不可修改。</span>
              </label>
              <label class="field field-full">
                <span class="field-label">广告位名称</span>
                <input v-model="slotForm.name" class="input" maxlength="80" placeholder="例如：图书详情 · 相关推广卡" />
              </label>
              <label class="field">
                <span class="field-label">位置标识</span>
                <input v-model="slotForm.placement" class="input" maxlength="80" :disabled="!isAdmin" placeholder="例如：detail_related" />
                <span class="field-hint">{{ isAdmin ? '由平台分配的页面内位置，站长不可修改。' : '位置标识由平台统一分配。' }}</span>
              </label>
              <label class="field">
                <span class="field-label">素材规格</span>
                <input v-model="slotForm.spec" class="input" maxlength="80" placeholder="例如：16:9 图文卡片" />
              </label>
              <label class="field">
                <span class="field-label">素材宽度（px）</span>
                <input v-model.number="slotForm.width" type="number" min="1" class="input" />
              </label>
              <label class="field">
                <span class="field-label">素材高度（px）</span>
                <input v-model.number="slotForm.height" type="number" min="1" class="input" />
              </label>
              <label class="field field-full checkbox-row">
                <input v-model="slotForm.enabled" type="checkbox" />
                <span>登记后立即启用</span>
                <small>停用的广告位不会参与预占，已发出的短期预占仍可确认。</small>
              </label>
            </div>

            <div class="modal-actions">
              <button type="button" class="btn btn-ghost" :disabled="saving" @click="closeModal">取消</button>
              <button type="button" class="btn btn-primary" :disabled="saving" @click="saveSlot">
                <span v-if="saving" class="spinner" />
                {{ saving ? '正在保存…' : modalMode === 'create' ? '登记广告位' : '保存修改' }}
              </button>
            </div>
          </div>
        </div>
      </Transition>
    </Teleport>
  </div>
</template>

<style scoped>
.site-loading {
  display: grid;
  gap: 16px;
}

.site-loading-card {
  height: 380px;
  border-radius: 18px;
}

.site-card {
  overflow: hidden;
}

.site-card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 22px;
  padding: 21px 24px;
  border-bottom: 1px solid var(--line);
}

.site-identity {
  display: flex;
  align-items: center;
  gap: 13px;
  min-width: 0;
}

.site-avatar {
  display: grid;
  place-items: center;
  flex: 0 0 43px;
  width: 43px;
  height: 43px;
  border-radius: 12px;
  background: var(--accent-soft);
  color: var(--accent);
  font-size: 19px;
  font-weight: 700;
}

.site-avatar.theme-taobaobao {
  background: rgba(179, 87, 50, 0.13);
  color: #98491f;
}

.site-avatar.theme-weibobo {
  background: rgba(185, 46, 42, 0.11);
  color: #a62a27;
}

.site-avatar.theme-bilili {
  background: rgba(31, 169, 161, 0.16);
  color: #0a766f;
}

.site-title-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.site-title-row h2 {
  color: var(--ink);
  font-size: 18px;
  line-height: 1.3;
}

.site-identity p {
  margin-top: 4px;
  color: var(--muted);
  font-size: 11.5px;
}

.site-head-actions { display: flex; flex-wrap: wrap; gap: 8px; justify-content: flex-end; }
.chip-disabled { background: #f3e2df; color: #8a3b30; }
.site-card-body {
  padding: 21px 24px 22px;
}

.site-section + .site-section {
  margin-top: 27px;
  padding-top: 22px;
  border-top: 1px solid var(--line);
}

.site-section-title {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 8px 12px;
  margin-bottom: 12px;
  color: var(--ink);
  font-size: 12.5px;
  font-weight: 650;
}

.site-section-title small {
  color: var(--muted);
  font-size: 10.5px;
  font-weight: 450;
}

.slot-table-wrap {
  overflow-x: auto;
  border: 1px solid var(--line);
  border-radius: 12px;
}

.slots-table th:first-child,
.slots-table td:first-child {
  padding-left: 15px;
}

.slots-table th:last-child,
.slots-table td:last-child {
  padding-right: 15px;
}

.slot-name {
  display: block;
  color: var(--ink);
  font-size: 12px;
  font-weight: 650;
}

.slots-table code {
  display: inline-block;
  margin-top: 3px;
  color: var(--muted);
  font-family: var(--font-mono);
  font-size: 9.5px;
}

.slot-size {
  display: block;
  margin-top: 2px;
  color: var(--muted);
  font-size: 9.5px;
}

.state-switch {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 4px 8px 4px 4px;
  border: 1px solid var(--line);
  border-radius: 999px;
  background: var(--surface-2);
  color: var(--muted);
  font-size: 10.5px;
  font-weight: 600;
}

.state-switch .state-knob {
  width: 22px;
  height: 22px;
  border-radius: 50%;
  background: #b9c1d3;
  transition: transform 0.2s, background 0.2s;
}

.state-switch.on {
  border-color: rgba(28, 135, 94, 0.25);
  background: rgba(28, 135, 94, 0.08);
  color: #167152;
}

.state-switch.on .state-knob {
  margin-left: 16px;
  background: #1c946b;
}

.state-switch:disabled {
  opacity: 0.6;
}

.row-link {
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--muted);
  font-size: 11px;
  font-weight: 600;
}

.row-link:hover {
  color: var(--accent);
}

.mapping-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px 16px;
}

.mapping-row {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 7px 10px;
  border: 1px solid var(--line);
  border-radius: 9px;
  background: var(--surface-2);
}

.mapping-category {
  flex: 1;
  color: var(--ink-soft);
  font-size: 11.5px;
}

.mapping-arrow {
  color: var(--line-strong);
  font-size: 12px;
}

.mapping-select {
  flex: 0 0 112px;
  min-height: 31px;
  padding: 4px 8px;
  font-size: 11px;
  border-radius: 7px;
}

.mapping-topic {
  flex: 0 0 auto;
  color: var(--accent);
  font-size: 11px;
  font-weight: 600;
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

.slot-modal-layer {
  position: fixed;
  inset: 0;
  z-index: 220;
  display: grid;
  place-items: center;
  padding: 24px;
  background: rgba(8, 12, 22, 0.58);
  backdrop-filter: blur(7px);
}

.slot-modal-card {
  width: min(650px, 100%);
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
  font-size: 22px;
  line-height: 1.25;
  letter-spacing: -0.02em;
}

.modal-head p {
  margin-top: 6px;
  color: var(--muted);
  font-size: 11px;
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

.slot-form {
  margin-top: 20px;
}

.modal-error {
  margin-top: 16px;
}

.checkbox-row {
  display: flex;
  align-items: center;
  flex-direction: row;
  flex-wrap: wrap;
  gap: 7px;
}

.checkbox-row input {
  accent-color: var(--accent);
}

.checkbox-row span {
  color: var(--ink-soft);
  font-size: 12px;
  font-weight: 600;
}

.checkbox-row small {
  flex-basis: 100%;
  color: var(--muted);
  font-size: 10.5px;
}

.modal-actions {
  display: flex;
  justify-content: flex-end;
  gap: 9px;
  margin-top: 20px;
}

.slot-modal-enter-active,
.slot-modal-leave-active {
  transition: opacity 0.2s ease;
}

.slot-modal-enter-active .slot-modal-card,
.slot-modal-leave-active .slot-modal-card {
  transition: transform 0.24s var(--ease);
}

.slot-modal-enter-from,
.slot-modal-leave-to {
  opacity: 0;
}

.slot-modal-enter-from .slot-modal-card,
.slot-modal-leave-to .slot-modal-card {
  transform: translateY(14px) scale(0.98);
}

@media (max-width: 900px) {
  .mapping-grid {
    grid-template-columns: 1fr;
  }
}

@media (max-width: 680px) {
  .site-card-head {
    align-items: flex-start;
    flex-direction: column;
    padding: 17px 16px;
  }

  .site-card-body {
    padding: 17px 16px;
  }

  .slot-modal-layer {
    padding: 12px;
  }

  .slot-modal-card {
    padding: 20px;
  }
}
</style>
