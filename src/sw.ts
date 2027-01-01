/// <reference lib="webworker" />
import {CacheableResponsePlugin} from 'workbox-cacheable-response';
import {clientsClaim} from 'workbox-core';
import {ExpirationPlugin} from 'workbox-expiration';
import {cleanupOutdatedCaches, createHandlerBoundToURL, precacheAndRoute} from 'workbox-precaching';
import {NavigationRoute, registerRoute} from 'workbox-routing';
import {CacheFirst} from 'workbox-strategies';

declare const self: ServiceWorkerGlobalScope & {
  __WB_MANIFEST: Array<{revision: string | null; url: string}>;
};

self.skipWaiting();
clientsClaim();

cleanupOutdatedCaches();
precacheAndRoute(self.__WB_MANIFEST || []);

try {
  registerRoute(
    new NavigationRoute(createHandlerBoundToURL('/index.html'), {
      denylist: [/^\/api\//, /^\/__\//],
    }),
  );
} catch {
  // In dev mode, index.html may not be in the precache manifest.
}

registerRoute(
  ({url}) => url.origin === 'https://fonts.googleapis.com',
  new CacheFirst({
    cacheName: 'google-fonts-cache',
    plugins: [
      new ExpirationPlugin({maxEntries: 10, maxAgeSeconds: 60 * 60 * 24 * 365}),
      new CacheableResponsePlugin({statuses: [0, 200]}),
    ],
  }),
);

registerRoute(
  ({url}) => url.origin === 'https://fonts.gstatic.com',
  new CacheFirst({
    cacheName: 'gstatic-fonts-cache',
    plugins: [
      new ExpirationPlugin({maxEntries: 10, maxAgeSeconds: 60 * 60 * 24 * 365}),
      new CacheableResponsePlugin({statuses: [0, 200]}),
    ],
  }),
);

self.addEventListener('push', (event: PushEvent) => {
  let title = 'Neha Dance and Fitness';
  let body = 'You have a new update.';
  let url = '/';
  let tag = 'ndf-update';

  if (event.data) {
    try {
      const data = event.data.json() as {
        title?: string;
        body?: string;
        url?: string;
        tag?: string;
      };
      if (typeof data.title === 'string' && data.title.trim()) title = data.title;
      if (typeof data.body === 'string' && data.body.trim()) body = data.body;
      if (typeof data.url === 'string' && data.url.startsWith('/')) url = data.url;
      if (typeof data.tag === 'string' && data.tag.trim()) tag = data.tag;
    } catch {
      const text = event.data.text();
      if (text) body = text;
    }
  }

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      tag,
      data: {url},
    }),
  );
});

self.addEventListener('notificationclick', (event: NotificationEvent) => {
  event.notification.close();
  const rawUrl = (event.notification.data as {url?: string} | undefined)?.url || '/';
  const safePath = rawUrl.startsWith('/') && !rawUrl.startsWith('//') ? rawUrl : '/';
  const fullUrl = new URL(safePath, self.location.origin).toString();

  event.waitUntil(
    self.clients.matchAll({type: 'window', includeUncontrolled: true}).then((clientList) => {
      const sameOrigin = clientList.filter((client) => {
        try {
          return new URL(client.url).origin === self.location.origin;
        } catch {
          return false;
        }
      });
      const targetClient = sameOrigin[0] || clientList[0];
      if (targetClient && 'focus' in targetClient) {
        targetClient.postMessage({type: 'ndf-navigate', url: safePath});
        return targetClient.focus();
      }
      return self.clients.openWindow(fullUrl);
    }),
  );
});
