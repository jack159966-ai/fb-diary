'use strict';
const version = '0.8';
const cacheName = 'fb-diary-iphone-v08';
const scope = self.registration.scope;
const launch = new URL('./', scope).href;
const shell = new URL('index.html', scope).href;
const assets = ['mobile-storage.js', `manifest.webmanifest?v=${version}`, `icon-192.png?v=${version}`, `icon-512.png?v=${version}`, 'sample.jpg']
  .map(path => new URL(path, scope).href);

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    const response = await fetch(launch, {cache: 'reload'});
    if (!response.ok) {
      throw Error('Could not download the app page');
    }
    const html = await response.text();
    if (!html.includes(`name="diary-version" content="${version}"`)) {
      throw Error('The app page is not the expected version');
    }
    const document = new Response(html, {
      headers: {'Content-Type': 'text/html; charset=utf-8'}
    });
    await Promise.all([cache.put(launch, document), cache.addAll(assets.map(url => new Request(url, {cache: 'reload'})))]);
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('message', event => {
  if (event.data !== 'diary-offline-check' || !event.ports.length) return;
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    const responses = await Promise.all([launch, ...assets].map(url => cache.match(url)));
    event.ports[0].postMessage({version, ready: responses.every(Boolean)});
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  const route = url.origin + url.pathname;
  if (request.mode === 'navigate' && (route === launch || route === shell)) {
    event.respondWith(caches.open(cacheName).then(async cache => (await cache.match(launch)) || fetch(request)));
  } else if (assets.includes(url.href)) {
    event.respondWith(caches.open(cacheName).then(async cache => (await cache.match(request)) || fetch(request)));
  }
});
