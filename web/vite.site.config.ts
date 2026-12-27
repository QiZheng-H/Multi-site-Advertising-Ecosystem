import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';

const webSourceDir = path.dirname(fileURLToPath(import.meta.url));
const workspaceRoot = path.resolve(webSourceDir, '..');
const BACKEND_PORTS: Record<string, number> = { taobaobao: 3001, bilili: 3002, weibobo: 3003 };
const DEV_PORTS: Record<string, number> = { taobaobao: 5171, bilili: 5172, weibobo: 5173 };

export default defineConfig(({ mode }) => {
  if (!BACKEND_PORTS[mode]) {
    throw new Error('请使用 --mode taobaobao|bilili|weibobo 构建/启动对应会员站前端');
  }
  const root = path.resolve(workspaceRoot, 'apps', mode, 'web');
  return {
    root,
    envDir: workspaceRoot,
    publicDir: path.resolve(webSourceDir, 'public'),
    resolve: {
      alias: {
        vue: path.resolve(webSourceDir, 'node_modules/vue'),
        'vue-router': path.resolve(webSourceDir, 'node_modules/vue-router'),
      },
      dedupe: ['vue', 'vue-router'],
    },
    plugins: [vue()],
    server: {
      host: '127.0.0.1',
      port: DEV_PORTS[mode],
      fs: { allow: [workspaceRoot] },
      proxy: {
        '/api': `http://127.0.0.1:${BACKEND_PORTS[mode]}`,
      },
    },
    build: {
      outDir: path.resolve(root, 'dist'),
      emptyOutDir: true,
      sourcemap: false,
    },
  };
});
