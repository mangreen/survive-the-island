import { createRoom } from '@sti/room';
import { applyAction, createGame, createRandom, viewFor, type GameEvent } from '@sti/rules';
import { PLAYER_COUNTS, escapingAction, settings } from '@sti/rules/testing';
import { describe, expect, it } from 'vitest';
import { t } from '../i18n';
import { isImportant, logItems, type LogNames, type LogStep } from './log';
import { createLocalSession } from './session';
import { settle } from './testing';

const owners = new Map([
  [1, 1],
  [2, 2],
  [3, 2],
]);
const names: LogNames = {
  name: (player) => `玩家${player}號`,
  ownerOf: (id) => owners.get(id)!,
  creaturesSteered: true,
};

const lines = (history: LogStep[], with_: LogNames = names) =>
  logItems(history, with_).flatMap((item) => (item.kind === 'news' ? item.lines : []));
const one = (...events: GameEvent[]) => lines([{ step: 1, events }]);

const walk = (explorerId: number, cell: string): GameEvent => ({
  type: 'explorerMoved',
  cause: 'move',
  player: 1,
  explorerId,
  from: { kind: 'tile', cell: '0,0' },
  to: { kind: 'tile', cell },
});

describe('遊戲紀錄', () => {
  it('翻出大漩渦：誰沉的、翻到什麼、造成什麼，依發生順序', () => {
    const cell = '1,1';
    expect(
      one(
        { type: 'tileSunk', cause: 'sink', player: 1, cell, terrain: 'beach' },
        { type: 'explorerFellIn', cause: 'sink', explorerId: 1, cell },
        { type: 'tileRevealed', cause: 'sink', cell, back: 'whirlpool' },
        { type: 'boatDestroyed', cause: 'whirlpool', boatId: 0, cell },
        { type: 'explorerLost', cause: 'whirlpool', explorerId: 2, cell },
        { type: 'explorerLost', cause: 'whirlpool', explorerId: 3, cell },
        { type: 'explorerLost', cause: 'whirlpool', explorerId: 1, cell },
        { type: 'creatureRemoved', cause: 'whirlpool', creature: 'shark', id: 0, cell },
      ),
    ).toEqual([
      '玩家1號沉掉一塊沙灘。',
      '板塊沉了，玩家1號的 1 個人物落海。',
      '翻開「大漩渦」：這一格和相鄰海格上的東西全部捲走。',
      '大漩渦捲走 1 艘船。',
      '玩家2號的 2 個人物被大漩渦捲走，出局。',
      '玩家1號的 1 個人物被大漩渦捲走，出局。',
      '大漩渦捲走 1 隻鯊魚。',
    ]);
  });

  it('烏賊：出現、被擲骰移動、吃人、被趕走，各有一句', () => {
    const cell = '1,1';
    expect(
      one(
        { type: 'squidPlaced', cause: 'sink', id: 0, cell },
        { type: 'squidMoved', cause: 'die', id: 0, from: cell, to: '2,1' },
        { type: 'squidMoved', cause: 'die', id: 0, from: '2,1', to: '3,1' },
        { type: 'explorerLost', cause: 'squid', explorerId: 2, cell: '3,1' },
        { type: 'creatureRemoved', cause: 'squid', creature: 'whale', id: 1, cell: '3,1' },
        { type: 'squidRemoved', cause: 'whale', id: 0, cell: '3,1' },
      ),
    ).toEqual([
      '巨型烏賊出現在這一格。',
      '烏賊移動 2 格。',
      '玩家2號的 1 個人物被烏賊吃掉，出局。',
      '鯨魚被烏賊趕走，離開棋盤。',
      '烏賊被鯨魚撞走，離開棋盤。',
    ]);
    expect(one({ type: 'squidMoved', cause: 'tile', id: 0, from: cell, to: '2,1' })).toEqual([
      '一隻烏賊潛到別的海格。',
    ]);
    // 文字跟著牌的說法：取代鯨魚時那張牌叫「烏賊防禦」，不能寫成鯨魚
    for (const [mode, label] of [
      ['replace', '烏賊防禦'],
      ['add', '鯨魚防禦'],
    ] as const) {
      const said = lines(
        [{ step: 1, events: [{ type: 'squidRemoved', cause: 'defense', id: 0, cell }] }],
        {
          ...names,
          squid: mode,
        },
      );
      expect(said).toEqual([`烏賊被「${label}」牌趕走，離開棋盤。`]);
    }
    expect(one({ type: 'squidRemoved', cause: 'whirlpool', id: 0, cell })).toEqual([
      '大漩渦捲走 1 隻烏賊。',
    ]);
  });

  it('挑戰 #2、#4：火山當作大漩渦時，紀錄說明這局不爆發', () => {
    const cell = '1,1';
    expect(
      one(
        { type: 'tileRevealed', cause: 'sink', cell, back: 'volcano', asWhirlpool: true },
        { type: 'gameEnded', cause: 'lastExplorer' },
      ),
    ).toEqual([t.game.log.revealed.volcanoWhirlpool]);
  });

  it('一次走一步的移動合成一句；換了棋子就分開', () => {
    const history: LogStep[] = [
      { step: 1, events: [walk(1, 'a')] },
      { step: 2, events: [walk(1, 'b')] },
      { step: 3, events: [walk(2, 'c'), { type: 'moveEnded', cause: 'move', player: 1 }] },
    ];
    expect(lines(history)).toEqual([
      '玩家1號的人物移動 2 步，走到另一塊板塊。',
      '玩家1號的人物移動 1 步，走到另一塊板塊。',
    ]);
  });

  it('每件事照發生順序編號；回合標題不占號碼，後面的事不改掉前面的號碼', () => {
    const history: LogStep[] = [
      { step: 1, events: [{ type: 'turnStarted', cause: 'turn', player: 1 }] },
      { step: 2, events: [walk(1, 'a')] },
      { step: 3, events: [walk(1, 'b')] },
      { step: 4, events: [walk(2, 'c')] },
    ];
    const numbers = (until: number) =>
      logItems(history.slice(0, until), names).flatMap((item) =>
        item.kind === 'news' ? [item.no] : [],
      );
    // 同一隻棋子接著走是同一件事，號碼不變
    expect(numbers(2)).toEqual([1]);
    expect(numbers(3)).toEqual([1]);
    expect(numbers(4)).toEqual([1, 2]);
  });

  it('生物移動寫出是誰移的、走幾格；自然模式不掛在玩家名下', () => {
    const crawl = (from: string, to: string): GameEvent => ({
      type: 'creatureMoved',
      cause: 'die',
      creature: 'whale',
      id: 0,
      from,
      to,
    });
    const history: LogStep[] = [
      { step: 1, events: [{ type: 'dieRolled', cause: 'die', player: 2, die: 'whale' }] },
      { step: 2, events: [crawl('a', 'b'), crawl('b', 'c')] },
    ];
    expect(lines(history)).toEqual(['玩家2號擲出鯨魚。', '玩家2號讓鯨魚移動 2 格。']);
    expect(lines(history, { ...names, creaturesSteered: false })[1]).toBe('鯨魚移動 2 格。');
  });

  it('擲到場上沒有的生物會說明為什麼換人，換人另列一項', () => {
    const items = logItems(
      [
        {
          step: 1,
          events: [
            { type: 'dieRolled', cause: 'die', player: 1, die: 'shark' },
            { type: 'turnStarted', cause: 'turn', player: 2 },
          ],
        },
      ],
      names,
    );
    expect(items).toEqual([
      { kind: 'news', no: 1, step: 1, lines: ['玩家1號擲出鯊魚。', '場上沒有鯊魚，換下一位。'] },
      { kind: 'turn', step: 1, player: 2 },
    ]);
  });

  it('名字以數字結尾時和後面的字隔開', () => {
    const numbered = { ...names, name: (player: number) => `電腦 ${player}` };
    const events: GameEvent[] = [{ type: 'defenseDeclined', cause: 'player', player: 2 }];
    expect(lines([{ step: 1, events }], numbered)).toEqual(['電腦 2 沒有防禦。']);
  });

  it('收下的板塊只有自己看得到是什麼', () => {
    const events: GameEvent[] = [{ type: 'tileKept', cause: 'sink', player: 1 }];
    expect(lines([{ step: 1, events }])).toEqual(['玩家1號把翻到的板塊收進手裡（內容保密）。']);
    expect(lines([{ step: 1, events, gained: 'dolphin' }])).toEqual(['你翻到「海豚」，收進手裡。']);
  });

  it.each(PLAYER_COUNTS)(
    '%i 人整局：每件要緊的事都寫得出來，看不到的內容不會出現在紀錄裡',
    (players) => {
      let state = createGame(settings(players), [players, 9, 9, 2]);
      const random = createRandom([players, 2, 2, 2]);
      const cards = Object.values(t.game.cards).map((card) => card.label);
      const everyone: LogNames = {
        ...names,
        ownerOf: (id) => viewFor(state, 0).explorers[id]!.owner,
      };
      while (state.phase.kind !== 'over') {
        const result = applyAction(state, escapingAction(state, random));
        if (!result.ok) throw new Error(result.reason);
        state = result.state;
        const written = lines([{ step: 1, events: result.events }], everyone);
        if (isImportant(result.events)) expect(written.length).toBeGreaterThan(0);
        for (const line of written) expect(line).not.toContain('undefined');
        if (result.events.some((e) => e.type === 'tileKept')) {
          expect(written.some((line) => cards.some((card) => line.includes(card)))).toBe(false);
        }
        if (state.phase.kind === 'over') {
          expect(written).toContain(t.game.log.revealed.volcano);
        }
      }
    },
    120_000,
  );

  it('房間裡只有自己收的板塊帶著內容', async () => {
    const room = createRoom({
      settings: settings(3),
      seed: [4, 4, 4, 4],
      botSeed: 9,
      seats: ['bot', 'bot', 'bot'],
    });
    const queue: (() => void)[] = [];
    const session = createLocalSession(room, 0, {
      set: (run) => queue.push(run),
      clear: () => void queue.pop(),
    });
    session.subscribe(() => {});
    while (queue.length > 0) {
      queue.shift()!();
      await settle();
    }
    const { history, view } = session.getSnapshot();
    expect(view.phase.kind).toBe('over');
    const kept = history.flatMap((entry) =>
      entry.events.flatMap((e) => (e.type === 'tileKept' ? [{ entry, player: e.player }] : [])),
    );
    expect(kept.some((k) => k.player !== 0)).toBe(true);
    expect(kept.some((k) => k.player === 0)).toBe(true);
    for (const { entry, player } of kept) {
      expect(entry.gained !== undefined).toBe(player === 0);
    }
  });
});
