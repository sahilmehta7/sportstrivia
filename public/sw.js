/* Keep dynamic pages, session data and quiz responses out of Cache Storage. */
importScripts("/sw-push.js");

self.addEventListener("install", event => event.waitUntil(self.skipWaiting()));
self.addEventListener("activate", event => {
  const legacy = new Set([
    "start-url", "apis", "pages", "pages-rsc", "pages-rsc-prefetch", "next-data",
    "static-data-assets", "cross-origin", "next-image", "next-static-js-assets",
    "google-fonts-webfonts", "google-fonts-stylesheets", "static-font-assets",
    "static-image-assets", "static-audio-assets", "static-video-assets",
    "static-js-assets", "static-style-assets",
  ]);
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => legacy.has(key) ||
      (key.startsWith("workbox-precache-") && key.endsWith(self.registration.scope)))
      .map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

const offline = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Offline | Sports Trivia</title>
<style>
body{margin:0;background:#101820;color:#fff;font:1rem/1.5 system-ui;min-height:100svh;display:grid;place-items:center}
main{padding:1.5rem;max-width:28rem}strong{letter-spacing:.08em;text-transform:uppercase}
h1{font-size:clamp(2rem,8vw,3rem);line-height:1.1;margin-bottom:.5rem}
p{color:#d5dee6}button{font:inherit;font-weight:700;padding:.85rem 1.4rem;border:0;cursor:pointer}
button:focus-visible{outline:3px solid #fff;outline-offset:5px}
</style></head><body><main><strong>Sports Trivia</strong><h1>You’re offline</h1>
<p>Reconnect to load this page and continue playing.</p>
<button onclick="location.reload()">Try again</button></main></body></html>`;

self.addEventListener("fetch", event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.mode !== "navigate" || request.method !== "GET" ||
      url.origin !== self.location.origin || /^\/api(?:\/|$)/.test(url.pathname)) return;
  event.respondWith(fetch(request).catch(() => new Response(offline, {
    status: 503, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
  })));
});
