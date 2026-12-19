<script setup lang="ts">
import { computed, ref } from 'vue';
import { useRoute } from 'vue-router';
import type { ContentSite } from '../lib/format';
import { formatChineseDate } from '../lib/format';
import { SITE_CONFIG, TOPIC_LABELS, TOPIC_ORDER } from '../lib/siteConfig';
import { authStore } from '../lib/auth';
import AccountMenu from './AccountMenu.vue';
import PersonalizationPanel from './PersonalizationPanel.vue';

const props = defineProps<{ site: ContentSite }>();
const route = useRoute();
const showPersonalization = ref(false);

const config = computed(() => SITE_CONFIG[props.site]);
const user = computed(() => authStore.contexts[props.site].session?.user || null);
const todayLabel = formatChineseDate();
const topics = TOPIC_ORDER.map((id) => ({ id, label: TOPIC_LABELS[id] }));
const isActiveSite = (siteId: ContentSite) => props.site === siteId;
const siteLinks: { id: ContentSite; desc: string }[] = [
  { id: 'shiyue', desc: '慢读一本好书' },
  { id: 'zhoubao', desc: '读完一天新闻' },
  { id: 'shengyu', desc: '听见另一种生活' },
];
</script>

<template>
  <div class="site-shell" :class="[config.themeClass, `site-${props.site}`]">
    <!-- 昼报：报头式两行导航 -->
    <header v-if="props.site === 'zhoubao'" class="site-header zb-header">
      <div class="zb-utility">
        <div class="site-container zb-utility-inner">
          <span>{{ todayLabel }}</span>
          <span class="zb-utility-mid">知投联盟成员媒体</span>
          <span>独立观察 · 完整叙述</span>
        </div>
      </div>
      <div class="site-container zb-masthead">
        <div class="zb-side-note" aria-hidden="true">
          <span>VOL. 12</span>
          <span>深度 / 城市 / 生活</span>
        </div>
        <RouterLink to="/zhoubao" class="zb-brand" aria-label="昼报首页">
          <strong>昼报</strong>
          <small>ZHOUBAO DAILY</small>
        </RouterLink>
        <div class="zb-side-account">
          <AccountMenu :site="props.site" @open-preferences="showPersonalization = true" />
        </div>
      </div>
      <nav class="zb-nav" aria-label="昼报频道导航">
        <div class="site-container zb-nav-inner">
          <RouterLink to="/zhoubao" class="zb-nav-link" exact-active-class="is-active">首页</RouterLink>
          <RouterLink
            v-for="topic in topics"
            :key="topic.id"
            :to="config.topicRoute(topic.id)"
            class="zb-nav-link"
            active-class="is-active"
          >
            {{ topic.label }}
          </RouterLink>
        </div>
      </nav>
    </header>

    <!-- 拾页 / 声屿：品牌 + 主题导航 -->
    <header v-else class="site-header simple-header">
      <div class="site-container header-inner">
        <RouterLink :to="config.homePath" class="brand" :aria-label="`${config.fullName}首页`">
          <template v-if="props.site === 'shiyue'">
            <span class="sy-seal">拾</span>
            <span class="brand-copy">
              <strong>拾页</strong>
              <small>BOOKS &amp; IDEAS</small>
            </span>
          </template>
          <template v-else>
            <span class="sg-mark" aria-hidden="true"><i /><i /><i /><i /></span>
            <span class="brand-copy">
              <strong>声屿</strong>
              <small>SHENGYU PODCAST</small>
            </span>
          </template>
        </RouterLink>
        <nav class="main-nav" :aria-label="`${config.navLabel}`">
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

    <div v-if="user && !user.personalizationEnabled" class="consent-strip">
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
          <div class="footer-brand-line">
            <span class="footer-kicker">知投 · 三站广告联盟</span>
          </div>
          <h3>{{ config.fullName }}</h3>
          <p>{{ config.tagline }}。</p>
          <p class="footer-small">广告位清晰标注“广告 / 赞助”，每条推广都可查看推荐原因，也可以选择“不感兴趣”。</p>
        </div>
        <div class="footer-links-col">
          <h4>联盟站点</h4>
          <div class="footer-site-links">
            <RouterLink
              v-for="item in siteLinks"
              :key="item.id"
              :to="SITE_CONFIG[item.id].homePath"
              class="footer-site-link"
              :class="{ 'is-current': isActiveSite(item.id) }"
            >
              <span>{{ SITE_CONFIG[item.id].name }}</span>
              <small>{{ item.desc }}</small>
            </RouterLink>
          </div>
        </div>
        <div class="footer-meta-col">
          <h4>投放规则</h4>
          <ul>
            <li>按有效曝光计费 · CPM ¥20</li>
            <li>每站独立会话，账号跨站关联</li>
            <li>关闭个性化即刻按页面匹配</li>
          </ul>
          <RouterLink to="/admin/login" class="footer-admin-link">联盟管理后台 ↗</RouterLink>
        </div>
      </div>
      <div class="site-container footer-bottom">
        <span>© 2026 知投 · 三站广告联盟</span>
        <span>课程演示项目 · 数据与广告均为本地模拟</span>
      </div>
    </footer>

    <PersonalizationPanel
      v-model="showPersonalization"
      :site="props.site"
    />
  </div>
</template>

<style scoped>
.site-shell {
  display: flex;
  flex-direction: column;
  min-height: 100vh;
  font-family: var(--font-sans);
}

.site-main {
  flex: 1;
}

.site-header {
  z-index: 40;
}

.site-shiyue .site-header,
.site-shengyu .site-header {
  position: sticky;
  top: 0;
  background: var(--nav-bg);
  border-bottom: 1px solid var(--line);
  backdrop-filter: blur(18px) saturate(1.2);
}

.header-inner {
  display: flex;
  align-items: center;
  min-height: 80px;
  gap: 34px;
}

.brand {
  display: inline-flex;
  align-items: center;
  gap: 12px;
  flex: 0 0 auto;
  color: var(--ink);
}

.sy-seal {
  display: grid;
  place-items: center;
  width: 42px;
  height: 42px;
  border-radius: 12px 5px 12px 5px;
  background: var(--accent);
  color: var(--button-ink);
  font-family: var(--font-serif);
  font-size: 21px;
  font-weight: 700;
  box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.18);
}

.brand-copy {
  display: flex;
  flex-direction: column;
  line-height: 1;
}

.brand-copy strong {
  font-family: var(--font-display);
  font-size: 25px;
  font-weight: 800;
  letter-spacing: 0.12em;
}

.brand-copy small {
  margin-top: 7px;
  color: var(--muted);
  font-size: 8px;
  font-weight: 650;
  letter-spacing: 0.16em;
}

.sg-mark {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 3px;
  width: 44px;
  height: 44px;
  border-radius: 50%;
  background: linear-gradient(135deg, var(--accent), #247e8a);
  box-shadow: 0 10px 26px -12px rgba(79, 209, 197, 0.8);
}

.sg-mark i {
  display: block;
  width: 3px;
  border-radius: 3px;
  background: #062b2b;
  opacity: 0.9;
}

.sg-mark i:nth-child(1) {
  height: 8px;
}

.sg-mark i:nth-child(2) {
  height: 17px;
}

.sg-mark i:nth-child(3) {
  height: 24px;
}

.sg-mark i:nth-child(4) {
  height: 12px;
}

.site-shengyu .brand-copy strong {
  font-size: 24px;
  letter-spacing: 0.16em;
}

.main-nav {
  display: flex;
  align-items: center;
  gap: 2px;
  flex: 1 1 auto;
  overflow-x: auto;
  scrollbar-width: none;
}

.main-nav::-webkit-scrollbar {
  display: none;
}

.nav-link {
  position: relative;
  flex: 0 0 auto;
  padding: 10px 11px;
  color: var(--ink-soft);
  font-size: 13px;
  font-weight: 600;
  white-space: nowrap;
  border-radius: 8px;
  transition: color 0.2s, background 0.2s;
}

.nav-link:hover {
  color: var(--ink);
  background: var(--accent-soft);
}

.nav-link.is-active {
  color: var(--ink);
}

.nav-link.is-active::after {
  content: "";
  position: absolute;
  right: 11px;
  bottom: 3px;
  left: 11px;
  height: 2px;
  border-radius: 2px;
  background: var(--accent);
}

.header-account {
  flex: 0 0 auto;
  margin-left: auto;
}

/* 昼报 */
.zb-header {
  background: var(--surface);
  border-bottom: 1px solid var(--line);
}

.zb-utility {
  background: var(--ink);
  color: rgba(255, 250, 243, 0.82);
  font-size: 10px;
  letter-spacing: 0.08em;
}

.zb-utility-inner {
  display: flex;
  justify-content: space-between;
  align-items: center;
  min-height: 31px;
  gap: 16px;
}

.zb-utility-mid {
  flex: 1;
  text-align: center;
  color: var(--accent);
  font-family: var(--font-serif);
  letter-spacing: 0.2em;
}

.zb-masthead {
  display: grid;
  grid-template-columns: 1fr auto 1fr;
  align-items: center;
  min-height: 118px;
  gap: 20px;
}

.zb-side-note {
  display: flex;
  flex-direction: column;
  gap: 5px;
  color: var(--muted);
  font-family: var(--font-serif);
  font-size: 11px;
  line-height: 1.5;
  letter-spacing: 0.06em;
}

.zb-side-note span:first-child {
  color: var(--accent);
  font-family: var(--font-sans);
  font-weight: 700;
  letter-spacing: 0.18em;
}

.zb-brand {
  display: inline-flex;
  flex-direction: column;
  align-items: center;
  color: var(--ink);
  line-height: 1;
}

.zb-brand strong {
  font-family: var(--font-serif);
  font-size: 60px;
  font-weight: 900;
  letter-spacing: 0.24em;
  padding-left: 0.24em;
}

.zb-brand small {
  margin-top: 11px;
  color: var(--accent);
  font-size: 9px;
  font-weight: 700;
  letter-spacing: 0.34em;
}

.zb-side-account {
  display: flex;
  justify-content: flex-end;
}

.zb-nav {
  border-top: 1px solid var(--line);
  background: var(--surface);
}

.zb-nav-inner {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 47px;
  overflow-x: auto;
  scrollbar-width: none;
}

.zb-nav-link {
  position: relative;
  flex: 0 0 auto;
  padding: 12px 15px;
  color: var(--ink-soft);
  font-size: 13px;
  font-weight: 600;
  letter-spacing: 0.02em;
  transition: color 0.2s;
}

.zb-nav-link:hover {
  color: var(--accent);
}

.zb-nav-link.is-active {
  color: var(--accent);
}

.zb-nav-link.is-active::after {
  content: "";
  position: absolute;
  right: 15px;
  bottom: 0;
  left: 15px;
  height: 2px;
  background: var(--accent);
}

.consent-strip {
  border-bottom: 1px solid var(--line);
  background: var(--surface-2);
  color: var(--ink-soft);
  font-size: 12px;
}

.consent-strip-inner {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 44px;
}

.consent-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--accent);
}

.consent-link {
  margin-left: auto;
  padding: 4px 0;
  border: 0;
  background: transparent;
  color: var(--accent);
  font-size: 12px;
  font-weight: 700;
}

.site-footer {
  margin-top: 90px;
  border-top: 1px solid var(--line);
  background: var(--surface);
}

.footer-grid {
  display: grid;
  grid-template-columns: minmax(0, 1.35fr) minmax(0, 0.85fr) minmax(0, 0.8fr);
  gap: 48px;
  padding-top: 56px;
  padding-bottom: 42px;
}

.footer-kicker {
  color: var(--accent);
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.14em;
}

.footer-brand-col h3 {
  margin: 14px 0 12px;
  font-family: var(--font-display);
  font-size: 26px;
  font-weight: 700;
  line-height: 1.25;
}

.footer-brand-col p {
  max-width: 360px;
  color: var(--ink-soft);
  font-size: 13px;
  line-height: 1.75;
}

.footer-brand-col .footer-small {
  margin-top: 13px;
  color: var(--muted);
  font-size: 12px;
}

.footer-links-col h4,
.footer-meta-col h4 {
  margin: 3px 0 16px;
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.08em;
}

.footer-site-links {
  display: grid;
  gap: 10px;
}

.footer-site-link {
  display: flex;
  align-items: baseline;
  gap: 10px;
  color: var(--ink-soft);
  font-family: var(--font-display);
  font-size: 16px;
  font-weight: 700;
  transition: color 0.2s;
}

.footer-site-link:hover,
.footer-site-link.is-current {
  color: var(--accent);
}

.footer-site-link small {
  color: var(--muted);
  font-family: var(--font-sans);
  font-size: 11px;
  font-weight: 450;
}

.footer-meta-col ul {
  display: grid;
  gap: 8px;
  margin: 0;
  padding: 0;
  color: var(--ink-soft);
  font-size: 12px;
  line-height: 1.5;
  list-style: none;
}

.admin-footer,
.footer-admin-link {
  display: inline-block;
  margin-top: 18px;
  color: var(--accent);
  font-size: 12px;
  font-weight: 650;
}

.footer-bottom {
  display: flex;
  justify-content: space-between;
  gap: 20px;
  padding-top: 17px;
  padding-bottom: 26px;
  border-top: 1px solid var(--line);
  color: var(--muted);
  font-size: 10px;
  letter-spacing: 0.04em;
}

@media (max-width: 1020px) {
  .header-inner {
    flex-wrap: wrap;
    gap: 8px 22px;
    padding-top: 14px;
    padding-bottom: 10px;
  }

  .main-nav {
    order: 3;
    flex-basis: 100%;
    border-top: 1px solid var(--line);
    margin-top: 2px;
    padding-top: 3px;
  }

  .header-account {
    margin-left: auto;
  }

  .footer-grid {
    grid-template-columns: 1fr 1fr;
    gap: 32px;
  }

  .footer-brand-col {
    grid-column: 1 / -1;
  }
}

@media (max-width: 760px) {
  .header-inner {
    min-height: auto;
  }

  .zb-masthead {
    grid-template-columns: 1fr auto;
    min-height: 94px;
    padding: 6px 0 5px;
  }

  .zb-side-note {
    display: none;
  }

  .zb-brand strong {
    font-size: 44px;
  }

  .zb-brand small {
    margin-top: 8px;
    font-size: 8px;
  }

  .zb-side-account {
    grid-column: 2;
  }

  .zb-masthead > .zb-side-note + .zb-brand {
    grid-column: 1;
    justify-self: start;
  }

  .zb-utility-inner {
    justify-content: space-between;
    font-size: 9px;
  }

  .zb-utility-mid {
    display: none;
  }

  .zb-nav-inner {
    justify-content: flex-start;
    padding: 0 4px;
  }

  .zb-nav-link {
    padding: 11px 11px;
    font-size: 12px;
  }

  .brand-copy strong {
    font-size: 22px;
  }

  .brand-copy small {
    display: none;
  }

  .sg-mark,
  .sy-seal {
    width: 37px;
    height: 37px;
  }

  .sy-seal {
    font-size: 19px;
  }

  .site-footer {
    margin-top: 60px;
  }

  .footer-grid {
    grid-template-columns: 1fr;
    gap: 26px;
    padding-top: 38px;
    padding-bottom: 28px;
  }

  .footer-bottom {
    flex-direction: column;
    gap: 4px;
    padding-bottom: 22px;
    font-size: 10px;
  }

  .consent-strip-inner {
    min-height: 50px;
    flex-wrap: wrap;
    gap: 6px;
  }

  .consent-link {
    margin-left: 16px;
  }
}

@media (max-width: 520px) {
  .nav-link {
    padding: 9px 9px;
    font-size: 12px;
  }

  .header-account :deep(.account-trigger) {
    gap: 5px;
  }
}
</style>
