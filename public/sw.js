/**
 * DMI College Hostel Management PWA - Service Worker
 * Version: 1.0.0
 */

const CACHE_VERSION = "dmi-hostel-v1.0.1";
const STATIC_CACHE = `${CACHE_VERSION}-static`;
const DYNAMIC_CACHE = `${CACHE_VERSION}-dynamic`;

const PRECACHE_ASSETS = [
  "/",
  "/offline",
  "/manifest.json",
  "/icons/icon-192x192.png",
  "/icons/icon-512x512.png",
  "/icons/apple-touch-icon.png",
  "/images/dmi-foundations-logo.png",
];

// Patterns that must NEVER be cached by the service worker
const NEVER_CACHE_PATTERNS = [
  /\/api\//,
  /\/mock\//,
  /\/_next\//,
  /__nextjs/,
  /session/,
  /gateQr/,
  /auth/,
  /\?source=pwa/,
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(STATIC_CACHE).then((cache) => {
      return cache.addAll(PRECACHE_ASSETS);
    })
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.map((key) => {
          if (key !== STATIC_CACHE && key !== DYNAMIC_CACHE) {
            return caches.delete(key);
          }
        })
      );
    }).then(() => self.clients.claim())
  );
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);

  // 1. Only handle GET requests
  if (request.method !== "GET") return;

  // 2. Strictly bypass cache for Next.js internal bundles, APIs, and dynamic sensitive requests
  if (
    url.pathname.startsWith("/_next/") ||
    url.pathname.includes("__nextjs") ||
    NEVER_CACHE_PATTERNS.some((pattern) => pattern.test(url.pathname) || pattern.test(url.search))
  ) {
    return;
  }

  // 3. Navigation requests: Network-first, fallback to /offline page
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .catch(() => {
          return caches.match("/offline").then((res) => {
            return res || new Response(
              "<!DOCTYPE html><html><body><h1>You are offline</h1><p>Please check your connection and retry.</p></body></html>",
              { headers: { "Content-Type": "text/html" } }
            );
          });
        })
    );
    return;
  }

  // 4. Static assets (images, fonts, scripts, stylesheets): Stale-while-revalidate
  if (
    request.destination === "style" ||
    request.destination === "script" ||
    request.destination === "image" ||
    request.destination === "font"
  ) {
    event.respondWith(
      caches.match(request).then((cachedResponse) => {
        const fetchPromise = fetch(request).then((networkResponse) => {
          if (networkResponse && networkResponse.status === 200) {
            const clone = networkResponse.clone();
            caches.open(DYNAMIC_CACHE).then((cache) => {
              cache.put(request, clone);
            });
          }
          return networkResponse;
        }).catch(() => cachedResponse);

        return cachedResponse || fetchPromise;
      })
    );
  }
});

// Background Web Push Notification Listener
self.addEventListener("push", (event) => {
  let payload = {
    title: "DMI Hostel Update",
    body: "You have a new hostel notification.",
    icon: "/icons/icon-192x192.png",
    badge: "/icons/icon-192x192.png",
    url: "/",
    tag: "dmi-hostel-notification",
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      payload = {
        ...payload,
        ...parsed,
        body: parsed.body || parsed.message || payload.body,
      };
    } catch {
      const text = event.data.text();
      if (text) {
        payload.body = text;
      }
    }
  }

  const options = {
    body: payload.body,
    icon: payload.icon || "/icons/icon-192x192.png",
    badge: payload.badge || "/icons/icon-192x192.png",
    tag: payload.tag || "dmi-hostel-notification",
    renotify: true,
    vibrate: [100, 50, 100],
    data: {
      url: sanitizeNotificationUrl(payload.url),
      passId: payload.passId || null,
      notificationId: payload.notificationId || null,
      type: payload.type || "info",
    },
  };

  event.waitUntil(self.registration.showNotification(payload.title, options));
});

// Sanitize notification navigation target to same-origin paths only
function sanitizeNotificationUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== "string") return "/";
  const trimmed = rawUrl.trim();
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed, self.location.origin);
    if (parsed.origin === self.location.origin) {
      return `${parsed.pathname}${parsed.search}${parsed.hash}` || "/";
    }
  } catch {
    // ignore malformed URL
  }
  return "/";
}

// Open relevant portal route when user clicks a push notification and mark read when available
self.addEventListener("notificationclick", (event) => {
  event.notification.close();

  const targetUrl = sanitizeNotificationUrl(event.notification?.data?.url);
  const notificationId = event.notification?.data?.notificationId;

  const markReadPromise = notificationId
    ? fetch(`/api/notifications/${encodeURIComponent(String(notificationId))}`, {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ read: true }),
      }).catch(() => {})
    : Promise.resolve();

  const navigatePromise = self.clients
    .matchAll({ type: "window", includeUncontrolled: true })
    .then((windowClients) => {
      for (const client of windowClients) {
        try {
          const clientUrl = new URL(client.url);
          if (clientUrl.origin === self.location.origin && "focus" in client) {
            if ("navigate" in client && `${clientUrl.pathname}${clientUrl.search}` !== targetUrl) {
              client.navigate(targetUrl).catch(() => {});
            }
            return client.focus();
          }
        } catch {
          // ignore invalid client URL
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    });

  event.waitUntil(Promise.all([markReadPromise, navigatePromise]));
});
