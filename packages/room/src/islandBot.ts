/**
 * Island 2024 的規則型電腦：只拿它座位的畫面資料和合法動作，幫每個動作打分數、挑最高的，同分隨機。
 * 看不到板塊背面、別人的手牌；自己的寶藏值放完就看不到（Q11），所以評估一律當作平均 3，
 * 只有布置階段看得到自己的值時才用來決定誰放在哪種地形上。
 */
import type { Random } from '@sti/rules';
import {
  isSpace,
  neighbors,
  rescueAccess,
  RESCUE_ISLAND_COUNT,
  type CellKey,
  type IslandAction,
  type IslandCreature,
  type IslandTerrain,
  type IslandView,
} from '@sti/rules/island';

/** 越晚沉的地形越安全 */
const SAFETY: Readonly<Record<IslandTerrain, number>> = { beach: 0, forest: 1, mountain: 2 };

/** 各生物一次能走幾格（撲到的距離） */
const REACH: Readonly<Record<IslandCreature, number>> = { serpent: 1, shark: 2, kaiju: 2 };

/** 兩格之間的格數（雙倍寬座標，不管中間能不能通過） */
function gap(a: CellKey, b: CellKey): number {
  const [ac, ar] = a.split(',').map(Number) as [number, number];
  const [bc, br] = b.split(',').map(Number) as [number, number];
  const rows = Math.abs(ar - br);
  return rows + Math.max(0, (Math.abs(ac - bc) - rows) / 2);
}

/**
 * 拖太久（剩幾個人被生物圍著，誰都不敢動）時，超過這個回合數，電腦開始不怕冒險：
 * 結束行動的分數逐回合降低、威脅的權重變小。只看公開的回合數。
 */
const STALL_AFTER = 60;
const STALL_RATE = 0.05;

type Adventurer = IslandView['adventurers'][number];

interface Reader {
  readonly view: IslandView;
  /** 每格走到救援島還要幾步（含最後上島那步）；不能走的格子沒有 */
  readonly toRescue: ReadonlyMap<CellKey, number>;
  readonly terrain: ReadonlyMap<CellKey, IslandTerrain>;
  readonly volcano: ReadonlySet<CellKey>;
  /** 越拖越不怕：1 是正常，趨近 0.2 */
  readonly nerve: number;
  readonly stall: number;
  cellOf(at: Adventurer['at']): CellKey | undefined;
  mine(): Adventurer[];
}

function reader(view: IslandView): Reader {
  const terrain = new Map(view.tiles.map((t) => [t.cell, t.terrain]));
  const volcano = new Set(view.volcanoes);
  const toRescue = new Map<CellKey, number>();
  let frontier: CellKey[] = [];
  for (let island = 0; island < RESCUE_ISLAND_COUNT; island += 1) {
    for (const cell of rescueAccess(island)) {
      if (!volcano.has(cell) && !toRescue.has(cell)) {
        toRescue.set(cell, 1);
        frontier.push(cell);
      }
    }
  }
  for (let steps = 2; frontier.length > 0; steps += 1) {
    frontier = [...new Set(frontier.flatMap((cell) => neighbors(cell)))].filter(
      (cell) => isSpace(cell) && !volcano.has(cell) && !toRescue.has(cell),
    );
    for (const cell of frontier) toRescue.set(cell, steps);
  }
  const stall = Math.max(0, view.turnCount - STALL_AFTER);
  const rafts = new Map(view.rafts.map((r) => [r.id, r.cell]));
  return {
    view,
    toRescue,
    terrain,
    volcano,
    nerve: Math.max(0.2, 1 - stall * STALL_RATE),
    stall,
    cellOf: (at) =>
      at.kind === 'tile' || at.kind === 'sea'
        ? at.cell
        : at.kind === 'raft'
          ? rafts.get(at.raft)
          : undefined,
    mine: () =>
      view.adventurers.filter(
        (a) => a.owner === view.you && a.at.kind !== 'rescued' && a.at.kind !== 'lost',
      ),
  };
}

const dist = (read: Reader, cell: CellKey): number => read.toRescue.get(cell) ?? 30;

type Exposure = 'swim' | 'crew' | 'land';

/** 站在 cell 上，被生物威脅的程度（越大越危險）；沒碰到的也要看有沒有逼近 */
function threat(read: Reader, cell: CellKey, exposure: Exposure): number {
  let sum = 0;
  for (const c of read.view.creatures) {
    const d = gap(c.cell, cell);
    if (d > REACH[c.kind] + 1) continue;
    const near = d === 0 ? 1 : d <= REACH[c.kind] ? 0.5 : 0.15;
    if (c.kind === 'serpent' && exposure !== 'land') sum += (exposure === 'crew' ? 8 : 6) * near;
    else if (c.kind === 'shark' && exposure === 'swim') sum += 6 * near;
    else if (c.kind === 'kaiju')
      sum += (exposure === 'crew' ? 5 : exposure === 'swim' ? 3 : 1) * near;
  }
  return sum * read.nerve;
}

const raftCrew = (view: IslandView, raft: number): Adventurer[] =>
  view.adventurers.filter((a) => a.at.kind === 'raft' && a.at.raft === raft);

/** 離走到救援島越近越好 */
const progress = (read: Reader, from: CellKey, to: CellKey): number =>
  dist(read, from) - dist(read, to);

function scoreAdventurerMove(
  read: Reader,
  adventurer: Adventurer,
  to: Extract<IslandAction, { type: 'moveAdventurer' }>['to'],
): number {
  const from = read.cellOf(adventurer.at)!;
  if (to.kind === 'rescue') return 100;
  const swimming = adventurer.at.kind === 'sea';
  const here = adventurer.at.kind === 'raft' ? 'crew' : swimming ? 'swim' : 'land';
  const raft = read.view.rafts.find((r) => r.cell === to.cell);
  const roomOnRaft = raft !== undefined && raftCrew(read.view, raft.id).length < 3;
  const there: Exposure = roomOnRaft ? 'crew' : read.terrain.has(to.cell) ? 'land' : 'swim';
  let score = 4 * progress(read, from, to.cell);
  score += threat(read, from, here) - threat(read, to.cell, there);
  if (there === 'swim') score -= 3; // 下水之後要靠自己游或等筏
  if (there === 'crew') score += 4;
  if (read.terrain.has(to.cell) && read.terrain.has(from)) {
    score += 0.5 * (SAFETY[read.terrain.get(to.cell)!] - SAFETY[read.terrain.get(from)!]);
  }
  return score;
}

function scoreRaftMove(read: Reader, raftId: number, to: CellKey): number {
  const { view } = read;
  const from = view.rafts.find((r) => r.id === raftId)!.cell;
  const crew = raftCrew(view, raftId);
  const mine = crew.filter((a) => a.owner === view.you).length;
  const others = crew.length - mine;
  if (crew.length === 0) {
    // 空筏：往自己最近的泳者靠；走進海蛇就被吃掉
    const swimmers = read.mine().filter((a) => a.at.kind === 'sea');
    const nearest = (cell: CellKey) =>
      swimmers.length === 0
        ? 0
        : Math.min(...swimmers.map((a) => gap(cell, a.at.kind === 'sea' ? a.at.cell : cell)));
    const eaten = view.creatures.some((c) => c.kind === 'serpent' && c.cell === to);
    return 3 * (nearest(from) - nearest(to)) - (eaten ? 8 : 0);
  }
  const weight = 3 * mine - 2 * others;
  return (
    weight * progress(read, from, to) +
    (mine - others) * (threat(read, from, 'crew') - threat(read, to, 'crew'))
  );
}

/** 生物走到 end 之後，對場上的人的好壞（對我不利為負） */
function scoreCreatureEnd(read: Reader, creatureId: number, end: CellKey): number {
  const { view } = read;
  const creature = view.creatures.find((c) => c.id === creatureId)!;
  const raft = view.rafts.find((r) => r.cell === end);
  const crew = raft ? raftCrew(view, raft.id) : [];
  const here = view.adventurers.filter(
    (a) => a.at.kind !== 'rescued' && a.at.kind !== 'lost' && read.cellOf(a.at) === end,
  );
  const value = (list: Adventurer[], gain: number, loss: number) =>
    list.reduce((sum, a) => sum + (a.owner === view.you ? -loss : gain), 0);
  let score = 0;
  if (creature.kind === 'serpent') {
    score += value(here, 6, 10);
  } else if (creature.kind === 'shark') {
    score += value(
      here.filter((a) => a.at.kind === 'sea'),
      6,
      10,
    );
  } else {
    score += value(crew, 3, 4) + value(here, 1, 1);
  }
  if (score !== 0) return score;
  // 沒碰到人：靠近對手的泳者／筏、遠離自己的
  for (const a of view.adventurers) {
    if (a.at.kind === 'rescued' || a.at.kind === 'lost') continue;
    if (creature.kind === 'shark' && a.at.kind !== 'sea') continue;
    if (creature.kind === 'serpent' && a.at.kind === 'tile') continue;
    const cell = read.cellOf(a.at);
    if (cell === undefined) continue;
    score += (a.owner === view.you ? -1 : 1) * Math.max(0, 3 - gap(end, cell)) * 0.7;
  }
  return score;
}

/** 潛水：把生物放到哪裡對我有利（越遠離自己的人、越靠近對手的越好） */
function scoreDive(read: Reader, creatureId: number, to: CellKey): number {
  const creature = read.view.creatures.find((c) => c.id === creatureId)!;
  return scoreCreatureEnd(read, creatureId, to) - scoreCreatureEnd(read, creatureId, creature.cell);
}

function exposedMine(read: Reader): number {
  return read.mine().filter((a) => a.at.kind === 'sea' || a.at.kind === 'raft').length;
}

function exposedOthers(read: Reader): number {
  const { view } = read;
  return view.adventurers.filter(
    (a) => a.owner !== view.you && (a.at.kind === 'sea' || a.at.kind === 'raft'),
  ).length;
}

/** 布置：高分值放在安全的地形、低分值放在容易沉的地形；放筏靠近自己的人 */
function scorePlacement(read: Reader, action: IslandAction): number | undefined {
  const { view } = read;
  if (action.type === 'placeAdventurer') {
    const safety = SAFETY[read.terrain.get(action.cell) ?? 'forest'];
    return (action.value - 3) * (safety - 1);
  }
  if (action.type === 'placeRaft') {
    const own = view.adventurers.filter((a) => a.owner === view.you && a.at.kind === 'tile');
    if (own.length === 0) return 0;
    return -Math.min(...own.map((a) => gap(action.cell, (a.at as { cell: CellKey }).cell)));
  }
  return undefined;
}

function score(read: Reader, action: IslandAction): number {
  const { view } = read;
  const placement = scorePlacement(read, action);
  if (placement !== undefined) return placement;
  const phase = view.phase;
  switch (action.type) {
    case 'moveAdventurer': {
      const adventurer = view.adventurers.find((a) => a.id === action.adventurer)!;
      return scoreAdventurerMove(read, adventurer, action.to);
    }
    case 'moveRaft':
      return scoreRaftMove(read, action.raft, action.cell);
    case 'chooseBoarders':
      return action.adventurers.filter(
        (id) => view.adventurers.find((a) => a.id === id)?.owner === view.you,
      ).length;
    case 'endActions':
      return 1 - read.stall * 0.1;
    case 'sinkTile': {
      let value = 0;
      for (const a of view.adventurers) {
        if (a.at.kind === 'tile' && a.at.cell === action.cell)
          value += a.owner === view.you ? -3 : 2;
        else if (
          a.at.kind === 'tile' &&
          gap(a.at.cell, action.cell) === 1 &&
          a.owner === view.you
        ) {
          value -= 0.3;
        }
      }
      return value;
    }
    case 'useRepellent':
      return 10;
    case 'declineRepellent':
      return 0;
    case 'choosePush': {
      if (phase.kind !== 'turn' || phase.step !== 'push' || phase.piece.kind !== 'adventurer') {
        return 0;
      }
      const pieceId = phase.piece.id;
      const piece = view.adventurers.find((a) => a.id === pieceId);
      if (!piece) return 0;
      const onTile = read.terrain.has(action.to);
      const raft = view.rafts.find((r) => r.cell === action.to);
      const kind: Exposure = raft ? 'crew' : onTile ? 'land' : 'swim';
      const safe = (kind === 'land' ? 3 : kind === 'crew' ? 4 : -1) - threat(read, action.to, kind);
      const mineWeight = piece.owner === view.you ? 1 : -0.3;
      return mineWeight * (safe + progress(read, read.cellOf(piece.at) ?? action.to, action.to));
    }
    case 'moveCreature':
      return scoreCreatureEnd(read, action.creature, action.path.at(-1)!);
    case 'usePaddles':
      return scoreRaftMove(read, action.raft, action.path.at(-1)!) + 1.5;
    case 'useDolphin': {
      const adventurer = view.adventurers.find((a) => a.id === action.adventurer)!;
      const last = action.path.at(-1)!;
      if (last.kind === 'rescue') return 100;
      const from = read.cellOf(adventurer.at)!;
      const raft = view.rafts.find((r) => r.cell === last.cell);
      const there: Exposure = raft ? 'crew' : read.terrain.has(last.cell) ? 'land' : 'swim';
      return (
        4 * progress(read, from, last.cell) +
        threat(read, from, 'swim') -
        threat(read, last.cell, there) +
        (there === 'swim' ? 0 : 5) +
        1
      );
    }
    case 'useDive':
      return scoreDive(read, action.creature, action.to);
    case 'useCreatureDie':
      return exposedMine(read) === 0 && exposedOthers(read) > 0 ? 2 : -5;
    case 'useRepel':
      return 20;
    case 'pickRaft':
    case 'pickKaiju':
    case 'rollDie':
    case 'placeAdventurer':
    case 'placeRaft':
      return 0;
  }
}

export function chooseIslandAction(
  view: IslandView,
  actions: readonly IslandAction[],
  random: Random,
): IslandAction {
  const read = reader(view);
  let best: IslandAction[] = [];
  let bestScore = -Infinity;
  for (const action of actions) {
    const value = score(read, action);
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
