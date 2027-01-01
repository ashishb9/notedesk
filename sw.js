/* NoteDesk service worker.
   HTML: network first, so pages never get trapped on a stale copy.
   CSS, JS and images: cache first, refreshed in the background.
   Error responses are never cached. Offline, a page URL with a query
   string falls back to the cached copy of that same page path, then to
   the root-absolute 404 page.
   Bump CACHE_VERSION when core assets change in a breaking way, and
   keep the ?v= asset version in pages in step with it. */
"use strict";

var CACHE_VERSION = "notedesk-v41";
var CORE = [
  "/tools-v23.js?v=41",
  "/tools-v29.js?v=41",
  "/",
  "/index.html",
  "/404.html",
  "/tools.html",
  "/troubleshoot.html",
  "/notes.html",
  "/about.html",
  "/contact.html",
  "/privacy.html",
  "/terms.html",
  "/changelog.html",
  "/categories/pdf-documents.html",
  "/categories/image-photo.html",
  "/categories/text-writing.html",
  "/categories/developer-data.html",
  "/categories/network-it.html",
  "/categories/windows-hardware.html",
  "/categories/security-privacy.html",
  "/categories/money-calculators.html",
  "/categories/date-time-everyday.html",
  "/categories/generators-qr.html",
  "/tools/qr-code-generator.html",
  "/tools/wifi-qr-code-generator.html",
  "/tools/ip-address-converter.html",
  "/tools/ipv4-range-expander.html",
  "/tools/mac-vendor-lookup.html",
  "/tools/yaml-json-converter.html",
  "/tools/json-to-csv-converter.html",
  "/tools/list-converter.html",
  "/tools/url-parser.html",
  "/tools/user-agent-parser.html",
  "/tools/text-statistics-case-converter.html",
  "/tools/docker-run-to-compose.html",
  "/tools/git-cheatsheet.html",
  "/tools/regex-cheatsheet.html",
  "/tools/email-header-analyzer.html",
  "/tools/sql-formatter.html",
  "/tools/xml-formatter.html",
  "/tools/markdown-editor.html",
  "/tools/number-base-converter.html",
  "/tools/csv-to-json-converter.html",
  "/tools/keyboard-tester.html",
  "/tools/mouse-tester.html",
  "/tools/dead-pixel-test.html",
  "/tools/microphone-test.html",
  "/tools/webcam-test.html",
  "/tools/favicon-generator.html",
  "/tools/gitignore-generator.html",
  "/tools/nato-phonetic-alphabet.html",
  "/tools/date-calculator.html",
  "/tools/gamepad-tester.html",
  "/tools/what-is-my-ip.html",
  "/tools/whois-domain-lookup.html",
  "/tools/image-compressor.html",
  "/tools/image-resize-convert.html",
  "/tools/pdf-merge.html",
  "/tools/pdf-to-word.html",
  "/tools/word-to-pdf.html",
  "/tools/html-text-to-pdf.html",
  "/tools/pdf-repair.html",
  "/tools/pdf-flatten.html",
  "/tools/pdf-grayscale.html",
  "/tools/pdf-alternate-mix.html",
  "/tools/pdf-n-up.html",
  "/tools/pdf-header-footer.html",
  "/tools/pdf-add-text.html",
  "/tools/pdf-sign.html",
  "/tools/pdf-resize-pages.html",
  "/tools/pdf-crop.html",
  "/tools/pdf-metadata-editor.html",
  "/tools/pdf-to-text.html",
  "/tools/pdf-to-image.html",
  "/tools/pdf-watermark.html",
  "/tools/pdf-page-numbers.html",
  "/tools/pdf-organize.html",
  "/tools/pdf-delete-pages.html",
  "/tools/pdf-extract-pages.html",
  "/tools/pdf-rotate.html",
  "/tools/pdf-compress.html",
  "/tools/pdf-split.html",
  "/tools/jpg-to-pdf.html",
  "/tools/exif-viewer-remover.html",
  "/tools/http-headers-checker.html",
  "/tools/color-contrast-checker.html",
  "/tools/unit-converter.html",
  "/tools/percentage-calculator.html",
  "/tools/emi-calculator.html",
  "/tools/gst-calculator.html",
  "/tools/speaker-test.html",
  "/tools/refresh-rate-test.html",
  "/tools/printer-test-page.html",
  "/notes.json",
  "/style.css?v=41",
  "/script.js?v=41",
  "/tools.js?v=41",
  "/tools-v18.js?v=41",
  "/tools-v19.js?v=41",
  "/tools-v20.js?v=41",
  "/tools-v22.js?v=41",
  "/troubleshoot.js?v=41",
  "/manifest.json",
  "/img/favicon.png"
];

self.addEventListener("install", function (event) {
  event.waitUntil(
    caches.open(CACHE_VERSION).then(function (cache) {
      /* Cache each file on its own: one missing or failed file must
         not kill the whole install. */
      return Promise.allSettled(CORE.map(function (url) {
        return cache.add(url);
      }));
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
        if (response && response.ok && !url.search) {
          var copy = response.clone();
          caches.open(CACHE_VERSION).then(function (cache) { cache.put(request, copy); });
        }
        return response;
      }).catch(function () {
        return caches.match(request, { ignoreSearch: true }).then(function (cached) {
          if (cached) return cached;
          return caches.match(url.pathname).then(function (byPath) {
            if (byPath) return byPath;
            return caches.match("/404.html").then(function (notFound) {
              if (notFound) return notFound;
              return caches.match("/").then(function (home) {
                return home || new Response(
                  "<!DOCTYPE html><html lang=\"en\"><head><meta charset=\"UTF-8\"><title>Offline | NoteDesk</title></head><body><h1>You are offline.</h1><p>NoteDesk could not load this page. Reconnect and try again, or open the <a href=\"/\">home page</a>.</p></body></html>",
                  { status: 503, headers: { "Content-Type": "text/html; charset=UTF-8" } }
                );
              });
            });
          });
        });
      })
    );
    return;
  }

  /* Assets, including versioned ones such as style.css?v=41: ignoreSearch
     lets a versioned request hit the precached copy, and the background
     fetch stores the exact versioned URL for next time. */
  event.respondWith(
    caches.match(request, { ignoreSearch: true }).then(function (cached) {
      var network = fetch(request).then(function (response) {
        if (response && response.ok && /\.(css|js|png|jpg|jpeg|webp|svg|ico|json)$/.test(url.pathname)) {
          var copy = response.clone();
          caches.open(CACHE_VERSION).then(function (cache) { cache.put(request, copy); });
        }
        return response;
      }).catch(function () { return cached; });
      return cached || network;
    })
  );
});
