/** 每一段演出對應哪些音效、什麼時候響（毫秒，從演出開始算）。純函式，只看演出資料。 */
import {
  attackMoves,
  attackTimes,
  dieTimes,
  repelTimes,
  boatTimes,
  placeTimes,
  sinkTimes,
  surfaceTimes,
  tripTimes,
  volcanoTimes,
  whirlpoolTimes,
  rideTimes,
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
  if (trip.role === 'creature' && trip.key.startsWith('squid:')) {
    return trip.dive && (index === 0 || last) ? 'splash' : trip.dive ? 'swim' : 'jet';
  }
  if (trip.role === 'creature') return trip.dive && (index === 0 || last) ? 'splash' : 'swim';
  const footing = last ? trip.to : trip.from;
  if (footing === 'sea') return 'swim';
  if (footing === 'boat') return 'boat';
  return 'step';
}

function tripCues(trip: Trip, fast: boolean): Timed[] {
  const { lead, leg, tail } = tripTimes(trip, fast);
  const legs = trip.via.length + 1;
  if (trip.role === 'dolphin' && trip.dive) {
    // 潛水骰 D：潛入一聲水花、水下游動、浮出一聲水花
    const cues: Timed[] = [{ cue: 'splash', at: lead * 0.5 }];
    for (let i = 0; i < Math.min(legs, MAX_LEG_SOUNDS); i++) {
      cues.push({ cue: 'swim', at: lead + leg * i + leg * 0.35 });
    }
    cues.push({ cue: 'splash', at: lead + leg * legs + tail * 0.3 });
    return cues;
  }
  if (trip.role === 'dolphin') {
    // 海豚被潛水骰移動：一格一跳，每跳出水一聲、第一跳空中叫一聲、最後入水一聲
    const cues: Timed[] = [];
    for (let i = 0; i < Math.min(legs, MAX_LEG_SOUNDS); i++) {
      cues.push({ cue: 'splash', at: lead + leg * i + leg * 0.05 });
      if (i === 0) cues.push({ cue: 'dolphin', at: lead + leg * 0.35 });
    }
    cues.push({ cue: 'splash', at: lead + leg * legs - tail * 0.1 });
    return cues;
  }
  const cues: Timed[] = [];
  for (let i = 0; i < Math.min(legs, MAX_LEG_SOUNDS); i++) {
    cues.push({ cue: legSound(trip, i, i === legs - 1), at: lead + leg * i + leg * 0.35 });
  }
  if (trip.to === 'safe') cues.push({ cue: 'chime', at: lead + leg * legs + tail * 0.1 });
  return cues;
}

const creatureCall = (creature: 'shark' | 'whale' | 'serpent' | 'squid'): CueName[] =>
  creature === 'shark'
    ? ['snap']
    : creature === 'whale'
      ? ['whaleCall']
      : creature === 'squid'
        ? ['squelch']
        : ['hiss', 'snap'];

export function cuesFor(show: Show, fast: boolean): Timed[] {
  switch (show.kind) {
    case 'die': {
      const { roll } = dieTimes(fast);
      return [
        { cue: 'rattle', at: 0 },
        { cue: 'thud', at: roll },
      ];
    }
    case 'dive': {
      // 潛水骰：骰子落地的同時帶一點水聲，跟一般的生物骰區分
      const { roll } = dieTimes(fast);
      return [
        { cue: 'rattle', at: 0 },
        { cue: 'thud', at: roll },
        { cue: 'splash', at: roll + 80 },
      ];
    }
    case 'travel':
      return show.trips.flatMap((trip) => tripCues(trip, fast));
    case 'dolphin': {
      const { surface, step } = rideTimes(show, fast);
      const hops = show.path
        .slice(1)
        .map((_, i) => ({ cue: 'splash' as const, at: surface + step * i }));
      // 帶著自己的海豚游：不用浮出、也不潛下，只有每一跳的水花
      if (show.token !== undefined) return hops;
      return [
        { cue: 'splash', at: 0 },
        { cue: 'dolphin', at: surface * 0.5 },
        ...hops,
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
      const { approach, strike } = attackTimes(fast, attackMoves(show), show.creature);
      const hit = approach + strike * 0.45;
      if (show.creature === 'squid') {
        // 噴射過去（一格一聲），腕一張開抓人，每吞一個人再一聲，最後水花
        const legs = Math.max(1, show.path.length - 1);
        const people = Math.max(1, show.eaten.length);
        return [
          ...(approach > 0
            ? Array.from({ length: Math.min(legs, 8) }, (_, i) => ({
                cue: 'jet' as const,
                at: (approach * i) / legs,
              }))
            : []),
          { cue: 'squelch', at: approach + strike * 0.2 },
          ...Array.from({ length: people }, (_, i) => ({
            cue: 'squelch' as const,
            at: approach + strike * (0.25 + (0.65 * (i + 1)) / people),
          })),
          { cue: 'splash', at: approach + strike * 0.9 },
        ];
      }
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
        ...(show.creature === 'squid' ? [{ cue: 'jet' as const, at: strike * 0.5 }] : []),
        { cue: 'splash', at: strike * 0.7 },
      ];
    }
    case 'sink': {
      const { sink } = sinkTimes(fast, show.caught.length);
      return [
        { cue: 'sink', at: 0 },
        { cue: 'splash', at: sink * 0.8 },
      ];
    }
    case 'place': {
      const { drop } = placeTimes(fast);
      return [{ cue: show.onWater ? 'splash' : 'step', at: drop }];
    }
    case 'boat': {
      const { sink, rise } = boatTimes(fast, show.caught.length);
      return [
        { cue: 'sink', at: 0 },
        { cue: 'splash', at: sink },
        { cue: 'ping', at: sink + rise * 0.5 },
      ];
    }
    case 'surface': {
      const { sink, rise } = surfaceTimes(fast, show.creature, show.caught.length);
      return [
        { cue: 'sink', at: 0 },
        { cue: 'splash', at: sink },
        ...creatureCall(show.creature).map((cue) => ({ cue, at: sink + rise * 0.4 })),
      ];
    }
  }
}
