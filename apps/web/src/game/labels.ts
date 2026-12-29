/** 操作面板上每個選項的文字。 */
import type { Action, HandKind, PlayerView } from '@sti/rules';
import { t } from '../i18n';
import type { Subject } from './choices';
import { dieName, squidModeOf, whaleFaceName, type NameOf } from './describe';

/** 人物現在在哪裡（地形、船上、海中） */
export function explorerPlace(view: PlayerView, id: number): string {
  const { at } = view.explorers.find((e) => e.id === id)!;
  const places = t.game.places;
  if (at.kind === 'tile') return places[view.tiles.find((tile) => tile.cell === at.cell)!.terrain];
  return at.kind === 'boat' ? places.boat : places.sea;
}

/** 這幾個棋子裡的人物是不是都在同一種地方；是的話小選單裡不用重複寫 */
export function samePlace(view: PlayerView, subjects: readonly Subject[]): boolean {
  const places = subjects.flatMap((s) =>
    s.kind === 'explorer' ? [explorerPlace(view, s.id)] : [],
  );
  return new Set(places).size <= 1;
}

/**
 * 棋子的編號（從 1 開始）；清單上的名字和棋盤上的編號牌都用它。
 * 人物用固定編號（放上場的順序，離場不重排），其他同類棋子依清單順序。
 */
export function subjectNumber(view: PlayerView, all: readonly Subject[], subject: Subject): number {
  if (subject.kind === 'explorer') {
    const id = subject.id;
    const found = view.explorers.find((e) => e.id === id);
    if (found) return found.number;
  }
  return all.filter((s) => s.kind === subject.kind).findIndex((s) => s.key === subject.key) + 1;
}

/** 棋子在清單裡的名字；同類的依清單順序編號。brief 時人物不寫所在地 */
export function subjectLabel(
  view: PlayerView,
  subject: Subject,
  all: readonly Subject[],
  brief = false,
): string {
  const text = t.game.subjects;
  const number = subjectNumber(view, all, subject);
  switch (subject.kind) {
    case 'value': {
      const supply = view.unplaced.find((entry) => entry.color === subject.color);
      const left = supply?.values.filter((value) => value === subject.value).length ?? 0;
      return text.value(subject.value, left);
    }
    case 'explorer':
      return brief
        ? text.explorerBrief(number)
        : text.explorer(number, explorerPlace(view, subject.id));
    case 'boat': {
      const crew = view.explorers.filter((e) => e.at.kind === 'boat' && e.at.boat === subject.id);
      return text.boat(number, crew.length);
    }
    case 'creature':
      return text.creature(t.game.creatures[subject.creature], number);
    case 'dolphin':
      return text.dolphin(number);
    case 'squid':
      return text.squid(number);
    case 'cell':
      return '';
  }
}

/** 保護對象在選項裡的名字：玩家名字，同一位玩家有好幾位泳者時加上他的固定編號 */
function swimmerName(view: PlayerView, id: number, name: NameOf, among: readonly number[]): string {
  const { owner, number } = view.explorers.find((e) => e.id === id)!;
  const same = among.filter((other) => view.explorers.find((e) => e.id === other)!.owner === owner);
  return same.length > 1
    ? `${name(owner)}（${t.game.subjects.explorerBrief(number)}）`
    : name(owner);
}

/** steps 是要花的移動步數；不花步數的動作給 null */
export function confirmLabel(
  action: Action,
  steps: number | null = null,
  context?: { view: PlayerView; name: NameOf; others: readonly Action[] },
): string {
  if (action.type === 'diveMove' && action.protect !== undefined && context) {
    const among = context.others.flatMap((a) =>
      a.type === 'diveMove' && a.protect !== undefined ? [a.protect] : [],
    );
    const who = swimmerName(context.view, action.protect, context.name, [...new Set(among)]);
    return action.piece.kind === 'dolphin'
      ? withSteps(t.game.confirm.dolphinProtect(who), null)
      : t.game.confirm.protect(who);
  }
  if (action.type === 'diveMove' && action.piece.kind === 'dolphin' && context) {
    // 移動有保護人的海豚：只有海豚動，人留在原地
    const { id } = action.piece;
    if (context.view.dolphins.find((d) => d.id === id)?.protects !== undefined) {
      return t.game.confirm.dolphinOnly;
    }
  }
  if (action.type === 'moveExplorer' && action.to.kind === 'sea' && action.dolphin === true) {
    return withSteps(t.game.confirm.withDolphin, steps);
  }
  if (action.type === 'moveExplorer' && action.to.kind === 'sea' && context) {
    // 受保護的人也可以自己游走、把海豚留下：兩種做法的字要分得出來
    const { to } = action;
    const alsoCarry = context.others.some(
      (other) =>
        other.type === 'moveExplorer' &&
        other.dolphin === true &&
        other.explorer === action.explorer &&
        other.to.kind === 'sea' &&
        other.to.cell === to.cell,
    );
    if (alsoCarry) return withSteps(t.game.confirm.leaveDolphin, steps);
    // 人在船上、跳進同一格的海裡：花一步下海，不是游到別處
    const { view } = context;
    const from = view.explorers.find((e) => e.id === action.explorer)?.at;
    const boat = from?.kind === 'boat' ? view.boats.find((b) => b.id === from.boat) : undefined;
    if (boat && boat.cell === action.to.cell) return withSteps(t.game.confirm.enterSea, steps);
  }
  return withSteps(confirmVerb(action), steps);
}

function withSteps(label: string, steps: number | null): string {
  return steps === null ? label : t.game.confirmSteps(label, steps);
}

function confirmVerb(action: Action): string {
  const text = t.game.confirm;
  switch (action.type) {
    case 'moveExplorer':
      if (action.to.kind === 'safe') return text.rescue;
      return action.to.kind === 'boat'
        ? text.board
        : action.to.kind === 'sea'
          ? text.swim
          : text.walk;
    case 'playDolphin':
      return text.swim;
    case 'moveBoat':
    case 'driftBoat':
    case 'playBoatMove':
      return text.sail;
    case 'diveMove':
      return action.piece.kind === 'boat'
        ? text.sail
        : action.piece.kind === 'dolphin'
          ? text.swim
          : text.creature;
    case 'sinkTile':
      return text.sink;
    case 'squidEat':
      return text.eat;
    case 'moveCreature':
    case 'playDive':
      return text.creature;
    case 'placeExplorer':
      return text.placeExplorer;
    case 'placeBoat':
      return text.placeBoat;
    case 'placeSquid':
      return text.placeSquid;
    default:
      return text.place;
  }
}

/** 點了一格後跳出的選單標題：放置時直接說放什麼，其他時候問「要做什麼」 */
export function cellMenuTitle(actions: readonly Action[]): string {
  const text = t.game;
  const first = actions[0];
  if (
    first &&
    (first.type === 'placeExplorer' || first.type === 'placeBoat' || first.type === 'placeSquid') &&
    actions.every((a) => a.type === first.type)
  ) {
    return text.menuTitlePlace[first.type];
  }
  return text.menuTitle;
}

/** 這張手牌現在能不能打；不能的話說明原因 */
export function cardStatus(view: PlayerView, card: HandKind, usable: boolean): string {
  const text = t.game.cardStatus;
  if (usable) return text.usable;
  if (card === 'whaleDefense') {
    const mode = squidModeOf(view.settings);
    return mode === 'off' ? text.whaleDefense : t.game.squidCardStatus[mode];
  }
  if (card === 'sharkDefense') return text[card];
  const { phase } = view;
  const myPlay = phase.kind === 'turn' && phase.step === 'play' && phase.player === view.you;
  if (!myPlay) return text.notNow;
  if (card === 'dolphin') return text.noSwimmer;
  if (card === 'boatMove') return text.noBoat;
  return text.noDive;
}

export function buttonLabel(
  view: PlayerView,
  action: Action,
  name: NameOf,
  { canDefend, canPlay }: { canDefend: boolean; canPlay: boolean },
): string {
  if (action.type === 'chooseBoarders') {
    const owners = action.explorers.map((id) =>
      name(view.explorers.find((e) => e.id === id)!.owner),
    );
    return t.game.boarders(owners.join('、'));
  }
  if (action.type === 'protectSwimmers') {
    const owners = action.explorers.map((id) => swimmerName(view, id, name, action.explorers));
    return t.game.protecting(owners.join('、'));
  }
  if (action.type === 'diveSwitch') {
    const n = view.dolphins.findIndex((d) => d.id === action.dolphin) + 1;
    const among = actionsSwimmers(view, action);
    return t.game.switchProtect(n, swimmerName(view, action.swimmer, name, among));
  }
  const stayer =
    action.type === 'moveCreature' && action.squid && action.path.length === 0
      ? action.creature
      : action.type === 'diveMove' && action.piece.kind === 'squid' && action.path.length === 0
        ? action.piece.id
        : null;
  if (stayer !== null) {
    const squids = view.squids ?? [];
    const n = squids.findIndex((squid) => squid.id === stayer) + 1;
    return t.game.squidStay(squids.length > 1 ? n : null);
  }
  if (action.type === 'endMove' && view.phase.kind === 'turn' && view.phase.step === 'mini')
    return t.game.buttons.skipMini;
  if (action.type === 'declineDefense' && !canDefend) return t.game.buttons.noTile;
  if (action.type === 'skipPlay' && !canPlay) return t.game.buttons.carryOn;
  return t.game.buttons[action.type as keyof typeof t.game.buttons];
}

export function promptText(view: PlayerView, actions: readonly Action[]): string {
  const text = t.game.prompts;
  const { phase } = view;
  if (phase.kind === 'over') return '';
  if (phase.kind === 'placeExplorers') {
    const total = view.unplaced.reduce((sum, entry) => sum + entry.values.length, 0);
    return text.placeExplorers(total);
  }
  if (phase.kind === 'placeBoats') return text.placeBoats;
  const has = (type: Action['type']) => actions.some((a) => a.type === type);
  switch (phase.step) {
    case 'creature':
      return has('creatureRandom') ? text.creatureNature : text.creature(dieName(view, phase.die));
    case 'defend':
      if (phase.squid === true && phase.victim !== undefined) {
        return (has('defend') ? text.defendVictim : text.defendVictimNoTile)(
          dieName(view, phase.die, true),
        );
      }
      return (has('defend') ? text.defend : text.defendNoTile)(
        dieName(view, phase.die, phase.squid === true),
      );
    case 'sink':
      return has('sinkRandom') ? text.sinkNature : text.sink;
    case 'play':
      return actions.length > 1 ? text.play : text.playNothing;
    case 'protect':
      return text.protect(phase.slots);
    case 'dive':
      return text.dive(
        phase.face === 'whale'
          ? whaleFaceName(squidModeOf(view.settings))
          : t.game.log.diveFaces[phase.face],
        text.diveReaches[phase.reach],
      );
    default:
      return text[phase.step];
  }
}

/** 這隻海豚同格可以改保護的所有泳者（用來分辨同一位玩家的好幾位泳者） */
function actionsSwimmers(
  view: PlayerView,
  action: Extract<Action, { type: 'diveSwitch' }>,
): number[] {
  const cell = view.dolphins.find((d) => d.id === action.dolphin)!.cell;
  return view.explorers.flatMap((e) => (e.at.kind === 'sea' && e.at.cell === cell ? [e.id] : []));
}
