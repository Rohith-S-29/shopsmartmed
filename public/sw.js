// Caches the app shell only (styles, scripts, icons, offline page).
// Shop data and logged-in pages are never cached.
const CACHE = 'shopsmart-v1';
const SHELL = [
  '/offline.html', '/css/style.css', '/manifest.json', '/icons/icon-192.png', '/icons/icon-512.png',
  ...['money', 'common', 'login', 'register', 'billing', 'products', 'customers', 'dashboard',
    'expiry', 'settings', 'feedback', 'invoice'].map((n) => `/js/${n}.js`),
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// Network first, so updates arrive at once. The cache is the offline fallback.
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  if (e.request.mode === 'navigate') {
    e.respondWith(fetch(e.request).catch(() => caches.match('/offline.html')));
  } else if (SHELL.includes(url.pathname)) {
    e.respondWith(fetch(e.request)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(e.request, copy));
        }
        return res;
      })
      .catch(() => caches.match(e.request)));
  }
});
