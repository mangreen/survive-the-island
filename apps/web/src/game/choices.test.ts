import {
  SAFE_ISLES,
  applyAction,
  createGame,
  createRandom,
  hexKey,
  legalActions,
  viewFor,
  type Action,
  moveRoutes,
  type GameSettings,
  type PlayerView,
  type Route,
} from '@sti/rules';
import { PLAYER_COUNTS, escapingAction, settings } from '@sti/rules/testing';
import { describe, expect, it } from 'vitest';
import {
  NOTHING,
  boardChoices,
  cancelSelection,
  choiceOf,
  isPointlessLoop,
  nextTarget,
  tapCell,
  type Board,
  type Selection,
} from './choices';

/** 動作的實際效果：路徑只看起終點 */
const effect = (action: Action) =>
  JSON.stringify('path' in action ? { ...action, path: action.path.at(-1) } : action);

/** 走過畫面上每一條「手牌 → 棋子 → 目標」，收集按得到的動作 */
function reachable(view: PlayerView, actions: readonly Action[]): Set<string> {
  const found = new Set<string>();
  const start = boardChoices(view, actions, NOTHING);
  for (const action of start.buttons) found.add(effect(action));
  for (const tool of [null, ...start.tools]) {
    const { subjects } = boardChoices(view, actions, { ...NOTHING, tool });
    for (const subject of subjects) {
      const selection: Selection = { tool, subject: subject.key, target: null };
      for (const target of boardChoices(view, actions, selection).targets) {
        for (const { action } of boardChoices(view, actions, { ...selection, target }).pending) {
          found.add(effect(action));
        }
      }
    }
  }
  return found;
}

describe('畫面操作', () => {
  const modes: Partial<GameSettings>[] = [{}, { creatures: 'nature', sinking: 'nature' }];

  it.each(PLAYER_COUNTS)(
    '%i 人整局：每個合法動作都點得到（生物繞回原地的除外），也不會多出不合法的',
    (players) => {
      let loops = 0;
      for (const mode of modes) {
        let state = createGame({ ...settings(players), ...mode }, [players, 2, 8, 6]);
        const random = createRandom([players, 5, 5, 5]);
        while (state.phase.kind !== 'over') {
          const actions = legalActions(state);
          const view = viewFor(state, actions[0]!.player);
          const wanted = actions.filter((action) => !isPointlessLoop(view, action));
          loops += actions.length - wanted.length;
          expect(reachable(view, actions)).toEqual(new Set(wanted.map(effect)));
          const result = applyAction(state, escapingAction(state, random));
          if (!result.ok) throw new Error(result.reason);
          state = result.state;
        }
      }
      // 玩家控制生物的整局裡一定出現過繞回原地的走法，也就是上面的篩選真的被用到
      expect(loops).toBeGreaterThan(0);
    },
    120_000,
  );

  it.each([3, 5])(
    '%i 人海豚局：潛水骰、帶海豚游、選保護的每個合法動作都點得到',
    (players) => {
      const seen = new Set<string>();
      for (const mode of [{}, { creatures: 'nature' as const }]) {
        let state = createGame({ ...settings(players), ...mode, rules: { dolphins: true } }, [
          players,
          3,
          9,
          4,
        ]);
        const random = createRandom([players, 6, 1, 7]);
        while (state.phase.kind !== 'over') {
          const actions = legalActions(state);
          const view = viewFor(state, actions[0]!.player);
          expect(reachable(view, actions)).toEqual(new Set(actions.map(effect)));
          for (const action of actions) {
            if (action.type === 'diveMove') seen.add(`diveMove ${action.piece.kind}`);
            if (action.type === 'diveMove' && action.protect !== undefined) seen.add('protect');
            if (action.type === 'moveExplorer' && action.dolphin) seen.add('carry');
            if (action.type === 'diveSwitch' || action.type === 'protectSwimmers') {
              seen.add(action.type);
            }
          }
          const result = applyAction(state, escapingAction(state, random));
          if (!result.ok) throw new Error(result.reason);
          state = result.state;
        }
      }
      // 這幾種操作整局裡至少出現過，上面的檢查才算數
      expect(seen).toContain('diveMove dolphin');
      expect(seen).toContain('diveMove boat');
      expect(seen).toContain('diveMove shark');
      expect(seen).toContain('protect');
      expect(seen).toContain('carry');
    },
    120_000,
  );

  /** 放第一個人物的畫面 */
  function opening() {
    const state = createGame(settings(2), [1, 2, 3, 4]);
    return { view: viewFor(state, 0), actions: legalActions(state) };
  }

  it('點兩次同一個目標才送出', () => {
    const { view, actions } = opening();
    const choice = choiceOf(view, actions[0]!)!;
    let selection: Selection = { tool: null, subject: choice.subject.key, target: null };
    const board = (): Board => boardChoices(view, actions, selection);

    const first = tapCell(board(), selection, choice.target);
    expect(first.kind).toBe('select');
    if (first.kind !== 'select') return;
    selection = first.selection;
    expect(board().pending).toHaveLength(1);
    expect(tapCell(board(), selection, choice.target)).toEqual({
      kind: 'submit',
      move: board().pending[0],
    });
  });

  it('點不是目標的地方只取消選擇，不送出', () => {
    const { view, actions } = opening();
    const choice = choiceOf(view, actions[0]!)!;
    const selection: Selection = { tool: null, subject: choice.subject.key, target: choice.target };
    const result = tapCell(boardChoices(view, actions, selection), selection, '999,999');
    expect(result).toEqual({ kind: 'select', selection: NOTHING });
  });

  it('同一格有好幾個能選的棋子時跳出選單', () => {
    const subject = (id: number) => ({ key: `explorer:${id}`, kind: 'explorer', id, cell: '1,1' });
    const board = {
      selected: null,
      subjects: [subject(1), subject(2)],
      targets: [],
    } as unknown as Board;
    expect(tapCell(board, NOTHING, '1,1')).toMatchObject({ kind: 'ask' });
  });

  it('上安全島的目標是出發格旁邊的那座島', () => {
    for (const [isle, pair] of SAFE_ISLES.entries()) {
      const cell = hexKey(pair[0]);
      const view = {
        explorers: [{ id: 0, owner: 0, color: 0, at: { kind: 'sea', cell } }],
        boats: [],
      } as unknown as PlayerView;
      const choice = choiceOf(view, {
        type: 'moveExplorer',
        player: 0,
        explorer: 0,
        to: { kind: 'safe' },
      });
      expect(choice?.target).toBe(`isle:${isle}`);
    }
  });

  /** 路線的目的地：最後一步（上岸時再加哪座島） */
  const destination = (route: Route) => `${effect(route.steps.at(-1)!)} ${route.isle}`;

  it.each(PLAYER_COUNTS)(
    '%i 人整局：每個走得到的目的地都點得到，送出的是整條路線、步數相符',
    (players) => {
      let state = createGame(settings(players), [players, 4, 2, 4]);
      const random = createRandom([players, 7, 7, 7]);
      while (state.phase.kind !== 'over') {
        const actions = legalActions(state);
        const view = viewFor(state, actions[0]!.player);
        const routes = moveRoutes(state);
        if (routes.length > 0) {
          const found = new Map<string, number>();
          const start = boardChoices(view, actions, NOTHING, routes);
          expect(start.buttons).toEqual(boardChoices(view, actions, NOTHING).buttons);
          for (const subject of start.subjects) {
            const selection: Selection = { tool: null, subject: subject.key, target: null };
            const { targets, costs } = boardChoices(view, actions, selection, routes);
            const byDistance = targets.map((target) => costs.get(target)!);
            expect(byDistance).toEqual([...byDistance].sort((a, b) => a - b));
            for (const target of targets) {
              const { pending } = boardChoices(view, actions, { ...selection, target }, routes);
              expect(costs.get(target)).toBe(Math.min(...pending.map((m) => m.steps.length)));
              for (const move of pending) {
                const route = routes.find(
                  (r) => JSON.stringify(r.steps) === JSON.stringify(move.steps),
                )!;
                expect(move.action).toBe(move.steps.at(-1));
                found.set(destination(route), move.steps.length);
              }
            }
          }
          expect(found).toEqual(new Map(routes.map((r) => [destination(r), r.steps.length])));
        }
        const result = applyAction(state, escapingAction(state, random));
        if (!result.ok) throw new Error(result.reason);
        state = result.state;
      }
    },
    120_000,
  );

  describe('取消選擇', () => {
    const board = (count: number) =>
      ({
        subjects: Array.from({ length: count }, (_, id) => ({ key: `explorer:${id}` })),
      }) as unknown as Board;
    const picked = (tool: Selection['tool']): Selection => ({ tool, subject: '0', target: null });

    it('同一張牌有好幾個棋子可選：回到選棋子，牌還拿著', () => {
      expect(cancelSelection(board(2), picked('dolphin'))).toEqual({ ...NOTHING, tool: 'dolphin' });
    });

    it('只有一個棋子可選時它會自動選好：連牌一起放下，才不會按了沒反應（回歸）', () => {
      expect(cancelSelection(board(1), picked('dolphin'))).toEqual(NOTHING);
      expect(cancelSelection(board(1), picked('boatMove'))).toEqual(NOTHING);
    });

    it('沒拿牌又只有一個棋子：沒有可以退的，不顯示取消', () => {
      expect(cancelSelection(board(1), picked(null))).toBeNull();
    });
  });

  it('「下一個目標」依序繞一圈', () => {
    const { view, actions } = opening();
    const key = choiceOf(view, actions[0]!)!.subject.key;
    let selection: Selection = { tool: null, subject: key, target: null };
    const board = boardChoices(view, actions, selection);
    const seen = board.targets.map(() => {
      selection = nextTarget(board, selection, 1);
      return selection.target;
    });
    expect(seen).toEqual([...board.targets]);
    expect(nextTarget(board, selection, 1).target).toBe(board.targets[0]);
    expect(nextTarget(board, { ...selection, target: null }, -1).target).toBe(board.targets.at(-1));
  });
});
