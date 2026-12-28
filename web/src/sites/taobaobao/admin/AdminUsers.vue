<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue';
import { apiGet, apiPatch, apiPost, errorMessage } from '../../../lib/api';
import { authStore, refreshContext } from '../../../lib/auth';
import { formatDateTime, formatNumber } from '../../../lib/format';
import { toast } from '../../../lib/toast';

type AccountRole = 'reader' | 'merchant' | 'admin';
type AccountStatus = 'active' | 'disabled';

interface AdminAccount {
  id: number;
  email: string;
  displayName: string;
  role: AccountRole;
  roleLabel: string;
  status: AccountStatus;
  globalUid: number | null;
  productCount: number;
  activeProductCount: number;
  createdAt: string;
}

interface AccountCounts {
  total: number;
  reader: number;
  merchant: number;
  admin: number;
  active: number;
  disabled: number;
}

const ROLE_OPTIONS: { value: AccountRole; label: string; description: string }[] = [
  { value: 'reader', label: '用户', description: '浏览商品、留下商品兴趣，可参与跨站个性化广告体验。' },
  { value: 'merchant', label: '电商商家', description: '管理自己名下的商品，并提交商品推广计划。' },
  { value: 'admin', label: '电商管理员', description: '管理本地账号与平台商品治理，不参与广告投放。' },
];

const roleLabelOf: Record<string, string> = { reader: '用户', merchant: '电商商家', admin: '电商管理员' };

const users = ref<AdminAccount[]>([]);
const counts = ref<AccountCounts>({ total: 0, reader: 0, merchant: 0, admin: 0, active: 0, disabled: 0 });
const loading = ref(true);
const error = ref('');
const keyword = ref('');
const roleFilter = ref<'all' | AccountRole>('all');
const statusFilter = ref<'all' | AccountStatus>('all');
const actionBusyId = ref<number | null>(null);

const currentUserId = computed(() => authStore.contexts.taobaobao.session?.user?.id ?? null);

const roleTabs = computed(() => [
  { value: 'all' as const, label: '全部账号', count: counts.value.total },
  { value: 'reader' as const, label: '用户', count: counts.value.reader },
  { value: 'merchant' as const, label: '电商商家', count: counts.value.merchant },
  { value: 'admin' as const, label: '电商管理员', count: counts.value.admin },
]);

const filteredUsers = computed(() => {
  const q = keyword.value.trim().toLowerCase();
  return users.value.filter((user) => {
    if (roleFilter.value !== 'all' && user.role !== roleFilter.value) return false;
    if (statusFilter.value !== 'all' && user.status !== statusFilter.value) return false;
    if (!q) return true;
    return (
      user.email.toLowerCase().includes(q) ||
      user.displayName.toLowerCase().includes(q) ||
      String(user.id) === q ||
      `#${user.id}` === q
    );
  });
});

async function load(): Promise<void> {
  loading.value = true;
  error.value = '';
  try {
    const result = await apiGet<{ users: AdminAccount[]; counts: AccountCounts }>('taobaobao', '/api/admin/users');
    users.value = result.users;
    counts.value = result.counts;
  } catch (err) {
    error.value = errorMessage(err);
  } finally {
    loading.value = false;
  }
}

onMounted(load);

// ── 新建账号 ─────────────────────────────────────────────────────────────
const createOpen = ref(false);
const createBusy = ref(false);
const createError = ref('');
const createForm = reactive({
  role: 'reader' as AccountRole,
  displayName: '',
  email: '',
  password: '',
});

function openCreate(role?: AccountRole): void {
  createForm.role = role || (roleFilter.value === 'all' ? 'reader' : roleFilter.value);
  createForm.displayName = '';
  createForm.email = '';
  createForm.password = '';
  createError.value = '';
  createOpen.value = true;
}

function closeCreate(): void {
  if (!createBusy.value) createOpen.value = false;
}

async function submitCreate(): Promise<void> {
  if (createBusy.value) return;
  createError.value = '';
  if (!createForm.displayName.trim()) {
    createError.value = '请填写显示名称';
    return;
  }
  if (!createForm.email.trim()) {
    createError.value = '请填写登录邮箱';
    return;
  }
  if (createForm.password.length < 6) {
    createError.value = '登录密码至少需要 6 个字符';
    return;
  }
  createBusy.value = true;
  try {
    const created = await apiPost<AdminAccount>('taobaobao', '/api/admin/users', {
      role: createForm.role,
      displayName: createForm.displayName.trim(),
      email: createForm.email.trim(),
      password: createForm.password,
    });
    createOpen.value = false;
    toast(`已创建${created.roleLabel}账号「${created.displayName}」`, 'success');
    await load();
  } catch (err) {
    createError.value = errorMessage(err);
  } finally {
    createBusy.value = false;
  }
}

// ── 编辑显示名称 ──────────────────────────────────────────────────────────
const editTarget = ref<AdminAccount | null>(null);
const editName = ref('');
const editBusy = ref(false);
const editError = ref('');

function openEdit(user: AdminAccount): void {
  editTarget.value = user;
  editName.value = user.displayName;
  editError.value = '';
}

function closeEdit(): void {
  if (!editBusy.value) editTarget.value = null;
}

async function submitEdit(): Promise<void> {
  if (!editTarget.value || editBusy.value) return;
  editError.value = '';
  if (!editName.value.trim()) {
    editError.value = '显示名称不能为空';
    return;
  }
  editBusy.value = true;
  try {
    const updated = await apiPatch<AdminAccount>(
      'taobaobao',
      `/api/admin/users/${editTarget.value.id}`,
      { displayName: editName.value.trim() },
    );
    editTarget.value = null;
    toast(`已更新账号显示名称为「${updated.displayName}」`, 'success');
    if (updated.id === currentUserId.value) {
      try { await refreshContext('taobaobao'); } catch { /* keep the updated list visible */ }
    }
    await load();
  } catch (err) {
    editError.value = errorMessage(err);
  } finally {
    editBusy.value = false;
  }
}

// ── 重置密码 ─────────────────────────────────────────────────────────────
const resetTarget = ref<AdminAccount | null>(null);
const resetPassword = ref('');
const resetRepeat = ref('');
const resetBusy = ref(false);
const resetError = ref('');

function openReset(user: AdminAccount): void {
  resetTarget.value = user;
  resetPassword.value = '';
  resetRepeat.value = '';
  resetError.value = '';
}

function closeReset(): void {
  if (!resetBusy.value) resetTarget.value = null;
}

async function submitReset(): Promise<void> {
  if (!resetTarget.value || resetBusy.value) return;
  resetError.value = '';
  if (resetPassword.value.length < 6) {
    resetError.value = '新密码至少需要 6 个字符';
    return;
  }
  if (resetPassword.value !== resetRepeat.value) {
    resetError.value = '两次输入的密码不一致';
    return;
  }
  resetBusy.value = true;
  try {
    await apiPost(`taobaobao`, `/api/admin/users/${resetTarget.value.id}/reset-password`, {
      password: resetPassword.value,
    });
    const name = resetTarget.value.displayName;
    resetTarget.value = null;
    toast(`已重置「${name}」的登录密码，并注销其全部会话`, 'success');
    await load();
  } catch (err) {
    resetError.value = errorMessage(err);
  } finally {
    resetBusy.value = false;
  }
}

// ── 启停账号 ─────────────────────────────────────────────────────────────
const disableTarget = ref<AdminAccount | null>(null);
const disableBusy = ref(false);
const disableError = ref('');

function askDisable(user: AdminAccount): void {
  disableTarget.value = user;
  disableError.value = '';
}

function closeDisable(): void {
  if (!disableBusy.value) disableTarget.value = null;
}

async function confirmDisable(): Promise<void> {
  if (!disableTarget.value || disableBusy.value) return;
  disableBusy.value = true;
  disableError.value = '';
  try {
    const updated = await apiPost<AdminAccount>(
      'taobaobao',
      `/api/admin/users/${disableTarget.value.id}/status`,
      { status: 'disabled' },
    );
    disableTarget.value = null;
    toast(`已停用「${updated.displayName}」，其现有登录会话已失效`, 'success');
    await load();
  } catch (err) {
    disableError.value = errorMessage(err);
  } finally {
    disableBusy.value = false;
  }
}

async function enableUser(user: AdminAccount): Promise<void> {
  if (actionBusyId.value !== null) return;
  actionBusyId.value = user.id;
  try {
    await apiPost('taobaobao', `/api/admin/users/${user.id}/status`, { status: 'active' });
    toast(`已重新启用「${user.displayName}」，对方可重新登录`, 'success');
    await load();
  } catch (err) {
    toast(errorMessage(err), 'error');
  } finally {
    actionBusyId.value = null;
  }
}

function roleDescription(user: AdminAccount): string {
  if (user.role === 'merchant') {
    return `${user.productCount} 件商品 · ${user.activeProductCount} 件在售`;
  }
  if (user.role === 'admin') return '电商管理后台 · 账号与商品治理';
  return user.globalUid ? `已绑定跨站身份 #${user.globalUid}` : '尚未绑定跨站身份';
}
</script>

<template>
  <div class="admin-page accounts-page">
    <header class="au-head">
      <div>
        <div class="page-head-eyebrow">ACCOUNTS · 三类本地账号</div>
        <h2>三类本地账号，一个入口管理。</h2>
        <p>用户、电商商家、电商管理员统一由淘宝宝本地管理。停用账号会立即注销该账号全部本地会话；管理员不会获得跨站广告身份。</p>
      </div>
      <div class="page-head-actions">
        <button type="button" class="btn" :disabled="loading" @click="load">
          {{ loading ? '刷新中…' : '刷新列表' }}
        </button>
        <button type="button" class="btn btn-primary" @click="openCreate()">＋ 新建账号</button>
      </div>
    </header>

    <div v-if="error" class="inline-error au-error">
      {{ error }}
      <button type="button" class="au-text-btn" @click="load">重试</button>
    </div>

    <section class="surface-card au-filter-card" aria-label="账号筛选">
      <div class="au-role-tabs" role="tablist" aria-label="按角色筛选">
        <button
          v-for="tab in roleTabs"
          :key="tab.value"
          type="button"
          role="tab"
          :aria-selected="roleFilter === tab.value"
          class="au-role-tab"
          :class="{ 'is-active': roleFilter === tab.value }"
          @click="roleFilter = tab.value"
        >
          <span>{{ tab.label }}</span>
          <strong>{{ tab.count }}</strong>
        </button>
      </div>
      <div class="au-toolbar">
        <label class="au-search">
          <span class="sr-only">搜索账号</span>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="10.5" cy="10.5" r="6.5" />
            <path d="m16 16 5 5" />
          </svg>
          <input v-model="keyword" type="search" placeholder="搜索姓名、邮箱或账号编号" />
        </label>
        <select v-model="statusFilter" class="select au-status-select" aria-label="按状态筛选">
          <option value="all">全部状态</option>
          <option value="active">启用中</option>
          <option value="disabled">已停用</option>
        </select>
        <button
          v-if="keyword || roleFilter !== 'all' || statusFilter !== 'all'"
          type="button"
          class="au-clear-filter"
          @click="keyword = ''; roleFilter = 'all'; statusFilter = 'all'"
        >
          清除筛选
        </button>
      </div>
    </section>

    <div v-if="loading && !users.length" class="surface-card au-loading">
      <span class="spinner" /> 正在读取本地账号…
    </div>

    <section v-else-if="!filteredUsers.length" class="surface-card au-empty">
      <strong>没有符合条件的账号</strong>
      <p>换一个关键词或筛选条件，或者直接新建一个本地账号。</p>
      <button type="button" class="btn btn-sm" @click="keyword = ''; roleFilter = 'all'; statusFilter = 'all'">查看全部账号</button>
    </section>

    <section v-else class="surface-card au-table-card">
      <div class="au-list-meta">
        <span>显示 {{ formatNumber(filteredUsers.length) }} / {{ formatNumber(users.length) }} 个账号</span>
        <span>共 {{ counts.active }} 个启用 · {{ counts.disabled }} 个已停用</span>
      </div>
      <div class="table-wrap">
        <table class="data-table au-table">
          <thead>
            <tr>
              <th>账号</th>
              <th>角色</th>
              <th>状态</th>
              <th>账号说明</th>
              <th>创建时间</th>
              <th class="au-actions-head">操作</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="user in filteredUsers" :key="user.id" :class="{ 'is-disabled': user.status === 'disabled' }">
              <td>
                <div class="au-user-cell">
                  <span class="au-avatar" :class="`role-${user.role}`">{{ user.displayName.slice(0, 1) }}</span>
                  <span class="au-user-copy">
                    <strong>
                      {{ user.displayName }}
                      <em v-if="user.id === currentUserId">当前账号</em>
                    </strong>
                    <small>{{ user.email }}</small>
                    <small class="au-user-id">ID #{{ user.id }}</small>
                  </span>
                </div>
              </td>
              <td>
                <span class="au-role-badge" :class="`role-${user.role}`">{{ roleLabelOf[user.role] || user.roleLabel }}</span>
              </td>
              <td>
                <span class="au-status-pill" :class="user.status === 'active' ? 'is-on' : 'is-off'">
                  <i />{{ user.status === 'active' ? '启用中' : '已停用' }}
                </span>
              </td>
              <td class="au-description">{{ roleDescription(user) }}</td>
              <td class="au-created">{{ formatDateTime(user.createdAt) }}</td>
              <td>
                <div class="au-actions">
                  <button type="button" class="au-action" @click="openEdit(user)">编辑</button>
                  <button
                    v-if="user.id !== currentUserId"
                    type="button"
                    class="au-action"
                    @click="openReset(user)"
                  >
                    重置密码
                  </button>
                  <button
                    v-if="user.status === 'active' && user.id !== currentUserId"
                    type="button"
                    class="au-action is-danger"
                    @click="askDisable(user)"
                  >
                    停用
                  </button>
                  <button
                    v-else-if="user.status === 'disabled'"
                    type="button"
                    class="au-action is-enable"
                    :disabled="actionBusyId === user.id"
                    @click="enableUser(user)"
                  >
                    {{ actionBusyId === user.id ? '启用中…' : '启用' }}
                  </button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <!-- 新建账号 -->
    <div v-if="createOpen" class="au-modal-backdrop" @click.self="closeCreate">
      <section class="au-modal" role="dialog" aria-modal="true" aria-label="新建账号">
        <header class="au-modal-head">
          <div>
            <div class="au-modal-eyebrow">NEW LOCAL ACCOUNT</div>
            <h3>新建淘宝宝本地账号</h3>
          </div>
          <button type="button" class="au-modal-close" aria-label="关闭" :disabled="createBusy" @click="closeCreate">×</button>
        </header>
        <p class="au-modal-lead">新账号使用邮箱与密码登录淘宝宝。只有“用户”角色会参与跨站商品兴趣与广告身份绑定。</p>
        <div v-if="createError" class="inline-error au-modal-error">{{ createError }}</div>

        <div class="au-role-picker" aria-label="选择账号角色">
          <label
            v-for="option in ROLE_OPTIONS"
            :key="option.value"
            class="au-role-option"
            :class="{ 'is-selected': createForm.role === option.value }"
          >
            <input v-model="createForm.role" type="radio" name="new-account-role" :value="option.value" />
            <span class="au-role-radio" aria-hidden="true" />
            <span class="au-role-option-copy">
              <strong>{{ option.label }}</strong>
              <small>{{ option.description }}</small>
            </span>
          </label>
        </div>

        <div class="au-form-grid">
          <label class="field">
            <span class="field-label">显示名称</span>
            <input v-model="createForm.displayName" class="input" maxlength="40" placeholder="例如：小满、山海生活馆" :disabled="createBusy" />
          </label>
          <label class="field">
            <span class="field-label">登录邮箱</span>
            <input v-model="createForm.email" class="input" type="email" maxlength="254" placeholder="name@example.com" :disabled="createBusy" />
          </label>
          <label class="field au-form-full">
            <span class="field-label">初始登录密码</span>
            <input v-model="createForm.password" class="input" type="password" autocomplete="new-password" placeholder="至少 6 个字符" :disabled="createBusy" />
            <span class="field-hint">创建后由管理员线下告知账号主人；管理员后台不会显示已保存的密码。</span>
          </label>
        </div>

        <footer class="au-modal-foot">
          <button type="button" class="btn" :disabled="createBusy" @click="closeCreate">取消</button>
          <button type="button" class="btn btn-primary" :disabled="createBusy" @click="submitCreate">
            {{ createBusy ? '正在创建…' : '创建账号' }}
          </button>
        </footer>
      </section>
    </div>

    <!-- 编辑显示名称 -->
    <div v-if="editTarget" class="au-modal-backdrop" @click.self="closeEdit">
      <section class="au-modal au-modal-small" role="dialog" aria-modal="true" aria-label="编辑账号显示名称">
        <header class="au-modal-head">
          <div>
            <div class="au-modal-eyebrow">EDIT ACCOUNT</div>
            <h3>编辑显示名称</h3>
          </div>
          <button type="button" class="au-modal-close" aria-label="关闭" :disabled="editBusy" @click="closeEdit">×</button>
        </header>
        <p class="au-modal-lead">
          {{ editTarget.email }} · {{ roleLabelOf[editTarget.role] }} · 账号 ID #{{ editTarget.id }}。角色与登录邮箱不可在此修改。
        </p>
        <div v-if="editError" class="inline-error au-modal-error">{{ editError }}</div>
        <label class="field">
          <span class="field-label">显示名称</span>
          <input v-model="editName" class="input" maxlength="40" :disabled="editBusy" @keyup.enter="submitEdit" />
        </label>
        <footer class="au-modal-foot">
          <button type="button" class="btn" :disabled="editBusy" @click="closeEdit">取消</button>
          <button type="button" class="btn btn-primary" :disabled="editBusy" @click="submitEdit">
            {{ editBusy ? '保存中…' : '保存修改' }}
          </button>
        </footer>
      </section>
    </div>

    <!-- 重置密码 -->
    <div v-if="resetTarget" class="au-modal-backdrop" @click.self="closeReset">
      <section class="au-modal au-modal-small" role="dialog" aria-modal="true" aria-label="重置登录密码">
        <header class="au-modal-head">
          <div>
            <div class="au-modal-eyebrow">RESET PASSWORD</div>
            <h3>重置登录密码</h3>
          </div>
          <button type="button" class="au-modal-close" aria-label="关闭" :disabled="resetBusy" @click="closeReset">×</button>
        </header>
        <p class="au-modal-lead">
          重置「{{ resetTarget.displayName }}」（{{ resetTarget.email }}）的密码后，该账号在所有浏览器上的淘宝宝本地登录会话都会立即失效。
        </p>
        <div v-if="resetError" class="inline-error au-modal-error">{{ resetError }}</div>
        <label class="field">
          <span class="field-label">新密码</span>
          <input v-model="resetPassword" class="input" type="password" autocomplete="new-password" placeholder="至少 6 个字符" :disabled="resetBusy" />
        </label>
        <label class="field au-field-gap">
          <span class="field-label">再次输入新密码</span>
          <input v-model="resetRepeat" class="input" type="password" autocomplete="new-password" placeholder="与新密码保持一致" :disabled="resetBusy" @keyup.enter="submitReset" />
        </label>
        <footer class="au-modal-foot">
          <button type="button" class="btn" :disabled="resetBusy" @click="closeReset">取消</button>
          <button type="button" class="btn btn-primary" :disabled="resetBusy" @click="submitReset">
            {{ resetBusy ? '正在重置…' : '重置密码并注销会话' }}
          </button>
        </footer>
      </section>
    </div>

    <!-- 停用确认 -->
    <div v-if="disableTarget" class="au-modal-backdrop" @click.self="closeDisable">
      <section class="au-modal au-modal-small" role="dialog" aria-modal="true" aria-label="确认停用账号">
        <header class="au-modal-head">
          <div>
            <div class="au-modal-eyebrow">DISABLE ACCOUNT</div>
            <h3>确认停用这个账号？</h3>
          </div>
          <button type="button" class="au-modal-close" aria-label="关闭" :disabled="disableBusy" @click="closeDisable">×</button>
        </header>
        <p class="au-modal-lead">
          将停用{{ roleLabelOf[disableTarget.role] }}账号「{{ disableTarget.displayName }}」（{{ disableTarget.email }}）。
          停用后该账号无法登录淘宝宝，现有登录会话立即失效；数据不会被删除，后续可再次启用。
        </p>
        <div v-if="disableTarget.role === 'merchant'" class="au-modal-note">
          这个商家名下有 {{ disableTarget.productCount }} 件商品（{{ disableTarget.activeProductCount }} 件在售）。停用账号不会自动下架商品；如需停止售卖，请随后到商品管理中下架。
        </div>
        <div v-if="disableError" class="inline-error au-modal-error">{{ disableError }}</div>
        <footer class="au-modal-foot">
          <button type="button" class="btn" :disabled="disableBusy" @click="closeDisable">取消</button>
          <button type="button" class="btn btn-danger" :disabled="disableBusy" @click="confirmDisable">
            {{ disableBusy ? '正在停用…' : '确认停用' }}
          </button>
        </footer>
      </section>
    </div>
  </div>
</template>

<style scoped>
.accounts-page {
  --au-border: #e9e1d8;
  --au-muted: #8b8076;
  --au-ink: #2d221b;
}

.au-head {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 28px;
}

.au-head h2 {
  margin: 6px 0 0;
  font-size: clamp(24px, 2.4vw, 32px);
  font-weight: 750;
  line-height: 1.15;
  letter-spacing: -0.04em;
}

.au-head p {
  max-width: 760px;
  margin-top: 8px;
  color: var(--au-muted);
  font-size: 12.5px;
  line-height: 1.75;
}

.au-error {
  display: flex;
  justify-content: space-between;
  gap: 16px;
}

.au-text-btn {
  border: 0;
  background: transparent;
  color: inherit;
  font-size: 12px;
  font-weight: 650;
  text-decoration: underline;
}

.au-filter-card {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 14px 18px;
  border-color: var(--au-border);
}

.au-role-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 3px;
  padding: 3px;
  border-radius: 12px;
  background: #f7f2ec;
}

.au-role-tab {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  border: 0;
  border-radius: 9px;
  background: transparent;
  color: #7b6b5e;
  font-size: 12px;
  white-space: nowrap;
  transition: background 0.2s, color 0.2s, box-shadow 0.2s;
}

.au-role-tab strong {
  min-width: 17px;
  padding: 0 5px;
  border-radius: 99px;
  background: #eee5da;
  color: #8a7666;
  font-size: 10px;
  font-weight: 700;
  line-height: 17px;
  text-align: center;
}

.au-role-tab.is-active {
  background: #fff;
  color: var(--au-ink);
  box-shadow: 0 1px 5px rgba(78, 49, 24, 0.1);
  font-weight: 650;
}

.au-role-tab.is-active strong {
  background: #ffe7d4;
  color: #a44712;
}

.au-toolbar {
  display: flex;
  flex: 1;
  align-items: center;
  justify-content: flex-end;
  gap: 9px;
  min-width: 270px;
}

.au-search {
  position: relative;
  flex: 1;
  max-width: 280px;
}

.au-search svg {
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

.au-search input {
  width: 100%;
  height: 38px;
  padding: 0 12px 0 35px;
  border: 1px solid #e4d8cc;
  border-radius: 10px;
  background: #fffdfa;
  color: var(--au-ink);
  font-size: 12px;
  outline: none;
}

.au-search input:focus {
  border-color: #ffae7a;
  box-shadow: 0 0 0 3px rgba(255, 80, 0, 0.08);
}

.au-status-select {
  width: 103px;
  height: 38px;
  padding: 0 8px;
  border-radius: 10px;
  font-size: 12px;
}

.au-clear-filter {
  border: 0;
  background: transparent;
  color: #b06934;
  font-size: 11.5px;
  text-decoration: underline;
  white-space: nowrap;
}

.au-loading {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 28px;
  color: var(--au-muted);
  font-size: 12px;
}

.au-empty {
  display: flex;
  align-items: center;
  flex-direction: column;
  gap: 7px;
  padding: 52px 20px;
  border-color: var(--au-border);
  color: var(--au-muted);
  text-align: center;
  font-size: 12px;
}

.au-empty strong {
  color: var(--au-ink);
  font-size: 15px;
}

.au-empty p {
  margin-bottom: 8px;
}

.au-table-card {
  border-color: var(--au-border);
  overflow: hidden;
  box-shadow: 0 24px 70px -58px rgba(72, 43, 20, 0.5);
}

.au-list-meta {
  display: flex;
  justify-content: space-between;
  gap: 15px;
  padding: 15px 20px;
  border-bottom: 1px solid var(--au-border);
  color: var(--au-muted);
  font-size: 11px;
}

.au-table th:first-child,
.au-table td:first-child {
  padding-left: 20px;
}

.au-table th:last-child,
.au-table td:last-child {
  padding-right: 20px;
}

.au-table tbody tr.is-disabled td {
  background: #fcf9f5;
  color: #a99d91;
}

.au-user-cell {
  display: flex;
  align-items: center;
  gap: 11px;
  min-width: 220px;
}

.au-avatar {
  display: grid;
  flex: 0 0 auto;
  place-items: center;
  width: 38px;
  height: 38px;
  border-radius: 12px;
  background: #f1e9e0;
  color: #755b47;
  font-size: 15px;
  font-weight: 700;
}

.au-avatar.role-merchant {
  background: #ffefe0;
  color: #a24d16;
}

.au-avatar.role-admin {
  background: #2d231e;
  color: #ffb585;
}

.au-user-copy {
  display: flex;
  min-width: 0;
  flex-direction: column;
  line-height: 1.5;
}

.au-user-copy strong {
  color: #302218;
  font-size: 12.5px;
  font-weight: 700;
}

.au-user-copy em {
  margin-left: 6px;
  padding: 1px 6px;
  border-radius: 99px;
  background: #fff0e5;
  color: #b54f17;
  font-size: 9.5px;
  font-style: normal;
  font-weight: 650;
}

.au-user-copy small {
  color: #897d72;
  font-size: 10.5px;
  overflow-wrap: anywhere;
}

.au-user-copy .au-user-id {
  color: #b1a69b;
  font-family: var(--font-mono);
  font-size: 9.5px;
}

.au-role-badge {
  display: inline-flex;
  padding: 4px 9px;
  border-radius: 99px;
  background: #f4ede6;
  color: #6e5a49;
  font-size: 10.5px;
  font-weight: 650;
  white-space: nowrap;
}

.au-role-badge.role-merchant {
  background: #fff0e0;
  color: #9c4e19;
}

.au-role-badge.role-admin {
  background: #2e241e;
  color: #ffbb8f;
}

.au-status-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: #695b4f;
  font-size: 11.5px;
  white-space: nowrap;
}

.au-status-pill i {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #aaa096;
}

.au-status-pill.is-on i {
  background: #2c986a;
  box-shadow: 0 0 0 3px rgba(44, 152, 106, 0.12);
}

.au-status-pill.is-off {
  color: #b04740;
}

.au-status-pill.is-off i {
  background: #cf5148;
}

.au-description {
  min-width: 150px;
  color: #786a5f;
  font-size: 11.5px;
}

.au-created {
  color: #9d9084;
  font-size: 10.5px;
  white-space: nowrap;
}

.au-actions-head {
  text-align: right !important;
}

.au-actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: 3px;
  min-width: 154px;
}

.au-action {
  padding: 5px 7px;
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: #80634e;
  font-size: 11px;
  white-space: nowrap;
  transition: background 0.2s, color 0.2s;
}

.au-action:hover {
  background: #f8eee4;
  color: #b54c15;
}

.au-action.is-danger:hover {
  background: #fff0ed;
  color: #c3493e;
}

.au-action.is-enable {
  color: #2c825e;
  font-weight: 650;
}

.au-action:disabled {
  opacity: 0.5;
}

.au-modal-backdrop {
  position: fixed;
  inset: 0;
  z-index: 100;
  display: grid;
  place-items: center;
  padding: 24px;
  background: rgba(31, 22, 15, 0.46);
  backdrop-filter: blur(4px);
}

.au-modal {
  width: min(100%, 640px);
  max-height: calc(100vh - 48px);
  padding: 28px 30px 24px;
  overflow-y: auto;
  border: 1px solid #efe2d5;
  border-radius: 22px;
  background: #fffdf9;
  box-shadow: 0 30px 100px -30px rgba(27, 16, 7, 0.6);
  color: #2c211a;
}

.au-modal-small {
  width: min(100%, 510px);
}

.au-modal-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 20px;
}

.au-modal-eyebrow {
  color: #ca5420;
  font-family: var(--font-mono);
  font-size: 9.5px;
  font-weight: 700;
  letter-spacing: 0.14em;
}

.au-modal-head h3 {
  margin: 5px 0 0;
  font-size: 22px;
  font-weight: 750;
  letter-spacing: -0.03em;
  line-height: 1.2;
}

.au-modal-close {
  display: grid;
  flex: 0 0 auto;
  place-items: center;
  width: 30px;
  height: 30px;
  padding: 0 0 3px;
  border: 1px solid #eaded3;
  border-radius: 50%;
  background: #fff;
  color: #8e7f72;
  font-size: 20px;
  line-height: 1;
}

.au-modal-lead {
  margin: 12px 0 17px;
  color: #85776b;
  font-size: 12px;
  line-height: 1.75;
}

.au-modal-error {
  margin-bottom: 14px;
}

.au-role-picker {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 9px;
  margin-bottom: 18px;
}

.au-role-option {
  position: relative;
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 12px 10px;
  border: 1px solid #e7dcd1;
  border-radius: 12px;
  background: #fffdfa;
  cursor: pointer;
  transition: border-color 0.2s, background 0.2s, box-shadow 0.2s;
}

.au-role-option input {
  position: absolute;
  width: 1px;
  height: 1px;
  opacity: 0;
  pointer-events: none;
}

.au-role-radio {
  display: block;
  flex: 0 0 auto;
  width: 15px;
  height: 15px;
  margin-top: 2px;
  border: 1px solid #cdbeb0;
  border-radius: 50%;
  background: #fff;
}

.au-role-option.is-selected {
  border-color: #ff9b63;
  background: #fff4eb;
  box-shadow: 0 0 0 2px rgba(255, 80, 0, 0.07);
}

.au-role-option.is-selected .au-role-radio {
  border: 4px solid #f7621e;
}

.au-role-option-copy {
  display: flex;
  flex-direction: column;
  line-height: 1.5;
}

.au-role-option-copy strong {
  color: #38281d;
  font-size: 12px;
}

.au-role-option-copy small {
  margin-top: 2px;
  color: #9b8d80;
  font-size: 10px;
  line-height: 1.55;
}

.au-form-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 13px;
}

.au-form-full {
  grid-column: 1 / -1;
}

.au-field-gap {
  display: block;
  margin-top: 13px;
}

.au-form-grid .field-hint {
  display: block;
  margin-top: 5px;
  color: #a3968a;
  font-size: 10.5px;
  line-height: 1.55;
}

.au-modal .input {
  width: 100%;
  height: 40px;
  border-color: #e3d8cd;
  border-radius: 10px;
  background: #fff;
  font-size: 12.5px;
}

.au-modal .input:focus {
  border-color: #ffa66e;
  box-shadow: 0 0 0 3px rgba(255, 80, 0, 0.08);
}

.au-modal-note {
  padding: 11px 13px;
  border: 1px solid #f0d7c0;
  border-radius: 10px;
  background: #fff7ee;
  color: #876043;
  font-size: 11.5px;
  line-height: 1.7;
}

.au-modal-foot {
  display: flex;
  justify-content: flex-end;
  gap: 9px;
  margin-top: 22px;
}

@media (max-width: 1040px) {
  .au-filter-card {
    align-items: flex-start;
    flex-direction: column;
  }

  .au-toolbar {
    width: 100%;
    justify-content: flex-start;
    min-width: 0;
  }

  .au-search {
    max-width: none;
  }
}

@media (max-width: 720px) {
  .au-head {
    align-items: flex-start;
    flex-direction: column;
    gap: 14px;
  }

  .au-role-picker {
    grid-template-columns: 1fr;
  }

  .au-form-grid {
    grid-template-columns: 1fr;
  }

  .au-modal {
    padding: 22px 18px 18px;
  }

  .au-toolbar {
    flex-wrap: wrap;
  }
}
</style>
