/** Island 2024 的遊戲狀態、動作與事件（M9；規格見 docs/rules-spec-island.md）。 */
import type { RandomState } from '../random';
import type { ColorId, PlayerId } from '../types';
import type { CellKey } from './board';
import type {
  IslandAbilityKind,
  IslandCreature,
  IslandEffectKind,
  IslandTerrain,
  IslandTileKind,
} from './tiles';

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

/** 回合：行動 → 拆板塊 → 生物（拆板塊與生物在後續 PR 補上） */
export type TurnPhase = {
  readonly kind: 'turn';
  readonly player: PlayerId;
  /** 行動階段還剩幾個一格移動 */
  readonly movesLeft: number;
  /** 這回合已經游過泳的冒險者（ISL-M3） */
  readonly swum: readonly number[];
  /** 這回合要拆幾片板塊：1，沒有冒險者能救時 2（ISL-W4） */
  readonly sinks: number;
} & (
  | { readonly step: 'action' }
  /** ISL-M4：筏所在的格子泳者比空位多，等當前回合玩家選誰上筏；選完回到 resume */
  | {
      readonly step: 'board';
      readonly raft: number;
      readonly slots: number;
      readonly candidates: readonly number[];
      /** 上筏之後還要接著處理的生物互動 */
      readonly tasks: readonly ResolveTask[];
      readonly resume: TurnPhase;
    }
  /** 拆板塊：left 是這回合還要拆幾片（ISL-W1、W4） */
  | { readonly step: 'sink'; readonly left: number }
  /** 筏板塊（ISL-E3）：供應區沒有筏了，選一艘空筏移到 cell */
  | {
      readonly step: 'pickRaft';
      readonly cell: CellKey;
      readonly candidates: readonly number[];
      readonly resume: TurnPhase;
    }
  /** 怪獸板塊（ISL-E2）：兩隻怪獸都在場，選一隻移到 cell */
  | {
      readonly step: 'pickKaiju';
      readonly cell: CellKey;
      readonly candidates: readonly number[];
      readonly resume: TurnPhase;
    }
  /** 驅趕詢問（ISL-A5，比照 Atlantis 的 DEF-3）：被影響的冒險者的主人依序回答，ask[0] 是現在要回答的人，不論手上有沒有驅趕 */
  | {
      readonly step: 'repellent';
      readonly creature: number;
      readonly ask: readonly PlayerId[];
      readonly tasks: readonly ResolveTask[];
      readonly resume: TurnPhase;
    }
  /** 怪獸（Kaiju）把 piece 推到相鄰格，由當前回合玩家選去哪（ISL-C3） */
  | {
      readonly step: 'push';
      readonly piece: PushPiece;
      readonly options: readonly CellKey[];
      readonly tasks: readonly ResolveTask[];
      readonly resume: TurnPhase;
    }
  /** 拆完板塊，等當回合玩家擲生物骰（ISL-C1） */
  | { readonly step: 'creatures' }
  /** 骰到 face：當回合玩家選一隻該種生物與走法；走完處理互動後回到 resume */
  | {
      readonly step: 'creatureMove';
      readonly face: IslandCreature;
      readonly resume: TurnPhase;
    }
  /** 回合結束，馬上換下一位玩家（不會停留在這個狀態） */
  | { readonly step: 'endTurn' }
);

export type PushPiece =
  | { readonly kind: 'adventurer'; readonly id: number }
  | { readonly kind: 'creature'; readonly id: number };

/** 生物互動的待辦（見 `resolve.ts`） */
export type ResolveTask =
  | { readonly type: 'interact'; readonly creature: number }
  | { readonly type: 'push'; readonly piece: PushPiece };

export type IslandPhase =
  | { readonly kind: 'placeAdventurers'; readonly player: PlayerId }
  | { readonly kind: 'placeRafts'; readonly player: PlayerId }
  | TurnPhase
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
  /** 每位玩家進行過的回合數（同分同人數時少的贏） */
  readonly turnsTaken: readonly number[];
  /**
   * 剛拆掉、背面效果還沒處理的板塊（隱藏）。拆板塊時掉下去的人與原有生物先互動，之後才套用效果（ISL-W2、W3）。
   * 只存在於一個拆板塊的流程中，流程停在詢問時也還在；不會出現在 `islandView`。
   */
  readonly pendingEffect: { readonly cell: CellKey; readonly kind: IslandEffectKind } | null;
}

export type IslandAction =
  | {
      readonly type: 'placeAdventurer';
      readonly player: PlayerId;
      readonly value: number;
      readonly cell: CellKey;
    }
  | { readonly type: 'placeRaft'; readonly player: PlayerId; readonly cell: CellKey }
  /** 一格移動；步行或游泳由出發點與目的地決定（ISL-M1、M2） */
  | {
      readonly type: 'moveAdventurer';
      readonly player: PlayerId;
      readonly adventurer: number;
      readonly to: AdventurerDestination;
    }
  | {
      readonly type: 'moveRaft';
      readonly player: PlayerId;
      readonly raft: number;
      readonly cell: CellKey;
    }
  /** 筏上空位不夠時，選誰上筏（人數剛好是 slots） */
  | {
      readonly type: 'chooseBoarders';
      readonly player: PlayerId;
      readonly adventurers: readonly number[];
    }
  /** 結束行動階段（沒用完的移動作廢） */
  | { readonly type: 'endActions'; readonly player: PlayerId }
  /** 拆一片最薄的板塊（ISL-W1） */
  | { readonly type: 'sinkTile'; readonly player: PlayerId; readonly cell: CellKey }
  | { readonly type: 'pickRaft'; readonly player: PlayerId; readonly raft: number }
  | { readonly type: 'pickKaiju'; readonly player: PlayerId; readonly creature: number }
  /** 驅趕詢問：player 是回應的人，不是當回合玩家 */
  | { readonly type: 'useRepellent'; readonly player: PlayerId }
  | { readonly type: 'declineRepellent'; readonly player: PlayerId }
  | { readonly type: 'choosePush'; readonly player: PlayerId; readonly to: CellKey }
  /** 划槳（ISL-A1）：移動 1 艘空筏或你控制的筏 1～2 格 */
  | {
      readonly type: 'usePaddles';
      readonly player: PlayerId;
      readonly raft: number;
      readonly path: readonly CellKey[];
    }
  /** 海豚（ISL-A2）：移動你的 1 個泳者 1～2 個水格，可以停在陸地、筏上或救援島 */
  | {
      readonly type: 'useDolphin';
      readonly player: PlayerId;
      readonly adventurer: number;
      readonly path: readonly AdventurerDestination[];
    }
  /** 潛水（ISL-A3）：把場上 1 隻生物移到任一個空水格 */
  | {
      readonly type: 'useDive';
      readonly player: PlayerId;
      readonly creature: number;
      readonly to: CellKey;
    }
  /** 生物骰（ISL-A4）：額外擲 1 次生物骰並移動對應的生物 */
  | { readonly type: 'useCreatureDie'; readonly player: PlayerId }
  /** 主動使用驅趕（ISL-A5）：你有冒險者與鯊魚或怪獸同格，把那隻生物移出棋盤 */
  | { readonly type: 'useRepel'; readonly player: PlayerId; readonly creature: number }
  /** 擲生物骰（結果由遊戲狀態裡的亂數決定） */
  | { readonly type: 'rollDie'; readonly player: PlayerId }
  /** 走一隻骰到的生物：path 是依序經過的格子（海蛇 1 格，鯊魚與怪獸 1～2 格） */
  | {
      readonly type: 'moveCreature';
      readonly player: PlayerId;
      readonly creature: number;
      readonly path: readonly CellKey[];
    };

/** 冒險者一步能去的地方：相鄰的格子（有筏且有空位就自動上筏）或相鄰的救援島 */
export type AdventurerDestination =
  | { readonly kind: 'cell'; readonly cell: CellKey }
  | { readonly kind: 'rescue'; readonly island: number };

export type IslandRejectReason =
  | 'wrong-phase'
  | 'not-your-turn'
  | 'unknown-cell'
  | 'no-tile'
  | 'tile-not-open'
  | 'value-unavailable'
  | 'not-raft-cell'
  | 'space-blocked'
  | 'no-moves-left'
  | 'unknown-adventurer'
  | 'not-your-adventurer'
  | 'adventurer-gone'
  | 'not-adjacent'
  | 'already-swum'
  | 'blocked'
  | 'unsafe'
  | 'unknown-raft'
  | 'not-controller'
  | 'bad-boarders'
  | 'not-thinnest'
  | 'bad-pick'
  | 'bad-push'
  | 'bad-path'
  | 'no-ability';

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
      readonly cause: 'setup' | 'tile';
      readonly player: PlayerId;
      readonly raftId: number;
      readonly cell: CellKey;
    }
  | { readonly type: 'turnStarted'; readonly player: PlayerId; readonly turn: number }
  | {
      readonly type: 'adventurerMoved';
      readonly cause: 'move' | 'dolphin';
      readonly player: PlayerId;
      readonly adventurerId: number;
      readonly from: AdventurerAt;
      readonly to: AdventurerAt;
      /** 步行或游泳（ISL-M3 用） */
      readonly swim: boolean;
      /** 海豚走兩格時經過的格子 */
      readonly via?: readonly CellKey[];
    }
  | {
      readonly type: 'raftMoved';
      readonly cause: 'move' | 'tile' | 'paddles';
      readonly player: PlayerId;
      readonly raftId: number;
      readonly from: CellKey;
      readonly to: CellKey;
      /** 划槳走兩格時經過的格子 */
      readonly via?: readonly CellKey[];
    }
  | {
      readonly type: 'raftEliminated';
      readonly cause: 'serpent' | 'kaiju' | 'whirlpool';
      readonly raftId: number;
      readonly cell: CellKey;
    }
  | {
      readonly type: 'adventurerEliminated';
      readonly cause: 'serpent' | 'shark' | 'kaiju' | 'whirlpool' | 'volcano';
      readonly adventurerId: number;
      readonly player: PlayerId;
      readonly cell: CellKey;
    }
  /** 拆板塊：地形公開，背面只有拆的人知道 */
  | {
      readonly type: 'tileSunk';
      readonly cause: 'sink';
      readonly player: PlayerId;
      readonly cell: CellKey;
      readonly terrain: IslandTerrain;
      /** 板塊上的冒險者掉進水裡成為泳者 */
      readonly fallen: readonly number[];
    }
  /** 紅框板塊翻出來立刻生效，種類公開 */
  | {
      readonly type: 'effectRevealed';
      readonly kind: IslandEffectKind;
      readonly cell: CellKey;
    }
  /** 綠框板塊收進手牌，種類只有拿的人知道 */
  | { readonly type: 'abilityGained'; readonly player: PlayerId }
  | {
      readonly type: 'creaturePlaced';
      readonly creatureId: number;
      readonly kind: IslandCreature;
      readonly cell: CellKey;
    }
  | {
      readonly type: 'creatureMoved';
      readonly cause: 'tile' | 'push' | 'move' | 'dive';
      readonly creatureId: number;
      readonly from: CellKey;
      readonly to: CellKey;
      /** 走兩格時經過的格子（3D 演出用） */
      readonly via?: readonly CellKey[];
    }
  | {
      readonly type: 'creatureRemoved';
      readonly cause: 'repellent' | 'whirlpool' | 'volcano' | 'noRoom';
      readonly creatureId: number;
      readonly kind: IslandCreature;
      readonly cell: CellKey;
    }
  | {
      readonly type: 'adventurerPushed';
      readonly adventurerId: number;
      readonly from: CellKey;
      readonly to: AdventurerAt;
    }
  | { readonly type: 'repellentUsed'; readonly player: PlayerId; readonly creatureId: number }
  | { readonly type: 'repellentDeclined'; readonly player: PlayerId }
  /** 使用能力板塊：種類公開，之後板塊丟棄 */
  | { readonly type: 'abilityUsed'; readonly player: PlayerId; readonly kind: IslandAbilityKind }
  | { readonly type: 'dieRolled'; readonly player: PlayerId; readonly face: IslandCreature }
  | { readonly type: 'volcanoRevealed'; readonly cell: CellKey; readonly count: number }
  | { readonly type: 'gameEnded'; readonly cause: IslandEndCause }
  | {
      readonly type: 'boarded';
      readonly adventurerId: number;
      readonly raftId: number;
    }
  | { readonly type: 'actionsEnded'; readonly player: PlayerId };

export type IslandActionResult =
  | { readonly ok: true; readonly state: IslandState; readonly events: readonly IslandEvent[] }
  | { readonly ok: false; readonly reason: IslandRejectReason };
