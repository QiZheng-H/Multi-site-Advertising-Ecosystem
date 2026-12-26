import { createApp } from 'vue';
import App from '../App.vue';
import { createContentRouter } from '../router';
import '../styles/base.css';
import '../styles/admin.css';
import type { ContentSite } from '../types';

export function mountContentSite(site: ContentSite): void {
  createApp(App).use(createContentRouter(site)).mount('#app');
}
