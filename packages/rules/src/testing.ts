/** 測試共用：快速開局、隨機走完布置。 */
import { applyAction, createGame, legalActions } from './game';
import { turnStart } from './turn';
import { createRandom, type Seed } from './random';
import type { Action, ExplorerAt, GameSettings, GameState, Piece, PlayerId } from './types';

export const PLAYER_COUNTS = [2, 3, 4, 5, 6] as const;

export const settings = (playerCount: number): GameSettings => ({
  playerCount,
  tileBacks: 'bounded',
  creatures: 'player',
  sinking: 'player',
  twoColors: false,
});

export const newGame = (playerCount: number, seed: Seed = [1, 2, 3, 4]): GameState =>
  createGame(settings(playerCount), seed);

export function act(state: GameState, action: Action): GameState {
  const result = applyAction(state, action);
  if (!result.ok) throw new Error(`測試動作被拒絕：${result.reason}`);
  return result.state;
}

export interface Scenario {
  /** 依序給編號 0、1、2…：[擁有者, 位置] */
  readonly explorers: readonly (readonly [PlayerId, ExplorerAt])[];
  readonly boats?: readonly string[];
  readonly serpents?: readonly string[];
  readonly sharks?: readonly string[];
  readonly whales?: readonly string[];
  /** 依玩家編號給手牌 */
  readonly hands?: GameState['hands'];
  /** 有給的話取代整座島 */
  readonly tiles?: GameState['tiles'];
}

const pieces = (cells: readonly string[] = []): Piece[] => cells.map((cell, id) => ({ id, cell }));

/** 直接擺出一個盤面，輪到玩家 0 移動。沒指定的生物就是沒有。 */
export function scenario(setup: Scenario): GameState {
  const base = newGame(4);
  const state: GameState = {
    ...base,
    explorers: setup.explorers.map(([owner, at], id) => ({
      id,
      owner,
      color: owner,
      at,
      value: 1,
    })),
    supply: base.supply.map(() => []),
    boatsToPlace: base.boatsToPlace.map(() => 0),
    boats: pieces(setup.boats),
    serpents: pieces(setup.serpents),
    sharks: pieces(setup.sharks),
    whales: pieces(setup.whales),
    nextIds: {
      boat: setup.boats?.length ?? 0,
      shark: setup.sharks?.length ?? 0,
      whale: setup.whales?.length ?? 0,
    },
    tiles: setup.tiles ?? base.tiles,
    hands: base.hands.map((hand, i) => setup.hands?.[i] ?? hand),
  };
  return { ...state, turnCount: 1, phase: turnStart(state, 0) };
}

/** 隨機挑合法動作，走完指定的布置階段（all 是兩個都走完） */
export function playSetup(
  start: GameState,
  stage: 'explorers' | 'boats' | 'all',
  choiceSeed = 0,
): { state: GameState; actions: Action[] } {
  const stages = { explorers: ['placeExplorers'], boats: ['placeBoats'] };
  const active: string[] = stage === 'all' ? [...stages.explorers, ...stages.boats] : stages[stage];
  const random = createRandom([choiceSeed, 8, 8, 8]);
  const actions: Action[] = [];
  let state = start;
  while (active.includes(state.phase.kind)) {
    const options = legalActions(state);
    const action = options[random.int(options.length)];
    if (!action) throw new Error('布置階段沒有合法動作');
    state = act(state, action);
    actions.push(action);
  }
  return { state, actions };
}
