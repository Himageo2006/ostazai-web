// OstazAI Service Worker v3.0
// Version bump forces cache refresh on all clients
const CACHE_VERSION = 'ostazai-v396';

// Network first, but never wait on a dead-slow connection when a saved copy exists:
// after `ms` the cached copy is served and the network answer only refreshes the cache.
function netFirst(request, ms, fallbackKey) {
  const net = fetch(request).then(res => {
    if (res && res.status === 200) { const clone = res.clone(); caches.open(CACHE_VERSION).then(c => c.put(request, clone)); }
    return res;
  });
  const cached = () => caches.match(request).then(c => c || (fallbackKey ? caches.match(fallbackKey) : undefined));
  const slow = new Promise(resolve => setTimeout(resolve, ms)).then(cached);
  return Promise.race([net.catch(() => undefined), slow])
    .then(r => r || cached())
    .then(r => r || net);
}
const STATIC_ASSETS = [
  '/',
  '/index.html',
  '/app.js',
  '/style.css',
  '/manifest.json',
  '/og-image.svg',
  'https://fonts.googleapis.com/css2?family=Cairo:wght@400;600;700;900&display=swap',
];

// ── Install: skip waiting immediately so new SW activates right away ──────────
self.addEventListener('install', e => {
  e.waitUntil(self.skipWaiting());
});

// ── Activate: clean up old caches ─────────────────────────────────────────────
self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys.filter(k => k !== CACHE_VERSION).map(k => {
          console.log('[SW] Deleting old cache:', k);
          return caches.delete(k);
        })
      ))
      .then(() => self.clients.claim())
  );
});

// ── Fetch: smart caching strategy ─────────────────────────────────────────────
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);

  // Never cache API calls — always go to network
  if (url.hostname.includes('railway.app') || url.pathname.startsWith('/api')) {
    return e.respondWith(
      fetch(e.request).catch(() =>
        // 503, not 200: a made-up "OK" answer was read by the app as real data
        // (an offline start saved { error } as the student's account).
        new Response(JSON.stringify({ error: 'غير متصل بالإنترنت' }), {
          status: 503,
          headers: { 'Content-Type': 'application/json' }
        })
      )
    );
  }

  // Never cache Google Fonts requests
  if (url.hostname.includes('fonts.g')) {
    return;
  }

  // For navigation requests (page loads): network-first, fall back to cache
  if (e.request.mode === 'navigate') {
    return e.respondWith(netFirst(e.request, 6000, '/index.html'));
  }

  if (url.pathname.endsWith('/app.js')) {
    return e.respondWith(netFirst(e.request, 12000));
  }

  if (url.pathname.includes('/books/')) {
    return e.respondWith(
      caches.match(e.request).then(cached => cached || fetch(e.request))
    );
  }

  // 3D models (.glb): cache-first (large ~3.5MB, rarely change) — instant after first load, saves mobile data
  if (url.pathname.endsWith('.glb')) {
    return e.respondWith(
      caches.match(e.request).then(cached => cached || fetch(e.request).then(res => {
        if (res && res.status === 200) { const clone = res.clone(); caches.open(CACHE_VERSION).then(c => c.put(e.request, clone)); }
        return res;
      }))
    );
  }

  // For other JS/CSS/images: stale-while-revalidate
  e.respondWith(
    caches.match(e.request).then(cached => {
      const fetchPromise = fetch(e.request).then(res => {
        if (res && res.status === 200 && e.request.method === 'GET') {
          const clone = res.clone();
          caches.open(CACHE_VERSION).then(c => c.put(e.request, clone));
        }
        return res;
      }).catch(() => null);

      return cached || fetchPromise;
    })
  );
});

// ── Push notifications ─────────────────────────────────────────────────────────
self.addEventListener('push', e => {
  const data = e.data ? e.data.json() : {};
  const title = data.title || 'أستاذي 🎓';
  const body  = data.body  || 'حان وقت المذاكرة! 📚';

  e.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon:  data.icon  || '/og-image.svg',
      badge: '/og-image.svg',
      dir:   'rtl',
      lang:  'ar',
      tag:   data.tag || 'ostazai-reminder',
      data:  { url: data.url || '/' },
      vibrate: [200, 100, 200],
      actions: [
        { action: 'open',    title: '📖 افتح التطبيق' },
        { action: 'dismiss', title: 'لاحقاً' },
      ],
    })
  );
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  if (e.action === 'open' || !e.action) {
    e.waitUntil(
      clients.matchAll({ type: 'window' }).then(clientList => {
        const url = (e.notification.data && e.notification.data.url) || '/';
        if (clientList.length > 0) {
          const c = clientList[0];
          if (url !== '/' && c.navigate) return c.navigate(url).then(w => (w || c).focus()).catch(() => c.focus());
          return c.focus();
        }
        return clients.openWindow(url);
      })
    );
  }
});
