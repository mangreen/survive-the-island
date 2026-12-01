/**
 * 每個情境：position 是 positions/ 裡的固定局面（房間紀錄的 JSON），run 是要走的操作。
 * 規則改到固定局面重播不過時，用 room 讓電腦代打到同樣的情況，重新存一份。
 */
/* global document, navigator, caches */
const target = (page, direction) => page.getByRole('button', { name: `${direction}一個目標` });

/** 紀錄到了 count 件為止：輪到自己就照畫面上的按鈕隨便走，電腦的回合就等 */
async function playUntil(page, press, more) {
  const entries = () =>
    page.evaluate(() => document.querySelector('.news p .log-no')?.textContent ?? '0');
  const count = Number(await entries()) + more;
  const choices = [
    page.locator('.popup .primary'),
    page.locator('.dock-card .primary, .dock-row .primary'),
    page.locator('.actions button:not([disabled])[aria-label="下一個目標"]'),
    page.locator('.actions .piece-list button, .actions .chips.values button'),
  ];
  const until = Date.now() + 90_000;
  let latest = 0;
  while (latest < count) {
    if (Date.now() > until) throw new Error(`紀錄停在第 ${latest} 件`);
    for (const choice of choices) {
      if ((await choice.count()) === 0) continue;
      await press(choice);
      break;
    }
    await page.waitForTimeout(600);
    latest = Math.max(latest, Number(await entries()));
  }
}

export const SCENARIOS = {
  /** 開局畫面：整頁和房間設定展開後 */
  home: {
    async run({ page, shot }) {
      await page.getByRole('button', { name: '開始遊戲' }).waitFor();
      await shot('top', { fullPage: true });
      await page.evaluate(() => {
        for (const details of document.querySelectorAll('details')) details.open = true;
      });
      await shot('open', { fullPage: true });
    },
  },
  /** 裝好、換新版、再關掉伺服器：重新整理仍打得開，能開新局 */
  offline: {
    ownServer: true,
    async run({ page, press, shot, server }) {
      await page.getByText('斷網也能玩').waitFor();
      await shot('ready');
      server.publish('next');
      await page.evaluate(async () => (await navigator.serviceWorker.getRegistration()).update());
      const update = page.getByRole('button', { name: '更新', exact: true });
      await update.waitFor();
      await shot('update');
      const reloaded = page.waitForEvent('load');
      await press(update);
      await reloaded;
      await page.getByText('斷網也能玩').waitFor();
      await page.waitForFunction(async () => {
        const names = await caches.keys();
        return names.length === 1 && names[0].endsWith('next');
      });
      server.close();
      await page.context().setOffline(true);
      await page.reload();
      await press(page.getByRole('button', { name: '開始遊戲' }));
      await page.locator('.game canvas').waitFor();
      await page.locator('.actions .prompt').first().waitFor();
      await page.waitForTimeout(1500);
      await shot('playing');
    },
  },
  /** 打到一半離開，回開局畫面接續：紀錄要照原樣補回 */
  resume: {
    position: 'move',
    async run({ page, press, shot, note }) {
      const openLog = async () => {
        await press(page.getByRole('button', { name: '紀錄', exact: true }));
        await page.locator('.log-list .log-no').first().waitFor();
        return page.locator('.log-list').innerText();
      };
      const before = await openLog();
      await press(page.getByRole('button', { name: '離開' }));
      await page.getByRole('button', { name: '繼續上一局' }).waitFor();
      await shot('saved');
      await press(page.getByRole('button', { name: '開始新遊戲' }));
      await shot('replace');
      // 重新整理後存檔還在
      await page.reload();
      await press(page.getByRole('button', { name: '繼續上一局' }));
      const after = await openLog();
      if (after !== before) throw new Error('接續後的紀錄和離開前不同');
      note(`紀錄補回 ${await page.locator('.log-list .log-no').count()} 件`);
      await shot('resumed');
    },
  },
  /** 6 人開局擺人：選分值、選位置 */
  place: {
    position: 'place',
    async run({ page, press, shot }) {
      const values = page.locator('.actions .chips.values button');
      await target(page, '下').or(values).first().waitFor();
      await shot('start');
      if ((await values.count()) > 0) await press(values);
      await press(target(page, '下'));
      await shot('confirm');
    },
  },
  /** 6 人打完：結算卡和「看棋盤」 */
  end: {
    position: 'end',
    async run({ page, press, shot }) {
      const peek = page.getByRole('button', { name: '看棋盤' });
      await peek.waitFor();
      await shot('result');
      await press(peek);
      await shot('board');
    },
  },
  /** 移動：選步數牌最多的棋子，走到最遠的一格 */
  move: {
    position: 'move',
    async run({ page, press, shot, note }) {
      const pieces = page.locator('.actions .piece-list button');
      await pieces.first().waitFor({ state: 'attached' });
      let best = { index: 0, badges: 0 };
      const total = await pieces.count();
      for (let index = 0; index < total; index++) {
        await press(pieces.nth(index));
        const badges = await page.locator('.step-badges span').count();
        if (badges > best.badges) best = { index, badges };
      }
      await press(pieces.nth(best.index));
      note(`步數牌 ${best.badges}`);
      await shot('pick');
      await press(target(page, '上'));
      await shot('far');
      note((await page.locator('.popup .primary').first().innerText()).trim());
      await press(page.locator('.popup .primary'));
      await shot('moved');
      await press(page.getByRole('button', { name: '紀錄', exact: true }));
      // 把自己這回合做完、讓電腦接著走，再開紀錄頁：清單要停在最新的一件
      await press(page.getByRole('button', { name: '輪到你' }));
      await playUntil(page, press, 6);
      await press(page.getByRole('button', { name: '紀錄', exact: true }));
      await page.waitForTimeout(500);
      const { numbers, below } = await page.locator('.log-list').evaluate((list) => ({
        numbers: [...list.querySelectorAll('.log-no')].map((no) => Number(no.textContent)),
        below: list.scrollHeight - list.scrollTop - list.clientHeight,
      }));
      if (numbers.some((no, i) => no !== i + 1)) throw new Error(`編號不連續：${numbers}`);
      if (below > 24) throw new Error(`清單沒有停在最新的地方，下面還有 ${Math.round(below)}px`);
      note(`紀錄 ${numbers.length} 件`);
      await shot('log');
    },
  },
  /** 海豚牌：選牌、選人、看海豚，再送出 */
  dolphin: {
    position: 'dolphin',
    async run({ page, press, shot }) {
      await page.locator('.hand button.card').first().waitFor();
      await press(page.locator('.hand button.card', { hasText: '海豚' }));
      const pieces = page.locator('.actions .piece-list button');
      if ((await pieces.count()) > 0) await press(pieces);
      await page.waitForTimeout(2000);
      await shot('peek');
      await press(target(page, '上'));
      await shot('target');
      await press(page.locator('.popup .primary'));
      // 趁還在游的時候拍，才能和探頭的樣子比對
      await page.waitForTimeout(1100);
      await shot('ride');
    },
  },
};
