// Keeps the editor working offline. Large parts are stored the first time they are used.
const PARTS = 'parts-21686c5448', V = 'app-82f5fd8fae', CORE = ["./", "app.css", "sample.jpg", "manifest.webmanifest", "icons/192.png", "js/ai-worker.js", "js/app.js", "js/auto.js", "js/codec-worker.js", "js/formats.js", "js/gl.js", "js/luts.js", "js/pwa.js", "js/remove.js", "js/weights.js", "vendor/fflate.js", "vendor/jpeg/mozjpeg_enc.js", "vendor/jpeg/mozjpeg_enc.wasm"];
self.addEventListener('install', e => e.waitUntil(caches.open(V).then(c => c.addAll(CORE.map(u => new Request(u, { cache: 'reload' }))))));
self.addEventListener('message', e => { if (e.data === 'update') self.skipWaiting(); });
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => /^(app|parts)-/.test(k) && k !== V && k !== PARTS).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url), scope = new URL(self.registration.scope);
  if (e.request.method === 'POST' && u.pathname === scope.pathname + 'share') return e.respondWith((async () => {
    const f = await e.request.formData(), c = await caches.open('shared'); let i = 0;
    for (const x of f.getAll('photos')) await c.put(scope.href + 'shared-' + i++, new Response(x, { headers: { 'content-type': x.type || 'application/octet-stream', 'x-name': encodeURIComponent(x.name) } }));
    return Response.redirect(scope.href + '?shared', 303);
  })());
  if (e.request.method !== 'GET') return; const font = /^fonts\.(googleapis|gstatic)\.com$/.test(u.hostname); if (u.origin !== scope.origin && !font) return;
  e.respondWith((async () => { const big = u.origin === scope.origin && /\/(vendor|models)\//.test(u.pathname), core = await caches.open(V), c = big ? await caches.open(PARTS) : core, key = e.request.mode === 'navigate' ? scope.href : e.request, hit = await core.match(key) || await c.match(key); if (hit) return hit; const r = await fetch(e.request); if (r.ok) e.waitUntil(c.put(key, r.clone())); return r; })());
});
