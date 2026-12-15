/* global URL */
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));

const three = resolve(here, '../../apps/web/node_modules/three');

/** 美術樣張：只在沙盒用，打包結果不進網站（不 import vite，這個目錄找不到它） */
export default {
  root: here,
  resolve: {
    alias: [
      { find: /^three\/addons\//, replacement: `${three}/examples/jsm/` },
      { find: /^three$/, replacement: `${three}/build/three.module.js` },
    ],
  },
  build: { chunkSizeWarningLimit: 2000 },
};
