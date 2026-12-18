/**
 * 一次走到底：把單步移動串起來，列出這回合每個棋子到得了哪裡、各要花幾步。
 * 這裡沒有新規則，每一步都用引擎套用過；送出時仍是原本的單步動作。
 */
import { boatMoves, explorerMoves, moveBoat, moveExplorer } from './movement';
import type { Action, ActionResult, GameState, TurnPhase } from './types';

type Step = Extract<Action, { type: 'moveExplorer' | 'moveBoat' }>;

export interface Route {
  /** 依序送出的單步動作，長度就是要花的步數 */
  readonly steps: readonly Step[];
  /** 最後一步是上岸時，上的是哪一座安全島 */
  readonly isle?: number;
}

type Mover = { readonly kind: 'explorer' | 'boat'; readonly id: number };

const movesOf = (state: GameState, phase: TurnPhase, { kind, id }: Mover): Step[] =>
  kind === 'explorer' ? explorerMoves(state, phase, id) : boatMoves(state, phase, id);

const apply = (state: GameState, phase: TurnPhase, step: Step): ActionResult =>
  step.type === 'moveExplorer' ? moveExplorer(state, phase, step) : moveBoat(state, phase, step);

/** 棋子原本的位置，寫法要和 destinationKey 一樣，才不會列出繞一圈回原地的路 */
function startKey(state: GameState, { kind, id }: Mover): string {
  if (kind === 'boat') return `cell:${state.boats.find((boat) => boat.id === id)!.cell}`;
  const { at } = state.explorers[id]!;
  if (at.kind === 'tile' || at.kind === 'sea') return `${at.kind}:${at.cell}`;
  return at.kind === 'boat' ? `boat:${at.boat}` : at.kind;
}

/** 用目的地分辨路線；不能看結果的位置，被生物吃掉的不同目的地結果都一樣 */
function destinationKey(step: Step, isle: number | undefined): string {
  if (step.type === 'moveBoat') return `cell:${step.cell}`;
  const { to } = step;
  if (to.kind === 'safe') return `safe:${isle}`;
  // 帶著海豚走和把海豚留下，結果不同，要分開列
  const carry = step.dolphin ? '+dolphin' : '';
  return to.kind === 'boat' ? `boat:${to.boat}` : `${to.kind}:${to.cell}${carry}`;
}

/** 單一棋子的廣度優先搜尋，所以每個目的地先找到的就是步數最少的走法 */
function routesOf(start: GameState, turn: TurnPhase, mover: Mover): Route[] {
  const routes: Route[] = [];
  const seen = new Set([startKey(start, mover)]);
  let frontier = [{ state: start, phase: turn, steps: [] as readonly Step[] }];
  while (frontier.length > 0) {
    const next: typeof frontier = [];
    for (const node of frontier) {
      for (const step of movesOf(node.state, node.phase, mover)) {
        const result = apply(node.state, node.phase, step);
        if (!result.ok) continue;
        const rescued = result.events.find((event) => event.type === 'explorerRescued');
        const key = destinationKey(step, rescued?.isle);
        if (seen.has(key)) continue;
        seen.add(key);
        const steps = [...node.steps, step];
        routes.push(rescued ? { steps, isle: rescued.isle } : { steps });
        // 只能穿過「除了移動沒有別的事」的地方：遇襲、上岸、步數用完都只能是終點
        const phase = result.state.phase;
        const plain = result.events.filter((event) => event.type !== 'dolphinMoved');
        if (plain.length === 1 && phase.kind === 'turn' && phase.step === 'move') {
          next.push({ state: result.state, phase, steps });
        }
      }
    }
    frontier = next;
  }
  return routes;
}

/** 移動步驟裡所有走得到的目的地；其他時候是空的 */
export function moveRoutes(state: GameState): Route[] {
  const { phase } = state;
  if (phase.kind !== 'turn' || phase.step !== 'move') return [];
  const movers: Mover[] = [
    ...state.explorers.map(({ id }): Mover => ({ kind: 'explorer', id })),
    ...state.boats.map(({ id }): Mover => ({ kind: 'boat', id })),
  ];
  return movers.flatMap((mover) => routesOf(state, phase, mover));
}
