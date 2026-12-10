/* iPad 電量監控站 Service Worker
 * 改版時要同時改這裡的 VERSION、version.json、index.html 的 ?v= 與 app.js 的 APP_VERSION。
 * 策略（2026-12-10 改）：網頁與程式「先用快取秒開，同時在背景上網更新快取」，下次打開就是新版；
 *   沒有快取時才等網路。data.json、version.json、usage-history.json 一律直接上網拿，不快取。
 * 新版 Service Worker 裝好就接手（只影響讀檔方式）；畫面換新版仍靠 version.json 的「立即更新」提示。
 */
const VERSION = '1.6.5';
const CACHE = `ipad-monitor-v${VERSION}`;
const SHELL = [
  './',
  'index.html',
  `style.css?v=${VERSION}`,
  `app.js?v=${VERSION}`,
  'icon.svg',
  'favicon-32.png',
  'manifest.webmanifest',
];

self.addEventListener('install', (event) => {
  // 這版只改了讀檔方式，不會換掉畫面，所以裝好就直接接手
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('ipad-monitor-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  // 即時資料、版本檔、使用率紀錄：完全不經過快取
  if (/\/(data|version|usage-history)\.json$/.test(url.pathname)) return;
  let settle;
  event.waitUntil(new Promise((r) => { settle = r; })); // 讓背景更新做完
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(req);
    const net = fetch(req, { cache: 'no-cache' })
      .then((res) => {
        if (res.ok && res.type === 'basic') return cache.put(req, res.clone()).then(() => res, () => res);
        return res;
      });
    net.then(settle, settle);
    if (hit) return hit; // 先用快取秒開，背景更新，下次打開就是新的
    try {
      return await net;
    } catch (e) {
      return (req.mode === 'navigate' && (await cache.match('index.html'))) || Response.error();
    }
  })());
});
