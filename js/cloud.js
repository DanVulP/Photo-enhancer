// Optional sync through the person's own Google Drive. Nothing here runs until they connect.
// In Drive: a "Photo darkroom" folder with "Photos" (untouched originals) and "Edits" (one small file per photo, LUT or preset, plus the pictures it needs).
import { CLIENT_ID } from './drive-config.js';
const API = 'https://www.googleapis.com/drive/v3/files', UP = 'https://www.googleapis.com/upload/drive/v3/files', FOLDER = 'application/vnd.google-apps.folder', KEY = 'dark-drive';
export const available = () => !!CLIENT_ID && !self.claude?.use;
export const info = () => { try { return JSON.parse(localStorage[KEY]); } catch { return null; } };
const setInfo = o => { const i = info(); if (i || o.on) localStorage[KEY] = JSON.stringify({ ...i, ...o }); };
export const signedIn = () => { const i = info(); return !!i?.token && i.exp > Date.now() + 6e4; };

/* ---------- what this device already synced ---------- */
let kvP; const kv = () => kvP ||= new Promise((ok, no) => { const r = indexedDB.open('photo-darkroom-sync', 1); r.onupgradeneeded = () => { r.result.createObjectStore('dirty'); r.result.createObjectStore('state'); }; r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const run = async (st, mode, f) => { const d = await kv(); return new Promise((ok, no) => { const t = d.transaction(st, mode), q = f(t.objectStore(st)); t.oncomplete = () => ok(q?.result); t.onerror = t.onabort = () => no(t.error || new Error('This device is out of storage')); }); };
const all = async st => { const d = await kv(); return new Promise((ok, no) => { const t = d.transaction(st), s = t.objectStore(st), k = s.getAllKeys(), v = s.getAll(); t.oncomplete = () => ok(new Map(k.result.map((x, i) => [x, v.result[i]]))); t.onerror = () => no(t.error); }); };
let n = 0; const stamp = () => Date.now() + '-' + ++n + '-' + Math.random().toString(36).slice(2, 6);
// Called around every save and delete in the app
export async function mark(st, id, del = false) { if (!info()?.on) return; try { await run('dirty', 'readwrite', s => s.put({ s: stamp(), del, at: Date.now() }, st + '/' + id)); } catch {} soon(); }

/* ---------- Drive ---------- */
class Stop extends Error { constructor(kind, m) { super(m || kind); this.kind = kind; } }
const wait = ms => new Promise(r => setTimeout(r, ms));
async function call(url, o = {}, as = 'json') {
  for (let i = 0; ; i++) {
    if (!signedIn()) throw new Stop('signin'); let r;
    try { r = await fetch(url, { cache: 'no-store', ...o, headers: { ...o.headers, authorization: 'Bearer ' + info().token } }); } catch { if (i < 2 && navigator.onLine) { await wait(800 * 2 ** i); continue; } throw new Stop('offline'); }
    if (r.ok) return as === 'res' ? r : r[as]();
    if (r.status === 401) { setInfo({ exp: 0 }); throw new Stop('signin'); }
    const t = await r.text().catch(() => ''); if (/storageQuotaExceeded/.test(t)) throw new Stop('full');
    if (i < 4 && (r.status >= 500 || r.status === 429 || /rateLimitExceeded/i.test(t))) { await wait(1000 * 2 ** i + Math.random() * 500); continue; }
    throw new Stop(r.status === 404 ? 'missing' : r.status === 403 && /accessNotConfigured|SERVICE_DISABLED/.test(t) ? 'setup' : 'drive', 'Google Drive answered ' + r.status);
  }
}
const FIELDS = 'id,name,appProperties,createdTime,parents';
async function list(q) { const out = []; let page = ''; do { const r = await call(`${API}?${new URLSearchParams({ q, pageSize: 1000, orderBy: 'createdTime', fields: `nextPageToken,files(${FIELDS})`, ...(page && { pageToken: page }) })}`); out.push(...r.files); page = r.nextPageToken; } while (page); return out; }
const json = (method, url, body) => call(url, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const folder = (name, k, parent) => json('POST', `${API}?fields=${FIELDS}`, { name, mimeType: FOLDER, appProperties: { dark: '1', k }, ...(parent && { parents: [parent] }) });
const trash = id => json('PATCH', `${API}/${id}`, { trashed: true }).catch(e => { if (e.kind !== 'missing') throw e; });
async function send(meta, blob, id) {
  const url = `${UP}${id ? '/' + id : ''}`, method = id ? 'PATCH' : 'POST';
  if (blob.size < 4e6) { const b = 'dark' + stamp(); return call(`${url}?uploadType=multipart&fields=${FIELDS}`, { method, headers: { 'content-type': 'multipart/related; boundary=' + b }, body: new Blob([`--${b}\r\ncontent-type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${b}\r\ncontent-type: ${blob.type || 'application/octet-stream'}\r\n\r\n`, blob, `\r\n--${b}--`]) }); }
  const r = await call(`${url}?uploadType=resumable&fields=${FIELDS}`, { method, headers: { 'content-type': 'application/json; charset=UTF-8', 'x-upload-content-type': blob.type || 'application/octet-stream' }, body: JSON.stringify(meta) }, 'res');
  return call(r.headers.get('location'), { method: 'PUT', body: blob });
}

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
async function places() {
  let own = await list("trashed=false and appProperties has { key='dark' and value='1' }"); const find = k => own.find(f => f.appProperties.k === k);
  let root = find('root'); if (!root) own.push(root = await folder('Photo darkroom', 'root'));
  const move = info().move; if (move) { const from = (root.parents || []).filter(p => p !== move.id); if (!root.parents?.includes(move.id)) await json('PATCH', `${API}/${root.id}?${new URLSearchParams({ addParents: move.id, ...(from.length && { removeParents: from.join() }), fields: FIELDS })}`, {}); setInfo({ move: null, inside: move.name }); }
  let photos = find('photos'), edits = find('edits'); photos ||= await folder('Photos', 'photos', root.id); edits ||= await folder('Edits', 'edits', root.id); setInfo({ folder: root.id }); return { own, root, photos, edits };
}
async function round() {
  const { own, root, photos, edits } = await places(), remote = new Map(), files = new Map(), extra = [];
  for (const f of own) { const a = f.appProperties; if (a.k === 'part') files.set(a.h, f); else if (a.k === 'item') { const old = remote.get(a.id); if (!old || +a.at > +old.appProperties.at) { if (old) extra.push(old.id); remote.set(a.id, f); } else extra.push(f.id); } }
  let state = await all('state'); if (state.get('root') !== root.id) { await run('state', 'readwrite', s => { s.clear(); s.put(root.id, 'root'); }); state = new Map([['root', root.id]]); }
  const dirty = await all('dirty'), local = new Set(); for (const st of ['looks', 'photos']) for (const id of await host.ids(st)) local.add(st + '/' + id);
  const keep = async (k, v) => { state.set(k, v); await run('state', 'readwrite', s => s.put(v, k)); };
  const clean = async k => { const d = dirty.get(k); if (d) await run('dirty', 'readwrite', s => { const q = s.get(k); q.onsuccess = () => { if (q.result?.s === d.s) s.delete(k); }; }); };
  const used = but => { const u = new Set(); for (const [k, v] of state) if (k !== but && v.parts && !v.del) v.parts.forEach(h => u.add(h)); return u; };
  const meta = (k, sig, at, name, del) => ({ name, appProperties: { dark: '1', k: 'item', id: k, sig, at: String(at), del: del ? '1' : '0' } });
  // Someone else may have written since the list was read
  const same = async r => (await call(`${API}/${r.id}?fields=appProperties,trashed`)).appProperties?.sig === r.appProperties.sig;
  async function push(k, p) {
    const r = remote.get(k), st = k.split('/')[0], name = p.body.name || 'Look';
    for (const [h, b] of p.parts) if (!files.has(h)) { const orig = st === 'photos' && h === p.body.blob?.$b; files.set(h, await send({ name: orig ? name : h.slice(0, 12) + (b.type === 'image/png' ? '.png' : '.bin'), parents: [orig ? photos.id : edits.id], appProperties: { dark: '1', k: 'part', h } }, b)); }
    if (r && !await same(r)) return false;
    const m = meta(k, p.sig, dirty.get(k)?.at || Date.now(), name + '.json'), body = new Blob([JSON.stringify(p.body)], { type: 'application/json' });
    remote.set(k, await send(r ? m : { ...m, parents: [edits.id] }, body, r?.id)); await keep(k, { sig: p.sig, parts: [...p.parts.keys()] }); return true;
  }
  async function pull(k, have) {
    const [st, id] = k.split('/'), r = remote.get(k), body = await call(`${API}/${r.id}?alt=media`);
    const { rec, parts } = await unpack(body, async h => { if (have?.has(h)) return have.get(h); const f = files.get(h); if (!f) throw new Stop('missing'); const b = await call(`${API}/${f.id}?alt=media`, {}, 'blob'); if (await sha(await b.arrayBuffer()) !== h) throw new Stop('missing'); return b; });
    if (body.id !== id) throw new Stop('missing'); if (!await host.put(st, rec)) return false; await keep(k, { sig: r.appProperties.sig, parts }); return true;
  }
  const keys = [...new Set([...local, ...remote.keys(), ...dirty.keys()])].filter(k => /^(looks|photos)\/./.test(k)).sort((a, b) => (a[0] === 'p') - (b[0] === 'p')); let left = 0, i = 0;
  for (const k of keys) {
    say('working', { i: i++, n: keys.length }); const [st, id] = k.split('/');
    try {
      const r = remote.get(k), s = state.get(k), d = dirty.get(k), a = r?.appProperties, del = a?.del === '1', news = r && a.sig !== s?.sig; let ok = true;
      if (local.has(k)) {
        if (host.waiting(st, id)) { left++; continue; }
        const lost = s?.parts?.some(h => !files.has(h)); if (!d && s && !news && !lost && r) continue;
        const rec = await host.get(st, id); if (!rec) { left++; continue; } const p = await pack(rec), mine = !s || s.sig !== p.sig;
        if (del && news && !mine) { if (ok = await host.del(st, id)) await keep(k, { sig: a.sig, del: true }); }
        else if (!r || del || (!news && (mine || lost))) ok = await push(k, p);
        else if (news && a.sig === p.sig) { await keep(k, { sig: p.sig, parts: [...p.parts.keys()] }); if (p.parts.size && [...p.parts.keys()].some(h => !files.has(h))) ok = await push(k, p); }
        else if (news) { if (mine && st === 'photos') { if (await host.split(id)) { again = true; ok = await pull(k, p.parts); } else ok = false; } else ok = await pull(k, p.parts); }
      } else if (d?.del && r && !del && !(news && s)) {
        if (ok = await same(r)) { const sig = 'del-' + stamp(); await send(meta(k, sig, d.at, r.name, true), new Blob(['{}'], { type: 'application/json' }), r.id); const u = used(k); for (const h of s?.parts || []) if (!u.has(h) && files.has(h)) { await trash(files.get(h).id); files.delete(h); } await keep(k, { sig, del: true }); }
      } else if (r && !del) ok = await pull(k); else if (r && news) await keep(k, { sig: a.sig, del: true });
      ok ? await clean(k) : left++;
    } catch (e) { if (e.kind !== 'missing') throw e; left++; }
  }
  if (!left && !again) { const u = used(), old = Date.now() - 864e5; for (const [h, f] of files) if (!u.has(h) && Date.parse(f.createdTime) < old) await trash(f.id); for (const x of extra) await trash(x); }
  return left;
}

/* ---------- when it runs ---------- */
let busy = false, again = false, timer; const cell = () => navigator.connection?.type === 'cellular';
export function soon(ms = 5000) { clearTimeout(timer); if (host && info()?.on) timer = setTimeout(() => go(), ms); }
export async function go(byHand) {
  if (!host || !info()?.on) return; if (busy) { again = true; return; } if (!signedIn()) return say('signin'); if (!navigator.onLine) return say('offline'); if (cell() && !byHand) return say('mobile');
  busy = true; again = false; try { await navigator.locks.request('dark-sync', { ifAvailable: true }, async l => { if (!l) return say('idle'); say('working'); if (!info().email) { const a = await call('https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)').catch(e => { if (e.kind === 'drive') return null; throw e; }); if (a) setInfo({ email: a.user.emailAddress }); } const left = await round(); setInfo({ last: Date.now() }); say(left ? 'partly' : 'done', { left }); }); }
  catch (e) { if (!info()?.on) say('idle'); else say(e.kind || 'drive', { text: e.kind ? '' : e.message }); if (!e.kind) console.error(e); } finally { busy = false; }
  if (again && signedIn()) soon(1500);
}
export function start(h, t) { host = h; tell = t; soon(300); setInterval(() => { if (!document.hidden) go(); }, 6e4); document.addEventListener('visibilitychange', () => soon(document.hidden ? 0 : 500)); addEventListener('online', () => soon(500)); }
export async function off() { localStorage.removeItem(KEY); clearTimeout(timer); while (busy) await wait(100); await run('state', 'readwrite', s => s.clear()); await run('dirty', 'readwrite', s => s.clear()); say('idle'); }
