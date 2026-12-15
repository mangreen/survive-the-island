/**
 * 沙盒用的連線端對端檢查：真的中繼（apps/relay）＋ 打包好的網頁 ＋ 兩個瀏覽器分頁。
 * 房主建房 → 客人用分享連結加入 → 房主開始 → 兩邊都進到遊戲 → 客人離開／房主離開的畫面。
 *
 *   node --experimental-strip-types --no-warnings tools/online-check/run.mjs [--out 目錄]
 *
 * 需要環境裡已經裝好的 playwright 與 Chromium（不是本專案的依賴，CI 不跑）。
 */
/* global process, URL, document, innerWidth, getComputedStyle, window, navigator */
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
  games: { 'survive-the-island': { origins: [webOrigin] } },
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

let host;
let guest;
try {
  host = await open('房主');
  await host.goto(webOrigin);
  check(
    (await host.getByRole('radio', { name: /離線單機/ }).isChecked()) &&
      (await host.getByRole('button', { name: '開始遊戲' }).count()) === 1 &&
      (await host.getByRole('button', { name: '建立房間' }).count()) === 0,
    '預設是離線單機：只看得到離線的按鈕',
  );
  await shot(host, '0-setup-offline');
  check((await host.getByRole('radio', { name: /60 秒/ }).count()) === 0, '離線單機不顯示每步限時');
  await host.getByRole('radio', { name: /線上對戰/ }).check();
  check(
    (await host.getByRole('button', { name: '開始遊戲' }).count()) === 0,
    '選線上對戰後，離線的按鈕不見',
  );
  await host.fill('.nickname input', '阿明');
  await shot(host, '0-setup-online');
  // 開局畫面在 5 種驗收尺寸：不橫向捲動、選擇卡和按鈕夠大、選中的卡是黃色
  for (const [w, h] of [
    [390, 844],
    [844, 390],
    [768, 1024],
    [1366, 768],
    [1920, 1080],
  ]) {
    await host.setViewportSize({ width: w, height: h });
    const m = await host.evaluate(() => {
      const small = [
        ...document.querySelectorAll('.mode-card, .setup-actions button, .nickname input'),
      ]
        .filter((el) => el.getBoundingClientRect().height < 44)
        .map((el) => el.textContent?.slice(0, 12) ?? el.className);
      const on = document.querySelector('.mode-card:has(input:checked)');
      return {
        overflow: document.documentElement.scrollWidth > innerWidth,
        small,
        color: on ? getComputedStyle(on).backgroundColor : null,
      };
    });
    check(
      !m.overflow && m.small.length === 0 && m.color === 'rgb(246, 216, 103)',
      `${w}×${h}：沒有橫向捲動、控制項 ≥44px、選中的卡是黃色${m.small.length ? '（太小：' + m.small + '）' : ''}`,
    );
    await shot(host, `0-setup-online-${w}x${h}`);
  }
  await host.setViewportSize({ width: 1366, height: 768 });
  check(
    (await host.getByRole('radio', { name: /60 秒/ }).isChecked()) &&
      (await host.getByRole('radio', { name: /不限時|90 秒/ }).count()) === 0,
    '線上對戰的每步限時：預設 60 秒，沒有不限時與 90 秒',
  );
  await host.getByRole('radio', { name: /30 秒/ }).check();
  await host.getByRole('button', { name: '建立房間' }).click();
  await host.waitForSelector('.room-code', { timeout: 15_000 });
  const code = (await host.textContent('.room-code')).trim();
  check(/^[A-HJ-NP-Z2-9]{5}$/.test(code), `房主拿到房號 ${code}`);
  const link = await host.inputValue('.room-link input');
  check(link === `${webOrigin}/?room=${code}`, '分享連結格式正確');
  await shot(host, '1-host-lobby');

  guest = await open('客人', { width: 390, height: 844 });
  await guest.goto(link);
  check((await guest.inputValue('.room-code-input input')) === code, '分享連結自動帶入房號');
  await guest.fill('.room-nickname input', '小華');
  await guest.getByRole('button', { name: '加入', exact: true }).click();
  await guest.waitForSelector('text=等房主按', { timeout: 15_000 });
  await host.waitForSelector('text=已加入 1 /', { timeout: 15_000 });
  check(true, '客人進房，房主看到已加入 1 位');
  check(
    (await host.locator('.room-players li').allTextContents()).join('|') === '阿明（你）|小華',
    '房主的大廳列出暱稱：阿明（你）、小華',
  );
  await shot(guest, '2-guest-waiting');

  await host.getByRole('button', { name: '開始遊戲' }).click();
  await host.waitForSelector('main.game', { timeout: 30_000 });
  await guest.waitForSelector('main.game', { timeout: 30_000 });
  check(true, '開局後兩邊都進到遊戲畫面');
  const who = async (page) =>
    (await page.textContent('.player-list, .players, body')).includes('你');
  check((await who(host)) && (await who(guest)), '兩邊都看得到「你」');
  const text = async (page) => page.textContent('body');
  check(
    (await text(host)).includes('小華') && !(await text(host)).includes('玩家 '),
    '房主在遊戲中看到客人的暱稱「小華」',
  );
  check((await text(guest)).includes('阿明'), '客人在遊戲中看到房主的暱稱「阿明」');
  check((await text(host)).includes('電腦 1'), '沒人坐的座位顯示成「電腦」');
  check(!(await guest.getByRole('button', { name: '重玩' }).count()), '連線房間沒有重玩');
  check(!(await guest.getByRole('button', { name: '暫停' }).count()), '連線房間沒有暫停');
  await shot(host, '3-host-game');
  await shot(guest, '4-guest-game');

  // 每步限時（房間設定選了 30 秒）：兩邊都看到同一個倒數，而且會往下走
  const clockText = (page) => page.locator('.turn-clock [role=timer]').first().textContent();
  await host.waitForSelector('.turn-clock [role=timer]', { timeout: 10_000 });
  await guest.waitForSelector('.turn-clock [role=timer]', { timeout: 10_000 });
  const secondsOf = (s) => Number(/(\d+) 秒/.exec(s ?? '')?.[1] ?? NaN);
  const [h1, g1] = [secondsOf(await clockText(host)), secondsOf(await clockText(guest))];
  await host.waitForTimeout(2500);
  const [h2, g2] = [secondsOf(await clockText(host)), secondsOf(await clockText(guest))];
  check(
    h1 <= 30 && g1 <= 30 && h2 < h1 && g2 < g1 && Math.abs(h2 - g2) <= 2,
    `每步限時：兩邊都看到倒數並往下走（房主 ${h1}→${h2}、客人 ${g1}→${g2}）`,
  );
  await shot(guest, '4a-turn-clock');

  // 背景升級成 WebRTC 直連：客人的連線標示從「經中繼」變成「直連」，倒數與遊戲照常
  await guest.waitForSelector('.link-route[data-route="direct"]', { timeout: 30_000 });
  const [g3, h3] = [secondsOf(await clockText(guest)), secondsOf(await clockText(host))];
  await host.waitForTimeout(2500);
  const [g4, h4] = [secondsOf(await clockText(guest)), secondsOf(await clockText(host))];
  check(
    g4 < g3 && h4 < h3 && Math.abs(g4 - h4) <= 2,
    `升級成直連後倒數照常往下走，兩邊一致（客人 ${g3}→${g4}、房主 ${h3}→${h4}）`,
  );
  await shot(guest, '4a2-direct');
  // 連線品質：客人看得到來回時間；房主看到客人走直連
  await guest.waitForFunction(
    () => /\d+ ms/.test(document.querySelector('.players .room-note')?.textContent ?? ''),
    undefined,
    { timeout: 30_000 },
  );
  const quality = await guest
    .locator('.players .room-note .link-route')
    .getAttribute('data-quality');
  check(
    quality !== null && quality !== 'unknown',
    `客人的細列顯示來回時間：「${(await guest.locator('.players .room-note').textContent()).trim()}」（無頭瀏覽器用軟體繪圖，主執行緒忙，數值不代表真實網路）`,
  );
  check(
    (await host.locator('.players .room-note').textContent()).includes('直連 1'),
    '房主的細列看到客人走直連',
  );
  check(
    (await guest.evaluate(() => window.__wl.requests)) >= 1 &&
      (await host.evaluate(() => window.__wl.requests)) >= 1,
    '線上對戰進行中兩邊都有要求螢幕保持開啟',
  );
  {
    const note = await guest.locator('.players .room-note').boundingBox();
    const tile = await guest.locator('.players li').first().boundingBox();
    check(
      note !== null && note.height <= 28 && note.height < tile.height,
      `房號與連線路徑只占一條細列（高 ${note?.height}px，一般玩家格高 ${tile?.height}px）`,
    );
    check(
      (await guest.locator('.players .room-note').textContent()).includes('連線：直連'),
      '細列上看得到「連線：直連」',
    );
    await guest.setViewportSize({ width: 844, height: 390 });
    await guest.waitForTimeout(500);
    await shot(guest, '4a3-direct-landscape');
    const clockBox = await guest.locator('.turn-clock').first().boundingBox();
    const panelBox = await guest.locator('.game .actions').boundingBox();
    check(
      clockBox !== null &&
        panelBox !== null &&
        clockBox.x >= panelBox.x - 1 &&
        clockBox.x + clockBox.width <= panelBox.x + panelBox.width + 1,
      '橫向時倒數在操作面板的狀態列裡（不浮在場景上）',
    );
    await guest.setViewportSize({ width: 390, height: 844 });
    await guest.waitForTimeout(500);
  }
  // 直連之後遊戲訊息不再經過中繼：等到下一步（時間到由電腦代走）送出完整畫面，中繼轉發的位元組幾乎不增加
  const relayBefore = relay.stats().bytesLastHour;
  let lastSeconds = secondsOf(await clockText(guest));
  const stepDeadline = Date.now() + 45_000;
  let stepped = false;
  while (Date.now() < stepDeadline) {
    await guest.waitForTimeout(500);
    const now = secondsOf(await clockText(guest));
    if (now > lastSeconds + 3) {
      stepped = true;
      break;
    }
    lastSeconds = now;
  }
  const relayDelta = relay.stats().bytesLastHour - relayBefore;
  check(
    stepped && relayDelta < 600,
    `直連之後新的一步（完整畫面）沒有經過中繼（中繼多轉發 ${relayDelta} 位元組；此前累計 ${relayBefore}）`,
  );

  // 客人斷網：兩邊都看到提示；網路回來後自動接回座位
  await guest.context().setOffline(true);
  await guest.waitForSelector('text=正在重新連線', { timeout: 20_000 });
  await host.waitForSelector('text=等他回來', { timeout: 20_000 });
  check(true, '客人斷網：客人看到「正在重新連線」，房主看到「斷線了，等他回來」');
  await shot(guest, '4b-guest-offline');
  await shot(host, '4b-host-sees-away');
  await guest.context().setOffline(false);
  await guest.waitForSelector('text=正在重新連線', { state: 'detached', timeout: 40_000 });
  await host.waitForSelector('text=等他回來', { state: 'detached', timeout: 15_000 });
  check(
    (await guest.locator('.presence').count()) === 0 && (await who(guest)),
    '網路回來後客人自動接回座位，兩邊的提示都消失',
  );
  await shot(guest, '4c-guest-back');
  await guest.waitForSelector('.link-route[data-route="direct"]', { timeout: 30_000 });
  check(true, '客人重連之後再次升級成直連');

  // 房主沒重整、只是中繼連線斷了（手機切去別的 App、網路切換）：自動重連中繼接回同一間房，客人自己回來
  await host.context().setOffline(true);
  await host.waitForSelector('.presence >> text=你的網路連線中斷了', { timeout: 20_000 });
  check(
    (await host.locator('.presence').innerText()).includes('你的網路連線中斷了') &&
      !(await host.locator('.presence').innerText()).includes('斷線了，等他回來'),
    '房主自己斷線：房主看到「你的網路連線中斷了」，不是說客人斷線',
  );
  await shot(host, '4c1-host-own-offline');
  // 客人這邊：直連靠心跳（20 秒）才發現，之後連得上中繼但房主不在，要說「房主暫時離開了」
  await guest.waitForSelector('.presence >> text=房主暫時離開了', { timeout: 60_000 });
  check(true, '客人看到「房主暫時離開了，等他回來」，不是說自己斷線');
  await shot(guest, '4c1-guest-sees-host-away');
  await host.context().setOffline(false);
  const roomNoteOk = async () => {
    const note = await host.locator('.room-note').innerText();
    return note.includes('客人連線：') && !note.includes('目前沒有人在線');
  };
  let backAgain = false;
  const backDeadline = Date.now() + 90_000;
  while (Date.now() < backDeadline) {
    await host.waitForTimeout(1000);
    if ((await roomNoteOk()) && (await guest.locator('.presence').count()) === 0) {
      backAgain = true;
      break;
    }
  }
  check(
    backAgain && !(await text(guest)).includes('這一局無法繼續'),
    '房主中繼連線斷掉又恢復（沒重整）：自動接回同一間房，客人回到座位，兩邊都沒有斷線提示',
  );
  await shot(host, '4c2-host-relay-back');
  await shot(guest, '4c2-guest-after-host-relay-back');
  say(`房主接回後的玩家欄：${await host.locator('.room-note').innerText()}`);

  // 房主重新整理頁面：開局畫面提示「接回房間」，按下去回到同一局同一房號，客人自動重連接回座位
  const hostSeatBefore = (await text(host)).includes('小華');
  await host.reload();
  await host.waitForSelector('.host-resume', { timeout: 15_000 });
  check(
    (await host.textContent('.host-resume h2')).includes(code),
    `房主重整後，開局畫面提示接回房間 ${code}`,
  );
  await shot(host, '4d-host-reloaded');
  await guest.waitForSelector('text=正在重新連線', { timeout: 30_000 });
  await host.getByRole('button', { name: '接回房間' }).click();
  await host.waitForSelector('main.game', { timeout: 30_000 });
  check(true, '房主按「接回房間」後回到遊戲畫面');
  await guest.waitForSelector('text=正在重新連線', { state: 'detached', timeout: 60_000 });
  await host.waitForSelector('.turn-clock [role=timer]', { timeout: 15_000 });
  await guest.waitForSelector('.turn-clock [role=timer]', { timeout: 15_000 });
  check(
    hostSeatBefore &&
      (await text(host)).includes('小華') &&
      (await text(guest)).includes('阿明') &&
      (await guest.locator('.presence').count()) === 0,
    '重整後名單還在（阿明、小華）、客人接回座位、倒數重新開始',
  );
  await shot(host, '4e-host-resumed');
  await shot(guest, '4f-guest-after-host-resume');
  check(
    (await host.locator('.players .room-note').textContent()).includes(code) &&
      (await guest.locator('.players .room-note').textContent()).includes(code),
    `遊戲中兩邊的玩家欄都顯示房號 ${code}`,
  );
  check(host.leaveDialogs >= 1, '房主在進行中的房間重整前，瀏覽器有跳出確認框');

  // 客人不小心重新整理（網址還帶著房號）：不用再輸入，直接回到原來的座位
  const seatBack = async (what) => {
    await guest.waitForSelector('main.game', { timeout: 40_000 });
    await host.waitForSelector('text=等他回來', { state: 'detached', timeout: 20_000 });
    await guest.waitForSelector('.turn-clock [role=timer]', { timeout: 15_000 });
    check(
      (await text(guest)).includes('阿明') &&
        (await text(host)).includes('小華') &&
        (await guest.locator('.players .room-note').textContent()).includes(code),
      what,
    );
  };
  guest.leaveDialogs = 0;
  await guest.reload();
  check(guest.leaveDialogs >= 1, '客人在進行中的房間重整前，瀏覽器有跳出確認框');
  await seatBack('客人重整（網址帶房號）後自動回到原來的座位，名單沒有多出新座位');

  // 關掉分頁、重新打開不帶房號的網址：開局畫面提示「回到房間」，按下去回到原來的座位
  await guest.goto(webOrigin + '/');
  await guest.waitForSelector('.host-resume', { timeout: 15_000 });
  check(
    (await guest.textContent('.host-resume h2')).includes(code) &&
      (await guest.getByRole('button', { name: '回到房間' }).count()) === 1,
    `客人重新打開網頁後，開局畫面提示回到房間 ${code}`,
  );
  await shot(guest, '4g-guest-reloaded');
  await guest.getByRole('button', { name: '回到房間' }).click();
  await seatBack('客人按「回到房間」後回到同一局原來的座位');
  await shot(guest, '4h-guest-rejoined');

  // 客人按「離開」（可能是誤觸）：開局畫面仍有「回到房間」，回得去原座位；房主端看到他離線
  guest.dismissConfirm = true;
  await guest.getByRole('button', { name: '離開' }).click();
  await guest.waitForTimeout(500);
  guest.dismissConfirm = false;
  check(
    guest.confirms === 1 && (await guest.locator('main.game').count()) === 1,
    '客人按「離開」會先確認，取消後仍在遊戲裡',
  );
  const releasesBefore = await guest.evaluate(() => window.__wl.releases);
  await guest.getByRole('button', { name: '離開' }).click();
  await guest.waitForSelector('.host-resume', { timeout: 15_000 });
  check(
    (await guest.evaluate(() => window.__wl.releases)) > releasesBefore,
    '客人離開房間時放掉螢幕保持開啟',
  );
  check(
    (await guest.textContent('.host-resume h2')).includes(code),
    '客人按「離開」後，開局畫面仍提示回到房間',
  );
  await host.waitForSelector('text=等他回來', { timeout: 20_000 });
  await guest.getByRole('button', { name: '回到房間' }).click();
  await seatBack('客人按「離開」後再按「回到房間」，回到原來的座位');
  // 房主按「離開」會先確認（避免誤觸）：取消就留在遊戲裡
  host.dismissConfirm = true;
  await host.getByRole('button', { name: '離開' }).click();
  await host.waitForTimeout(500);
  host.dismissConfirm = false;
  check(
    host.confirms === 1 && (await host.locator('main.game').count()) === 1,
    '房主按「離開」會先確認，取消後仍在遊戲裡',
  );

  // 房主離開：房間關閉，客人看到連線中斷
  await host.getByRole('button', { name: '離開' }).click();
  // 房間已經關了：重連會被告知房間不在，最後蓋上「無法繼續」的說明
  const hostLeftAt = Date.now();
  await guest.waitForSelector('text=這一局無法繼續', { timeout: 30_000 });
  const lostAfter = Math.round((Date.now() - hostLeftAt) / 1000);
  check(true, `房主離開後客人看到連線中斷的說明（約 ${lostAfter} 秒）`);
  await shot(guest, '5-guest-lost');
  await guest.getByRole('button', { name: '回開局畫面' }).click();
  await guest.waitForSelector('.setup-actions', { timeout: 5000 });
  check(true, '客人可以回開局畫面');
  check(
    (await guest.locator('.host-resume').count()) === 0,
    '房間關閉、客人離開後，開局畫面不再提示回到房間',
  );

  // 找不到房號
  await guest.getByRole('radio', { name: /線上對戰/ }).check();
  await guest.getByRole('button', { name: '輸入房號加入' }).click();
  await guest.fill('.room-code-input input', 'ZZZZZ');
  await guest.getByRole('button', { name: '加入', exact: true }).click();
  await guest.waitForSelector('text=找不到這個房間', { timeout: 15_000 });
  check(true, '房號不存在時顯示說明');
} catch (error) {
  problems.push(`流程中斷：${error.message}`);
  say(`中繼狀態：${JSON.stringify(relay.stats())}`);
  for (const [name, page] of [
    ['host', host],
    ['guest', guest],
  ]) {
    if (page) await shot(page, `x-fail-${name}`).catch(() => undefined);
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
