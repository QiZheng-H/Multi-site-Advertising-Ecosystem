<script setup lang="ts">
import { SITE_ORIGINS } from '../lib/siteConfig';
</script>

<template>
  <div class="theme-taobaobao not-found">
    <div class="not-found-card">
      <div class="not-found-code">404</div>
      <div class="not-found-kicker">LOST BETWEEN PAGES</div>
      <h1>这一页还没有被写下</h1>
      <p>你访问的地址不存在，或内容已经被移走。可以回到联盟的任意一个站点继续浏览。</p>
      <div class="not-found-links">
        <a class="btn btn-primary" :href="`${SITE_ORIGINS.taobaobao}/`">去淘宝宝逛商品</a>
        <a class="btn" :href="`${SITE_ORIGINS.weibobo}/`">去微博博读图文</a>
        <a class="btn" :href="`${SITE_ORIGINS.bilili}/`">去bilili看视频</a>
      </div>
    </div>
  </div>
</template>

<style scoped>
.not-found {
  display: grid;
  place-items: center;
  min-height: 100vh;
  padding: 28px;
}

.not-found-card {
  width: min(680px, 100%);
  padding: 52px 48px;
  border: 1px solid var(--line);
  border-radius: 30px;
  background: var(--surface);
  box-shadow: var(--shadow);
  text-align: center;
}

.not-found-code {
  color: var(--accent);
  font-family: var(--font-serif);
  font-size: clamp(70px, 14vw, 130px);
  font-weight: 700;
  line-height: 0.9;
  letter-spacing: -0.04em;
}

.not-found-kicker {
  margin-top: 24px;
  color: var(--muted);
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.2em;
}

.not-found-card h1 {
  margin-top: 12px;
  font-family: var(--font-display);
  font-size: clamp(27px, 4vw, 38px);
  line-height: 1.3;
}

.not-found-card p {
  max-width: 470px;
  margin: 16px auto 0;
  color: var(--ink-soft);
  font-size: 14px;
  line-height: 1.8;
}

.not-found-links {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 10px;
  margin-top: 30px;
}

@media (max-width: 560px) {
  .not-found-card {
    padding: 38px 24px;
  }
}
</style>
