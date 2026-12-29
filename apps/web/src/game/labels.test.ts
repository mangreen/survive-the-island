import type { Action, PlayerView } from '@sti/rules';
import { describe, expect, it } from 'vitest';
import {
  buttonLabel,
  cellMenuTitle,
  confirmLabel,
  promptText,
  subjectLabel,
  subjectNumber,
} from './labels';

const name = (player: number) => ['小明', '小華', '小美'][player]!;
const swimmer = (id: number, owner: number, number = id) => ({
  id,
  owner,
  number,
  color: owner,
  at: { kind: 'sea', cell: '2,0' },
});
const view = {
  you: 0,
  explorers: [swimmer(1, 1, 3), swimmer(2, 1, 5), swimmer(3, 2, 1)],
  dolphins: [{ id: 4, cell: '2,0', protects: 1 }],
  phase: { kind: 'turn', step: 'dive', player: 0, face: 'dolphin', reach: 2 },
} as unknown as PlayerView;

const move = (protect: number): Action => ({
  type: 'diveMove',
  player: 0,
  piece: { kind: 'dolphin', id: 4 },
  path: ['3,0'],
  protect,
});

describe('海豚與潛水骰的文字', () => {
  it('移海豚到好幾位泳者的格子時，確認按鈕寫出保護誰；同一位玩家的泳者加固定編號', () => {
    const others = [move(1), move(2), move(3)];
    const labels = others.map((a) => confirmLabel(a, null, { view, name, others }));
    expect(labels).toEqual([
      '確認改保護小華（人物 3）',
      '確認改保護小華（人物 5）',
      '確認改保護小美',
    ]);
  });

  it('移動有保護人的海豚：按鈕寫「離開人游過去」', () => {
    const only: Action = {
      type: 'diveMove',
      player: 0,
      piece: { kind: 'dolphin', id: 4 },
      path: ['3,0'],
    };
    const context = { view, name, others: [only] };
    expect(confirmLabel(only, null, context)).toBe('確認離開人游過去');
    const idle = {
      ...view,
      dolphins: [{ id: 4, cell: '2,0' }],
    } as unknown as PlayerView;
    expect(confirmLabel(only, null, { ...context, view: idle })).toBe('確認游過去');
    const others = [move(1), move(2)];
    expect(confirmLabel(move(3), null, { view, name, others: [...others, move(3)] })).toBe(
      '確認改保護小美',
    );
  });

  it('沒有保護選擇的潛水移動，依棋子種類寫確認文字', () => {
    const plain = (kind: 'boat' | 'dolphin' | 'shark'): Action => ({
      type: 'diveMove',
      player: 0,
      piece: { kind, id: 0 },
      path: ['3,0'],
    });
    expect(confirmLabel(plain('boat'))).toBe('確認開過去');
    expect(confirmLabel(plain('dolphin'))).toBe('確認游過去');
    expect(confirmLabel(plain('shark'))).toBe('確認移過去');
  });

  it('人在船上、跳進同一格的海裡是「下海」；游到別格才是「游過去」', () => {
    const aboard = {
      ...view,
      explorers: [{ id: 9, owner: 0, color: 0, at: { kind: 'boat', boat: 2 } }],
      boats: [{ id: 2, cell: '2,0' }],
    } as unknown as PlayerView;
    const to = (cell: string): Action => ({
      type: 'moveExplorer',
      player: 0,
      explorer: 9,
      to: { kind: 'sea', cell },
    });
    const context = { view: aboard, name, others: [] };
    expect(confirmLabel(to('2,0'), 1, context)).toBe('確認要下海（1 步）');
    expect(confirmLabel(to('3,0'), 1, context)).toBe('確認游過去（1 步）');
  });

  it('受保護的人帶海豚一起游、或自己游把海豚留下，確認文字分得出來', () => {
    const swim = (dolphin?: true): Action => ({
      type: 'moveExplorer',
      player: 0,
      explorer: 1,
      to: { kind: 'sea', cell: '3,0' },
      ...(dolphin ? { dolphin } : {}),
    });
    const others = [swim(), swim(true)];
    const context = { view, name, others };
    expect(confirmLabel(swim(true), 1, context)).toBe('確認帶海豚一起游（1 步）');
    expect(confirmLabel(swim(), 1, context)).toBe('確認自己游，海豚留下（1 步）');
    // 只有一種做法時，和平常一樣
    expect(confirmLabel(swim(), 1, { view, name, others: [swim()] })).toBe('確認游過去（1 步）');
  });

  it('改保護和選保護的按鈕寫出對象', () => {
    const state = { canDefend: false, canPlay: false };
    const swap: Action = { type: 'diveSwitch', player: 0, dolphin: 4, swimmer: 3 };
    expect(buttonLabel(view, swap, name, state)).toBe('海豚 1 改保護小美');
    const pick: Action = { type: 'protectSwimmers', player: 0, explorers: [1, 3] };
    expect(buttonLabel(view, pick, name, state)).toBe('受保護：小華、小美');
  });

  it('提示寫出骰到的點數和能走的距離；潛水（D）說明是任一空海格', () => {
    expect(promptText(view, [])).toBe('潛水骰：海豚、最多 2 格。');
    const dive = { ...view, phase: { ...view.phase, face: 'shark', reach: 'dive' } } as PlayerView;
    expect(promptText(dive, [])).toBe('潛水骰：鯊魚、D（任一空海格）。');
  });

  it('海豚在棋子清單裡有自己的名字', () => {
    const subject = { key: 'dolphin:4', kind: 'dolphin', id: 4, cell: '2,0' } as const;
    expect(subjectLabel(view, subject, [subject])).toBe('海豚 1');
  });
});

describe('烏賊的提示文字', () => {
  const turn = (phase: object, whales: number, squids: number) =>
    ({
      ...view,
      whales: Array.from({ length: whales }, (_, id) => ({ id, cell: '0,0' })),
      squids: Array.from({ length: squids }, (_, id) => ({ id, cell: '0,0' })),
      phase: { kind: 'turn', player: 0, ...phase },
    }) as unknown as PlayerView;
  const pick = { step: 'creature', die: 'whale' };

  it('骰到鯨魚：只有鯨魚說鯨魚、鯨魚和烏賊都在說「鯨魚／烏賊」、只剩烏賊說烏賊', () => {
    expect(promptText(turn(pick, 2, 0), [])).toBe('選一隻鯨魚移動，也可以不移動。');
    expect(promptText(turn(pick, 2, 1), [])).toBe('選一隻鯨魚／烏賊移動，也可以不移動。');
    expect(promptText(turn(pick, 0, 1), [])).toBe('選一隻烏賊移動，也可以不移動。');
  });

  it('其他骰面不受烏賊影響', () => {
    expect(promptText(turn({ step: 'creature', die: 'shark' }, 2, 1), [])).toBe(
      '選一隻鯊魚移動，也可以不移動。',
    );
  });

  it('防禦：烏賊在攻擊就說烏賊，鯨魚攻擊仍說鯨魚', () => {
    const defend = (squid: boolean) =>
      turn({ step: 'defend', die: 'whale', ask: [0], ...(squid && { squid: true }) }, 2, 1);
    const tile: Action[] = [{ type: 'defend', player: 0 }];
    expect(promptText(defend(true), tile)).toBe('烏賊要攻擊紅框那一格。要用防禦板塊趕走牠嗎？');
    expect(promptText(defend(false), tile)).toBe('鯨魚要攻擊紅框那一格。要用防禦板塊趕走牠嗎？');
  });

  it('烏賊已選定被吃的人物：只問那個人物的主人，並說明是你的人物', () => {
    const chosen = turn({ step: 'defend', die: 'whale', ask: [0], squid: true, victim: 3 }, 2, 1);
    expect(promptText(chosen, [{ type: 'defend', player: 0 }])).toBe(
      '烏賊選定要吃紅框那一格你的人物。要用防禦板塊趕走牠嗎？',
    );
    expect(promptText(chosen, [{ type: 'declineDefense', player: 0 }])).toBe(
      '烏賊選定要吃紅框那一格你的人物。你沒有能用的防禦板塊。',
    );
  });
});

describe('放置的確認卡片', () => {
  const place = (type: 'placeExplorer' | 'placeBoat' | 'placeSquid'): Action =>
    type === 'placeExplorer'
      ? { type, player: 0, color: 0, value: 1, cell: '0,0' }
      : ({ type, player: 0, cell: '0,0' } as Action);

  it('標題和確認鍵直接說放的是人、船還是烏賊', () => {
    for (const [type, what] of [
      ['placeExplorer', '人'],
      ['placeBoat', '船'],
      ['placeSquid', '烏賊'],
    ] as const) {
      const action = place(type);
      expect(cellMenuTitle([action])).toBe(`要在這裡放${what}？`);
      expect(confirmLabel(action, null, { view, name, others: [action] })).toBe(`確認放${what}`);
    }
  });

  it('不是放置時照舊問「要在這裡做什麼？」', () => {
    expect(cellMenuTitle([move(1)])).toBe('要在這裡做什麼？');
  });
});

describe('人物固定編號', () => {
  it('編號是放上場的順序，不因清單裡誰可選而改變', () => {
    const person = (id: number) =>
      ({ key: `explorer:${id}`, cell: '2,0', kind: 'explorer', id }) as const;
    // 本人放的第 1、2、3 個人物（id 7、9、12）；只有「人 3」還能選時清單只剩它
    const mine = {
      ...view,
      explorers: [swimmer(7, 0, 1), swimmer(9, 0, 2), swimmer(12, 0, 3)],
    } as unknown as PlayerView;
    expect(subjectNumber(mine, [person(7), person(9), person(12)], person(12))).toBe(3);
    expect(subjectNumber(mine, [person(12)], person(12))).toBe(3);
    expect(subjectLabel(mine, person(12), [person(12)], true)).toBe('人物 3');
  });
});
