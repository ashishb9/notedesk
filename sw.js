/* NoteDesk service worker.
   HTML: network first, so pages never get trapped on a stale copy.
   CSS, JS and images: cache first, refreshed in the background.
   Error responses are never cached. Offline, a page URL with a query
   string falls back to the cached copy of that same page path.
   Bump CACHE_VERSION when core assets change in a breaking way. */
"use strict";

var CACHE_VERSION = "notedesk-v6";
var CORE = [
  "/",
  "/index.html",
  "/404.html",
  "/tools.html",
  "/troubleshoot.html",
  "/quiz.html",
  "/notes.html",
  "/style.css",
  "/script.js",
  "/tools.js",
  "/troubleshoot.js",
  "/quiz.js",
  "/manifest.json",
  "/img/favicon.png"
];

self.addEventListener("install", function (event) {
  event.waitUntil(
    caches.open(CACHE_VERSION).then(function (cache) {
      return cache.addAll(CORE);
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (key) {
        return key === CACHE_VERSION ? null : caches.delete(key);
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener("fetch", function (event) {
  var request = event.request;
  if (request.method !== "GET") return;
  var url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  var isHtml = request.mode === "navigate" ||
    (request.headers.get("accept") || "").indexOf("text/html") !== -1;

  if (isHtml) {
    event.respondWith(
      fetch(request).then(function (response) {
        if (response && response.ok) {
          var copy = response.clone();
          caches.open(CACHE_VERSION).then(function (cache) { cache.put(request, copy); });
        }
        return response;
      }).catch(function () {
        return caches.match(request, { ignoreSearch: true }).then(function (cached) {
          if (cached) return cached;
          return caches.match(url.pathname).then(function (byPath) {
            return byPath || caches.match("/404.html");
          });
        });
      })
    );
    return;
  }

  event.respondWith(
    caches.match(request, { ignoreSearch: true }).then(function (cached) {
      var network = fetch(request).then(function (response) {
        if (response && response.ok) {
          var copy = response.clone();
          caches.open(CACHE_VERSION).then(function (cache) { cache.put(request, copy); });
        }
        return response;
      }).catch(function () { return cached; });
      return cached || network;
    })
  );
});
