/** Island 2024 棋盤上的查詢：誰在哪一格、哪些格子是水、筏的乘客與控制權。 */
import { isSpace, type CellKey } from './board';
import { RAFT_CAPACITY } from './config';
import type {
  IslandAdventurer,
  IslandCreaturePiece,
  IslandRaft,
  IslandState,
  PlayerId,
} from './types';

/** 還在場上、有機會被救的冒險者（在板塊、海裡或筏上） */
export const isActive = ({ at }: IslandAdventurer): boolean =>
  at.kind === 'tile' || at.kind === 'sea' || at.kind === 'raft';

export const hasAdventurersLeft = (state: IslandState, player: PlayerId): boolean =>
  state.adventurers.some((a) => a.owner === player && isActive(a));

/** 冒險者現在所在的格子（獲救或離場的沒有） */
export const cellOf = (state: IslandState, { at }: IslandAdventurer): CellKey | undefined => {
  if (at.kind === 'tile' || at.kind === 'sea') return at.cell;
  if (at.kind === 'raft') return state.rafts.find((raft) => raft.id === at.raft)?.cell;
  return undefined;
};

/** 這格上所有的冒險者（板塊上、水裡、筏上），依編號排列 */
export const adventurersAt = (state: IslandState, cell: CellKey): IslandAdventurer[] =>
  state.adventurers.filter((a) => isActive(a) && cellOf(state, a) === cell);

/** 水格：可下棋的格子，沒有板塊（沉了或本來就是水），也不是已翻出的火山 */
export const isWater = (state: IslandState, cell: CellKey): boolean =>
  isSpace(cell) && !(cell in state.tiles) && !state.volcanoes.includes(cell);

/** 這格現在能不能進（水格或還在的板塊；火山不能進） */
export const isOpenSpace = (state: IslandState, cell: CellKey): boolean =>
  isSpace(cell) && !state.volcanoes.includes(cell);

export const raftAt = (state: IslandState, cell: CellKey): IslandRaft | undefined =>
  state.rafts.find((raft) => raft.cell === cell);

export const creaturesAt = (state: IslandState, cell: CellKey): IslandCreaturePiece[] =>
  state.creatures.filter((creature) => creature.cell === cell);

export const passengersOf = (state: IslandState, raft: number): IslandAdventurer[] =>
  state.adventurers.filter((a) => a.at.kind === 'raft' && a.at.raft === raft);

export const swimmersAt = (state: IslandState, cell: CellKey): IslandAdventurer[] =>
  state.adventurers.filter((a) => a.at.kind === 'sea' && a.at.cell === cell);

export const raftRoom = (state: IslandState, raft: number): number =>
  RAFT_CAPACITY - passengersOf(state, raft).length;

/**
 * ISL-M6：空筏任何人都能動；有人的筏，要自己在筏上的冒險者人數不少於任何對手（平手雙方都能動）。
 */
export function canControl(state: IslandState, player: PlayerId, raft: number): boolean {
  const aboard = passengersOf(state, raft);
  if (aboard.length === 0) return true;
  const counts = new Map<PlayerId, number>();
  for (const { owner } of aboard) counts.set(owner, (counts.get(owner) ?? 0) + 1);
  const mine = counts.get(player) ?? 0;
  return mine > 0 && mine >= Math.max(...counts.values());
}
