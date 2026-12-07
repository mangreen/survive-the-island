/**
 * 連線層：身分、憑證、接回、協定版本。遊戲無關，**訊息內容完全不透明**——
 * 遊戲照自己的協定（任何 JSON）收發，這一層只管「誰連上來了、是不是同一個人回來」。
 * 輪替制遊戲套件（host.ts、guest.ts）建在它上面，king-of-tokyo 這類自有協定的遊戲可以直接用它。
 */
import type { Link } from './link';

/** 玩家身分：座位號碼或任何字串，由遊戲決定 */
export type PeerId = string | number;

export type DenyReason = 'full' | 'bad-token' | 'bad-version' | 'bad-message';

/** 客人 → 房主 */
export type ToHub =
  /** 打招呼：沒帶憑證就領一個新身分；帶了就接回原來的 */
  | { readonly t: 'hello'; readonly v: number; readonly token?: string }
  | { readonly t: 'msg'; readonly body: unknown };

/** 房主 → 客人 */
export type FromHub<Body> =
  | { readonly t: 'hi'; readonly id: PeerId; readonly token: string; readonly resumed: boolean }
  | { readonly t: 'denied'; readonly reason: DenyReason }
  | { readonly t: 'msg'; readonly body: Body };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

// ---------- 房主端 ----------

export interface HubOptions {
  /** 協定版本；客人打招呼時版本不同就拒絕 */
  readonly version: number;
  /** 憑證由呼叫端用安全亂數產生（peerhost 自己不抽） */
  readonly newToken: () => string;
  /** 新客人（沒有憑證）要領什麼身分；`taken` 是已經有人領走的；回傳 null 代表滿了 */
  readonly admit: (taken: ReadonlySet<PeerId>) => PeerId | null;
  /** 客人入座（`resumed` 代表是帶著憑證回來的）。這時可以開始送訊息給他 */
  readonly onJoin: (id: PeerId, resumed: boolean) => void;
  readonly onMessage: (id: PeerId, body: unknown) => void;
  /** 連線斷了；身分與憑證仍保留，客人可以帶憑證回來 */
  readonly onLeave?: (id: PeerId) => void;
}

export interface Hub<Out> {
  attach(link: Link<ToHub, FromHub<Out>>): void;
  /** 送給某個身分；他目前沒連線就丟掉，回傳有沒有送出 */
  send(id: PeerId, body: Out): boolean;
  /** 目前連線中的身分 */
  connected(): PeerId[];
  close(): void;
}

export function createHub<Out>(options: HubOptions): Hub<Out> {
  type HubLink = Link<ToHub, FromHub<Out>>;
  let closed = false;
  const tokens = new Map<PeerId, string>();
  const links = new Map<PeerId, HubLink>();
  const idOf = new Map<HubLink, PeerId>();

  function hello(link: HubLink, version: unknown, token: unknown) {
    if (version !== options.version) return void link.send({ t: 'denied', reason: 'bad-version' });
    let id: PeerId | null;
    let resumed = false;
    if (token !== undefined) {
      if (typeof token !== 'string') return void link.send({ t: 'denied', reason: 'bad-message' });
      id = [...tokens].find(([, t]) => t === token)?.[0] ?? null;
      if (id === null) return void link.send({ t: 'denied', reason: 'bad-token' });
      resumed = true;
      links.get(id)?.close(); // 同一個身分只留最新的連線
    } else {
      id = options.admit(new Set(tokens.keys()));
      if (id === null) return void link.send({ t: 'denied', reason: 'full' });
      tokens.set(id, options.newToken());
    }
    links.set(id, link);
    idOf.set(link, id);
    link.send({ t: 'hi', id, token: tokens.get(id)!, resumed });
    options.onJoin(id, resumed);
  }

  return {
    attach(link) {
      link.onMessage((message) => {
        if (closed || !isRecord(message)) return;
        const id = idOf.get(link);
        if (id === undefined) {
          // 還沒打招呼的連線，除了 hello 什麼都不理
          if (message['t'] === 'hello') hello(link, message['v'], message['token']);
        } else if (message['t'] === 'msg') {
          options.onMessage(id, message['body']);
        }
      });
      link.onClose(() => {
        const id = idOf.get(link);
        idOf.delete(link);
        if (id !== undefined && links.get(id) === link) {
          links.delete(id);
          options.onLeave?.(id);
        }
      });
    },
    send: (id, body) => {
      const link = links.get(id);
      link?.send({ t: 'msg', body });
      return link !== undefined;
    },
    connected: () => [...links.keys()],
    close() {
      closed = true;
      for (const link of links.values()) link.close();
    },
  };
}

// ---------- 客人端 ----------

export type PeerStatus = 'connecting' | 'ready' | 'denied' | 'closed';

export interface PeerClient<In, Out> {
  readonly status: PeerStatus;
  readonly denied: DenyReason | null;
  readonly id: PeerId | null;
  /** 房主發的憑證；存起來斷線後帶著它可以接回原來的身分 */
  readonly token: string | null;
  readonly resumed: boolean;
  /** 還沒 ready 時送出會被丟掉，回傳 false */
  send(body: Out): boolean;
  /** 收到房主的訊息 */
  onMessage(handler: (body: In) => void): void;
  /** 狀態改變（含已經入座、被拒、斷線） */
  onStatus(handler: () => void): void;
  close(): void;
}

export interface PeerClientOptions {
  readonly version: number;
  readonly token?: string;
}

export function createPeerClient<In, Out>(
  link: Link<FromHub<In>, ToHub>,
  options: PeerClientOptions,
): PeerClient<In, Out> {
  const messageHandlers: ((body: In) => void)[] = [];
  const statusHandlers: (() => void)[] = [];
  const state = {
    status: 'connecting' as PeerStatus,
    denied: null as DenyReason | null,
    id: null as PeerId | null,
    token: options.token ?? null,
    resumed: false,
  };
  const changed = () => {
    for (const handler of statusHandlers) handler();
  };

  link.onMessage((message) => {
    if (message.t === 'hi') {
      Object.assign(state, {
        status: 'ready',
        id: message.id,
        token: message.token,
        resumed: message.resumed,
      });
      changed();
    } else if (message.t === 'denied') {
      Object.assign(state, { status: 'denied', denied: message.reason });
      changed();
    } else if (state.status === 'ready') {
      for (const handler of messageHandlers) handler(message.body);
    }
  });
  link.onClose(() => {
    state.status = 'closed';
    changed();
  });
  link.send(
    options.token === undefined
      ? { t: 'hello', v: options.version }
      : { t: 'hello', v: options.version, token: options.token },
  );

  return {
    get status() {
      return state.status;
    },
    get denied() {
      return state.denied;
    },
    get id() {
      return state.id;
    },
    get token() {
      return state.token;
    },
    get resumed() {
      return state.resumed;
    },
    send(body) {
      if (state.status !== 'ready') return false;
      link.send({ t: 'msg', body });
      return true;
    },
    onMessage: (handler) => void messageHandlers.push(handler),
    onStatus: (handler) => void statusHandlers.push(handler),
    close: () => link.close(),
  };
}
