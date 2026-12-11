/**
 * 封存備份（peerhost ADR-0005）：房主把「重播這一局需要的東西」加密後交給客人保管。
 * 客人只拿得到密文；鑰匙另外放（之後由中繼在房主不見時才放行）。
 *
 * 這一層和遊戲型態無關：項目內容一律是呼叫端給的位元組，只有兩種操作——
 * - `append`：接在鏈的後面（日誌型：回合制每提交一步一項）
 * - `checkpoint`：取代之前全部（快照型：即時遊戲每隔一段時間一份，備份量不隨時間成長）
 *
 * 項目串成鏈：每項的認證資料包含「房號等情境字串、流水號、種類、前一項的雜湊」，
 * 所以刪除中間、換掉、重排、拼接到別的房間，開啟時都會被發現。
 * 鏈**尾端**被截掉無法發現（等於客人比較落後），這和房主送到一半就當掉是同一種情況，由接手流程的回退處理。
 *
 * 加密用瀏覽器與 Node 內建的 WebCrypto（AES-GCM 256），沒有新依賴。
 */

/** 能力名稱：房主與客人都有才會傳送備份（見 ADR-0006 的能力旗標） */
export const BACKUP_CAP = 'backup1';

/** 傳給客人、由客人保管的一項密文。除了 `data` 是密文，其餘欄位都是公開的 */
export interface SealedItem {
  readonly seq: number;
  /** a：接在後面；c：快照（取代之前全部，鏈從這裡重新開始） */
  readonly kind: 'a' | 'c';
  /** 前一項的雜湊；快照是空字串 */
  readonly prev: string;
  readonly iv: string;
  readonly data: string;
}

/** 瀏覽器與 Node 的 WebCrypto 中這裡用到的最小部分（這個套件不依賴 DOM 型別） */
export interface CryptoLike {
  getRandomValues(array: Uint8Array): Uint8Array;
  readonly subtle: {
    importKey(
      format: 'raw',
      key: Uint8Array,
      algorithm: string,
      extractable: boolean,
      usages: string[],
    ): Promise<unknown>;
    encrypt(
      algorithm: { name: string; iv: Uint8Array; additionalData: Uint8Array },
      key: unknown,
      data: Uint8Array,
    ): Promise<ArrayBuffer>;
    decrypt(
      algorithm: { name: string; iv: Uint8Array; additionalData: Uint8Array },
      key: unknown,
      data: Uint8Array,
    ): Promise<ArrayBuffer>;
    digest(algorithm: string, data: Uint8Array): Promise<ArrayBuffer>;
  };
}

interface TextCodec {
  encode(text: string): Uint8Array;
}
interface Base64Globals {
  btoa(text: string): string;
  atob(text: string): string;
  crypto?: CryptoLike;
  TextEncoder: new () => TextCodec;
}
const g = globalThis as unknown as Base64Globals;

export const toBase64 = (bytes: Uint8Array): string => {
  let text = '';
  for (const byte of bytes) text += String.fromCharCode(byte);
  return g.btoa(text);
};

export const fromBase64 = (text: string): Uint8Array => {
  const raw = g.atob(text);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
};

const utf8 = (text: string): Uint8Array => new g.TextEncoder().encode(text);

const defaultCrypto = (): CryptoLike => {
  if (!g.crypto) throw new Error('這個環境沒有 WebCrypto，請傳入 crypto');
  return g.crypto;
};

/** 產生一把新的備份鑰匙（256 位元，base64 文字，方便存放與交給中繼託管） */
export function generateBackupKey(crypto: CryptoLike = defaultCrypto()): string {
  return toBase64(crypto.getRandomValues(new Uint8Array(32)));
}

/** 產生接手憑證（隨機 256 位元，base64）：房主把它交給客人，中繼只存它的雜湊 */
export const generateClaimSecret = (crypto: CryptoLike = defaultCrypto()): string =>
  toBase64(crypto.getRandomValues(new Uint8Array(32)));

const hex = (bytes: Uint8Array): string =>
  [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');

/** 接手憑證的雜湊（SHA-256，小寫十六進位 64 字元）：託管鑰匙時交給中繼，接手時中繼比對憑證 */
export async function hashClaimSecret(
  secret: string,
  crypto: CryptoLike = defaultCrypto(),
): Promise<string> {
  return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', utf8(secret))));
}

const importKey = (crypto: CryptoLike, key: string, usage: 'encrypt' | 'decrypt') => {
  const raw = fromBase64(key);
  if (raw.length !== 32) throw new RangeError('備份鑰匙必須是 256 位元');
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, [usage]);
};

/** 前一項的雜湊：只取前 16 位元組（128 位元）就夠防串改 */
async function chainHash(crypto: CryptoLike, item: SealedItem): Promise<string> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    utf8(`${item.seq}|${item.kind}|${item.prev}|${item.iv}|${item.data}`),
  );
  return toBase64(new Uint8Array(digest).slice(0, 16));
}

const aad = (ctx: string, seq: number, kind: string, prev: string): Uint8Array =>
  utf8(`${ctx}|${seq}|${kind}|${prev}`);

export interface BackupWriterOptions {
  /** 備份鑰匙（`generateBackupKey`） */
  readonly key: string;
  /** 情境字串（例如房號）：綁進認證資料，密文不能拼到別的房間 */
  readonly ctx: string;
  readonly crypto?: CryptoLike;
  /** 從既有的鏈接著寫（房主還原或換人之後）；沒給就從頭開始 */
  readonly continueFrom?: readonly SealedItem[];
}

export interface BackupWriter {
  append(bytes: Uint8Array): Promise<SealedItem>;
  checkpoint(bytes: Uint8Array): Promise<SealedItem>;
}

/**
 * 寫入端。呼叫會排隊依序處理（加密是非同步的，但項目的順序一定和呼叫順序一致）。
 */
export function createBackupWriter(options: BackupWriterOptions): BackupWriter {
  const crypto = options.crypto ?? defaultCrypto();
  const last = options.continueFrom?.at(-1);
  let seq = last ? last.seq + 1 : 0;
  let tail: Promise<string> | null = last ? chainHash(crypto, last) : null;
  let queue: Promise<unknown> = Promise.resolve();

  const seal = (kind: 'a' | 'c', bytes: Uint8Array): Promise<SealedItem> => {
    const run = async (): Promise<SealedItem> => {
      const prev = kind === 'c' ? '' : ((await tail) ?? '');
      const mySeq = seq++;
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const cipher = await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv, additionalData: aad(options.ctx, mySeq, kind, prev) },
        await importKey(crypto, options.key, 'encrypt'),
        bytes,
      );
      const item: SealedItem = {
        seq: mySeq,
        kind,
        prev,
        iv: toBase64(iv),
        data: toBase64(new Uint8Array(cipher)),
      };
      tail = chainHash(crypto, item);
      return item;
    };
    const result = queue.then(run, run);
    queue = result.catch(() => undefined);
    return result;
  };

  return {
    append: (bytes) => seal('a', bytes),
    checkpoint: (bytes) => seal('c', bytes),
  };
}

export type OpenFailure =
  /** 項目不連續、順序不對、前一項雜湊對不上（被刪、被換、被重排） */
  | 'broken-chain'
  /** 解不開（鑰匙不對、內容被改、拼到別的房間） */
  | 'bad-seal'
  | 'empty';

export type OpenResult =
  | { readonly ok: true; readonly items: readonly Uint8Array[]; readonly lastSeq: number }
  | { readonly ok: false; readonly reason: OpenFailure };

export interface OpenBackupOptions {
  readonly key: string;
  readonly ctx: string;
  readonly items: readonly SealedItem[];
  readonly crypto?: CryptoLike;
}

/**
 * 開啟一串密文：驗證鏈、解密，回傳**最後一份快照起**的所有項目（沒有快照就是從頭）。
 * 任何一項有問題就整串失敗，不回傳一半。
 */
export async function openBackup(options: OpenBackupOptions): Promise<OpenResult> {
  const crypto = options.crypto ?? defaultCrypto();
  const all = options.items;
  let start = 0;
  all.forEach((item, i) => {
    if (item.kind === 'c') start = i;
  });
  const chain = all.slice(start);
  if (chain.length === 0) return { ok: false, reason: 'empty' };

  const first = chain[0]!;
  if (first.kind === 'a' ? first.seq !== 0 || first.prev !== '' : first.prev !== '') {
    return { ok: false, reason: 'broken-chain' };
  }
  for (let i = 1; i < chain.length; i++) {
    const item = chain[i]!;
    const before = chain[i - 1]!;
    if (item.seq !== before.seq + 1 || item.prev !== (await chainHash(crypto, before))) {
      return { ok: false, reason: 'broken-chain' };
    }
  }

  let key: unknown;
  try {
    key = await importKey(crypto, options.key, 'decrypt');
  } catch {
    return { ok: false, reason: 'bad-seal' };
  }
  const items: Uint8Array[] = [];
  for (const item of chain) {
    try {
      const plain = await crypto.subtle.decrypt(
        {
          name: 'AES-GCM',
          iv: fromBase64(item.iv),
          additionalData: aad(options.ctx, item.seq, item.kind, item.prev),
        },
        key,
        fromBase64(item.data),
      );
      items.push(new Uint8Array(plain));
    } catch {
      return { ok: false, reason: 'bad-seal' };
    }
  }
  return { ok: true, items, lastSeq: chain.at(-1)!.seq };
}

/**
 * 不需要鑰匙就能做的檢查：這一串密文的形狀合理（欄位型別、流水號連續、前一項雜湊對得上）。
 * 客人收到房主送來的鏈時用，擋掉明顯的亂資料；內容有沒有被動過要開啟時才知道。
 */
export async function chainLooksValid(
  items: readonly SealedItem[],
  crypto: CryptoLike = defaultCrypto(),
): Promise<boolean> {
  for (let i = 0; i < items.length; i++) {
    const item = items[i]!;
    if (
      !Number.isInteger(item.seq) ||
      (item.kind !== 'a' && item.kind !== 'c') ||
      typeof item.prev !== 'string' ||
      typeof item.iv !== 'string' ||
      typeof item.data !== 'string'
    ) {
      return false;
    }
    if (i === 0) continue;
    const before = items[i - 1]!;
    if (item.seq !== before.seq + 1) return false;
    if (item.kind === 'a' && item.prev !== (await chainHash(crypto, before))) return false;
  }
  return true;
}
