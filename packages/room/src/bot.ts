/**
 * 一級「合理」的規則型電腦。輸入只有它座位的畫面資料和合法動作，
 * 看不到板塊背面、別人的手牌和任何人場上的分值。
 * 做法：幫每個合法動作打分數，挑最高的，同分隨機。只看一步，不往後推演。
 */
import {
  DIVE_CREATURE,
  SAFE_ISLES,
  hexKey,
  neighbors,
  type Action,
  type CellKey,
  type Creature,
  type Destination,
  type ExplorerAt,
  type PlayerView,
  type Random,
  type Terrain,
} from '@sti/rules';

/** 每一格到最近上岸格的步數（不管地形） */
const TO_SHORE: ReadonlyMap<CellKey, number> = (() => {
  const distance = new Map(SAFE_ISLES.flat().map((hex) => [hexKey(hex), 0]));
  let frontier = [...distance.keys()];
  for (let steps = 1; frontier.length > 0; steps++) {
    frontier = [...new Set(frontier.flatMap((cell) => neighbors(cell)))].filter(
      (cell) => !distance.has(cell),
    );
    for (const cell of frontier) distance.set(cell, steps);
  }
  return distance;
})();

/** 兩格之間的格數（估威脅用，不管中間能不能通過） */
function gap(a: CellKey, b: CellKey): number {
  const [ac, ar] = a.split(',').map(Number) as [number, number];
  const [bc, br] = b.split(',').map(Number) as [number, number];
  const rows = Math.abs(ar - br);
  return rows + Math.max(0, (Math.abs(ac - bc) - rows) / 2);
}

/**
 * 拖太久（例如挑戰 #2：場上剩幾個泳者被生物圍著，誰都不敢動，遊戲永遠不結束）時，
 * 超過這個回合數，電腦開始不怕冒險：不動的代價逐回合加大，往岸邊靠的泳者加分。
 * 只看公開的回合數；平常的局根本到不了。
 */
const STALL_AFTER = 100;
const STALL_RATE = 0.5;

const REACH: Readonly<Record<Creature, number>> = { serpent: 1, shark: 2, whale: 3 };
const TERRAIN_SAFETY: Readonly<Record<Terrain, number>> = { beach: 0, forest: 1, mountain: 2 };

type Explorer = PlayerView['explorers'][number];
/** 泳者怕海蛇和鯊魚，坐船的怕海蛇和鯨魚 */
type Exposure = 'swim' | 'sail';
const HUNTERS: Readonly<Record<Exposure, readonly Creature[]>> = {
  swim: ['serpent', 'shark'],
  sail: ['serpent', 'whale'],
};

function reader(view: PlayerView) {
  const creatures = { serpent: view.serpents, shark: view.sharks, whale: view.whales };
  const terrain = new Map(view.tiles.map((tile) => [tile.cell, tile.terrain]));
  const boats = new Map(view.boats.map((boat) => [boat.id, boat.cell]));
  const crew = (boat: number) =>
    view.explorers.filter((e) => e.at.kind === 'boat' && e.at.boat === boat);
  const cellOf = (at: ExplorerAt): CellKey | undefined => {
    if (at.kind === 'tile' || at.kind === 'sea') return at.cell;
    return at.kind === 'boat' ? boats.get(at.boat) : undefined;
  };
  const has = (kind: Creature, cell: CellKey) => creatures[kind].some((p) => p.cell === cell);
  /** 附近搆得到這裡的生物數 */
  const danger = (cell: CellKey, exposure: Exposure) =>
    HUNTERS[exposure].reduce(
      (sum, kind) => sum + creatures[kind].filter((p) => gap(p.cell, cell) <= REACH[kind]).length,
      0,
    );
  const openBoatNearby = (cell: CellKey) =>
    view.boats.some((b) => neighbors(cell).includes(b.cell) && crew(b.id).length < 3);

  /** 人物待在這個位置有多好 */
  const worth = (at: ExplorerAt | Destination, boatCell?: CellKey): number => {
    if (at.kind === 'safe') return 100;
    if (at.kind === 'lost') return 0;
    const cell = boatCell ?? cellOf(at)!;
    const shore = TO_SHORE.get(cell)!;
    // 越靠近安全島加得越快：讓電腦先把快到的人送上岸，不要每個人各走一步
    const near = 24 / (1 + shore);
    if (at.kind === 'tile') {
      const safety = TERRAIN_SAFETY[terrain.get(cell) ?? 'beach'];
      return near + 24 + safety * 1.5 - shore * 1.5 + (openBoatNearby(cell) ? 4 : 0);
    }
    if (at.kind === 'boat') return near + 56 - shore * 4 - Math.min(danger(cell, 'sail'), 3) * 4;
    return near + 22 - shore * 3 - Math.min(danger(cell, 'swim'), 3) * 6;
  };

  return { creatures, terrain, boats, crew, cellOf, has, danger, worth };
}

type Reader = ReturnType<typeof reader>;

function score(view: PlayerView, read: Reader, action: Action): number {
  const mine = (e: Explorer) => e.owner === view.you;
  const weight = (e: Explorer) => (mine(e) ? 1 : -0.3);
  const stall = Math.max(0, view.turnCount - STALL_AFTER) * STALL_RATE;

  /** 一個人走到泳者位置：踩到海蛇或鯊魚就沒了；有海豚保護（帶著走或那格有空閒海豚）就不怕 */
  const swimTo = (cell: CellKey, carried = false): number => {
    const guarded =
      carried || view.dolphins.some((d) => d.cell === cell && d.protects === undefined);
    if (!guarded && (read.has('serpent', cell) || read.has('shark', cell))) return 0;
    return read.worth({ kind: 'sea', cell }) + (guarded ? 4 : 0);
  };

  /** 開船到某格，船上所有人的得失；撞上海蛇或鯨魚就沒有船了 */
  const sailTo = (boat: number, cell: CellKey): number => {
    const crew = read.crew(boat);
    // 空船只有開向自己人才有意義，這裡不主動開
    if (crew.length === 0) return -1;
    return crew.reduce((sum, e) => {
      const before = read.worth(e.at);
      let after = read.worth(e.at, cell);
      if (read.has('serpent', cell)) after = 0;
      else if (read.has('whale', cell)) after = swimTo(cell);
      return sum + weight(e) * (after - before);
    }, 0);
  };

  switch (action.type) {
    case 'placeExplorer': {
      // 值錢的放安全、靠岸的地方；不值錢的拿去佔差的位置
      const safety =
        TERRAIN_SAFETY[read.terrain.get(action.cell)!] * 4 - TO_SHORE.get(action.cell)!;
      return (action.value - 3.5) * safety;
    }
    case 'placeBoat': {
      const nearby = view.explorers.filter(
        (e) => e.at.kind === 'tile' && neighbors(action.cell).includes(e.at.cell),
      );
      const friends = nearby.reduce((sum, e) => sum + (mine(e) ? 3 : -1), 0);
      return friends - TO_SHORE.get(action.cell)! - read.danger(action.cell, 'sail');
    }
    case 'moveExplorer': {
      const explorer = view.explorers.find((e) => e.id === action.explorer)!;
      const before = read.worth(explorer.at);
      const { to } = action;
      if (to.kind === 'sea') {
        const closer =
          explorer.at.kind === 'sea' ? TO_SHORE.get(explorer.at.cell)! - TO_SHORE.get(to.cell)! : 0;
        return swimTo(to.cell, action.dolphin === true) - before + stall * closer;
      }
      if (to.kind === 'boat') {
        const cell = read.boats.get(to.boat)!;
        // MOVE-18：登上和海蛇、鯨魚同格的空船會立刻受攻擊
        if (read.has('serpent', cell)) return -before;
        if (read.has('whale', cell) && read.crew(to.boat).length === 0)
          return swimTo(cell) - before;
      }
      return read.worth(to) - before;
    }
    case 'moveBoat':
      return sailTo(action.boat, action.cell);
    case 'driftBoat':
      // 挑戰 #5：調走離安全島最遠、最沒用的那艘空船
      return TO_SHORE.get(read.boats.get(action.boat)!)!;
    case 'endMove':
      return 0.01 - stall;
    case 'skipPlay':
    case 'skipCreature':
    case 'declineDefense':
      return 0.01;
    case 'defend':
      return 10;
    case 'placeSquid':
      return squidValue(view, read, action.cell);
    case 'squidEat': {
      const victim = view.explorers.find((e) => e.id === action.explorer)!;
      return mine(victim) ? -20 : 10;
    }
    case 'playDolphin': {
      const explorer = view.explorers.find((e) => e.id === action.explorer)!;
      return swimTo(action.path.at(-1)!) - read.worth(explorer.at);
    }
    case 'playBoatMove':
      return sailTo(action.boat, action.path.at(-1)!);
    case 'playDive': {
      if (action.squid) return squidValue(view, read, action.cell) - 0.5;
      const kind = DIVE_CREATURE[action.tile];
      const from = read.creatures[kind].find((p) => p.id === action.creature)!.cell;
      return threatShift(view, read, kind, from, action.cell) - 0.5;
    }
    case 'moveCreature': {
      if (action.squid) {
        const at = (view.squids ?? []).find((p) => p.id === action.creature)!.cell;
        return squidValue(view, read, action.path.at(-1) ?? at);
      }
      const kind = (view.phase as { die: Creature }).die;
      const from = read.creatures[kind].find((p) => p.id === action.creature)!.cell;
      const to = action.path.at(-1)!;
      return victims(view, read, kind, to) + 0.2 * threatShift(view, read, kind, from, to);
    }
    case 'sinkTile': {
      // 拆掉站著對手的地，避開自己人站的地
      const standing = view.explorers.filter(
        (e) => e.at.kind === 'tile' && e.at.cell === action.cell,
      );
      return standing.reduce((sum, e) => sum + (mine(e) ? -3 : 2), 0);
    }
    case 'chooseBoarders':
      return action.explorers.reduce(
        (sum, id) => sum + (mine(view.explorers.find((e) => e.id === id)!) ? 10 : 1),
        0,
      );
    case 'diveMove': {
      const { piece } = action;
      if (piece.kind === 'squid') {
        const at = (view.squids ?? []).find((p) => p.id === piece.id)!.cell;
        return squidValue(view, read, action.path.at(-1) ?? at) - 0.3;
      }
      const to = action.path.at(-1)!;
      if (piece.kind === 'boat') return 0.05;
      if (piece.kind === 'dolphin') {
        const dolphin = view.dolphins.find((d) => d.id === piece.id)!;
        const owned = (id: number | undefined) =>
          id !== undefined && mine(view.explorers.find((e) => e.id === id)!);
        // 海豚離開原本保護的人要扣分；到的那格有沒受保護的泳者，保護自己人最好
        const exposed = view.explorers
          .filter((e) => e.at.kind === 'sea' && e.at.cell === to)
          .filter((e) => !view.dolphins.some((d) => d.protects === e.id))
          .map((e) => e.id);
        const picked = action.protect ?? (exposed.length === 1 ? exposed[0] : undefined);
        const gain = picked === undefined ? 0 : owned(picked) ? 10 : 1;
        return gain - (owned(dolphin.protects) ? 6 : 0) - 0.2;
      }
      const from = read.creatures[piece.kind].find((p) => p.id === piece.id)!.cell;
      return (
        victims(view, read, piece.kind, to) +
        0.2 * threatShift(view, read, piece.kind, from, to) -
        0.3
      );
    }
    case 'diveSwitch': {
      const dolphin = view.dolphins.find((d) => d.id === action.dolphin)!;
      const owned = (id: number | undefined) =>
        id !== undefined && mine(view.explorers.find((e) => e.id === id)!);
      return (owned(action.swimmer) ? 8 : 0) - (owned(dolphin.protects) ? 8 : 0);
    }
    case 'skipDive':
      return 0.01;
    case 'diveRandom':
      return 0;
    case 'protectSwimmers':
      // 海豚：保護自己人（對手的人只有在選不到自己人時才選）
      return action.explorers.reduce(
        (sum, id) => sum + (mine(view.explorers.find((e) => e.id === id)!) ? 10 : 1),
        0,
      );
    case 'rollDie':
    case 'sinkRandom':
    case 'creatureRandom':
      return 0;
  }
}

/** 烏賊停在這格能吃的人：相鄰陸地或同格船上的；吃的人自己挑，所以取最好的一個（沒人可吃是 0） */
function squidValue(view: PlayerView, read: Reader, cell: CellKey): number {
  const around = neighbors(cell);
  const values = view.explorers
    .filter((e) =>
      e.at.kind === 'tile'
        ? around.includes(e.at.cell)
        : e.at.kind === 'boat' && read.cellOf(e.at) === cell,
    )
    .map((e) => (e.owner === view.you ? -20 : 10));
  return values.length > 0 ? Math.max(...values) : 0;
}

/** 生物停在這格會害到誰：對手算好處，自己人算加倍的壞處 */
function victims(view: PlayerView, read: Reader, kind: Creature, cell: CellKey): number {
  return view.explorers.reduce((sum, e) => {
    if (read.cellOf(e.at) !== cell) return sum;
    const swimming = e.at.kind === 'sea';
    // 海豚保護的泳者不會被海蛇和鯊魚吃
    if (swimming && view.dolphins.some((d) => d.protects === e.id)) return sum;
    const crewed = e.at.kind === 'boat';
    const hit = kind === 'serpent' ? swimming || crewed : kind === 'shark' ? swimming : crewed;
    return hit ? sum + (e.owner === view.you ? -20 : 10) : sum;
  }, 0);
}

/** 生物換位置之後，威脅從誰身上移到誰身上 */
function threatShift(
  view: PlayerView,
  read: Reader,
  kind: Creature,
  from: CellKey,
  to: CellKey,
): number {
  return view.explorers.reduce((sum, e) => {
    if (e.at.kind !== 'sea' && e.at.kind !== 'boat') return sum;
    if (!HUNTERS[e.at.kind === 'sea' ? 'swim' : 'sail'].includes(kind)) return sum;
    const cell = read.cellOf(e.at)!;
    const change = Number(gap(to, cell) <= REACH[kind]) - Number(gap(from, cell) <= REACH[kind]);
    return sum + change * (e.owner === view.you ? -6 : 2);
  }, 0);
}

export function chooseAction(view: PlayerView, actions: readonly Action[], random: Random): Action {
  const read = reader(view);
  let best: Action[] = [];
  let bestScore = -Infinity;
  for (const action of actions) {
    const value = score(view, read, action);
    if (value > bestScore) {
      best = [action];
      bestScore = value;
    } else if (value === bestScore) {
      best.push(action);
    }
  }
  if (best.length === 0) throw new Error('沒有可以選的動作');
  return best[random.int(best.length)]!;
}
