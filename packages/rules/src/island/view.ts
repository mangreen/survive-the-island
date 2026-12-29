/** 隱藏資訊的唯一出口：只挑看得到的欄位組出畫面資料，新增狀態欄位時預設不外流（ISL-H）。 */
import type { ColorId, PlayerId } from '../types';
import type { CellKey } from './board';
import type { IslandAbilityKind, IslandCreature, IslandTerrain } from './tiles';
import type { AdventurerAt, IslandPhase, IslandSettings, IslandState } from './types';

export interface IslandView {
  readonly you: PlayerId;
  readonly settings: IslandSettings;
  readonly phase: IslandPhase;
  readonly turnCount: number;
  /** 還沒拆的板塊只看得到地形，背面不外流 */
  readonly tiles: readonly { readonly cell: CellKey; readonly terrain: IslandTerrain }[];
  readonly volcanoes: readonly CellKey[];
  readonly adventurers: readonly {
    readonly id: number;
    readonly owner: PlayerId;
    /**
     * 固定編號：本人放上場的順序（人1、人2…），一輩子不變；有人離場，剩下的號碼不重排（ISL-H4）。
     * 只在同一位玩家內編號，所以要加上顏色一起看。
     */
    readonly number: number;
    readonly color: ColorId;
    readonly at: AdventurerAt;
    /** 獲救者對所有人公開；本人在布置階段、或房間開了「顯示自己的寶藏值」時看得到自己還在場上的人 */
    readonly value?: number;
  }[];
  /** 自己還沒放上場的寶藏值 */
  readonly unplaced: readonly number[];
  readonly unplacedCounts: readonly number[];
  readonly raftsToPlace: readonly number[];
  readonly rafts: readonly { readonly id: number; readonly cell: CellKey }[];
  readonly raftSupply: number;
  readonly creatures: readonly {
    readonly id: number;
    readonly kind: IslandCreature;
    readonly cell: CellKey;
  }[];
  /** 自己的能力板塊 */
  readonly hand: readonly IslandAbilityKind[];
  readonly handCounts: readonly number[];
}

/** 階段裡都是公開資訊；陣列另外複製，改畫面資料才不會改到遊戲狀態 */
function copyPhase(phase: IslandPhase): IslandPhase {
  // 回合階段（含 resume、待辦）都是純公開資料，轉一圈 JSON 就是深複製
  if (phase.kind === 'turn') return JSON.parse(JSON.stringify(phase)) as IslandPhase;
  if (phase.kind === 'over') {
    const { standings, winners } = phase.result;
    return {
      ...phase,
      result: { standings: standings.map((s) => ({ ...s })), winners: [...winners] },
    };
  }
  return { ...phase };
}

/**
 * 冒險者的固定編號：同一位玩家放上場的第幾個（從 1 起算）。
 * 冒險者離場（獲救、淘汰）後仍留在狀態裡，所以編號不會因為有人離開而改變。
 */
export function adventurerNumber(state: IslandState, id: number): number {
  const mine = state.adventurers.find((adventurer) => adventurer.id === id);
  if (!mine) throw new Error(`沒有這個冒險者：${id}`);
  return state.adventurers.filter((a) => a.owner === mine.owner && a.id <= id).length;
}

export function islandView(state: IslandState, player: PlayerId): IslandView {
  const hand = state.hands[player];
  if (!hand) throw new Error(`沒有這位玩家：${player}`);
  const setup = state.phase.kind === 'placeAdventurers' || state.phase.kind === 'placeRafts';
  const sees = (owner: PlayerId, at: AdventurerAt): boolean =>
    at.kind === 'rescued' ||
    (owner === player && at.kind !== 'lost' && (setup || state.settings.showOwnValues === true));
  return {
    you: player,
    settings: { ...state.settings },
    phase: copyPhase(state.phase),
    turnCount: state.turnCount,
    tiles: Object.entries(state.tiles).map(([cell, { terrain }]) => ({ cell, terrain })),
    volcanoes: [...state.volcanoes],
    adventurers: state.adventurers.map(({ id, owner, color, at, value }) => ({
      id,
      owner,
      number: adventurerNumber(state, id),
      color,
      at: { ...at },
      ...(sees(owner, at) ? { value } : {}),
    })),
    unplaced: [...state.supply[player]!],
    unplacedCounts: state.supply.map((values) => values.length),
    raftsToPlace: [...state.raftsToPlace],
    rafts: state.rafts.map(({ id, cell }) => ({ id, cell })),
    raftSupply: state.raftSupply,
    creatures: state.creatures.map(({ id, kind, cell }) => ({ id, kind, cell })),
    hand: [...hand],
    handCounts: state.hands.map((cards) => cards.length),
  };
}
