const CACHE = 'diarte-stay-v2'

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) =>
        cache.addAll(['/munrae-hotel/stay/', '/munrae-hotel/stay/index.html', '/munrae-hotel/stay/manifest.webmanifest', '/munrae-hotel/stay/icons/icon-192.png', '/munrae-hotel/stay/icons/icon-512.png', '/munrae-hotel/brand/mark.svg']),
      )
      .then(() => self.skipWaiting()),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key.startsWith('diarte-stay-') && key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return
  if (url.pathname.startsWith('/api')) return
  const inStay = url.pathname.startsWith('/munrae-hotel/stay')
  const asset = url.pathname.startsWith('/munrae-hotel/assets/')
  const brand = url.pathname.startsWith('/munrae-hotel/brand/')
  if (!inStay && !asset && !brand) return

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const copy = response.clone()
          caches.open(CACHE).then((cache) => cache.put(request, copy))
          return response
        })
        .catch(async () => (await caches.match(request)) || (await caches.match('/munrae-hotel/stay/index.html')) || new Response('offline', { status: 503 })),
    )
    return
  }

  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response.ok) {
          const copy = response.clone()
          caches.open(CACHE).then((cache) => cache.put(request, copy))
        }
        return response
      })
      .catch(async () => (await caches.match(request)) || new Response('', { status: 503 })),
  )
})
