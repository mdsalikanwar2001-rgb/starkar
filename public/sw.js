const CACHE_NAME = 'starkar-v3';
const PRECACHE_URLS = [
  '/starkar/',
  '/starkar/index.html',
  '/starkar/offline.html',
  '/starkar/manifest.webmanifest',
  '/starkar/icons/icon-192.png',
  '/starkar/icons/icon-512.png',
  '/starkar/icons/maskable-512.png',
];

const STATIC_EXTENSIONS = [
  '.js',
  '.mjs',
  '.css',
  '.png',
  '.jpg',
  '.jpeg',
  '.svg',
  '.ico',
  '.webp',
  '.woff',
  '.woff2',
  '.ttf',
  '.webmanifest',
];

const FONT_HOSTS = new Set(['fonts.googleapis.com', 'fonts.gstatic.com']);

const AUTH_QUERY_KEYS = [
  'apiKey',
  'oobCode',
  'authType',
  'code',
  'state',
  'id_token',
  'access_token',
];

function shouldBypassCompletely(url) {
  const host = url.hostname.toLowerCase();
  const path = url.pathname;

  // Never touch Firebase reserved routes (/__/auth/, /__/firebase/, etc.)
  if (
    path.includes('/__/') ||
    path.includes('/__/auth') ||
    path.includes('/__/firebase') ||
    path.includes('/api/') ||
    path.endsWith('/version.json')
  ) {
    return true;
  }

  // Never touch OAuth/auth callback URLs
  for (const key of AUTH_QUERY_KEYS) {
    if (url.searchParams.has(key)) {
      return true;
    }
  }

  // Allow caching Google Fonts only; bypass ALL other cross-origin requests
  // (Firebase Auth, Identity Toolkit, Firestore, Storage, Google OAuth, gstatic, etc.)
  if (url.origin !== self.location.origin) {
    return !FONT_HOSTS.has(host);
  }

  // For same-origin, only handle requests inside /starkar/
  if (!path.startsWith('/starkar/')) {
    return true;
  }

  return false;
}

function isStaticAsset(request, url) {
  const dest = request.destination;
  if (dest === 'style' || dest === 'script' || dest === 'image' || dest === 'font' || dest === 'manifest') {
    return true;
  }
  const lower = url.pathname.toLowerCase();
  return STATIC_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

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
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  if (request.cache === 'only-if-cached' && request.mode !== 'same-origin') return;

  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

  // COMPLETELY disable Service Worker for /__/auth/, Firebase, Google OAuth, APIs, version.json, and non-font cross-origin requests.
  if (shouldBypassCompletely(url)) {
    return;
  }

  // Page navigations: network-first, fall back to cached app shell or offline.html.
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.ok && response.type === 'basic') {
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

  // Cache-first strictly for static assets under /starkar/ and Google Fonts.
  if (isStaticAsset(request, url) || FONT_HOSTS.has(url.hostname.toLowerCase())) {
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
          .catch((err) => {
            if (request.destination === 'image') {
              return caches.match('/starkar/icons/icon-192.png');
            }
            throw err;
          });
      })
    );
  }
});
