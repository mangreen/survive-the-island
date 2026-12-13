/**
 * 啟動中繼伺服器。環境變數：
 *   PORT（預設 8787）、HOST（預設 127.0.0.1）
 *   遊戲與來源（三擇一）：
 *     GAMES  嚴格模式，JSON：{"遊戲代號":{"origins":["https://…"],"maxRooms":…,"maxGuests":…}}，可以放多款遊戲
 *     GAME + ORIGINS  嚴格模式的簡寫：一款遊戲，ORIGINS 是逗號分隔的來源
 *     只有 ORIGINS（或都不設）  開放模式，開發用：任何遊戲代號都收；沒設就是 localhost 的 5173／4173
 *   TRUST_PROXY  前面有幾層可信的反向代理（Render、Railway 都是 1），預設 0
 *   HOST_RESUME_SECONDS  房主重整頁面後房間保留多久等他接回（預設 120）
 *   ESCROW=1  啟用房主換人的備份鑰匙託管（peerhost ADR-0005；預設關閉，GAMES 裡各遊戲可用 "escrow" 覆寫）
 *   CLAIM_AFTER_SECONDS  房主不見多久之後客人才可以接手（預設 45）；ESCROW_KEEP_SECONDS  託管鑰匙的房間保留多久（預設 600）
 *   BUDGET_MB_PER_HOUR（預設 200）、BUDGET_MB_PER_DAY（預設 512）、BUDGET_MB_PER_ROOM_HOUR（預設 48）、BUDGET_MB_PER_IP_HOUR（預設 96）
 *   MAX_CONNECTIONS_PER_IP（預設 20）、ROOMS_PER_IP_PER_MIN（預設 10）、JOINS_PER_IP_PER_MIN（預設 30）
 *   COMPRESS=0  關閉 WebSocket 壓縮（預設開啟，超過 1 KiB 的訊息才壓）
 *   ALLOW_INSECURE_ORIGINS=1  只給測試環境，允許非本機的 http 來源（預設關閉，正式環境不要開）
 * 綁在本機以外的位址（對外開放）時，一定要明確給 GAMES 或 ORIGINS，不會用開發用的預設值。
 */
import { isLoopbackHost } from './config.ts';
import { startRelay, type GameLimits, type RelayOptions } from './relay.ts';

const env = process.env;
const fail = (message: string): never => {
  console.error(`中繼伺服器無法啟動：${message}`);
  process.exit(1);
};
const number = (name: string): number | undefined => {
  const raw = env[name];
  if (raw === undefined || raw.trim() === '') return undefined;
  const value = Number(raw);
  return Number.isFinite(value) ? value : fail(`${name} 要是數字（收到「${raw}」）`);
};

const host = env['HOST'] ?? '127.0.0.1';
const port = Number(env['PORT'] ?? 8787);
if (!Number.isInteger(port) || port < 0 || port > 65535) fail('PORT 要是 0～65535 的整數');

const list = (raw: string | undefined) =>
  (raw ?? '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
const origins = list(env['ORIGINS']);
const gamesJson = env['GAMES']?.trim();
const gameId = env['GAME']?.trim();

let access: Pick<RelayOptions, 'origins' | 'games'>;
let shown: string;
if (gamesJson) {
  if (origins.length > 0 || gameId) fail('設了 GAMES 就不要再設 ORIGINS 或 GAME');
  let games: Record<string, GameLimits>;
  try {
    games = JSON.parse(gamesJson) as Record<string, GameLimits>;
  } catch {
    games = fail('GAMES 不是合法的 JSON');
  }
  access = { games };
  shown = `遊戲 ${Object.keys(games).join('、')}`;
} else if (gameId) {
  if (origins.length === 0) fail('設了 GAME 就要用 ORIGINS 指定它的網頁來源');
  access = { games: { [gameId]: { origins } } };
  shown = `遊戲 ${gameId}，允許來源 ${origins.join('、')}`;
} else {
  if (!isLoopbackHost(host) && origins.length === 0)
    fail(
      'HOST 不是本機位址時，必須明確設定 GAMES，或 GAME 加 ORIGINS（允許的網頁來源，例如 https://你的帳號.github.io）',
    );
  const dev = origins.length > 0 ? origins : ['http://localhost:5173', 'http://localhost:4173'];
  access = { origins: dev };
  shown = `開放模式（任何遊戲代號），允許來源 ${dev.join('、')}`;
}

const allowInsecureOrigins = env['ALLOW_INSECURE_ORIGINS'] === '1';
if (allowInsecureOrigins)
  console.warn(
    '警告：ALLOW_INSECURE_ORIGINS=1，允許非本機的 http 來源。只能用在測試環境；正式環境不要開。',
  );

const budgetMb = number('BUDGET_MB_PER_HOUR');
const budgetDayMb = number('BUDGET_MB_PER_DAY');
const budgetRoomMb = number('BUDGET_MB_PER_ROOM_HOUR');
const budgetIpMb = number('BUDGET_MB_PER_IP_HOUR');
const joinsPerMinute = number('JOINS_PER_IP_PER_MIN');
const compress = env['COMPRESS'] !== '0';
const maxConnections = number('MAX_CONNECTIONS_PER_IP');
const roomsPerMinute = number('ROOMS_PER_IP_PER_MIN');
const trustProxy = number('TRUST_PROXY');
const hostResumeSeconds = number('HOST_RESUME_SECONDS');
const escrow = env['ESCROW'] === '1';
const claimAfterSeconds = number('CLAIM_AFTER_SECONDS');
const escrowKeepSeconds = number('ESCROW_KEEP_SECONDS');

const relay = await startRelay({
  port,
  host,
  ...access,
  ...(allowInsecureOrigins ? { allowInsecureOrigins } : {}),
  ...(trustProxy === undefined ? {} : { trustProxy }),
  ...(hostResumeSeconds === undefined
    ? {}
    : { hostResumeMs: Math.round(hostResumeSeconds * 1000) }),
  ...(escrow ? { escrow } : {}),
  ...(claimAfterSeconds === undefined
    ? {}
    : { claimAfterMs: Math.round(claimAfterSeconds * 1000) }),
  ...(escrowKeepSeconds === undefined
    ? {}
    : { escrowKeepMs: Math.round(escrowKeepSeconds * 1000) }),
  ...(budgetMb === undefined ? {} : { budgetBytesPerHour: Math.round(budgetMb * 1024 * 1024) }),
  ...(budgetDayMb === undefined
    ? {}
    : { budgetBytesPerDay: Math.round(budgetDayMb * 1024 * 1024) }),
  ...(budgetRoomMb === undefined
    ? {}
    : { budgetBytesPerRoomHour: Math.round(budgetRoomMb * 1024 * 1024) }),
  ...(budgetIpMb === undefined
    ? {}
    : { budgetBytesPerIpHour: Math.round(budgetIpMb * 1024 * 1024) }),
  ...(compress ? {} : { compress }),
  ...(maxConnections === undefined && roomsPerMinute === undefined && joinsPerMinute === undefined
    ? {}
    : {
        perIp: {
          maxConnections: maxConnections ?? 20,
          roomsPerMinute: roomsPerMinute ?? 10,
          joinsPerMinute: joinsPerMinute ?? 30,
        },
      }),
}).catch((error: unknown) => fail(error instanceof Error ? error.message : String(error)));
console.warn(`中繼伺服器啟動：埠 ${relay.port}，${shown}`);

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    void relay.close().then(() => process.exit(0));
  });
}
