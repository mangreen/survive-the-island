/** Web Worker 的進入點：只接線，邏輯在 roomWorker.ts（那邊可以不開 Worker 就測試）。 */
import { createRoomHost, type ToRoom } from './roomWorker';

const host = createRoomHost((reply) => self.postMessage(reply));
self.addEventListener('message', (event: MessageEvent<ToRoom>) => host(event.data));
