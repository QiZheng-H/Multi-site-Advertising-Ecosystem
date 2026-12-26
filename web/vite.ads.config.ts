import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';

const webSourceDir = path.dirname(fileURLToPath(import.meta.url));
const workspaceRoot = path.resolve(webSourceDir, '..');
const root = path.resolve(workspaceRoot, 'apps', 'ads', 'web');
const envDir = workspaceRoot;

export default defineConfig({
  root,
  envDir,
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
    port: 5170,
    fs: { allow: [workspaceRoot] },
    proxy: {
      '/api': 'http://127.0.0.1:3000',
    },
  },
  build: {
    outDir: path.resolve(root, 'dist'),
    emptyOutDir: true,
    sourcemap: false,
  },
});
