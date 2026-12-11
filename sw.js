// =========================================================
// Offline support. Saves the app files on the phone.
// Raise VERSION in every update (and in js/config.js):
// that's what tells phones a new version exists.
// =========================================================
const VERSION = 'training-v3';
const PREFIX = 'training-';         // the Tracker app at the same address has its own caches

const FILES = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/style.css',
  './js/app.js',
  './js/ui.js',
  './js/db.js',
  './js/state.js',
  './js/config.js',
  './js/habits.js',
  './js/calshell.js',
  './js/workout.js',
  './js/wlog.js',
  './js/wcal.js',
  './js/running.js',
  './js/runcal.js',
  './js/cycling.js',
  './js/ridecal.js',
  './js/settings.js',
  './js/backup.js',
  './js/themes.js',
  './js/safety.js',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(VERSION).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith(PREFIX) && k !== VERSION && k !== VERSION + '-fonts').map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// App files: from the saved copy first (works offline).
// Fonts and anything else: from the network, falling back to a saved copy.
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  if (url.origin === self.location.origin) {
    event.respondWith(
      caches.open(VERSION).then((c) => c.match(req, { ignoreSearch: true })).then((hit) => hit || fetch(req))
    );
    return;
  }

  if (url.hostname.endsWith('fonts.googleapis.com') || url.hostname.endsWith('fonts.gstatic.com')) {
    event.respondWith(
      caches.open(VERSION + '-fonts').then(async (c) => {
        const hit = await c.match(req);
        if (hit) return hit;
        try { const res = await fetch(req); c.put(req, res.clone()); return res; }
        catch (e) { return hit || Response.error(); }
      })
    );
  }
});
