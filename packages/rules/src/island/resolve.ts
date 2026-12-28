/**
 * 板塊效果與生物互動的解決流程（ISL-E、ISL-C3、ISL-A5）。
 *
 * 做法：把要處理的事排成待辦 `tasks`（生物互動、推開），照順序一件一件做；做得下去的就自動做完，
 * 遇到要玩家決定的地方（驅趕詢問、怪獸把人推去哪、選哪艘筏／哪隻怪獸）就把剩下的待辦存進階段，停下來等。
 * 待辦做完之後，如果還有剛拆的板塊背面效果沒處理（`pendingEffect`），再套用效果；最後回到 `resume`。
 */
import { neighbors, type CellKey } from './board';
import {
  adventurersAt,
  cellOf,
  creaturesAt,
  isActive,
  isOpenSpace,
  isWater,
  raftAt,
  raftRoom,
  swimmersAt,
} from './queries';
import { finalResult } from './scoring';
import { CREATURE_SUPPLY, type IslandCreature } from './tiles';
import { turnBase } from './turn';
import type {
  IslandAdventurer,
  IslandCreaturePiece,
  IslandEvent,
  IslandRaft,
  IslandRejectReason,
  IslandState,
  PlayerId,
  PushPiece,
  ResolveTask,
  TurnPhase,
} from './types';

/** 第 3 座火山翻出時遊戲結束（ISL-E5） */
export const VOLCANOES_TO_END = 3;

export interface Flow {
  readonly state: IslandState;
  readonly events: IslandEvent[];
}

interface Ctx {
  state: IslandState;
  readonly events: IslandEvent[];
  tasks: ResolveTask[];
  readonly resume: TurnPhase;
  stopped: boolean;
}

const makeCtx = (state: IslandState, tasks: readonly ResolveTask[], resume: TurnPhase): Ctx => ({
  state,
  events: [],
  tasks: [...tasks],
  resume,
  stopped: false,
});

const flowOf = (ctx: Ctx): Flow => ({ state: ctx.state, events: ctx.events });

const interactions = (creatures: readonly IslandCreaturePiece[]): ResolveTask[] =>
  creatures.map((c): ResolveTask => ({ type: 'interact', creature: c.id }));

/* ---------- 棋子離場 ---------- */

function eliminateAdventurer(
  ctx: Ctx,
  adventurer: IslandAdventurer,
  cause: 'serpent' | 'shark' | 'kaiju' | 'whirlpool' | 'volcano',
  cell: CellKey,
): void {
  ctx.state = {
    ...ctx.state,
    adventurers: ctx.state.adventurers.map((a) =>
      a.id === adventurer.id ? { ...a, at: { kind: 'lost' } } : a,
    ),
  };
  ctx.events.push({
    type: 'adventurerEliminated',
    cause,
    adventurerId: adventurer.id,
    player: adventurer.owner,
    cell,
  });
}

function eliminateRaft(ctx: Ctx, raft: IslandRaft, cause: 'serpent' | 'kaiju' | 'whirlpool'): void {
  ctx.state = { ...ctx.state, rafts: ctx.state.rafts.filter((r) => r.id !== raft.id) };
  ctx.events.push({ type: 'raftEliminated', cause, raftId: raft.id, cell: raft.cell });
}

function removeCreature(
  ctx: Ctx,
  creature: IslandCreaturePiece,
  cause: 'repellent' | 'whirlpool' | 'volcano' | 'noRoom',
): void {
  ctx.state = {
    ...ctx.state,
    creatures: ctx.state.creatures.filter((c) => c.id !== creature.id),
  };
  ctx.events.push({
    type: 'creatureRemoved',
    cause,
    creatureId: creature.id,
    kind: creature.kind,
    cell: creature.cell,
  });
}

function placeCreature(ctx: Ctx, kind: IslandCreature, cell: CellKey): IslandCreaturePiece {
  const id = ctx.state.nextIds.creature;
  const piece: IslandCreaturePiece = { id, kind, cell };
  ctx.state = {
    ...ctx.state,
    creatures: [...ctx.state.creatures, piece],
    nextIds: { ...ctx.state.nextIds, creature: id + 1 },
  };
  ctx.events.push({ type: 'creaturePlaced', creatureId: id, kind, cell });
  return piece;
}

function moveCreature(
  ctx: Ctx,
  creature: IslandCreaturePiece,
  to: CellKey,
  cause: 'tile' | 'push',
) {
  ctx.state = {
    ...ctx.state,
    creatures: ctx.state.creatures.map((c) => (c.id === creature.id ? { ...c, cell: to } : c)),
  };
  ctx.events.push({
    type: 'creatureMoved',
    cause,
    creatureId: creature.id,
    from: creature.cell,
    to,
  });
}

/* ---------- 生物互動 ---------- */

/** 這隻生物所在的格子有沒有東西會被它影響 */
export function affects(state: IslandState, creature: IslandCreaturePiece): boolean {
  const { cell } = creature;
  switch (creature.kind) {
    case 'serpent':
      return raftAt(state, cell) !== undefined || adventurersAt(state, cell).length > 0;
    case 'shark':
      return swimmersAt(state, cell).length > 0;
    case 'kaiju':
      return (
        raftAt(state, cell) !== undefined ||
        adventurersAt(state, cell).length > 0 ||
        creaturesAt(state, cell).some((c) => c.id !== creature.id)
      );
  }
}

/** 驅趕詢問名單：被影響的冒險者的主人，當回合玩家先、其餘依回合順序（比照 DEF-3，不看手牌） */
export function repellentAsk(
  state: IslandState,
  creature: IslandCreaturePiece,
  turnPlayer: PlayerId,
): PlayerId[] {
  const threatened =
    creature.kind === 'shark'
      ? swimmersAt(state, creature.cell)
      : creature.kind === 'kaiju'
        ? adventurersAt(state, creature.cell)
        : [];
  const count = state.hands.length;
  return [...new Set(threatened.map((a) => a.owner))].sort(
    (a, b) => ((a - turnPlayer + count) % count) - ((b - turnPlayer + count) % count),
  );
}

function applyInteraction(ctx: Ctx, creature: IslandCreaturePiece): void {
  const { state } = ctx;
  const { cell } = creature;
  if (creature.kind === 'shark') {
    for (const swimmer of swimmersAt(state, cell)) {
      eliminateAdventurer(ctx, swimmer, 'shark', cell);
    }
    return;
  }
  const people = adventurersAt(state, cell);
  const raft = raftAt(state, cell);
  if (creature.kind === 'serpent') {
    if (raft) eliminateRaft(ctx, raft, 'serpent');
    for (const person of people) eliminateAdventurer(ctx, person, 'serpent', cell);
    return;
  }
  // 怪獸：筏消滅，冒險者與其他生物被推到相鄰格（ISL-C3）
  if (raft) {
    eliminateRaft(ctx, raft, 'kaiju');
    ctx.state = {
      ...ctx.state,
      adventurers: ctx.state.adventurers.map((a) =>
        a.at.kind === 'raft' && a.at.raft === raft.id ? { ...a, at: { kind: 'sea', cell } } : a,
      ),
    };
  }
  const others = creaturesAt(ctx.state, cell).filter((c) => c.id !== creature.id);
  ctx.tasks.unshift(
    ...people.map((a): ResolveTask => ({ type: 'push', piece: { kind: 'adventurer', id: a.id } })),
    ...others.map((c): ResolveTask => ({ type: 'push', piece: { kind: 'creature', id: c.id } })),
  );
}

function interact(ctx: Ctx, creatureId: number): void {
  const creature = ctx.state.creatures.find((c) => c.id === creatureId);
  if (!creature || !affects(ctx.state, creature)) return;
  if (creature.kind !== 'serpent') {
    const ask = repellentAsk(ctx.state, creature, ctx.resume.player);
    if (ask.length > 0) {
      ctx.state = {
        ...ctx.state,
        phase: {
          ...turnBase(ctx.resume),
          step: 'repellent',
          creature: creature.id,
          ask,
          tasks: [...ctx.tasks],
          resume: ctx.resume,
        },
      };
      ctx.stopped = true;
      return;
    }
  }
  applyInteraction(ctx, creature);
}

/* ---------- 怪獸推開 ---------- */

const pieceCell = (state: IslandState, piece: PushPiece): CellKey | undefined =>
  piece.kind === 'adventurer'
    ? cellOf(
        state,
        state.adventurers.find((a) => a.id === piece.id)!,
      )
    : state.creatures.find((c) => c.id === piece.id)?.cell;

/** 能被推去的相鄰格：開放的格子、沒有怪獸；海蛇與鯊魚只能去水格 */
export function pushOptions(state: IslandState, piece: PushPiece, from: CellKey): CellKey[] {
  const creature =
    piece.kind === 'creature' ? state.creatures.find((c) => c.id === piece.id) : undefined;
  const waterOnly = creature !== undefined && creature.kind !== 'kaiju';
  return neighbors(from).filter(
    (cell) =>
      (waterOnly ? isWater(state, cell) : isOpenSpace(state, cell)) &&
      !creaturesAt(state, cell).some((c) => c.kind === 'kaiju'),
  );
}

function pushTask(ctx: Ctx, piece: PushPiece): void {
  const exists =
    piece.kind === 'adventurer'
      ? ctx.state.adventurers.some((a) => a.id === piece.id && isActive(a))
      : ctx.state.creatures.some((c) => c.id === piece.id);
  const from = exists ? pieceCell(ctx.state, piece) : undefined;
  if (from === undefined) return;
  const options = pushOptions(ctx.state, piece, from);
  if (options.length === 0) {
    if (piece.kind === 'adventurer') {
      eliminateAdventurer(
        ctx,
        ctx.state.adventurers.find((a) => a.id === piece.id)!,
        'kaiju',
        from,
      );
    } else {
      removeCreature(
        ctx,
        ctx.state.creatures.find((c) => c.id === piece.id)!,
        'noRoom',
      );
    }
    return;
  }
  if (options.length === 1) {
    doPush(ctx, piece, options[0]!);
    return;
  }
  ctx.state = {
    ...ctx.state,
    phase: {
      ...turnBase(ctx.resume),
      step: 'push',
      piece,
      options,
      tasks: [...ctx.tasks],
      resume: ctx.resume,
    },
  };
  ctx.stopped = true;
}

function doPush(ctx: Ctx, piece: PushPiece, to: CellKey): void {
  if (piece.kind === 'creature') {
    const creature = ctx.state.creatures.find((c) => c.id === piece.id)!;
    moveCreature(ctx, creature, to, 'push');
    ctx.tasks.unshift({ type: 'interact', creature: creature.id });
    return;
  }
  const adventurer = ctx.state.adventurers.find((a) => a.id === piece.id)!;
  const from = cellOf(ctx.state, adventurer)!;
  const raft = raftAt(ctx.state, to);
  const at =
    raft && raftRoom(ctx.state, raft.id) > 0
      ? ({ kind: 'raft', raft: raft.id } as const)
      : to in ctx.state.tiles
        ? ({ kind: 'tile', cell: to } as const)
        : ({ kind: 'sea', cell: to } as const);
  ctx.state = {
    ...ctx.state,
    adventurers: ctx.state.adventurers.map((a) => (a.id === adventurer.id ? { ...a, at } : a)),
  };
  ctx.events.push({ type: 'adventurerPushed', adventurerId: adventurer.id, from, to: at });
  ctx.tasks.unshift(...interactions(creaturesAt(ctx.state, to)));
}

/* ---------- 筏上岸／上筏 ---------- */

/** 筏停在某格：那格的泳者自動上筏；空位不夠就停下來等當前回合玩家選（ISL-M4） */
function boardStep(ctx: Ctx, raft: number): void {
  const cell = ctx.state.rafts.find((r) => r.id === raft)?.cell;
  if (cell === undefined) return;
  const swimmers = swimmersAt(ctx.state, cell);
  const room = raftRoom(ctx.state, raft);
  if (swimmers.length === 0 || room <= 0) return;
  if (swimmers.length > room) {
    ctx.state = {
      ...ctx.state,
      phase: {
        ...turnBase(ctx.resume),
        step: 'board',
        raft,
        slots: room,
        candidates: swimmers.map((a) => a.id),
        tasks: [...ctx.tasks],
        resume: ctx.resume,
      },
    };
    ctx.stopped = true;
    return;
  }
  const ids = new Set(swimmers.map((a) => a.id));
  ctx.state = {
    ...ctx.state,
    adventurers: ctx.state.adventurers.map((a) =>
      ids.has(a.id) ? { ...a, at: { kind: 'raft', raft } } : a,
    ),
  };
  for (const a of swimmers) ctx.events.push({ type: 'boarded', adventurerId: a.id, raftId: raft });
}

/** 玩家移動筏之後：泳者自動上筏，人太多就停在 `board` 步驟（階段維持 `resume` 的欄位） */
export function boardSwimmers(state: IslandState, raft: number, resume: TurnPhase): Flow {
  const ctx = makeCtx(state, [], resume);
  boardStep(ctx, raft);
  return flowOf(ctx);
}

/** 選完誰上筏之後，接著處理剩下的待辦 */
export function afterBoarding(
  state: IslandState,
  phase: Extract<TurnPhase, { step: 'board' }>,
): Flow {
  return runTasks(state, phase.tasks, phase.resume);
}

/* ---------- 板塊效果 ---------- */

function endGame(ctx: Ctx, cause: 'volcano' | 'allSettled'): void {
  ctx.state = {
    ...ctx.state,
    pendingEffect: null,
    phase: { kind: 'over', cause, result: finalResult(ctx.state) },
  };
  ctx.events.push({ type: 'gameEnded', cause });
  ctx.stopped = true;
}

/** 沒有冒險者可救時結束遊戲（由 `game.ts` 的 settle 呼叫） */
export function endGameFor(state: IslandState): IslandState {
  const ctx = makeCtx(state, [], undefined as never);
  endGame(ctx, 'allSettled');
  return ctx.state;
}

/** 筏（新放或從場上移來）停在 cell：先自動上筏，再處理同格生物的互動 */
function raftArrives(ctx: Ctx, raft: number, cell: CellKey): void {
  ctx.tasks.unshift(...interactions(creaturesAt(ctx.state, cell)));
  boardStep(ctx, raft);
}

function moveRaftToTile(ctx: Ctx, raft: IslandRaft, cell: CellKey): void {
  ctx.state = {
    ...ctx.state,
    rafts: ctx.state.rafts.map((r) => (r.id === raft.id ? { ...r, cell } : r)),
  };
  ctx.events.push({
    type: 'raftMoved',
    cause: 'tile',
    player: ctx.resume.player,
    raftId: raft.id,
    from: raft.cell,
    to: cell,
  });
  raftArrives(ctx, raft.id, cell);
}

const emptyRafts = (state: IslandState): IslandRaft[] =>
  state.rafts.filter(
    (r) => !state.adventurers.some((a) => a.at.kind === 'raft' && a.at.raft === r.id),
  );

function applyWhirlpool(ctx: Ctx, cell: CellKey): void {
  const area = new Set([cell, ...neighbors(cell).filter((n) => isWater(ctx.state, n))]);
  const rafts = ctx.state.rafts.filter((r) => area.has(r.cell));
  const people = ctx.state.adventurers.filter((a) => {
    const at = cellOf(ctx.state, a);
    return isActive(a) && at !== undefined && area.has(at);
  });
  const where = new Map(people.map((a) => [a.id, cellOf(ctx.state, a)!]));
  const creatures = ctx.state.creatures.filter((c) => area.has(c.cell));
  for (const raft of rafts) eliminateRaft(ctx, raft, 'whirlpool');
  for (const a of people) eliminateAdventurer(ctx, a, 'whirlpool', where.get(a.id)!);
  for (const c of creatures) removeCreature(ctx, c, 'whirlpool');
}

function applyVolcano(ctx: Ctx, cell: CellKey): void {
  for (const a of adventurersAt(ctx.state, cell)) eliminateAdventurer(ctx, a, 'volcano', cell);
  for (const c of creaturesAt(ctx.state, cell)) removeCreature(ctx, c, 'volcano');
  const volcanoes = [...ctx.state.volcanoes, cell];
  ctx.state = { ...ctx.state, volcanoes };
  ctx.events.push({ type: 'volcanoRevealed', cell, count: volcanoes.length });
  if (volcanoes.length >= VOLCANOES_TO_END) endGame(ctx, 'volcano');
}

function applyEffect(ctx: Ctx): void {
  const pending = ctx.state.pendingEffect!;
  const { cell, kind } = pending;
  ctx.state = { ...ctx.state, pendingEffect: null };
  ctx.events.push({ type: 'effectRevealed', kind, cell });
  switch (kind) {
    case 'shark': {
      // 基本遊戲鯊魚板塊正好 6 片，場上不會滿；滿了就保險地移編號最小的一隻（ISL-E1）
      const sharks = ctx.state.creatures.filter((c) => c.kind === 'shark');
      if (sharks.length < CREATURE_SUPPLY.shark) {
        ctx.tasks.push({ type: 'interact', creature: placeCreature(ctx, 'shark', cell).id });
      } else {
        const mover = sharks.find((c) => c.cell !== cell);
        if (mover) {
          moveCreature(ctx, mover, cell, 'tile');
          ctx.tasks.push({ type: 'interact', creature: mover.id });
        }
      }
      return;
    }
    case 'kaiju': {
      const kaiju = ctx.state.creatures.filter((c) => c.kind === 'kaiju');
      if (kaiju.length < CREATURE_SUPPLY.kaiju) {
        ctx.tasks.push({ type: 'interact', creature: placeCreature(ctx, 'kaiju', cell).id });
        return;
      }
      const candidates = kaiju.filter((c) => c.cell !== cell).map((c) => c.id);
      if (candidates.length === 1) {
        moveKaijuHere(ctx, candidates[0]!, cell);
      } else if (candidates.length > 1) {
        ctx.state = {
          ...ctx.state,
          phase: {
            ...turnBase(ctx.resume),
            step: 'pickKaiju',
            cell,
            candidates,
            resume: ctx.resume,
          },
        };
        ctx.stopped = true;
      }
      return;
    }
    case 'raft': {
      if (ctx.state.raftSupply > 0) {
        const id = ctx.state.nextIds.raft;
        ctx.state = {
          ...ctx.state,
          rafts: [...ctx.state.rafts, { id, cell }],
          raftSupply: ctx.state.raftSupply - 1,
          nextIds: { ...ctx.state.nextIds, raft: id + 1 },
        };
        ctx.events.push({
          type: 'raftPlaced',
          cause: 'tile',
          player: ctx.resume.player,
          raftId: id,
          cell,
        });
        raftArrives(ctx, id, cell);
        return;
      }
      const candidates = emptyRafts(ctx.state).map((r) => r.id);
      if (candidates.length === 1) {
        moveRaftToTile(
          ctx,
          ctx.state.rafts.find((r) => r.id === candidates[0])!,
          cell,
        );
      } else if (candidates.length > 1) {
        ctx.state = {
          ...ctx.state,
          phase: {
            ...turnBase(ctx.resume),
            step: 'pickRaft',
            cell,
            candidates,
            resume: ctx.resume,
          },
        };
        ctx.stopped = true;
      }
      return;
    }
    case 'whirlpool':
      applyWhirlpool(ctx, cell);
      return;
    case 'volcano':
      applyVolcano(ctx, cell);
      return;
  }
}

function moveKaijuHere(ctx: Ctx, creatureId: number, cell: CellKey): void {
  const creature = ctx.state.creatures.find((c) => c.id === creatureId)!;
  moveCreature(ctx, creature, cell, 'tile');
  ctx.tasks.push({ type: 'interact', creature: creatureId });
}

/* ---------- 主迴圈 ---------- */

function drain(ctx: Ctx): Flow {
  while (!ctx.stopped) {
    const task = ctx.tasks.shift();
    if (task === undefined) {
      if (ctx.state.pendingEffect) {
        applyEffect(ctx);
      } else {
        ctx.state = { ...ctx.state, phase: ctx.resume };
        ctx.stopped = true;
      }
    } else if (task.type === 'interact') {
      interact(ctx, task.creature);
    } else {
      pushTask(ctx, task.piece);
    }
  }
  return flowOf(ctx);
}

/** 從待辦開始處理，直到做完（回到 `resume`）或停下來等決定 */
export function runTasks(
  state: IslandState,
  tasks: readonly ResolveTask[],
  resume: TurnPhase,
): Flow {
  return drain(makeCtx(state, tasks, resume));
}

type StepOf<S extends TurnPhase['step']> = Extract<TurnPhase, { step: S }>;

/** 驅趕詢問的回答；回答的人必須是 ask[0] */
export function answerRepellent(
  state: IslandState,
  phase: StepOf<'repellent'>,
  player: PlayerId,
  use: boolean,
): Flow | IslandRejectReason {
  if (phase.ask[0] !== player) return 'not-your-turn';
  const creature = state.creatures.find((c) => c.id === phase.creature);
  if (!creature) return 'wrong-phase';
  const ctx = makeCtx(state, phase.tasks, phase.resume);
  if (use) {
    const hand = state.hands[player]!;
    const at = hand.indexOf('repellent');
    if (at < 0) return 'bad-pick';
    ctx.state = {
      ...state,
      hands: state.hands.map((h, p) => (p === player ? h.filter((_, i) => i !== at) : h)),
    };
    ctx.events.push({ type: 'repellentUsed', player, creatureId: creature.id });
    removeCreature(ctx, creature, 'repellent');
    return drain(ctx);
  }
  ctx.events.push({ type: 'repellentDeclined', player });
  const rest = phase.ask.slice(1);
  if (rest.length > 0) {
    ctx.state = { ...state, phase: { ...phase, ask: rest } };
    return flowOf(ctx);
  }
  applyInteraction(ctx, creature);
  return drain(ctx);
}

export function answerPush(
  state: IslandState,
  phase: StepOf<'push'>,
  to: CellKey,
): Flow | IslandRejectReason {
  if (!phase.options.includes(to)) return 'bad-push';
  const ctx = makeCtx(state, phase.tasks, phase.resume);
  doPush(ctx, phase.piece, to);
  return drain(ctx);
}

export function answerPickRaft(
  state: IslandState,
  phase: StepOf<'pickRaft'>,
  raft: number,
): Flow | IslandRejectReason {
  if (!phase.candidates.includes(raft)) return 'bad-pick';
  const ctx = makeCtx(state, [], phase.resume);
  moveRaftToTile(
    ctx,
    state.rafts.find((r) => r.id === raft)!,
    phase.cell,
  );
  return drain(ctx);
}

export function answerPickKaiju(
  state: IslandState,
  phase: StepOf<'pickKaiju'>,
  creature: number,
): Flow | IslandRejectReason {
  if (!phase.candidates.includes(creature)) return 'bad-pick';
  const ctx = makeCtx(state, [], phase.resume);
  moveKaijuHere(ctx, creature, phase.cell);
  return drain(ctx);
}
