const CACHE = "chatgpt-hub-v1";
const ASSETS = [
  "./",
  "./index.html",
  "./styles.css",
  "./app.js",
  "./manifest.json",
  "./icons/icon-192.png",
  "./icons/icon-512.png"
];

self.addEventListener("install", (e)=>{
  e.waitUntil(caches.open(CACHE).then(c=>c.addAll(ASSETS)));
  self.skipWaiting();
});

self.addEventListener("activate", (e)=>{
  e.waitUntil((async ()=>{
    const keys = await caches.keys();
    await Promise.all(keys.map(k=>k!==CACHE ? caches.delete(k) : null));
    self.clients.claim();
  })());
});

self.addEventListener("fetch", (e)=>{
  const url = new URL(e.request.url);
  if(url.origin !== location.origin) return; // don't cache external
  e.respondWith((async ()=>{
    const cached = await caches.match(e.request);
    if(cached) return cached;
    const resp = await fetch(e.request);
    return resp;
  })());
});
