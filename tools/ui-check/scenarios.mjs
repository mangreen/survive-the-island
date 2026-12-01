/**
 * 每個情境：position 是 positions/ 裡的固定局面（房間紀錄的 JSON），run 是要走的操作。
 * 規則改到固定局面重播不過時，用 room 讓電腦代打到同樣的情況，重新存一份。
 */
const target = (page, direction) => page.getByRole('button', { name: `${direction}一個目標` });

export const SCENARIOS = {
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
      await page.waitForTimeout(1500);
      await shot('ride');
    },
  },
};
