// TaskMaster service worker — makes the site installable and keeps the
// app shell available on flaky connections. Data always comes live from
// Supabase; only the app's own files and CDN libraries are cached.
<<<<<<< HEAD
const VERSION = 'tm-v2-2026-11-28b';
=======
<<<<<<< HEAD
const VERSION = 'tm-v2-2026-11-28b';
=======
<<<<<<< HEAD
const VERSION = 'tm-v2-2026-11-28';
=======
const VERSION = 'tm-v2-2026-11-27';
>>>>>>> 69c6757982b261af7db05362e0211f6764fb1b29
>>>>>>> 1822377c35e2aa69c55e83a17df6ee22462beefa
>>>>>>> 3e563af12ad87a828f24b680d1951b23b7571381
const SHELL = [
  './', './index.html', './dashboard.html', './register.html', './forgot-password.html', './offline.html',
  './manifest.json',
  './assets/css/tokens.css', './assets/css/base.css', './assets/css/components.css', './assets/css/auth.css',
  './assets/css/dashboard.css', './assets/css/modules.css', './assets/css/learning.css', './assets/css/redesign.css',
  './assets/img/logo.png', './assets/img/logo-mark.png', './assets/img/icons/icon-192.png', './assets/img/icons/icon-512.png',
];
const CDN_HOSTS = ['cdn.jsdelivr.net', 'cdnjs.cloudflare.com', 'unpkg.com', 'fonts.googleapis.com', 'fonts.gstatic.com'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(VERSION).then((c) => Promise.all(SHELL.map((u) => c.add(u).catch(() => null)))).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Never cache API / storage / realtime traffic.
  if (url.hostname.endsWith('supabase.co') || url.hostname.endsWith('supabase.in')) return;

  if (url.origin === self.location.origin) {
    // Network first so updates show up immediately; cache as fallback.
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(req, copy)); }
          return res;
        })
        .catch(() => caches.match(req, { ignoreSearch: req.mode === 'navigate' }).then((hit) => hit || (req.mode === 'navigate' ? caches.match('./offline.html') : undefined)))
    );
    return;
  }

  if (CDN_HOSTS.includes(url.hostname)) {
    // Versioned CDN files: cache first.
    event.respondWith(
      caches.match(req).then((hit) => hit || fetch(req).then((res) => {
        if (res.ok || res.type === 'opaque') { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(req, copy)); }
        return res;
      }))
    );
  }
});

// Clicking a system notification focuses the app.
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      const open = list.find((c) => c.url.includes('dashboard.html'));
      return open ? open.focus() : self.clients.openWindow('./dashboard.html');
    })
  );
});
