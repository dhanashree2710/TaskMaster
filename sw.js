// TaskMaster service worker — makes the site installable and keeps the
// app shell available on flaky connections. Data always comes live from
// Supabase; only the app's own files and CDN libraries are cached.
const VERSION = 'tm-v4-2026-12-31d';
const SHELL = [
  './', './index.html', './dashboard.html', './register.html', './forgot-password.html', './offline.html',
  './manifest.json',
  './assets/css/tokens.css', './assets/css/base.css', './assets/css/components.css', './assets/css/auth.css',
  './assets/css/dashboard.css', './assets/css/modules.css', './assets/css/learning.css', './assets/css/redesign.css', './assets/css/work.css',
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

// ---------- Web Push: alerts when the app is closed ----------
self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch (_) { data = { title: 'TaskMaster', body: event.data ? event.data.text() : '' }; }
  event.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    // App is open and in front: it already shows a toast via realtime.
    if (wins.some((c) => c.visibilityState === 'visible' && c.focused)) return;
    await self.registration.showNotification(data.title || 'TaskMaster', {
      body: data.body || '',
      icon: 'assets/img/icons/icon-192.png',
      badge: 'assets/img/icons/favicon-48.png',
      tag: data.tag || undefined,
      renotify: !!data.tag,
      vibrate: [120, 60, 120],
      data: { link: data.link || '' },
    });
    if (self.navigator && self.navigator.setAppBadge && data.unread) self.navigator.setAppBadge(data.unread).catch(() => {});
  })());
});

// Clicking a system notification opens (or focuses) the app on the right page.
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const link = (event.notification.data && event.notification.data.link) || '';
  const hash = link ? '#' + link.replace(/^page-/, '') : '';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      const open = list.find((c) => c.url.includes('dashboard.html'));
      if (open) {
        open.postMessage({ type: 'open-link', link });
        return open.focus();
      }
      return self.clients.openWindow('./dashboard.html' + hash);
    })
  );
});
