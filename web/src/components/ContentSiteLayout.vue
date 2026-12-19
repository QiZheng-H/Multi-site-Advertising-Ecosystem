<script setup lang="ts">
import { computed } from 'vue';
import { useRoute } from 'vue-router';
import type { ContentSite } from '../lib/format';
import SiteShell from './SiteShell.vue';

const route = useRoute();
const site = computed(() => route.meta.context as ContentSite);
</script>

<template>
  <SiteShell :site="site">
    <RouterView :key="route.fullPath" />
  </SiteShell>
</template>
