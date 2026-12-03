// Service worker: makes the portal installable and shows web push reminders.
const SHELL = 'alphaland-shell-v1'
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(['/', '/logo-mark.png', '/manifest.webmanifest'])))
  self.skipWaiting()
})
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== SHELL).map((k) => caches.delete(k)))))
  self.clients.claim()
})
// Network first for pages, so staff always get the latest app; cached shell when offline.
self.addEventListener('fetch', (e) => {
  if (e.request.mode === 'navigate') {
    e.respondWith(fetch(e.request).catch(() => caches.match('/')))
  }
})
self.addEventListener('push', (e) => {
  let data = { title: 'AlphaLand', body: '' }
  try { data = e.data.json() } catch { data.body = e.data ? e.data.text() : '' }
  e.waitUntil(self.registration.showNotification(data.title || 'AlphaLand', {
    body: data.body, icon: '/logo-mark.png', badge: '/logo-mark.png', data: { url: data.url || '/me' },
  }))
})
self.addEventListener('notificationclick', (e) => {
  e.notification.close()
  e.waitUntil(self.clients.openWindow(e.notification.data.url))
})
