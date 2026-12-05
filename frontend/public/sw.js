const CACHE_NAME = "naba-pwa-v1";
const STATIC_ASSETS = ["/", "/manifest.json", "/logo.png"];

self.addEventListener("install", (event) => {
	event.waitUntil(
		caches.open(CACHE_NAME).then((cache) => {
			return cache.addAll(STATIC_ASSETS).catch(() => {});
		})
	);
	self.skipWaiting();
});

self.addEventListener("activate", (event) => {
	event.waitUntil(
		caches.keys().then((keys) =>
			Promise.all(
				keys.map((key) => {
					if (key !== CACHE_NAME) {
						return caches.delete(key);
					}
					return null;
				})
			)
		)
	);
	self.clients.claim();
});

self.addEventListener("fetch", (event) => {
	const { request } = event;
	const url = new URL(request.url);

	// Never intercept API, Socket.io, or non-GET requests
	if (
		request.method !== "GET" ||
		url.pathname.startsWith("/api/") ||
		url.pathname.startsWith("/socket.io/")
	) {
		return;
	}

	event.respondWith(
		fetch(request).catch(() => {
			return caches.match(request).then((cached) => cached || caches.match("/"));
		})
	);
});
