<script setup lang="ts">
import { computed, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { DEMO_BACKOFFICE, ROLE_LABELS, SITE_ORIGINS } from '../lib/siteConfig';
import { authStore, login, logout } from '../lib/auth';
import { errorMessage } from '../lib/api';
import { toast } from '../lib/toast';

const route = useRoute();
const router = useRouter();
const session = computed(() => authStore.contexts.admin.session);
const user = computed(() => session.value?.user || null);

const email = ref('');
const password = ref('');
const loading = ref(false);
const switching = ref(false);
const error = ref('');

function fillAccount(account: (typeof DEMO_BACKOFFICE)[number]): void {
  email.value = account.email;
  password.value = account.password;
  error.value = '';
}

async function submit(): Promise<void> {
  if (loading.value) return;
  error.value = '';
  if (!email.value.trim() || !password.value) {
    error.value = '请输入邮箱和密码';
    return;
  }
  loading.value = true;
  try {
    await login('admin', email.value.trim(), password.value);
    toast(`已进入联盟控制台，${user.value?.displayName || email.value.trim()}`, 'success');
    const redirect = typeof route.query.redirect === 'string' ? route.query.redirect : '';
    const safe = redirect.startsWith('/admin') && !redirect.startsWith('//') && !redirect.startsWith('/admin/login')
      ? redirect
      : '/admin';
    await router.replace(safe);
  } catch (err) {
    error.value = errorMessage(err);
  } finally {
    loading.value = false;
  }
}

async function switchAccount(): Promise<void> {
  if (switching.value) return;
  switching.value = true;
  try {
    await logout('admin');
    email.value = '';
    password.value = '';
    error.value = '';
  } finally {
    switching.value = false;
  }
}
</script>

<template>
  <div class="theme-admin admin-login">
    <section class="login-visual">
      <div class="visual-grid" aria-hidden="true" />
      <div class="visual-orb orb-a" aria-hidden="true" />
      <div class="visual-orb orb-b" aria-hidden="true" />
      <a :href="`${SITE_ORIGINS.taobaobao}/`" class="visual-brand">
        <span class="brand-mark">知</span>
        <span>
          <strong>知投</strong>
          <small>四站广告生态 · 控制台</small>
        </span>
      </a>

      <div class="visual-copy">
        <div class="visual-eyebrow">ZHITOU ALLIANCE CONSOLE</div>
        <h1>把每一次曝光，<br />放回正确的<span>上下文</span>。</h1>
        <p>审核计划、查看账本、演练推荐逻辑。会员站负责本地账号、内容与商品；知投广告平台负责商品兴趣、广告决策与计费账本。</p>
      </div>

      <div class="visual-panels">
        <div class="visual-panel">
          <span class="panel-index">01</span>
          <strong>投放实验室</strong>
          <small>同一套排序逻辑，只读预览；临时排除某站贡献，立即看到结果变化。</small>
        </div>
        <div class="visual-panel">
          <span class="panel-index">02</span>
          <strong>审核与预算</strong>
          <small>素材与落地页审核，预算预占、有效曝光、点击归因，全程可对账。</small>
        </div>
        <div class="visual-panel">
          <span class="panel-index">03</span>
          <strong>按角色授权</strong>
          <small>淘宝宝电商系统统一创建并推送广告；平台电商会员账号只读查看，广告位提供者只看本站，管理员查看全局。</small>
        </div>
      </div>

      <div class="visual-footer">
        <span><i /> 课程版 · 曝光 + 首次点击双计费模拟账本</span>
        <span><i /> 数据全部本地运行</span>
      </div>
    </section>

    <section class="login-side">
      <div class="login-card">
        <template v-if="user">
          <div class="login-eyebrow">CONSOLE SESSION</div>
          <h2>你好，{{ user.displayName }}</h2>
          <p class="login-lead">{{ user.roleLabel }} · {{ user.email }}</p>
          <div class="logged-role">
            <span>{{ ROLE_LABELS[user.role] }}</span>
            <span v-if="user.organizationName">｜{{ user.organizationName }}</span>
            <span v-if="user.siteName">｜{{ user.siteName }}</span>
          </div>
          <div class="logged-actions">
            <RouterLink to="/admin" class="btn btn-primary btn-lg btn-block">进入联盟控制台</RouterLink>
            <button type="button" class="btn btn-ghost" :disabled="switching" @click="switchAccount">
              {{ switching ? '正在退出…' : '切换账号' }}
            </button>
          </div>
          <p class="login-note">会员站的本地会话与管理后台彼此独立。退出管理后台不会影响你在三个会员站的登录状态。</p>
        </template>

        <template v-else>
          <div class="login-eyebrow">ADMIN &amp; OPERATIONS</div>
          <h2>登录联盟控制台</h2>
          <p class="login-lead">平台管理员、淘宝宝电商会员（只读）与广告位提供者用邮箱登录同一个后台入口，进入后会按账号角色展示不同的导航与数据范围。</p>

          <div v-if="error" class="inline-error login-error">{{ error }}</div>

          <form class="login-form" @submit.prevent="submit">
            <label class="field">
              <span class="field-label">邮箱</span>
              <input
                v-model="email"
                class="input"
                type="email"
                autocomplete="email"
                placeholder="例如 admin@zhitou.test 或 advertiser_finance@zhitou.test"
                :disabled="loading"
              />
            </label>
            <label class="field">
              <span class="field-label">密码</span>
              <input
                v-model="password"
                class="input"
                type="password"
                autocomplete="current-password"
                placeholder="管理员 admin123 · 其他账号 demo123"
                :disabled="loading"
              />
            </label>
            <button type="submit" class="btn btn-primary btn-lg btn-block" :disabled="loading">
              <span v-if="loading" class="spinner" />
              {{ loading ? '正在验证…' : '进入控制台' }}
            </button>
          </form>

          <div class="demo-box">
            <div class="demo-head">
              <span>演示账号 · 点击带入</span>
              <small>不同角色，不同视图</small>
            </div>
            <div class="demo-grid">
              <button
                v-for="account in DEMO_BACKOFFICE"
                :key="account.email"
                type="button"
                class="demo-account"
                @click="fillAccount(account)"
              >
                <span class="demo-role" :class="`role-${account.role}`">{{ ROLE_LABELS[account.role] }}</span>
                <strong>{{ account.label }}</strong>
                <small>{{ account.note }}</small>
                <span class="demo-username">{{ account.email }} · {{ account.password }}</span>
              </button>
            </div>
            <p class="demo-tip">读者邮箱（xiaolin@zhitou.test 等）请从会员站登录；商家操作员请从淘宝宝商家后台登录。管理后台不接受读者或商家角色。</p>
          </div>

          <div class="login-links">
            <a :href="`${SITE_ORIGINS.taobaobao}/`">← 返回淘宝宝</a>
            <a :href="`${SITE_ORIGINS.weibobo}/`">微博博</a>
            <a :href="`${SITE_ORIGINS.bilili}/`">bilili</a>
          </div>
        </template>
      </div>
    </section>
  </div>
</template>

<style scoped>
.admin-login {
  display: grid;
  grid-template-columns: minmax(0, 1.18fr) minmax(440px, 0.82fr);
  min-height: 100vh;
}

.login-visual {
  position: relative;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  min-height: 100vh;
  padding: 37px clamp(30px, 5vw, 80px) 30px;
  overflow: hidden;
  background: #0e1730;
  color: #eef2ff;
}

.visual-grid {
  position: absolute;
  inset: 0;
  background-image:
    linear-gradient(rgba(143, 162, 255, 0.075) 1px, transparent 1px),
    linear-gradient(90deg, rgba(143, 162, 255, 0.075) 1px, transparent 1px);
  background-size: 58px 58px;
  mask-image: linear-gradient(to bottom, rgba(0, 0, 0, 0.85), transparent 88%);
}

.visual-orb {
  position: absolute;
  border-radius: 50%;
  filter: blur(12px);
  pointer-events: none;
}

.orb-a {
  top: 9%;
  right: 4%;
  width: 430px;
  height: 430px;
  background: radial-gradient(circle, rgba(63, 87, 232, 0.55), rgba(63, 87, 232, 0) 68%);
}

.orb-b {
  bottom: -15%;
  left: 22%;
  width: 380px;
  height: 380px;
  background: radial-gradient(circle, rgba(18, 167, 150, 0.35), rgba(18, 167, 150, 0) 70%);
}

.visual-brand {
  position: relative;
  z-index: 2;
  display: inline-flex;
  align-items: center;
  gap: 12px;
  width: fit-content;
  color: #f6f8ff;
}

.brand-mark {
  display: grid;
  place-items: center;
  width: 43px;
  height: 43px;
  border-radius: 13px;
  background: #f4f7ff;
  color: #1c2e6b;
  font-size: 22px;
  font-weight: 800;
}

.visual-brand strong {
  display: block;
  font-size: 21px;
  letter-spacing: 0.08em;
  line-height: 1.2;
}

.visual-brand small {
  display: block;
  margin-top: 4px;
  color: rgba(226, 234, 255, 0.5);
  font-size: 10px;
  letter-spacing: 0.1em;
}

.visual-copy {
  position: relative;
  z-index: 2;
  max-width: 690px;
  padding: 70px 0 46px;
}

.visual-eyebrow {
  color: #91a4ff;
  font-family: var(--font-mono);
  font-size: 10px;
  font-weight: 600;
  letter-spacing: 0.18em;
}

.visual-copy h1 {
  margin-top: 20px;
  font-size: clamp(42px, 5.4vw, 78px);
  font-weight: 750;
  line-height: 1.13;
  letter-spacing: -0.055em;
}

.visual-copy h1 span {
  color: #71e1d6;
}

.visual-copy p {
  max-width: 520px;
  margin-top: 24px;
  color: rgba(226, 234, 255, 0.62);
  font-size: 14px;
  line-height: 1.9;
}

.visual-panels {
  position: relative;
  z-index: 2;
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
}

.visual-panel {
  padding: 15px 15px 17px;
  border: 1px solid rgba(190, 203, 255, 0.14);
  border-radius: 14px;
  background: rgba(255, 255, 255, 0.035);
  backdrop-filter: blur(8px);
}

.panel-index {
  display: block;
  margin-bottom: 12px;
  color: #6f88ff;
  font-family: var(--font-mono);
  font-size: 10px;
  letter-spacing: 0.08em;
}

.visual-panel strong {
  display: block;
  font-size: 13px;
  font-weight: 650;
}

.visual-panel small {
  display: block;
  margin-top: 6px;
  color: rgba(226, 234, 255, 0.48);
  font-size: 10.5px;
  line-height: 1.65;
}

.visual-footer {
  position: relative;
  z-index: 2;
  display: flex;
  flex-wrap: wrap;
  gap: 10px 25px;
  margin-top: 24px;
  color: rgba(226, 234, 255, 0.42);
  font-size: 10px;
}

.visual-footer span {
  display: inline-flex;
  align-items: center;
  gap: 7px;
}

.visual-footer i {
  width: 4px;
  height: 4px;
  border-radius: 50%;
  background: #6fe0d5;
}

.login-side {
  display: grid;
  place-items: center;
  padding: 34px clamp(24px, 4vw, 58px);
  background: var(--surface);
}

.login-card {
  width: min(470px, 100%);
}

.login-eyebrow {
  color: var(--accent);
  font-family: var(--font-mono);
  font-size: 10px;
  font-weight: 600;
  letter-spacing: 0.16em;
}

.login-card h2 {
  margin-top: 10px;
  color: var(--ink);
  font-size: clamp(29px, 3.2vw, 39px);
  font-weight: 750;
  line-height: 1.18;
  letter-spacing: -0.035em;
}

.login-lead {
  margin-top: 11px;
  color: var(--muted);
  font-size: 13px;
  line-height: 1.75;
}

.login-error {
  margin-top: 18px;
}

.login-form {
  display: grid;
  gap: 16px;
  margin-top: 25px;
}

.login-form .input {
  min-height: 45px;
  border-radius: 12px;
}

.demo-box {
  margin-top: 25px;
  padding: 15px;
  border: 1px solid var(--line);
  border-radius: 16px;
  background: var(--surface-2);
}

.demo-head {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: 12px;
  color: var(--ink-soft);
  font-size: 11.5px;
  font-weight: 650;
}

.demo-head small {
  color: var(--muted);
  font-size: 10px;
  font-weight: 450;
}

.demo-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 7px;
  margin-top: 11px;
}

.demo-account {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 3px;
  padding: 11px 11px 9px;
  border: 1px solid transparent;
  border-radius: 10px;
  background: var(--surface);
  text-align: left;
  transition: border-color 0.2s, transform 0.2s;
}

.demo-account:hover {
  border-color: var(--accent);
  transform: translateY(-1px);
}

.demo-role {
  padding: 2px 6px;
  border-radius: 5px;
  background: var(--accent-soft);
  color: var(--accent);
  font-size: 9px;
  font-weight: 650;
}

.demo-role.role-advertiser {
  background: rgba(12, 152, 137, 0.11);
  color: #0a8175;
}

.demo-role.role-publisher {
  background: rgba(191, 122, 24, 0.13);
  color: #a3680c;
}

.demo-account strong {
  margin-top: 2px;
  color: var(--ink);
  font-size: 11.5px;
  line-height: 1.35;
}

.demo-account small {
  color: var(--muted);
  font-size: 10px;
  line-height: 1.45;
}

.demo-username {
  margin-top: 3px;
  color: var(--accent);
  font-family: var(--font-mono);
  font-size: 9px;
  line-height: 1.4;
  overflow-wrap: anywhere;
}

.demo-tip {
  margin-top: 11px;
  color: var(--muted);
  font-size: 10px;
  line-height: 1.6;
}

.login-note {
  margin-top: 18px;
  color: var(--muted);
  font-size: 11px;
  line-height: 1.7;
}

.logged-role {
  display: inline-flex;
  flex-wrap: wrap;
  gap: 3px;
  margin-top: 18px;
  padding: 7px 11px;
  border-radius: 9px;
  background: var(--accent-soft);
  color: var(--accent-strong);
  font-size: 11.5px;
  font-weight: 600;
}

.logged-actions {
  display: grid;
  gap: 9px;
  margin-top: 22px;
}

.login-links {
  display: flex;
  flex-wrap: wrap;
  gap: 16px;
  margin-top: 22px;
  color: var(--muted);
  font-size: 11px;
}

.login-links a:hover {
  color: var(--accent);
}

@media (max-width: 1020px) {
  .admin-login {
    grid-template-columns: 1fr;
  }

  .login-visual {
    min-height: auto;
    padding: 25px 24px 35px;
  }

  .visual-copy {
    padding: 55px 0 30px;
  }

  .visual-copy h1 {
    font-size: clamp(38px, 7vw, 56px);
  }

  .visual-panels {
    display: none;
  }

  .visual-footer {
    display: none;
  }

  .login-side {
    padding: 40px 24px 55px;
  }
}

@media (max-width: 560px) {
  .demo-grid {
    grid-template-columns: 1fr;
  }

  .visual-copy h1 {
    font-size: 37px;
  }

  .visual-copy p {
    font-size: 13px;
  }
}
</style>
