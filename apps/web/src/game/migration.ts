/**
 * 房主換人（ADR-0008）：房主不見之後，持有備份的客人向中繼接手，開啟自己保管的密文，
 * 還原成房主的局面，成為新房主；其他客人自己重連過來。連線與加解密在 peerhost（`takeOverRoom`），
 * 這裡負責「拿備份還原出來的東西建一個房主」，建法和房主重整後接回同一條路（`resumeHostGame`）。
 */
import type { HostSnapshot, SealedItem } from '@sti/peerhost';
import type { RoomSetup } from '@sti/room';
import type { Action } from '@sti/rules';
import type { HostSaveCore } from './hostSave';
import {
  resumeHostGame,
  type EscrowKeys,
  type HostPersist,
  type HostSide,
  type LobbyDeps,
  type ResumeRoom,
  type StartedGame,
} from './lobby';

export interface ClaimInput {
  readonly claimSecret: string;
  readonly sealed: readonly SealedItem[];
  /** 新房主金鑰（這台裝置產生，取代舊的） */
  readonly hostKey: string;
}

/** 向中繼接手並開啟備份（房號與連線已經綁在函式裡）；失敗的原因同 `takeOverRoom` */
export type ClaimRoom = (
  onPeer: (link: HostSide, peer: number) => void,
  input: ClaimInput,
) => Promise<
  | {
      readonly ok: true;
      readonly room: { readonly code: string; close(): void };
      readonly snapshot: HostSnapshot<Action>;
    }
  | { readonly ok: false; readonly reason: string; readonly retryAfterMs?: number }
>;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** 備份裡的開局設定長得像不像（備份是房主寫的，但還是不盲信） */
function asSetup(value: unknown): RoomSetup | null {
  if (!isRecord(value)) return null;
  const { settings, seed, botSeed, seats } = value;
  if (!isRecord(settings) || !Array.isArray(seed) || seed.length !== 4) return null;
  if (typeof botSeed !== 'number' || !Array.isArray(seats) || seats.length < 2) return null;
  return value as unknown as RoomSetup;
}

export type BecomeHostResult =
  | { readonly ok: true; readonly game: StartedGame & { readonly close: () => void } }
  | {
      readonly ok: false;
      /** 中繼的原因（`too-early`、`taken`、`no-escrow`…）加上 `bad-backup`、`broken`（備份套不上） */
      readonly reason: string;
      readonly retryAfterMs?: number;
    };

/**
 * 接手成為房主。`token` 是自己這個座位的憑證（客人存檔裡的那張）：新房主自己的玩家用它回到原座位。
 * 成功回傳和接回房間同一種遊戲物件；失敗不會留下半個房主。
 */
export async function becomeHost(args: {
  readonly claim: ClaimRoom;
  readonly escrow: EscrowKeys;
  readonly code: string;
  readonly name: string;
  readonly token: string;
  readonly claimSecret: string;
  readonly sealed: readonly SealedItem[];
  readonly deps: LobbyDeps;
  readonly persist?: HostPersist;
}): Promise<BecomeHostResult> {
  const { deps } = args;
  const hostKey = deps.hostKey();
  // 接手成功到房主建好之間，先到的客人連線暫存起來
  const early: { link: HostSide; peer: number }[] = [];
  let attach: ((link: HostSide, peer: number) => void) | null = null;
  const claimed = await args.claim(
    (link, peer) => (attach ? attach(link, peer) : early.push({ link, peer })),
    { claimSecret: args.claimSecret, sealed: args.sealed, hostKey },
  );
  if (!claimed.ok) return claimed;
  const { snapshot, room } = claimed;
  const setup = asSetup(snapshot.setup);
  const seat = snapshot.tokens.find(([, token]) => token === args.token)?.[0];
  const meta = isRecord(snapshot.meta) ? snapshot.meta : {};
  const turnLimitMs = typeof meta['turnLimitMs'] === 'number' ? meta['turnLimitMs'] : 0;
  if (!setup || seat === undefined) {
    room.close();
    return { ok: false, reason: 'broken' };
  }
  const core: HostSaveCore = {
    code: args.code,
    hostKey,
    setup,
    seat,
    hostName: args.name,
    turnLimitMs,
    snapshot,
  };
  // 房間已經是自己的了：交給「接回房間」那條路建房主、自己的玩家回原座位、再接暫存的客人
  const already: ResumeRoom = async (onPeer) => {
    attach = onPeer;
    for (const { link, peer } of early.splice(0)) onPeer(link, peer);
    return { ok: true, room };
  };
  const resumed = await resumeHostGame(already, core, deps, {
    ...(args.persist ? { persist: args.persist } : {}),
    escrow: args.escrow,
    takeOver: snapshot.hostSeat ?? null,
  });
  if (!resumed.ok) {
    room.close();
    return { ok: false, reason: resumed.reason };
  }
  return { ok: true, game: resumed.game };
}
