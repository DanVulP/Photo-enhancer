// Optional sync through the person's own cloud storage or NAS. Nothing here runs until they connect.
// The library is a "Photos" folder with the untouched originals and an "Edits" folder with one small file per photo, LUT or preset, plus the pictures it needs.
import { STORES, Stop, NAMES, KEY, info, setInfo, signedIn, stamp, wait, useFolder, checkFolder } from './stores.js';
import { CLIENT_ID, DROPBOX_KEY, MICROSOFT_ID } from './drive-config.js';
export { info, signedIn }; export const available = () => !self.claude?.use, where = () => NAMES[info()?.p] || '';
export const offered = () => ({ google: !!CLIENT_ID, onedrive: !!MICROSOFT_ID, dropbox: !!DROPBOX_KEY, nas: true, folder: !!self.showDirectoryPicker });

/* ---------- what this device already synced ---------- */
let kvP; const kv = () => kvP ||= new Promise((ok, no) => { const r = indexedDB.open('photo-darkroom-sync', 1); r.onupgradeneeded = () => { r.result.createObjectStore('dirty'); r.result.createObjectStore('state'); r.result.createObjectStore('place'); }; r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const run = async (st, mode, f) => { const d = await kv(); return new Promise((ok, no) => { const t = d.transaction(st, mode), q = f(t.objectStore(st)); t.oncomplete = () => ok(q?.result); t.onerror = t.onabort = () => no(t.error || new Error('This device is out of storage')); }); };
const all = async st => { const d = await kv(); return new Promise((ok, no) => { const t = d.transaction(st), s = t.objectStore(st), k = s.getAllKeys(), v = s.getAll(); t.oncomplete = () => ok(new Map(k.result.map((x, i) => [x, v.result[i]]))); t.onerror = () => no(t.error); }); };
// Called around every save and delete in the app
export async function mark(st, id, del = false) { if (!info()?.on) return; try { await run('dirty', 'readwrite', s => s.put({ s: stamp(), del, at: Date.now() }, st + '/' + id)); } catch {} soon(); }

/* ---------- records <-> files ---------- */
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('').slice(0, 40), sha = async b => hex(await crypto.subtle.digest('SHA-256', b));
const sorted = v => Array.isArray(v) ? v.map(sorted) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map(k => [k, sorted(v[k])])) : v;
// Pictures and LUT tables are taken out and named by their content, so nothing is sent twice
async function pack(rec) {
  const parts = new Map(), walk = async v => {
    if (v instanceof Blob) { const h = await sha(await v.arrayBuffer()); parts.set(h, v); return { $b: h, t: v.type }; }
    if (v instanceof Float32Array) { const b = new Blob([v]), h = await sha(await b.arrayBuffer()); parts.set(h, b); return { $f: h }; }
    if (Array.isArray(v)) { const o = []; for (const x of v) o.push(await walk(x)); return o; }
    if (v && typeof v === 'object') { const o = {}; for (const k in v) if (v[k] !== undefined) o[k] = await walk(v[k]); return o; } return v; };
  const body = await walk(rec), { thumb, ...rest } = body; return { body, parts, sig: await sha(new TextEncoder().encode(JSON.stringify(sorted(rest)))) };
}
async function unpack(body, get) {
  const hs = new Set(), walk = async v => {
    if (Array.isArray(v)) { const o = []; for (const x of v) o.push(await walk(x)); return o; }
    if (v && typeof v === 'object') { if (v.$b) { hs.add(v.$b); return new Blob([await get(v.$b)], { type: v.t }); } if (v.$f) { hs.add(v.$f); return new Float32Array(await (await get(v.$f)).arrayBuffer()); } const o = {}; for (const k in v) o[k] = await walk(v[k]); return o; } return v; };
  return { rec: await walk(body), parts: [...hs] };
}

/* ---------- one round ---------- */
let host = null, tell = () => {}; export let status = { kind: 'idle' };
const say = (kind, more = {}) => { status = { kind, ...more }; tell(status); };
async function round() {
  const store = STORES[info().p], lib = await store.open(), remote = new Map(), files = new Map(), extra = [];
  for (const e of lib.entries) { if (e.k === 'part') files.set(e.h, e); else { const old = remote.get(e.id); if (!old || e.at > old.at || e.at === old.at && e.sig > old.sig) { if (old) extra.push(old); remote.set(e.id, e); } else extra.push(e); } }
  let state = await all('state'); if (state.get('root') !== lib.key) { await run('state', 'readwrite', s => { s.clear(); s.put(lib.key, 'root'); }); state = new Map([['root', lib.key]]); }
  const dirty = await all('dirty'), local = new Set(); for (const st of ['looks', 'photos']) for (const id of await host.ids(st)) local.add(st + '/' + id);
  const keep = async (k, v) => { state.set(k, v); await run('state', 'readwrite', s => s.put(v, k)); };
  const clean = async k => { const d = dirty.get(k); if (d) await run('dirty', 'readwrite', s => { const q = s.get(k); q.onsuccess = () => { if (q.result?.s === d.s) s.delete(k); }; }); };
  const used = but => { const u = new Set(); for (const [k, v] of state) if (k !== but && v.parts && !v.del) v.parts.forEach(h => u.add(h)); return u; };
  async function push(k, p) {
    const r = remote.get(k), st = k.split('/')[0], name = p.body.name || 'Look';
    for (const [h, b] of p.parts) if (!files.has(h)) files.set(h, await store.addPart(h, b, st === 'photos' && h === p.body.blob?.$b ? name : null));
    if (r && !await store.same(r)) return false; // someone else wrote since the list was read
    remote.set(k, await store.putItem(r, { id: k, sig: p.sig, at: Math.max(dirty.get(k)?.at || Date.now(), (r?.at || 0) + 1), name }, new Blob([JSON.stringify(p.body)], { type: 'application/json' }))); await keep(k, { sig: p.sig, parts: [...p.parts.keys()] }); return true;
  }
  async function part(h) {
    const f = files.get(h); if (!f) throw new Stop('missing'); const get = async () => { const b = await store.read(f); return [b, await sha(await b.arrayBuffer())]; }, [b, x] = await get(); if (x === h) return b;
    // A copy that broke off while it was written: take it away, so the device that has the photo sends it again
    const [c, y] = await get(); if (y === h) return c; if (store.check && x === y) { await store.trash(f); files.delete(h); } throw new Stop('missing');
  }
  async function pull(k, have) {
    const [st, id] = k.split('/'), r = remote.get(k), text = await (await store.read(r)).text(); let body; try { body = JSON.parse(text); } catch { if (store.check) await store.trash(r); throw new Stop('missing'); }
    const { rec, parts } = await unpack(body, async h => have?.get(h) || part(h));
    if (body.id !== id) throw new Stop('missing'); if (!await host.put(st, rec)) return false; await keep(k, { sig: r.sig, parts }); return true;
  }
  const keys = [...new Set([...local, ...remote.keys(), ...dirty.keys()])].filter(k => /^(looks|photos)\/./.test(k)).sort((a, b) => (a[0] === 'p') - (b[0] === 'p')); let left = 0, i = 0;
  for (const k of keys) {
    say('working', { i: i++, n: keys.length }); const [st, id] = k.split('/');
    try {
      const r = remote.get(k), s = state.get(k), d = dirty.get(k), a = r, del = !!a?.del, news = r && a.sig !== s?.sig; let ok = true;
      if (local.has(k)) {
        if (host.waiting(st, id)) { left++; continue; }
        const lost = s?.parts?.some(h => !files.has(h)); if (!d && s && !news && !lost && r) continue;
        const rec = await host.get(st, id); if (!rec) { left++; continue; } const p = await pack(rec), mine = !s || s.sig !== p.sig;
        if (del && news && !mine) { if (ok = await host.del(st, id)) await keep(k, { sig: a.sig, del: true }); }
        else if (!r || del || (!news && (mine || lost))) ok = await push(k, p);
        else if (news && a.sig === p.sig) { await keep(k, { sig: p.sig, parts: [...p.parts.keys()] }); if (p.parts.size && [...p.parts.keys()].some(h => !files.has(h))) ok = await push(k, p); }
        else if (news) { if (mine && st === 'photos') { if (await host.split(id)) { again = true; ok = await pull(k, p.parts); } else ok = false; } else ok = await pull(k, p.parts); }
      } else if (d?.del && r && !del && !(news && s)) {
        if (ok = await store.same(r)) { const sig = 'del-' + stamp(); await store.putItem(r, { id: k, sig, at: Math.max(d.at, r.at + 1), name: (r.name || 'Look').replace(/\.json$/, ''), del: true }, new Blob(['{}'], { type: 'application/json' })); const u = used(k); for (const h of s?.parts || []) if (!u.has(h) && files.has(h)) { await store.trash(files.get(h)); files.delete(h); } await keep(k, { sig, del: true }); }
      } else if (r && !del) ok = await pull(k); else if (r && news) await keep(k, { sig: a.sig, del: true });
      ok ? await clean(k) : left++;
    } catch (e) { if (e.kind !== 'missing') throw e; left++; }
  }
  if (!left && !again) { const u = used(), old = Date.now() - 864e5; for (const [h, f] of files) if (!u.has(h) && await store.made(f) < old) await store.trash(f); for (const x of extra) await store.trash(x); }
  return left;
}

/* ---------- when it runs ---------- */
let busy = false, again = false, timer; const cell = () => navigator.connection?.type === 'cellular';
export function soon(ms = 5000) { clearTimeout(timer); if (host && info()?.on) timer = setTimeout(() => go(), ms); }
export async function go(byHand) {
  if (!host || !info()?.on) return; if (info().p === 'folder') await checkFolder(); if (busy) { again = true; return; } if (!signedIn()) return say('signin'); if (!navigator.onLine) return say('offline'); if (cell() && !byHand) return say('mobile');
  busy = true; again = false; try { await navigator.locks.request('dark-sync', { ifAvailable: true }, async l => { if (!l) return say('idle'); say('working'); if (info().email === undefined) { const email = await STORES[info().p].who().catch(e => { if (e.kind === 'drive') return null; throw e; }); setInfo({ email }); } const left = await round(); setInfo({ last: Date.now() }); say(left ? 'partly' : 'done', { left }); }); }
  catch (e) { if (!info()?.on) say('idle'); else say(e.kind || 'drive', { text: e.kind ? '' : e.message }); if (!e.kind) console.error(e); } finally { busy = false; }
  if (again && signedIn()) soon(1500);
}
export async function start(h, t) { host = h; tell = t; if (info()?.p === 'folder') { useFolder(await run('place', 'readonly', s => s.get('folder')).catch(() => null)); await checkFolder(); t(status); } soon(300); setInterval(() => { if (!document.hidden) go(); }, 6e4); document.addEventListener('visibilitychange', () => soon(document.hidden ? 0 : 500)); addEventListener('online', () => soon(500)); }
export async function off() { localStorage.removeItem(KEY); clearTimeout(timer); while (busy) await wait(100); await run('state', 'readwrite', s => s.clear()); await run('dirty', 'readwrite', s => s.clear()); await run('place', 'readwrite', s => s.clear()); say('idle'); }
export async function pickFolder() { const h = await self.showDirectoryPicker({ mode: 'readwrite', id: 'darkroom' }); useFolder(h); if (!await checkFolder(true)) throw new Error('The folder was not opened for saving.'); await run('place', 'readwrite', s => s.put(h, 'folder')); setInfo({ on: true, p: 'folder', inside: h.name }); await go(true); }
export async function allowFolder() { if (await checkFolder(true)) await go(true); else say('signin'); }
// Tries the address before keeping it, so a wrong one is noticed right away
export async function useNas(url, user, pass) {
  let u; try { u = new URL(url.trim()); } catch { throw new Error('Enter the full address, starting with https://'); } if (!/^https?:$/.test(u.protocol)) throw new Error('The address must start with https://'); if (u.username || u.password) throw new Error('Leave the name and password out of the address.');
  const local = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|127\.|localhost$)|\.local$/.test(u.hostname); if (u.protocol === 'http:' && !local) throw new Error('Use an https:// address here, so your password is protected.');
  setInfo({ on: true, p: 'webdav', url: u.origin + u.pathname.replace(/\/*$/, '/'), user, pass, inside: u.host }); try { await STORES.webdav.open(); } catch (e) { localStorage.removeItem(KEY); throw new Error({ password: 'The NAS did not accept this name and password.', missing: 'That folder was not found on the NAS.', nas: 'The NAS could not be reached from this app. Check the address, and that WebDAV and cross-origin access (CORS) are switched on for this site.', offline: 'You are offline.', full: 'The NAS is full.' }[e.kind] || e.message); } await go(true);
}
