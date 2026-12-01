/* ============================================================
   InteLog MIS — Service Worker
   Cache strategy:
   - App shell (HTML, CSS, JS, icons) → Cache First
   - API calls (/api/*) → Network First, fallback to cache
   - Uploads (/api/uploads/*) → Cache First

   UPDATE DETECTION:
   CACHE_VERSION is replaced at build time by the CI/deploy step.
   Each new deploy bumps this string, the browser detects the
   changed SW file, installs the new version in the background,
   and posts a message to all open tabs so the UI can show
   the "Update available" banner.
   ============================================================ */

const CACHE_VERSION = 'intelog-v__BUILD_VERSION__'
const STATIC_CACHE  = `${CACHE_VERSION}-static`
const API_CACHE     = `${CACHE_VERSION}-api`

const STATIC_ASSETS = [
  '/',
  '/index.html',
  '/manifest.json',
  '/icon-192x192.png',
  '/icon-512x512.png',
]

const BACKEND_ORIGIN = 'https://intelog-backend.onrender.com'

// -- Install: pre-cache app shell ---------------------------
self.addEventListener('install', event => {
  // Do NOT call skipWaiting() here — we want to wait for the user
  // to confirm the update via the in-app banner before activating.
  event.waitUntil(
    caches.open(STATIC_CACHE).then(cache =>
      cache.addAll(STATIC_ASSETS).catch(() => {
        // Non-fatal — some assets may not exist yet on first install
      })
    )
  )
})

// -- Activate: clean up old caches --------------------------
self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(
        keys
          .filter(k => k.startsWith('intelog-') && k !== STATIC_CACHE && k !== API_CACHE)
          .map(k => caches.delete(k))
      )
    ).then(() => self.clients.claim())
  )
})

// -- Message: app tells SW to activate immediately ----------
// Sent by the UpdateBanner component when the user clicks "Update now"
self.addEventListener('message', event => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting()
  }
})

// -- Fetch: routing logic -----------------------------------
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url)

  if (event.request.method !== 'GET') return
  if (url.origin !== self.location.origin && url.origin !== BACKEND_ORIGIN) return

  if (url.origin === BACKEND_ORIGIN) {
    if (url.pathname.startsWith('/auth/')) return
    event.respondWith(networkFirst(event.request, API_CACHE))
    return
  }

  if (url.pathname.startsWith('/api/')) {
    if (url.pathname.startsWith('/api/uploads/')) {
      event.respondWith(cacheFirst(event.request, STATIC_CACHE))
      return
    }
    if (url.pathname.startsWith('/api/auth/')) return
    event.respondWith(networkFirst(event.request, API_CACHE))
    return
  }

  event.respondWith(cacheFirst(event.request, STATIC_CACHE))
})

// -- Cache First strategy -----------------------------------
async function cacheFirst(request, cacheName) {
  const cached = await caches.match(request)
  if (cached) return cached
  try {
    const response = await fetch(request)
    if (response.ok) {
      const cache = await caches.open(cacheName)
      cache.put(request, response.clone())
    }
    return response
  } catch {
    if (request.mode === 'navigate') {
      const fallback = await caches.match('/index.html')
      if (fallback) return fallback
    }
    return new Response('Offline', { status: 503, statusText: 'Service Unavailable' })
  }
}

// -- Network First strategy ---------------------------------
async function networkFirst(request, cacheName) {
  try {
    const response = await fetch(request)
    if (response.ok) {
      const cache = await caches.open(cacheName)
      cache.put(request, response.clone())
    }
    return response
  } catch {
    const cached = await caches.match(request)
    if (cached) return cached
    return new Response(
      JSON.stringify({ detail: 'You are offline. Please check your connection.' }),
      { status: 503, headers: { 'Content-Type': 'application/json' } }
    )
  }
}
