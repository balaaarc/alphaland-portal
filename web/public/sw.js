// Service worker: makes the portal installable and shows web push reminders.
const SHELL = 'alphaland-shell-v2'
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(['/', '/logo-mark.png', '/manifest.webmanifest'])))
  self.skipWaiting()
})
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== SHELL).map((k) => caches.delete(k)))))
  self.clients.claim()
})
// Network first for pages, so staff always get the latest app; the last good
// copy when offline. Built files have content hashes in their names, so they
// are cached on first use and the front desk can keep checking members in
// without internet (the check-ins sync when it is back).
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url)
  if (e.request.mode === 'navigate') {
    e.respondWith(fetch(e.request).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(SHELL).then((c) => c.put('/', copy)) }
      return res
    }).catch(() => caches.match('/')))
  } else if (e.request.method === 'GET' && url.origin === self.location.origin && url.pathname.startsWith('/assets/')) {
    e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(SHELL).then((c) => c.put(e.request, copy)) }
      return res
    })))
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
