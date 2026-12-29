/**
 * macOS 的檔案系統不分大小寫：`DevSink.tsx` 和 `devSink.ts` 同時存在時，
 * `import './DevSink'` 在 make dev 會抓到錯的那個，畫面一片白（12-29 發生過）。
 * 所以同一個資料夾裡不能有只差大小寫的檔名（不看副檔名）。
 */
import { readdirSync, statSync } from 'node:fs';
import { join, parse } from 'node:path';
import { describe, expect, it } from 'vitest';

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}

describe('檔名', () => {
  it('同一個資料夾裡沒有只差大小寫的模組（不看副檔名）', () => {
    const seen = new Map<string, string>();
    const clashes: string[] = [];
    for (const file of walk(__dirname)) {
      const { dir, name } = parse(file);
      // 測試檔不會被 import，不算
      if (name.endsWith('.test')) continue;
      const key = join(dir, name).toLowerCase();
      const other = seen.get(key);
      if (other && other !== file) clashes.push(`${other} ↔ ${file}`);
      seen.set(key, file);
    }
    expect(clashes).toEqual([]);
  });
});
