/** 連線大廳的兩個畫面：房主（建房、等人、開始）與客人（輸入房號、等房主開始）。邏輯在 game/lobby.ts。 */
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { Host } from '@sti/peerhost';
import type { SeatState } from '@sti/room';
import type { GameEvent, GameSettings } from '@sti/rules';
import type { OnlineGuest } from '../game/guestPort';
import {
  browserDeps,
  joinLobby,
  openHostLobby,
  resumeHostGame,
  type HostLobby,
  type LobbyState,
} from '../game/lobby';
import { createPeerRoutes, type PeerRoutes } from './peerRoutes';
import {
  createRouteStore,
  createValueStore,
  type LinkCause,
  type RouteStore,
  type ValueStore,
} from './route';
import { clearGuestSave, writeGuestSave, type GuestSave } from '../game/guestSave';
import { clearHostSave, writeHostSave, type HostSave } from '../game/hostSave';
import { limitName, saveNickname } from '../game/profile';
import { keepConnected, type ReconnectResult } from '../game/reconnect';
import type { Session } from '../game/session';
import { t } from '../i18n';
import {
  cleanCode,
  connectRelay,
  joinerFor,
  openerFor,
  reconnectRelay,
  resumerFor,
  ROOM_CODE,
  shareLink,
} from './relay';

/** 開局後交給 App 的東西：`close` 負責收掉房間或連線 */
export interface OnlineGame {
  /** 客人這條連線現在走中繼還是直連（房主自己的那條不顯示） */
  readonly route?: RouteStore;
  /** 房主：每位客人的連線現在走直連還是中繼 */
  readonly peers?: PeerRoutes;
  /** 客人：斷線時知道多少原因（房主不在／連不上中繼） */
  readonly cause?: ValueStore<LinkCause>;
  /** 房主：自己到中繼的連線是不是斷了（斷了就是房主自己的網路，不是客人） */
  readonly relayDown?: ValueStore<boolean>;
  /** 房號：遊戲中顯示在玩家欄，讓斷線的人找得回來 */
  readonly code: string;
  readonly session: Session;
  /** 這一端的連線（名單與斷線都從這裡看） */
  readonly guest: OnlineGuest;
  /** 房主才有：離線的客人寬限到了要由房主決定（電腦代打或繼續等） */
  readonly host?: Pick<Host<SeatState, GameEvent>, 'takeOver' | 'keepWaiting'>;
  readonly close: () => void;
}

const reasonText = (reason: string): string =>
  (t.online.reasons as Record<string, string>)[reason] ?? t.online.reasons.closed;

interface HostProps {
  readonly relay: string;
  readonly settings: GameSettings;
  /** 每一步的限時（毫秒）；0＝不限時 */
  readonly turnLimitMs: number;
  readonly shuffle: boolean;
  readonly name: string;
  readonly onStarted: (game: OnlineGame) => void;
  readonly onBack: () => void;
}

export function HostLobbyScreen({
  relay,
  settings,
  turnLimitMs,
  shuffle,
  name,
  onStarted,
  onBack,
}: HostProps) {
  const text = t.online;
  const [lobby, setLobby] = useState<HostLobby | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [copied, setCopied] = useState<'no' | 'yes' | 'failed'>('no');
  // 連線拖了一陣子：免費主機休眠後要等約 1 分鐘才醒來
  const [slow, setSlow] = useState(false);
  const state = useLobbyState(lobby);
  // 開局後房間交給 App 管，離開這個畫面時就不要再關掉
  const handedOver = useRef(false);
  const peers = useRef(createPeerRoutes());
  const relayDown = useRef(createValueStore(false));

  useEffect(() => {
    let cancelled = false;
    let opened: HostLobby | null = null;
    void (async () => {
      const connection = await connectRelay(relay, { onSlow: () => setSlow(true) });
      if (cancelled) return connection.ok ? connection.socket.disconnect() : undefined;
      if (!connection.ok) return setError(text.relayFailed);
      saveNickname(name);
      const result = await openHostLobby(
        openerFor(connection.socket, peers.current, reconnectRelay(relay), relayDown.current),
        settings,
        name,
        undefined,
        {
          turnLimitMs,
          // 房主重整頁面後能接回：局面存在這台裝置；一局結束或房主離開時清掉
          persist: (core) => (core ? writeHostSave(core, relay) : clearHostSave()),
        },
      );
      if (cancelled) {
        if (result.ok) result.lobby.close();
        return;
      }
      if (!result.ok) return setError(reasonText(result.reason));
      opened = result.lobby;
      setLobby(result.lobby);
    })();
    return () => {
      cancelled = true;
      if (!handedOver.current) opened?.close();
    };
  }, [relay, settings, turnLimitMs, name, text]);

  const link = lobby ? shareLink(lobby.code) : '';
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied('yes');
    } catch {
      setCopied('failed');
    }
  };
  const start = async () => {
    if (!lobby || starting) return;
    setStarting(true);
    try {
      const game = await lobby.start(shuffle);
      if (!game) return;
      handedOver.current = true;
      onStarted({
        peers: peers.current,
        relayDown: relayDown.current,
        code: lobby.code,
        session: game.session,
        guest: game.guest,
        host: game.host,
        close: () => lobby.close(),
      });
    } catch {
      setStarting(false);
      setError(text.reasons.closed);
    }
  };
  const humans = 1 + (state?.guests ?? 0);

  return (
    <main className="setup">
      <div className="setup-body">
        <h1>{text.host.heading}</h1>
        {error ? (
          <p role="alert">{error}</p>
        ) : !lobby ? (
          <>
            <p role="status">{text.host.connecting}</p>
            {slow && <p role="status">{text.relaySlow}</p>}
          </>
        ) : (
          <>
            <p>{text.host.codeHelp}</p>
            <p className="room-code" aria-label={text.host.code}>
              {lobby.code}
            </p>
            <p className="room-link">
              <input
                readOnly
                value={link}
                aria-label={text.host.link}
                onFocus={(e) => e.target.select()}
              />
              <button type="button" onClick={() => void copy()}>
                {copied === 'yes' ? text.host.copied : text.host.copy}
              </button>
            </p>
            {copied === 'failed' && <p role="status">{text.host.copyFailed}</p>}
            <p role="status" className="room-guests">
              {text.host.guests(state?.guests ?? 0, state?.capacity ?? 0)}
            </p>
            <ol className="room-players" aria-label={text.host.who}>
              {(state?.names ?? []).map((who, i) => (
                <li key={i}>
                  {who}
                  {i === 0 && text.host.you}
                </li>
              ))}
            </ol>
            <p>{text.host.startHelp(humans, settings.playerCount)}</p>
          </>
        )}
      </div>
      <footer className="setup-actions">
        {lobby && !error && (
          <button
            type="button"
            className="primary"
            disabled={starting}
            onClick={() => void start()}
          >
            {starting ? text.host.starting : text.host.start}
          </button>
        )}
        <button type="button" onClick={onBack}>
          {text.host.cancel}
        </button>
      </footer>
    </main>
  );
}

interface ResumeProps {
  readonly relay: string;
  readonly save: HostSave;
  readonly onResumed: (game: OnlineGame) => void;
  /** 接不回來（或房主放棄）：存檔已經清掉，回開局畫面 */
  readonly onBack: () => void;
}

/** 房主重整頁面後接回自己的房間：連中繼、用金鑰接管房間、還原局面，客人會自己重連 */
export function ResumeHostScreen({ relay, save, onResumed, onBack }: ResumeProps) {
  const text = t.online;
  const [failure, setFailure] = useState<'relay' | 'gone' | 'broken' | null>(null);
  const [slow, setSlow] = useState(false);
  const [attempt, setAttempt] = useState(0);
  // 畫面還在不在：離開畫面後才完成的接回要收掉。（開發模式的 StrictMode 會把效果跑兩次，
  // 所以不能用「效果被清掉」判斷離開，也不能讓同一次嘗試跑兩遍——第二遍會把第一遍剛接回的房間關掉）
  const alive = useRef(true);
  const ran = useRef(-1);
  const resumed = useRef(onResumed);
  useEffect(() => {
    alive.current = true;
    resumed.current = onResumed;
    return () => {
      alive.current = false;
    };
  }, [onResumed]);

  useEffect(() => {
    if (ran.current === attempt) return;
    ran.current = attempt;
    void (async () => {
      const connection = await connectRelay(relay, { onSlow: () => setSlow(true) });
      if (!alive.current) return connection.ok ? connection.socket.disconnect() : undefined;
      if (!connection.ok) return setFailure('relay'); // 網路還沒回來：存檔還在，可以再試
      const peers = createPeerRoutes();
      const relayDown = createValueStore(false);
      const result = await resumeHostGame(
        resumerFor(
          connection.socket,
          save.code,
          save.hostKey,
          peers,
          reconnectRelay(relay),
          relayDown,
        ),
        save,
        undefined,
        { persist: (core) => (core ? writeHostSave(core, relay) : clearHostSave()) },
      );
      if (!result.ok) {
        connection.socket.disconnect();
        if (!alive.current) return;
        // 房間已經不在（超過保留時間、中繼重啟）或存檔不合：回不去了，把存檔清掉
        if (result.reason === 'closed') return setFailure('relay');
        clearHostSave();
        return setFailure(result.reason === 'broken' ? 'broken' : 'gone');
      }
      const { game } = result;
      if (!alive.current) return game.close();
      resumed.current({
        peers,
        relayDown,
        code: save.code,
        session: game.session,
        guest: game.guest,
        host: game.host,
        close: game.close,
      });
    })();
  }, [relay, save, attempt]);

  return (
    <main className="setup">
      <div className="setup-body">
        <h1>{text.resume.heading}</h1>
        {failure === null ? (
          <>
            <p role="status">{text.resume.connecting(save.code)}</p>
            {slow && <p role="status">{text.relaySlow}</p>}
          </>
        ) : (
          <p role="alert">{failure === 'relay' ? text.relayFailed : text.resume[failure]}</p>
        )}
      </div>
      <footer className="setup-actions">
        {failure === 'relay' && (
          <button
            type="button"
            className="primary"
            onClick={() => {
              setFailure(null);
              setSlow(false);
              setAttempt((n) => n + 1);
            }}
          >
            {text.resume.retry}
          </button>
        )}
        <button type="button" onClick={onBack}>
          {text.resume.back}
        </button>
      </footer>
    </main>
  );
}

function useLobbyState(lobby: HostLobby | null): LobbyState | null {
  // 大廳每次有人進出就通知一次；重畫時再讀最新的狀態
  const [, bump] = useState(0);
  useEffect(() => lobby?.subscribe(() => bump((n) => n + 1)), [lobby]);
  return lobby?.getState() ?? null;
}

interface JoinProps {
  readonly relay: string;
  readonly initialCode: string;
  readonly initialName: string;
  readonly onJoined: (game: OnlineGame) => void;
  readonly onBack: () => void;
}

export function JoinScreen({ relay, initialCode, initialName, onJoined, onBack }: JoinProps) {
  const text = t.online;
  const [code, setCode] = useState(initialCode);
  const [name, setName] = useState(initialName);
  const [phase, setPhase] = useState<'form' | 'connecting' | 'waiting'>('form');
  const [slow, setSlow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // 離開畫面時要收掉進行到一半的連線（開局後由 App 接手）
  const pending = useRef<{ close: () => void } | null>(null);
  const handedOver = useRef(false);
  useEffect(
    () => () => {
      if (!handedOver.current) pending.current?.close();
    },
    [],
  );

  const join = async () => {
    if (phase !== 'form' || !ROOM_CODE.test(code)) return;
    setError(null);
    setPhase('connecting');
    setSlow(false);
    const connection = await connectRelay(relay, { onSlow: () => setSlow(true) });
    if (!connection.ok) {
      setPhase('form');
      return setError(text.relayFailed);
    }
    saveNickname(name);
    const route = createRouteStore();
    const cause = createValueStore<LinkCause>('unknown');
    const joined = await joinLobby(joinerFor(connection.socket, code, route), name);
    if (!joined.ok) {
      setPhase('form');
      return setError(reasonText(joined.reason));
    }
    let keeper: { stop(): void } | null = null;
    const closeAll = () => {
      keeper?.stop();
      joined.guest.close();
    };
    pending.current = { close: closeAll };
    setPhase('waiting');
    const ready = await joined.ready;
    if (!ready.ok) {
      pending.current = null;
      setPhase('form');
      return setError(reasonText(ready.reason));
    }
    handedOver.current = true;
    rememberSeat(joined.guest, relay, code, name);
    // 開局之後連線意外斷掉：自動重連，用同一張憑證接回座位
    keeper = keepConnected(joined.guest, {
      timers: browserDeps().timers,
      connect: () => reconnectOnce(relay, code, route, cause),
    });
    onJoined({ route, cause, code, session: ready.session, guest: joined.guest, close: closeAll });
  };

  return (
    <main className="setup">
      <div className="setup-body">
        <h1>{text.join.heading}</h1>
        <label className="room-nickname">
          {text.join.nickname}
          <input
            value={name}
            maxLength={16}
            autoComplete="nickname"
            disabled={phase !== 'form'}
            aria-describedby="join-nickname-help"
            onChange={(e) => setName(limitName(e.target.value))}
            onKeyDown={(e) => e.key === 'Enter' && void join()}
          />
          <small id="join-nickname-help">{text.join.nicknameHelp}</small>
        </label>
        <label className="room-code-input">
          {text.join.code}
          <input
            value={code}
            inputMode="text"
            autoCapitalize="characters"
            autoComplete="off"
            maxLength={5}
            disabled={phase !== 'form'}
            aria-describedby="code-help"
            onChange={(e) => setCode(cleanCode(e.target.value))}
            onKeyDown={(e) => e.key === 'Enter' && void join()}
          />
        </label>
        <p id="code-help">{text.join.codeHelp}</p>
        {error && <p role="alert">{error}</p>}
        {phase === 'connecting' && <p role="status">{text.join.connecting}</p>}
        {phase === 'connecting' && slow && <p role="status">{text.relaySlow}</p>}
        {phase === 'waiting' && <p role="status">{text.join.waiting}</p>}
      </div>
      <footer className="setup-actions">
        {phase === 'form' && (
          <button
            type="button"
            className="primary"
            disabled={!ROOM_CODE.test(code)}
            onClick={() => void join()}
          >
            {text.join.connect}
          </button>
        )}
        <button type="button" onClick={onBack}>
          {phase === 'waiting' ? text.join.leave : text.back}
        </button>
      </footer>
    </main>
  );
}

/** 入座後把座位憑證記在這台裝置：誤按上一頁或關掉分頁之後，開局畫面能「回到房間」 */
function rememberSeat(guest: OnlineGuest, relay: string, code: string, name: string): void {
  const { token } = guest.getState();
  if (token) writeGuestSave({ code, name, token }, relay);
}

/** 房主離開（房主重整中）時，每隔多久再試一次、最多等多久；暫訂，接近房主的保留時間（約 2 分鐘）再多一點 */
const REJOIN_RETRY_MS = 3000;
const REJOIN_WAIT_MS = 3 * 60 * 1000;

interface RejoinProps {
  readonly relay: string;
  readonly save: GuestSave;
  readonly onJoined: (game: OnlineGame) => void;
  /** 回不去（或玩家放棄）：存檔已經清掉，回開局畫面 */
  readonly onBack: () => void;
}

/** 房客誤離頁面後回到房間：連中繼、用原來的座位憑證進同一個房間，畫面自動重連 */
export function RejoinScreen({ relay, save, onJoined, onBack }: RejoinProps) {
  const text = t.online;
  const [failure, setFailure] = useState<'relay' | 'gone' | 'denied' | null>(null);
  const [hostAway, setHostAway] = useState(false);
  const [slow, setSlow] = useState(false);
  const [attempt, setAttempt] = useState(0);
  // 同 ResumeHostScreen：StrictMode 會把效果跑兩次，用 ref 判斷畫面還在不在、同一次嘗試只跑一遍
  const alive = useRef(true);
  const ran = useRef(-1);
  const joinedRef = useRef(onJoined);
  const closer = useRef<{ close: () => void } | null>(null);
  const handedOver = useRef(false);
  useEffect(() => {
    alive.current = true;
    joinedRef.current = onJoined;
    return () => {
      alive.current = false;
    };
  }, [onJoined]);
  // 離開畫面時收掉進行到一半的連線
  useEffect(
    () => () => {
      if (!handedOver.current) closer.current?.close();
    },
    [],
  );

  useEffect(() => {
    if (ran.current === attempt) return;
    ran.current = attempt;
    const { timers } = browserDeps();
    const route = createRouteStore();
    const cause = createValueStore<LinkCause>('unknown');
    const sleep = (ms: number) => new Promise<void>((done) => timers.set(done, ms));
    void (async () => {
      const startedAt = Date.now();
      while (alive.current) {
        const connection = await connectRelay(relay, { onSlow: () => setSlow(true) });
        if (!alive.current) return connection.ok ? connection.socket.disconnect() : undefined;
        if (connection.ok) {
          const joined = await joinLobby(
            joinerFor(connection.socket, save.code, route),
            save.name,
            {
              token: save.token,
            },
          );
          if (!alive.current) {
            if (joined.ok) joined.guest.close();
            else connection.socket.disconnect();
            return;
          }
          if (joined.ok) {
            let keeper: { stop(): void } | null = null;
            const closeAll = () => {
              keeper?.stop();
              joined.guest.close();
            };
            closer.current = { close: closeAll };
            const ready = await joined.ready;
            if (!alive.current) return closeAll();
            if (ready.ok) {
              handedOver.current = true;
              rememberSeat(joined.guest, relay, save.code, save.name);
              keeper = keepConnected(joined.guest, {
                timers,
                connect: () => reconnectOnce(relay, save.code, route, cause),
              });
              return joinedRef.current({
                route,
                cause,
                code: save.code,
                session: ready.session,
                guest: joined.guest,
                close: closeAll,
              });
            }
            closer.current = null;
            joined.guest.close();
            if (ready.reason === 'denied') {
              clearGuestSave(undefined, save.code);
              return setFailure('denied');
            }
          } else {
            connection.socket.disconnect();
            // 房間不在了：回不去，存檔清掉。房主重整中（host-away）或其他暫時的狀況：稍後再試
            if (joined.reason === 'no-room') {
              clearGuestSave(undefined, save.code);
              return setFailure('gone');
            }
            if (joined.reason === 'forbidden' || joined.reason === 'bad-request') {
              clearGuestSave(undefined, save.code);
              return setFailure('gone');
            }
            setHostAway(joined.reason === 'host-away');
          }
        }
        if (Date.now() - startedAt > REJOIN_WAIT_MS) return setFailure('relay');
        await sleep(REJOIN_RETRY_MS);
      }
    })();
  }, [relay, save, attempt]);

  return (
    <main className="setup">
      <div className="setup-body">
        <h1>{text.rejoin.heading}</h1>
        {failure === null ? (
          <>
            <p role="status">{text.rejoin.connecting(save.code)}</p>
            {hostAway && <p role="status">{text.rejoin.hostAway}</p>}
            {slow && <p role="status">{text.relaySlow}</p>}
          </>
        ) : (
          <p role="alert">{failure === 'relay' ? text.relayFailed : text.rejoin[failure]}</p>
        )}
      </div>
      <footer className="setup-actions">
        {failure === 'relay' && (
          <button
            type="button"
            className="primary"
            onClick={() => {
              setFailure(null);
              setSlow(false);
              setAttempt((n) => n + 1);
            }}
          >
            {text.rejoin.retry}
          </button>
        )}
        <button type="button" onClick={onBack}>
          {text.rejoin.back}
        </button>
      </footer>
    </main>
  );
}

/** 重連一次：連中繼、進同一個房間。房間不在了（房主離開或房號失效）就不用再試 */
async function reconnectOnce(
  relay: string,
  code: string,
  route: RouteStore,
  cause: ValueStore<LinkCause>,
): Promise<ReconnectResult> {
  const connection = await connectRelay(relay, { timeoutMs: 10_000 });
  if (!connection.ok) {
    cause.set('network'); // 連不上中繼：多半是自己的網路
    return { kind: 'retry' };
  }
  const joined = await joinerFor(connection.socket, code, route)();
  if (joined.ok) {
    cause.set('unknown');
    return { kind: 'link', link: joined.link };
  }
  connection.socket.disconnect();
  cause.set(joined.reason === 'host-away' ? 'host-away' : 'unknown');
  // 房間不存在（房主走了、房間被關）＝回不去；其他（擁擠、限流、斷了）稍後再試
  return joined.reason === 'no-room' ? { kind: 'gone' } : { kind: 'retry' };
}

/** 連線遊戲中，客人這一端的連線真的結束了（不是暫時斷線）：蓋一層說明，讓玩家回開局畫面 */
export function useConnectionLost(guest: OnlineGuest): boolean {
  const [lost, setLost] = useState(false);
  useEffect(() => {
    const check = () => {
      const { status } = guest.getState();
      setLost(status === 'closed' || status === 'denied');
    };
    check();
    return guest.subscribe(check);
  }, [guest]);
  return lost;
}

/** 名單上每個座位的名字（座位順序）；沒有名字的座位是電腦。名單有變就重畫 */
export function useRoster(guest: OnlineGuest): readonly (string | null)[] {
  return useSyncExternalStore(guest.subscribe, () => guest.getState().roster);
}
