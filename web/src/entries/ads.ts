import { createApp } from 'vue';
import App from '../App.vue';
import { createAdsRouter } from '../router';
import '../styles/base.css';
import '../styles/admin.css';

createApp(App).use(createAdsRouter()).mount('#app');
