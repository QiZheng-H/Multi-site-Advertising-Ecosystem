import { createApp } from 'vue';
import App from '../App.vue';
import { createContentRouter } from '../router';
import '../styles/base.css';
import '../styles/admin.css';

createApp(App).use(createContentRouter('taobaobao')).mount('#app');
