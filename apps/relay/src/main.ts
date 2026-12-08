/**
 * 啟動中繼伺服器：PORT（預設 8787）、ORIGINS（逗號分隔的網頁來源）、HOST（預設 127.0.0.1）。
 * 綁在本機以外的位址（對外開放）時，一定要明確給 ORIGINS，不會用開發用的預設值。
 * ALLOW_INSECURE_ORIGINS=1：只給測試環境，允許非本機的 http 來源（預設關閉，正式環境不要開）。
 */
import { isLoopbackHost } from './config.ts';
import { startRelay } from './relay.ts';

const host = process.env['HOST'] ?? '127.0.0.1';
const port = Number(process.env['PORT'] ?? 8787);
const rawOrigins = process.env['ORIGINS'];
const fail = (message: string): never => {
  console.error(`中繼伺服器無法啟動：${message}`);
  process.exit(1);
};
if (!Number.isInteger(port) || port < 0 || port > 65535) fail('PORT 要是 0～65535 的整數');
if (!isLoopbackHost(host) && (rawOrigins ?? '').trim() === '')
  fail(
    'HOST 不是本機位址時，必須明確設定 ORIGINS（允許的網頁來源，例如 https://你的帳號.github.io）',
  );

const origins = (rawOrigins ?? 'http://localhost:5173,http://localhost:4173')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

const allowInsecureOrigins = process.env['ALLOW_INSECURE_ORIGINS'] === '1';
if (allowInsecureOrigins)
  console.warn(
    '警告：ALLOW_INSECURE_ORIGINS=1，允許非本機的 http 來源。只能用在測試環境；正式環境不要開。',
  );

const relay = await startRelay({
  port,
  host,
  origins,
  ...(allowInsecureOrigins ? { allowInsecureOrigins } : {}),
}).catch((error: unknown) => fail(error instanceof Error ? error.message : String(error)));
console.warn(`中繼伺服器啟動：埠 ${relay.port}，允許來源 ${origins.join('、')}`);

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    void relay.close().then(() => process.exit(0));
  });
}
