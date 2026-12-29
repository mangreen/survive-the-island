import type { CellKey, Terrain } from './board';
import type { RandomState } from './random';
import type { RulesSetting } from './rules';
import type { DiveKind, HandKind, RevealedKind, TileBacksMode, TileKind } from './tiles';

/** 座位編號，0 是起始玩家，依順時針遞增 */
export type PlayerId = number;

export type ColorId = number;

export interface GameSettings {
  readonly playerCount: number;
  readonly tileBacks: TileBacksMode;
  readonly creatures: 'player' | 'nature';
  readonly sinking: 'player' | 'nature';
  /**
   * SET-9：每人的人物數。10 是基本規則；20 只有 2 人局能選，仍是一人一色，
   * 分值組成翻倍、每人船數也翻倍（4 艘）。
   */
  readonly explorersPerPlayer: 10 | 20;
  /**
   * 開局放人物的順序：`linear` 依座位輪流（預設）；`snake` 是 Z 字，
   * 去程順著放、回程倒著放（3 人：0 1 2 2 1 0 0 1 2…），後手比較不吃虧。省略就是 `linear`。
   */
  readonly placement?: 'linear' | 'snake';
  /**
   * 各座位對應的顏色，是 0…（玩家數 - 1）的排列。省略就是座位順序，即玩家 p 拿顏色 p。
   * 拿來隨機分配顏色。
   */
  readonly colorOrder?: readonly ColorId[];
  /** 規則版本與擴充、挑戰開關；省略＝Atlantis 基本規則（見 `rules.ts`） */
  readonly rules?: RulesSetting;
}

/** 防禦、烏賊吃人處理完之後接哪裡：拆地形放出的生物接著擲骰、生物移動換下一位、打手牌接著移動 */
export type Resume = 'roll' | 'nextTurn' | 'move';

export type TurnPhase = {
  readonly kind: 'turn';
  readonly player: PlayerId;
  readonly movesLeft: number;
  /** 這回合不能再自己移動的泳者（MOVE-6、MOVE-18） */
  readonly spent: readonly number[];
} & (
  | {
      readonly step: 'play' | 'move' | 'sink' | 'roll';
    }
  /** 擲完骰，可以移動一隻擲到的生物 */
  | { readonly step: 'creature'; readonly die: Creature }
  /** DEF-3：生物正要攻擊，依序問能防禦的人；ask[0] 是現在要回答的人 */
  | {
      readonly step: 'defend';
      readonly die: Creature;
      readonly creature: number;
      readonly cell: CellKey;
      readonly ask: readonly PlayerId[];
      readonly resume: Resume;
      /** 攻擊的是巨型烏賊（die 是 whale：用的是鯨魚防禦板塊，creature 是烏賊的編號） */
      readonly squid?: true;
      /** 烏賊剛放上場（不是移動）：不會吃鯨魚 */
      readonly placed?: true;
      /** 烏賊要吃的人物（已經選定；只問這個人物的主人要不要防禦，12-22 使用者） */
      readonly victim?: number;
    }
  /** 巨型烏賊（擴充）：翻出鯨魚板塊，翻板的人選一格放烏賊（相鄰陸地的空海格） */
  | { readonly step: 'squidPlace' }
  /** 巨型烏賊：烏賊在 cell 攻擊，可吃的人物不只一個，由移動烏賊（或翻板）的人挑一個（S5） */
  | {
      readonly step: 'squidEat';
      readonly squid: number;
      readonly cell: CellKey;
      readonly candidates: readonly number[];
      readonly resume: Resume;
      readonly placed?: true;
    }
  /** SINK-7：翻出的船坐不下，等翻板的人選誰上船 */
  | { readonly step: 'board'; readonly boat: number }
  /** 挑戰 #5：沉板塊後的迷你移動；queue[0] 現在可以用 1 點移動（可以不用） */
  | { readonly step: 'mini'; readonly queue: readonly MiniMove[] }
  /** 挑戰 #5：翻出船板塊但 12 艘船都用完了，翻板的人從場上選一艘空船放到 cell */
  | { readonly step: 'drift'; readonly cell: CellKey }
  /** 海豚（挑戰 #6）：擲了潛水骰，要移動一個棋子（見 `DiveFace`、`DiveReach`） */
  | { readonly step: 'dive'; readonly face: DiveFace; readonly reach: DiveReach }
  /**
   * 海豚（挑戰 #6）：同一格同時落水的泳者比空閒海豚多，由當前回合玩家選 `slots` 位受保護；
   * 選完才處理這格的海蛇與鯊魚，再回到 `resume`（原本接下來的階段）
   */
  | {
      readonly step: 'protect';
      readonly cell: CellKey;
      readonly slots: number;
      readonly candidates: readonly number[];
      /** 選完之後這格的鯊魚要不要咬（見 `PendingProtect.shark`） */
      readonly shark: boolean;
      readonly resume: TurnPhase;
    }
);

export type Phase =
  | { readonly kind: 'placeExplorers'; readonly player: PlayerId }
  | { readonly kind: 'placeBoats'; readonly player: PlayerId }
  | TurnPhase
  | { readonly kind: 'over'; readonly cause: GameEndCause; readonly result: GameResult };

/**
 * 遊戲怎麼結束的：翻出火山爆發；挑戰 #2 最後一個人物離場；挑戰 #4 最後一片板塊移走。
 */
export type GameEndCause = 'volcano' | 'lastExplorer' | 'islandSunk';

export interface PlayerScore {
  readonly player: PlayerId;
  /** 獲救者分值總和 */
  readonly score: number;
  readonly rescued: number;
  /** 進行過的回合數，同分時少的贏 */
  readonly turns: number;
}

export interface GameResult {
  /** 排名依據：`score` 先比分值總和；`headcount`（挑戰 #3）先比救出人數，同數再比分值總和 */
  readonly ranking: 'score' | 'headcount';
  /** 依名次排列；並列時座位在前的先列 */
  readonly standings: readonly PlayerScore[];
  /** 多於一人表示共享勝利 */
  readonly winners: readonly PlayerId[];
}

export interface Tile {
  readonly terrain: Terrain;
  /** 隱藏：沉沒前沒有人看得到 */
  readonly back: TileKind;
}

export type ExplorerAt =
  | { readonly kind: 'tile'; readonly cell: CellKey }
  /** 泳者 */
  | { readonly kind: 'sea'; readonly cell: CellKey }
  | { readonly kind: 'boat'; readonly boat: number }
  /** 已上安全島；isle 是 SAFE_ISLES 的編號 */
  | { readonly kind: 'safe'; readonly isle: number }
  /** 離場 */
  | { readonly kind: 'lost' };

/** 人物能主動移動到的地方；上哪座島由出發的格子決定，不用指定 */
export type Destination =
  Exclude<ExplorerAt, { readonly kind: 'lost' | 'safe' }> | { readonly kind: 'safe' };

export interface Explorer {
  readonly id: number;
  readonly owner: PlayerId;
  /** 顏色編號；預設等於座位號，開局隨機排列時依 `colorOrder` */
  readonly color: ColorId;
  /** 隱藏：放下後沒有人看得到 */
  readonly value: number;
  readonly at: ExplorerAt;
}

/** 船和生物 */
export interface Piece {
  readonly id: number;
  readonly cell: CellKey;
}

/** 完整遊戲狀態，可直接存成 JSON。含隱藏資訊，給畫面前一定要經過 viewFor。 */
export interface GameState {
  readonly settings: GameSettings;
  readonly rng: RandomState;
  readonly phase: Phase;
  /** 已經開始的回合數；布置階段是 0 */
  readonly turnCount: number;
  /** 還沒沉的地形板塊 */
  readonly tiles: Readonly<Record<CellKey, Tile>>;
  readonly explorers: readonly Explorer[];
  /** 每個顏色還沒放上場的分值 */
  readonly supply: readonly (readonly number[])[];
  readonly boatsToPlace: readonly number[];
  readonly boats: readonly Piece[];
  readonly serpents: readonly Piece[];
  readonly sharks: readonly Piece[];
  readonly whales: readonly Piece[];
  /** 巨型烏賊（擴充）：場上的烏賊；沒開烏賊的局沒有這個欄位 */
  readonly squids?: readonly Piece[];
  /** 烏賊已經放上場的隻數（離場的不回來，標記一共 5 個） */
  readonly squidsPlaced?: number;
  /** 下一個新棋子的編號；離場的編號不重複使用 */
  readonly nextIds: Readonly<Record<'boat' | 'shark' | 'whale', number>>;
  readonly hands: readonly (readonly HandKind[])[];
  /** 挑戰 #5：剛沉的板塊上有人物落水，等這一步處理完要輪流給 1 點迷你移動（見 `MiniMove`） */
  readonly pendingMini?: readonly MiniMove[];
  /** 海豚（挑戰 #6）：場上的海豚；沒開海豚的局沒有這個欄位 */
  readonly dolphins?: readonly Dolphin[];
  /** 海豚已經放上場的隻數（離場的不回來，標記一共 4 個） */
  readonly dolphinsPlaced?: number;
  /** 海豚：這一步有一格的落水泳者比空閒海豚多，動作結束時改成 `protect` 步驟，由當前回合玩家選 */
  readonly pendingProtect?: PendingProtect;
}

/** 海豚：id 不重複使用；protects 是正在保護的泳者（泳者離開那一格後這個記號就失效，不用清） */
export interface Dolphin {
  readonly id: number;
  readonly cell: CellKey;
  readonly protects?: number;
}

/** shark 表示這一格的鯊魚也要等選完才咬（鯨魚撞毀船落水時鯊魚先等防禦詢問，所以是 false） */
export interface PendingProtect {
  readonly cell: CellKey;
  readonly shark: boolean;
}

/** 挑戰 #5：這位玩家有 1 點移動，只能用在這些人物身上（剛沉的那片板塊上的人物） */
export interface MiniMove {
  readonly player: PlayerId;
  readonly explorers: readonly number[];
}

export type Action =
  | {
      readonly type: 'placeExplorer';
      readonly player: PlayerId;
      readonly color: ColorId;
      readonly cell: CellKey;
      readonly value: number;
    }
  | { readonly type: 'placeBoat'; readonly player: PlayerId; readonly cell: CellKey }
  | {
      readonly type: 'moveExplorer';
      readonly player: PlayerId;
      readonly explorer: number;
      readonly to: Destination;
      /** 受海豚保護的泳者游到相鄰海格時，帶著海豚一起走（只有這一步；上船、上岸時海豚留下） */
      readonly dolphin?: true;
    }
  | {
      readonly type: 'moveBoat';
      readonly player: PlayerId;
      readonly boat: number;
      readonly cell: CellKey;
    }
  | { readonly type: 'skipPlay'; readonly player: PlayerId }
  /** 路徑是依序經過的海格，不含出發格（HAND-1、HAND-2） */
  | {
      readonly type: 'playDolphin';
      readonly player: PlayerId;
      readonly explorer: number;
      readonly path: readonly CellKey[];
    }
  | {
      readonly type: 'playBoatMove';
      readonly player: PlayerId;
      readonly boat: number;
      readonly path: readonly CellKey[];
    }
  | {
      readonly type: 'playDive';
      readonly player: PlayerId;
      readonly tile: DiveKind;
      readonly creature: number;
      readonly cell: CellKey;
      /** 鯨魚潛行板塊改動巨型烏賊（creature 是烏賊的編號） */
      readonly squid?: true;
    }
  | { readonly type: 'endMove'; readonly player: PlayerId }
  | {
      readonly type: 'rollDie';
      readonly player: PlayerId;
      /** 開發者模式（只有單人離線的房間收）：直接指定骰面，沒指定的照常隨機 */
      readonly force?: ForcedRoll;
    }
  | {
      readonly type: 'moveCreature';
      readonly player: PlayerId;
      readonly creature: number;
      /** 巨型烏賊可以原地不動（路徑是空的），仍然算移動、要結算攻擊 */
      readonly path: readonly CellKey[];
      /** 擲到鯨魚面時改動巨型烏賊（creature 是烏賊的編號） */
      readonly squid?: true;
    }
  | { readonly type: 'skipCreature'; readonly player: PlayerId }
  /** 生物自然模式：由引擎移動（ROOM-4） */
  | { readonly type: 'creatureRandom'; readonly player: PlayerId }
  /** player 是回應的人，不是當回合玩家 */
  | { readonly type: 'defend'; readonly player: PlayerId }
  | { readonly type: 'declineDefense'; readonly player: PlayerId }
  | { readonly type: 'sinkTile'; readonly player: PlayerId; readonly cell: CellKey }
  /** 沉島自然模式：由引擎挑（ROOM-6） */
  | { readonly type: 'sinkRandom'; readonly player: PlayerId }
  /** 潛水骰：移動一個棋子。路徑是依序經過的海格；潛水（D）時只有目的地一格 */
  | {
      readonly type: 'diveMove';
      readonly player: PlayerId;
      readonly piece: DivePiece;
      readonly path: readonly CellKey[];
      /** 海豚停在有 2 位以上沒受保護的泳者的格子時，選誰受保護 */
      readonly protect?: number;
    }
  /** 潛水骰骰到海豚：不移動，改讓這隻海豚保護同格另一位泳者 */
  | {
      readonly type: 'diveSwitch';
      readonly player: PlayerId;
      readonly dolphin: number;
      readonly swimmer: number;
    }
  | { readonly type: 'skipDive'; readonly player: PlayerId }
  /** 生物自然模式：生物面和海星由引擎移動（D10）；海豚和空船面仍由擲骰的玩家決定 */
  | { readonly type: 'diveRandom'; readonly player: PlayerId }
  /** 海豚：選哪幾位泳者受保護（人數剛好是 slots） */
  | {
      readonly type: 'protectSwimmers';
      readonly player: PlayerId;
      readonly explorers: readonly number[];
    }
  /** 巨型烏賊：翻板的人選放烏賊的海格 */
  | { readonly type: 'placeSquid'; readonly player: PlayerId; readonly cell: CellKey }
  /** 巨型烏賊：挑被吃掉的人物（陸地或同格船上擇一） */
  | { readonly type: 'squidEat'; readonly player: PlayerId; readonly explorer: number }
  /** 挑戰 #5：選哪艘空船漂到剛沉的那格 */
  | { readonly type: 'driftBoat'; readonly player: PlayerId; readonly boat: number }
  | {
      readonly type: 'chooseBoarders';
      readonly player: PlayerId;
      readonly explorers: readonly number[];
    };

export type RejectReason =
  | 'dev-only'
  | 'wrong-phase'
  | 'not-your-turn'
  | 'unknown-cell'
  | 'no-tile'
  | 'tile-occupied'
  | 'own-color-on-tile'
  | 'value-unavailable'
  | 'not-your-color'
  | 'not-sea'
  | 'space-blocked'
  | 'not-coast'
  | 'unknown-explorer'
  | 'not-your-explorer'
  | 'explorer-gone'
  | 'already-moved'
  | 'left-island'
  | 'not-adjacent'
  | 'not-landing'
  | 'unknown-boat'
  | 'boat-full'
  | 'not-controller'
  | 'wrong-terrain'
  | 'wrong-sinking-mode'
  | 'wrong-creature-mode'
  | 'bad-boarders'
  | 'tile-not-in-hand'
  | 'not-swimmer'
  | 'bad-path'
  | 'unknown-creature'
  | 'same-cell'
  | 'bad-drift-boat'
  | 'bad-dive-piece'
  | 'no-dolphin'
  | 'bad-protection'
  | 'bad-squid-cell'
  | 'bad-squid-victim';

export type Creature = 'serpent' | 'shark' | 'whale';

/** 潛水骰第一顆：能動哪一種（海星＝任選一種） */
export type DiveFace = Creature | 'dolphin' | 'boat' | 'starfish';
/** 潛水骰第二顆：最多走幾格，或潛水（D）到任一個空海格（HAND-4） */
export type DiveReach = 1 | 2 | 3 | 'dive';

/** 開發者模式指定的骰面：紅骰用 die；潛水骰用 face（第一顆）與 reach（第二顆） */
export interface ForcedRoll {
  readonly die?: Creature;
  readonly face?: DiveFace;
  readonly reach?: DiveReach;
}
/** 潛水骰能移動的棋子；船只能是沒載人的 */
export interface DivePiece {
  /** 巨型烏賊只有擲到鯨魚面才能動，海星面不含烏賊（S8） */
  readonly kind: Exclude<DiveFace, 'starfish'> | 'squid';
  readonly id: number;
}

/** 事件發生的原因，之後的提示與教學要用 */
export type Cause =
  | 'setup'
  | 'move'
  | 'player'
  | 'tile'
  | 'serpent'
  | 'shark'
  | 'whale'
  | 'squid'
  | 'sink'
  | 'whirlpool'
  | 'volcano'
  | 'die'
  | 'defense'
  | 'turn';

/** 事件會給所有人看，不可放隱藏資訊 */
export type GameEvent =
  | {
      readonly type: 'explorerPlaced';
      readonly cause: 'setup';
      readonly player: PlayerId;
      readonly color: ColorId;
      readonly explorerId: number;
      readonly cell: CellKey;
    }
  | {
      readonly type: 'boatPlaced';
      readonly cause: Extract<Cause, 'setup' | 'sink'>;
      readonly player: PlayerId;
      readonly boatId: number;
      readonly cell: CellKey;
    }
  | {
      readonly type: 'explorerMoved';
      readonly cause: Extract<Cause, 'move' | 'tile'>;
      readonly player: PlayerId;
      readonly explorerId: number;
      readonly from: ExplorerAt;
      readonly to: Destination;
    }
  /** 挑戰 #5：船板塊翻出，12 艘船都用完了，也沒有空船可以放 */
  | { readonly type: 'boatMissing'; readonly cause: 'sink'; readonly cell: CellKey }
  | {
      readonly type: 'boatMoved';
      readonly cause: Extract<Cause, 'move' | 'tile' | 'die'>;
      readonly player: PlayerId;
      readonly boatId: number;
      readonly from: CellKey;
      readonly to: CellKey;
    }
  | {
      readonly type: 'boatDestroyed';
      readonly cause: Extract<Cause, 'serpent' | 'whale' | 'whirlpool'>;
      readonly boatId: number;
      readonly cell: CellKey;
    }
  | {
      readonly type: 'explorerFellIn';
      readonly cause: Extract<Cause, 'serpent' | 'whale' | 'sink'>;
      readonly explorerId: number;
      readonly cell: CellKey;
    }
  | {
      readonly type: 'explorerLost';
      readonly cause: Extract<Cause, 'serpent' | 'shark' | 'squid' | 'whirlpool'>;
      readonly explorerId: number;
      readonly cell: CellKey;
      /** 被烏賊吃掉時，是哪一隻烏賊（演出要用；動烏賊和吃人可能隔了好幾步） */
      readonly squid?: number;
    }
  | {
      readonly type: 'explorerRescued';
      readonly cause: 'move';
      readonly explorerId: number;
      readonly isle: number;
    }
  | {
      readonly type: 'moveEnded';
      readonly cause: Extract<Cause, 'player' | 'move'>;
      readonly player: PlayerId;
    }
  | {
      readonly type: 'tileSunk';
      readonly cause: 'sink';
      readonly player: PlayerId;
      readonly cell: CellKey;
      readonly terrain: Terrain;
    }
  /** 收進手裡；是哪一種只有本人能從 viewFor 看到 */
  | { readonly type: 'tileKept'; readonly cause: 'sink'; readonly player: PlayerId }
  | {
      readonly type: 'tileRevealed';
      readonly cause: 'sink';
      readonly cell: CellKey;
      readonly back: RevealedKind;
      /** 挑戰 #2／#4 開著時，翻出的火山不爆發，當作大漩渦（只會出現在 back 是 volcano 時） */
      readonly asWhirlpool?: true;
    }
  /** 海豚（挑戰 #6）：翻出海豚板塊，海豚放在那一格 */
  | {
      readonly type: 'dolphinPlaced';
      readonly cause: 'sink';
      readonly id: number;
      readonly cell: CellKey;
    }
  /** 泳者受到海豚保護；cause：move 自己游進去、sink 板塊沉沒落水、船被撞毀落水、choice 選的 */
  | {
      readonly type: 'dolphinProtects';
      readonly cause: Extract<Cause, 'move' | 'sink' | 'serpent' | 'whale' | 'player' | 'die'>;
      readonly id: number;
      readonly explorerId: number;
      readonly cell: CellKey;
    }
  /** 受保護的泳者帶著海豚一起走 */
  | {
      readonly type: 'dolphinMoved';
      readonly cause: Extract<Cause, 'move' | 'die'>;
      readonly id: number;
      readonly from: CellKey;
      readonly to: CellKey;
      /** 潛水骰 D：潛入海中再浮出（只影響演出，同 creatureMoved） */
      readonly plunge?: true;
    }
  | {
      readonly type: 'dolphinRemoved';
      readonly cause: 'whirlpool';
      readonly id: number;
      readonly cell: CellKey;
    }
  | {
      readonly type: 'creaturePlaced';
      readonly cause: 'sink';
      readonly creature: 'shark' | 'whale';
      readonly id: number;
      readonly cell: CellKey;
    }
  | {
      readonly type: 'creatureRemoved';
      /** squid：被巨型烏賊吃掉的鯨魚 */
      readonly cause: Extract<Cause, 'whirlpool' | 'defense' | 'squid'>;
      readonly creature: Creature;
      readonly id: number;
      readonly cell: CellKey;
    }
  /** 巨型烏賊放上場（翻出鯨魚板塊） */
  | {
      readonly type: 'squidPlaced';
      readonly cause: 'sink';
      readonly id: number;
      readonly cell: CellKey;
    }
  /** cause：move 在回合中被移動（擲骰）、tile 鯨魚潛行板塊；plunge 同 creatureMoved */
  | {
      readonly type: 'squidMoved';
      readonly cause: Extract<Cause, 'tile' | 'die'>;
      readonly id: number;
      readonly from: CellKey;
      readonly to: CellKey;
      readonly plunge?: true;
    }
  /** 烏賊離場：漩渦、鯨魚防禦板塊、被鯨魚撞走 */
  | {
      readonly type: 'squidRemoved';
      readonly cause: Extract<Cause, 'whirlpool' | 'defense' | 'whale'>;
      readonly id: number;
      readonly cell: CellKey;
    }
  | {
      readonly type: 'explorerBoarded';
      readonly cause: 'sink';
      readonly explorerId: number;
      readonly boatId: number;
    }
  | { readonly type: 'gameEnded'; readonly cause: GameEndCause }
  | { readonly type: 'playSkipped'; readonly cause: 'player'; readonly player: PlayerId }
  /** 打出的板塊是公開的（HID-5） */
  | {
      readonly type: 'tilePlayed';
      readonly cause: 'tile';
      readonly player: PlayerId;
      readonly tile: HandKind;
    }
  /** 潛水骰擲出的結果 */
  | {
      readonly type: 'diveRolled';
      readonly cause: 'die';
      readonly player: PlayerId;
      readonly face: DiveFace;
      readonly reach: DiveReach;
    }
  | {
      readonly type: 'dieRolled';
      readonly cause: 'die';
      readonly player: PlayerId;
      readonly die: Creature;
    }
  /** cause：die 是自然模式選擇不動 */
  | {
      readonly type: 'creatureSkipped';
      readonly cause: Extract<Cause, 'player' | 'die'>;
      readonly player: PlayerId;
    }
  | { readonly type: 'defenseDeclined'; readonly cause: 'player'; readonly player: PlayerId }
  | { readonly type: 'turnStarted'; readonly cause: 'turn'; readonly player: PlayerId }
  | {
      readonly type: 'creatureMoved';
      readonly cause: Extract<Cause, 'tile' | 'die'>;
      readonly creature: Creature;
      readonly id: number;
      readonly from: CellKey;
      readonly to: CellKey;
      /** 潛水骰擲出 D：潛下去再在別處浮上來（只影響演出） */
      readonly plunge?: true;
    };

export type ActionResult =
  | { readonly ok: true; readonly state: GameState; readonly events: readonly GameEvent[] }
  | { readonly ok: false; readonly reason: RejectReason };
