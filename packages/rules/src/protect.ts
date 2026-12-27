/** 海豚（挑戰 #6）：同一格同時落水的泳者比空閒海豚多時，由當前回合玩家選誰受保護（ADR-0011 D6）。 */
import { afterAttack, defenders } from './creatures';
import { exposedSwimmersAt, idleDolphinsAt } from './dolphins';
import { createEffects } from './effects';
import type {
  Action,
  ActionResult,
  GameEvent,
  GameState,
  PendingProtect,
  Phase,
  PlayerId,
  TurnPhase,
} from './types';

type ProtectPhase = Extract<TurnPhase, { step: 'protect' }>;
type ProtectSwimmers = Extract<Action, { type: 'protectSwimmers' }>;

/** 這一格現在能選誰受保護：空閒海豚幾隻、沒受保護的泳者有哪些 */
export const protectOptions = (state: GameState, cell: string) => ({
  slots: idleDolphinsAt(state, cell).length,
  candidates: exposedSwimmersAt(state, cell),
});

/** 動作做完、還欠一個選擇時，把原本接下來的階段（resume）收起來，先問選擇 */
export function protectPhase(
  state: GameState,
  resume: TurnPhase,
  { cell, shark }: PendingProtect,
  /** 選擇的人：原本這一回合的玩家（resume 可能已經是下一位的階段） */
  player: PlayerId,
): ProtectPhase {
  const { slots, candidates } = protectOptions(state, cell);
  const { movesLeft, spent } = resume;
  return {
    kind: 'turn',
    player,
    step: 'protect',
    cell,
    slots,
    candidates,
    shark,
    resume,
    movesLeft,
    spent,
  };
}

/** 選好了：保護他們，這格的海蛇和鯊魚再咬沒保護到的，然後回到原本的階段 */
export function resolveProtect(
  state: GameState,
  resume: TurnPhase,
  { cell, shark }: PendingProtect,
  chosen: readonly number[],
): ActionResult {
  const effects = createEffects(state, resume.spent);
  for (const id of chosen) effects.protect(id, cell, 'player');
  effects.bite(cell, !shark);
  if (resume.step === 'defend') {
    // 受保護的人不再是目標：重新問一次能防禦的人；沒人要問就照原本的流程接下去
    const ask = defenders(effects.state(), resume.player, resume.die, resume.cell);
    if (ask.length === 0) return afterAttack(effects, resume, resume.cell, resume.resume);
    return {
      ok: true,
      state: { ...effects.state(), phase: { ...resume, ask } },
      events: effects.events,
    };
  }
  return {
    ok: true,
    state: { ...effects.state(), phase: resume as Phase },
    events: effects.events,
  };
}

export function protectSwimmers(
  state: GameState,
  phase: ProtectPhase,
  { explorers }: ProtectSwimmers,
): ActionResult {
  const valid =
    explorers.length === phase.slots &&
    new Set(explorers).size === explorers.length &&
    explorers.every((id) => phase.candidates.includes(id));
  if (!valid) return { ok: false, reason: 'bad-protection' };
  return resolveProtect(state, phase.resume, { cell: phase.cell, shark: phase.shark }, explorers);
}

const combinations = (items: readonly number[], size: number): number[][] =>
  size === 0
    ? [[]]
    : items.flatMap((item, i) =>
        combinations(items.slice(i + 1), size - 1).map((rest) => [item, ...rest]),
      );

export function protectActions(_state: GameState, phase: ProtectPhase): Action[] {
  return combinations(phase.candidates, phase.slots).map((explorers): Action => ({
    type: 'protectSwimmers',
    player: phase.player,
    explorers,
  }));
}

/** 把這一步產生的事件和選擇之後的事件接起來 */
export const joined = (before: readonly GameEvent[], after: ActionResult): ActionResult =>
  after.ok ? { ...after, events: [...before, ...after.events] } : after;
