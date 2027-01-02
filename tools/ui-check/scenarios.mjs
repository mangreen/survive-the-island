/* global process, getComputedStyle, HTMLInputElement, Event */
/**
 * 每個情境：position 是 positions/ 裡的固定局面（房間紀錄的 JSON），run 是要走的操作。
 * 規則改到固定局面重播不過時，用 room 讓電腦代打到同樣的情況，重新存一份。
 */
/* global document, navigator, caches, localStorage */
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

async function perfRun({ page, press, shot, note }) {
  await page.locator('.stage canvas').waitFor({ state: 'attached' });
  await press(page.getByRole('group', { name: '面板分頁' }).getByRole('button', { name: '設定' }));
  const panel = page.locator('.settings-panel');
  await press(panel.getByRole('checkbox', { name: '顯示 FPS 與三角形' }));
  const stats = page.locator('.live-stats');
  await stats.waitFor();
  // 三角形是含陰影那一趟的總數：高畫質有陰影，低畫質沒有（手動選定就不會被自動降級）
  for (const name of ['高', '低']) {
    await press(panel.getByRole('radio', { name, exact: true }));
    await page.waitForTimeout(2500);
    const text = (await stats.innerText()).replace(/\s+/g, ' ');
    note(`畫質${name}：${text}`);
  }
  await shot('stats');
}

export const SCENARIOS = {
  /** Island 2024 場景檢視（需要 QUERY='?island=scene'）：棋盤、板塊、救援島 */
  'island-scene': {
    async run({ page, shot }) {
      await page.locator('.stage canvas').waitFor({ state: 'attached' });
      await page.waitForTimeout(1500);
      await shot('board');
    },
  },
  /** 怪獸與火山造型比較（需要 QUERY='?designs'）：全部並排，再各看一列 */
  designs: {
    async run({ page, shot }) {
      await page.locator('.stage canvas').waitFor({ state: 'attached' });
      await page.waitForTimeout(1500);
      await shot('all');
      await page.getByRole('button', { name: '怪獸', exact: true }).click();
      await page.waitForTimeout(500);
      await shot('kaiju');
      await page.getByRole('button', { name: '火山', exact: true }).click();
      await page.waitForTimeout(500);
      await shot('volcano');
    },
  },
  /** 烏賊停止格的標示設計稿（需要 QUERY='?designs=squid'）：A 只標停、B 再標走不到並點開原因 */
  designsSquid: {
    async run({ page, shot }) {
      await page.locator('.stage canvas').waitFor({ state: 'attached' });
      await page.waitForTimeout(2500);
      await shot('a');
      await page.getByRole('button', { name: 'B 再標走不到的格子', exact: true }).click();
      await page.waitForTimeout(800);
      await shot('b');
      await page.locator('.squid-demo .blocked').nth(4).click();
      await page.waitForTimeout(400);
      await shot('b-why');
      const why = await page.locator('.squid-why').textContent();
      if (!why || why.includes('點一個')) throw new Error(`點 ✕ 沒有顯示原因：${why}`);
      // C：沒有「停」與 ✕ 小標，編號牌換色、走不到的格子塗灰
      await page.getByRole('button', { name: 'C 編號換色＋灰格', exact: true }).click();
      await page.waitForTimeout(800);
      await shot('c');
      const small = await page.locator('.squid-demo .stop-badges > *').count();
      if (small !== 0) throw new Error(`C 不該有小標，卻有 ${small} 個`);
      const tones = await page.locator('.target-numbers span[class*="tone-"]').count();
      if (tones < 3) throw new Error(`C 的編號牌沒換色：${tones}`);
      await page.getByRole('button', { name: '鯨魚藍・船橘', exact: true }).click();
      await page.waitForTimeout(500);
      await shot('c-whale-blue');
    },
  },
  /**
   * 怪獸 12 格與調整面板（需要 QUERY='?designs'，建議 --size 1366x768）：
   * 12 格並排、選一格放大、把圈調大、開亮邊、貼皮膚。環境變數 STEPS 可只跑前幾步（逗號分隔的步驟名）。
   */
  designsKaiju: {
    async run({ page, shot }) {
      const steps = new Set(
        (process.env.STEPS ?? 'grid,heading,one,tune,rim,skin,tone').split(','),
      );
      await page.locator('.stage canvas').waitFor({ state: 'attached' });
      await page.waitForTimeout(2500);
      await page.getByRole('button', { name: '怪獸 12 格', exact: true }).click();
      await page.waitForTimeout(800);
      if (steps.has('grid')) await shot('grid');
      // 只想看某個走向時：FACING='右後' 之類（按鈕上的字）
      if (process.env.FACING) {
        await page.getByRole('button', { name: process.env.FACING, exact: true }).click();
        await page.waitForTimeout(900);
      }
      // 12 格一起換走向：右前、右後、左前、左後（左邊是右邊的鏡像），再換回朝右
      if (steps.has('heading')) {
        for (const [name, key] of [
          ['右後', 'rightBack'],
          ['右前', 'rightFront'],
          ['左後（鏡像）', 'leftBack'],
          ['左前（鏡像）', 'leftFront'],
        ]) {
          await page.getByRole('button', { name, exact: true }).click();
          await page.waitForTimeout(900);
          await shot(`heading-${key}`);
        }
        await page.getByRole('button', { name: '右', exact: true }).click();
        await page.waitForTimeout(900);
      }
      if (steps.has('one') || steps.has('tune') || steps.has('rim') || steps.has('skin')) {
        await page.getByRole('button', { name: '第 0 圈', exact: true }).click();
        await page.waitForTimeout(800);
        if (steps.has('one')) await shot('ring0');
      }
      if (steps.has('tune')) {
        const slider = page.locator('.tuner-slider input').first();
        await slider.evaluate((el) => {
          const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
          set.call(el, '1.6');
          el.dispatchEvent(new Event('input', { bubbles: true }));
        });
        await page.waitForTimeout(600);
        await shot('tuned');
      }
      if (steps.has('rim')) {
        await page.getByRole('button', { name: '亮', exact: true }).click();
        await page.waitForTimeout(2500);
        await shot('rim');
      }
      if (steps.has('skin')) {
        await page.getByRole('button', { name: '細格', exact: true }).click();
        await page.waitForTimeout(1200);
        await shot('mosaic');
      }
      // 膚色：深、中、淺、白（每一種各一張；腹部一起換）
      if (steps.has('tone')) {
        for (const [name, key] of [
          ['深', 'dark'],
          ['中', 'mid'],
          ['淺', 'light'],
          ['白', 'white'],
        ]) {
          await page.getByRole('button', { name, exact: true }).click();
          await page.waitForTimeout(800);
          await shot(`tone-${key}`);
        }
      }
    },
  },
  /** 人物編號牌比較（需要 QUERY='?tags'）：五種畫法並排，再各看一種 */
  tags: {
    async run({ page, shot }) {
      await page.locator('.stage canvas').waitFor({ state: 'attached' });
      await page.waitForTimeout(1500);
      await shot('all');
      await page.getByRole('button', { name: 'A', exact: true }).click();
      await page.waitForTimeout(500);
      await shot('crown');
      await page.getByRole('button', { name: 'B', exact: true }).click();
      await page.waitForTimeout(500);
      await shot('tab');
      await page.getByRole('button', { name: 'C', exact: true }).click();
      await page.waitForTimeout(500);
      await shot('jersey');
      await page.getByRole('button', { name: 'D', exact: true }).click();
      await page.waitForTimeout(500);
      await shot('flag');
    },
  },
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
  /** 按鈕的點擊回饋：按下去的瞬間要有彈起的樣子，放開時不真的送出 */
  feedback: {
    async run({ page, shot, note }) {
      const start = page.getByRole('button', { name: '開始遊戲' });
      await start.waitFor();
      const box = await start.boundingBox();
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await page.waitForTimeout(60);
      const tapped = await start.evaluate((el) => el.classList.contains('tapped'));
      const scale = await start.evaluate((el) => getComputedStyle(el).transform);
      await shot('down');
      // 移開再放，不算點擊
      await page.mouse.move(2, 2);
      await page.mouse.up();
      if (!tapped) throw new Error('按下去沒有 tapped 回饋');
      if (scale === 'none') throw new Error('按住時沒有縮小');
      note?.('按下有回饋');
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
  /** 開局放人物：確認後棋子從上方落下，連拍幾張看落下的過程 */
  'place-drop': {
    position: 'place',
    async run({ page, press, shot }) {
      const values = page.locator('.actions .chips.values button');
      await target(page, '下').or(values).first().waitFor();
      if ((await values.count()) > 0) await press(values);
      await press(target(page, '下'));
      await press(page.getByRole('button', { name: '確認放人' }));
      for (let i = 0; i < 4; i++) await shot(`drop${i}`);
    },
  },
  /** 打開 ⚙ 設定的「顯示 FPS 與三角形」：左上角出現數字；記下實場景的三角形與 draw calls（軟體繪圖，FPS 不代表實機） */
  perf: {
    position: 'move',
    run: perfRun,
  },
  /** 同上，6 人打完的局面（棋盤上人最多） */
  'perf-end': {
    position: 'end',
    run: perfRun,
  },
  /** 6 人打完且最高分同分、上岸人數也同：結算要說明怎麼分出勝負 */
  tie: {
    position: 'tie',
    async run({ page, shot, note }) {
      const result = page.locator('.result');
      await result.waitFor();
      const text = await result.innerText();
      if (!text.includes('比自己進行過的回合數')) throw new Error('結算沒有說明同分的比法');
      if (!text.includes('回合）')) throw new Error('結算沒有列出一起比的人的回合數');
      note(text.split('\n').slice(0, 4).join(' / '));
      await shot('result');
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
  /** 設定分頁：切過去、關掉音效（音量滑桿跟著停用、設定存進這台裝置）、改畫質、切回行動 */
  settings: {
    position: 'move',
    async run({ page, press, shot, note }) {
      await page.locator('.actions .piece-list button').first().waitFor({ state: 'attached' });
      await press(
        page.getByRole('group', { name: '面板分頁' }).getByRole('button', { name: '設定' }),
      );
      const panel = page.locator('.settings-panel');
      await panel.waitFor();
      await shot('open');
      const volume = panel.getByRole('slider', { name: '音量', exact: true });
      if (await volume.isDisabled()) throw new Error('音效預設應該是開的');
      await press(panel.getByRole('checkbox').first());
      if (!(await volume.isDisabled())) throw new Error('關掉音效後音量滑桿應該停用');
      const saved = await page.evaluate(() => localStorage.getItem('sti.sound'));
      if (JSON.parse(saved ?? '{}').enabled !== false) throw new Error(`設定沒有存下來：${saved}`);
      note(`已存：${saved}`);
      // 頭頂形狀：名單旁的符號跟著開關
      const glyphs = () => page.locator('.players .glyph').count();
      if ((await glyphs()) === 0) throw new Error('形狀符號預設應該顯示');
      await press(panel.getByRole('checkbox', { name: '玩家形狀' }));
      if ((await glyphs()) !== 0) throw new Error('關掉玩家形狀後名單旁不該還有符號');
      const marks = await page.evaluate(() => localStorage.getItem('sti.marks'));
      if (JSON.parse(marks ?? '{}').shapes !== false)
        throw new Error(`形狀設定沒有存下來：${marks}`);
      note(`形狀：${marks}`);
      await press(panel.getByRole('radio', { name: '低' }));
      const quality = await page.evaluate(() => localStorage.getItem('sti.quality'));
      if (JSON.parse(quality ?? '{}').choice !== 'low')
        throw new Error(`畫質沒有存下來：${quality}`);
      note(`畫質：${quality}`);
      // 全螢幕：開了就真的進全螢幕，再按一次離開（不支援的瀏覽器不顯示這一列）
      const full = panel.getByRole('checkbox', { name: '全螢幕' });
      if ((await full.count()) > 0) {
        const inFull = () => page.evaluate(() => document.fullscreenElement !== null);
        await press(full);
        await page.waitForTimeout(400);
        if (!(await inFull())) throw new Error('打開「全螢幕」後應該進入全螢幕');
        if (!(await full.isChecked())) throw new Error('進入全螢幕後開關應該是開的');
        await press(full);
        await page.waitForTimeout(400);
        if (await inFull()) throw new Error('關掉「全螢幕」後應該離開全螢幕');
        note('全螢幕：進入／離開正常');
      } else {
        note('全螢幕：這個瀏覽器不支援，沒有顯示開關');
      }
      await shot('off');
      await press(
        page
          .getByRole('group', { name: '面板分頁' })
          .getByRole('button', { name: /^(行動|輪到你)$/ }),
      );
      await page.locator('.settings-panel').waitFor({ state: 'detached' });
    },
  },
  /** 移動：選步數牌最多的棋子，走到最遠的一格 */
  move: {
    position: 'move',
    async run({ page, press, shot, note }) {
      const pieces = page.locator('.actions .piece-list button');
      await pieces.first().waitFor({ state: 'attached' });
      await shot('start');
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

/** 潛水骰（挑戰 #6）：固定局面停在擲完潛水骰、要選棋子移動的那一步 */
for (const name of ['dive-dolphin', 'dive-creature']) {
  SCENARIOS[name] = {
    position: name,
    async run({ page, press, shot, note }) {
      const pieces = page.locator('.actions .piece-list button');
      await pieces.first().waitFor({ state: 'attached' });
      await page.waitForTimeout(800);
      const prompt = await page.evaluate(
        () => document.querySelector('.dock-card, .dock-row, .actions .prompt')?.textContent ?? '',
      );
      note(prompt.replace(/\s+/g, ' ').trim());
      await shot('start');
      await press(pieces.first());
      await shot('pick');
      await press(target(page, '下'));
      await shot('target');
      const confirms = page.locator('.popup .primary');
      note(`確認按鈕 ${await confirms.count()} 個：${(await confirms.allInnerTexts()).join('／')}`);
      await press(confirms.first());
      await page.waitForTimeout(1500);
      await shot('moved');
      // 換電腦擲骰：兩顆骰子在翻滾、停下
      const dice = page.locator('.dice-show');
      await dice.waitFor({ state: 'attached', timeout: 30_000 });
      await shot('rolling');
      await page.waitForTimeout(1500);
      await shot('rolled');
    },
  };
}

/** 潛水骰把海豚移到別格：選海豚、選目的地、確認，連拍躍出水面的幾個畫面（接管頁面時鐘，一格一格推進） */
SCENARIOS['dive-leap'] = {
  position: 'dive-dolphin',
  async run({ page, press, shot, note }) {
    const pieces = page.locator('.actions .piece-list button');
    await pieces.first().waitFor({ state: 'attached' });
    await page.waitForTimeout(600);
    const count = await pieces.count();
    for (let i = 0; i < count; i++) {
      const label = await pieces.nth(i).innerText();
      if (!label.includes('海豚')) continue;
      await press(pieces.nth(i));
      await press(target(page, '下'));
      note(`確認按鈕：${(await page.locator('.popup .primary').allInnerTexts()).join('／')}`);
      // 截圖本身要幾百毫秒，演出早就演完了；所以先把頁面的時鐘接管，自己一格一格推進
      await page.clock.install();
      await page.clock.runFor(50);
      await page.evaluate(() => document.querySelector('.popup .primary')?.click());
      for (let n = 1; n <= 4; n++) {
        await page.clock.runFor(150);
        await shot(`leap-${n}`);
      }
      return;
    }
    note('這個局面沒有可選的海豚');
  },
};

/** 受保護的泳者帶著海豚一起游：選人、選目的地、挑「帶海豚」，演出和海豚移動卡一樣跳過去 */
SCENARIOS['dive-carry'] = {
  position: 'dive-carry',
  async run({ page, press, shot, note }) {
    const pieces = page.locator('.actions .piece-list button');
    await pieces.first().waitFor({ state: 'attached' });
    await page.waitForTimeout(600);
    const count = await pieces.count();
    for (let i = 0; i < count; i++) {
      await press(pieces.nth(i));
      // 一個一個目標看過去，找到有「帶海豚」的那個
      for (let t = 0; t < 14; t++) {
        await press(target(page, '下'));
        const confirms = page.locator('.popup .primary');
        const labels = await confirms.allInnerTexts();
        if (labels.some((x) => x.includes('帶海豚'))) {
          note(`確認按鈕：${labels.join('／')}`);
          await shot('choose');
          await press(confirms.filter({ hasText: '帶海豚' }).first());
          await page.waitForTimeout(500);
          await shot('ride-1');
          await page.waitForTimeout(700);
          await shot('ride-2');
          await page.waitForTimeout(1500);
          await shot('after');
          return;
        }
      }
    }
    throw new Error('找不到可以帶海豚游的目的地');
  },
};

/**
 * 生物的場面（咬船、吃人、被擊退、翻出生物）：固定局面停在電腦動手的前一步，
 * 載入後每隔一小段拍一張，看整段演出。局面用 findShows 之類的方式從電腦對電腦的對局裡找出來。
 */
/**
 * 平常的移動（沒有攻擊）：生物潛行、船載著人航行、人跳、上船、下船。
 * 一樣用 CLIP 拍細一點的畫面；局面來自電腦對電腦的對局，停在這一步的前一步。
 */
const TRAVELS = [
  'creature-shark',
  'creature-whale',
  'creature-serpent',
  'squid-move',
  'squid-dive',
  'squid-move-defend',
  'squid-move-defend2',
  'dive-shark',
  'dive-whale',
  'boat-riders',
  'explorer-land-land',
  'explorer-sea-boat',
  'explorer-land-boat',
  'explorer-sea-sea',
  'explorer-safe',
];

const LIVE_CLICK = {
  'attack-squid-eat': '知道了',
  'repel-squid': '使用防禦',
};

for (const name of [
  ...TRAVELS.map((travel) => `travel-${travel}`),
  'attack-whale-boat',
  'attack-serpent-eat',
  'attack-serpent-boat-eat',
  'attack-shark-eat',
  'attack-squid-eat',
  'repel-shark',
  'repel-squid',
  'surface-whale',
  'surface-shark',
  'sink-people',
  'surface-boat',
  'travel-boat-sail',
]) {
  const fixture = name.startsWith('travel-') ? name : `clash-${name}`;
  SCENARIOS[fixture] = {
    position: fixture,
    async run({ page, shot }) {
      await page.locator('.game').waitFor();
      // PAUSE=1：先按暫停，電腦不會往下走蓋掉這一步的演出（SLOW 只放慢畫面時間，不放慢電腦的計時）
      if (process.env.PAUSE) await page.getByRole('button', { name: '暫停' }).click();
      // RESUME=1：載入後先暫停，等畫面穩定再繼續，電腦的下一步（局面停在它的前一步）就從頭拍到尾
      if (process.env.RESUME) {
        await page.getByRole('button', { name: '暫停' }).click();
        await page.waitForTimeout(2500);
        await page.getByRole('button', { name: '繼續' }).click();
      }
      // 有些局面停在真人的決定上（要不要防禦），按下去才現場演出這一步，棋子都還在盤面上
      const press = LIVE_CLICK[name];
      if (press) await page.getByRole('button', { name: press }).click();
      // CLIP=x,y,寬,高：只拍演出的那一塊，拍得快，才抓得到動作的每個階段
      const clip =
        process.env.CLIP === 'full' ? [0, 0, 1366, 768] : process.env.CLIP?.split(',').map(Number);
      for (let frame = 0; frame < (clip ? Number(process.env.CLIP_FRAMES ?? 40) : 12); frame++) {
        if (clip) {
          const [x, y, width, height] = clip;
          const file = `${process.env.CLIP_OUT}/${name}-c${String(frame).padStart(2, '0')}.jpg`;
          await page.screenshot({
            path: file,
            type: 'jpeg',
            quality: 80,
            clip: { x, y, width, height },
          });
        } else {
          await shot(`f${String(frame).padStart(2, '0')}`);
          await page.waitForTimeout(250);
        }
      }
    },
  };
}

/** 翻板放上巨型烏賊：綠框海格、選格、確認按鈕有字；放下後烏賊一直在場上 */
SCENARIOS['squid-place'] = {
  position: 'squid-place-human',
  async run({ page, press, shot, note }) {
    await page.locator('.game').waitFor();
    await page.waitForTimeout(800);
    await shot('prompt');
    await press(target(page, '下'));
    await page.waitForTimeout(400);
    const confirms = page.locator('.popup .primary');
    note(`確認按鈕：${(await confirms.allInnerTexts()).join('／')}`);
    await shot('chosen');
    await press(confirms.first());
    await page.waitForTimeout(1500);
    await shot('placing');
    await page.waitForTimeout(4000);
    await shot('after');
  },
};

/** 烏賊要吃人時，玩家自己選吃哪一個 */
SCENARIOS['squid-eat-choose'] = {
  position: 'squid-eat-human',
  async run({ page, press, shot, note }) {
    await page.locator('.game').waitFor();
    await page.waitForTimeout(800);
    await shot('prompt');
    const pieces = page.locator('.actions .piece-list button');
    note(`可選的人物：${(await pieces.allInnerTexts()).join('／')}`);
    await press(pieces.first());
    await press(target(page, '下'));
    await page.waitForTimeout(400);
    note(`確認按鈕：${(await page.locator('.popup .primary').allInnerTexts()).join('／')}`);
    await shot('chosen');
  },
};

/** 骰子的鯨魚面：烏賊取代＝整面烏賊；加入＝對角切成鯨魚、烏賊。凍結翻滾動畫，直接看停下的那一面 */
for (const name of ['addDie', 'replaceDie', 'addDive', 'replaceDive']) {
  SCENARIOS[`die-${name}`] = {
    position: `die-${name}`,
    async run({ page, shot, note }) {
      await page.addStyleTag({ content: '.die{animation:none !important}' });
      await page.locator('.dice-show').waitFor({ timeout: 20_000 });
      const box = await page.locator('.dice-show .die-view').first().boundingBox();
      note(`說明文字：${await page.locator('.dice-caption').innerText()}`);
      // 骰子的位置會浮動：以第一顆骰子為準，往旁邊與下方多截一些
      await shot('face', {
        clip: { x: box.x - 20, y: box.y - 20, width: box.width * 3.2, height: box.height + 110 },
      });
    },
  };
}

/** 烏賊移動後問真人要不要防禦：被攻擊的那一格上要看得到烏賊 */
SCENARIOS['squid-defend'] = {
  position: 'squid-defend-human',
  async run({ page, shot }) {
    await page.locator('.game').waitFor();
    await page.waitForTimeout(1500);
    await shot('ask');
    await page.waitForTimeout(3000);
    await shot('later');
  },
};

/** 詢問卡（dock-card）：說明自己一排、按鈕放在下面；潛水骰海星（任選）場上的烏賊也要能選 */
SCENARIOS['dock-card'] = {
  position: 'dock-card-starfish',
  async run({ page, shot, note }) {
    await page.locator('.game').waitFor();
    await page.waitForTimeout(1500);
    const card = page.locator('.dock-card');
    note(`卡片說明：${(await card.locator('p').allInnerTexts()).join('')}`);
    note(`卡片按鈕：${(await card.locator('.dock-actions button').allInnerTexts()).join('／')}`);
    await shot('card');
  },
};

/** 開發者模式：單人離線擲骰時，操作區有「指定骰面」（DEV=1 先開著） */
for (const [name, position] of [
  ['die', 'dev-roll-die'],
  ['dive', 'dev-roll-dive'],
]) {
  SCENARIOS[`dev-roll-${name}`] = {
    position,
    async run({ page, shot, note }) {
      await page.locator('.game').waitFor();
      await page.waitForTimeout(4000);
      note(`指定骰面按鈕：${(await page.locator('.dev-roll button').allInnerTexts()).join('／')}`);
      await shot('panel');
    },
  };
}

/** 開發者模式：單人離線翻板塊時，操作區有「背面」篩選（DEV=1 先開著） */
SCENARIOS['dev-sink'] = {
  position: 'dev-sink',
  async run({ page, shot, note }) {
    await page.locator('.game').waitFor();
    await page.waitForTimeout(2500);
    const picker = page.locator('.dev-sink__select select');
    note(
      `背面（下拉選單）：${(await page.locator('.dev-sink__select option').allInnerTexts()).join('／')}`,
    );
    await shot('all');
    await picker.selectOption({ index: 1 });
    await page.waitForTimeout(600);
    note(`有 ${await page.locator('.actions select option, .target-count').count()} 個選項區`);
    await shot('filtered');
  },
};

/** 開發者模式：在「紀錄」點一件事回到那之後（DEV=1 先開著；從沉板塊那一步開始） */
SCENARIOS['dev-rewind'] = {
  position: 'dev-sink',
  async run({ page, press, shot, note }) {
    await page.locator('.game').waitFor();
    await page.waitForTimeout(2500);
    const first = async () => {
      const dock = page.locator('.dock').first();
      return (await dock.count())
        ? (await dock.innerText()).replace(/\s+/g, ' ').slice(0, 50)
        : '（沒有提示卡）';
    };
    const tab = page.getByRole('button', { name: '紀錄', exact: true });
    note(`起點：${await first()}`);
    await press(tab);
    await page.waitForTimeout(500);
    const rows = page.locator('.log-row');
    note(
      `可點的紀錄列：${await rows.count()}；提示：${await page.locator('.log-hint').innerText()}`,
    );
    await shot('log');
    await press(rows.nth(Math.max(0, (await rows.count()) - 3)));
    await page.waitForTimeout(300);
    note(`確認列：${await page.locator('.log-confirm > span').innerText()}`);
    await shot('confirm');
    await press(page.locator('.log-confirm button').first());
    await page.locator('.game').waitFor();
    await page.waitForTimeout(3500);
    note(`回溯後的提示：${await first()}；紀錄列：${await page.locator('.log-list li').count()}`);
    await shot('after');
  },
};
