<script setup lang="ts">
import { computed } from 'vue';
import type { ContentSite } from '../lib/format';
import { authStore } from '../lib/auth';

const props = defineProps<{ site: ContentSite }>();
const emit = defineEmits<{ (event: 'open-preferences'): void }>();

const user = computed(() => authStore.contexts[props.site].session?.user || null);
const visible = computed(
  () => Boolean(user.value) && user.value?.role === 'reader' && !user.value?.personalizationEnabled,
);
</script>

<template>
  <div v-if="visible" class="consent-strip" role="status">
    <span class="consent-dot" aria-hidden="true" />
    <span>跨站个性化未开启，当前只按页面主题推荐内容。</span>
    <button type="button" class="consent-link" @click="emit('open-preferences')">了解并开启 →</button>
  </div>
</template>

<style scoped>
.consent-strip {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  min-height: 38px;
  padding: 7px 20px;
  border-bottom: 1px solid var(--line);
  background: var(--accent-soft);
  color: var(--ink-soft);
  font-family: var(--font-sans);
  font-size: 12px;
  line-height: 1.5;
}

.consent-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--accent);
}

.consent-link {
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--accent-strong);
  font: inherit;
  font-weight: 700;
}

@media (max-width: 640px) {
  .consent-strip {
    flex-wrap: wrap;
    padding-inline: 14px;
    text-align: center;
  }
}
</style>
