<script setup lang="ts">
import { computed, ref } from 'vue';
import type { ContentSite } from '../lib/format';
import { SITE_CONFIG, TOPIC_LABELS, TOPIC_ORDER, siteHomeUrl, adsUrl } from '../lib/siteConfig';
import { authStore } from '../lib/auth';
import AccountMenu from './AccountMenu.vue';
import PersonalizationPanel from './PersonalizationPanel.vue';

const props = defineProps<{ site: ContentSite }>();
const showPersonalization = ref(false);

const config = computed(() => SITE_CONFIG[props.site]);
const user = computed(() => authStore.contexts[props.site].session?.user || null);
const isReader = computed(() => !user.value || user.value.role === 'reader');
const topics = TOPIC_ORDER.map((id) => ({ id, label: TOPIC_LABELS[id] }));
const siteLinks: { id: ContentSite; desc: string }[] = [
  { id: 'taobaobao', desc: '逛商品，商家推广' },
  { id: 'bilili', desc: '刷视频，看见所需' },
  { id: 'weibobo', desc: '读图文，此刻发生' },
];
const isActiveSite = (siteId: ContentSite) => props.site === siteId;
</script>

<template>
  <div class="site-shell" :class="[config.themeClass, `site-${props.site}`]">
    <header class="site-header">
      <div class="site-container header-inner">
        <RouterLink :to="config.homePath" class="brand" :aria-label="`${config.fullName}首页`">
          <span class="brand-mark">{{ config.name.slice(0, 1) }}</span>
          <span class="brand-copy">
            <strong>{{ config.name }}</strong>
            <small>{{ config.tagline }}</small>
          </span>
        </RouterLink>
        <nav class="main-nav" :aria-label="config.navLabel">
          <RouterLink :to="config.homePath" class="nav-link" exact-active-class="is-active">首页</RouterLink>
          <RouterLink
            v-for="topic in topics"
            :key="topic.id"
            :to="config.topicRoute(topic.id)"
            class="nav-link"
            active-class="is-active"
          >
            {{ topic.label }}
          </RouterLink>
        </nav>
        <div class="header-account">
          <AccountMenu :site="props.site" @open-preferences="showPersonalization = true" />
        </div>
      </div>
    </header>

    <div v-if="isReader && user && !user.personalizationEnabled" class="consent-strip">
      <div class="site-container consent-strip-inner">
        <span class="consent-dot" />
        <span>跨站个性化未开启，当前广告仅按页面主题匹配。</span>
        <button type="button" class="consent-link" @click="showPersonalization = true">了解并开启 →</button>
      </div>
    </div>

    <main class="site-main">
      <slot />
    </main>

    <footer class="site-footer">
      <div class="site-container footer-grid">
        <div class="footer-brand-col">
          <span class="footer-kicker">知投 · 四站广告生态</span>
          <h3>{{ config.fullName }}</h3>
          <p>{{ config.tagline }}。</p>
          <p class="footer-small">广告位清晰标注“广告 / 推广”，每条广告都可查看推荐理由，也可以选择“不感兴趣”。</p>
        </div>
        <div class="footer-links-col">
          <h4>联盟站点</h4>
          <div class="footer-site-links">
            <a
              v-for="item in siteLinks"
              :key="item.id"
              :href="item.id === props.site ? '/' : siteHomeUrl(item.id)"
              class="footer-site-link"
              :class="{ 'is-current': isActiveSite(item.id) }"
            >
              <span>{{ SITE_CONFIG[item.id].name }}</span>
              <small>{{ item.desc }}</small>
            </a>
          </div>
        </div>
        <div class="footer-meta-col">
          <h4>投放规则</h4>
          <ul>
            <li>有效曝光与首次有效点击均计费</li>
            <li>商品兴趣只来自淘宝宝商品浏览</li>
            <li>关闭个性化即只按页面主题匹配</li>
          </ul>
          <a :href="adsUrl('/admin/login')" class="footer-admin-link">知投广告平台后台 ↗</a>
        </div>
      </div>
      <div class="site-container footer-bottom">
        <span>© 2026 知投 · 四站广告生态</span>
        <span>课程演示项目 · 数据与广告均为本地模拟</span>
      </div>
    </footer>

    <PersonalizationPanel v-model="showPersonalization" :site="props.site" />
  </div>
</template>

<style scoped>
.site-shell { display: flex; flex-direction: column; min-height: 100vh; font-family: var(--font-sans); }
.site-main { flex: 1; }
.site-header { position: sticky; top: 0; z-index: 40; background: var(--nav-bg, rgba(255,255,255,.88)); border-bottom: 1px solid var(--line); backdrop-filter: blur(18px) saturate(1.2); }
.header-inner { display: flex; align-items: center; gap: 28px; min-height: 76px; }
.brand { display: inline-flex; align-items: center; gap: 12px; flex: 0 0 auto; color: var(--ink); text-decoration: none; }
.brand-mark { display: grid; place-items: center; width: 42px; height: 42px; border-radius: 13px; background: var(--accent); color: var(--button-ink, #fff); font-weight: 800; font-size: 20px; }
.brand-copy { display: flex; flex-direction: column; line-height: 1.25; }
.brand-copy strong { font-size: 18px; letter-spacing: .02em; }
.brand-copy small { color: var(--ink-soft, #746b62); font-size: 11px; }
.main-nav { display: flex; flex: 1; flex-wrap: wrap; gap: 4px; }
.nav-link { padding: 8px 11px; border-radius: 999px; font-size: 14px; color: var(--ink-soft, #645b51); text-decoration: none; }
.nav-link:hover { background: var(--accent-soft); color: var(--ink); }
.nav-link.is-active { background: var(--accent-soft); color: var(--accent-strong); font-weight: 600; }
.header-account { margin-left: auto; }
.consent-strip { border-bottom: 1px solid var(--line); background: var(--accent-soft); }
.consent-strip-inner { display: flex; align-items: center; gap: 10px; min-height: 44px; font-size: 13px; color: var(--ink-soft); }
.consent-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--accent); }
.consent-link { border: 0; background: none; color: var(--accent-strong); cursor: pointer; font: inherit; font-weight: 600; }
.site-footer { margin-top: 56px; padding: 40px 0 18px; border-top: 1px solid var(--line); background: var(--surface-2, #faf7f1); }
.footer-grid { display: grid; grid-template-columns: 1.3fr 1fr 1fr; gap: 36px; }
.footer-kicker { font-size: 11px; letter-spacing: .16em; color: var(--accent); text-transform: uppercase; }
.footer-brand-col h3 { margin: 10px 0 8px; font-size: 22px; }
.footer-brand-col p { color: var(--ink-soft); line-height: 1.7; margin: 4px 0; }
.footer-small { font-size: 12px; }
.footer-grid h4 { margin: 0 0 12px; font-size: 13px; color: var(--ink-soft); letter-spacing: .08em; }
.footer-site-links { display: grid; gap: 8px; }
.footer-site-link { display: flex; flex-direction: column; padding: 8px 12px; border-radius: 12px; text-decoration: none; color: var(--ink); border: 1px solid transparent; }
.footer-site-link:hover { border-color: var(--line); background: var(--surface); }
.footer-site-link.is-current { border-color: var(--accent); background: var(--accent-soft); }
.footer-site-link small { color: var(--ink-soft); font-size: 11px; }
.footer-meta-col ul { margin: 0; padding-left: 18px; color: var(--ink-soft); line-height: 1.9; font-size: 12px; }
.footer-admin-link { display: inline-block; margin-top: 12px; color: var(--accent-strong); font-size: 12px; text-decoration: none; }
.footer-bottom { display: flex; justify-content: space-between; gap: 12px; margin-top: 28px; padding-top: 16px; border-top: 1px solid var(--line); color: var(--ink-soft); font-size: 11px; }
@media (max-width: 900px) {
  .header-inner { flex-wrap: wrap; gap: 10px; padding: 10px 0; }
  .main-nav { order: 3; flex-basis: 100%; overflow-x: auto; flex-wrap: nowrap; }
  .footer-grid { grid-template-columns: 1fr; gap: 22px; }
  .footer-bottom { flex-direction: column; }
}
</style>
