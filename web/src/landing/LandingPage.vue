<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';
import { apiGet, errorMessage } from '../lib/api';
import { toast } from '../lib/toast';
import AdminIcon from '../components/AdminIcon.vue';

interface LandingResponse {
  slug: string;
  campaignId: number;
  campaignName: string;
  advertiserName: string;
  topicId: string;
  topicLabel: string;
  title: string;
  body: string;
  ctaText: string;
  imageUrl: string;
  siteId?: string;
  siteName: string;
  slotName: string;
  reviewStatus: string;
  paused: boolean;
}

const route = useRoute();
const slug = String(route.params.slug || '');
const data = ref<LandingResponse | null>(null);
const loading = ref(true);
const error = ref('');
const claimed = ref(false);

const backPath = '/shiyue';

async function load(): Promise<void> {
  loading.value = true;
  error.value = '';
  try {
    data.value = await apiGet<LandingResponse>(null, `/api/landings/${encodeURIComponent(slug)}`);
    document.title = `${data.value.campaignName} · 推广落地页`;
  } catch (err) {
    error.value = errorMessage(err);
  } finally {
    loading.value = false;
  }
}

function claim(): void {
  if (!data.value || claimed.value) return;
  claimed.value = true;
  toast('演示动作已完成：本页不会提交真实表单或收集个人信息', 'success');
}

onMounted(load);
</script>

<template>
  <div class="theme-landing landing-page">
    <header class="landing-header">
      <div class="landing-container landing-header-inner">
        <RouterLink to="/" class="landing-brand">
          <span class="landing-mark">知</span>
          <span>
            <strong>知投</strong>
            <small>三站广告联盟 · 推广落地页</small>
          </span>
        </RouterLink>
        <RouterLink :to="backPath" class="back-link">← 返回联盟站点</RouterLink>
      </div>
    </header>

    <div v-if="loading" class="landing-container landing-loading">
      <div class="skeleton landing-cover" />
      <div class="landing-loading-copy">
        <div class="skeleton landing-line short" />
        <div class="skeleton landing-title" />
        <div class="skeleton landing-line" />
        <div class="skeleton landing-line medium" />
      </div>
    </div>

    <div v-else-if="error" class="landing-container landing-error">
      <div class="landing-error-card">
        <div class="landing-eyebrow">LANDING PAGE UNAVAILABLE</div>
        <h1>这个落地页暂时找不到</h1>
        <p>{{ error }}</p>
        <div class="landing-error-actions">
          <RouterLink to="/shiyue" class="btn btn-primary">去拾页</RouterLink>
          <RouterLink to="/zhoubao" class="btn">去昼报</RouterLink>
          <RouterLink to="/shengyu" class="btn">去声屿</RouterLink>
        </div>
      </div>
    </div>

    <main v-else-if="data" class="landing-main">
      <div class="landing-container landing-grid">
        <section class="landing-copy">
          <div class="landing-eyebrow">
            <span class="landing-pill">广告落地页</span>
            <span>已审核推广素材</span>
          </div>
          <h1>{{ data.campaignName }}</h1>
          <p class="landing-lead">{{ data.title }} —— {{ data.body }}</p>
          <div class="landing-actions">
            <button type="button" class="btn btn-primary btn-lg" :disabled="claimed" @click="claim">
              {{ claimed ? '演示动作已完成 ✓' : `${data.ctaText} →` }}
            </button>
            <RouterLink :to="backPath" class="btn btn-lg btn-ghost">返回联盟站点</RouterLink>
          </div>
          <p class="landing-hint">
            这是课程演示的本地落地页：点击按钮只会模拟一次预约动作，不会提交真实表单，也不会向本站以外的服务发送个人信息。
          </p>

          <div v-if="claimed" class="landing-success" role="status">
            <span class="success-icon"><AdminIcon name="check" :size="18" /></span>
            <div>
              <strong>模拟动作已记录</strong>
              <span>真实投放中，这一步由广告主的落地页完成；本轮只验证从曝光、点击到平台跳转的链路。</span>
            </div>
          </div>

          <div class="landing-points">
            <div class="landing-point">
              <span>01</span>
              <div>
                <strong>点击由平台记录</strong>
                <small>用户点击“{{ data.ctaText }}”时，先经过平台 `/go/` 记录，再跳转到审核后保存的地址。</small>
              </div>
            </div>
            <div class="landing-point">
              <span>02</span>
              <div>
                <strong>素材与落地页经过审核</strong>
                <small>广告主修改素材、落地页或投放设置后，计划会重新进入管理员审核队列。</small>
              </div>
            </div>
            <div class="landing-point">
              <span>03</span>
              <div>
                <strong>不重复计费</strong>
                <small>每次有效曝光最多归因一次点击，点击不另行收费；未达到有效曝光条件的点击不计入点击率。</small>
              </div>
            </div>
          </div>
        </section>

        <aside class="landing-visual">
          <div class="landing-visual-card">
            <div v-if="data.imageUrl" class="landing-visual-image">
              <img :src="data.imageUrl" :alt="`${data.campaignName} 推广素材`" />
            </div>
            <div class="landing-visual-body">
              <div class="landing-ad-label">广告 · {{ data.advertiserName }}</div>
              <h2>{{ data.title }}</h2>
              <p>{{ data.body }}</p>
              <div class="landing-visual-meta">
                <span>{{ data.topicLabel }}</span>
                <span>落地页已由平台保存</span>
              </div>
            </div>
          </div>
          <div class="landing-note">
            <AdminIcon name="shield" :size="15" />
            <span>跳转地址由投放记录在决策时保存，不能通过外部参数替换。</span>
          </div>
        </aside>
      </div>
    </main>

    <footer class="landing-footer">
      <div class="landing-container landing-footer-inner">
        <span>知投 · 三站广告联盟</span>
        <span>课程演示项目 · 所有推广与落地页均为虚构示例</span>
      </div>
    </footer>
  </div>
</template>

<style scoped>
.landing-page {
  display: flex;
  flex-direction: column;
  min-height: 100vh;
}

.landing-header {
  border-bottom: 1px solid var(--line);
  background: var(--nav-bg);
  backdrop-filter: blur(14px);
}

.landing-header-inner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 20px;
  min-height: 70px;
}

.landing-brand {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  color: var(--ink);
}

.landing-mark {
  display: grid;
  place-items: center;
  width: 36px;
  height: 36px;
  border-radius: 11px;
  background: var(--accent-2);
  color: #f8f1e5;
  font-family: var(--font-serif);
  font-size: 18px;
  font-weight: 700;
}

.landing-brand strong {
  display: block;
  font-family: var(--font-display);
  font-size: 18px;
  letter-spacing: 0.1em;
  line-height: 1.15;
}

.landing-brand small {
  display: block;
  margin-top: 3px;
  color: var(--muted);
  font-size: 9px;
  letter-spacing: 0.06em;
}

.back-link {
  color: var(--ink-soft);
  font-size: 12px;
  font-weight: 600;
}

.back-link:hover {
  color: var(--accent);
}

.landing-container {
  width: min(1100px, calc(100% - 48px));
  margin-inline: auto;
}

.landing-main {
  flex: 1;
  padding: 58px 0 60px;
  background:
    radial-gradient(circle at 87% 14%, rgba(179, 87, 50, 0.14), transparent 30%),
    var(--bg);
}

.landing-grid {
  display: grid;
  grid-template-columns: minmax(0, 1.05fr) minmax(360px, 0.95fr);
  align-items: center;
  gap: 55px;
}

.landing-eyebrow {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  color: var(--muted);
  font-size: 11px;
  letter-spacing: 0.05em;
}

.landing-pill {
  padding: 4px 9px;
  border-radius: 999px;
  background: var(--accent);
  color: var(--button-ink);
  font-size: 10px;
  font-weight: 650;
  letter-spacing: 0.04em;
}

.landing-copy h1 {
  margin-top: 20px;
  font-family: var(--font-serif);
  font-size: clamp(40px, 5.3vw, 66px);
  font-weight: 700;
  line-height: 1.12;
  letter-spacing: -0.04em;
}

.landing-lead {
  margin-top: 19px;
  color: var(--ink-soft);
  font-family: var(--font-serif);
  font-size: 18px;
  line-height: 1.85;
}

.landing-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  margin-top: 28px;
}

.landing-hint {
  margin-top: 15px;
  color: var(--muted);
  font-size: 11px;
  line-height: 1.7;
}

.landing-success {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  margin-top: 20px;
  padding: 13px 14px;
  border: 1px solid color-mix(in srgb, var(--accent-2) 28%, var(--line));
  border-radius: 12px;
  background: rgba(36, 73, 57, 0.07);
  color: var(--ink-soft);
  font-size: 11.5px;
  line-height: 1.65;
}

.success-icon {
  display: grid;
  place-items: center;
  flex: 0 0 28px;
  width: 28px;
  height: 28px;
  border-radius: 50%;
  background: var(--accent-2);
  color: #f8f1e5;
}

.landing-success strong {
  display: block;
  margin-bottom: 2px;
  color: var(--ink);
  font-size: 12px;
}

.landing-points {
  display: grid;
  gap: 0;
  margin-top: 35px;
  border-top: 1px solid var(--line);
}

.landing-point {
  display: flex;
  gap: 15px;
  padding: 15px 0;
  border-bottom: 1px solid var(--line);
}

.landing-point > span {
  flex: 0 0 28px;
  color: var(--accent);
  font-family: var(--font-mono);
  font-size: 10px;
  font-weight: 600;
  padding-top: 2px;
}

.landing-point strong {
  display: block;
  color: var(--ink-soft);
  font-size: 12.5px;
  font-weight: 650;
}

.landing-point small {
  display: block;
  margin-top: 4px;
  color: var(--muted);
  font-size: 11px;
  line-height: 1.65;
}

.landing-visual-card {
  overflow: hidden;
  border: 1px solid var(--line);
  border-radius: 22px;
  background: var(--surface);
  box-shadow: 16px 26px 58px -34px rgba(38, 27, 15, 0.55);
  transform: rotate(1.3deg);
}

.landing-visual-image img {
  width: 100%;
  aspect-ratio: 16 / 9;
  object-fit: cover;
}

.landing-visual-body {
  padding: 21px 22px 20px;
}

.landing-ad-label {
  color: var(--accent);
  font-size: 9px;
  font-weight: 650;
  letter-spacing: 0.06em;
}

.landing-visual-body h2 {
  margin-top: 9px;
  font-family: var(--font-serif);
  font-size: 25px;
  line-height: 1.35;
}

.landing-visual-body p {
  margin-top: 9px;
  color: var(--muted);
  font-size: 12.5px;
  line-height: 1.75;
}

.landing-visual-meta {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  margin-top: 16px;
  padding-top: 12px;
  border-top: 1px solid var(--line);
  color: var(--muted);
  font-size: 10px;
}

.landing-note {
  display: flex;
  align-items: flex-start;
  gap: 7px;
  margin: 20px 9px 0;
  color: var(--muted);
  font-size: 10px;
  line-height: 1.6;
}

.landing-note svg {
  flex: 0 0 auto;
  margin-top: 1px;
  color: var(--accent-2);
}

.landing-footer {
  border-top: 1px solid var(--line);
  background: var(--surface);
}

.landing-footer-inner {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 8px 20px;
  padding: 17px 0 19px;
  color: var(--muted);
  font-size: 10px;
}

.landing-loading {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 50px;
  align-items: center;
  flex: 1;
  padding: 65px 0;
}

.landing-cover {
  aspect-ratio: 16 / 10;
  border-radius: 20px;
}

.landing-loading-copy {
  display: grid;
  gap: 15px;
}

.landing-line {
  height: 14px;
  width: 83%;
}

.landing-line.short {
  width: 25%;
}

.landing-line.medium {
  width: 55%;
}

.landing-title {
  height: 65px;
  width: 91%;
}

.landing-error {
  flex: 1;
  display: grid;
  place-items: center;
  padding: 70px 0;
}

.landing-error-card {
  width: min(580px, 100%);
  padding: 45px 38px;
  border: 1px solid var(--line);
  border-radius: 25px;
  background: var(--surface);
  text-align: center;
}

.landing-eyebrow {
  color: var(--accent);
  font-family: var(--font-mono);
  font-size: 10px;
  letter-spacing: 0.14em;
}

.landing-error-card h1 {
  margin-top: 14px;
  font-family: var(--font-serif);
  font-size: 35px;
}

.landing-error-card p {
  margin-top: 12px;
  color: var(--muted);
  font-size: 13px;
  line-height: 1.7;
}

.landing-error-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 8px;
  margin-top: 23px;
}

@media (max-width: 900px) {
  .landing-grid {
    grid-template-columns: 1fr;
    gap: 38px;
  }

  .landing-visual-card {
    max-width: 500px;
    transform: rotate(0deg);
  }

  .landing-loading {
    grid-template-columns: 1fr;
    gap: 25px;
  }
}

@media (max-width: 600px) {
  .landing-container {
    width: calc(100% - 32px);
  }

  .landing-main {
    padding: 36px 0 40px;
  }

  .landing-copy h1 {
    font-size: clamp(38px, 10vw, 48px);
  }

  .landing-lead {
    font-size: 16px;
  }

  .landing-visual-card {
    border-radius: 18px;
  }

  .landing-error-card {
    padding: 32px 21px;
  }
}
</style>
