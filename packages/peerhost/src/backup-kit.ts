import type { HostSnapshot } from './host';

/**
 * 輪替制套件的備份項目內容（`backup.ts` 的核心對內容一無所知，這裡才是回合制的格式）。
 * 每一項是「自上一項以來新增的動作」加上「目前的憑證、名單、代打狀態」（這些很小，每次都帶最新的）。
 * 接手的人照順序把動作接起來，取最後一項的憑證等，就是 `HostSnapshot`。
 */
export interface TurnBackupItem<Action> {
  /** 這一項的動作從日誌第幾個開始（必須剛好接在前面所有項目之後） */
  readonly from: number;
  readonly actions: readonly Action[];
  readonly tokens: HostSnapshot<Action>['tokens'];
  readonly profiles: readonly unknown[];
  readonly auto: readonly number[];
  readonly over: boolean;
  /** 房主自己的座位（換人時接手的人知道哪個座位的人不見了）；房主沒告訴就沒有 */
  readonly host?: number | null;
  /** 只放在第一項（`from` 是 0）：開這一局的設定，含亂數種子，所以只能是密文。接手的人用它重建房主 */
  readonly setup?: unknown;
  /** 只放在第一項：遊戲自己要帶走的小東西（例如限時設定），peerhost 不看內容 */
  readonly meta?: unknown;
}

interface Codecs {
  TextEncoder: new () => { encode(text: string): Uint8Array };
  TextDecoder: new () => { decode(data: Uint8Array): string };
}
const codecs = globalThis as unknown as Codecs;

export const encodeTurnBackup = <Action>(item: TurnBackupItem<Action>): Uint8Array =>
  new codecs.TextEncoder().encode(JSON.stringify(item));

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * 把 `openBackup` 解開的項目還原成房主快照。內容不合（格式不對、動作沒接上）就回傳 null。
 * 動作本身是不透明的 JSON；要不要當作合法動作由遊戲的 `parseAction` 在還原時檢查。
 */
export function restoreTurnBackup<Action>(
  plain: readonly Uint8Array[],
): HostSnapshot<Action> | null {
  const history: Action[] = [];
  let last: Record<string, unknown> | null = null;
  for (const bytes of plain) {
    let item: unknown;
    try {
      item = JSON.parse(new codecs.TextDecoder().decode(bytes));
    } catch {
      return null;
    }
    if (
      !isRecord(item) ||
      item['from'] !== history.length ||
      !Array.isArray(item['actions']) ||
      !Array.isArray(item['tokens']) ||
      !Array.isArray(item['profiles']) ||
      !Array.isArray(item['auto']) ||
      typeof item['over'] !== 'boolean'
    ) {
      return null;
    }
    history.push(...(item['actions'] as Action[]));
    last = item;
  }
  if (last === null) return null;
  const host = last['host'];
  const first = JSON.parse(new codecs.TextDecoder().decode(plain[0]!)) as Record<string, unknown>;
  return {
    step: history.length,
    history,
    tokens: last['tokens'] as HostSnapshot<Action>['tokens'],
    profiles: last['profiles'] as unknown[],
    auto: last['auto'] as number[],
    over: last['over'] as boolean,
    ...(Number.isInteger(host) ? { hostSeat: host as number } : {}),
    ...(first['setup'] === undefined ? {} : { setup: first['setup'] }),
    ...(first['meta'] === undefined ? {} : { meta: first['meta'] }),
  };
}
