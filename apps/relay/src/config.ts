/**
 * 啟動前的設定檢查：把容易出事的設定在啟動時就擋下來（寧可起不來，也不要帶著危險設定上線）。
 * 這裡只檢查「值合不合理」，不讀環境變數、不碰任何金鑰。
 */
export const LOOPBACK_HOSTS = ['localhost', '127.0.0.1', '[::1]', '::1'] as const;

export const isLoopbackHost = (host: string): boolean =>
  (LOOPBACK_HOSTS as readonly string[]).includes(host) || /^127(\.\d{1,3}){3}$/.test(host);

/**
 * 一個合格的網頁來源：`https://主機[:埠]`；只有本機開發才允許 `http://`；不能有萬用字元、路徑、結尾斜線。
 * `allowInsecure`（只給測試環境，例如用區網的手機連開發機）：非本機的 `http://` 也收；
 * 其他規則不放寬——萬用字元、路徑、結尾斜線照樣擋，來源還是要一個一個明確列出。
 */
export function checkOrigin(entry: string, allowInsecure = false): string | null {
  if (entry.includes('*')) return `來源不能用萬用字元：${entry}`;
  let url: URL;
  try {
    url = new URL(entry);
  } catch {
    return `來源不是合法的網址：${entry}`;
  }
  if (url.origin !== entry || url.origin === 'null')
    return `來源要寫成 協定://主機[:埠]，不能有路徑或結尾斜線：${entry}`;
  if (url.protocol === 'https:') return null;
  if (url.protocol === 'http:' && (allowInsecure || isLoopbackHost(url.hostname))) return null;
  return `非本機的來源必須是 https：${entry}（測試環境可以明確開啟 allowInsecureOrigins）`;
}

const isInt = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;

/** 遊戲代號：小寫英數與連字號，1～40 字 */
export const GAME_ID = /^[a-z0-9][a-z0-9-]{0,39}$/;

export interface CheckedGame {
  readonly origins: readonly string[];
  readonly maxRooms?: number | undefined;
  readonly maxGuests?: number | undefined;
  readonly maxMessageBytes?: number | undefined;
  readonly rate?: { readonly burst: number; readonly perSecond: number } | undefined;
  readonly escrow?: boolean | undefined;
  readonly claimAfterMs?: number | undefined;
  readonly escrowKeepMs?: number | undefined;
}

export interface CheckedFields {
  /** 開放模式的來源（任何遊戲代號都收）；和 `games` 二選一 */
  readonly origins?: readonly string[] | undefined;
  /** 嚴格模式：只認列出的遊戲代號 */
  readonly games?: Readonly<Record<string, CheckedGame>> | undefined;
  readonly perIp?:
    | {
        readonly maxConnections: number;
        readonly roomsPerMinute: number;
        readonly joinsPerMinute?: number | undefined;
      }
    | undefined;
  readonly trustProxy?: number | undefined;
  readonly bytes?: { readonly burst: number; readonly perSecond: number } | undefined;
  readonly budgetBytesPerHour?: number | undefined;
  readonly budgetBytesPerDay?: number | undefined;
  readonly budgetBytesPerRoomHour?: number | undefined;
  readonly budgetBytesPerIpHour?: number | undefined;
  /** 只給測試環境：允許非本機的 http 來源。預設關閉 */
  readonly allowInsecureOrigins?: boolean | undefined;
  readonly host?: string | undefined;
  readonly maxRooms?: number | undefined;
  readonly maxGuests?: number | undefined;
  readonly maxMessageBytes?: number | undefined;
  readonly rate?: { readonly burst: number; readonly perSecond: number } | undefined;
  readonly roomCodeLength?: number | undefined;
  readonly idleRoomMs?: number | undefined;
  readonly idleSweepMs?: number | undefined;
  readonly hostResumeMs?: number | undefined;
  readonly escrow?: boolean | undefined;
  readonly claimAfterMs?: number | undefined;
  readonly escrowKeepMs?: number | undefined;
}

/** 回傳所有問題（空陣列 = 沒問題）。上限一律要有限：沒有「不限制」這個選項 */
export function checkRelayConfig(config: CheckedFields): string[] {
  const problems: string[] = [];
  const insecure = config.allowInsecureOrigins === true;
  const checkOrigins = (where: string, origins: readonly string[]) => {
    if (origins.length === 0) problems.push(`${where}至少要有一個允許的網頁來源`);
    for (const origin of origins) {
      const problem = checkOrigin(origin, insecure);
      if (problem) problems.push(`${where}${problem}`);
    }
  };
  const range = (name: string, value: unknown, min: number, max: number) => {
    if (value !== undefined && !isInt(value, min, max))
      problems.push(`${name} 要是 ${min}～${max} 的整數`);
  };
  const rateOk = (name: string, rate: { burst: number; perSecond: number } | undefined) => {
    if (!rate) return;
    const { burst, perSecond } = rate;
    if (!(burst >= 1 && Number.isFinite(burst) && perSecond > 0 && Number.isFinite(perSecond)))
      problems.push(`${name} 的 burst 要 ≥ 1、perSecond 要 > 0，而且都要是有限的數字`);
  };
  const checkLimits = (where: string, limits: CheckedGame | CheckedFields) => {
    range(`${where}maxRooms`, limits.maxRooms, 1, 100_000);
    range(`${where}maxGuests`, limits.maxGuests, 1, 63);
    range(`${where}maxMessageBytes`, limits.maxMessageBytes, 1024, 8 * 1024 * 1024);
    rateOk(`${where}rate`, limits.rate);
    // 房主換人：太短會把只是網路慢的房主誤換掉；太長客人乾等。保留時間必須比等待時間長
    range(`${where}claimAfterMs`, limits.claimAfterMs, 1000, 60 * 60 * 1000);
    range(`${where}escrowKeepMs`, limits.escrowKeepMs, 1000, 24 * 60 * 60 * 1000);
    if (
      limits.claimAfterMs !== undefined &&
      limits.escrowKeepMs !== undefined &&
      limits.escrowKeepMs <= limits.claimAfterMs
    )
      problems.push(`${where}escrowKeepMs 要比 claimAfterMs 長，否則來不及接手`);
  };
  if (config.games !== undefined && config.origins !== undefined)
    problems.push('origins（開放模式）和 games（嚴格模式）只能擇一');
  else if (config.games === undefined && config.origins === undefined)
    problems.push('要設定 games（正式環境）或 origins（開發用）其中一個');
  else if (config.games !== undefined) {
    const ids = Object.keys(config.games);
    if (ids.length === 0) problems.push('games 至少要列一款遊戲');
    for (const id of ids) {
      if (!GAME_ID.test(id)) problems.push(`遊戲代號只能用小寫英數與連字號（1～40 字）：${id}`);
      const game = config.games[id]!;
      checkOrigins(`遊戲 ${id}：`, game.origins);
      checkLimits(`遊戲 ${id}：`, game);
    }
  } else checkOrigins('', config.origins ?? []);
  checkLimits('', config);
  range('roomCodeLength', config.roomCodeLength, 4, 12); // 太短容易被猜中
  range('idleRoomMs', config.idleRoomMs, 100, 24 * 60 * 60 * 1000);
  range('idleSweepMs', config.idleSweepMs, 10, 60 * 60 * 1000);
  range('hostResumeMs', config.hostResumeMs, 100, 60 * 60 * 1000);
  rateOk('bytes', config.bytes);
  if (config.bytes && config.bytes.burst < 1024)
    problems.push('bytes.burst 太小，連一則訊息都送不出去');
  if (config.perIp) {
    range('perIp.maxConnections', config.perIp.maxConnections, 1, 100_000);
    range('perIp.roomsPerMinute', config.perIp.roomsPerMinute, 1, 100_000);
    range('perIp.joinsPerMinute', config.perIp.joinsPerMinute, 1, 100_000);
  }
  range('trustProxy', config.trustProxy, 0, 5);
  range('budgetBytesPerHour', config.budgetBytesPerHour, 1024 * 1024, 1024 ** 4);
  range('budgetBytesPerDay', config.budgetBytesPerDay, 1024 * 1024, 1024 ** 4);
  range('budgetBytesPerRoomHour', config.budgetBytesPerRoomHour, 1024 * 1024, 1024 ** 4);
  range('budgetBytesPerIpHour', config.budgetBytesPerIpHour, 1024 * 1024, 1024 ** 4);
  if (config.host !== undefined && config.host.trim() === '') problems.push('host 不能是空字串');
  return problems;
}
