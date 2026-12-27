/** 這一步有哪些事情要演給玩家看，以及要演多久。只讀事件和畫面資料。 */
import { neighbors } from '@sti/rules';
import type {
  CellKey,
  Creature,
  Destination,
  DiveFace,
  DiveReach,
  ExplorerAt,
  GameEvent,
  PlayerId,
  PlayerView,
} from '@sti/rules';

/** 攻擊、被擊退的演出主角：三種海中生物，或巨型烏賊 */
export type Hunter = Creature | 'squid';

/** 出發和抵達時的樣子：決定是跳、是游、是潛 */
/** safe：上安全島（獲救） */
export type Footing = 'land' | 'sea' | 'boat' | 'safe';

/** 自己走進生物那一格的人物 */
export interface Arrival {
  /** explorer:3 */
  readonly key: string;
  /** 從原本的格子到終點，每一格都列（起點不一定是海格：可能從陸地跳下去） */
  readonly path: readonly CellKey[];
}

/** 一個棋子從這裡走到那裡 */
export interface Trip {
  /** explorer:3、boat:1、creature:shark:0 */
  readonly key: string;
  readonly role: 'explorer' | 'boat' | 'creature' | 'dolphin';
  readonly creature?: Creature;
  /** 打出潛行板塊：潛下去再浮上來。沒有的話是平常在海面游 */
  readonly dive?: boolean;
  /** 途中經過的格子（不含起點和終點；起點終點由畫面前後的位置決定） */
  readonly via: readonly CellKey[];
  readonly from: Footing;
  readonly to: Footing;
  /** 船載著一起走的人物 */
  readonly riders: readonly string[];
}

export type Show =
  | {
      /** 板塊沉了、沒有翻出大場面（例如收進手裡）：沉下去，上面的人掉進海裡 */
      readonly kind: 'sink';
      readonly player: PlayerId;
      readonly cell: CellKey;
      readonly caught: readonly string[];
    }
  | {
      /** 平常的移動：人走、船航行、生物潛行（沒有攻擊、沒有特殊板塊） */
      readonly kind: 'travel';
      readonly trips: readonly Trip[];
    }
  | {
      readonly kind: 'die';
      readonly player: PlayerId;
      readonly die: Creature;
      /** 場上沒有這種生物，直接換下一位 */
      readonly wasted: boolean;
    }
  | {
      /** 挑戰 #6：潛水骰（兩顆）；場上沒有能動的棋子時直接換下一位 */
      readonly kind: 'dive';
      readonly player: PlayerId;
      readonly face: DiveFace;
      readonly reach: DiveReach;
      readonly wasted: boolean;
    }
  | {
      readonly kind: 'dolphin';
      readonly explorer: number;
      readonly color: number;
      /** 受保護的泳者帶著自己的海豚一起游：那隻海豚的編號（海豚移動卡沒有） */
      readonly token?: number;
      readonly player: PlayerId;
      /** 起點加上每一步到的格子 */
      readonly path: readonly CellKey[];
    }
  | {
      readonly kind: 'whirlpool';
      /** 沉掉這塊板塊的人 */
      readonly player: PlayerId;
      readonly cell: CellKey;
      /** 被捲走的船、人物、生物（explorer:3、boat:1、creature:shark:0） */
      readonly swallowed: readonly string[];
    }
  | {
      readonly kind: 'volcano';
      readonly player: PlayerId;
      readonly cell: CellKey;
      /** 原本站在這塊板塊上的人物 */
      readonly caught: readonly string[];
    }
  | {
      /** 生物咬船、撞船、纏人：破壞或吃掉東西 */
      readonly kind: 'attack';
      readonly creature: Hunter;
      /** 這隻生物是誰；找不到時是 null（只演攻擊，不演游過去） */
      readonly id: number | null;
      readonly cell: CellKey;
      /** 這一步游過的格子，從出發的格子到攻擊的格子；沒有移動就是空的 */
      readonly path: readonly CellKey[];
      /** 被毀掉的船（boat:1） */
      readonly wrecked: readonly string[];
      /** 被吃掉的人物（explorer:3） */
      readonly eaten: readonly string[];
      /** 船毀了落水、但還活著的人物 */
      readonly fallen: readonly string[];
      /** 被鯨魚撞走的烏賊（squid:2） */
      readonly expelled: readonly string[];
      /** 海蛇吃了泳者，同一格的空船留著沒事（空船不受影響） */
      readonly spared: boolean;
      /** 這一步自己游（跳）進這一格才被吃的人：先演他走過去，再演攻擊。路徑從原本的格子到攻擊的格子 */
      readonly arrivals: readonly Arrival[];
      /** 同一步先發生的移動（海豚離開保護的泳者、載人的船開進生物的格子）：先演這段，再演攻擊 */
      readonly prelude?: readonly Trip[];
      /** 烏賊同一步先把格子裡的鯨魚趕走、再吃人：先演鯨魚被打飛，再演吃人 */
      readonly driven?: readonly {
        readonly creature: Hunter;
        readonly id: number;
        readonly cell: CellKey;
      }[];
    }
  | {
      /** 防禦成功，生物被擊退離場 */
      readonly kind: 'repel';
      readonly creature: Hunter;
      readonly id: number;
      readonly cell: CellKey;
      /** 不是防禦牌：被烏賊趕走的鯨魚 */
      readonly by?: 'squid';
      /** 出牌防禦的人（他在那一格的一個人物）：先演他出擊，才出現星星、生物被打飛 */
      readonly defender?: string;
    }
  | {
      /** 沉掉的板塊翻出鯊魚或鯨魚，從水裡冒出來 */
      readonly kind: 'surface';
      readonly player: PlayerId;
      readonly creature: 'shark' | 'whale';
      readonly id: number;
      readonly cell: CellKey;
      /** 原本站在這塊板塊上、現在掉進海裡的人物 */
      readonly caught: readonly string[];
    }
  | {
      /** 開局把人物或船放上棋盤：從上方落下 */
      readonly kind: 'place';
      /** explorer:3 或 boat:2 */
      readonly key: string;
      readonly cell: CellKey;
      /** 船落在水面（激起水紋）；人物落在陸地 */
      readonly onWater: boolean;
    }
  | {
      /** 沉掉的板塊翻出船，船從水裡浮出來（落海的人在旁邊） */
      readonly kind: 'boat';
      readonly player: PlayerId;
      readonly boatId: number;
      readonly cell: CellKey;
      readonly caught: readonly string[];
    };

/** 沉掉的板塊翻出大漩渦或火山時的演出 */
function revealShow(events: readonly GameEvent[]): Show | null {
  const sunk = events.find((e) => e.type === 'tileSunk');
  const revealed = events.find((e) => e.type === 'tileRevealed');
  if (!sunk || !revealed) return null;
  const { player, cell } = sunk;
  if (revealed.back === 'volcano' && !revealed.asWhirlpool) {
    const caught = events.flatMap((e) =>
      e.type === 'explorerFellIn' ? [`explorer:${e.explorerId}`] : [],
    );
    return { kind: 'volcano', player, cell, caught };
  }
  // 挑戰 #2、#4 開著時，火山當作大漩渦（演出一樣是漩渦）
  if (revealed.back !== 'whirlpool' && revealed.back !== 'volcano') return null;
  const swallowed = events.flatMap((e) => {
    if (e.type === 'explorerLost') return [`explorer:${e.explorerId}`];
    if (e.type === 'boatDestroyed') return [`boat:${e.boatId}`];
    return e.type === 'creatureRemoved' ? [`creature:${e.creature}:${e.id}`] : [];
  });
  return { kind: 'whirlpool', player, cell, swallowed };
}

/** 板塊單純沉下去（沒有漩渦、火山、生物）：沉下去，上面的人掉進海裡 */
function sinkShow(events: readonly GameEvent[]): Show | null {
  const sunk = events.find((e) => e.type === 'tileSunk');
  if (!sunk) return null;
  const caught = events.flatMap((e) =>
    e.type === 'explorerFellIn' && e.cause === 'sink' ? [`explorer:${e.explorerId}`] : [],
  );
  return { kind: 'sink', player: sunk.player, cell: sunk.cell, caught };
}

/** 翻出鯊魚或鯨魚：板塊沉下去，生物從原地冒出來 */
function surfaceShow(events: readonly GameEvent[]): Show | null {
  const sunk = events.find((e) => e.type === 'tileSunk');
  const placed = events.find((e) => e.type === 'creaturePlaced');
  if (!sunk || !placed) return null;
  const caught = events.flatMap((e) =>
    e.type === 'explorerFellIn' && e.cause === 'sink' ? [`explorer:${e.explorerId}`] : [],
  );
  const { creature, id, cell } = placed;
  return { kind: 'surface', player: sunk.player, creature, id, cell, caught };
}

/** 開局放人物或船：一步放一個 */
function placeShow(events: readonly GameEvent[]): Show | null {
  for (const e of events) {
    if (e.type === 'explorerPlaced') {
      return { kind: 'place', key: `explorer:${e.explorerId}`, cell: e.cell, onWater: false };
    }
    if (e.type === 'boatPlaced' && e.cause === 'setup') {
      return { kind: 'place', key: `boat:${e.boatId}`, cell: e.cell, onWater: true };
    }
    // 巨型烏賊放上海面：和開局放船一樣從上方落下
    if (e.type === 'squidPlaced') {
      return { kind: 'place', key: `squid:${e.id}`, cell: e.cell, onWater: true };
    }
  }
  return null;
}

/** 翻出船：板塊沉下去，船從原地浮出來 */
function boatShow(events: readonly GameEvent[]): Show | null {
  const sunk = events.find((e) => e.type === 'tileSunk');
  const placed = events.find((e) => e.type === 'boatPlaced' && e.cause === 'sink');
  if (!sunk || placed?.type !== 'boatPlaced') return null;
  const caught = events.flatMap((e) =>
    e.type === 'explorerFellIn' && e.cause === 'sink' ? [`explorer:${e.explorerId}`] : [],
  );
  return { kind: 'boat', player: sunk.player, boatId: placed.boatId, cell: placed.cell, caught };
}

/**
 * 防禦牌是誰出的：多人時要看得出來。回傳那位玩家在被攻擊那一格（沒有就相鄰格，
 * 例如烏賊從海裡抓岸上的人）的一個人物；找不到就不演出擊
 */
function defenderOf(
  events: readonly GameEvent[],
  view: PlayerView,
  cell: CellKey,
): { defender: string } | Record<string, never> {
  const played = events.find((e) => e.type === 'tilePlayed');
  if (played?.type !== 'tilePlayed') return {};
  const whereIs = (at: ExplorerAt): CellKey | null =>
    at.kind === 'tile' || at.kind === 'sea'
      ? at.cell
      : at.kind === 'boat'
        ? (view.boats.find((b) => b.id === at.boat)?.cell ?? null)
        : null;
  const mine = view.explorers.filter((x) => x.owner === played.player);
  const near = new Set<CellKey>(neighbors(cell));
  const pick =
    mine.find((x) => whereIs(x.at) === cell) ??
    mine.find((x) => {
      const where = whereIs(x.at);
      return where !== null && near.has(where);
    });
  return pick ? { defender: `explorer:${pick.id}` } : {};
}

/** 生物破壞船、吃人，或被防禦擊退 */
function clashShow(events: readonly GameEvent[], view: PlayerView): Show | null {
  const repelled = events.find(
    (e): e is Extract<GameEvent, { type: 'creatureRemoved' }> =>
      e.type === 'creatureRemoved' && e.cause === 'defense',
  );
  if (repelled) {
    const { creature, id, cell } = repelled;
    return { kind: 'repel', creature, id, cell, ...defenderOf(events, view, cell) };
  }
  const banished = events.find(
    (e): e is Extract<GameEvent, { type: 'squidRemoved' }> =>
      e.type === 'squidRemoved' && e.cause === 'defense',
  );
  if (banished) {
    const { id, cell } = banished;
    return { kind: 'repel', creature: 'squid', id, cell, ...defenderOf(events, view, cell) };
  }
  const wrecked: string[] = [];
  const eaten: string[] = [];
  const fallen: string[] = [];
  let creature: Creature | null = null;
  let cell: CellKey | null = null;
  // 鯨魚走進烏賊的格子：烏賊被撞走（船照樣被撞毀）
  const expelled = events.flatMap((e) =>
    e.type === 'squidRemoved' && e.cause === 'whale' ? [`squid:${e.id}`] : [],
  );
  for (const e of events) {
    if (e.type === 'boatDestroyed' && e.cause !== 'whirlpool') {
      wrecked.push(`boat:${e.boatId}`);
      [creature, cell] = [e.cause, e.cell];
    } else if (e.type === 'explorerFellIn' && e.cause !== 'sink') {
      fallen.push(`explorer:${e.explorerId}`);
      [creature, cell] = [e.cause, e.cell];
    } else if (e.type === 'explorerLost' && e.cause !== 'whirlpool' && e.cause !== 'squid') {
      eaten.push(`explorer:${e.explorerId}`);
      [creature, cell] = [e.cause, e.cell];
    }
  }
  const rammed = events.find((e) => e.type === 'squidRemoved' && e.cause === 'whale');
  if ((!creature || !cell) && rammed?.type === 'squidRemoved') {
    [creature, cell] = ['whale', rammed.cell];
  }
  if (!creature || !cell) {
    // 烏賊走進鯨魚的格子，把鯨魚趕走（同一步有人被吃時，演吃人那一段）
    const expelled = events.find(
      (e): e is Extract<GameEvent, { type: 'creatureRemoved' }> =>
        e.type === 'creatureRemoved' && e.cause === 'squid',
    );
    const eating = events.some((e) => e.type === 'explorerLost' && e.cause === 'squid');
    if (expelled && !eating) {
      const { creature: kind, id, cell: where } = expelled;
      return { kind: 'repel', creature: kind, id, cell: where, by: 'squid' };
    }
    return squidShow(events, view);
  }
  // 攻擊的那隻：這一步有移動就用移動的，否則是停在那一格的
  const moves = events.filter(
    (e) => e.type === 'creatureMoved' && e.creature === creature,
  ) as Extract<GameEvent, { type: 'creatureMoved' }>[];
  const first = moves[0];
  const id = first?.id ?? view[`${creature}s`].find((piece) => piece.cell === cell)?.id ?? null;
  const path = first ? [first.from, ...moves.map((move) => move.to)] : [];
  const spared =
    creature === 'serpent' &&
    wrecked.length === 0 &&
    eaten.length > 0 &&
    view.boats.some((boat) => boat.cell === cell);
  const arrivals = [...eaten, ...fallen].flatMap((key): Arrival[] => {
    const walked = events.filter(
      (e): e is Extract<GameEvent, { type: 'explorerMoved' }> =>
        e.type === 'explorerMoved' && `explorer:${e.explorerId}` === key,
    );
    const first = walked[0];
    if (!first) return [];
    const cells = [first.from, ...walked.map((move) => move.to)].flatMap((at) =>
      at.kind === 'tile' || at.kind === 'sea' ? [at.cell] : [],
    );
    return cells.length > 1 ? [{ key, path: cells }] : [];
  });
  return {
    kind: 'attack',
    creature,
    id,
    cell,
    path,
    wrecked,
    eaten,
    fallen,
    expelled,
    spared,
    arrivals,
  };
}

/** 攻擊前有沒有誰在游過去：生物自己移動，或有人自己游進來 */
export const attackMoves = (show: Extract<Show, { kind: 'attack' }>) =>
  show.path.length > 1 || show.arrivals.length > 0;

/**
 * 烏賊抓人吃掉：被吃的人在烏賊同一格（船上）或相鄰的陸地。
 * 烏賊是誰、在哪一格，從這一步的移動或畫面上離那個人最近的烏賊找
 */
function squidShow(events: readonly GameEvent[], view: PlayerView): Show | null {
  const lost = events.filter(
    (e): e is Extract<GameEvent, { type: 'explorerLost' }> =>
      e.type === 'explorerLost' && e.cause === 'squid',
  );
  const victim = lost[0];
  if (!victim) return null;
  const driven = events.flatMap((e) =>
    e.type === 'creatureRemoved' && e.cause === 'squid'
      ? [{ creature: e.creature, id: e.id, cell: e.cell }]
      : [],
  );
  const moves = events.filter(
    (e): e is Extract<GameEvent, { type: 'squidMoved' }> => e.type === 'squidMoved',
  );
  const near = new Set<CellKey>([victim.cell, ...neighbors(victim.cell)]);
  const candidates = (view.squids ?? []).filter((piece) => near.has(piece.cell));
  // 吃人的是哪一隻以事件為準（動烏賊和吃人可能隔了好幾步，旁邊還可能有別隻烏賊）
  const named =
    victim.squid === undefined ? undefined : (view.squids ?? []).find((p) => p.id === victim.squid);
  const squid =
    named ?? candidates.find((piece) => moves.some((m) => m.id === piece.id)) ?? candidates[0];
  if (!squid) {
    const eaten = lost.map((e) => `explorer:${e.explorerId}`);
    return {
      kind: 'attack',
      creature: 'squid',
      id: null,
      cell: victim.cell,
      path: [],
      wrecked: [],
      eaten,
      fallen: [],
      expelled: [],
      spared: false,
      arrivals: [],
      ...(driven.length > 0 ? { driven } : {}),
    };
  }
  const own = moves.filter((m) => m.id === squid.id);
  const path = own.length > 0 ? [own[0]!.from, ...own.map((m) => m.to)] : [];
  return {
    kind: 'attack',
    creature: 'squid',
    id: squid.id,
    cell: squid.cell,
    path,
    wrecked: [],
    eaten: lost.map((e) => `explorer:${e.explorerId}`),
    fallen: [],
    expelled: [],
    spared: false,
    arrivals: [],
    ...(driven.length > 0 ? { driven } : {}),
  };
}

const footing = (at: ExplorerAt | Destination): Footing =>
  at.kind === 'sea' ? 'sea' : at.kind === 'boat' ? 'boat' : at.kind === 'safe' ? 'safe' : 'land';

/** 人走、船航行、生物游：這一步所有移動過的棋子，每個一段旅程 */
function travelShow(events: readonly GameEvent[], view: PlayerView): Show | null {
  interface Draft {
    role: Trip['role'];
    creature?: Creature;
    dive?: boolean;
    cells: (CellKey | null)[];
    from: Footing;
    to: Footing;
    boat?: number;
  }
  const drafts = new Map<string, Draft>();
  for (const e of events) {
    if (e.type === 'explorerMoved') {
      const key = `explorer:${e.explorerId}`;
      const cell = (at: ExplorerAt | Destination) =>
        at.kind === 'tile' || at.kind === 'sea' ? at.cell : null;
      const draft = drafts.get(key);
      if (draft) {
        draft.cells.push(cell(e.to));
        draft.to = footing(e.to);
      } else {
        drafts.set(key, {
          role: 'explorer',
          cells: [cell(e.from), cell(e.to)],
          from: footing(e.from),
          to: footing(e.to),
        });
      }
    } else if (e.type === 'boatMoved') {
      const key = `boat:${e.boatId}`;
      const draft = drafts.get(key);
      if (draft) draft.cells.push(e.to);
      else {
        drafts.set(key, {
          role: 'boat',
          cells: [e.from, e.to],
          from: 'sea',
          to: 'sea',
          boat: e.boatId,
        });
      }
    } else if (e.type === 'dolphinMoved' && e.cause === 'die') {
      // 潛水骰把海豚移到別格：一格一格躍出水面、劃一道弧、落水（沒有人跟著）
      // 潛水骰 D：改成潛入海中、在水下游過去、再浮出
      const key = `dolphin:${e.id}`;
      const draft = drafts.get(key);
      if (draft) draft.cells.push(e.to);
      else {
        drafts.set(key, {
          role: 'dolphin',
          dive: e.plunge === true,
          cells: [e.from, e.to],
          from: 'sea',
          to: 'sea',
        });
      }
    } else if (e.type === 'squidMoved') {
      const key = `squid:${e.id}`;
      const draft = drafts.get(key);
      if (draft) draft.cells.push(e.to);
      else {
        drafts.set(key, {
          role: 'creature',
          dive: e.cause === 'tile' || e.plunge === true,
          cells: [e.from, e.to],
          from: 'sea',
          to: 'sea',
        });
      }
    } else if (e.type === 'creatureMoved') {
      const key = `creature:${e.creature}:${e.id}`;
      const draft = drafts.get(key);
      if (draft) draft.cells.push(e.to);
      else {
        drafts.set(key, {
          role: 'creature',
          creature: e.creature,
          dive: e.cause === 'tile' || e.plunge === true,
          cells: [e.from, e.to],
          from: 'sea',
          to: 'sea',
        });
      }
    }
  }
  if (drafts.size === 0) return null;
  const trips = [...drafts].map(([key, d]): Trip => {
    const riders =
      d.boat === undefined
        ? []
        : view.explorers.flatMap((x) =>
            x.at.kind === 'boat' && x.at.boat === d.boat ? [`explorer:${x.id}`] : [],
          );
    const via = d.cells.slice(1, -1).flatMap((cell) => (cell === null ? [] : [cell]));
    const trip = { key, role: d.role, via, from: d.from, to: d.to, riders };
    if (d.creature) return { ...trip, creature: d.creature, dive: d.dive === true };
    return d.dive ? { ...trip, dive: true } : trip;
  });
  return { kind: 'travel', trips };
}

export function showFor(events: readonly GameEvent[], view: PlayerView): Show | null {
  const reveal = revealShow(events) ?? surfaceShow(events) ?? boatShow(events);
  if (reveal) return reveal;
  const clash = clashShow(events, view);
  if (clash) return withPrelude(clash, events, view);
  const sink = sinkShow(events);
  if (sink) return sink;
  const place = placeShow(events);
  if (place) return place;
  for (const event of events) {
    if (event.type === 'dieRolled') {
      const { player, die } = event;
      // 烏賊取代或加入鯨魚時，鯨魚骰也能動場上的烏賊：鯨魚和烏賊都沒有才算白擲
      const squids = die === 'whale' ? (view.squids?.length ?? 0) : 0;
      return { kind: 'die', player, die, wasted: view[`${die}s`].length + squids === 0 };
    }
    if (event.type === 'diveRolled') {
      const { player, face, reach } = event;
      const moved = events.some(
        (e) => e.type === 'creatureMoved' || e.type === 'boatMoved' || e.type === 'dolphinMoved',
      );
      const wasted = !moved && events.some((e) => e.type === 'turnStarted');
      return { kind: 'dive', player, face, reach, wasted };
    }
    if (event.type === 'dolphinMoved' && event.cause === 'move') {
      // 受保護的泳者帶著海豚游：演出和海豚移動卡一樣，跳著過去
      const path: CellKey[] = [];
      let explorer: number | null = null;
      for (const move of events) {
        if (move.type !== 'explorerMoved' || move.cause !== 'move' || move.to.kind !== 'sea') {
          continue;
        }
        if (explorer === null && move.from.kind === 'sea') path.push(move.from.cell);
        explorer = move.explorerId;
        path.push(move.to.cell);
      }
      const rider = view.explorers.find((e) => e.id === explorer);
      if (!rider || path.length < 2) continue;
      const player = rider.owner;
      return {
        kind: 'dolphin',
        player,
        explorer: rider.id,
        color: rider.color,
        token: event.id,
        path,
      };
    }
    if (event.type === 'tilePlayed' && event.tile === 'dolphin') {
      const path: CellKey[] = [];
      let explorer: number | null = null;
      for (const move of events) {
        if (move.type !== 'explorerMoved' || move.cause !== 'tile' || move.to.kind !== 'sea') {
          continue;
        }
        if (explorer === null && move.from.kind === 'sea') path.push(move.from.cell);
        explorer = move.explorerId;
        path.push(move.to.cell);
      }
      const rider = view.explorers.find((e) => e.id === explorer);
      if (!rider || path.length < 2) return null;
      const { player } = event;
      return { kind: 'dolphin', player, explorer: rider.id, color: rider.color, path };
    }
  }
  return travelShow(events, view);
}

/**
 * 攻擊前同一步先發生的移動：先演這段，再演攻擊。
 * - 潛水骰把海豚從泳者身邊移開、泳者因此被吃
 * - 載人的船開進生物的格子、因此被毀（不然看起來像生物攻擊的是原本那一格）
 */
function withPrelude(clash: Show, events: readonly GameEvent[], view: PlayerView): Show {
  if (clash.kind !== 'attack') return clash;
  const moves = events.filter(
    (e) =>
      (e.type === 'dolphinMoved' && e.cause === 'die') ||
      (e.type === 'boatMoved' && clash.wrecked.includes(`boat:${e.boatId}`)),
  );
  if (moves.length === 0) return clash;
  const trip = travelShow(moves, view);
  if (trip?.kind !== 'travel') return clash;
  // 船毀了之後 view 裡的人已經落水，不在船上：船上的人以「同一格落水」的事件為準，跟著船一起開過去
  const trips = trip.trips.map((t) => {
    if (t.role !== 'boat') return t;
    const wreck = events.find((e) => e.type === 'boatDestroyed' && `boat:${e.boatId}` === t.key);
    if (wreck?.type !== 'boatDestroyed') return t;
    const crew = events.flatMap((e) =>
      e.type === 'explorerFellIn' && e.cell === wreck.cell ? [`explorer:${e.explorerId}`] : [],
    );
    return { ...t, riders: [...new Set([...t.riders, ...crew])] };
  });
  return { ...clash, prelude: trips };
}

/** 各段動畫的長度（毫秒） */
export const SHOW_TIMES = {
  die: { roll: 1200, hold: 1400 },
  dieFast: { roll: 600, hold: 700 },
  dolphin: { surface: 700, step: 600, dive: 700 },
  whirlpool: { open: 800, swallow: 2200, calm: 1200 },
  volcano: { sink: 700, rise: 1800, erupt: 3200 },
  /** approach 是游向目標，只有這一步有移動才用 */
  attack: { approach: 900, strike: 1800, after: 600 },
  /** lead：出牌的人先出擊（沒有出擊的人就是 0） */
  repel: { lead: 800, strike: 2000, after: 500 },
  surface: { sink: 700, rise: 1500, after: 500 },
  boat: { sink: 700, rise: 1300, after: 500 },
  /** 開局放棋子：落下、輕輕彈一下 */
  place: { drop: 280, after: 240 },
  /** 單純沉下去：短一點，每回合都會有 */
  sink: { sink: 700, after: 500 },
  /** 生物：lead 潛下去、leg 每一格、tail 浮上來；船：每格 leg、tail 停穩；人：每一步跳或游 */
  travel: {
    creature: { lead: 750, leg: 380, tail: 850 },
    cruise: { lead: 0, leg: 520, tail: 240 },
    boat: { lead: 0, leg: 560, tail: 200 },
    /** 海豚被潛水骰移動：一躍到位，tail 是落水後穩住 */
    leap: { lead: 0, leg: 800, tail: 300 },
    hop: { lead: 0, leg: 420, tail: 220 },
    swim: { lead: 0, leg: 520, tail: 220 },
    /** 游上安全島：最後一段爬上岸，tail 是坐定後的歡呼 */
    safe: { lead: 0, leg: 560, tail: 900 },
  },
} as const;

/** 快速模式把大場面縮短 */
const FAST_RATE = 0.6;

export const dieTimes = (fast: boolean) => (fast ? SHOW_TIMES.dieFast : SHOW_TIMES.die);

export function whirlpoolTimes(fast: boolean) {
  const { open, swallow, calm } = SHOW_TIMES.whirlpool;
  const rate = fast ? FAST_RATE : 1;
  return { open: open * rate, swallow: swallow * rate, calm: calm * rate };
}

export function volcanoTimes(fast: boolean) {
  const { sink, rise, erupt } = SHOW_TIMES.volcano;
  const rate = fast ? FAST_RATE : 1;
  return { sink: sink * rate, rise: rise * rate, erupt: erupt * rate };
}

/** 海面上游動的快慢以鯊魚為基準：海蛇比鯊魚慢 6%，鯨魚比海蛇慢 6% */
const SLOWER = 0.94;
/** 各生物動作的時間倍率（小於 1 比較快）：海蛇的攻擊、鯊魚躍出原本偏慢 */
const PACE = {
  serpentMove: 1 / SLOWER,
  whaleMove: 1 / SLOWER ** 2,
  serpentAttack: 0.6,
  sharkLeap: 0.75,
} as const;

export function attackTimes(fast: boolean, moved: boolean, creature?: Hunter) {
  const { approach, strike, after } = SHOW_TIMES.attack;
  const rate = (fast ? FAST_RATE : 1) * (creature === 'serpent' ? PACE.serpentAttack : 1);
  return { approach: moved ? approach * rate : 0, strike: strike * rate, after: after * rate };
}

export function repelTimes(fast: boolean, armed = false) {
  const { lead, strike, after } = SHOW_TIMES.repel;
  const rate = fast ? FAST_RATE : 1;
  return { lead: armed ? lead * rate : 0, strike: strike * rate, after: after * rate };
}

/** 海豚載人：浮出、每格、潛下；按「加速」要一起縮短（演出、音效、等待時間都用這個） */
export function dolphinTimes(fast: boolean) {
  const { surface, step, dive } = SHOW_TIMES.dolphin;
  const rate = fast ? FAST_RATE : 1;
  return { surface: surface * rate, step: step * rate, dive: dive * rate };
}

/**
 * 演出用的時間。帶著自己的海豚游（token 有值）時，海豚本來就浮在泳者身邊，
 * 不需要先浮出、最後也不潛下，不然會多出一隻海豚（使用者 12-27）。
 */
export function rideTimes(show: { readonly token?: number | undefined }, fast: boolean) {
  const times = dolphinTimes(fast);
  return show.token === undefined ? times : { ...times, surface: 0, dive: 0 };
}

export function placeTimes(fast: boolean) {
  const { drop, after } = SHOW_TIMES.place;
  const rate = fast ? FAST_RATE : 1;
  return { drop: drop * rate, after: after * rate };
}

/** 船浮出水面；落海的人在旁邊，速度和有人落海的沉板塊演出一樣 */
export function boatTimes(fast: boolean, people = 0) {
  const { sink, rise, after } = SHOW_TIMES.boat;
  const rate = fast ? FAST_RATE : 1;
  const slow = people > 0 ? PEOPLE_SINK : 1;
  return { sink: sink * rate * slow, rise: rise * rate, after: after * rate };
}

/** 有人掉進海裡時，板塊沉得慢一點，讓人有時間浮上來 */
const PEOPLE_SINK = 1.8;

export function sinkTimes(fast: boolean, people = 0) {
  const { sink, after } = SHOW_TIMES.sink;
  const rate = (fast ? FAST_RATE : 1) * (people > 0 ? PEOPLE_SINK : 1);
  return { sink: sink * rate, after: after * rate };
}

export function surfaceTimes(fast: boolean, creature?: Creature, people = 0) {
  const { sink, rise, after } = SHOW_TIMES.surface;
  const rate = (fast ? FAST_RATE : 1) * (creature === 'shark' ? PACE.sharkLeap : 1);
  const slow = people > 0 ? PEOPLE_SINK : 1;
  return { sink: sink * rate * slow, rise: rise * rate, after: after * rate };
}

export interface TripTimes {
  readonly lead: number;
  readonly leg: number;
  readonly tail: number;
}

/** 這一段旅程各階段多長；人在水裡游得慢一點 */
export function tripTimes(trip: Trip, fast: boolean): TripTimes {
  const { creature, cruise, boat, leap, hop, swim, safe } = SHOW_TIMES.travel;
  const base =
    trip.role === 'creature'
      ? trip.dive
        ? creature
        : cruise
      : trip.role === 'boat'
        ? boat
        : trip.role === 'dolphin'
          ? trip.dive
            ? creature
            : leap
          : trip.to === 'safe'
            ? safe
            : trip.from === 'sea' && trip.to === 'sea'
              ? swim
              : hop;
  const pace = trip.dive
    ? 1
    : trip.creature === 'serpent'
      ? PACE.serpentMove
      : trip.creature === 'whale'
        ? PACE.whaleMove
        : 1;
  const rate = (fast ? FAST_RATE : 1) * pace;
  return { lead: base.lead * rate, leg: base.leg * rate, tail: base.tail * rate };
}

export const tripMillis = (trip: Trip, fast: boolean) => {
  const { lead, leg, tail } = tripTimes(trip, fast);
  return lead + leg * (trip.via.length + 1) + tail;
};

const sum = (times: Readonly<Record<string, number>>) =>
  Object.values(times).reduce((total, ms) => total + ms, 0);

/** 電腦要等這麼久，玩家才看得完 */
export function showMillis(show: Show | null, fast: boolean): number {
  if (!show) return 0;
  switch (show.kind) {
    case 'die':
    case 'dive':
      return sum(dieTimes(fast));
    case 'dolphin': {
      const { surface, step, dive } = rideTimes(show, fast);
      return surface + step * (show.path.length - 1) + dive;
    }
    case 'whirlpool':
      return sum(whirlpoolTimes(fast));
    case 'volcano':
      return sum(volcanoTimes(fast));
    case 'attack':
      return (
        sum(attackTimes(fast, attackMoves(show), show.creature)) +
        Math.max(
          0,
          ...(show.prelude ?? []).map((trip) => tripMillis(trip, fast)),
          ...(show.driven?.length ? [sum(repelTimes(fast))] : []),
        )
      );
    case 'repel':
      return sum(repelTimes(fast, show.defender !== undefined));
    case 'surface':
      return sum(surfaceTimes(fast, show.creature, show.caught.length));
    case 'sink':
      return sum(sinkTimes(fast, show.caught.length));
    case 'boat':
      return sum(boatTimes(fast, show.caught.length));
    case 'place':
      return sum(placeTimes(fast));
    case 'travel':
      return Math.max(...show.trips.map((trip) => tripMillis(trip, fast)));
  }
}

/** 結果揭曉前先不開放操作，也不先講結果。骰子停下後只是多停一會兒，不擋操作 */
export function holdMillis(show: Show | null, fast: boolean): number {
  return show?.kind === 'die' || show?.kind === 'dive'
    ? dieTimes(fast).roll
    : showMillis(show, fast);
}
