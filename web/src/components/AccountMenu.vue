<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import type { ContentSite } from '../lib/format';
import { SITE_CONFIG } from '../lib/siteConfig';
import { authStore, logout } from '../lib/auth';
import { toast } from '../lib/toast';

const props = defineProps<{ site: ContentSite }>();
const emit = defineEmits<{ (event: 'open-preferences'): void }>();

const route = useRoute();
const root = ref<HTMLElement | null>(null);
const open = ref(false);
const busy = ref(false);

const config = computed(() => SITE_CONFIG[props.site]);
const session = computed(() => authStore.contexts[props.site].session);
const user = computed(() => session.value?.user || null);
const initial = computed(() => (user.value?.displayName || '访').slice(0, 1));
const loginLink = computed(() => ({
  path: config.value.loginPath,
  query: { redirect: route.fullPath },
}));

function toggle(): void {
  open.value = !open.value;
}

async function handleLogout(): Promise<void> {
  if (busy.value) return;
  busy.value = true;
  try {
    await logout(props.site);
    open.value = false;
    toast('已退出登录，继续以访客身份浏览', 'info');
  } finally {
    busy.value = false;
  }
}

function openPreferences(): void {
  open.value = false;
  emit('open-preferences');
}

function onDocumentClick(event: MouseEvent): void {
  if (!root.value) return;
  if (!root.value.contains(event.target as Node)) open.value = false;
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') open.value = false;
}

onMounted(() => {
  document.addEventListener('click', onDocumentClick);
  document.addEventListener('keydown', onKeydown);
});

onBeforeUnmount(() => {
  document.removeEventListener('click', onDocumentClick);
  document.removeEventListener('keydown', onKeydown);
});

watch(
  () => route.fullPath,
  () => {
    open.value = false;
  },
);
</script>

<template>
  <div ref="root" class="account-menu">
    <template v-if="user">
      <button
        type="button"
        class="account-trigger"
        :aria-expanded="open"
        aria-haspopup="menu"
        @click="toggle"
      >
        <span class="account-avatar">{{ initial }}</span>
        <span class="account-name">{{ user.displayName }}</span>
        <span class="account-caret" :class="{ 'is-open': open }" aria-hidden="true">⌄</span>
      </button>
      <Transition name="account-pop">
        <div v-if="open" class="account-dropdown" role="menu">
          <div class="account-summary">
            <div class="summary-name">{{ user.displayName }}</div>
            <div class="summary-meta">{{ user.email }} · {{ user.roleLabel }}</div>
            <div v-if="user.organizationName" class="summary-org">{{ user.organizationName }}</div>
            <div v-else-if="user.siteName" class="summary-org">{{ user.siteName }} 站长账号</div>
          </div>
          <div v-if="user.role === 'reader'" class="account-personalization" :class="{ 'is-on': user.personalizationEnabled }">
            <span class="pref-dot" />
            <span>跨站个性化{{ user.personalizationEnabled ? '已开启' : '未开启' }}</span>
          </div>
          <div class="account-divider" />
          <RouterLink
            v-if="user.role === 'admin'"
            to="/admin"
            class="account-item"
            role="menuitem"
            @click="open = false"
          >
            <span>电商管理后台</span>
            <span class="item-arrow">→</span>
          </RouterLink>
          <RouterLink
            v-else-if="user.role === 'merchant'"
            to="/merchant"
            class="account-item"
            role="menuitem"
            @click="open = false"
          >
            <span>商家后台</span>
            <span class="item-arrow">→</span>
          </RouterLink>
          <button v-if="user.role === 'reader'" type="button" class="account-item" role="menuitem" @click="openPreferences">
            <span>跨站个性化设置</span>
            <span class="item-arrow">→</span>
          </button>
          <button type="button" class="account-item" role="menuitem" :disabled="busy" @click="handleLogout">
            <span>{{ busy ? '正在退出…' : '退出登录' }}</span>
          </button>
        </div>
      </Transition>
    </template>
    <RouterLink v-else class="btn btn-sm account-login" :to="loginLink">登录</RouterLink>
  </div>
</template>

<style scoped>
.account-menu {
  position: relative;
  flex: 0 0 auto;
}

.account-trigger {
  display: inline-flex;
  align-items: center;
  gap: 9px;
  min-height: 40px;
  padding: 4px 11px 4px 5px;
  border: 1px solid var(--line, rgba(0, 0, 0, 0.15));
  border-radius: 999px;
  background: color-mix(in srgb, var(--surface) 65%, transparent);
  color: var(--ink);
  transition: border-color 0.2s, background 0.2s;
}

.account-trigger:hover {
  border-color: var(--accent);
  background: var(--surface);
}

.account-avatar {
  display: grid;
  place-items: center;
  width: 30px;
  height: 30px;
  border-radius: 50%;
  background: var(--accent);
  color: var(--button-ink);
  font-family: var(--font-display);
  font-size: 14px;
  font-weight: 700;
  line-height: 1;
}

.account-name {
  max-width: 96px;
  overflow: hidden;
  font-size: 13px;
  font-weight: 650;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.account-caret {
  font-size: 14px;
  line-height: 1;
  opacity: 0.6;
  transition: transform 0.2s;
}

.account-caret.is-open {
  transform: rotate(180deg);
}

.account-dropdown {
  position: absolute;
  top: calc(100% + 10px);
  right: 0;
  z-index: 30;
  width: 264px;
  padding: 8px;
  border: 1px solid var(--line);
  border-radius: 18px;
  background: var(--surface);
  color: var(--ink);
  box-shadow: var(--shadow);
}

.account-summary {
  padding: 12px 12px 10px;
}

.summary-name {
  font-family: var(--font-display);
  font-size: 18px;
  font-weight: 700;
  line-height: 1.25;
}

.summary-meta {
  margin-top: 3px;
  color: var(--muted);
  font-size: 12px;
  overflow-wrap: anywhere;
}

.summary-org {
  margin-top: 4px;
  color: var(--ink-soft);
  font-size: 12px;
}

.account-personalization {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 2px 6px 6px;
  padding: 8px 10px;
  border-radius: 10px;
  background: var(--surface-2);
  color: var(--muted);
  font-size: 12px;
}

.account-personalization.is-on {
  color: var(--accent-2);
}

.pref-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: currentColor;
}

.account-divider {
  height: 1px;
  margin: 4px 6px;
  background: var(--line);
}

.account-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  padding: 10px 12px;
  border: 0;
  border-radius: 10px;
  background: transparent;
  color: var(--ink-soft);
  font-size: 13px;
  text-align: left;
  transition: background 0.2s, color 0.2s;
}

.account-item:hover {
  background: var(--accent-soft);
  color: var(--ink);
}

.account-item:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.item-arrow {
  color: var(--muted);
}

.account-login {
  min-height: 38px;
  padding-inline: 18px;
}

.account-pop-enter-active,
.account-pop-leave-active {
  transition: opacity 0.18s ease, transform 0.18s ease;
}

.account-pop-enter-from,
.account-pop-leave-to {
  opacity: 0;
  transform: translateY(-6px) scale(0.98);
}

@media (max-width: 640px) {
  .account-name {
    display: none;
  }

  .account-trigger {
    padding-right: 8px;
  }
}
</style>
