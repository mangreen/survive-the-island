/**
 * 生物紙偶樣張截圖：node tools/art-sheet/run.mjs [shark|whale|serpent …] [--out 目錄]
 * 打包 tools/art-sheet，用沙盒的 Chromium（軟體繪圖）畫成一張 png。需要環境裡已裝好的 playwright。
 */
/* global process, document, URL */
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const { chromium } = createRequire(import.meta.url)('playwright');
const here = fileURLToPath(new URL('.', import.meta.url));
const argv = process.argv.slice(2);
let out = join(tmpdir(), 'sti-art-sheet');
const who = [];
while (argv.length > 0) {
  const arg = argv.shift();
  if (arg === '--out') out = resolve(argv.shift());
  else who.push(arg);
}
if (who.length === 0) who.push('shark', 'whale', 'serpent');
mkdirSync(out, { recursive: true });
const dist = join(out, 'dist');
execFileSync(
  'npx',
  [
    '--no-install',
    'vite',
    'build',
    '--config',
    join(here, 'vite.config.mjs'),
    '--outDir',
    dist,
    '--emptyOutDir',
  ],
  { cwd: resolve(here, '../../apps/web'), stdio: ['ignore', 'ignore', 'inherit'] },
);

/** 小件用近一點的鏡頭 */
const DIST = {
  explorer: 2.6,
  tree: 4.2,
  boat: 4.6,
  dolphin: 5,
  squid: 4.3,
  'squid-lineup': 5.6,
  volcano: 10,
};
const LOOK = {
  explorer: 0.3,
  tree: 0.5,
  boat: 0.1,
  dolphin: 0.1,
  squid: 0.15,
  'squid-lineup': 0.1,
  volcano: 1,
};
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const server = createServer((req, res) => {
  const path = new URL(req.url, 'http://x').pathname;
  try {
    const file = join(dist, path === '/' ? 'index.html' : path);
    res.setHeader('content-type', TYPES[extname(file)] ?? 'application/octet-stream');
    res.end(readFileSync(file));
  } catch {
    res.statusCode = 404;
    res.end();
  }
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({
  args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'],
});
for (const name of who) {
  const page = await browser.newPage({ viewport: { width: 1700, height: 1200 } });
  page.on('pageerror', (e) => process.stdout.write(`頁面錯誤：${e.message}\n`));
  page.on('console', (m) => m.type() === 'error' && process.stdout.write(`主控台：${m.text()}\n`));
  for (const [suffix, query] of [
    ['', ''],
    ['-full', '&sea=0'],
  ]) {
    await page.goto(
      `${origin}/?who=${name}${query}&dist=${DIST[name] ?? 5.2}${name.endsWith('-lineup') ? '&cw=3.6' : ''}&ly=${LOOK[name] ?? 0.12}${name.startsWith('ring-') ? '&yaw=-0.5' : ''}`,
    );
    await page.waitForFunction(() => document.title === 'ready', null, { timeout: 60_000 });
    const file = join(out, `${name}${suffix}.png`);
    await page.locator('#wrap').screenshot({ path: file });
    const names = await page.evaluate(() => globalThis.SHEET_NAMES);
    process.stdout.write(`${file}（${names.join('、')}）\n`);
  }
  await page.close();
}
await browser.close();
server.close();
