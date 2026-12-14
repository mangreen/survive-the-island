/** 每一段演出對應哪些音效、什麼時候響（毫秒，從演出開始算）。純函式，只看演出資料。 */
import type { GameEvent } from '@sti/rules';
import {
  attackTimes,
  dieTimes,
  repelTimes,
  surfaceTimes,
  tripTimes,
  volcanoTimes,
  whirlpoolTimes,
  SHOW_TIMES,
  type Show,
  type Trip,
} from '../game/shows';
import type { CueName } from './recipes';

export interface Timed {
  readonly cue: CueName;
  readonly at: number;
}

/** 一趟旅程太長時最多響這麼多下，免得吵 */
const MAX_LEG_SOUNDS = 8;

function legSound(trip: Trip, index: number, last: boolean): CueName {
  if (trip.role === 'boat') return 'boat';
  if (trip.role === 'creature') return trip.dive && (index === 0 || last) ? 'splash' : 'swim';
  const footing = last ? trip.to : trip.from;
  if (footing === 'sea') return 'swim';
  if (footing === 'boat') return 'boat';
  return 'step';
}

function tripCues(trip: Trip, fast: boolean): Timed[] {
  const { lead, leg, tail } = tripTimes(trip, fast);
  const legs = trip.via.length + 1;
  const cues: Timed[] = [];
  for (let i = 0; i < Math.min(legs, MAX_LEG_SOUNDS); i++) {
    cues.push({ cue: legSound(trip, i, i === legs - 1), at: lead + leg * i + leg * 0.35 });
  }
  if (trip.to === 'safe') cues.push({ cue: 'chime', at: lead + leg * legs + tail * 0.1 });
  return cues;
}

const creatureCall = (creature: 'shark' | 'whale' | 'serpent'): CueName[] =>
  creature === 'shark' ? ['snap'] : creature === 'whale' ? ['whaleCall'] : ['hiss', 'snap'];

export function cuesFor(show: Show, fast: boolean): Timed[] {
  switch (show.kind) {
    case 'die': {
      const { roll } = dieTimes(fast);
      return [
        { cue: 'rattle', at: 0 },
        { cue: 'thud', at: roll },
      ];
    }
    case 'travel':
      return show.trips.flatMap((trip) => tripCues(trip, fast));
    case 'dolphin': {
      const { surface, step } = SHOW_TIMES.dolphin;
      return [
        { cue: 'splash', at: 0 },
        { cue: 'dolphin', at: surface * 0.5 },
        ...show.path.slice(1).map((_, i) => ({ cue: 'splash' as const, at: surface + step * i })),
        { cue: 'dolphin', at: surface + step * (show.path.length - 1) },
      ];
    }
    case 'whirlpool': {
      const { open } = whirlpoolTimes(fast);
      return [
        { cue: 'sink', at: 0 },
        { cue: 'whirl', at: open * 0.6 },
      ];
    }
    case 'volcano': {
      const { sink, rise } = volcanoTimes(fast);
      return [
        { cue: 'sink', at: 0 },
        { cue: 'rumble', at: sink },
        { cue: 'boom', at: sink + rise },
        { cue: 'crackle', at: sink + rise + 150 },
      ];
    }
    case 'attack': {
      const { approach, strike } = attackTimes(fast, show.path.length > 1, show.creature);
      const hit = approach + strike * 0.45;
      return [
        ...(approach > 0 ? [{ cue: 'swim' as const, at: 0 }] : []),
        ...creatureCall(show.creature).map((cue) => ({ cue, at: hit })),
        ...(show.wrecked.length + show.eaten.length > 0
          ? [{ cue: 'thud' as const, at: hit + 120 }]
          : []),
        { cue: 'splash', at: hit + 200 },
      ];
    }
    case 'repel': {
      const { strike } = repelTimes(fast);
      return [
        { cue: 'ping', at: strike * 0.35 },
        { cue: 'splash', at: strike * 0.7 },
      ];
    }
    case 'surface': {
      const { sink, rise } = surfaceTimes(fast, show.creature);
      return [
        { cue: 'sink', at: 0 },
        { cue: 'splash', at: sink },
        ...creatureCall(show.creature).map((cue) => ({ cue, at: sink + rise * 0.4 })),
      ];
    }
  }
}

/**
 * 沒有大場面的步驟也該有聲音：
 * - 板塊沉了、又沒有翻出漩渦／火山／生物的演出（例如收進手裡的板塊）：沉下去的水聲。
 * 輪到你、遊戲結束的提示音依畫面狀態播（見 GameScreen），不在這裡。
 */
export function quietCues(events: readonly GameEvent[], hasShow: boolean): Timed[] {
  if (hasShow) return [];
  if (events.some((event) => event.type === 'tileSunk')) {
    return [
      { cue: 'sink', at: 0 },
      { cue: 'splash', at: 500 },
    ];
  }
  return [];
}
