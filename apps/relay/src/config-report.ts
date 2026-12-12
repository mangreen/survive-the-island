/**
 * `GET /config` 要列出的環境變數：**只列這份白名單**（文件 docs/relay-operations.md 的那些），
 * 絕對不要把整個 `process.env` 倒出來——主機平台的環境裡可能有別的機密。
 * 新增環境變數時要同步加進 `ENV_NAMES`（測試會檢查 main.ts 讀的變數都在這裡）。
 */
export const ENV_NAMES = [
  'PORT',
  'HOST',
  'GAME',
  'ORIGINS',
  'GAMES',
  'ALLOW_INSECURE_ORIGINS',
  'TRUST_PROXY',
  'BUDGET_MB_PER_HOUR',
  'MAX_CONNECTIONS_PER_IP',
  'ROOMS_PER_IP_PER_MIN',
  'HOST_RESUME_SECONDS',
  'ESCROW',
  'CLAIM_AFTER_SECONDS',
  'ESCROW_KEEP_SECONDS',
] as const;

/** 主機平台自己提供、用來知道「現在部署的是哪個 commit」的變數（不用設定；Render 會提供） */
export const BUILD_ENV_NAMES = ['RENDER_GIT_COMMIT', 'GIT_COMMIT'] as const;

type Env = Readonly<Record<string, string | undefined>>;

/** 每個白名單變數：有設就是設定的值，沒設是 null（代表用預設值） */
export function envReport(env: Env): Record<string, string | null> {
  return Object.fromEntries(
    ENV_NAMES.map((name) => {
      const value = env[name];
      return [name, value === undefined || value === '' ? null : value];
    }),
  );
}

/** 部署的 commit（只接受長得像 git commit 的字串，避免把任意內容原樣吐出去）；沒有就是 null */
export function buildId(env: Env): string | null {
  for (const name of BUILD_ENV_NAMES) {
    const value = env[name];
    if (value !== undefined && /^[0-9a-f]{7,40}$/i.test(value)) return value.toLowerCase();
  }
  return null;
}
