/** 打包時產生 sw.js：列出所有檔案，版本號由內容算出，內容一變瀏覽器就知道有新版。不依賴外部套件。 */
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Plugin } from 'vite';

export interface BuiltFile {
  readonly name: string;
  readonly content: string | Uint8Array;
}

export function serviceWorkerSource(template: string, files: readonly BuiltFile[]): string {
  const sorted = [...files].sort((a, b) => (a.name < b.name ? -1 : 1));
  const hash = createHash('sha256').update(template);
  for (const { name, content } of sorted) hash.update(name).update(content);
  const list = sorted.map((file) => `./${file.name}`);
  return [
    `const VERSION = ${JSON.stringify(hash.digest('hex').slice(0, 16))};`,
    `const FILES = ${JSON.stringify(list)};`,
    template,
  ].join('\n');
}

export function offline(): Plugin {
  let publicDir = '';
  return {
    name: 'offline',
    apply: 'build',
    // 要排在 Vite 產生 index.html 之後
    enforce: 'post',
    configResolved(config) {
      publicDir = config.publicDir;
    },
    generateBundle(_, bundle) {
      const files: BuiltFile[] = Object.values(bundle).map((item) => ({
        name: item.fileName,
        content: item.type === 'chunk' ? item.code : item.source,
      }));
      // public/ 裡的檔案由 Vite 直接複製，不在 bundle 裡；目前只有一層
      for (const name of publicDir ? readdirSync(publicDir) : []) {
        files.push({ name, content: readFileSync(join(publicDir, name)) });
      }
      const template = readFileSync(new URL('./sw.js', import.meta.url), 'utf8');
      this.emitFile({
        type: 'asset',
        fileName: 'sw.js',
        source: serviceWorkerSource(template, files),
      });
    },
  };
}
