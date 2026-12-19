<script setup lang="ts">
import { computed } from 'vue';

const props = defineProps<{ name: string; size?: number }>();

const ICONS: Record<string, string> = {
  dashboard:
    '<rect x="3" y="3" width="7.5" height="7.5" rx="1.6"/><rect x="13.5" y="3" width="7.5" height="7.5" rx="1.6"/><rect x="3" y="13.5" width="7.5" height="7.5" rx="1.6"/><rect x="13.5" y="13.5" width="7.5" height="7.5" rx="1.6"/>',
  lab: '<path d="M9.2 3h5.6"/><path d="M10 3v6.4l-5 8.2A2 2 0 0 0 6.7 21h10.6a2 2 0 0 0 1.7-3.4l-5-8.2V3"/><path d="M7.4 15h9.2"/>',
  campaigns: '<path d="m12 3 9 4.5-9 4.5-9-4.5L12 3Z"/><path d="m3 12 9 4.5 9-4.5"/><path d="m3 16.5 9 4.5 9-4.5"/>',
  reviews: '<path d="M8 4h8"/><rect x="4" y="4" width="16" height="17" rx="2.4"/><path d="m8.5 12 2.5 2.5 4.8-5"/>',
  sites: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3c2.6 2.5 4 5.5 4 9s-1.4 6.5-4 9c-2.6-2.5-4-5.5-4-9s1.4-6.5 4-9Z"/>',
  reports: '<path d="M4 20V10"/><path d="M10 20V4"/><path d="M16 20v-7"/><path d="M22 20H2"/>',
  decisions: '<path d="M8 6h13"/><path d="M8 12h13"/><path d="M8 18h13"/><circle cx="3.5" cy="6" r="1"/><circle cx="3.5" cy="12" r="1"/><circle cx="3.5" cy="18" r="1"/>',
  plus: '<path d="M12 5v14"/><path d="M5 12h14"/>',
  menu: '<path d="M4 7h16"/><path d="M4 12h16"/><path d="M4 17h16"/>',
  close: '<path d="m6 6 12 12"/><path d="M18 6 6 18"/>',
  logout: '<path d="M9 4H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4"/><path d="m15 16 4-4-4-4"/><path d="M19 12H9"/>',
  arrow: '<path d="M5 12h14"/><path d="m13 6 6 6-6 6"/>',
  chevron: '<path d="m9 6 6 6-6 6"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.2 2"/>',
  eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="2.7"/>',
  click: '<path d="m5 3 6.5 17 2.2-6.3L20 11.5 5 3Z"/>',
  coins: '<circle cx="9" cy="9" r="5.5"/><path d="M15.5 6.6a5.5 5.5 0 1 1-5.2 8.8"/><path d="M9 6.8v4.4"/><path d="M7.5 8.2h3"/><path d="M7.5 10.6h3"/>',
  wallet: '<path d="M3.5 7.5A2.5 2.5 0 0 1 6 5h12.5A2.5 2.5 0 0 1 21 7.5v9A2.5 2.5 0 0 1 18.5 19H6a2.5 2.5 0 0 1-2.5-2.5v-9Z"/><path d="M3.5 8.5h17.5"/><circle cx="16.5" cy="13.5" r="1"/>',
  shield: '<path d="M12 3 4.5 6v5.5c0 4.6 3.1 7.7 7.5 9.5 4.4-1.8 7.5-4.9 7.5-9.5V6L12 3Z"/><path d="m8.8 12 2.2 2.2 4.3-4.5"/>',
  users: '<circle cx="9" cy="8" r="3.4"/><path d="M2.8 20c.3-3.2 2.8-5 6.2-5s5.9 1.8 6.2 5"/><path d="M16 5.2a3.2 3.2 0 0 1 0 6.2"/><path d="M17.3 15.2c2.2.4 3.6 1.9 3.9 4.3"/>',
  target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.7-3.7"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7"/>',
  calendar: '<rect x="3.5" y="5" width="17" height="16" rx="2.4"/><path d="M8 3v4"/><path d="M16 3v4"/><path d="M3.5 10h17"/>',
  pause: '<path d="M8.5 5v14"/><path d="M15.5 5v14"/>',
  play: '<path d="m8 5 11 7-11 7V5Z"/>',
  refresh: '<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/>',
  external: '<path d="M14 4h6v6"/><path d="M20 4 10 14"/><path d="M9 5H5a1 1 0 0 0-1 1v13a1 1 0 0 0 1 1h13a1 1 0 0 0 1-1v-4"/>',
};

const markup = computed(() => ICONS[props.name] || '');
</script>

<template>
  <svg
    :width="size || 18"
    :height="size || 18"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.65"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
    class="admin-icon"
    v-html="markup"
  />
</template>

<style scoped>
.admin-icon {
  flex: 0 0 auto;
}
</style>
