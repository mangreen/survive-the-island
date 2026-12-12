/**
 * 房主換人（ADR-0005）：房主不見之後，客人用接手憑證向中繼取回備份鑰匙，開啟自己保管的密文，
 * 還原成房主的快照，成為新房主。這個檔只做「連線與備份」這一段；怎麼用快照建房主（`createHost`）、
 * 畫面怎麼換，由遊戲決定。遊戲規則不進 peerhost。
 */
import {
  generateBackupKey,
  generateClaimSecret,
  hashClaimSecret,
  openBackup,
  type CryptoLike,
  type SealedItem,
} from './backup';
import { restoreTurnBackup } from './backup-kit';
import type { HostSnapshot } from './host';
import type { Link } from './link';
import {
  claimRelayRoom,
  escrowBackupKey,
  type RelayDeny,
  type RelayRoom,
  type SocketLike,
} from './relay';

export interface TakeOverOptions<In, Out> {
  /** 已經連上中繼、還沒開房的連線 */
  readonly socket: SocketLike;
  readonly code: string;
  /** 房主交給客人的接手憑證（`guest.claimSecret()`） */
  readonly claimSecret: string;
  /** 客人保管的密文（`guest.backup()`） */
  readonly sealed: readonly SealedItem[];
  /** 新房主金鑰：新房主自己產生（至少 32 字元），取代舊的，舊房主就接不回去 */
  readonly newHostKey: string;
  /** 每位客人連進來（包含原本的客人重連）時呼叫，和 `openRelayRoom` 一樣 */
  readonly onPeer: (link: Link<In, Out>, peer: number) => void;
  /** 綁進備份認證資料的情境字串，必須和房主備份時一樣（房號） */
  readonly ctx?: string;
  readonly crypto?: CryptoLike;
}

export type TakeOverResult<Action> =
  | {
      readonly ok: true;
      /** 已經是這間房的房主（要用 `createHost` 接起來，沒接起來就 `room.close()`） */
      readonly room: RelayRoom;
      /** 備份還原出的快照，直接交給 `createHost` 的 `history`／`restore` */
      readonly snapshot: HostSnapshot<Action>;
    }
  | {
      readonly ok: false;
      /**
       * 中繼的原因，加上：`closed`（連線斷了）、`bad-backup`（拿到鑰匙但密文開不了——
       * 這時已經取得房主身分，房間會被關掉，因為沒有局面可以接）。
       * 常見：`too-early`（房主離開還不夠久，`retryAfterMs` 是還要等多久）、
       * `taken`（別人先接手了，回去當客人）、`host-present`（房主其實回來了）、
       * `no-escrow`／`unsupported`（不能換人，繼續等房主）。
       */
      readonly reason: RelayDeny | 'closed' | 'bad-backup';
      readonly retryAfterMs?: number;
    };

export type TakeOverFailure = Extract<TakeOverResult<unknown>, { ok: false }>['reason'];

/** 向中繼接手、取回鑰匙、開啟備份。成功回傳房間與快照；失敗不會留下半個房主（會關房或根本沒接手） */
export async function takeOverRoom<In, Out, Action>(
  options: TakeOverOptions<In, Out>,
): Promise<TakeOverResult<Action>> {
  const claimed = await claimRelayRoom<In, Out>(
    options.socket,
    { code: options.code, claimSecret: options.claimSecret, hostKey: options.newHostKey },
    options.onPeer,
  );
  if (!claimed.ok) {
    return {
      ok: false,
      reason: claimed.reason,
      ...(claimed.retryAfterMs === undefined ? {} : { retryAfterMs: claimed.retryAfterMs }),
    };
  }
  const opened = await openBackup({
    key: claimed.escrowKey,
    ctx: options.ctx ?? options.code,
    items: options.sealed,
    ...(options.crypto ? { crypto: options.crypto } : {}),
  }).catch(() => null);
  const snapshot = opened?.ok ? restoreTurnBackup<Action>(opened.items) : null;
  if (!snapshot) {
    // 已經取得房主身分，但沒有局面可以接：關房，不要留一間沒人管的房
    claimed.room.close();
    return { ok: false, reason: 'bad-backup' };
  }
  return { ok: true, room: claimed.room, snapshot };
}

/**
 * 房主（開房後、或換人後的新房主）產生新的備份鑰匙與接手憑證，並把它們託管到中繼。
 * 成功回傳要交給 `createHost` 的 `backup.key`／`backup.claimSecret`；中繼沒開換人（`unsupported`）
 * 或連線斷了就失敗，這時遊戲照舊（不開備份，等房主接回）。
 */
export async function startEscrow(
  socket: SocketLike,
  crypto?: CryptoLike,
): Promise<
  | { readonly ok: true; readonly key: string; readonly claimSecret: string }
  | { readonly ok: false; readonly reason: RelayDeny | 'closed' }
> {
  const key = generateBackupKey(crypto);
  const claimSecret = generateClaimSecret(crypto);
  const claimHash = await hashClaimSecret(claimSecret, crypto);
  const result = await escrowBackupKey(socket, { key, claimHash });
  return result.ok ? { ok: true, key, claimSecret } : result;
}

/**
 * 客人什麼時候該去試接手：房主不見之後每次重連都會聽到 `host-away`，但不是每次都該去敲中繼。
 * 第一次馬上試（中繼會回還要等多久），之後照中繼說的時間再試；不能換人（沒託管、沒開）就不再試；
 * 被別人搶先（`taken`）或房主回來就等下一輪。純計算，時鐘由呼叫端傳進來。
 */
export interface ClaimPacer {
  /** 現在可以去試嗎 */
  due(): boolean;
  /** 試過了，結果是：回報給它決定下次什麼時候再試 */
  result(reason: TakeOverFailure, retryAfterMs?: number): void;
  /** 房主回來了、或已經換人完成：重新開始 */
  reset(): void;
}

export function createClaimPacer(now: () => number, jitterMs = 0): ClaimPacer {
  let notBefore = 0;
  let never = false;
  return {
    due: () => !never && now() >= notBefore,
    result(reason, retryAfterMs) {
      if (reason === 'too-early') notBefore = now() + (retryAfterMs ?? 5000) + jitterMs;
      else if (reason === 'no-escrow' || reason === 'unsupported' || reason === 'bad-backup')
        never = true;
      else notBefore = now() + 5000; // taken、host-present、連線問題：晚點再看
    },
    reset() {
      notBefore = 0;
      never = false;
    },
  };
}
