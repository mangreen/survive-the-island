/** 啟動中繼伺服器：PORT（預設 8787）、ORIGINS（逗號分隔的網頁來源）、HOST（預設 127.0.0.1） */
import { startRelay } from './relay.ts';

const origins = (process.env['ORIGINS'] ?? 'http://localhost:5173,http://localhost:4173')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

const relay = await startRelay({
  port: Number(process.env['PORT'] ?? 8787),
  host: process.env['HOST'] ?? '127.0.0.1',
  origins,
});
console.warn(`中繼伺服器啟動：埠 ${relay.port}，允許來源 ${origins.join('、')}`);

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    void relay.close().then(() => process.exit(0));
  });
}
