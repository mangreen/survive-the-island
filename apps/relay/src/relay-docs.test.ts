import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BUILD_ENV_NAMES, ENV_NAMES } from './config-report';

const read = (relative: string) => readFileSync(new URL(relative, import.meta.url), 'utf8');
const main = read('./main.ts');
const manual = read('../../../docs/relay-operations.md');
const readme = read('../README.md');

/** main.ts 讀的環境變數：env['X']、number('X') */
const readByMain = [
  ...new Set(
    [...main.matchAll(/env\['([A-Z_]+)'\]/g), ...main.matchAll(/number\('([A-Z_]+)'\)/g)].map(
      (match) => match[1]!,
    ),
  ),
].sort();

describe('中繼的環境變數文件', () => {
  it('找得到 main.ts 讀的環境變數（防止這個測試自己失效）', () => {
    expect(readByMain.length).toBeGreaterThanOrEqual(14);
    expect(readByMain).toContain('ESCROW');
  });

  it('main.ts 讀的每個環境變數都在 GET /config 的白名單（config-report.ts），白名單沒有多餘的', () => {
    expect([...ENV_NAMES].sort()).toEqual(readByMain);
  });

  it('手冊有說明 GET /config 與部署 commit 變數', () => {
    expect(manual).toContain('/config');
    for (const name of BUILD_ENV_NAMES) expect(manual, `手冊缺 ${name}`).toContain(`\`${name}\``);
  });

  it('main.ts 讀的每個環境變數，都寫在部署維護手冊、main.ts 開頭註解與 README', () => {
    for (const name of readByMain) {
      expect(manual, `docs/relay-operations.md 缺 ${name}`).toContain(`\`${name}\``);
      expect(main.slice(0, main.indexOf('*/')), `main.ts 開頭註解缺 ${name}`).toContain(name);
      expect(readme, `apps/relay/README.md 缺 ${name}`).toContain(name);
    }
  });

  it('手冊 1.1～1.3 表格裡列的變數，main.ts 都真的有讀（不會寫出不存在的變數）', () => {
    const section = manual.slice(manual.indexOf('### 1.1'), manual.indexOf('### 1.4'));
    const documented = [...section.matchAll(/^\| `([A-Z_]+)` \|/gm)].map((match) => match[1]!);
    expect(documented.length).toBeGreaterThanOrEqual(14);
    for (const name of documented) expect(readByMain, `main.ts 沒有讀 ${name}`).toContain(name);
    expect([...documented].sort()).toEqual(readByMain);
  });

  it('手冊的章節數量標題與實際相符', () => {
    expect(manual).toContain(`全部，共 ${readByMain.length} 個`);
  });
});
