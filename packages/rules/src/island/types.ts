/** Island 2024 的遊戲狀態、動作與事件（M9；規格見 docs/rules-spec-island.md）。 */
import type { RandomState } from '../random';
import type { ColorId, PlayerId } from '../types';
import type { CellKey } from './board';
import type { IslandAbilityKind, IslandCreature, IslandTerrain, IslandTileKind } from './tiles';

export type { ColorId, PlayerId };

export interface IslandSettings {
  /** 2–6 人 */
  readonly playerCount: number;
  /** 房間設定「顯示自己的寶藏值」（預設關，Q1）：開了之後本人可以一直看到自己的值 */
  readonly showOwnValues?: boolean;
  /** 各座位對應的顏色，是 0…（人數 - 1）的排列；省略就是座位順序。拿來隨機分配顏色 */
  readonly colorOrder?: readonly ColorId[];
}

export interface IslandTile {
  readonly terrain: IslandTerrain;
  /** 隱藏：拆掉之前沒有人看得到（ISL-H2） */
  readonly back: IslandTileKind;
}

export type AdventurerAt =
  | { readonly kind: 'tile'; readonly cell: CellKey }
  /** 泳者 */
  | { readonly kind: 'sea'; readonly cell: CellKey }
  | { readonly kind: 'raft'; readonly raft: number }
  /** 已上救援島；island 是 `RESCUE_ISLANDS` 的編號 */
  | { readonly kind: 'rescued'; readonly island: number }
  /** 被淘汰（被生物吃掉、漩渦、火山、終局未獲救） */
  | { readonly kind: 'lost' };

export interface IslandAdventurer {
  readonly id: number;
  readonly owner: PlayerId;
  readonly color: ColorId;
  /** 隱藏：放完之後連本人都看不到，直到獲救（ISL-H1） */
  readonly value: number;
  readonly at: AdventurerAt;
}

export interface IslandRaft {
  readonly id: number;
  readonly cell: CellKey;
}

export interface IslandCreaturePiece {
  readonly id: number;
  readonly kind: IslandCreature;
  readonly cell: CellKey;
}

export interface IslandScore {
  readonly player: PlayerId;
  readonly score: number;
  readonly rescued: number;
  /** 進行過的回合數，同分同人數時少的贏 */
  readonly turns: number;
}

export interface IslandResult {
  /** 依名次排列；並列時座位在前的先列 */
  readonly standings: readonly IslandScore[];
  /** 多於一人表示共享勝利 */
  readonly winners: readonly PlayerId[];
}

export type IslandEndCause = 'volcano' | 'allSettled';

export type IslandPhase =
  | { readonly kind: 'placeAdventurers'; readonly player: PlayerId }
  | { readonly kind: 'placeRafts'; readonly player: PlayerId }
  | {
      readonly kind: 'turn';
      readonly player: PlayerId;
      /** 行動階段還剩幾個一格移動 */
      readonly movesLeft: number;
      /** 這回合已經游過泳的冒險者（ISL-M3） */
      readonly swum: readonly number[];
    }
  | { readonly kind: 'over'; readonly cause: IslandEndCause; readonly result: IslandResult };

/** 完整狀態，可直接存成 JSON。含隱藏資訊，給畫面前一定要經過 `islandView`。 */
export interface IslandState {
  readonly kind: 'island';
  readonly settings: IslandSettings;
  readonly rng: RandomState;
  readonly phase: IslandPhase;
  /** 已經開始的回合數；布置階段是 0 */
  readonly turnCount: number;
  /** 還沒拆的板塊 */
  readonly tiles: Readonly<Record<CellKey, IslandTile>>;
  /** 已翻出的火山（留在原處、不能再進入） */
  readonly volcanoes: readonly CellKey[];
  readonly adventurers: readonly IslandAdventurer[];
  /** 每位玩家還沒放上場的寶藏值 */
  readonly supply: readonly (readonly number[])[];
  /** 每位玩家布置時還要放的筏數 */
  readonly raftsToPlace: readonly number[];
  readonly rafts: readonly IslandRaft[];
  /** 還在供應區的筏（布置結束後才有意義；被淘汰的筏不會回來） */
  readonly raftSupply: number;
  readonly creatures: readonly IslandCreaturePiece[];
  /** 下一個新棋子的編號；離場的編號不重複使用 */
  readonly nextIds: Readonly<Record<'adventurer' | 'raft' | 'creature', number>>;
  /** 各玩家蓋著的能力板塊 */
  readonly hands: readonly (readonly IslandAbilityKind[])[];
}

export type IslandAction =
  | {
      readonly type: 'placeAdventurer';
      readonly player: PlayerId;
      readonly value: number;
      readonly cell: CellKey;
    }
  | { readonly type: 'placeRaft'; readonly player: PlayerId; readonly cell: CellKey };

export type IslandRejectReason =
  | 'wrong-phase'
  | 'not-your-turn'
  | 'unknown-cell'
  | 'no-tile'
  | 'tile-not-open'
  | 'value-unavailable'
  | 'not-raft-cell'
  | 'space-blocked';

/** 事件會給所有人看，不可放隱藏資訊（寶藏值、板塊背面） */
export type IslandEvent =
  | {
      readonly type: 'adventurerPlaced';
      readonly cause: 'setup';
      readonly player: PlayerId;
      readonly color: ColorId;
      readonly adventurerId: number;
      readonly cell: CellKey;
    }
  | {
      readonly type: 'raftPlaced';
      readonly cause: 'setup';
      readonly player: PlayerId;
      readonly raftId: number;
      readonly cell: CellKey;
    }
  | { readonly type: 'turnStarted'; readonly player: PlayerId; readonly turn: number };

export type IslandActionResult =
  | { readonly ok: true; readonly state: IslandState; readonly events: readonly IslandEvent[] }
  | { readonly ok: false; readonly reason: IslandRejectReason };
