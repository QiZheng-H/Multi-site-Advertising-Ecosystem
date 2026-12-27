<script setup lang="ts">
import { computed, ref } from 'vue';
import type { ContentSite } from '../lib/format';
import BililiShell from './shells/BililiShell.vue';
import TaobaoShell from './shells/TaobaoShell.vue';
import WeiboShell from './shells/WeiboShell.vue';
import PersonalizationPanel from './PersonalizationPanel.vue';

const props = defineProps<{ site: ContentSite }>();
const showPersonalization = ref(false);

const shells = {
  taobaobao: TaobaoShell,
  bilili: BililiShell,
  weibobo: WeiboShell,
};
const activeShell = computed(() => shells[props.site]);
</script>

<template>
  <component
    :is="activeShell"
    :key="props.site"
    :site="props.site"
    @open-preferences="showPersonalization = true"
  >
    <slot />
  </component>
  <PersonalizationPanel v-model="showPersonalization" :site="props.site" />
</template>
