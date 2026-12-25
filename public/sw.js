const CACHE_NAME = 'starkar-cache-v1.0.1';
const BASE_PATH = self.registration && self.registration.scope
  ? new URL(self.registration.scope).pathname
  : '/starkar/';

const CORE_ASSETS = [
  `${BASE_PATH}`,
  `${BASE_PATH}index.html`,
  `${BASE_PATH}offline.html`,
  `${BASE_PATH}manifest.webmanifest`,
  `${BASE_PATH}icon.svg`,
  `${BASE_PATH}apple-touch-icon.png`,
  `${BASE_PATH}icons/icon-192.png`,
  `${BASE_PATH}icons/icon-512.png`,
  `${BASE_PATH}icons/maskable-512.png`,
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
];

function shouldBypass(url) {
  if (url.pathname.endsWith('/version.json') || url.pathname === '/version.json') {
    return true;
  }
  if (url.pathname.includes('/api/')) {
    return true;
  }
  return BYPASS_HOSTS.some((host) => url.hostname.includes(host));
}

function isCacheableStaticAsset(request, url) {
  if (url.origin !== self.location.origin) {
    // Cache Google Fonts stylesheets/fonts for offline typography.
    return (
      url.hostname === 'fonts.googleapis.com' ||
      url.hostname === 'fonts.gstatic.com'
    );
  }
  const dest = request.destination;
  if (
    dest === 'style' ||
    dest === 'script' ||
    dest === 'image' ||
    dest === 'font' ||
    dest === 'manifest'
  ) {
    return true;
  }
  return /\.(css|js|mjs|png|jpg|jpeg|svg|webp|ico|woff2?|webmanifest)$/i.test(url.pathname);
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      await Promise.allSettled(
        CORE_ASSETS.map(async (assetUrl) => {
          try {
            const response = await fetch(assetUrl, { cache: 'reload' });
            if (response && response.ok) {
              await cache.put(assetUrl, response);
            }
          } catch {
            // Skip individual missing assets so install still succeeds.
          }
        })
      );
      self.skipWaiting();
    })()
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => key.startsWith('starkar-cache-') && key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      );
      await self.clients.claim();
    })()
  );
});

self.addEventListener('message', (event) => {
  if (!event.data || typeof event.data !== 'object') return;
  if (event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
  if (event.data.type === 'CLEAR_CACHE') {
    event.waitUntil(
      caches.keys().then((keys) => Promise.all(keys.map((key) => caches.delete(key))))
    );
  }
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

  // Always bypass version.json, API routes, and Firebase Auth/Firestore calls.
  if (shouldBypass(url)) {
    return;
  }

  // HTML page navigations: cache-first with offline fallback page.
  if (request.mode === 'navigate') {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE_NAME);
        try {
          const networkResponse = await fetch(request);
          if (networkResponse && networkResponse.ok) {
            cache.put(`${BASE_PATH}index.html`, networkResponse.clone()).catch(() => {});
          }
          return networkResponse;
        } catch {
          const cachedIndex =
            (await cache.match(request)) ||
            (await cache.match(`${BASE_PATH}index.html`)) ||
            (await cache.match(`${BASE_PATH}`));
          if (cachedIndex) return cachedIndex;

          const offlinePage = await cache.match(`${BASE_PATH}offline.html`);
          if (offlinePage) return offlinePage;

          return new Response('You are offline', {
            status: 503,
            headers: { 'Content-Type': 'text/plain; charset=utf-8' },
          });
        }
      })()
    );
    return;
  }

  // Cache-first strategy for CSS, JS, manifest, icons, images, and fonts.
  if (isCacheableStaticAsset(request, url)) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE_NAME);
        const cached = await cache.match(request);
        if (cached) {
          return cached;
        }
        try {
          const networkResponse = await fetch(request);
          if (
            networkResponse &&
            (networkResponse.ok || networkResponse.type === 'opaque')
          ) {
            cache.put(request, networkResponse.clone()).catch(() => {});
          }
          return networkResponse;
        } catch {
          if (request.destination === 'image') {
            const fallbackIcon = await cache.match(`${BASE_PATH}icons/icon-192.png`);
            if (fallbackIcon) return fallbackIcon;
          }
          return new Response('', { status: 504, statusText: 'Offline' });
        }
      })()
    );
  }
});
