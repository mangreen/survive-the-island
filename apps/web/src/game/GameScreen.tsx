import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import type { RenderStats } from '../scene/boardScene';
import { colorsOf, ruleOptions } from '@sti/rules';
import type {
  Action,
  CellKey,
  PlayerId,
  PlayerScore,
  PlayerView,
  Terrain,
  TileKind,
} from '@sti/rules';
import { t } from '../i18n';
import { describeLink, type LinkInfo } from '../online/linkInfo';
import { edgeStyle } from './edge';
import { standingOf } from './standing';
import { Stage } from '../scene/Stage';
import type { BoardScene } from '../scene/boardScene';
import { NO_MARKS, type Marks } from '../scene/marks';
import { viewLayout } from '../scene/viewLayout';
import { ActionPanel, SubjectButton } from './ActionPanel';
import { CellMenu, Dock } from './BoardMenus';
import { HandRow } from './HandRow';
import { logItems, type LogItem } from './log';
import {
  NOTHING,
  cancelSelection,
  boardChoices,
  settleSelection,
  tapCell,
  type Board,
  type Selection,
  type Subject,
} from './choices';
import { cardText, playerToAct, spaced, squidModeOf, statusText, type NameOf } from './describe';
import { DiceRoll } from './DiceRoll';
import { DevRoll } from './DevRoll';
import type { GameRecord } from '@sti/room';
import { DevSink } from './DevSink';
import { backChoices, onlyBack } from './devSink';
import { rewindTargets, truncate, type RewindTargets, type RewindUnit } from './rewind';
import { DiveRoll } from './DiveRoll';
import { LogList, NewsToast } from './EventLog';
import { PanelTabs, type PanelTab } from './PanelTabs';
import { tieBreak, type TieBreak } from './result';
import { StepBadges } from './StepBadges';
import { SubjectNumbers } from './SubjectNumbers';
import { TargetNumbers } from './TargetNumbers';
import { subjectTint } from './tint';
import {
  buttonLabel,
  cellMenuTitle,
  confirmLabel,
  promptText,
  samePlace,
  subjectNumber,
} from './labels';
import type { Session } from './session';
import {
  dolphinTimes,
  attackMoves,
  attackTimes,
  dieTimes,
  repelTimes,
  showFor,
  boatTimes,
  placeTimes,
  showMillis,
  sinkTimes,
  surfaceTimes,
  tripTimes,
  volcanoTimes,
  whirlpoolTimes,
  type Show,
} from './shows';
import { ColorGlyph } from './ColorGlyph';
import { useSceneBusy } from './useSceneBusy';
import { useShow } from './useShow';
import { sound } from '../audio';
import { SettingsPanel } from './SettingsPanel';
import { useDevMode } from '../scene/devMode';
import { marks as shapeMarks } from '../scene/shapeMarks';
import { quality, useQuality } from '../scene/quality';
import { PerfReadout } from '../scene/PerfReadout';
import { perf } from '../scene/perfReadout';

/** 棋盤下緣留給決定按鈕的高度（CSS px） */
const DOCK_HEIGHT = 60;

/** 棋盤上要亮起來的格子 */
function marksFor(view: PlayerView, board: Board, selection: Selection): Marks {
  const cells = (list: readonly (CellKey | null)[]) => [
    ...new Set(list.filter((cell): cell is CellKey => cell !== null)),
  ];
  const { phase } = view;
  // 防禦和上船的詢問要指出是哪一格
  let asking: CellKey | null = null;
  if (phase.kind === 'turn' && phase.step === 'defend') {
    asking = phase.cell;
    // 烏賊已選定要吃誰：紅框標在那個人物所在的格子
    const victim = phase.squid === true ? view.explorers.find((e) => e.id === phase.victim) : null;
    if (victim) {
      const { at } = victim;
      asking =
        at.kind === 'tile' || at.kind === 'sea'
          ? at.cell
          : at.kind === 'boat'
            ? (view.boats.find((b) => b.id === at.boat)?.cell ?? asking)
            : asking;
    }
  }
  if (phase.kind === 'turn' && phase.step === 'board') {
    asking = view.boats.find((b) => b.id === phase.boat)?.cell ?? null;
  }
  const picked = board.pending.length > 0 ? selection.target : null;
  return {
    subjects: board.selected ? [] : cells(board.subjects.map((s) => s.cell)),
    targets: cells(board.targets),
    selected: board.selected?.cell ?? null,
    focus: picked ?? asking,
  };
}

/** 房號旁的連線狀況：圓點顏色表示品質（綠順暢、黃稍慢、紅很慢、灰未知） */
function LinkStatus({ info }: { info: LinkInfo }) {
  const { text, quality } = describeLink(info);
  return (
    <span
      className="link-route"
      data-quality={quality}
      {...(info.kind === 'guest' ? { 'data-route': info.route } : {})}
    >
      {text}
    </span>
  );
}

function PlayerList({
  view,
  name,
  roomCode,
  link,
}: {
  view: PlayerView;
  name: NameOf;
  roomCode?: string | undefined;
  link?: LinkInfo | undefined;
}) {
  const text = t.game;
  const acting = playerToAct(view);
  return (
    <ul className="players" aria-label={text.players}>
      {view.handCounts.map((cards, player: PlayerId) => {
        const colors = colorsOf(view.settings, player);
        const stand = standingOf(view, player);
        const waiting = colors.reduce((sum, color) => sum + (view.unplacedCounts[color] ?? 0), 0);
        return (
          <li
            key={player}
            className="edge"
            style={edgeStyle(colors)}
            aria-current={acting === player ? 'true' : undefined}
          >
            <strong>
              {colors.map((color) => (
                <ColorGlyph key={color} color={color} />
              ))}
              {name(player)}
            </strong>
            <span>
              {/* 還在放人物時，上岸和手牌一定是 0，只顯示未放數量 */}
              {waiting > 0
                ? text.waiting(waiting)
                : `${text.rescued(stand.rescued)}・${text.hand(cards)}・${text.left(stand.left)}`}
            </span>
          </li>
        );
      })}
      {roomCode && (
        <li className="room-note" title={t.online.game.roomCodeHelp}>
          <strong>{t.online.game.roomCode(roomCode)}</strong>
          {link && <LinkStatus info={link} />}
        </li>
      )}
    </ul>
  );
}

interface Props {
  readonly session: Session;
  readonly onLeave: () => void;
  /** 開發者模式（單人離線）：取得目前整局的紀錄，和用截短的紀錄重開這一局 */
  readonly record?: () => Promise<GameRecord>;
  readonly onRewind?: (kept: GameRecord) => void;
  /** 用同樣的設定開新的一局 */
  readonly onRestart: () => void;
  /** 連線房間：不能暫停、不能重玩 */
  readonly online?: boolean;
  /** 連線房間的名單（座位順序）：有名字的是真人，沒有名字（null）的是電腦；還沒收到名單時叫「玩家」 */
  readonly roster?: readonly (string | null)[];
  /** 連線房間的房號：顯示在玩家欄，斷線的人憑它（與裝置上的憑證）回到房間 */
  readonly roomCode?: string;
  /** 連線狀況（客人：路徑與來回時間；房主：各客人走直連或中繼） */
  readonly link?: LinkInfo | undefined;
  /** 每步限時的倒數（連線房間）：放進操作面板最上面的狀態列，不浮在場景上蓋住提示 */
  readonly clock?: ReactNode;
}

export function GameScreen({
  session,
  record,
  onRewind,
  onLeave,
  onRestart,
  online = false,
  roster = [],
  roomCode,
  link,
  clock,
}: Props) {
  const text = t.game;
  const { view, actions, routes, step, events, history, paused, fast, devBacks } =
    useSyncExternalStore(session.subscribe, session.getSnapshot);
  const [scene, setScene] = useState<BoardScene | null>(null);
  const [failed, setFailed] = useState(false);
  const onError = useCallback(() => setFailed(true), []);
  // 電腦依座位順序編號，跳過自己：真人不一定坐第一位
  const name: NameOf = (player) => {
    if (player === view.you) return text.you;
    if (online && roster.length > 0) {
      const who = roster[player];
      if (who) return who;
      // 名單上沒有名字的座位是電腦，依座位順序編號
      return text.computer(roster.slice(0, player + 1).filter((x) => !x).length);
    }
    return (online ? text.otherPlayer : text.computer)(player < view.you ? player + 1 : player);
  };
  const inline = spaced(name);
  // 有演出時先看完：結果揭曉前不開放操作，也不先講結果
  const ticking = useShow(showFor(events, view), step, fast);
  const { show, fast: showFast } = ticking;
  // 計時走完還不夠：場景裡的演出真的收場了才開放（沒有演出的下一步，也要等上一場演完）
  const sceneBusy = useSceneBusy(scene);
  const busy = ticking.busy || sceneBusy;

  const squidMode = squidModeOf(view.settings);
  const devOn = useDevMode();
  const devRoll = !online && devOn ? actions.find((a) => a.type === 'rollDie') : undefined;
  const devSinkOn = !online && devOn && devBacks !== undefined;
  // 開發者回溯：每走一步重算「能退到哪裡」（只有開發者模式才算）
  const canRewind = !online && devOn && record !== undefined && onRewind !== undefined;
  const [targets, setTargets] = useState<RewindTargets | null>(null);
  useEffect(() => {
    if (!canRewind) return;
    let live = true;
    void record().then((full) => live && setTargets(rewindTargets(full)));
    return () => {
      live = false;
    };
  }, [canRewind, record, step]);
  const rewind = (unit: RewindUnit) => {
    const keep = targets?.[unit];
    if (keep === null || keep === undefined || !onRewind) return;
    void record!().then((full) => onRewind(truncate(full, keep)));
  };
  const items = logItems(history, {
    name,
    ownerOf: (id) => view.explorers.find((e) => e.id === id)!.owner,
    creaturesSteered: view.settings.creatures === 'player',
    squid: squidMode,
  });
  const news = items
    .filter((item): item is LogItem & { kind: 'news' } => item.kind === 'news')
    .at(-1);

  // 選擇只對當下這一步有效，盤面一變就作廢
  const [held, setHeld] = useState<{ step: number; selection: Selection }>({
    step,
    selection: NOTHING,
  });
  const selection = held.step === step ? held.selection : NOTHING;
  const [asked, setAsked] = useState<{
    step: number;
    place: CellKey;
    subjects: readonly Subject[];
  } | null>(null);
  const chooser = asked?.step === step ? asked : null;
  // 開發者模式：翻板塊時先挑背面種類，棋盤上只剩背面相符的板塊可以選（只在這一步有效）
  const [devBack, setDevBack] = useState<{ step: number; kind: TileKind | null }>({
    step,
    kind: null,
  });
  const backPick = devSinkOn && devBack.step === step ? devBack.kind : null;
  const backKinds = devSinkOn ? backChoices(actions, devBacks) : [];
  const board = boardChoices(
    view,
    devSinkOn ? onlyBack(actions, devBacks, backPick) : actions,
    selection,
    routes,
  );
  const select = (next: Selection) => {
    setAsked(null);
    setHeld({ step, selection: next });
  };
  // 烏賊吃人：選到人物就直接問要不要吃（紅框），不先停在黃框
  const eating = actions.some((a) => a.type === 'squidEat');
  const settle = (next: Selection): Selection => settleSelection(view, actions, next, routes);
  const submit = (...steps: readonly Action[]) => {
    setAsked(null);
    sound.play('tick');
    session.submit(...steps);
  };

  const [tab, setTab] = useState<PanelTab>('act');

  // 場景只註冊一次點擊處理，裡面永遠呼叫最新的版本
  const tap = useRef<(cell: CellKey) => void>(() => {});
  useEffect(() => {
    tap.current = (cell) => {
      if (busy || actions.length === 0) return;
      const result = tapCell(board, selection, cell);
      // 在棋盤上操作就回到行動頁，才看得到可以做什麼
      setTab('act');
      if (result.kind === 'submit') submit(...result.move.steps);
      else if (result.kind === 'select') select(settle(result.selection));
      else setAsked({ step, place: cell, subjects: result.subjects });
    };
  });
  useEffect(() => scene?.reserveBottom(DOCK_HEIGHT), [scene]);
  useEffect(() => {
    quality.attach(scene);
    shapeMarks.attach(scene);
    return () => {
      quality.attach(null);
      shapeMarks.attach(null);
    };
  }, [scene]);
  const qualityView = useQuality();
  const reportStats = useCallback((stats: RenderStats) => {
    quality.report(stats);
    perf.report(stats);
  }, []);
  useEffect(() => {
    scene?.onCellTap((cell) => tap.current(cell));
    return () => scene?.onCellTap(null);
  }, [scene]);

  const open = !busy && actions.length > 0;
  const marks = open ? marksFor(view, board, selection) : NO_MARKS;
  const marksKey = JSON.stringify(marks);

  // 大場面要在重排盤面之前開始，才拍得到被捲走的棋子
  const played = useRef(0);
  useEffect(() => {
    if (!scene || !show || played.current === step) return;
    played.current = step;
    sound.playShow(show, showFast);
    if (show.kind === 'dolphin') {
      const { explorer, color, path, token } = show;
      scene.rideDolphin({ explorer, color, path, token, times: dolphinTimes(showFast) });
    } else if (show.kind === 'whirlpool') {
      scene.playWhirlpool({ ...show, times: whirlpoolTimes(showFast) });
    } else if (show.kind === 'volcano') {
      scene.playVolcano({ ...show, times: volcanoTimes(showFast) });
    } else if (show.kind === 'attack') {
      const times = attackTimes(showFast, attackMoves(show), show.creature);
      const { prelude: untimed, driven, ...rest } = show;
      const prelude = untimed?.map((trip) => ({ ...trip, times: tripTimes(trip, showFast) }));
      scene.playAttack({
        ...rest,
        times,
        ...(prelude ? { prelude } : {}),
        ...(driven ? { driven: driven.map((d) => ({ ...d, times: repelTimes(showFast) })) } : {}),
      });
    } else if (show.kind === 'repel') {
      scene.playRepel({ ...show, times: repelTimes(showFast, show.defender !== undefined) });
    } else if (show.kind === 'sink') {
      scene.playSink({ ...show, times: sinkTimes(showFast, show.caught.length) });
    } else if (show.kind === 'surface') {
      scene.playSurface({
        ...show,
        times: surfaceTimes(showFast, show.creature, show.caught.length),
      });
    } else if (show.kind === 'place') {
      scene.playPlace({ ...show, times: placeTimes(showFast) });
    } else if (show.kind === 'boat') {
      scene.playBoatRise({ ...show, times: boatTimes(showFast, show.caught.length) });
    } else if (show.kind === 'travel') {
      scene.playTravel({
        trips: show.trips.map((trip) => ({ ...trip, times: tripTimes(trip, showFast) })),
      });
    }
  }, [scene, show, showFast, step]);

  // 只有被選到的東西做提示動作：選中的棋子，或正要沉掉的板塊
  const acting: string[] = [];
  if (open && board.selected && board.selected.kind !== 'cell') acting.push(board.selected.key);
  // 選到有海豚保護的人物：保護他的海豚也一起被選中、做提示動作
  const picked = board.selected;
  if (open && picked?.kind === 'explorer') {
    const guard = view.dolphins.find((d) => d.protects === picked.id);
    if (guard) acting.push(`dolphin:${guard.id}`);
  }
  if (open && selection.target && board.pending.some((m) => m.action.type === 'sinkTile')) {
    acting.push(`tile:${selection.target}`);
  }
  const actingKey = acting.join(' ');

  // 打海豚牌選到人物，海豚就先浮出來打招呼
  const friend =
    open && selection.tool === 'dolphin' && board.selected?.kind === 'explorer'
      ? board.selected.id
      : null;
  useEffect(() => {
    scene?.peekDolphin(friend);
  }, [scene, friend]);

  // 只有盤面改變才重排棋子；暫停之類的操作不重建
  const layout = JSON.stringify(viewLayout(view));
  const shown = useRef<{ scene: BoardScene; layout: string } | null>(null);
  useEffect(() => {
    if (!scene || (shown.current?.scene === scene && shown.current.layout === layout)) return;
    scene.showLayout(viewLayout(view));
    shown.current = { scene, layout };
  }, [scene, layout, view]);
  // 提示框的高度跟著板塊走，所以盤面重排後也要重畫
  useEffect(() => {
    scene?.showMarks(JSON.parse(marksKey) as Marks);
  }, [scene, marksKey, layout]);
  useEffect(() => {
    scene?.perform(actingKey ? actingKey.split(' ') : []);
  }, [scene, actingKey]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setAsked(null);
      setHeld((current) => ({ ...current, selection: NOTHING }));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const target = board.pending.length > 0 ? selection.target : null;
  // 目標格上還有別的可選棋子時，讓玩家能改選它
  const others = board.subjects.filter((s) => s.cell === target && s.key !== board.selected?.key);
  const choose = (subject: Subject) =>
    select(settle({ tool: selection.tool, subject: subject.key, target: null }));

  // 看不出差別的上船組合只列一個
  const dockButtons = new Map(
    board.buttons.map((action) => [
      buttonLabel(view, action, name, {
        canDefend: actions.some((a) => a.type === 'defend'),
        canPlay: board.tools.length > 0,
      }),
      action,
    ]),
  );
  // 被問到的事情要在按鈕旁邊說清楚，不能只寫在側欄
  const urgent =
    view.phase.kind === 'turn' && (view.phase.step === 'defend' || view.phase.step === 'board');
  const picking = board.selected !== null && board.selected.kind !== 'cell';
  const backOut = cancelSelection(board, selection);

  // 有決定要按時，說明和按鈕放在同一張卡片；開始點棋盤後收起說明，讓出視野
  const deciding = open && dockButtons.size > 0;
  const chosenTool = board.tools.find((tool) => tool === selection.tool) ?? null;
  const cardMessage =
    deciding && !picking && !target
      ? chosenTool
        ? text.cardChosen(
            cardText(chosenTool, squidMode).label,
            cardText(chosenTool, squidMode).effect,
          )
        : promptText(view, actions)
      : null;
  const playing = view.phase.kind === 'turn' && view.phase.step === 'play' && open && !picking;

  // 重玩要再確認一次；確認期間電腦先停下
  // 背景音樂：進到牌桌才開始、離開就停；分頁在背景時暫停，回來再接上
  useEffect(() => {
    const sync = () => (document.hidden ? sound.stopMusic() : sound.startMusic());
    sync();
    document.addEventListener('visibilitychange', sync);
    return () => {
      document.removeEventListener('visibilitychange', sync);
      sound.stopMusic();
    };
  }, []);
  // 陸地被淹得越多越緊張：以這一局看過最多的板塊數為基準
  const mostTiles = useRef(0);
  useEffect(() => {
    mostTiles.current = Math.max(mostTiles.current, view.tiles.length);
    const sunk = 1 - view.tiles.length / Math.max(1, mostTiles.current);
    sound.setTension(Math.min(1, sunk * 2));
  }, [view.tiles.length]);
  const [confirming, setConfirming] = useState<{ wasPaused: boolean } | null>(null);
  const askRestart = () => {
    if (view.phase.kind === 'over') return onRestart();
    if (confirming) return;
    setConfirming({ wasPaused: paused });
    session.setPaused(true);
  };
  const keepPlaying = () => {
    session.setPaused(confirming?.wasPaused ?? false);
    setConfirming(null);
  };

  // 結果卡可以先收起來看盤面（火山就在底下）
  const [peeking, setPeeking] = useState(false);

  function bannerFor(shown: Show): string | null {
    const shows = text.show;
    switch (shown.kind) {
      case 'die':
      case 'dive':
      case 'travel':
        return null;
      case 'attack': {
        const { creature, wrecked, eaten, spared, expelled } = shown;
        if (expelled.length > 0 && wrecked.length + eaten.length === 0) return shows.squidExpelled;
        if (creature === 'squid') return shows.attackSquid;
        if (wrecked.length > 0 && eaten.length > 0) return shows.attackBoth;
        if (spared) return shows.attackSpared;
        return (wrecked.length > 0 ? shows.attackBoat : shows.attackSwimmer)[creature];
      }
      case 'repel':
        if (shown.by === 'squid') return shows.whaleExpelled;
        return shows.repel(
          shown.creature === 'squid' ? text.log.squidName : text.creatures[shown.creature],
        );
      case 'place':
        return null;
      case 'surface':
        return shows.surface(inline(shown.player), text.creatures[shown.creature]);
      case 'dolphin':
        return (shown.token === undefined ? shows.dolphin : shows.dolphinCarry)(
          inline(shown.player),
        );
      default:
        return shows[shown.kind](inline(shown.player));
    }
  }

  const left = (terrain: Terrain) => view.tiles.filter((tile) => tile.terrain === terrain).length;
  const over = view.phase.kind === 'over' && !busy ? view.phase.result : null;

  // 海豚保護了泳者：演出快結束時響一聲柔和的提示音（有演出就等它演到尾聲，沒有就立刻響）
  const guarded = useRef(step);
  useEffect(() => {
    if (guarded.current === step) return;
    guarded.current = step;
    const count = events.filter((e) => e.type === 'dolphinProtects').length;
    if (count === 0) return;
    const wait = show ? showMillis(show, showFast) * 0.8 : 0;
    for (let i = 0; i < Math.min(count, 3); i++) sound.play('guard', wait + i * 280);
  }, [step, events, show, showFast]);
  // 輪到你（演出看完、可以操作了）響一聲；同一個回合的後續步驟不重複
  const turnForYou = events.some((e) => e.type === 'turnStarted' && e.player === view.you);
  const pinged = useRef(step);
  useEffect(() => {
    if (busy || pinged.current === step || !turnForYou || actions.length === 0) return;
    pinged.current = step;
    sound.play('ping');
  }, [step, busy, turnForYou, actions.length]);
  // 結果揭曉：贏了響勝利，沒贏響低音；重新載入已經結束的局不補播
  const announced = useRef(over !== null);
  useEffect(() => {
    if (!over || announced.current) return;
    announced.current = true;
    sound.play(over.winners.includes(view.you) ? 'fanfare' : 'lose');
  }, [over, view.you]);
  const tie = over ? tieBreak(over) : ({ kind: 'none' } as const);
  /** 結算的一行：挑戰 #3 先列上岸人數；同分要比回合數的人多列回合數 */
  const standingLine = (s: PlayerScore, headcount: boolean, how: TieBreak) => {
    const withTurns =
      (how.kind === 'turns' || how.kind === 'headTurns') && how.compared.has(s.player);
    const [who, score, rescued, turns] = [name(s.player), s.score, s.rescued, s.turns] as const;
    if (headcount) {
      return withTurns
        ? text.standingHeadTurns(who, score, rescued, turns)
        : text.standingHead(who, score, rescued);
    }
    return withTurns
      ? text.standingTurns(who, score, rescued, turns)
      : text.standing(who, score, rescued);
  };
  const banner = show && busy ? bannerFor(show) : null;
  const rolling = busy && show?.kind === 'die';
  const header = (
    <header className="turn-status">
      <h1 role="status">
        {rolling ? text.status.roll(name(show.player)) : (banner ?? statusText(view, name))}
      </h1>
      <div className="status-sub">
        <p>{text.tilesLeft(left('beach'), left('forest'), left('mountain'))}</p>
        {clock}
      </div>
      <PanelTabs tab={tab} waiting={tab !== 'act' && open} onChange={setTab} />
    </header>
  );

  return (
    <main className="game">
      <section className="stage">
        {qualityView.downgradedFrom !== null && (
          <p className="quality-note" role="status">
            {text.qualityNote(text.qualityNames[qualityView.effective])}
            <button type="button" onClick={() => quality.dismissNote()}>
              {text.noteOk}
            </button>
          </p>
        )}
        <Stage onScene={setScene} onStats={reportStats} onError={onError} />
        <PerfReadout />
        {failed && <p className="stage-error">{t.prototype.webglError}</p>}
        {show?.kind === 'die' && (
          <DiceRoll
            key={step}
            roller={inline(show.player)}
            die={show.die}
            squid={squidMode}
            wasted={show.wasted}
            rolling={busy}
            rollMs={dieTimes(showFast).roll}
            holdMs={dieTimes(showFast).hold}
          />
        )}
        {show?.kind === 'dive' && (
          <DiveRoll
            key={step}
            roller={inline(show.player)}
            face={show.face}
            squid={squidMode}
            reach={show.reach}
            wasted={show.wasted}
            rolling={busy}
            rollMs={dieTimes(showFast).roll}
            holdMs={dieTimes(showFast).hold}
          />
        )}
        {banner && (
          <div className="show-banner">
            <p>{banner}</p>
          </div>
        )}
        {!confirming && (!over || peeking) && (
          <NewsToast
            news={news}
            // 演出中不先講結果；玩家正在點棋盤時也收起來
            // 紀錄頁開著時不重複寫一次
            quiet={busy || tab !== 'act' || selection.subject !== null || chooser !== null}
          />
        )}
        {open && scene && chooser && (
          <CellMenu scene={scene} place={chooser.place} title={text.chooser}>
            {chooser.subjects.map((subject) => (
              <SubjectButton
                key={subject.key}
                view={view}
                subject={subject}
                all={board.subjects}
                brief={samePlace(view, chooser.subjects)}
                pressed={false}
                onClick={() => choose(subject)}
              />
            ))}
            <button type="button" onClick={() => setAsked(null)}>
              {text.close}
            </button>
          </CellMenu>
        )}
        {open && scene && !chooser && target && (
          <CellMenu
            scene={scene}
            place={target}
            title={cellMenuTitle(board.pending.map((m) => m.action))}
          >
            {board.pending.map(({ action, steps }, i) => (
              <button key={i} type="button" className="primary" onClick={() => submit(...steps)}>
                {confirmLabel(action, board.costs.size > 0 ? steps.length : null, {
                  view,
                  name,
                  others: board.pending.map((m) => m.action),
                })}
              </button>
            ))}
            {others.map((subject) => (
              <SubjectButton
                key={subject.key}
                view={view}
                subject={subject}
                all={board.subjects}
                prefix={text.switchTo}
                brief={samePlace(view, [board.selected!, ...others])}
                pressed={false}
                onClick={() => choose(subject)}
              />
            ))}
            <button
              type="button"
              onClick={() => select(eating ? NOTHING : { ...selection, target: null })}
            >
              {text.close}
            </button>
          </CellMenu>
        )}
        {open && scene && !chooser && !board.selected && (
          <SubjectNumbers
            scene={scene}
            subjects={board.subjects.flatMap((subject) => {
              const color = subjectTint(view, subject);
              return subject.cell === null || color === null || subject.kind === 'value'
                ? []
                : [
                    {
                      key: subject.key,
                      cell: subject.cell,
                      number: subjectNumber(board.subjects, subject),
                      color,
                      person: subject.kind === 'explorer',
                    },
                  ];
            })}
          />
        )}
        {open && scene && !chooser && (
          <TargetNumbers
            scene={scene}
            targets={board.selected && board.targets.length > 1 ? board.targets : []}
            current={selection.target}
          />
        )}
        {open && scene && !chooser && <StepBadges scene={scene} costs={board.costs} />}
        {open && (deciding || (picking && !target) || (backKinds.length > 0 && !target)) && (
          <Dock
            scene={scene}
            keepClear={urgent ? marks.focus : null}
            message={cardMessage ?? (backKinds.length > 0 && !picking ? text.devSinkHint : null)}
          >
            {playing &&
              board.tools.map((tool) => (
                <button
                  key={tool}
                  type="button"
                  className="card"
                  aria-pressed={chosenTool === tool}
                  onClick={() => select({ ...NOTHING, tool: chosenTool === tool ? null : tool })}
                >
                  {cardText(tool, squidMode).label}
                </button>
              ))}
            {devRoll?.type === 'rollDie' && (
              <DevRoll
                roll={devRoll}
                dive={ruleOptions(view.settings).dolphins === true}
                squid={squidMode}
                onRoll={(action) => submit(action)}
              />
            )}
            {backKinds.length > 0 && (
              <DevSink
                choices={backKinds}
                picked={backPick}
                squid={squidMode}
                onPick={(kind) => {
                  select(NOTHING);
                  setDevBack({ step, kind });
                }}
              />
            )}
            {[...dockButtons].map(([label, action]) => (
              <button key={label} type="button" className="primary" onClick={() => submit(action)}>
                {label}
              </button>
            ))}
            {picking && !target && backOut && (
              <button type="button" onClick={() => select(backOut)}>
                {text.cancel}
              </button>
            )}
          </Dock>
        )}
        {confirming && (
          <div className="result confirm" role="alertdialog" aria-label={text.restartAsk}>
            <h2>{text.restartAsk}</h2>
            <p>{text.restartHelp}</p>
            <button type="button" className="primary" onClick={onRestart}>
              {text.restartYes}
            </button>
            <button type="button" onClick={keepPlaying}>
              {text.restartNo}
            </button>
          </div>
        )}
        {over && !confirming && peeking && (
          <div className="dock">
            <div className="dock-row">
              <button type="button" className="primary" onClick={() => setPeeking(false)}>
                {text.showResult}
              </button>
            </div>
          </div>
        )}
        {over && !confirming && !peeking && (
          <div className="result">
            {show?.kind === 'volcano' && <p>{text.show.volcanoResult(inline(show.player))}</p>}
            {view.phase.kind === 'over' && view.phase.cause !== 'volcano' && (
              <p>{text.overBy[view.phase.cause]}</p>
            )}
            <h2>{text.winners(over.winners.map(name).join('、'))}</h2>
            {tie.kind !== 'none' && <p>{text.tie[tie.kind]}</p>}
            <ol>
              {over.standings.map((s) => (
                <li key={s.player}>{standingLine(s, over.ranking === 'headcount', tie)}</li>
              ))}
            </ol>
            <button type="button" onClick={() => setPeeking(true)}>
              {text.showBoard}
            </button>
          </div>
        )}
      </section>

      <div className="side">
        <div className="side-pane act" data-active={tab === 'act'} inert={tab !== 'act'}>
          {open ? (
            <ActionPanel
              header={header}
              showPrompt={cardMessage === null}
              view={view}
              actions={actions}
              board={board}
              selection={selection}
              onSelect={(next) => select(settle(next))}
            />
          ) : (
            <section className="actions" aria-label={text.actions}>
              {header}
              <p className="prompt">
                {rolling
                  ? text.show.watchingDie
                  : busy
                    ? text.show.watching
                    : over
                      ? online
                        ? text.overHintOnline
                        : text.overHint
                      : text.waitingFor(inline(playerToAct(view)!))}
              </p>
              <HandRow view={view} usable={[]} chosen={null} onChoose={() => {}} />
            </section>
          )}

          <PlayerList view={view} name={name} roomCode={roomCode} link={link} />

          <nav className="controls">
            {!online && (
              <button
                type="button"
                aria-pressed={paused}
                onClick={() => session.setPaused(!paused)}
              >
                {paused ? text.resume : text.pause}
              </button>
            )}
            <button type="button" aria-pressed={fast} onClick={() => session.setFast(!fast)}>
              {text.fast}
            </button>
            <button type="button" onClick={() => scene?.resetView()}>
              {text.resetView}
            </button>
            {canRewind && (
              <>
                <button
                  type="button"
                  title={text.devUndoHelp}
                  disabled={targets?.decision === null || targets?.decision === undefined}
                  onClick={() => rewind('decision')}
                >
                  {text.devUndoDecision}
                </button>
                <button
                  type="button"
                  title={text.devUndoHelp}
                  disabled={targets?.turn === null || targets?.turn === undefined}
                  onClick={() => rewind('turn')}
                >
                  {text.devUndoTurn}
                </button>
              </>
            )}
            {!online && (
              <button type="button" onClick={askRestart}>
                {text.restart}
              </button>
            )}
            <button type="button" onClick={onLeave}>
              {text.leave}
            </button>
          </nav>
        </div>
        {tab === 'log' && (
          <section className="side-pane actions" aria-label={text.actions}>
            {header}
            <LogList items={items} name={name} />
          </section>
        )}
        {tab === 'set' && (
          <section className="side-pane actions" aria-label={text.tabs.set}>
            {header}
            <SettingsPanel online={online} />
          </section>
        )}
      </div>
    </main>
  );
}
