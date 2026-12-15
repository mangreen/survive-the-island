import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { csp } from './pwa/csp.ts';
import { offline } from './pwa/plugin.ts';

export default defineConfig({
  // GitHub Pages 的網址有子路徑（/survive-the-island/），打包時用 PAGES_BASE 指定；平常是 /
  base: process.env.PAGES_BASE ?? '/',
  plugins: [react(), csp(), offline()],
  // three.js 另外一包，改遊戲程式時瀏覽器不用重抓它；
  // 它是 3D 遊戲的必要依賴，門檻放寬到能抓出異常成長即可
  build: {
    chunkSizeWarningLimit: 900,
    rolldownOptions: {
      output: {
        codeSplitting: { groups: [{ name: 'three', test: /node_modules[\\/].*three/ }] },
      },
    },
  },
  server: {
    port: 5173,
    strictPort: true,
    // Docker Desktop for Mac 的 bind mount 可能收不到檔案變更事件，容器內改用輪詢
    watch: process.env.VITE_USE_POLLING === 'true' ? { usePolling: true, interval: 500 } : {},
  },
});
