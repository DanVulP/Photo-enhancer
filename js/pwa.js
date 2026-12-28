// Home-screen install, offline use, and photos shared from other apps
const b = document.getElementById('install'); let ask = null;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); ask = e; b.hidden = false; });
b.onclick = async () => { if (!ask) return; ask.prompt(); await ask.userChoice; ask = null; b.hidden = true; };
addEventListener('appinstalled', () => { b.hidden = true; });
navigator.storage?.persist?.().catch(() => {});
if ('serviceWorker' in navigator) {
  const reg = await navigator.serviceWorker.register('./sw.js').catch(() => null), up = document.getElementById('update');
  if (reg) {
    const offer = () => { if (reg.waiting && navigator.serviceWorker.controller) up.hidden = false; };
    reg.addEventListener('updatefound', () => reg.installing?.addEventListener('statechange', offer)); offer();
    up.onclick = () => { navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), { once: true }); reg.waiting?.postMessage('update'); };
    document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => {}); });
  }
  if (location.search.includes('shared')) {
    history.replaceState(null, '', './'); const c = await caches.open('shared'), files = [];
    for (const k of await c.keys()) { const r = await c.match(k); files.push(new File([await r.blob()], decodeURIComponent(r.headers.get('x-name')), { type: r.headers.get('content-type') || '' })); await c.delete(k); }
    if (files.length) { while (!self.__dark) await new Promise(r => setTimeout(r, 50)); await self.__dark.openFiles(files); }
  }
}
