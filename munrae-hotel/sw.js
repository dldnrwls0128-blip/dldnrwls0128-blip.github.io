const CACHE = 'diarte-hotel-v2'

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(['/munrae-hotel/', '/munrae-hotel/manifest.webmanifest', '/munrae-hotel/icons/icon-192.png', '/munrae-hotel/icons/icon-512.png', '/munrae-hotel/brand/mark.svg'])).then(() => self.skipWaiting()),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((key) => key.startsWith('diarte-hotel-') && key !== CACHE).map((key) => caches.delete(key)))).then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return
  if (url.pathname.startsWith('/munrae-hotel/stay') || url.pathname.startsWith('/api')) return

  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response.ok) {
          const copy = response.clone()
          caches.open(CACHE).then((cache) => cache.put(request, copy))
        }
        return response
      })
      .catch(async () => {
        const cached = await caches.match(request)
        if (cached) return cached
        if (request.mode === 'navigate') {
          const home = await caches.match('/')
          if (home) return home
        }
        return new Response('offline', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } })
      }),
  )
})
