/** 這一步有哪些事情要演給玩家看，以及要演多久。只讀事件和畫面資料。 */
import type { CellKey, Creature, GameEvent, PlayerId, PlayerView } from '@sti/rules';

export type Show =
  | {
      readonly kind: 'die';
      readonly player: PlayerId;
      readonly die: Creature;
      /** 場上沒有這種生物，直接換下一位 */
      readonly wasted: boolean;
    }
  | {
      readonly kind: 'dolphin';
      readonly explorer: number;
      readonly color: number;
      readonly player: PlayerId;
      /** 起點加上每一步到的格子 */
      readonly path: readonly CellKey[];
    }
  | {
      readonly kind: 'whirlpool';
      /** 沉掉這塊板塊的人 */
      readonly player: PlayerId;
      readonly cell: CellKey;
      /** 被捲走的船、人物、生物（explorer:3、boat:1、creature:shark:0） */
      readonly swallowed: readonly string[];
    }
  | {
      readonly kind: 'volcano';
      readonly player: PlayerId;
      readonly cell: CellKey;
      /** 原本站在這塊板塊上的人物 */
      readonly caught: readonly string[];
    };

/** 沉掉的板塊翻出大漩渦或火山時的演出 */
function revealShow(events: readonly GameEvent[]): Show | null {
  const sunk = events.find((e) => e.type === 'tileSunk');
  const revealed = events.find((e) => e.type === 'tileRevealed');
  if (!sunk || !revealed) return null;
  const { player, cell } = sunk;
  if (revealed.back === 'volcano') {
    const caught = events.flatMap((e) =>
      e.type === 'explorerFellIn' ? [`explorer:${e.explorerId}`] : [],
    );
    return { kind: 'volcano', player, cell, caught };
  }
  if (revealed.back !== 'whirlpool') return null;
  const swallowed = events.flatMap((e) => {
    if (e.type === 'explorerLost') return [`explorer:${e.explorerId}`];
    if (e.type === 'boatDestroyed') return [`boat:${e.boatId}`];
    return e.type === 'creatureRemoved' ? [`creature:${e.creature}:${e.id}`] : [];
  });
  return { kind: 'whirlpool', player, cell, swallowed };
}

export function showFor(events: readonly GameEvent[], view: PlayerView): Show | null {
  const reveal = revealShow(events);
  if (reveal) return reveal;
  for (const event of events) {
    if (event.type === 'dieRolled') {
      const { player, die } = event;
      return { kind: 'die', player, die, wasted: view[`${die}s`].length === 0 };
    }
    if (event.type === 'tilePlayed' && event.tile === 'dolphin') {
      const path: CellKey[] = [];
      let explorer: number | null = null;
      for (const move of events) {
        if (move.type !== 'explorerMoved' || move.cause !== 'tile' || move.to.kind !== 'sea') {
          continue;
        }
        if (explorer === null && move.from.kind === 'sea') path.push(move.from.cell);
        explorer = move.explorerId;
        path.push(move.to.cell);
      }
      const rider = view.explorers.find((e) => e.id === explorer);
      if (!rider || path.length < 2) return null;
      const { player } = event;
      return { kind: 'dolphin', player, explorer: rider.id, color: rider.color, path };
    }
  }
  return null;
}

/** 各段動畫的長度（毫秒） */
export const SHOW_TIMES = {
  die: { roll: 1200, hold: 1400 },
  dieFast: { roll: 600, hold: 700 },
  dolphin: { surface: 700, step: 600, dive: 700 },
  whirlpool: { open: 800, swallow: 2200, calm: 1200 },
  volcano: { sink: 700, rise: 1800, erupt: 3200 },
} as const;

/** 快速模式把大場面縮短 */
const FAST_RATE = 0.6;

export const dieTimes = (fast: boolean) => (fast ? SHOW_TIMES.dieFast : SHOW_TIMES.die);

export function whirlpoolTimes(fast: boolean) {
  const { open, swallow, calm } = SHOW_TIMES.whirlpool;
  const rate = fast ? FAST_RATE : 1;
  return { open: open * rate, swallow: swallow * rate, calm: calm * rate };
}

export function volcanoTimes(fast: boolean) {
  const { sink, rise, erupt } = SHOW_TIMES.volcano;
  const rate = fast ? FAST_RATE : 1;
  return { sink: sink * rate, rise: rise * rate, erupt: erupt * rate };
}

const sum = (times: Readonly<Record<string, number>>) =>
  Object.values(times).reduce((total, ms) => total + ms, 0);

/** 電腦要等這麼久，玩家才看得完 */
export function showMillis(show: Show | null, fast: boolean): number {
  if (!show) return 0;
  switch (show.kind) {
    case 'die':
      return sum(dieTimes(fast));
    case 'dolphin': {
      const { surface, step, dive } = SHOW_TIMES.dolphin;
      return surface + step * (show.path.length - 1) + dive;
    }
    case 'whirlpool':
      return sum(whirlpoolTimes(fast));
    case 'volcano':
      return sum(volcanoTimes(fast));
  }
}

/** 結果揭曉前先不開放操作，也不先講結果。骰子停下後只是多停一會兒，不擋操作 */
export function holdMillis(show: Show | null, fast: boolean): number {
  return show?.kind === 'die' ? dieTimes(fast).roll : showMillis(show, fast);
}
