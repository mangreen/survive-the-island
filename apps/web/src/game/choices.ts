/**
 * 把引擎列出的合法動作整理成畫面上的操作：選手牌 → 選棋子 → 選目標 → 確認。
 * 這裡不重寫任何規則，能做什麼完全以合法動作清單為準。
 */
import {
  DIVE_CREATURE,
  isleOf,
  type Action,
  type CellKey,
  type Creature,
  type DiveKind,
  type HandKind,
  type PlayerView,
  type Route,
} from '@sti/rules';
import { islePlace } from '../scene/marks';

export type Tool = Extract<HandKind, 'dolphin' | 'boatMove' | DiveKind>;

export type Subject = { readonly key: string; readonly cell: CellKey | null } & (
  | { readonly kind: 'value'; readonly color: number; readonly value: number }
  | { readonly kind: 'explorer'; readonly id: number }
  | { readonly kind: 'boat'; readonly id: number }
  | { readonly kind: 'creature'; readonly creature: Creature; readonly id: number }
  | { readonly kind: 'dolphin'; readonly id: number }
  | { readonly kind: 'squid'; readonly id: number }
  /** 不用選棋子、直接點格子的步驟（放船、沉地形） */
  | { readonly kind: 'cell' }
);

/** 棋盤格，或代表某座安全島的「isle:編號」 */
export type Target = CellKey;

/** 一次移動：steps 依序送出；action 是最後一步，決定走到哪裡、用什麼方式 */
export interface Move {
  readonly action: Action;
  readonly steps: readonly Action[];
}

export interface Choice extends Move {
  readonly tool: Tool | null;
  readonly subject: Subject;
  readonly target: Target;
}

export interface Selection {
  readonly tool: Tool | null;
  readonly subject: string | null;
  readonly target: Target | null;
}

export const NOTHING: Selection = { tool: null, subject: null, target: null };

/**
 * 「取消選擇」按下去要回到哪個選擇；回傳 null 表示取消沒有東西可退，按鈕就不該出現。
 * 同一張牌下只有一個棋子可選時，棋子會自動選好，退一步只清棋子會馬上又被選回來，
 * 所以改成連牌一起放下，回到挑牌。
 */
export function cancelSelection(board: Board, selection: Selection): Selection | null {
  if (board.subjects.length > 1) return { ...NOTHING, tool: selection.tool };
  return selection.tool === null ? null : NOTHING;
}

const CELL_SUBJECT: Subject = { key: 'cell', kind: 'cell', cell: null };

/**
 * 需要指到棋子或格子的動作拆成「用哪張牌、選誰、到哪裡」；其他動作回傳 null，直接當按鈕。
 * 走好幾步才上岸時，出發格看不出上哪座島，要由路線給 isle。
 */
export function choiceOf(view: PlayerView, action: Action, isle?: number): Choice | null {
  const explorerSubject = (id: number): Subject => {
    const { at } = view.explorers.find((e) => e.id === id)!;
    const cell =
      at.kind === 'tile' || at.kind === 'sea'
        ? at.cell
        : at.kind === 'boat'
          ? view.boats.find((b) => b.id === at.boat)!.cell
          : null;
    return { key: `explorer:${id}`, kind: 'explorer', id, cell };
  };
  const boatSubject = (id: number): Subject => ({
    key: `boat:${id}`,
    kind: 'boat',
    id,
    cell: view.boats.find((b) => b.id === id)!.cell,
  });
  const creatureSubject = (creature: Creature, id: number): Subject => ({
    key: `creature:${creature}:${id}`,
    kind: 'creature',
    creature,
    id,
    cell: view[`${creature}s`].find((p) => p.id === id)!.cell,
  });
  const squidSubject = (id: number): Subject => ({
    key: `squid:${id}`,
    kind: 'squid',
    id,
    cell: (view.squids ?? []).find((p) => p.id === id)!.cell,
  });
  const dolphinSubject = (id: number): Subject => ({
    key: `dolphin:${id}`,
    kind: 'dolphin',
    id,
    cell: view.dolphins.find((d) => d.id === id)!.cell,
  });
  const make = (subject: Subject, target: Target, tool: Tool | null = null): Choice => ({
    action,
    steps: [action],
    tool,
    subject,
    target,
  });

  switch (action.type) {
    case 'placeExplorer': {
      const { color, value } = action;
      const key = `value:${color}:${value}`;
      return make({ key, kind: 'value', color, value, cell: null }, action.cell);
    }
    case 'placeBoat':
    case 'placeSquid':
    case 'sinkTile':
      return make(CELL_SUBJECT, action.cell);
    case 'moveExplorer': {
      const { to } = action;
      const subject = explorerSubject(action.explorer);
      const target =
        to.kind === 'safe'
          ? islePlace(isle ?? isleOf(subject.cell!)!)
          : to.kind === 'boat'
            ? view.boats.find((b) => b.id === to.boat)!.cell
            : to.cell;
      return make(subject, target);
    }
    case 'moveBoat':
      return make(boatSubject(action.boat), action.cell);
    case 'driftBoat':
      return make(boatSubject(action.boat), (view.phase as { cell: CellKey }).cell);
    case 'moveCreature': {
      const die = (view.phase as { die: Creature }).die;
      if (action.squid) {
        // 原地不動：不把所在格當目的地，改成獨立的按鈕（見 labels.buttonLabel）
        if (action.path.length === 0) return null;
        const subject = squidSubject(action.creature);
        return make(subject, action.path.at(-1)!);
      }
      return make(creatureSubject(die, action.creature), action.path.at(-1)!);
    }
    case 'diveMove': {
      const { piece } = action;
      // 烏賊原地攻擊：不把所在格當目的地，改成獨立的按鈕（見 labels.buttonLabel）
      if (piece.kind === 'squid' && action.path.length === 0) return null;
      const subject =
        piece.kind === 'boat'
          ? boatSubject(piece.id)
          : piece.kind === 'dolphin'
            ? dolphinSubject(piece.id)
            : piece.kind === 'squid'
              ? squidSubject(piece.id)
              : creatureSubject(piece.kind, piece.id);
      return make(subject, action.path.at(-1) ?? subject.cell!);
    }
    case 'squidEat': {
      // 烏賊吃哪個人物：點那個人物（同格好幾個會跳出選單），再確認
      const subject = explorerSubject(action.explorer);
      return make(subject, subject.cell!);
    }
    case 'playDolphin':
      return make(explorerSubject(action.explorer), action.path.at(-1)!, 'dolphin');
    case 'playBoatMove':
      return make(boatSubject(action.boat), action.path.at(-1)!, 'boatMove');
    case 'playDive':
      // 鯨魚潛行也能移烏賊（烏賊取代鯨魚時鯨魚不存在）：棋子是烏賊
      return make(
        action.squid
          ? squidSubject(action.creature)
          : creatureSubject(DIVE_CREATURE[action.tile], action.creature),
        action.cell,
        action.tile,
      );
    default:
      return null;
  }
}

/**
 * 專屬某個棋子的按鈕（海豚改保護、烏賊原地攻擊）屬於哪個棋子；其他按鈕回傳 null。
 * 這種按鈕只在選到那個棋子時出現，免得選烏賊卻看到海豚的選項。
 */
export function buttonOwner(action: Action): string | null {
  switch (action.type) {
    case 'diveSwitch':
      return `dolphin:${action.dolphin}`;
    case 'moveCreature':
      return action.squid && action.path.length === 0 ? `squid:${action.creature}` : null;
    case 'diveMove':
      return action.piece.kind === 'squid' && action.path.length === 0
        ? `squid:${action.piece.id}`
        : null;
    default:
      return null;
  }
}

export interface Board {
  /** 能打出的手牌 */
  readonly tools: readonly Tool[];
  /** 目前手牌選擇下，可以選的棋子 */
  readonly subjects: readonly Subject[];
  readonly selected: Subject | null;
  /** 選中棋子可以去的地方；移動步驟由近到遠 */
  readonly targets: readonly Target[];
  /** 移動步驟裡走到各目標最少要花幾步；其他時候是空的 */
  readonly costs: ReadonlyMap<Target, number>;
  /** 按下確認會送出的移動；同一個目標可能有兩種做法（下水或上船） */
  readonly pending: readonly Move[];
  /** 不用指棋子的動作 */
  readonly buttons: readonly Action[];
}

/** 花步數的移動；其他動作的步數對玩家沒有意義 */
const walking = ({ action }: Choice): boolean =>
  action.type === 'moveExplorer' || action.type === 'moveBoat';

/** 同樣起終點的路徑效果相同（Q11），只留步數最少、路徑最短的一條 */
function distinct(choices: readonly Choice[]): Choice[] {
  const kept = new Map<string, Choice>();
  const length = ({ action, steps }: Choice) =>
    'path' in action ? action.path.length : steps.length;
  for (const choice of choices) {
    const { action } = choice;
    const kind = 'to' in action ? action.to.kind : '';
    // 帶不帶海豚、保護誰，結果不同，不能當成同一個做法
    const extra =
      action.type === 'moveExplorer'
        ? action.dolphin === true
        : action.type === 'diveMove'
          ? (action.protect ?? '')
          : '';
    const key = `${choice.tool} ${choice.subject.key} ${choice.target} ${kind} ${extra}`;
    const old = kept.get(key);
    if (!old || length(choice) < length(old)) kept.set(key, choice);
  }
  return [...kept.values()];
}

/** routes 是房間算出的多步走法；有給的話，移動以它為準 */
export function boardChoices(
  view: PlayerView,
  actions: readonly Action[],
  selection: Selection,
  routes: readonly Route[] = [],
): Board {
  const buttons: Action[] = [];
  const parsed: Choice[] = [];
  for (const action of actions) {
    if (routes.length > 0 && (action.type === 'moveExplorer' || action.type === 'moveBoat')) {
      continue;
    }
    const choice = choiceOf(view, action);
    if (choice) parsed.push(choice);
    else buttons.push(action);
  }
  for (const { steps, isle } of routes) {
    parsed.push({ ...choiceOf(view, steps.at(-1)!, isle)!, steps });
  }
  const tools = [...new Set(parsed.flatMap((c) => (c.tool ? [c.tool] : [])))];
  const tool = selection.tool && tools.includes(selection.tool) ? selection.tool : null;
  const usable = distinct(parsed.filter((c) => c.tool === tool));
  const subjects = [...new Map(usable.map((c) => [c.subject.key, c.subject])).values()];
  const selected =
    subjects.find((s) => s.key === selection.subject) ??
    (subjects.length === 1 ? subjects[0]! : null);
  const mine = usable.filter((c) => c.subject.key === selected?.key);
  const costs = new Map<Target, number>();
  for (const { target, steps } of mine.filter(walking)) {
    costs.set(target, Math.min(steps.length, costs.get(target) ?? steps.length));
  }
  const targets = [...new Set(mine.map((c) => c.target))].sort(
    (a, b) => (costs.get(a) ?? 0) - (costs.get(b) ?? 0),
  );
  const pending = mine
    .filter((c) => c.target === selection.target)
    .map(({ action, steps }): Move => ({ action, steps }));
  // 專屬某個棋子的按鈕：那個棋子可以選、而現在沒選它時先收起來（沒得選時照常顯示，避免唯一的動作消失）
  const shown = buttons.filter((action) => {
    const owner = buttonOwner(action);
    return owner === null || selected?.key === owner || !subjects.some((s) => s.key === owner);
  });
  return { tools, subjects, selected, targets, costs, pending, buttons: shown };
}

/**
 * 烏賊吃人：選到人物就直接問要不要吃（紅框確認），不先停在黃框。
 * 其他動作原樣回傳。
 */
export function settleSelection(
  view: PlayerView,
  actions: readonly Action[],
  next: Selection,
  routes: readonly Route[] = [],
): Selection {
  if (next.subject === null || next.target !== null) return next;
  if (!actions.some((a) => a.type === 'squidEat')) return next;
  const { targets } = boardChoices(view, actions, next, routes);
  return targets.length === 1 ? { ...next, target: targets[0]! } : next;
}

export type TapResult =
  | { readonly kind: 'select'; readonly selection: Selection }
  | { readonly kind: 'submit'; readonly move: Move }
  /** 這格有好幾個能選的東西，跳出放大選單 */
  | { readonly kind: 'ask'; readonly subjects: readonly Subject[] };

/** 點了棋盤上的一格。目標優先於棋子；同一個目標點第二次等於確認 */
export function tapCell(board: Board, selection: Selection, cell: CellKey): TapResult {
  const { selected } = board;
  if (selected && board.targets.includes(cell)) {
    if (selection.target === cell && board.pending.length === 1) {
      return { kind: 'submit', move: board.pending[0]! };
    }
    return { kind: 'select', selection: { ...selection, subject: selected.key, target: cell } };
  }
  const here = board.subjects.filter((s) => s.cell === cell);
  if (here.length > 1) return { kind: 'ask', subjects: here };
  return {
    kind: 'select',
    selection: { tool: selection.tool, subject: here[0]?.key ?? null, target: null },
  };
}

/** 鍵盤和小螢幕用：依序切換目標 */
export function nextTarget(board: Board, selection: Selection, step: 1 | -1): Selection {
  const { targets, selected } = board;
  if (!selected || targets.length === 0) return selection;
  const at = selection.target === null ? -1 : targets.indexOf(selection.target);
  const from = at < 0 && step < 0 ? 0 : at;
  const target = targets[(from + step + targets.length) % targets.length]!;
  return { tool: selection.tool, subject: selected.key, target };
}
