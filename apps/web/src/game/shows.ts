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
    }
  | {
      /** 生物咬船、撞船、纏人：破壞或吃掉東西 */
      readonly kind: 'attack';
      readonly creature: Creature;
      /** 這隻生物是誰；找不到時是 null（只演攻擊，不演游過去） */
      readonly id: number | null;
      readonly cell: CellKey;
      /** 這一步游過的格子，從出發的格子到攻擊的格子；沒有移動就是空的 */
      readonly path: readonly CellKey[];
      /** 被毀掉的船（boat:1） */
      readonly wrecked: readonly string[];
      /** 被吃掉的人物（explorer:3） */
      readonly eaten: readonly string[];
      /** 船毀了落水、但還活著的人物 */
      readonly fallen: readonly string[];
    }
  | {
      /** 防禦成功，生物被擊退離場 */
      readonly kind: 'repel';
      readonly creature: Creature;
      readonly id: number;
      readonly cell: CellKey;
    }
  | {
      /** 沉掉的板塊翻出鯊魚或鯨魚，從水裡冒出來 */
      readonly kind: 'surface';
      readonly player: PlayerId;
      readonly creature: 'shark' | 'whale';
      readonly id: number;
      readonly cell: CellKey;
      /** 原本站在這塊板塊上、現在掉進海裡的人物 */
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

/** 翻出鯊魚或鯨魚：板塊沉下去，生物從原地冒出來 */
function surfaceShow(events: readonly GameEvent[]): Show | null {
  const sunk = events.find((e) => e.type === 'tileSunk');
  const placed = events.find((e) => e.type === 'creaturePlaced');
  if (!sunk || !placed) return null;
  const caught = events.flatMap((e) =>
    e.type === 'explorerFellIn' && e.cause === 'sink' ? [`explorer:${e.explorerId}`] : [],
  );
  const { creature, id, cell } = placed;
  return { kind: 'surface', player: sunk.player, creature, id, cell, caught };
}

/** 生物破壞船、吃人，或被防禦擊退 */
function clashShow(events: readonly GameEvent[], view: PlayerView): Show | null {
  const repelled = events.find(
    (e): e is Extract<GameEvent, { type: 'creatureRemoved' }> =>
      e.type === 'creatureRemoved' && e.cause === 'defense',
  );
  if (repelled) {
    const { creature, id, cell } = repelled;
    return { kind: 'repel', creature, id, cell };
  }
  const wrecked: string[] = [];
  const eaten: string[] = [];
  const fallen: string[] = [];
  let creature: Creature | null = null;
  let cell: CellKey | null = null;
  for (const e of events) {
    if (e.type === 'boatDestroyed' && e.cause !== 'whirlpool') {
      wrecked.push(`boat:${e.boatId}`);
      [creature, cell] = [e.cause, e.cell];
    } else if (e.type === 'explorerFellIn' && e.cause !== 'sink') {
      fallen.push(`explorer:${e.explorerId}`);
      [creature, cell] = [e.cause, e.cell];
    } else if (e.type === 'explorerLost' && e.cause !== 'whirlpool') {
      eaten.push(`explorer:${e.explorerId}`);
      [creature, cell] = [e.cause, e.cell];
    }
  }
  if (!creature || !cell) return null;
  // 攻擊的那隻：這一步有移動就用移動的，否則是停在那一格的
  const moves = events.filter(
    (e) => e.type === 'creatureMoved' && e.creature === creature,
  ) as Extract<GameEvent, { type: 'creatureMoved' }>[];
  const first = moves[0];
  const id = first?.id ?? view[`${creature}s`].find((piece) => piece.cell === cell)?.id ?? null;
  const path = first ? [first.from, ...moves.map((move) => move.to)] : [];
  return { kind: 'attack', creature, id, cell, path, wrecked, eaten, fallen };
}

export function showFor(events: readonly GameEvent[], view: PlayerView): Show | null {
  const reveal = revealShow(events) ?? surfaceShow(events);
  if (reveal) return reveal;
  const clash = clashShow(events, view);
  if (clash) return clash;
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
  /** approach 是游向目標，只有這一步有移動才用 */
  attack: { approach: 900, strike: 1800, after: 600 },
  repel: { strike: 1500, after: 400 },
  surface: { sink: 700, rise: 1500, after: 500 },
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

export function attackTimes(fast: boolean, moved: boolean) {
  const { approach, strike, after } = SHOW_TIMES.attack;
  const rate = fast ? FAST_RATE : 1;
  return { approach: moved ? approach * rate : 0, strike: strike * rate, after: after * rate };
}

export function repelTimes(fast: boolean) {
  const { strike, after } = SHOW_TIMES.repel;
  const rate = fast ? FAST_RATE : 1;
  return { strike: strike * rate, after: after * rate };
}

export function surfaceTimes(fast: boolean) {
  const { sink, rise, after } = SHOW_TIMES.surface;
  const rate = fast ? FAST_RATE : 1;
  return { sink: sink * rate, rise: rise * rate, after: after * rate };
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
    case 'attack':
      return sum(attackTimes(fast, show.path.length > 1));
    case 'repel':
      return sum(repelTimes(fast));
    case 'surface':
      return sum(surfaceTimes(fast));
  }
}

/** 結果揭曉前先不開放操作，也不先講結果。骰子停下後只是多停一會兒，不擋操作 */
export function holdMillis(show: Show | null, fast: boolean): number {
  return show?.kind === 'die' ? dieTimes(fast).roll : showMillis(show, fast);
}
