import { describe, expect, it } from 'vitest';
import type { PlayerView } from '@sti/rules';
import { standingOf } from './standing';

const view = (places: [number, string][]): PlayerView =>
  ({
    explorers: places.map(([owner, kind], id) => ({
      id,
      owner,
      color: 0,
      value: 1,
      at: kind === 'safe' ? { kind, isle: 0 } : kind === 'lost' ? { kind } : { kind, cell: '0,0' },
    })),
  }) as unknown as PlayerView;

describe('玩家資訊卡的人數', () => {
  it('上岸和場上剩下的人物分開算，出局的不算剩下', () => {
    const v = view([
      [0, 'safe'],
      [0, 'sea'],
      [0, 'tile'],
      [0, 'lost'],
      [1, 'sea'],
    ]);
    expect(standingOf(v, 0)).toEqual({ rescued: 1, left: 2 });
    expect(standingOf(v, 1)).toEqual({ rescued: 0, left: 1 });
  });
});
