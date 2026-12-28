<script setup lang="ts">
import { computed, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { ContentSite } from '../lib/format';
import {
  DEMO_MERCHANT,
  DEMO_READERS,
  DEMO_SHOP_ADMIN,
  SITE_CONFIG,
  siteHomeUrl,
  adsUrl,
} from '../lib/siteConfig';
import { authStore, login, logout } from '../lib/auth';
import { errorMessage } from '../lib/api';
import { toast } from '../lib/toast';

const route = useRoute();
const router = useRouter();

const site = computed(() => route.meta.context as ContentSite);
const config = computed(() => SITE_CONFIG[site.value]);
const session = computed(() => authStore.contexts[site.value].session);
const user = computed(() => session.value?.user || null);
const themeClass = computed(() => config.value.themeClass);

const email = ref('');
const password = ref('');
const loading = ref(false);
const switching = ref(false);
const error = ref('');

const COPY: Record<ContentSite, { eyebrow: string; titleHtml: string; lead: string; points: string[] }> = {
  taobaobao: {
    eyebrow: '淘宝宝 · E-COMMERCE MEMBER',
    titleHtml: '在淘宝宝逛商品，<br />让另一站的广告<br /><em>更懂所需。</em>',
    lead: '淘宝宝有用户、电商商家、电商管理员三类本地账号。用户用同一邮箱登录淘宝宝、bilili 与 微博博后，广告平台会把三个本地账号映射到同一个全局 uid。',
    points: ['打开商品详情页 +2 主题兴趣', '同一用户、同一商品、同一业务日只计一次', '电商商家与电商管理员只使用淘宝宝本地账号，不参与跨站广告身份'],
  },
  bilili: {
    eyebrow: 'bilili · VIDEO MEMBER',
    titleHtml: '刷到有趣的视频，<br />也看见<em>相关的商品。</em>',
    lead: '在淘宝宝看过什么商品，之后访问 bilili 时，视频信息流与播放页的广告位就会优先展示相关商品广告。',
    points: ['商品兴趣按 7 天半衰期衰减，只取近 30 天', '广告曝光与点击计费，但不写入兴趣画像', '可随时关闭个性化或清空商品兴趣历史'],
  },
  weibobo: {
    eyebrow: '微博博 · POST MEMBER',
    titleHtml: '此刻发生值得一刷，<br />广告也<em>刚刚好。</em>',
    lead: '在微博博阅读图文、浏览信息流，广告只按你在淘宝宝的商品浏览兴趣来推荐；关闭个性化后仅匹配当前页面主题。',
    points: ['同一邮箱，三个会员站同属一个全局 uid', '每站保留独立会话与本地账号', '广告位由媒体会员维护，素材须经平台审核'],
  },
};
const contentSites: ContentSite[] = ['taobaobao', 'bilili', 'weibobo'];
const accounts = computed(() =>
  site.value === 'taobaobao' ? [DEMO_SHOP_ADMIN, ...DEMO_READERS, DEMO_MERCHANT] : DEMO_READERS,
);

const copy = computed(() => COPY[site.value]);

function fillDemo(account: { email: string; password?: string }): void {
  email.value = account.email;
  password.value = account.password || 'demo123';
  error.value = '';
}

function landingPathFor(role?: string): string {
  if (role === 'admin') return '/admin';
  if (role === 'merchant') return '/merchant';
  return config.value.homePath;
}

const primaryPath = computed(() => landingPathFor(user.value?.role));
const primaryLabel = computed(() => {
  if (user.value?.role === 'admin') return '进入电商管理后台';
  if (user.value?.role === 'merchant') return '进入商家后台';
  return `进入${config.value.name}`;
});

async function submit(): Promise<void> {
  if (loading.value) return;
  error.value = '';
  if (!email.value.trim() || !password.value) {
    error.value = '请输入邮箱和密码';
    return;
  }
  loading.value = true;
  try {
    const loggedIn = await login(site.value, email.value.trim(), password.value);
    toast(`欢迎回来，${loggedIn.user?.displayName || email.value.trim()}`, 'success');
    const redirect = typeof route.query.redirect === 'string' ? route.query.redirect : '';
    const safe =
      redirect.startsWith('/') && !redirect.startsWith('//') && !redirect.startsWith('/login')
        ? redirect
        : landingPathFor(loggedIn.user?.role);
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
    await logout(site.value);
    email.value = '';
    password.value = '';
    error.value = '';
    toast('已退出，继续以访客身份浏览', 'info');
  } finally {
    switching.value = false;
  }
}

function continueAsGuest(): void {
  router.push(config.value.homePath);
}
</script>

<template>
  <div class="login-page" :class="[themeClass, `login-${site}`]">
    <section class="login-hero">
      <div class="hero-top">
        <RouterLink :to="config.homePath" class="hero-brand">
          <span class="hero-seal">{{ config.name.slice(0, 1) }}</span>
          <span>
            <strong>{{ config.name }}</strong>
            <small>{{ config.fullName }}</small>
          </span>
        </RouterLink>
        <RouterLink :to="config.homePath" class="hero-back">返回{{ config.name }} ↗</RouterLink>
      </div>
      <div class="hero-copy">
        <div class="hero-eyebrow">{{ copy.eyebrow }}</div>
        <h1 v-html="copy.titleHtml" />
        <p>{{ copy.lead }}</p>
        <ul class="hero-points">
          <li v-for="point in copy.points" :key="point">{{ point }}</li>
        </ul>
      </div>
      <div class="hero-art" aria-hidden="true">
        <span class="hero-watermark">{{ config.name }}</span>
        <div class="hero-orbit hero-orbit-a" />
        <div class="hero-orbit hero-orbit-b" />
      </div>
      <div class="hero-foot">
        <span>同一联盟邮箱</span>
        <span>各站独立会话</span>
        <span>身份由服务端确认</span>
      </div>
    </section>

    <section class="login-side">
      <div class="login-card">
        <template v-if="user">
          <div class="logged-eyebrow">已登录</div>
          <h2>欢迎，{{ user.displayName }}</h2>
          <p class="login-desc">
            {{ user.email }}
          </p>
          <div v-if="user.role === 'reader'" class="logged-status">
            <span class="status-dot" :class="{ on: user.personalizationEnabled }" />
            跨站个性化{{ user.personalizationEnabled ? '已开启' : '未开启' }}
          </div>
          <div class="logged-actions">
            <RouterLink :to="primaryPath" class="btn btn-primary btn-lg btn-block">{{ primaryLabel }}</RouterLink>
            <button type="button" class="btn btn-ghost" :disabled="switching" @click="switchAccount">
              {{ switching ? '正在退出…' : '切换账号' }}
            </button>
          </div>
          <p class="login-hint">
            {{
              user.role === 'reader'
                ? '其他站点仍保持各自的登录状态。要在三站使用同一邮箱账号，请分别登录并确认是否开启跨站个性化。'
                : '电商商家与电商管理员是淘宝宝本地账号，只在本站生效，不参与跨站商品兴趣与广告身份。'
            }}
          </p>
        </template>

        <template v-else>
          <div class="login-eyebrow">ACCOUNT LOGIN</div>
          <h2>登录{{ config.fullName }}</h2>
          <p class="login-desc">
            {{
              site === 'taobaobao'
                ? '用户、电商商家和电商管理员都从这里登录，登录后按角色进入对应页面。用户可使用同一邮箱登录三个会员站；商家与管理员只属于淘宝宝本地。'
                : '同一邮箱对应唯一联盟账号，可以登录三个站点。每个站点的登录会话独立保存。'
            }}
          </p>

          <div v-if="error" class="inline-error login-error">{{ error }}</div>

          <form class="login-form" @submit.prevent="submit">
            <label class="field">
              <span class="field-label">邮箱</span>
              <input
                v-model="email"
                class="input"
                type="email"
                autocomplete="email"
                placeholder="例如 xiaolin@zhitou.test"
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
                :placeholder="site === 'taobaobao' ? '演示密码：管理员 admin123 · 其他 demo123' : '演示账号密码 demo123'"
                :disabled="loading"
              />
            </label>
            <button type="submit" class="btn btn-primary btn-lg btn-block" :disabled="loading">
              <span v-if="loading" class="spinner" />
              {{ loading ? '正在登录…' : `登录${config.name}` }}
            </button>
          </form>

          <div class="demo-box">
            <div class="demo-title">
              <span>演示账号</span>
              <small>{{ site === 'taobaobao' ? '管理员 admin123 · 其他 demo123' : '密码均为 demo123' }}</small>
            </div>
            <div class="demo-accounts">
              <button
                v-for="account in accounts"
                :key="account.email"
                type="button"
                class="demo-account"
                @click="fillDemo(account)"
              >
                <span class="demo-avatar">{{ account.displayName.slice(0, 1) }}</span>
                <span class="demo-copy">
                  <span class="demo-name-row">
                    <strong>{{ account.displayName }}</strong>
                    <em class="demo-role">{{ account.roleLabel }}</em>
                  </span>
                  <small class="demo-email">{{ account.email }}</small>
                  <small>{{ account.description }}</small>
                </span>
              </button>
            </div>
            <p class="demo-tip">{{ site === 'taobaobao' ? '三类账号都在这里：用户浏览商品并形成跨站兴趣，电商商家管理商品与推广，电商管理员维护账号与平台商品。登录后会按角色进入对应页面。' : '点击账号即可带入演示邮箱；同一个邮箱在淘宝宝、bilili、微博博分别登录后映射到同一个全局 uid。' }}</p>
          </div>

          <button type="button" class="guest-link" @click="continueAsGuest">
            不登录，先以访客身份浏览 →
          </button>
        </template>

        <div class="account-switch">
          <span>联盟站点</span>
          <a
            v-for="item in contentSites"
            :key="item"
            :href="item === site ? '/' : siteHomeUrl(item)"
            :class="{ current: item === site }"
          >
            {{ SITE_CONFIG[item].name }}
          </a>
          <a :href="adsUrl('/admin/login')">管理后台</a>
        </div>
      </div>
    </section>
  </div>
</template>

<style scoped>
.login-page {
  position: relative;
  display: grid;
  grid-template-columns: minmax(0, 1.05fr) minmax(460px, 0.95fr);
  min-height: 100vh;
  overflow: hidden;
}

.login-hero {
  position: relative;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  min-height: 100vh;
  padding: 34px clamp(28px, 5vw, 74px) 30px;
  overflow: hidden;
  background: var(--bg-soft);
  color: var(--ink);
}

.login-hero::before {
  content: "";
  position: absolute;
  inset: 0;
  background-image: radial-gradient(var(--line-strong) 0.8px, transparent 0.8px);
  background-size: 18px 18px;
  opacity: 0.27;
  pointer-events: none;
}

.hero-top,
.hero-copy,
.hero-foot {
  position: relative;
  z-index: 2;
}

.hero-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 20px;
}

.hero-brand {
  display: inline-flex;
  align-items: center;
  gap: 11px;
  color: var(--ink);
}

.hero-seal {
  display: grid;
  place-items: center;
  width: 40px;
  height: 40px;
  border-radius: 11px;
  background: var(--accent);
  color: var(--button-ink);
  font-family: var(--font-serif);
  font-size: 20px;
  font-weight: 700;
}

.hero-brand strong {
  display: block;
  font-family: var(--font-display);
  font-size: 21px;
  letter-spacing: 0.12em;
  line-height: 1.15;
}

.hero-brand small {
  display: block;
  margin-top: 3px;
  color: var(--muted);
  font-size: 10px;
  letter-spacing: 0.08em;
}

.hero-back {
  color: var(--ink-soft);
  font-size: 12px;
  font-weight: 650;
}

.hero-back:hover {
  color: var(--accent);
}

.hero-copy {
  max-width: 620px;
  padding: 70px 0 50px;
}

.hero-eyebrow {
  margin-bottom: 20px;
  color: var(--accent);
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.18em;
}

.hero-copy h1 {
  max-width: 590px;
  font-family: var(--font-display);
  font-size: clamp(34px, 4.2vw, 60px);
  font-weight: 700;
  line-height: 1.18;
  letter-spacing: -0.035em;
}

.hero-copy h1 em {
  color: var(--accent);
  font-style: normal;
}

.hero-copy p {
  max-width: 520px;
  margin-top: 26px;
  color: var(--ink-soft);
  font-size: 14px;
  line-height: 1.85;
}

.hero-points {
  display: flex;
  flex-wrap: wrap;
  gap: 9px 20px;
  margin: 28px 0 0;
  padding: 0;
  color: var(--ink-soft);
  font-size: 12px;
  list-style: none;
}

.hero-points li {
  display: flex;
  align-items: center;
  gap: 8px;
}

.hero-points li::before {
  content: "";
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--accent);
}

.hero-foot {
  display: flex;
  flex-wrap: wrap;
  gap: 9px 26px;
  color: var(--muted);
  font-size: 10px;
  letter-spacing: 0.05em;
}

.hero-art {
  position: absolute;
  right: -7%;
  bottom: 15%;
  z-index: 1;
  pointer-events: none;
}

.hero-watermark {
  display: block;
  color: var(--accent);
  font-family: var(--font-serif);
  font-size: clamp(150px, 25vw, 350px);
  font-weight: 700;
  line-height: 0.8;
  opacity: 0.07;
  transform: rotate(-7deg);
}

.hero-orbit {
  position: absolute;
  border: 1px solid var(--accent);
  border-radius: 50%;
  opacity: 0.2;
}

.hero-orbit-a {
  top: -55%;
  right: 20%;
  width: 68%;
  aspect-ratio: 1;
}

.hero-orbit-b {
  top: -20%;
  right: 35%;
  width: 42%;
  aspect-ratio: 1;
}

.login-side {
  display: grid;
  place-items: center;
  padding: 34px clamp(22px, 4vw, 64px);
  background: var(--surface);
}

.login-card {
  width: min(450px, 100%);
}

.login-eyebrow,
.logged-eyebrow {
  margin-bottom: 10px;
  color: var(--accent);
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.2em;
}

.login-card h2 {
  font-family: var(--font-display);
  font-size: clamp(30px, 3.5vw, 42px);
  line-height: 1.18;
  letter-spacing: -0.025em;
}

.login-desc {
  margin-top: 12px;
  color: var(--muted);
  font-size: 13px;
  line-height: 1.75;
}

.login-error {
  margin-top: 18px;
}

.login-form {
  display: grid;
  gap: 18px;
  margin-top: 28px;
}

.demo-box {
  margin-top: 28px;
  padding: 16px;
  border: 1px solid var(--line);
  border-radius: 16px;
  background: var(--surface-2);
}

.demo-title {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
  color: var(--ink-soft);
  font-size: 12px;
  font-weight: 700;
}

.demo-title small {
  color: var(--muted);
  font-size: 10px;
  font-weight: 500;
}

.demo-accounts {
  display: grid;
  gap: 6px;
  margin-top: 11px;
}

.demo-account {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 8px 9px;
  border: 1px solid transparent;
  border-radius: 10px;
  background: transparent;
  text-align: left;
  transition: background 0.2s, border-color 0.2s;
}

.demo-account:hover {
  border-color: var(--line);
  background: var(--surface);
}

.demo-avatar {
  display: grid;
  place-items: center;
  flex: 0 0 auto;
  width: 31px;
  height: 31px;
  border-radius: 50%;
  background: var(--accent-soft);
  color: var(--accent);
  font-family: var(--font-display);
  font-size: 14px;
  font-weight: 700;
}

.demo-copy {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.demo-copy strong {
  font-size: 12.5px;
  line-height: 1.4;
}

.demo-name-row {
  display: flex;
  align-items: center;
  gap: 7px;
}

.demo-role {
  flex: 0 0 auto;
  padding: 1px 6px;
  border-radius: 99px;
  background: var(--accent-soft);
  color: var(--accent);
  font-size: 9px;
  font-style: normal;
  font-weight: 650;
  line-height: 1.6;
}

.demo-copy small {
  color: var(--muted);
  font-size: 11px;
  line-height: 1.45;
}

.demo-copy .demo-email {
  color: var(--accent);
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 10.5px;
}

.demo-tip {
  margin-top: 10px;
  color: var(--muted);
  font-size: 10.5px;
  line-height: 1.6;
}

.guest-link {
  display: inline-block;
  margin-top: 20px;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--ink-soft);
  font-size: 12px;
  text-align: left;
}

.guest-link:hover {
  color: var(--accent);
}

.logged-status {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  margin-top: 20px;
  padding: 8px 12px;
  border-radius: 999px;
  background: var(--surface-2);
  color: var(--ink-soft);
  font-size: 12px;
}

.status-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--muted);
}

.status-dot.on {
  background: var(--accent-2);
}

.logged-actions {
  display: grid;
  gap: 10px;
  margin-top: 26px;
}

.login-hint {
  margin-top: 18px;
  color: var(--muted);
  font-size: 11px;
  line-height: 1.7;
}

.account-switch {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 14px;
  margin-top: 30px;
  padding-top: 18px;
  border-top: 1px solid var(--line);
  color: var(--muted);
  font-size: 11px;
}

.account-switch a {
  color: var(--ink-soft);
  font-weight: 600;
}

.account-switch a:hover,
.account-switch a.current {
  color: var(--accent);
}

/* distinct login heroes */
.login-taobaobao .login-hero {
  background:
    radial-gradient(circle at 86% 16%, rgba(255, 255, 255, 0.22), transparent 18%),
    radial-gradient(circle at 72% 78%, rgba(255, 198, 63, 0.28), transparent 22%),
    linear-gradient(135deg, #ff9a1f 0%, #ff6500 48%, #f04400 100%);
  color: #ffffff;
  --ink: #ffffff;
  --ink-soft: rgba(255, 255, 255, 0.9);
  --muted: rgba(255, 255, 255, 0.72);
  --line: rgba(255, 255, 255, 0.24);
  --line-strong: rgba(255, 255, 255, 0.34);
  --accent: #ffffff;
  --accent-strong: #ffffff;
  --accent-soft: rgba(255, 255, 255, 0.17);
  --button-ink: #ff5000;
}

.login-taobaobao .login-hero::before {
  background-image: radial-gradient(rgba(255, 255, 255, 0.55) 0.8px, transparent 0.8px);
  opacity: 0.2;
}

.login-taobaobao .login-hero::after {
  content: "";
  position: absolute;
  top: 90px;
  right: -130px;
  width: 380px;
  height: 380px;
  border: 62px solid rgba(255, 255, 255, 0.08);
  border-radius: 50%;
  pointer-events: none;
}

.login-taobaobao .hero-copy h1 em {
  color: #ffe08a;
}

.login-bilili .login-hero {
  background:
    radial-gradient(circle at 82% 18%, rgba(255, 255, 255, 0.84) 0 8%, transparent 8.5%),
    radial-gradient(circle at 82% 18%, rgba(255, 255, 255, 0.42) 0 17%, transparent 17.5%),
    radial-gradient(circle at 8% 90%, rgba(255, 255, 255, 0.28), transparent 26%),
    linear-gradient(145deg, #dcf8ff 0%, #a7eaff 42%, #63d7ff 100%);
  color: #0a4057;
  --ink: #0a4057;
  --ink-soft: #245a70;
  --muted: #4b7e92;
  --line: rgba(8, 74, 101, 0.14);
  --line-strong: rgba(8, 74, 101, 0.24);
  --accent: #fb7299;
  --accent-strong: #f35d8b;
  --accent-soft: rgba(255, 255, 255, 0.42);
  --button-ink: #ffffff;
}

.login-bilili .login-hero::before {
  background-image: radial-gradient(rgba(20, 113, 145, 0.5) 0.8px, transparent 0.8px);
  opacity: 0.18;
}

.login-bilili .login-hero::after {
  content: "";
  position: absolute;
  top: 80px;
  right: -110px;
  width: 360px;
  height: 360px;
  border: 58px solid rgba(255, 255, 255, 0.3);
  border-radius: 50%;
  pointer-events: none;
}

.login-bilili .login-hero .hero-watermark {
  color: #ffffff;
  opacity: 0.3;
  text-shadow: 0 16px 50px rgba(0, 174, 236, 0.25);
}

.login-bilili .hero-copy h1 em {
  color: #fb7299;
}

.login-weibobo .login-hero {
  background:
    radial-gradient(circle at 85% 18%, rgba(255, 255, 255, 0.2), transparent 20%),
    radial-gradient(circle at 68% 82%, rgba(255, 224, 139, 0.26), transparent 23%),
    linear-gradient(135deg, #ffb12b 0%, #ff8a00 40%, #f0441a 73%, #d81e35 100%);
  color: #ffffff;
  --ink: #ffffff;
  --ink-soft: rgba(255, 255, 255, 0.9);
  --muted: rgba(255, 255, 255, 0.72);
  --line: rgba(255, 255, 255, 0.24);
  --line-strong: rgba(255, 255, 255, 0.34);
  --accent: #ffffff;
  --accent-strong: #ffffff;
  --accent-soft: rgba(255, 255, 255, 0.17);
  --button-ink: #ff8200;
}

.login-weibobo .login-hero::after {
  content: "";
  position: absolute;
  top: 100px;
  right: -130px;
  width: 390px;
  height: 300px;
  border: 56px solid rgba(255, 255, 255, 0.1);
  border-radius: 50%;
  pointer-events: none;
}

.login-weibobo .login-hero::before {
  background-image: radial-gradient(rgba(255, 255, 255, 0.55) 0.8px, transparent 0.8px);
  opacity: 0.2;
}

.login-weibobo .hero-copy h1 em {
  color: #fff2bd;
}

.login-taobaobao .login-form .btn-primary {
  border-radius: 7px;
  background: linear-gradient(135deg, #ff8000, #ff5000);
  border-color: transparent;
}

.login-taobaobao .login-form .btn-primary:hover {
  background: linear-gradient(135deg, #ff6800, #e74600);
}

.login-bilili .login-form .btn-primary {
  border-radius: 8px;
  background: #00aeec;
  border-color: #00aeec;
  box-shadow: 0 12px 24px -16px rgba(0, 174, 236, 0.75);
}

.login-bilili .login-form .btn-primary:hover {
  background: #009bd3;
  border-color: #009bd3;
}

.login-weibobo .login-form .btn-primary {
  border-radius: 5px;
  background: #ff8200;
  border-color: #ff8200;
  box-shadow: 0 12px 24px -16px rgba(255, 130, 0, 0.75);
}

.login-weibobo .login-form .btn-primary:hover {
  background: #e96c00;
  border-color: #e96c00;
}

.login-side {
  min-height: 100vh;
}

@media (max-width: 960px) {
  .login-page {
    grid-template-columns: 1fr;
  }

  .login-hero {
    min-height: auto;
    padding: 25px 24px 38px;
  }

  .hero-copy {
    padding: 52px 0 26px;
  }

  .hero-copy h1 {
    font-size: clamp(34px, 7vw, 54px);
  }

  .hero-foot {
    display: none;
  }

  .hero-art {
    right: -4%;
    bottom: 6%;
  }

  .login-side {
    min-height: auto;
    padding: 42px 24px 56px;
  }
}

@media (max-width: 560px) {
  .hero-copy h1 {
    font-size: 34px;
  }

  .hero-copy p {
    margin-top: 18px;
    font-size: 13px;
  }

  .hero-points {
    display: none;
  }

  .login-card h2 {
    font-size: 30px;
  }
}
</style>
