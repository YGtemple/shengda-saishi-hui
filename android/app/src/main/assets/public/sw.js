// 离线缓存：应用壳 + 数据集 + 全部本地核心模块与图标优先预缓存；
// 同源 GET 走 stale-while-revalidate；断网时导航回退到缓存的应用壳。
const CACHE = 'sd-saishi-v2.4.1';

// 预缓存清单：必须与 src/ 下实际本地资源一一对应（tests/sw.test.js 会核对）。
const PRECACHE = [
  './',
  './index.html',
  './css/styles.css',
  './manifest.webmanifest',
  './data/competitions.json',
  './js/config.js',
  './js/app.js',
  './js/dataset.js',
  './js/core/rules.js',
  './js/core/filter.js',
  './js/core/status.js',
  './js/core/store.js',
  './js/core/exporter.js',
  './js/views/render.js',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((c) => c.addAll(PRECACHE))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // 外链不拦截

  event.respondWith(
    caches.match(req).then((cached) => {
      const network = fetch(req).then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      }).catch(() => cached);

      if (cached) return cached;
      // 断网且未命中缓存的导航请求：回退到应用壳（hash 路由在客户端解析）。
      if (req.mode === 'navigate') {
        return caches.match('./index.html').then((shell) => shell || network);
      }
      return network;
    })
  );
});
