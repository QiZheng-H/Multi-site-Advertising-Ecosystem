<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import type { ContentSite } from '../lib/format';
import type { InterestProfileResponse, User } from '../types';
import { apiGet, apiPut, errorMessage } from '../lib/api';
import { authStore, updateUserForContext } from '../lib/auth';
import { SITE_CONFIG } from '../lib/siteConfig';
import { toast } from '../lib/toast';

const props = defineProps<{ modelValue: boolean; site: ContentSite }>();
const emit = defineEmits<{
  (event: 'update:modelValue', value: boolean): void;
  (event: 'updated'): void;
}>();

const loading = ref(false);
const saving = ref(false);
const clearing = ref(false);
const confirmClear = ref(false);
const error = ref('');
const profile = ref<InterestProfileResponse | null>(null);

const session = computed(() => authStore.contexts[props.site].session);
const user = computed<User | null>(() => session.value?.user || null);
const themeClass = computed(() => SITE_CONFIG[props.site].themeClass);
const active = computed(() => Boolean(user.value?.personalizationEnabled) && Boolean(profile.value?.enabled));
const topicsWithData = computed(() => {
  const topics = profile.value?.topics || [];
  return [...topics].filter((topic) => topic.raw > 0).sort((a, b) => b.raw - a.raw);
});
const maxRaw = computed(() => Math.max(1, ...topicsWithData.value.map((topic) => topic.raw)));

const behaviorRules = [
  { label: '图书试读或新闻正文在前台有效阅读 20 秒', points: '+1', note: '同一内容每日一次' },
  { label: '新闻正文读到 90% 且有效阅读满 20 秒', points: '+2', note: '在同一篇有效阅读基础上' },
  { label: '播客实际播放达到单集时长的 50%', points: '+3', note: '拖动进度条不增加播放时长' },
  { label: '收藏任意内容', points: '+4', note: '取消收藏时移除原贡献' },
];

async function loadProfile(): Promise<void> {
  if (!user.value) return;
  loading.value = true;
  error.value = '';
  try {
    profile.value = await apiGet<InterestProfileResponse>(props.site, '/api/me/interest');
  } catch (err) {
    error.value = errorMessage(err);
  } finally {
    loading.value = false;
  }
}

function close(): void {
  emit('update:modelValue', false);
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') close();
}

watch(
  () => props.modelValue,
  async (isOpen) => {
    if (!isOpen) {
      confirmClear.value = false;
      return;
    }
    confirmClear.value = false;
    await loadProfile();
  },
);

watch(
  () => props.modelValue,
  (isOpen) => {
    if (isOpen) {
      window.addEventListener('keydown', onKeydown);
      document.body.style.overflow = 'hidden';
    } else {
      window.removeEventListener('keydown', onKeydown);
      document.body.style.overflow = '';
    }
  },
);

watch(
  () => user.value?.consentVersion,
  async () => {
    if (props.modelValue && user.value) await loadProfile();
  },
);

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown);
  document.body.style.overflow = '';
});

async function toggle(): Promise<void> {
  if (saving.value || !user.value) return;
  saving.value = true;
  error.value = '';
  try {
    const next = !user.value.personalizationEnabled;
    const result = await apiPut<{ user: User; consentVersion: number; enabled: boolean }>(
      props.site,
      '/api/me/personalization',
      { enabled: next },
    );
    updateUserForContext(props.site, result.user);
    toast(next ? '已开启跨站个性化，之后的有效行为会汇入统一兴趣画像' : '已关闭跨站个性化，之后的广告请求不再读取兴趣画像', 'success');
    await loadProfile();
    emit('updated');
  } catch (err) {
    error.value = errorMessage(err);
  } finally {
    saving.value = false;
  }
}

async function clearHistory(): Promise<void> {
  if (clearing.value || !user.value) return;
  clearing.value = true;
  error.value = '';
  try {
    const result = await apiPut<{ user: User; cleared: boolean; consentVersion: number }>(
      props.site,
      '/api/me/personalization',
      { clearHistory: true },
    );
    updateUserForContext(props.site, result.user);
    confirmClear.value = false;
    toast('历史偏好已清除：行为、兴趣贡献与收藏均已移除，旧事件失效', 'success');
    await loadProfile();
    emit('updated');
  } catch (err) {
    error.value = errorMessage(err);
  } finally {
    clearing.value = false;
  }
}
</script>

<template>
  <Teleport to="body">
    <Transition name="pref">
      <div v-if="modelValue" class="pref-layer" :class="themeClass" role="dialog" aria-modal="true" aria-label="跨站个性化设置">
        <div class="pref-scrim" @click="close" />
        <aside class="pref-panel">
          <header class="pref-head">
            <div>
              <div class="pref-eyebrow">PRIVACY &amp; PERSONALIZATION</div>
              <h2>跨站个性化</h2>
            </div>
            <button type="button" class="icon-btn" aria-label="关闭偏好设置" @click="close">×</button>
          </header>

          <div v-if="user" class="pref-scroll">
            <p class="pref-lead">
              同一联盟账号下，拾页、昼报、声屿会把你的有效内容行为汇入统一兴趣画像，让另一个站点的广告更贴近你最近读到的内容。
            </p>

            <section class="pref-card">
              <div class="pref-card-head">
                <div>
                  <strong>跨站个性化</strong>
                  <p>当前{{ user.personalizationEnabled ? '已开启' : '未开启' }} · 参与站点：拾页 · 昼报 · 声屿</p>
                </div>
                <button
                  type="button"
                  class="switch"
                  role="switch"
                  :aria-checked="user.personalizationEnabled"
                  :disabled="saving"
                  @click="toggle"
                >
                  <span class="switch-knob" />
                </button>
              </div>
              <div class="pref-note" :class="{ 'is-off': !user.personalizationEnabled }">
                <template v-if="user.personalizationEnabled">
                  开启时，下一次跨站广告请求会读取你的兴趣画像；首页和广告曝光本身不会被记入兴趣。你可以随时关闭，或清除历史偏好。
                </template>
                <template v-else>
                  关闭后，下一次广告请求立即只按当前页面主题匹配，行为不再写入兴趣画像；频次上限仅在本站会话内生效。
                </template>
              </div>
            </section>

            <section class="pref-card">
              <div class="pref-card-title">
                <span>哪些行为会影响推荐</span>
                <small>30 天窗口 · 7 天半衰期</small>
              </div>
              <ul class="rule-list">
                <li v-for="rule in behaviorRules" :key="rule.label">
                  <span class="rule-point">{{ rule.points }}</span>
                  <span class="rule-text">{{ rule.label }}<small>{{ rule.note }}</small></span>
                </li>
              </ul>
              <p class="pref-footnote">
                行为贡献 = 行为分值 × 0.5<sup>距今天数 ÷ 7</sup>；主题兴趣 = 原始分 S ÷ (4 + 全部主题原始分)。广告曝光、点击与页面刷新不增加兴趣。
              </p>
            </section>

            <section class="pref-card">
              <div class="pref-card-title">
                <span>当前画像</span>
                <small v-if="profile">{{ profile.todayDate }} · 原始分合计 {{ (profile.totalRaw || 0).toFixed(2) }}</small>
              </div>
              <div v-if="error" class="inline-error">{{ error }}</div>
              <div v-else-if="loading" class="pref-loading"><span class="spinner" /> 正在读取画像…</div>
              <template v-else-if="active">
                <div v-if="topicsWithData.length" class="topic-bars">
                  <div v-for="topic in topicsWithData" :key="topic.id" class="topic-bar-row">
                    <div class="topic-bar-head">
                      <span>{{ topic.label }}</span>
                      <span class="topic-bar-value">兴趣 {{ topic.interest.toFixed(2) }}</span>
                    </div>
                    <div class="topic-bar-track">
                      <div class="topic-bar-fill" :style="{ width: `${(topic.raw / maxRaw) * 100}%` }" />
                    </div>
                    <div class="topic-bar-meta">
                      原始分 {{ topic.raw.toFixed(2) }} ·
                      <span v-for="(site, index) in topic.bySite" :key="site.siteId">
                        {{ index > 0 ? ' + ' : '' }}{{ site.siteName }} {{ site.raw.toFixed(2) }}
                      </span>
                    </div>
                  </div>
                </div>
                <p v-else class="pref-empty">
                  还没有有效行为。去试读一本书、读完一篇新闻，或听完半集播客吧。
                </p>
                <div class="pref-domain">
                  <span class="pref-domain-title">服务端确认的身份</span>
                  账号 #{{ user.id }} · 各站登录会话相互独立 · 授权版本 v{{ user.consentVersion }}
                </div>
              </template>
              <p v-else class="pref-empty">
                个性化关闭期间不读取画像。重新开启后，会恢复此前保留的历史画像；此期间产生的行为不会计入。
              </p>
            </section>

            <section class="pref-card pref-danger-zone">
              <div class="pref-card-title">
                <span>清除历史偏好</span>
              </div>
              <p>
                清除会删除三站的有效行为、兴趣贡献和收藏，并将授权版本 +1，使延迟到达的旧事件失效。广告曝光与扣费流水用于对账，不会被清除。
              </p>
              <template v-if="!confirmClear">
                <button type="button" class="btn btn-sm clear-btn" :disabled="clearing || loading" @click="confirmClear = true">
                  我想清除历史偏好
                </button>
              </template>
              <div v-else class="clear-confirm">
                <strong>这一次清除不可恢复，确定继续？</strong>
                <div class="clear-actions">
                  <button type="button" class="btn btn-sm btn-danger" :disabled="clearing" @click="clearHistory">
                    {{ clearing ? '正在清除…' : '确认清除行为、兴趣与收藏' }}
                  </button>
                  <button type="button" class="btn btn-sm btn-ghost" :disabled="clearing" @click="confirmClear = false">
                    先不清除
                  </button>
                </div>
              </div>
            </section>
          </div>

          <div v-else class="pref-unauth">
            <p>登录后才能管理跨站个性化。</p>
            <RouterLink :to="SITE_CONFIG[site].loginPath" class="btn btn-primary" @click="close">去登录</RouterLink>
          </div>

          <footer class="pref-foot">
            <span>知投 · 三站广告联盟</span>
            <button type="button" class="btn btn-sm btn-ghost" @click="close">完成</button>
          </footer>
        </aside>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.pref-layer {
  position: fixed;
  inset: 0;
  z-index: 200;
  color: var(--ink);
}

.pref-scrim {
  position: absolute;
  inset: 0;
  background: rgba(8, 13, 11, 0.54);
  backdrop-filter: blur(6px);
}

.pref-panel {
  position: absolute;
  top: 0;
  right: 0;
  bottom: 0;
  display: flex;
  flex-direction: column;
  width: min(490px, 100vw);
  background: var(--surface);
  box-shadow: -30px 0 80px -30px rgba(0, 0, 0, 0.55);
  border-left: 1px solid var(--line);
}

.pref-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 20px;
  padding: 26px 26px 18px;
  border-bottom: 1px solid var(--line);
}

.pref-eyebrow {
  margin-bottom: 6px;
  color: var(--accent);
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.16em;
}

.pref-head h2 {
  font-family: var(--font-display);
  font-size: 28px;
  line-height: 1.2;
  letter-spacing: -0.01em;
}

.icon-btn {
  display: grid;
  place-items: center;
  flex: 0 0 auto;
  width: 38px;
  height: 38px;
  border: 1px solid var(--line);
  border-radius: 50%;
  background: transparent;
  color: inherit;
  font-size: 23px;
  line-height: 1;
}

.icon-btn:hover {
  background: var(--accent-soft);
  border-color: var(--accent);
}

.pref-scroll {
  flex: 1;
  overflow-y: auto;
  padding: 20px 26px 6px;
}

.pref-lead {
  margin-bottom: 18px;
  font-size: 13px;
  line-height: 1.75;
  color: var(--ink-soft);
}

.pref-card {
  margin-bottom: 14px;
  padding: 17px;
  border: 1px solid var(--line);
  border-radius: 16px;
  background: var(--surface-2);
}

.pref-card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 18px;
}

.pref-card strong {
  font-size: 15px;
}

.pref-card p {
  margin-top: 5px;
  color: var(--muted);
  font-size: 12px;
  line-height: 1.65;
}

.pref-note {
  margin-top: 13px;
  padding: 10px 12px;
  border-left: 2px solid var(--accent);
  border-radius: 0 8px 8px 0;
  background: var(--accent-soft);
  color: var(--ink-soft);
  font-size: 12px;
  line-height: 1.7;
}

.pref-note.is-off {
  border-left-color: var(--muted);
  background: var(--line);
  color: var(--muted);
}

.switch {
  flex: 0 0 auto;
  position: relative;
  width: 48px;
  height: 27px;
  padding: 0;
  border: 0;
  border-radius: 999px;
  background: var(--line-strong);
  transition: background 0.25s var(--ease);
}

.switch[aria-checked="true"] {
  background: var(--accent);
}

.switch-knob {
  position: absolute;
  top: 3px;
  left: 3px;
  width: 21px;
  height: 21px;
  border-radius: 50%;
  background: var(--surface);
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.2);
  transition: transform 0.25s var(--ease);
}

.switch[aria-checked="true"] .switch-knob {
  transform: translateX(21px);
}

.switch:disabled {
  opacity: 0.6;
}

.pref-card-title {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 11px;
  font-size: 14px;
  font-weight: 700;
}

.pref-card-title small {
  color: var(--muted);
  font-size: 11px;
  font-weight: 500;
}

.rule-list {
  display: grid;
  gap: 8px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.rule-list li {
  display: flex;
  align-items: flex-start;
  gap: 10px;
}

.rule-point {
  flex: 0 0 35px;
  padding: 2px 0;
  border-radius: 7px;
  background: var(--surface);
  color: var(--accent-2);
  font-family: var(--font-mono);
  font-size: 11px;
  font-weight: 700;
  text-align: center;
}

.rule-text {
  color: var(--ink-soft);
  font-size: 12.5px;
  line-height: 1.45;
}

.rule-text small {
  display: block;
  color: var(--muted);
  font-size: 11px;
  line-height: 1.5;
}

.pref-footnote {
  margin-top: 12px !important;
  color: var(--muted) !important;
  font-size: 11px !important;
  line-height: 1.7 !important;
}

.pref-footnote sup {
  font-family: var(--font-mono);
  font-size: 9px;
}

.pref-loading {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--muted);
  font-size: 12px;
}

.topic-bar-row {
  padding: 8px 0;
}

.topic-bar-row + .topic-bar-row {
  border-top: 1px dashed var(--line);
}

.topic-bar-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
  font-size: 13px;
  font-weight: 650;
}

.topic-bar-value {
  color: var(--accent);
  font-family: var(--font-mono);
  font-size: 11px;
  font-weight: 600;
}

.topic-bar-track {
  height: 5px;
  margin: 7px 0 6px;
  overflow: hidden;
  border-radius: 999px;
  background: var(--line);
}

.topic-bar-fill {
  height: 100%;
  border-radius: inherit;
  background: linear-gradient(90deg, var(--accent), var(--accent-2));
}

.topic-bar-meta {
  color: var(--muted);
  font-size: 11px;
  line-height: 1.6;
}

.pref-empty {
  margin: 0 !important;
  padding: 12px;
  border-radius: 9px;
  background: var(--surface);
  color: var(--muted) !important;
}

.pref-domain {
  margin-top: 12px;
  padding-top: 10px;
  border-top: 1px dashed var(--line);
  color: var(--muted);
  font-size: 11px;
  line-height: 1.7;
}

.pref-domain-title {
  display: block;
  margin-bottom: 2px;
  color: var(--ink-soft);
  font-weight: 650;
}

.pref-danger-zone {
  border-color: color-mix(in srgb, var(--danger, #b4493b) 28%, var(--line));
}

.pref-danger-zone > p {
  margin-bottom: 11px;
}

.clear-btn {
  border-color: color-mix(in srgb, #b4493b 40%, var(--line));
  color: #a1392b;
}

.clear-confirm {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding-top: 4px;
  color: var(--ink-soft);
  font-size: 12px;
}

.clear-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.pref-unauth {
  display: grid;
  place-items: center;
  gap: 16px;
  flex: 1;
  padding: 40px;
  color: var(--muted);
  font-size: 13px;
}

.pref-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 13px 26px;
  border-top: 1px solid var(--line);
  color: var(--muted);
  font-size: 11px;
  letter-spacing: 0.04em;
}

.pref-enter-active,
.pref-leave-active {
  transition: opacity 0.25s ease;
}

.pref-enter-active .pref-panel,
.pref-leave-active .pref-panel {
  transition: transform 0.32s var(--ease);
}

.pref-enter-from,
.pref-leave-to {
  opacity: 0;
}

.pref-enter-from .pref-panel,
.pref-leave-to .pref-panel {
  transform: translateX(100%);
}

@media (max-width: 640px) {
  .pref-panel {
    width: 100vw;
  }

  .pref-head {
    padding: 22px 20px 15px;
  }

  .pref-scroll {
    padding: 16px 20px 4px;
  }

  .pref-foot {
    padding: 12px 20px;
  }
}
</style>
