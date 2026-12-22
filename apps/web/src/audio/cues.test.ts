import { describe, expect, it } from 'vitest';
import { cuesFor } from './cues';
import { RECIPES } from './recipes';
import { showMillis, type Show, type Trip } from '../game/shows';

const trip = (over: Partial<Trip>): Trip => ({
  key: 'explorer:1',
  role: 'explorer',
  via: [],
  from: 'land',
  to: 'land',
  riders: [],
  ...over,
});

const SHOWS: readonly Show[] = [
  { kind: 'die', player: 0, die: 'shark', wasted: false },
  { kind: 'dive', player: 0, face: 'dolphin', reach: 2, wasted: false },
  { kind: 'travel', trips: [trip({ key: 'dolphin:3', role: 'dolphin' })] },
  { kind: 'dolphin', explorer: 1, color: 0, player: 0, path: ['0,0', '1,0', '2,0'] },
  { kind: 'whirlpool', player: 0, cell: '0,0', swallowed: [] },
  { kind: 'volcano', player: 0, cell: '0,0', caught: [] },
  {
    kind: 'attack',
    creature: 'shark',
    id: 0,
    cell: '0,0',
    path: ['1,0', '0,0'],
    wrecked: ['boat:1'],
    eaten: [],
    fallen: [],
    spared: false,
    arrivals: [],
    expelled: [],
  },
  {
    kind: 'attack',
    creature: 'serpent',
    id: 0,
    cell: '0,0',
    path: [],
    wrecked: [],
    eaten: ['explorer:1'],
    fallen: [],
    spared: false,
    arrivals: [],
    expelled: [],
  },
  { kind: 'repel', creature: 'whale', id: 0, cell: '0,0' },
  { kind: 'surface', player: 0, creature: 'shark', id: 0, cell: '0,0', caught: [] },
  { kind: 'travel', trips: [trip({ via: ['1,0'] }), trip({ key: 'boat:1', role: 'boat' })] },
  { kind: 'travel', trips: [trip({ from: 'sea', to: 'safe', via: ['1,0', '2,0'] })] },
  {
    kind: 'travel',
    trips: [trip({ key: 'creature:shark:0', role: 'creature', creature: 'shark', dive: true })],
  },
  { kind: 'sink', player: 0, cell: '0,0', caught: [] },
  { kind: 'place', key: 'explorer:1', cell: '0,0', onWater: false },
  { kind: 'place', key: 'boat:1', cell: '0,0', onWater: true },
  { kind: 'boat', player: 0, boatId: 1, cell: '0,0', caught: ['explorer:1'] },
  { kind: 'repel', creature: 'squid', id: 0, cell: '0,0' },
  {
    kind: 'attack',
    creature: 'squid',
    id: 0,
    cell: '0,0',
    path: ['-2,0', '0,0'],
    wrecked: [],
    eaten: ['explorer:1'],
    fallen: [],
    spared: false,
    arrivals: [],
    expelled: [],
  },
  { kind: 'travel', trips: [trip({ key: 'squid:0', role: 'creature', via: ['1,0'] })] },
];

describe('演出對應的音效', () => {
  it.each(SHOWS.map((show, i) => [`${i} ${show.kind}`, show] as const))(
    '%s：每個演出都有聲音，配方存在，且響在演出時間內',
    (_, show) => {
      for (const fast of [false, true]) {
        const cues = cuesFor(show, fast);
        expect(cues.length).toBeGreaterThan(0);
        const total = showMillis(show, fast);
        for (const { cue, at } of cues) {
          expect(RECIPES[cue]).toBeDefined();
          expect(at).toBeGreaterThanOrEqual(0);
          expect(at).toBeLessThanOrEqual(total);
        }
      }
    },
  );

  it('游上安全島（獲救）會響起歡呼的和弦', () => {
    const cues = cuesFor(SHOWS[11]!, false).map((c) => c.cue);
    expect(cues).toContain('chime');
    expect(cues.filter((c) => c === 'swim' || c === 'step').length).toBeGreaterThan(0);
  });

  it('潛水骰帶水聲；海豚被移動時出水、叫、入水', () => {
    expect(cuesFor(SHOWS[1]!, false).map((c) => c.cue)).toEqual(['rattle', 'thud', 'splash']);
    expect(cuesFor(SHOWS[2]!, false).map((c) => c.cue)).toEqual(['splash', 'dolphin', 'splash']);
  });

  it('很長的路只響前幾下，不吵', () => {
    const via = Array.from({ length: 30 }, (_, i) => `${i},0`);
    const cues = cuesFor({ kind: 'travel', trips: [trip({ via })] }, false);
    expect(cues.length).toBeLessThanOrEqual(8);
  });
});
