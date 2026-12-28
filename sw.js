const cacheName = 'zhiwo-mobile-offline-0.1.5'
const assets = [
  './index.html', './src/style.css', './src/app.js', './src/ui.js', './src/builder.js',
  './src/notes.js', './src/reports.js', './src/startup.js', './src/voice.js',
  './src/domain/backup.js', './src/domain/board.js', './src/domain/calendar.js',
  './src/domain/demo.js', './src/domain/insights.js', './src/domain/notes.js',
  './src/domain/snapshot.js', './src/domain/tiers.js', './src/domain/voice-parser.js'
]
const files = new Set(assets.map(path => new URL(path, self.location).href))

self.addEventListener('install', event => {
  const requests = [...files].map(url => new Request(url, { mode: 'same-origin', redirect: 'error' }))
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(requests)))
})

self.addEventListener('activate', event => event.waitUntil(self.clients.claim()))

self.addEventListener('fetch', event => {
  const url = new URL(event.request.url)
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) return
  url.search = ''
  if (url.href === self.registration.scope) url.pathname += 'index.html'
  if (!files.has(url.href)) return
  event.respondWith(caches.open(cacheName).then(cache => cache.match(url.href)))
})
