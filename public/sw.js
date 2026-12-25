const CACHE_NAME = 'starkar-v2';
const PRECACHE_URLS = [
  '/starkar/',
  '/starkar/index.html',
  '/starkar/offline.html',
  '/starkar/manifest.webmanifest',
  '/starkar/icons/icon-192.png',
  '/starkar/icons/icon-512.png',
  '/starkar/icons/maskable-512.png',
];

const BYPASS_HOSTS = [
  'firestore.googleapis.com',
  'identitytoolkit.googleapis.com',
  'securetoken.googleapis.com',
  'firebaseinstallations.googleapis.com',
  'fcmregistrations.googleapis.com',
  'www.googleapis.com',
  'apis.google.com',
  'accounts.google.com',
  'firebaseapp.com',
  'googleusercontent.com',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      Promise.allSettled(
        PRECACHE_URLS.map((url) => cache.add(url).catch(() => {}))
      )
    )
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

  // Never cache version.json, API calls, auth handler paths, or Firebase Auth/Firestore traffic.
  if (
    url.pathname.endsWith('/version.json') ||
    url.pathname.includes('/api/') ||
    url.pathname.includes('/__/auth/') ||
    BYPASS_HOSTS.some((host) => url.hostname.includes(host))
  ) {
    return;
  }

  // Page navigations: try network, fall back to cached app shell or offline.html.
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put('/starkar/index.html', copy));
          }
          return response;
        })
        .catch(() =>
          caches.match(request).then(
            (cached) =>
              cached ||
              caches.match('/starkar/index.html') ||
              caches.match('/starkar/') ||
              caches.match('/starkar/offline.html')
          )
        )
    );
    return;
  }

  // Cache-first for static assets under /starkar/ and fonts.
  if (
    url.origin === self.location.origin ||
    url.hostname === 'fonts.googleapis.com' ||
    url.hostname === 'fonts.gstatic.com'
  ) {
    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached) return cached;
        return fetch(request)
          .then((response) => {
            if (response && (response.ok || response.type === 'opaque')) {
              const copy = response.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
            }
            return response;
          })
          .catch(() => caches.match('/starkar/icons/icon-192.png'));
      })
    );
  }
});
