<script setup lang="ts">
import { computed, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { authStore, logout } from '../../lib/auth';
import { toast } from '../../lib/toast';

const route = useRoute();
const router = useRouter();
const loggingOut = ref(false);

const user = computed(() => authStore.contexts.taobaobao.session?.user || null);
const isAdmin = computed(() => user.value?.role === 'admin');
const pageTitle = computed(() => String(route.meta.adminTitle || '商城管理后台'));

const navItems = [
  { to: '/admin/overview', label: '管理概览', mark: '览', hint: '账号与商品概况' },
  { to: '/admin/users', label: '账号管理', mark: '号', hint: '用户 · 商家 · 管理员' },
  { to: '/admin/products', label: '商品管理', mark: '品', hint: '平台商品治理' },
  { to: '/admin/logs', label: '管理日志', mark: '志', hint: '管理员操作审计' },
];

function isActive(path: string): boolean {
  return route.path === path || route.path.startsWith(`${path}/`);
}

async function leaveAdmin(query: Record<string, string> = {}): Promise<void> {
  if (loggingOut.value) return;
  loggingOut.value = true;
  try {
    await logout('taobaobao');
    await router.replace({ path: '/login', query });
  } finally {
    loggingOut.value = false;
  }
}

async function switchToAdmin(): Promise<void> {
  toast('已退出当前账号，请使用电商管理员账号登录', 'info');
  await leaveAdmin({ redirect: route.fullPath });
}
</script>

<template>
  <div class="taobao-admin theme-taobaobao">
    <template v-if="isAdmin">
      <aside class="adm-side">
        <RouterLink to="/admin/overview" class="adm-brand">
          <span class="adm-brand-mark">淘</span>
          <span class="adm-brand-copy">
            <strong>淘宝宝</strong>
            <small>电商管理后台</small>
          </span>
        </RouterLink>

        <div class="adm-side-label">商城治理</div>
        <nav class="adm-nav" aria-label="电商管理后台导航">
          <RouterLink
            v-for="item in navItems"
            :key="item.to"
            :to="item.to"
            class="adm-nav-item"
            :class="{ 'is-active': isActive(item.to) }"
          >
            <span class="adm-nav-mark" aria-hidden="true">{{ item.mark }}</span>
            <span class="adm-nav-copy">
              <strong>{{ item.label }}</strong>
              <small>{{ item.hint }}</small>
            </span>
          </RouterLink>
        </nav>

        <div class="adm-side-note">
          <span class="adm-side-note-mark">本地</span>
          <p>三类账号只在淘宝宝本地生效；电商管理员不参与广告平台角色与跨站广告身份绑定。</p>
        </div>

        <div class="adm-side-foot">
          <div class="adm-account">
            <span class="adm-account-avatar">{{ (user?.displayName || '管').slice(0, 1) }}</span>
            <span class="adm-account-copy">
              <strong>{{ user?.displayName }}</strong>
              <small>{{ user?.email }}</small>
            </span>
          </div>
          <button type="button" class="adm-logout" :disabled="loggingOut" @click="leaveAdmin()">
            {{ loggingOut ? '正在退出…' : '退出账号' }}
          </button>
        </div>
      </aside>

      <div class="adm-main">
        <header class="adm-topbar">
          <div>
            <div class="adm-topbar-eyebrow">TAOBAOBAO · COMMERCE ADMIN</div>
            <h1>{{ pageTitle }}</h1>
          </div>
          <div class="adm-topbar-actions">
            <span class="adm-role-chip"><i />电商管理员</span>
            <RouterLink to="/" class="btn btn-sm">返回商城前台 ↗</RouterLink>
          </div>
        </header>

        <main class="adm-content">
          <RouterView />
        </main>

        <footer class="adm-foot">
          <span>淘宝宝 · 电商管理后台</span>
          <span>账号与商品数据来自本机 SQLite，广告数据由知投平台独立管理</span>
        </footer>
      </div>
    </template>

    <section v-else class="adm-gate-wrap">
      <div class="adm-gate">
        <div class="adm-gate-brand">
          <span class="adm-brand-mark">淘</span>
          <span>
            <strong>淘宝宝 · 电商管理后台</strong>
            <small>ADMIN CONSOLE</small>
          </span>
        </div>
        <div class="adm-gate-eyebrow">需要电商管理员账号</div>
        <h1>这里是商城的管理后台</h1>
        <p class="adm-gate-lead">
          电商管理员可以维护淘宝宝本地账号、启停账号并治理平台商品。用户、电商商家和电商管理员是三类互相独立的本地账号。
        </p>
        <div class="adm-gate-account">
          <span class="adm-gate-role">演示电商管理员</span>
          <strong>admin@taobaobao.test</strong>
          <span>密码 admin123</span>
        </div>
        <div class="adm-gate-actions">
          <button type="button" class="btn btn-primary btn-lg" :disabled="loggingOut" @click="switchToAdmin">
            {{ loggingOut ? '正在切换…' : '切换到管理员账号' }}
          </button>
          <RouterLink to="/" class="btn btn-lg">返回商城前台</RouterLink>
        </div>
        <p v-if="user" class="adm-gate-note">
          当前登录的是 {{ user.displayName }}（{{ user.roleLabel }}），没有电商管理后台权限。请切换为电商管理员账号。
        </p>
        <div class="adm-gate-roles" aria-label="淘宝宝三类账号">
          <span><i>01</i>用户 · 浏览与购买兴趣</span>
          <span><i>02</i>电商商家 · 商品与推广</span>
          <span><i>03</i>电商管理员 · 账号与治理</span>
        </div>
      </div>
    </section>
  </div>
</template>

<style scoped>
.taobao-admin {
  --adm-orange: #ff5000;
  --adm-orange-deep: #e74600;
  --adm-orange-soft: #fff0e5;
  --adm-side: #201a17;
  --adm-side-soft: #2b231e;
  --adm-paper: #f5f2ee;
  --adm-card: #ffffff;
  --adm-ink: #241b16;
  --adm-muted: #82786f;
  --adm-line: #e9e2da;
  --success: #23835c;
  --warning: #b46a14;
  --danger: #c63c32;
  display: flex;
  min-height: 100vh;
  background:
    radial-gradient(circle at 90% -10%, rgba(255, 80, 0, 0.07), transparent 30%),
    var(--adm-paper);
  color: var(--adm-ink);
}

.adm-side {
  position: sticky;
  top: 0;
  display: flex;
  flex: 0 0 258px;
  flex-direction: column;
  width: 258px;
  height: 100vh;
  padding: 28px 18px 20px;
  overflow-y: auto;
  background:
    radial-gradient(circle at 16% 8%, rgba(255, 104, 36, 0.2), transparent 26%),
    var(--adm-side);
  color: #f9f1e8;
}

.adm-brand {
  display: inline-flex;
  align-items: center;
  gap: 12px;
  width: fit-content;
  margin: 0 8px 38px;
}

.adm-brand-mark {
  display: grid;
  flex: 0 0 auto;
  place-items: center;
  width: 42px;
  height: 42px;
  border-radius: 13px;
  background: var(--adm-orange);
  color: #fff;
  font-family: var(--font-serif);
  font-size: 23px;
  font-weight: 800;
  box-shadow: 0 10px 24px -12px rgba(255, 80, 0, 0.8);
}

.adm-brand-copy {
  display: flex;
  flex-direction: column;
  line-height: 1.25;
}

.adm-brand-copy strong {
  font-size: 20px;
  letter-spacing: 0.04em;
}

.adm-brand-copy small {
  margin-top: 2px;
  color: rgba(249, 241, 232, 0.48);
  font-size: 11px;
  letter-spacing: 0.08em;
}

.adm-side-label {
  margin: 0 12px 10px;
  color: rgba(249, 241, 232, 0.38);
  font-size: 10px;
  font-weight: 650;
  letter-spacing: 0.18em;
}

.adm-nav {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.adm-nav-item {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 11px 12px;
  border: 1px solid transparent;
  border-radius: 13px;
  color: rgba(249, 241, 232, 0.7);
  transition: background 0.2s, color 0.2s, border-color 0.2s;
}

.adm-nav-item:hover {
  background: rgba(255, 255, 255, 0.05);
  color: #fff;
}

.adm-nav-item.is-active {
  border-color: rgba(255, 145, 90, 0.2);
  background: linear-gradient(110deg, rgba(255, 80, 0, 0.22), rgba(255, 80, 0, 0.06));
  color: #fff;
}

.adm-nav-mark {
  display: grid;
  flex: 0 0 auto;
  place-items: center;
  width: 33px;
  height: 33px;
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.07);
  font-family: var(--font-serif);
  font-size: 16px;
  font-weight: 700;
}

.adm-nav-item.is-active .adm-nav-mark {
  background: var(--adm-orange);
  color: #fff;
}

.adm-nav-copy {
  display: flex;
  min-width: 0;
  flex-direction: column;
  line-height: 1.3;
}

.adm-nav-copy strong {
  font-size: 13.5px;
  font-weight: 650;
}

.adm-nav-copy small {
  margin-top: 2px;
  color: rgba(249, 241, 232, 0.4);
  font-size: 10.5px;
}

.adm-side-note {
  display: flex;
  gap: 10px;
  margin: 28px 6px 0;
  padding: 14px 13px;
  border: 1px solid rgba(255, 255, 255, 0.07);
  border-radius: 14px;
  background: rgba(255, 255, 255, 0.035);
}

.adm-side-note-mark {
  flex: 0 0 auto;
  height: fit-content;
  padding: 2px 7px;
  border-radius: 999px;
  background: rgba(255, 133, 69, 0.16);
  color: #ffad7d;
  font-size: 10px;
  font-weight: 650;
}

.adm-side-note p {
  color: rgba(249, 241, 232, 0.48);
  font-size: 11px;
  line-height: 1.7;
}

.adm-side-foot {
  margin-top: auto;
  padding: 28px 4px 0;
}

.adm-account {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 8px;
  border-top: 1px solid rgba(255, 255, 255, 0.09);
  padding-top: 18px;
}

.adm-account-avatar {
  display: grid;
  flex: 0 0 auto;
  place-items: center;
  width: 32px;
  height: 32px;
  border-radius: 50%;
  background: #ffb683;
  color: #351b0d;
  font-size: 13px;
  font-weight: 700;
}

.adm-account-copy {
  display: flex;
  min-width: 0;
  flex-direction: column;
  line-height: 1.35;
}

.adm-account-copy strong {
  font-size: 12.5px;
  font-weight: 650;
}

.adm-account-copy small {
  overflow: hidden;
  color: rgba(249, 241, 232, 0.42);
  font-size: 10.5px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.adm-logout {
  width: 100%;
  margin-top: 9px;
  padding: 9px 12px;
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-radius: 10px;
  background: transparent;
  color: rgba(249, 241, 232, 0.7);
  font-size: 12px;
  transition: border-color 0.2s, color 0.2s;
}

.adm-logout:hover {
  border-color: #ff8b55;
  color: #fff;
}

.adm-main {
  display: flex;
  min-width: 0;
  flex: 1;
  flex-direction: column;
  padding: 0 38px;
}

.adm-topbar {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 24px;
  padding: 30px 0 22px;
}

.adm-topbar-eyebrow {
  margin-bottom: 5px;
  color: var(--adm-orange-deep);
  font-family: var(--font-mono);
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.16em;
}

.adm-topbar h1 {
  font-size: clamp(25px, 2.5vw, 33px);
  font-weight: 750;
  line-height: 1.1;
  letter-spacing: -0.035em;
}

.adm-topbar-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: 10px;
}

.adm-role-chip {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 7px 12px;
  border: 1px solid #f1d4be;
  border-radius: 999px;
  background: #fffaf5;
  color: #7b3f1e;
  font-size: 11.5px;
  font-weight: 650;
}

.adm-role-chip i {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--adm-orange);
}

.adm-content {
  flex: 1;
  width: 100%;
  max-width: 1320px;
  margin: 0 auto;
  padding-bottom: 46px;
}

.adm-foot {
  display: flex;
  justify-content: space-between;
  gap: 20px;
  padding: 18px 0 22px;
  border-top: 1px solid var(--adm-line);
  color: #a0958b;
  font-size: 10.5px;
}

.adm-gate-wrap {
  display: grid;
  flex: 1;
  place-items: center;
  min-height: 100vh;
  padding: 36px 22px;
  background:
    radial-gradient(circle at 20% 15%, rgba(255, 80, 0, 0.14), transparent 30%),
    linear-gradient(135deg, #f7f2ec, #f1ece5);
}

.adm-gate {
  width: min(100%, 660px);
  padding: 38px 40px 32px;
  border: 1px solid rgba(57, 37, 22, 0.08);
  border-radius: 28px;
  background: rgba(255, 253, 249, 0.94);
  box-shadow: 0 34px 90px -54px rgba(63, 42, 21, 0.55);
}

.adm-gate-brand {
  display: flex;
  align-items: center;
  gap: 11px;
  margin-bottom: 38px;
}

.adm-gate-brand .adm-brand-mark {
  width: 38px;
  height: 38px;
  border-radius: 12px;
  font-size: 21px;
}

.adm-gate-brand > span:last-child {
  display: flex;
  flex-direction: column;
  line-height: 1.35;
}

.adm-gate-brand strong {
  font-size: 14px;
}

.adm-gate-brand small {
  color: var(--adm-muted);
  font-family: var(--font-mono);
  font-size: 9.5px;
  letter-spacing: 0.14em;
}

.adm-gate-eyebrow {
  color: var(--adm-orange-deep);
  font-family: var(--font-mono);
  font-size: 10.5px;
  font-weight: 700;
  letter-spacing: 0.14em;
}

.adm-gate h1 {
  margin: 8px 0 14px;
  font-size: clamp(30px, 4vw, 44px);
  line-height: 1.14;
  letter-spacing: -0.045em;
}

.adm-gate-lead {
  max-width: 540px;
  color: #70665e;
  font-size: 13px;
  line-height: 1.85;
}

.adm-gate-account {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px 14px;
  margin-top: 22px;
  padding: 14px 16px;
  border: 1px dashed #e3c3a8;
  border-radius: 14px;
  background: #fff8f1;
  color: #6c4a33;
  font-size: 12px;
}

.adm-gate-role {
  padding: 3px 9px;
  border-radius: 999px;
  background: #ffe1ca;
  color: #8e451a;
  font-size: 10.5px;
  font-weight: 700;
}

.adm-gate-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  margin-top: 24px;
}

.adm-gate-note {
  margin-top: 15px;
  color: var(--adm-muted);
  font-size: 11.5px;
  line-height: 1.7;
}

.adm-gate-roles {
  display: flex;
  flex-wrap: wrap;
  gap: 9px 16px;
  margin-top: 28px;
  padding-top: 18px;
  border-top: 1px solid var(--adm-line);
  color: #7d7065;
  font-size: 11px;
}

.adm-gate-roles span {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.adm-gate-roles i {
  color: var(--adm-orange-deep);
  font-family: var(--font-mono);
  font-size: 9px;
  font-style: normal;
  font-weight: 700;
}

@media (max-width: 980px) {
  .taobao-admin {
    display: block;
  }

  .adm-side {
    position: static;
    width: 100%;
    height: auto;
    padding: 18px 20px 14px;
  }

  .adm-brand {
    margin: 0 0 18px;
  }

  .adm-side-label,
  .adm-side-note,
  .adm-side-foot {
    display: none;
  }

  .adm-nav {
    flex-direction: row;
    flex-wrap: wrap;
  }

  .adm-nav-item {
    flex: 1 1 160px;
  }

  .adm-main {
    padding: 0 22px;
  }

  .adm-topbar {
    padding-top: 22px;
  }
}

@media (max-width: 640px) {
  .adm-main {
    padding: 0 15px;
  }

  .adm-topbar {
    align-items: flex-start;
    flex-direction: column;
    gap: 14px;
  }

  .adm-topbar-actions {
    justify-content: flex-start;
  }

  .adm-foot {
    flex-direction: column;
    gap: 2px;
  }

  .adm-gate {
    padding: 28px 22px 24px;
    border-radius: 22px;
  }
}
</style>
