<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { Role } from '../types';
import { authStore, logout } from '../lib/auth';
import { toast } from '../lib/toast';
import AdminIcon from '../components/AdminIcon.vue';
import { SITE_ORIGINS } from '../lib/siteConfig';

const route = useRoute();
const router = useRouter();
const sidebarOpen = ref(false);
const signingOut = ref(false);

const session = computed(() => authStore.contexts.admin.session);
const user = computed(() => session.value?.user || null);
const role = computed<Role>(() => (user.value?.role as Role) || 'reader');
const scopeLabel = computed(() => user.value?.organizationName || user.value?.siteName || '平台全局');
const pageTitle = computed(() => (route.meta.title as string) || '工作台');

interface NavItem {
  to: string;
  label: string;
  icon: string;
  roles: Role[];
  exact?: boolean;
  hint?: string;
}

const navSections: { title: string; items: NavItem[] }[] = [
  {
    title: '总览',
    items: [{ to: '/admin', label: '工作台', icon: 'dashboard', roles: ['admin', 'advertiser', 'publisher'], exact: true }],
  },
  {
    title: '投放',
    items: [
      { to: '/admin/lab', label: '投放实验室', icon: 'lab', roles: ['admin'], hint: '核心' },
      { to: '/admin/campaigns', label: '计划与素材', icon: 'campaigns', roles: ['admin', 'advertiser'] },
      { to: '/admin/reviews', label: '审核队列', icon: 'reviews', roles: ['admin'] },
    ],
  },
  {
    title: '运营',
    items: [
      { to: '/admin/sites', label: '会员与广告位', icon: 'sites', roles: ['admin', 'publisher'] },
      { to: '/admin/interest', label: '用户兴趣档案', icon: 'lab', roles: ['admin'] },
      { to: '/admin/reports', label: '数据报表', icon: 'reports', roles: ['admin', 'advertiser', 'publisher'] },
      { to: '/admin/decisions', label: '决策记录', icon: 'decisions', roles: ['admin'] },
    ],
  },
];

const sections = computed(() =>
  navSections
    .map((section) => ({
      ...section,
      items: section.items.filter((item) => item.roles.includes(role.value)),
    }))
    .filter((section) => section.items.length > 0),
);

const initial = computed(() => (user.value?.displayName || '知').slice(0, 1));
const contentSites = [
  { id: 'taobaobao', name: '淘宝宝', path: `${SITE_ORIGINS.taobaobao}/` },
  { id: 'weibobo', name: '微博博', path: `${SITE_ORIGINS.weibobo}/` },
  { id: 'bilili', name: 'bilili', path: `${SITE_ORIGINS.bilili}/` },
];

watch(
  () => route.fullPath,
  () => {
    sidebarOpen.value = false;
  },
);

async function signOut(): Promise<void> {
  if (signingOut.value) return;
  signingOut.value = true;
  try {
    await logout('admin');
    await router.push('/admin/login');
    toast('已退出联盟控制台', 'info');
  } finally {
    signingOut.value = false;
  }
}
</script>

<template>
  <div class="theme-admin admin-shell">
    <div
      v-if="sidebarOpen"
      class="sidebar-scrim"
      aria-hidden="true"
      @click="sidebarOpen = false"
    />
    <aside class="admin-sidebar" :class="{ 'is-open': sidebarOpen }">
      <div class="sidebar-brand-row">
        <RouterLink to="/admin" class="sidebar-brand">
          <span class="sidebar-mark">知</span>
          <span>
            <strong>知投</strong>
            <small>联盟控制台</small>
          </span>
        </RouterLink>
        <button type="button" class="sidebar-close" aria-label="关闭菜单" @click="sidebarOpen = false">
          <AdminIcon name="close" :size="18" />
        </button>
      </div>

      <div class="sidebar-role-card">
        <span class="role-label">{{ user?.roleLabel }}</span>
        <strong>{{ scopeLabel }}</strong>
        <small>当前身份 · 数据范围由服务端限制</small>
      </div>

      <nav class="sidebar-nav" aria-label="管理后台导航">
        <div v-for="section in sections" :key="section.title" class="nav-section">
          <div class="nav-section-title">{{ section.title }}</div>
          <RouterLink
            v-for="item in section.items"
            :key="item.to"
            :to="item.to"
            class="nav-item"
            :exact-active-class="item.exact ? 'is-active' : undefined"
            :active-class="item.exact ? undefined : 'is-active'"
          >
            <AdminIcon :name="item.icon" :size="17" />
            <span class="nav-label">{{ item.label }}</span>
            <span v-if="item.hint" class="nav-hint">{{ item.hint }}</span>
          </RouterLink>
        </div>
      </nav>

      <div class="sidebar-bottom">
        <div class="sidebar-sites">
          <span class="sites-title">会员站入口</span>
          <div class="site-links">
            <a
              v-for="site in contentSites"
              :key="site.id"
              :href="site.path"
              target="_blank"
              rel="noopener"
              class="site-link"
            >
              {{ site.name }}
              <span aria-hidden="true">↗</span>
            </a>
          </div>
        </div>
        <div class="sidebar-note">
          <span class="note-dot" />
          课程版 · 账本全部在本地 SQLite
        </div>
      </div>
    </aside>

    <div class="admin-main">
      <header class="admin-topbar">
        <div class="topbar-left">
          <button
            type="button"
            class="topbar-menu"
            aria-label="打开导航菜单"
            @click="sidebarOpen = true"
          >
            <AdminIcon name="menu" :size="20" />
          </button>
          <div class="topbar-breadcrumb">
            <span class="crumb-root">联盟控制台</span>
            <span class="crumb-sep">/</span>
            <span class="crumb-current">{{ pageTitle }}</span>
          </div>
        </div>
        <div class="topbar-right">
          <div class="topbar-user">
            <span class="topbar-avatar">{{ initial }}</span>
            <span class="topbar-user-copy">
              <strong>{{ user?.displayName }}</strong>
              <small>{{ user?.roleLabel }} · {{ scopeLabel }}</small>
            </span>
          </div>
          <button type="button" class="topbar-logout" :disabled="signingOut" @click="signOut">
            <AdminIcon name="logout" :size="16" />
            <span>{{ signingOut ? '退出中' : '退出' }}</span>
          </button>
        </div>
      </header>
      <main class="admin-content">
        <RouterView :key="route.path" />
      </main>
    </div>
  </div>
</template>

<style scoped>
.admin-shell {
  display: grid;
  grid-template-columns: 258px minmax(0, 1fr);
  min-height: 100vh;
  background: var(--bg);
  color: var(--ink);
}

.admin-sidebar {
  position: sticky;
  top: 0;
  z-index: 55;
  display: flex;
  flex-direction: column;
  height: 100vh;
  padding: 22px 14px 16px;
  overflow-y: auto;
  background:
    radial-gradient(circle at 10% 0%, rgba(76, 101, 255, 0.28), transparent 32%),
    #0e1730;
  color: #edf1ff;
  scrollbar-width: thin;
  scrollbar-color: rgba(255, 255, 255, 0.16) transparent;
}

.sidebar-brand-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 3px 7px 21px;
}

.sidebar-brand {
  display: inline-flex;
  align-items: center;
  gap: 11px;
  color: #f5f8ff;
}

.sidebar-mark {
  display: grid;
  place-items: center;
  width: 38px;
  height: 38px;
  border-radius: 11px;
  background: linear-gradient(135deg, #6f88ff, #3f57e8);
  color: #fff;
  font-size: 19px;
  font-weight: 800;
  box-shadow: 0 12px 25px -13px rgba(111, 136, 255, 0.9);
}

.sidebar-brand strong {
  display: block;
  font-size: 20px;
  font-weight: 750;
  line-height: 1.15;
  letter-spacing: 0.06em;
}

.sidebar-brand small {
  display: block;
  margin-top: 3px;
  color: rgba(230, 237, 255, 0.5);
  font-size: 10px;
  letter-spacing: 0.1em;
}

.sidebar-close {
  display: none;
  place-items: center;
  width: 32px;
  height: 32px;
  border: 1px solid rgba(255, 255, 255, 0.14);
  border-radius: 9px;
  background: transparent;
  color: #dce5ff;
}

.sidebar-role-card {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin: 0 6px 22px;
  padding: 13px 13px 12px;
  border: 1px solid rgba(170, 190, 255, 0.15);
  border-radius: 12px;
  background: rgba(255, 255, 255, 0.045);
}

.role-label {
  width: fit-content;
  padding: 2px 7px;
  border-radius: 5px;
  background: rgba(111, 136, 255, 0.22);
  color: #b9c6ff;
  font-size: 9px;
  font-weight: 650;
  letter-spacing: 0.04em;
}

.sidebar-role-card strong {
  margin-top: 2px;
  overflow: hidden;
  font-size: 12.5px;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.sidebar-role-card small {
  color: rgba(225, 234, 255, 0.42);
  font-size: 9.5px;
}

.sidebar-nav {
  flex: 1;
  display: grid;
  align-content: start;
  gap: 22px;
}

.nav-section-title {
  padding: 0 13px 8px;
  color: rgba(219, 229, 255, 0.37);
  font-family: var(--font-mono);
  font-size: 9px;
  font-weight: 500;
  letter-spacing: 0.14em;
}

.nav-item {
  display: flex;
  align-items: center;
  gap: 11px;
  min-height: 43px;
  margin-bottom: 3px;
  padding: 0 13px;
  border-radius: 10px;
  color: rgba(225, 234, 255, 0.67);
  font-size: 13px;
  font-weight: 500;
  transition: background 0.2s, color 0.2s;
}

.nav-item:hover {
  background: rgba(255, 255, 255, 0.055);
  color: #f6f8ff;
}

.nav-item.is-active {
  background: linear-gradient(100deg, rgba(111, 136, 255, 0.27), rgba(111, 136, 255, 0.08));
  color: #fff;
  font-weight: 600;
  box-shadow: inset 2px 0 0 #8096ff;
}

.nav-label {
  flex: 1;
}

.nav-hint {
  padding: 2px 6px;
  border-radius: 5px;
  background: rgba(111, 136, 255, 0.17);
  color: #a9b9ff;
  font-size: 9px;
  font-weight: 600;
}

.sidebar-bottom {
  margin-top: 25px;
  padding: 18px 6px 2px;
  border-top: 1px solid rgba(178, 196, 255, 0.13);
}

.sidebar-sites {
  padding: 0 7px;
}

.sites-title {
  color: rgba(225, 234, 255, 0.35);
  font-family: var(--font-mono);
  font-size: 9px;
  letter-spacing: 0.1em;
}

.site-links {
  display: flex;
  flex-wrap: wrap;
  gap: 9px 15px;
  margin-top: 9px;
}

.site-link {
  color: #c7d4ff;
  font-size: 11.5px;
}

.site-link:hover {
  color: #fff;
}

.site-link span {
  font-size: 10px;
  opacity: 0.6;
}

.sidebar-note {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 24px;
  color: rgba(219, 229, 255, 0.3);
  font-size: 9.5px;
}

.note-dot {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: #5ed3c6;
}

.admin-main {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.admin-topbar {
  position: sticky;
  top: 0;
  z-index: 40;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 20px;
  min-height: 66px;
  padding: 0 31px;
  border-bottom: 1px solid var(--line);
  background: rgba(255, 255, 255, 0.88);
  backdrop-filter: blur(16px);
}

.topbar-left {
  display: flex;
  align-items: center;
  gap: 13px;
  min-width: 0;
}

.topbar-menu {
  display: none;
  place-items: center;
  width: 38px;
  height: 38px;
  border: 1px solid var(--line);
  border-radius: 10px;
  background: var(--surface);
  color: var(--ink-soft);
}

.topbar-breadcrumb {
  display: flex;
  align-items: center;
  gap: 9px;
  overflow: hidden;
  color: var(--muted);
  font-size: 12px;
  white-space: nowrap;
}

.crumb-sep {
  color: var(--line-strong);
}

.crumb-current {
  color: var(--ink);
  font-weight: 600;
}

.topbar-right {
  display: flex;
  align-items: center;
  gap: 16px;
  flex: 0 0 auto;
}

.topbar-user {
  display: flex;
  align-items: center;
  gap: 9px;
}

.topbar-avatar {
  display: grid;
  place-items: center;
  width: 33px;
  height: 33px;
  border-radius: 10px;
  background: var(--accent-soft);
  color: var(--accent);
  font-size: 15px;
  font-weight: 700;
}

.topbar-user-copy {
  display: flex;
  flex-direction: column;
  line-height: 1.3;
}

.topbar-user-copy strong {
  color: var(--ink);
  font-size: 12px;
  font-weight: 650;
}

.topbar-user-copy small {
  color: var(--muted);
  font-size: 10px;
}

.topbar-logout {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 34px;
  padding: 0 12px;
  border: 1px solid var(--line);
  border-radius: 9px;
  background: transparent;
  color: var(--muted);
  font-size: 11.5px;
  transition: border-color 0.2s, color 0.2s;
}

.topbar-logout:hover {
  border-color: var(--accent);
  color: var(--accent);
}

.topbar-logout:disabled {
  opacity: 0.5;
}

.admin-content {
  flex: 1;
  padding: 29px 31px 50px;
}

.sidebar-scrim {
  display: none;
}

@media (max-width: 1020px) {
  .admin-shell {
    grid-template-columns: 1fr;
  }

  .admin-sidebar {
    position: fixed;
    top: 0;
    bottom: 0;
    left: 0;
    width: 270px;
    transform: translateX(-100%);
    transition: transform 0.28s var(--ease);
    box-shadow: 30px 0 70px rgba(0, 0, 0, 0.35);
  }

  .admin-sidebar.is-open {
    transform: translateX(0);
  }

  .sidebar-close {
    display: grid;
  }

  .sidebar-scrim {
    position: fixed;
    inset: 0;
    z-index: 50;
    display: block;
    background: rgba(7, 12, 25, 0.55);
    backdrop-filter: blur(4px);
  }

  .topbar-menu {
    display: grid;
  }

  .admin-content {
    padding: 22px 20px 42px;
  }

  .admin-topbar {
    padding: 0 20px;
  }
}

@media (max-width: 700px) {
  .topbar-user-copy {
    display: none;
  }

  .topbar-logout span {
    display: none;
  }

  .topbar-logout {
    padding: 0 10px;
  }

  .admin-content {
    padding: 18px 14px 36px;
  }

  .admin-topbar {
    min-height: 58px;
    padding: 0 14px;
  }
}

@media (max-width: 500px) {
  .crumb-root,
  .crumb-sep {
    display: none;
  }
}
</style>
