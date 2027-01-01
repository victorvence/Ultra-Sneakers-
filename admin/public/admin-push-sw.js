/* Ultra Sneakers: push-only service worker. No caching or interception of checkout. */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));
const safePath = path => /^(\/|\/messages\?customer=[0-9a-f-]{36}|\/orders\?order=[0-9a-f-]{36})$/i.test(path || '') ? path : '/';
self.addEventListener('push', event => {
  let payload = {};
  try { payload = event.data?.json() || {}; } catch {}
  event.waitUntil(self.registration.showNotification('ULTRA SNEAKERS', {
    body: typeof payload.body === 'string' ? payload.body : 'New store activity. Open the admin panel.',
    icon: '/ultra-mark.png',
    tag: typeof payload.tag === 'string' ? payload.tag : 'ultra-activity',
    data: {path: safePath(payload.path)}
  }));
});
self.addEventListener('notificationclick', event => {
  event.notification.close();
  const target = new URL(safePath(event.notification.data?.path), self.location.origin).href;
  event.waitUntil((async () => {
    const clients = await self.clients.matchAll({type:'window',includeUncontrolled:true});
    for (const client of clients) {
      if (new URL(client.url).origin === self.location.origin) {
        try { await client.navigate(target); await client.focus(); return; } catch {}
      }
    }
    await self.clients.openWindow(target);
  })());
});
