// The only persistent cache is the offline notice. Never cache account,
// catalog, payment, checkout, API or other customer data.
const CACHE = 'ultra-offline-notice-v3';
const OFFLINE = '/offline.html';
self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.add(OFFLINE)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(
    keys.filter(key => key.startsWith('ultra-offline-notice-') && key !== CACHE)
      .map(key => caches.delete(key))
  )).then(() => self.clients.claim()));
});
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET' || event.request.mode !== 'navigate' ||
      new URL(event.request.url).origin !== self.location.origin) return;
  event.respondWith(fetch(event.request).catch(() => caches.match(OFFLINE).then(
    response => response || new Response('Internet connection required. Please reconnect and reload.', {
      status: 503, headers: {'Content-Type': 'text/plain; charset=utf-8'}
    })
  )));
});
