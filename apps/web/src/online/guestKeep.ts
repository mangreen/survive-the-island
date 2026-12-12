/**
 * 客人這一端「撐住連線」的全部邏輯：記座位憑證與替房主保管的備份、斷線自動重連，
 * 重連時發現房主不見了，就試著接手成為新房主（房主換人，ADR-0008）。
 * 加入房間（JoinScreen）和回到房間（RejoinScreen）共用。
 */
import { createClaimPacer, type TakeOverFailure } from '@sti/peerhost';
import type { OnlineGuest } from '../game/guestPort';
import {
  clearGuestSave,
  GUEST_BACKUP_MAX_ITEMS,
  writeGuestSave,
  type GuestSaveCore,
} from '../game/guestSave';
import { clearHostSave, writeHostSave } from '../game/hostSave';
import { browserDeps } from '../game/lobby';
import { becomeHost } from '../game/migration';
import { keepConnected, type ReconnectResult } from '../game/reconnect';
import type { OnlineGame } from './onlineGame';
import { createPeerRoutes } from './peerRoutes';
import { claimerFor, connectRelay, escrowFor, joinerFor, reconnectRelay } from './relay';
import { createValueStore, type LinkCause, type RouteStore, type ValueStore } from './route';

/** 把座位憑證和（有的話）備份記在這台裝置：重新整理後能回座位，也還能接手 */
export function rememberSeat(
  guest: OnlineGuest,
  relay: string,
  code: string,
  name: string,
): () => void {
  const persist = () => {
    const { token } = guest.getState();
    if (!token) return;
    const claimSecret = guest.claimSecret();
    const items = guest.backup();
    const backup =
      claimSecret && items.length > 0 && items.length <= GUEST_BACKUP_MAX_ITEMS
        ? { items, claimSecret }
        : null;
    writeGuestSave({ code, name, token, ...(backup ? { backup } : {}) }, relay);
  };
  persist();
  return guest.onBackup(persist);
}

export interface KeepGuestArgs {
  readonly relay: string;
  readonly code: string;
  readonly name: string;
  readonly guest: OnlineGuest;
  readonly route: RouteStore;
  readonly cause: ValueStore<LinkCause>;
  /** 接手成功：交出新房主的遊戲（App 換畫面）；回傳之後這裡會收掉舊的客人連線 */
  readonly onPromoted: (game: OnlineGame) => void;
}

export function keepGuest(args: KeepGuestArgs): { stop(): void } {
  const { relay, code, name, guest } = args;
  const forgetBackup = rememberSeat(guest, relay, code, name);
  const { timers } = browserDeps();
  const pacer = createClaimPacer(Date.now, Math.floor(Math.random() * 3000));

  /** 房主不見時試著接手；回傳 true＝已成為房主（連線交給新房主，這裡不要再收） */
  const tryTakeOver = async (): Promise<boolean> => {
    const { token } = guest.getState();
    const claimSecret = guest.claimSecret();
    const sealed = guest.backup();
    if (!token || !claimSecret || sealed.length === 0 || !pacer.due()) return false;
    // 加入失敗時 `joinRelayRoom` 已經把那條連線斷了：接手另外開一條新的
    const connection = await connectRelay(relay, { timeoutMs: 10_000 });
    if (!connection.ok) return false;
    const { socket } = connection;
    const peers = createPeerRoutes();
    const relayDown = createValueStore(false);
    const demoted = createValueStore<GuestSaveCore | null>(null);
    let own: OnlineGuest | null = null;
    const result = await becomeHost({
      claim: claimerFor(socket, code, peers, reconnectRelay(relay), relayDown, () => {
        const seat = own?.getState().token;
        if (seat) demoted.set({ code, name, token: seat });
      }),
      escrow: escrowFor(socket),
      code,
      name,
      token,
      claimSecret,
      sealed,
      deps: browserDeps(),
      persist: (core) => (core ? writeHostSave(core, relay) : clearHostSave()),
    });
    if (!result.ok) {
      socket.disconnect();
      pacer.result(
        result.reason === 'broken' ? 'bad-backup' : (result.reason as TakeOverFailure),
        result.retryAfterMs,
      );
      return false;
    }
    const { game } = result;
    own = game.guest;
    pacer.reset();
    forgetBackup();
    clearGuestSave(undefined, code);
    args.onPromoted({
      peers,
      relayDown,
      code,
      session: game.session,
      guest: game.guest,
      host: game.host,
      demoted,
      promoted: true,
      close: game.close,
    });
    // 已經是房主了：舊的客人連線收掉（不收會一直想重連）
    guest.close();
    return true;
  };

  const keeper = keepConnected(guest, {
    timers,
    connect: () => reconnectOnce(relay, code, args.route, args.cause, tryTakeOver),
  });
  return {
    stop: () => {
      keeper.stop();
      forgetBackup();
      guest.close();
    },
  };
}

/** 重連一次：連中繼、進同一個房間。房主不見時，若手上有備份就改試接手 */
export async function reconnectOnce(
  relay: string,
  code: string,
  route: RouteStore,
  cause: ValueStore<LinkCause>,
  takeOver?: () => Promise<boolean>,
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
  if (joined.reason === 'host-away' && takeOver && (await takeOver())) {
    return { kind: 'handled' };
  }
  connection.socket.disconnect();
  cause.set(joined.reason === 'host-away' ? 'host-away' : 'unknown');
  // 房間不存在（房主走了、房間被關）＝回不去；其他（擁擠、限流、斷了）稍後再試
  return joined.reason === 'no-room' ? { kind: 'gone' } : { kind: 'retry' };
}

/** 房主身分被別人接手時的處理：記下自己座位的憑證，通知畫面降級成客人 */
export function replacedBy(
  store: ValueStore<GuestSaveCore | null>,
  guest: () => OnlineGuest | null,
  code: () => string,
  name: string,
): () => void {
  return () => {
    const token = guest()?.getState().token;
    if (token) store.set({ code: code(), name, token });
  };
}
