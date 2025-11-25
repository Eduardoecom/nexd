
const CACHE_NAME = 'conexao-driver-maps-v1';
const TILE_DOMAIN = 'tile.openstreetmap.org';

self.addEventListener('install', (event) => {
    self.skipWaiting();
});

self.addEventListener('activate', (event) => {
    event.waitUntil(clients.claim());
});

self.addEventListener('fetch', (event) => {
    const url = new URL(event.request.url);

    // Intercept requests to OpenStreetMap
    if (url.hostname === TILE_DOMAIN) {
        event.respondWith(
            caches.match(event.request).then((cachedResponse) => {
                // Return cached tile if available
                if (cachedResponse) {
                    return cachedResponse;
                }

                // Otherwise fetch from network and cache it
                return fetch(event.request).then((networkResponse) => {
                    if (!networkResponse || networkResponse.status !== 200 || networkResponse.type !== 'basic' && networkResponse.type !== 'cors' && networkResponse.type !== 'opaque') {
                        return networkResponse;
                    }

                    const responseToCache = networkResponse.clone();
                    caches.open(CACHE_NAME).then((cache) => {
                        cache.put(event.request, responseToCache);
                    });

                    return networkResponse;
                }).catch(() => {
                    // Fallback logic implies returning nothing or a placeholder if offline and not in cache
                    // Leaflet handles missing tiles gracefully usually
                });
            })
        );
    }
});
