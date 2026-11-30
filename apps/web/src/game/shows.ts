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
      /** 起點加上每一步到的格子 */
      readonly path: readonly CellKey[];
    };

export function showFor(events: readonly GameEvent[], view: PlayerView): Show | null {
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
      return { kind: 'dolphin', explorer: rider.id, color: rider.color, path };
    }
  }
  return null;
}

/** 各段動畫的長度（毫秒） */
export const SHOW_TIMES = {
  die: { roll: 1200, hold: 1400 },
  dieFast: { roll: 600, hold: 700 },
  dolphin: { surface: 700, step: 600, dive: 700 },
} as const;

export const dieTimes = (fast: boolean) => (fast ? SHOW_TIMES.dieFast : SHOW_TIMES.die);

/** 電腦要等這麼久，玩家才看得完 */
export function showMillis(show: Show | null, fast: boolean): number {
  if (!show) return 0;
  if (show.kind === 'die') {
    const { roll, hold } = dieTimes(fast);
    return roll + hold;
  }
  const { surface, step, dive } = SHOW_TIMES.dolphin;
  return surface + step * (show.path.length - 1) + dive;
}
