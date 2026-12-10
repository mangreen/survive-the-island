const VERSION = "414ddfdfee254489";
const FILES = ["./apple-touch-icon.png","./assets/index-CrP-O_SA.js","./assets/index-VEbC7Gvm.css","./assets/room.worker--fr7jLWi.js","./assets/three-B6TKXXeh.js","./icon-192.png","./icon-512.png","./icon.svg","./index.html","./manifest.webmanifest"];
/**
 * 斷網可玩：整批快取打包出來的檔案。打包時會在前面加上 VERSION 和 FILES（見 plugin.ts）。
 * 新版本裝好後先等著，頁面沒要求就不接手，進行中的一局不會中途換版本。
 */
/* global self, caches, fetch, Request, URL, VERSION, FILES */
const PREFIX = 'survive-the-island-';
const CACHE = PREFIX + VERSION;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) =>
      // 略過瀏覽器的 HTTP 快取，才不會把舊檔裝進新版本
      cache.addAll(FILES.map((file) => new Request(file, { cache: 'reload' }))),
    ),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) =>
        Promise.all(
          // 只清自己的舊版本；同一個網域可能還有別的東西
          names
            .filter((name) => name.startsWith(PREFIX) && name !== CACHE)
            .map((name) => caches.delete(name)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('message', (event) => {
  if (event.data === 'skip-waiting') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const { origin } = new URL(request.url);
  if (origin !== self.location.origin) return;
  const wanted = request.mode === 'navigate' ? './index.html' : request;
  event.respondWith(
    caches
      .open(CACHE)
      .then((cache) => cache.match(wanted, { ignoreVary: true }))
      .then((cached) => cached ?? fetch(request)),
  );
});
