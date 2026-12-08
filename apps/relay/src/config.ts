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

export interface CheckedFields {
  readonly origins: readonly string[];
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
}

/** 回傳所有問題（空陣列 = 沒問題）。上限一律要有限：沒有「不限制」這個選項 */
export function checkRelayConfig(config: CheckedFields): string[] {
  const problems: string[] = [];
  if (config.origins.length === 0) problems.push('至少要有一個允許的網頁來源（origins）');
  for (const origin of config.origins) {
    const problem = checkOrigin(origin, config.allowInsecureOrigins === true);
    if (problem) problems.push(problem);
  }
  const range = (name: string, value: unknown, min: number, max: number) => {
    if (value !== undefined && !isInt(value, min, max))
      problems.push(`${name} 要是 ${min}～${max} 的整數`);
  };
  range('maxRooms', config.maxRooms, 1, 100_000);
  range('maxGuests', config.maxGuests, 1, 63);
  range('maxMessageBytes', config.maxMessageBytes, 1024, 8 * 1024 * 1024);
  range('roomCodeLength', config.roomCodeLength, 4, 12); // 太短容易被猜中
  range('idleRoomMs', config.idleRoomMs, 100, 24 * 60 * 60 * 1000);
  range('idleSweepMs', config.idleSweepMs, 10, 60 * 60 * 1000);
  if (config.rate) {
    const { burst, perSecond } = config.rate;
    if (!(burst >= 1 && Number.isFinite(burst) && perSecond > 0 && Number.isFinite(perSecond)))
      problems.push('rate 的 burst 要 ≥ 1、perSecond 要 > 0，而且都要是有限的數字');
  }
  if (config.host !== undefined && config.host.trim() === '') problems.push('host 不能是空字串');
  return problems;
}
