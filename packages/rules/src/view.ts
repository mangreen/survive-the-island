/** 隱藏資訊的唯一出口：只挑看得到的欄位組出畫面資料，新增狀態欄位時預設不外流。 */
import type { CellKey, Terrain } from './board';
import { dolphinsOf, protectedOf } from './dolphins';
import { colorsOf } from './setup';
import type { HandKind } from './tiles';
import type {
  ColorId,
  ExplorerAt,
  GameSettings,
  GameState,
  Phase,
  Piece,
  PlayerId,
  TurnPhase,
} from './types';

export interface PlayerView {
  readonly you: PlayerId;
  readonly settings: GameSettings;
  readonly phase: Phase;
  readonly turnCount: number;
  readonly tiles: readonly { readonly cell: CellKey; readonly terrain: Terrain }[];
  readonly explorers: readonly {
    readonly id: number;
    readonly owner: PlayerId;
    /** 固定編號：本人放上場的順序（人物 1、2…），離場後其他人的號碼不重排 */
    readonly number: number;
    readonly color: ColorId;
    readonly at: ExplorerAt;
    /** 只有終局的獲救者才有（HID-3） */
    readonly value?: number;
  }[];
  /** 自己每個顏色還沒放上場的分值 */
  readonly unplaced: readonly { readonly color: ColorId; readonly values: readonly number[] }[];
  readonly unplacedCounts: readonly number[];
  readonly boatsToPlace: readonly number[];
  readonly boats: readonly Piece[];
  readonly serpents: readonly Piece[];
  readonly sharks: readonly Piece[];
  readonly whales: readonly Piece[];
  /** 巨型烏賊（擴充）；沒開烏賊的局沒有這個欄位 */
  readonly squids?: readonly Piece[];
  /** 海豚（挑戰 #6）；`protects` 是正在保護的泳者，空閒的沒有這個欄位 */
  readonly dolphins: readonly {
    readonly id: number;
    readonly cell: CellKey;
    readonly protects?: number;
  }[];
  /** 自己的手牌 */
  readonly hand: readonly HandKind[];
  readonly handCounts: readonly number[];
}

const copyPieces = (pieces: readonly Piece[]): Piece[] =>
  pieces.map(({ id, cell }) => ({ id, cell }));

/** 階段裡都是公開資訊；陣列另外複製，改畫面資料才不會改到遊戲狀態 */
function copyPhase(phase: Phase): Phase {
  if (phase.kind === 'over') {
    const { ranking, standings, winners } = phase.result;
    return {
      ...phase,
      result: { ranking, standings: standings.map((s) => ({ ...s })), winners: [...winners] },
    };
  }
  if (phase.kind !== 'turn') return { ...phase };
  if (phase.step === 'protect') {
    const resume = copyPhase(phase.resume) as TurnPhase;
    return { ...phase, spent: [...phase.spent], candidates: [...phase.candidates], resume };
  }
  if (phase.step === 'squidEat') {
    return { ...phase, spent: [...phase.spent], candidates: [...phase.candidates] };
  }
  if (phase.step !== 'defend') return { ...phase, spent: [...phase.spent] };
  return { ...phase, spent: [...phase.spent], ask: [...phase.ask] };
}

export function viewFor(state: GameState, player: PlayerId): PlayerView {
  const hand = state.hands[player];
  if (!hand) throw new Error(`沒有這位玩家：${player}`);
  return {
    you: player,
    settings: { ...state.settings },
    phase: copyPhase(state.phase),
    turnCount: state.turnCount,
    tiles: Object.entries(state.tiles).map(([cell, { terrain }]) => ({ cell, terrain })),
    explorers: state.explorers.map(({ id, owner, color, at, value }) => ({
      id,
      owner,
      number: state.explorers.filter((e) => e.owner === owner && e.id <= id).length,
      color,
      at: { ...at },
      ...(state.phase.kind === 'over' && at.kind === 'safe' ? { value } : {}),
    })),
    unplaced: colorsOf(state.settings, player).map((color) => ({
      color,
      values: [...state.supply[color]!],
    })),
    unplacedCounts: state.supply.map((values) => values.length),
    boatsToPlace: [...state.boatsToPlace],
    boats: copyPieces(state.boats),
    serpents: copyPieces(state.serpents),
    sharks: copyPieces(state.sharks),
    whales: copyPieces(state.whales),
    ...(state.squids && { squids: copyPieces(state.squids) }),
    dolphins: dolphinsOf(state).map((dolphin) => {
      const protects = protectedOf(state, dolphin);
      return { id: dolphin.id, cell: dolphin.cell, ...(protects !== undefined && { protects }) };
    }),
    hand: [...hand],
    handCounts: state.hands.map((cards) => cards.length),
  };
}
