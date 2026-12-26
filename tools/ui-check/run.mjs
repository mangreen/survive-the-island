/**
 * 沙盒用的畫面檢查：從固定局面開始，在五個驗收尺寸走一段操作。
 * 每個尺寸印一行（版面問題與主控台錯誤），截圖拼成每個情境一張總覽圖。
 *
 *   node tools/ui-check/run.mjs [情境…] [--size 390x844] [--out 目錄]
 *
 * 需要環境裡已經裝好的 playwright 與 Chromium（不是本專案的依賴，CI 不跑）。
 * 為了讓軟體繪圖的環境跑得動，畫面每 250ms 才畫一次，所以不能用來量幀率或看動畫順不順。
 */
/* global process, URL, window, document, innerWidth, innerHeight, performance, setTimeout, getComputedStyle, localStorage */
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SCENARIOS } from './scenarios.mjs';

const say = (line) => process.stdout.write(`${line}\n`);
const { chromium } = createRequire(import.meta.url)('playwright');
const here = fileURLToPath(new URL('.', import.meta.url));
const web = resolve(here, '../../apps/web');

const SIZES = ['390x844', '844x390', '768x1024', '1366x768', '1920x1080'];
const FRAME_MS = Number(process.env.FRAME_MS ?? 250);
/** 總覽圖裡每張截圖縮到這個高度 */
const THUMB = 270;

const options = { out: join(tmpdir(), 'sti-ui-check'), sizes: [], names: [] };
const argv = process.argv.slice(2);
while (argv.length > 0) {
  const arg = argv.shift();
  if (arg === '--out') options.out = resolve(argv.shift());
  else if (arg === '--size') options.sizes.push(argv.shift());
  else if (SCENARIOS[arg]) options.names.push(arg);
  else throw new Error(`不認得「${arg}」；情境有 ${Object.keys(SCENARIOS).join('、')}`);
}
const names = options.names.length > 0 ? options.names : Object.keys(SCENARIOS);
const sizes = options.sizes.length > 0 ? options.sizes : SIZES;

// 一律重新打包，才不會檢查到舊版
const dist = join(options.out, 'dist');
mkdirSync(options.out, { recursive: true });
execFileSync(
  'npx',
  ['--no-install', 'vite', 'build', '--mode', 'uicheck', '--outDir', dist, '--emptyOutDir'],
  { cwd: web, stdio: ['ignore', 'ignore', 'inherit'] },
);

const TYPES = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json',
};
async function serve() {
  /** 設了之後 sw.js 換一個版本號，等於部署了新版 */
  let release = null;
  const server = createServer((request, response) => {
    const path = new URL(request.url, 'http://local').pathname;
    const file = join(dist, path === '/' ? 'index.html' : path);
    try {
      if (!file.startsWith(dist + sep)) throw new Error('outside');
      let body = readFileSync(file);
      if (release && path === '/sw.js') {
        body = String(body).replace(/VERSION = "[^"]+"/, `VERSION = "${release}"`);
      }
      const type = TYPES[extname(file)] ?? 'application/octet-stream';
      response.writeHead(200, { 'content-type': type });
      response.end(body);
    } catch {
      response.writeHead(404).end();
    }
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  return {
    url: `http://127.0.0.1:${server.address().port}/`,
    publish(version) {
      release = version;
    },
    close() {
      server.closeAllConnections();
      server.close();
    },
  };
}
const shared = await serve();

const browser = await chromium.launch({
  args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'],
});

/** 在頁面裡找版面問題 */
const layoutProblems = () => {
  const found = [];
  const root = document.documentElement;
  const inGame = document.querySelector('.game') !== null;
  // 開局畫面本來就能上下捲；遊戲畫面兩個方向都不行
  if (root.scrollWidth > innerWidth || (inGame && root.scrollHeight > innerHeight)) {
    found.push('整頁可捲動');
  }
  const panel = document.querySelector('.actions');
  const over = panel ? panel.scrollHeight - panel.clientHeight : 0;
  if (over > 0) found.push(`側欄超出 ${over}px`);
  const seen = (el) => {
    const box = el.getBoundingClientRect();
    return box.width > 0 && box.height > 0 && getComputedStyle(el).visibility !== 'hidden';
  };
  const small = [...document.querySelectorAll(inGame ? '.game button' : 'button')].filter((el) => {
    // 用版面尺寸量：按下去的瞬間會縮小一點，但點得到的範圍不變
    return (
      seen(el) &&
      !el.closest('details:not([open])') &&
      Math.min(el.offsetWidth, el.offsetHeight) < 43.5
    );
  });
  if (small.length > 0) {
    const sample = small.slice(0, 3).map((el) => {
      return `${el.textContent.trim()} ${el.offsetWidth}×${el.offsetHeight}`;
    });
    found.push(`觸控目標不到 44px：${sample.join('、')}`);
  }
  const stage = document.querySelector('.stage')?.getBoundingClientRect();
  for (const el of document.querySelectorAll('.popup, .dock-card, .dock-row, .news p')) {
    const box = el.getBoundingClientRect();
    if (!stage || !seen(el)) continue;
    const out =
      box.left < stage.left - 1 ||
      box.top < stage.top - 1 ||
      box.right > stage.right + 1 ||
      box.bottom > stage.bottom + 1;
    if (out) found.push(`${el.className || el.tagName} 超出棋盤區`);
  }
  return found;
};

async function run(name, size) {
  const [width, height] = size.split('x').map(Number);
  const page = await browser.newPage({ viewport: { width, height } });
  page.setDefaultTimeout(30_000);
  const problems = [];
  const notes = [];
  const shots = [];
  page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
  page.on('pageerror', (error) => problems.push(error.message));
  const scenario = SCENARIOS[name];
  const position = scenario.position
    ? JSON.parse(readFileSync(join(here, 'positions', `${scenario.position}.json`), 'utf8'))
    : undefined;
  await page.addInitScript(
    ([saved, ms, slow]) => {
      window.uiCheckPosition = saved;
      // SLOW=0.15：畫面上的時間只走 15%，演出慢動作，截圖才抓得到每個階段
      const start = performance.now();
      const clock = () => start + (performance.now() - start) * slow;
      window.requestAnimationFrame = (draw) => setTimeout(() => draw(clock()), ms);
    },
    [position, FRAME_MS, Number(process.env.SLOW ?? 1)],
  );

  /** 用程式按按鈕：不必等軟體繪圖的畫面靜止 */
  const press = (locator) => locator.first().evaluate((button) => button.click());
  const shot = async (step, screenshot = {}) => {
    await page.waitForTimeout(FRAME_MS * 2);
    const file = join(options.out, `${name}-${step}-${size}.png`);
    await page.screenshot({ path: file, ...screenshot });
    shots.push({ step, file });
    for (const problem of await page.evaluate(layoutProblems)) {
      problems.push(`${step}：${problem}`);
    }
  };

  // 要試斷網的情境用自己的伺服器，關掉它就是真的連不到
  const own = scenario.ownServer ? await serve() : null;
  try {
    // QUALITY=low|medium|high：先把畫質存進這台裝置再開頁面
    if (process.env.QUALITY)
      await page.addInitScript((choice) => {
        localStorage.setItem('sti.quality', JSON.stringify({ choice, cap: 'high' }));
      }, process.env.QUALITY);
    // DEV=1：開發者模式（擲骰直接選骰面）先開著
    if (process.env.DEV)
      await page.addInitScript(() => {
        localStorage.setItem('sti.dev', JSON.stringify({ on: true }));
      });
    const query = process.env.QUERY ?? '';
    // DEV=1 要同時帶 ?dev=1，開發者模式才看得到（多一道保險）
    const search = process.env.DEV ? (query ? `${query}&dev=1` : '?dev=1') : query;
    await page.goto((own ?? shared).url + search);
    // 沒有固定局面的情境停在開局畫面
    if (position) await press(page.getByRole('button', { name: '開始遊戲' }));
    const note = (text) => notes.push(text);
    await scenario.run({ page, press, shot, note, server: own });
  } catch (error) {
    problems.push(error.message.split('\n')[0]);
    // 卡住時的畫面也放進總覽圖，不用為了看一眼再跑一次
    await shot('error').catch(() => {});
  }
  await page.close();
  own?.close();
  return { size, problems: [...new Set(problems)], notes, shots };
}

async function sheet(name, results) {
  const steps = [...new Set(results.flatMap((result) => result.shots.map((s) => s.step)))];
  const image = (file) => `data:image/png;base64,${readFileSync(file).toString('base64')}`;
  const rows = steps.map((step) => {
    const cells = results.map((result) => {
      const found = result.shots.find((s) => s.step === step);
      const body = found ? `<img src="${image(found.file)}" height="${THUMB}">` : '（沒有）';
      return `<figure><figcaption>${step} ${result.size}</figcaption>${body}</figure>`;
    });
    return `<div>${cells.join('')}</div>`;
  });
  const page = await browser.newPage({ viewport: { width: 200, height: 200 } });
  await page.setContent(
    `<style>body{margin:0;background:#222;color:#fff;font:12px sans-serif;width:max-content}
     div{display:flex;gap:6px;padding:3px}figure{margin:0}</style>${rows.join('')}`,
  );
  const file = join(options.out, `sheet-${name}.png`);
  writeFileSync(file, await page.screenshot({ fullPage: true }));
  await page.close();
  return file;
}

let failed = false;
const started = Date.now();
for (const name of names) {
  const results = [];
  // 兩個一起跑：沙盒通常只有 2 核心，再多反而互相拖慢
  for (let i = 0; i < sizes.length; i += 2) {
    results.push(...(await Promise.all(sizes.slice(i, i + 2).map((size) => run(name, size)))));
  }
  for (const { size, problems, notes } of results) {
    failed ||= problems.length > 0;
    const text = problems.length > 0 ? `✗ ${problems.join('；')}` : '✓';
    say(`${name} ${size} ${text}${notes.length > 0 ? `（${notes.join('，')}）` : ''}`);
  }
  say(`總覽圖：${await sheet(name, results)}`);
}
await browser.close();
shared.close();
say(`${failed ? '有問題' : '全部通過'}，${Math.round((Date.now() - started) / 1000)}s`);
process.exit(failed ? 1 : 0);
