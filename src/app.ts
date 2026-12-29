import {createApp} from 'vue';
import '../styles.css';
import AppVue from './components/App.vue';
import {i18n} from '/src/core/i18n';
import {loadWebMcpRuntime} from '/src/core/webmcp/webmcp-loader';

createApp(AppVue).use(i18n).mount('#lopaka_app');
void loadWebMcpRuntime().catch((error) => console.warn('Failed to load WebMCP runtime:', error));
