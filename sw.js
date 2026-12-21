/* Code Studio — offline service worker
   Keeps the whole studio on the phone so it opens with no internet. */
const VERSION = 'v4';
const CACHE = 'code-studio-' + VERSION;
const APP = './index.html';
const OFFLINE = './offline.html';
const CORE = [
  './',
  APP,
  OFFLINE,
  './manifest.json',
  './icon-180.png',
  './icon-192.png',
  './icon-512.png',
  './icon-maskable-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // Save each file on its own, so one slow icon never stops the app being saved.
    await Promise.all(CORE.map(async (url) => {
      try {
        const res = await fetch(new Request(url, { cache: 'reload' }));
        if (res && (res.ok || res.type === 'opaque')) await cache.put(url, res);
      } catch (e) { /* try again on the next visit */ }
    }));
    // The app itself is the one file that must be there.
    const hasApp = await cache.match(APP);
    if (!hasApp) throw new Error('index.html not saved');
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

async function saveCopy(request, response) {
  try {
    if (!response || !response.ok) return;
    const cache = await caches.open(CACHE);
    await cache.put(request, response.clone());
  } catch (e) { /* storage full or private mode: the app still runs */ }
}

async function offlinePage() {
  const cache = await caches.open(CACHE);
  return (await cache.match(OFFLINE)) || (await cache.match(APP)) || Response.error();
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  if (new URL(request.url).origin !== self.location.origin) return;

  // Opening the app: show the saved copy straight away, refresh it in the background.
  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      const saved = (await cache.match(APP)) || (await cache.match('./'));
      const network = fetch(request).then(async (res) => {
        if (res && res.ok) await cache.put(APP, res.clone());
        return res;
      });
      if (saved) {
        event.waitUntil(network.catch(() => {}));
        return saved;
      }
      try {
        return await network;
      } catch (e) {
        return offlinePage();
      }
    })());
    return;
  }

  // Every other file: from the phone first, then the network.
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(request);
    if (hit) return hit;
    try {
      const res = await fetch(request);
      event.waitUntil(saveCopy(request, res.clone()));
      return res;
    } catch (e) {
      return offlinePage();
    }
  })());
});

self.addEventListener('message', (event) => {
  const data = event.data || {};
  if (data.type !== 'status') return;
  const reply = (async () => {
    const cache = await caches.open(CACHE);
    const keys = await cache.keys();
    return {
      version: VERSION,
      cached: keys.length,
      hasApp: !!(await cache.match(APP)),
      hasOffline: !!(await cache.match(OFFLINE))
    };
  })();
  event.waitUntil(reply.then((info) => {
    if (event.ports && event.ports[0]) event.ports[0].postMessage(info);
  }));
});
