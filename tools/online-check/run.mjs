/**
 * 沙盒用的連線端對端檢查：真的中繼（apps/relay）＋ 打包好的網頁 ＋ 兩個瀏覽器分頁。
 * 房主建房 → 客人用分享連結加入 → 房主開始 → 兩邊都進到遊戲 → 客人離開／房主離開的畫面。
 *
 *   node --experimental-strip-types --no-warnings tools/online-check/run.mjs [--out 目錄]
 *
 * 需要環境裡已經裝好的 playwright 與 Chromium（不是本專案的依賴，CI 不跑）。
 */
/* global process, URL */
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const say = (line) => process.stdout.write(`${line}\n`);
const { chromium } = createRequire(import.meta.url)('playwright');
const here = fileURLToPath(new URL('.', import.meta.url));
const root = resolve(here, '../..');
const argv = process.argv.slice(2);
const out = resolve(argv[0] === '--out' ? argv[1] : join(tmpdir(), 'sti-online-check'));
mkdirSync(out, { recursive: true });

const freePort = () =>
  new Promise((done) => {
    const probe = createServer().listen(0, '127.0.0.1', () => {
      const { port } = probe.address();
      probe.close(() => done(port));
    });
  });
const webPort = await freePort();
const relayPort = await freePort();
const webOrigin = `http://127.0.0.1:${webPort}`;

// 中繼：用正式的程式，來源只允許這個網頁
const { startRelay } = await import(resolve(root, 'apps/relay/src/relay.ts'));
const relay = await startRelay({ port: relayPort, host: '127.0.0.1', origins: [webOrigin] });

// 網頁：打包時指定中繼位址（正式版沒指定就不開放連線）
const dist = join(out, 'dist');
execFileSync('npx', ['--no-install', 'vite', 'build', '--outDir', dist, '--emptyOutDir'], {
  cwd: join(root, 'apps/web'),
  stdio: ['ignore', 'ignore', 'inherit'],
  env: { ...process.env, VITE_RELAY_URL: `http://127.0.0.1:${relayPort}` },
});
const TYPES = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json',
};
const server = createServer((request, response) => {
  const path = new URL(request.url, 'http://local').pathname;
  const file = join(dist, path === '/' ? 'index.html' : path);
  try {
    if (!file.startsWith(dist + sep)) throw new Error('outside');
    response.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' });
    response.end(readFileSync(file));
  } catch {
    response.writeHead(404).end();
  }
});
await new Promise((done) => server.listen(webPort, '127.0.0.1', done));

const browser = await chromium.launch({
  args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'],
});
const problems = [];
const check = (ok, what) => {
  say(`${ok ? '✓' : '✗'} ${what}`);
  if (!ok) problems.push(what);
};
const open = async (name, size = { width: 1366, height: 768 }) => {
  const context = await browser.newContext({ viewport: size, serviceWorkers: 'block' });
  const page = await context.newPage();
  page.on(
    'console',
    (m) => m.type() === 'error' && problems.push(`${name} 主控台錯誤：${m.text()}`),
  );
  page.on('pageerror', (e) => problems.push(`${name} 頁面錯誤：${e.message}`));
  return page;
};
const shot = (page, name) => page.screenshot({ path: join(out, `${name}.png`) });

try {
  const host = await open('房主');
  await host.goto(webOrigin);
  await host.getByRole('button', { name: '建立連線房間' }).click();
  await host.waitForSelector('.room-code', { timeout: 15_000 });
  const code = (await host.textContent('.room-code')).trim();
  check(/^[A-HJ-NP-Z2-9]{5}$/.test(code), `房主拿到房號 ${code}`);
  const link = await host.inputValue('.room-link input');
  check(link === `${webOrigin}/?room=${code}`, '分享連結格式正確');
  await shot(host, '1-host-lobby');

  const guest = await open('客人', { width: 390, height: 844 });
  await guest.goto(link);
  check((await guest.inputValue('.room-code-input input')) === code, '分享連結自動帶入房號');
  await guest.getByRole('button', { name: '加入', exact: true }).click();
  await guest.waitForSelector('text=等房主按', { timeout: 15_000 });
  await host.waitForSelector('text=已加入 1 /', { timeout: 15_000 });
  check(true, '客人進房，房主看到已加入 1 位');
  await shot(guest, '2-guest-waiting');

  await host.getByRole('button', { name: '開始遊戲' }).click();
  await host.waitForSelector('main.game', { timeout: 30_000 });
  await guest.waitForSelector('main.game', { timeout: 30_000 });
  check(true, '開局後兩邊都進到遊戲畫面');
  const who = async (page) =>
    (await page.textContent('.player-list, .players, body')).includes('你');
  check((await who(host)) && (await who(guest)), '兩邊都看得到「你」');
  check(!(await guest.getByRole('button', { name: '重玩' }).count()), '連線房間沒有重玩');
  check(!(await guest.getByRole('button', { name: '暫停' }).count()), '連線房間沒有暫停');
  await shot(host, '3-host-game');
  await shot(guest, '4-guest-game');

  // 房主離開：房間關閉，客人看到連線中斷
  await host.getByRole('button', { name: '離開' }).click();
  await guest.waitForSelector('text=連線中斷了', { timeout: 15_000 });
  check(true, '房主離開後客人看到連線中斷的說明');
  await shot(guest, '5-guest-lost');
  await guest.getByRole('button', { name: '回開局畫面' }).click();
  await guest.waitForSelector('.setup-actions', { timeout: 5000 });
  check(true, '客人可以回開局畫面');

  // 找不到房號
  await guest.getByRole('button', { name: '加入連線房間' }).click();
  await guest.fill('.room-code-input input', 'ZZZZZ');
  await guest.getByRole('button', { name: '加入', exact: true }).click();
  await guest.waitForSelector('text=找不到這個房間', { timeout: 15_000 });
  check(true, '房號不存在時顯示說明');
} catch (error) {
  problems.push(`流程中斷：${error.message}`);
} finally {
  await browser.close();
  server.closeAllConnections();
  server.close();
  await relay.close();
}
say(
  problems.length === 0 ? '全部通過' : `有 ${problems.length} 個問題：\n- ${problems.join('\n- ')}`,
);
say(`截圖在 ${out}`);
process.exit(problems.length === 0 ? 0 : 1);
