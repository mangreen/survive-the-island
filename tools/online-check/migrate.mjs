/**
 * 沙盒用的「房主換人」端對端檢查：真的中繼（開換人、接手等待縮短）＋ 打包好的網頁 ＋ 三個瀏覽器分頁。
 * 房主＋兩位客人開局 → 關掉房主分頁 → 其中一位客人接手（兩位同時想接手也只有一位成功）
 * → 舊房主重新打開、按「接回房間」→ 被告知已換人、以客人身分回到原座位 → 新房主也離開，第二次換人。
 *
 *   node --experimental-strip-types --no-warnings tools/online-check/migrate.mjs [--out 目錄]
 *
 * 需要環境裡已經裝好的 playwright 與 Chromium（不是本專案的依賴，CI 不跑）。
 */
/* global process, URL, document, window, navigator, localStorage */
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
// 和正式環境一樣用嚴格模式：只有「survive-the-island」這個遊戲代號、只有這個網頁來源能開房
const relay = await startRelay({
  port: relayPort,
  host: '127.0.0.1',
  games: {
    'survive-the-island': { origins: [webOrigin], escrow: true, claimAfterMs: 3000 },
  },
});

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
  args: [
    '--use-gl=swiftshader',
    '--enable-unsafe-swiftshader',
    // 同一台機器的直連要看得到真的區網位址，不要換成 mDNS 的 .local 名稱
    '--disable-features=WebRtcHideLocalIpsWithMdns',
  ],
});
const problems = [];
const check = (ok, what) => {
  say(`${ok ? '✓' : '✗'} ${what}`);
  if (!ok) problems.push(what);
};
const open = async (name, size = { width: 1366, height: 768 }) => {
  const context = await browser.newContext({ viewport: size, serviceWorkers: 'block' });
  const page = await context.newPage();
  // 螢幕喚醒：假的 wakeLock，記錄要了幾次、放了幾次（無頭瀏覽器沒有真的螢幕）
  await page.addInitScript(() => {
    window.__wl = { requests: 0, releases: 0 };
    Object.defineProperty(navigator, 'wakeLock', {
      configurable: true,
      value: {
        request: async () => {
          window.__wl.requests++;
          return {
            release: async () => void window.__wl.releases++,
            addEventListener: () => undefined,
          };
        },
      },
    });
  });
  page.on(
    'console',
    (m) =>
      m.type() === 'error' &&
      // 測試時故意斷網，瀏覽器會為重連失敗印出這行；不算問題
      !m.text().includes('ERR_INTERNET_DISCONNECTED') &&
      problems.push(`${name} 主控台錯誤：${m.text()}`),
  );
  page.on('pageerror', (e) => problems.push(`${name} 頁面錯誤：${e.message}`));
  // 進行中的線上房間重整／關頁前，頁面會跳瀏覽器的確認框；這裡記下來並放行
  page.leaveDialogs = 0;
  page.confirms = 0;
  page.dismissConfirm = false;
  page.on('dialog', (dialog) => {
    if (dialog.type() === 'beforeunload') page.leaveDialogs++;
    if (dialog.type() === 'confirm' && page.dismissConfirm) {
      page.confirms++;
      void dialog.dismiss();
      return;
    }
    void dialog.accept();
  });
  return page;
};
const shot = (page, name) => page.screenshot({ path: join(out, `${name}.png`) });

const text = (page) => page.textContent('body');
const waitText = (page, what, timeout = 60_000) =>
  page.waitForFunction((s) => document.body.textContent.includes(s), what, { timeout });
/** 多個分頁裡，先出現這段文字的是哪一個 */
const firstWith = (pages, what, timeout = 90_000) =>
  Promise.any(pages.map(async (page) => (await waitText(page, what, timeout), page)));

let host;
let guestA;
let guestB;
try {
  host = await open('房主');
  await host.goto(webOrigin);
  await host.getByRole('radio', { name: /線上對戰/ }).check();
  await host.fill('.nickname input', '阿明');
  await host.getByRole('radio', { name: /30 秒/ }).check();
  await host.getByRole('button', { name: '建立房間' }).click();
  await host.waitForSelector('.room-code', { timeout: 15_000 });
  const code = (await host.textContent('.room-code')).trim();
  const link = await host.inputValue('.room-link input');
  const join = async (name, nick) => {
    const page = await open(name, { width: 844, height: 390 });
    await page.goto(link);
    await page.fill('.room-nickname input', nick);
    await page.getByRole('button', { name: '加入', exact: true }).click();
    await page.waitForSelector('text=等房主按', { timeout: 15_000 });
    return page;
  };
  guestA = await join('客人甲', '小華');
  guestB = await join('客人乙', '小美');
  await host.waitForSelector('text=已加入 2 /', { timeout: 15_000 });
  await host.getByRole('button', { name: '開始遊戲' }).click();
  for (const page of [host, guestA, guestB])
    await page.waitForSelector('main.game', { timeout: 30_000 });
  check(true, `三個人進到遊戲（房號 ${code}）`);
  // 備份在開局時就開始串流（第一項帶開局設定）；等客人收到並存下來
  await host.waitForTimeout(4000);
  const saved = async (page) =>
    page.evaluate(() => {
      const raw = Object.entries(localStorage).find(([k]) => k.includes('guest'))?.[1];
      const save = raw ? JSON.parse(raw) : null;
      return save?.backup ? save.backup.items.length : 0;
    });
  const [na, nb] = [await saved(guestA), await saved(guestB)];
  check(na > 0 && nb > 0, `兩位客人的裝置都存了房主的備份（密文 ${na}、${nb} 項）`);
  const plain = await guestA.evaluate(() => JSON.stringify(Object.entries(localStorage)));
  check(
    !plain.includes('seed') && !plain.includes('"setup"'),
    '客人的存檔裡看不到開局設定／種子的明文（只有密文）',
  );

  // 房主分頁直接關掉（不是重整）
  await host.close({ runBeforeUnload: false });
  const guests = [guestA, guestB];
  const winner = await firstWith(guests, '你接手成為房主');
  const other = winner === guestA ? guestB : guestA;
  const winnerName = winner === guestA ? '客人甲（小華）' : '客人乙（小美）';
  check(true, `房主不見後 ${winnerName} 接手成為房主`);
  await shot(winner, '1-winner');
  await other.waitForTimeout(8000); // 另一位若也接手了，這時已經看得到
  check(
    !(await text(other)).includes('你接手成為房主'),
    '另一位客人沒有也接手成房主（只有一位成功）',
  );
  // 新房主的畫面還在原來那一局：名單沒變、倒數繼續
  // 自己的座位顯示成「你」，所以各自要看得到另外兩位的名字
  const sees = async (page, names) => {
    const body = await text(page);
    return body.includes('你') && names.every((n) => body.includes(n));
  };
  const winnerNick = winner === guestA ? '小華' : '小美';
  const otherNick = winner === guestA ? '小美' : '小華';
  check(
    (await sees(winner, ['阿明', otherNick])) && (await sees(other, ['阿明', winnerNick])),
    '換人後名單沒變（阿明、小華、小美，各自看到自己是「你」）',
  );
  await winner.waitForSelector('.turn-clock [role=timer]', { timeout: 20_000 });
  await other.waitForSelector('.turn-clock [role=timer]', { timeout: 40_000 });
  check(
    (await other.locator('.presence >> text=無法繼續').count()) === 0 &&
      !(await text(other)).includes('這一局無法繼續'),
    '另一位客人自動接到新房主，局面照常（沒有「無法繼續」）',
  );
  await shot(other, '2-other-guest-after-migration');

  // 舊房主回來：開局畫面提示接回房間；按下去發現已經換人，以客人身分回到原座位
  const back = await host.context().newPage();
  back.on('dialog', (dialog) => void dialog.accept());
  back.on('pageerror', (e) => problems.push(`舊房主頁面錯誤：${e.message}`));
  await back.goto(webOrigin);
  await back.waitForSelector('.host-resume', { timeout: 15_000 });
  await back.getByRole('button', { name: '接回房間' }).click();
  await waitText(back, '房主換人了', 30_000);
  check(true, '舊房主按「接回房間」：被告知已換人');
  await back.waitForSelector('main.game', { timeout: 60_000 });
  await back.waitForSelector('.turn-clock [role=timer]', { timeout: 20_000 });
  check(
    (await sees(back, ['小華', '小美'])) &&
      !(await text(back)).includes('你接手成為房主') &&
      !(await text(back)).includes('這一局無法繼續'),
    '舊房主以客人身分回到原座位（看到自己是「你」，其他兩位照舊）',
  );
  await shot(back, '3-old-host-demoted');
  check(
    (await back.evaluate(() => localStorage.getItem('survive-the-island.host'))) === null,
    '舊房主的房主存檔已經清掉',
  );

  // 第二次換人：新房主也離開，剩下的兩位（含剛降級的舊房主）裡有一位接手
  await winner.close({ runBeforeUnload: false });
  const rest = [other, back];
  const second = await firstWith(rest, '你接手成為房主', 120_000);
  check(true, `新房主離開後再換一次人：${second === back ? '舊房主' : '另一位客人'}接手`);
  const third = second === back ? other : back;
  await third.waitForSelector('.turn-clock [role=timer]', { timeout: 60_000 });
  check(!(await text(third)).includes('這一局無法繼續'), '第二次換人後另一位客人也接上，局面照常');
  await shot(second, '4-second-winner');
} catch (error) {
  problems.push(`流程中斷：${error.message}`);
  say(`中繼狀態：${JSON.stringify(relay.stats())}`);
  for (const [name, page] of [
    ['host', host],
    ['guestA', guestA],
    ['guestB', guestB],
  ]) {
    if (page && !page.isClosed()) await shot(page, `x-fail-${name}`).catch(() => undefined);
  }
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
