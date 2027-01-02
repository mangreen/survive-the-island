import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { GameSettings } from '@sti/rules';
import { openSolo, startSolo, type SoloGame } from './game/newGame';
import { GameScreen } from './game/GameScreen';
import { clearHostSave, loadHostSave, type HostSave } from './game/hostSave';
import type { Route } from '@sti/peerhost';
import type { OnlineGuest } from './game/guestPort';
import { keepScreenAwake } from './online/wakeLock';
import type { LinkInfo } from './online/linkInfo';
import type { PeerRoutes } from './online/peerRoutes';
import type { RouteStore, ValueStore } from './online/route';
import {
  clearGuestSave,
  loadGuestSave,
  writeGuestSave,
  type GuestSave,
  type GuestSaveCore,
} from './game/guestSave';
import { loadNickname } from './game/profile';
import { canSave, loadSave, replay } from './game/save';
import { offlineStore } from './offline';
import {
  HostLobbyScreen,
  JoinScreen,
  RejoinScreen,
  ResumeHostScreen,
  useConnectionLost,
  useRoster,
  type OnlineGame,
} from './online/OnlineScreens';
import { PresenceNotice } from './online/PresenceNotice';
import { SuccessionNotice } from './online/SuccessionNotice';
import { TurnClock } from './online/TurnClock';
import { currentRelayUrl, roomFromSearch } from './online/relay';
import { IslandSceneScreen } from './island/IslandSceneScreen';
import { SquidDemoScreen } from './island/SquidDemoScreen';
import { DesignsScreen } from './island/DesignsScreen';
import { TagsScreen } from './island/TagsScreen';
import { PrototypeScreen } from './prototype/PrototypeScreen';
import { t } from './i18n';
import { DEFAULT_SELECTION, gameSettings, turnLimitMs } from './room-settings/options';
import { SetupScreen, type SetupChoice } from './setup/SetupScreen';

type Screen =
  | { kind: 'setup' }
  | { kind: 'prototype' }
  /** 開發用：只看 Island 場景（網址 ?island=scene） */
  | { kind: 'island-scene' }
  | { kind: 'tags' }
  | { kind: 'designs' }
  | { kind: 'designs-squid' }
  /** 連線：房主建房等人／客人輸入房號 */
  | {
      kind: 'online-host';
      settings: GameSettings;
      turnLimitMs: number;
      shuffle: boolean;
      name: string;
    }
  /** 房主重整頁面後接回自己的房間 */
  | { kind: 'online-resume'; save: HostSave }
  | { kind: 'online-join'; code: string }
  /** 房客誤離頁面後回到房間 */
  | { kind: 'online-rejoin'; save: GuestSave; notice?: 'replaced' }
  /** 連線的一局：離開時要收掉房間或連線 */
  | { kind: 'online-game'; game: OnlineGame }
  /** round 每開一局加一，讓遊戲畫面整個重建，不留上一局的選擇 */
  | ({ kind: 'game'; settings: GameSettings; shuffle: boolean; round: number } & SoloGame);

/**
 * 打開的是朋友分享的連結（?room=房號）就直接進加入畫面；沒有中繼可連時不用。
 * 這台裝置存著同一間房間的座位憑證（剛才誤按上一頁、重整了頁面）就直接回到原來的座位，不當成新來的人。
 */
function firstScreen(): Screen {
  const query = new URLSearchParams(location.search);
  if (query.get('island') === 'scene') return { kind: 'island-scene' };
  if (query.has('tags')) return { kind: 'tags' };
  // ?designs=kaiju（也是單純 ?designs）：怪獸與火山；?designs=squid：烏賊停止格標示
  if (query.get('designs') === 'squid') return { kind: 'designs-squid' };
  if (query.has('designs')) return { kind: 'designs' };
  const relay = currentRelayUrl();
  const code = relay ? roomFromSearch(location.search) : null;
  if (!code) return { kind: 'setup' };
  const save = loadGuestSave();
  if (save && save.code === code && save.relay === relay) return { kind: 'online-rejoin', save };
  return { kind: 'online-join', code };
}

/** 客人這條連線現在走哪裡；房主自己沒有（undefined） */
function useRoute(store: RouteStore | undefined): Route | undefined {
  return useSyncExternalStore(
    (listener) => store?.subscribe(listener) ?? (() => undefined),
    () => store?.get(),
  );
}

/** 房主：各客人現在走直連／中繼的條數 */
function usePeerCounts(peers: PeerRoutes | undefined): string | undefined {
  return useSyncExternalStore(
    (listener) => peers?.subscribe(listener) ?? (() => undefined),
    () => peers?.snapshot(),
  );
}

/** 到房主的來回時間：沒有事件可以訂閱，每 2 秒看一次 */
function useRtt(guest: OnlineGuest, enabled: boolean): number | null {
  const [rtt, setRtt] = useState<number | null>(null);
  useEffect(() => {
    if (!enabled) return;
    const read = () => setRtt(guest.rtt());
    const id = window.setInterval(read, 2000);
    return () => window.clearInterval(id);
  }, [guest, enabled]);
  return enabled ? rtt : null;
}

/** 玩家欄那條細列要顯示的連線狀況：客人看自己這條，房主看各客人的路徑 */
function useLinkInfo(game: OnlineGame): LinkInfo | undefined {
  const route = useRoute(game.route);
  const peerCounts = usePeerCounts(game.peers);
  const rtt = useRtt(game.guest, game.route !== undefined);
  if (peerCounts !== undefined) {
    const [direct = 0, relay = 0] = peerCounts.split('/').map(Number);
    return { kind: 'host', direct, relay };
  }
  return route === undefined ? undefined : { kind: 'guest', route, rtt };
}

/** 訂閱 ValueStore（沒有這個 store 就固定回傳預設值） */
function useStoreValue<T>(store: ValueStore<T> | undefined, fallback: T): T {
  return useSyncExternalStore(
    (listener) => store?.subscribe(listener) ?? (() => undefined),
    () => store?.get() ?? fallback,
  );
}

const gameKeys = new WeakMap<OnlineGame, number>();
let gameKeyCount = 0;
/** 換了房主（新的遊戲物件）時，畫面整個重建，不留上一個房主身分的選擇 */
function keyOf(game: OnlineGame): number {
  let key = gameKeys.get(game);
  if (key === undefined) {
    key = ++gameKeyCount;
    gameKeys.set(game, key);
  }
  return key;
}

function OnlineGameScreen({
  game,
  onLeave,
  onSuccessor,
  onDemoted,
}: {
  game: OnlineGame;
  onLeave: () => void;
  /** 房主不見，這位客人接手成了新房主 */
  onSuccessor: (next: OnlineGame) => void;
  /** 房主身分被別人接手，要降級成客人 */
  onDemoted: (seat: GuestSaveCore) => void;
}) {
  const successor = useStoreValue(game.successor, null);
  const demoted = useStoreValue(game.demoted, null);
  // 回呼每次重畫都是新的函式；只在 store 的值出現時各執行一次
  const handlers = useRef({ onSuccessor, onDemoted });
  useEffect(() => {
    handlers.current = { onSuccessor, onDemoted };
  });
  useEffect(() => {
    if (successor) handlers.current.onSuccessor(successor);
  }, [successor]);
  useEffect(() => {
    if (demoted) handlers.current.onDemoted(demoted);
  }, [demoted]);
  const lost = useConnectionLost(game.guest);
  const roster = useRoster(game.guest);
  const { session } = game;
  const link = useLinkInfo(game);
  const cause = useStoreValue(game.cause, 'unknown' as const);
  const relayDown = useStoreValue(game.relayDown, false);
  const over = useSyncExternalStore(
    session.subscribe,
    () => session.getSnapshot().view.phase.kind === 'over',
  );
  // 線上對戰進行中保持螢幕開啟（手機鎖屏會讓連線中斷）
  useEffect(() => {
    if (over || lost) return;
    return keepScreenAwake();
  }, [over, lost]);
  const isGuest = game.host === undefined;
  // 房客自己按「離開」也算誤觸的可能：存檔留著，回開局畫面還能「回到房間」（真的不要了按「不回去了」）
  const leaving = useRef(false);
  const leave = () => {
    // 進行中離開先確認，避免誤觸；已結束或連線已斷的不用問
    if (!over && !lost) {
      const ask = isGuest ? t.online.game.leaveGuestConfirm : t.online.game.leaveHostConfirm;
      if (!window.confirm(ask)) return;
    }
    leaving.current = true;
    onLeave();
  };
  // 房客的存檔只在這一局還能回去時留著：結束了或連線真的斷了就清掉，不再提示回到房間
  useEffect(() => {
    if (isGuest && !leaving.current && (over || lost)) clearGuestSave(undefined, game.code);
  }, [isGuest, over, lost, game.code]);
  // 進行中的線上房間：誤按上一頁、關掉分頁或重新整理前先問一聲（瀏覽器會顯示自己的確認框）
  useEffect(() => {
    if (over || lost) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [over, lost]);
  return (
    <>
      <GameScreen
        session={game.session}
        onLeave={leave}
        onRestart={leave}
        online
        roster={roster}
        roomCode={game.code}
        link={link}
        clock={<TurnClock guest={game.guest} roster={roster} />}
      />
      <PresenceNotice
        guest={game.guest}
        host={game.host}
        roster={roster}
        cause={cause}
        relayDown={relayDown}
      />
      <SuccessionNotice
        guest={game.guest}
        promoted={game.promoted === true}
        wasHost={game.wasHost === true}
      />
      {lost && (
        <div className="result confirm" role="alertdialog" aria-label={t.online.game.lost}>
          <h2>{t.online.game.lost}</h2>
          <button type="button" className="primary" onClick={onLeave}>
            {t.online.game.leave}
          </button>
        </div>
      )}
    </>
  );
}

export function App() {
  const [screen, setScreen] = useState<Screen>(firstScreen);
  const [choice, setChoice] = useState<SetupChoice>(() => ({
    mode: 'offline',
    opponents: 3,
    nickname: loadNickname(),
    room: DEFAULT_SELECTION,
  }));
  // 每次回到開局畫面重讀，拿到的房間還沒被任何一局用過
  const [saved, setSaved] = useState(loadSave);
  const [hostSave, setHostSave] = useState(() => loadHostSave());
  const [guestSave, setGuestSave] = useState(() => loadGuestSave());
  const offline = useSyncExternalStore(offlineStore.subscribe, offlineStore.get);
  const relay = currentRelayUrl();
  // 開局要等房間的 Worker 回應（通常不到一眨眼）；這段時間再按一次開始不要開兩局
  const starting = useRef(false);
  const back = () => {
    if (screen.kind === 'game') screen.dispose();
    setSaved(loadSave());
    setHostSave(loadHostSave());
    setGuestSave(loadGuestSave());
    setScreen({ kind: 'setup' });
    // 分享連結帶的房號用過就拿掉，重新整理才不會又跳進加入畫面
    if (location.search) history.replaceState(null, '', location.pathname);
  };
  /** 房主身分被別人接手：座位憑證記成客人存檔，進「回到房間」 */
  const rejoinAsGuest = (seat: GuestSaveCore) => {
    if (!relay) return;
    writeGuestSave(seat, relay);
    const save = loadGuestSave();
    setHostSave(loadHostSave());
    setGuestSave(save);
    setScreen(save ? { kind: 'online-rejoin', save, notice: 'replaced' } : { kind: 'setup' });
  };
  /** `replacing`：重玩時要收掉的上一局 */
  const enter = async (
    open: () => Promise<SoloGame>,
    settings: GameSettings,
    shuffle: boolean,
    round: number,
    replacing?: () => void,
  ) => {
    if (starting.current) return;
    starting.current = true;
    try {
      const solo = await open();
      replacing?.();
      setScreen({ kind: 'game', ...solo, settings, shuffle, round });
    } finally {
      starting.current = false;
    }
  };
  const start = (settings: GameSettings, shuffle: boolean, round: number, replacing?: () => void) =>
    enter(() => startSolo(settings, shuffle), settings, shuffle, round, replacing);

  if (screen.kind === 'prototype') return <PrototypeScreen onBack={back} />;
  if (screen.kind === 'island-scene') return <IslandSceneScreen onBack={back} />;
  if (screen.kind === 'tags') return <TagsScreen onBack={back} />;
  if (screen.kind === 'designs') return <DesignsScreen onBack={back} />;
  if (screen.kind === 'designs-squid') return <SquidDemoScreen onBack={back} />;
  if (screen.kind === 'online-host' && relay) {
    return (
      <HostLobbyScreen
        relay={relay}
        settings={screen.settings}
        turnLimitMs={screen.turnLimitMs}
        shuffle={screen.shuffle}
        name={screen.name}
        onStarted={(game) => setScreen({ kind: 'online-game', game })}
        onBack={back}
      />
    );
  }
  if (screen.kind === 'online-resume' && relay) {
    return (
      <ResumeHostScreen
        relay={relay}
        save={screen.save}
        onResumed={(game) => setScreen({ kind: 'online-game', game })}
        onReplaced={rejoinAsGuest}
        onBack={back}
      />
    );
  }
  if (screen.kind === 'online-rejoin' && relay) {
    return (
      <RejoinScreen
        relay={relay}
        save={screen.save}
        notice={screen.notice}
        onJoined={(game) => setScreen({ kind: 'online-game', game })}
        onBack={back}
      />
    );
  }
  if (screen.kind === 'online-join' && relay) {
    return (
      <JoinScreen
        relay={relay}
        initialCode={screen.code}
        initialName={choice.nickname}
        onJoined={(game) => setScreen({ kind: 'online-game', game })}
        onBack={back}
      />
    );
  }
  if (screen.kind === 'online-game') {
    const { game } = screen;
    return (
      <OnlineGameScreen
        key={keyOf(game)}
        game={game}
        onLeave={() => {
          game.close();
          back();
        }}
        onSuccessor={(next) => setScreen({ kind: 'online-game', game: next })}
        onDemoted={(seat) => {
          if (!relay) return;
          // 舊房主：收掉房間（存檔一併清掉），用自己座位的憑證回到房間當客人
          game.close();
          rejoinAsGuest(seat);
        }}
      />
    );
  }
  if (screen.kind === 'game') {
    return (
      <GameScreen
        key={screen.round}
        session={screen.session}
        record={screen.record}
        onRewind={(kept) =>
          void enter(
            () => openSolo(replay(kept)),
            screen.settings,
            screen.shuffle,
            screen.round + 1,
            screen.dispose,
          )
        }
        onLeave={back}
        // 重玩沿用這一局的設定；接續的局和開局畫面目前選的可能不同
        onRestart={() =>
          void start(screen.settings, screen.shuffle, screen.round + 1, screen.dispose)
        }
      />
    );
  }
  return (
    <SetupScreen
      value={choice}
      onChange={setChoice}
      saved={saved.kind}
      savedPlayers={saved.kind === 'ready' ? saved.room.seats.length : 0}
      canSave={canSave()}
      offline={offline}
      onResume={() => {
        if (saved.kind !== 'ready') return;
        const { settings } = saved.room.record().setup;
        // 接續的局有顏色排列，代表當初開了隨機分配；重玩時要不要再抽照這個
        const shuffle = settings.colorOrder !== undefined;
        void enter(() => openSolo(saved), settings, shuffle, 0);
      }}
      onStart={() =>
        void start(
          gameSettings(choice.room, choice.opponents + 1),
          choice.room.seating === 'random',
          0,
        )
      }
      hostRoom={relay && hostSave?.relay === relay ? hostSave.code : null}
      onResumeHost={() => hostSave && setScreen({ kind: 'online-resume', save: hostSave })}
      onDiscardHost={() => {
        clearHostSave();
        setHostSave(null);
      }}
      guestRoom={relay && guestSave?.relay === relay ? guestSave.code : null}
      onRejoin={() => guestSave && setScreen({ kind: 'online-rejoin', save: guestSave })}
      onDiscardGuest={() => {
        clearGuestSave();
        setGuestSave(null);
      }}
      onPrototype={() => setScreen({ kind: 'prototype' })}
      online={
        relay
          ? {
              host: () =>
                setScreen({
                  kind: 'online-host',
                  settings: gameSettings(choice.room, choice.opponents + 1),
                  turnLimitMs: turnLimitMs(choice.room),
                  shuffle: choice.room.seating === 'random',
                  name: choice.nickname,
                }),
              join: () => setScreen({ kind: 'online-join', code: '' }),
            }
          : null
      }
    />
  );
}
