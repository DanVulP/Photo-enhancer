// The places a synced library can live. Each one can list, read, add and remove files; cloud.js decides what to do with them.
import { MICROSOFT_ID } from './drive-config.js';
export const KEY = 'dark-drive', NAMES = { google: 'Google Drive', dropbox: 'Dropbox', onedrive: 'OneDrive', webdav: 'your NAS', folder: 'the folder you chose' };
export const info = () => { try { return JSON.parse(localStorage[KEY]); } catch { return null; } };
export const setInfo = o => { const i = info(); if (i || o.on) localStorage[KEY] = JSON.stringify({ ...i, ...o }); };
export class Stop extends Error { constructor(kind, m) { super(m || kind); this.kind = kind; } }
export const wait = ms => new Promise(r => setTimeout(r, ms)), rand = () => Math.random().toString(36).slice(2, 8);
let n = 0; export const stamp = () => Date.now() + '-' + ++n + '-' + rand();
const J = { 'content-type': 'application/json' };

/* ---------- requests with sign-in, retries and plain errors ---------- */
export const signedIn = () => { const i = info(); return !!i && (i.p === 'webdav' ? !!i.url : i.p === 'folder' ? allowed : !!i.token && i.exp > Date.now() + 6e4 || !!i.refresh && i.rexp > Date.now() + 6e4); };
async function auth() {
  const i = info(); if (i.p === 'webdav') return 'Basic ' + btoa(String.fromCharCode(...new TextEncoder().encode(i.user + ':' + i.pass))); if (i.exp > Date.now() + 6e4) return 'Bearer ' + i.token; if (!i.refresh) throw new Stop('signin');
  let r; try { r = await fetch('https://login.microsoftonline.com/common/oauth2/v2.0/token', { method: 'POST', body: new URLSearchParams({ client_id: MICROSOFT_ID, grant_type: 'refresh_token', refresh_token: i.refresh }) }); } catch { throw new Stop('offline'); }
  if (r.status >= 500 || r.status === 429) throw new Stop('drive', 'Microsoft answered ' + r.status + '.'); if (!r.ok) { setInfo({ exp: 0, refresh: '' }); throw new Stop('signin'); } const t = await r.json(); setInfo({ token: t.access_token, exp: Date.now() + t.expires_in * 1e3, ...(t.refresh_token && { refresh: t.refresh_token }) }); return 'Bearer ' + t.access_token;
}
export async function call(url, o = {}, as = 'json') {
  const { open, ok = [], ...rest } = o, dav = info()?.p === 'webdav';
  for (let i = 0; ; i++) {
    if (!signedIn()) throw new Stop('signin'); let r; const headers = { ...rest.headers, ...(!open && { authorization: await auth() }) };
    try { r = await fetch(url, { cache: 'no-store', ...(/^http:/.test(url) && { targetAddressSpace: /^http:\/\/(localhost|127\.)/.test(url) ? 'loopback' : 'local' }), ...rest, headers }); } catch { if (i < 2 && navigator.onLine) { await wait(800 * 2 ** i); continue; } throw new Stop(dav && navigator.onLine ? 'nas' : 'offline'); }
    if (r.ok || ok.includes(r.status)) return as === 'res' ? r : r[as]();
    if (r.status === 401) { if (dav) throw new Stop('password'); if (info().refresh && !i) { setInfo({ exp: 0 }); continue; } setInfo({ exp: 0, refresh: '' }); throw new Stop('signin'); }
    const t = await r.text().catch(() => ''); if (r.status === 507 || /storageQuotaExceeded|insufficient_space|quotaLimitReached/.test(t)) throw new Stop('full');
    if (i < 4 && (r.status >= 500 || r.status === 429 || /rateLimitExceeded/i.test(t))) { await wait(Math.min(30, +r.headers.get('retry-after') || 2 ** i) * 1e3 + Math.random() * 500); continue; }
    throw new Stop(r.status === 404 || /not_found/.test(t) ? 'missing' : r.status === 403 && /accessNotConfigured|SERVICE_DISABLED/.test(t) ? 'setup' : 'drive', `The service answered ${r.status}.`);
  }
}

/* ---------- Google Drive: details are kept as file properties, so files keep their plain names ---------- */
const API = 'https://www.googleapis.com/drive/v3/files', UP = 'https://www.googleapis.com/upload/drive/v3/files', FIELDS = 'id,name,appProperties,createdTime,parents';
const json = (method, url, body) => call(url, { method, headers: J, body: JSON.stringify(body) });
const gFolder = (name, k, parent) => json('POST', `${API}?fields=${FIELDS}`, { name, mimeType: 'application/vnd.google-apps.folder', appProperties: { dark: '1', k }, ...(parent && { parents: [parent] }) });
const gEntry = f => { const a = f.appProperties; return { ref: f.id, k: a.k, h: a.h, id: a.id, sig: a.sig, at: +a.at, del: a.del === '1', name: f.name, made: Date.parse(f.createdTime) }; };
async function gSend(meta, blob, id) {
  const url = `${UP}${id ? '/' + id : ''}`, method = id ? 'PATCH' : 'POST';
  if (blob.size < 4e6) { const b = 'dark' + stamp(); return gEntry(await call(`${url}?uploadType=multipart&fields=${FIELDS}`, { method, headers: { 'content-type': 'multipart/related; boundary=' + b }, body: new Blob([`--${b}\r\ncontent-type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${b}\r\ncontent-type: ${blob.type || 'application/octet-stream'}\r\n\r\n`, blob, `\r\n--${b}--`]) })); }
  const r = await call(`${url}?uploadType=resumable&fields=${FIELDS}`, { method, headers: { 'content-type': 'application/json; charset=UTF-8', 'x-upload-content-type': blob.type || 'application/octet-stream' }, body: JSON.stringify(meta) }, 'res');
  return gEntry(await call(r.headers.get('location'), { method: 'PUT', body: blob }));
}
const google = { photos: '', edits: '',
  async open() {
    const own = []; let page = ''; do { const r = await call(`${API}?${new URLSearchParams({ q: "trashed=false and appProperties has { key='dark' and value='1' }", pageSize: 1000, orderBy: 'createdTime', fields: `nextPageToken,files(${FIELDS})`, ...(page && { pageToken: page }) })}`); own.push(...r.files); page = r.nextPageToken; } while (page);
    const find = k => own.find(f => f.appProperties.k === k), root = find('root') || await gFolder('Photo darkroom', 'root');
    const move = info().move; if (move) { const from = (root.parents || []).filter(p => p !== move.id); if (!root.parents?.includes(move.id)) await json('PATCH', `${API}/${root.id}?${new URLSearchParams({ addParents: move.id, ...(from.length && { removeParents: from.join() }), fields: FIELDS })}`, {}); setInfo({ move: null, inside: move.name }); }
    this.photos = (find('photos') || await gFolder('Photos', 'photos', root.id)).id; this.edits = (find('edits') || await gFolder('Edits', 'edits', root.id)).id;
    setInfo({ link: 'https://drive.google.com/drive/folders/' + root.id }); return { key: root.id, entries: own.filter(f => /^(part|item)$/.test(f.appProperties.k)).map(gEntry) };
  },
  who: async () => (await call('https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)')).user.emailAddress,
  addPart(h, b, orig) { return gSend({ name: orig || h.slice(0, 12) + (b.type === 'image/png' ? '.png' : '.bin'), parents: [orig ? this.photos : this.edits], appProperties: { dark: '1', k: 'part', h } }, b); },
  putItem(old, m, b) { return gSend({ name: m.name + '.json', appProperties: { dark: '1', k: 'item', id: m.id, sig: m.sig, at: String(m.at), del: m.del ? '1' : '0' }, ...(!old && { parents: [this.edits] }) }, b, old?.ref); },
  same: async e => (await call(`${API}/${e.ref}?fields=appProperties,trashed`)).appProperties?.sig === e.sig,
  read: e => call(`${API}/${e.ref}?alt=media`, {}, 'blob'), made: async e => e.made,
  trash: e => json('PATCH', `${API}/${e.ref}`, { trashed: true }).catch(x => { if (x.kind !== 'missing') throw x; }) };

/* ---------- everything else: plain files, with the details in their names. Files are never changed in place. ---------- */
const safe = s => s.replace(/[\u0000-\u001f"*:<>?/\\|~#%]/g, '_').replace(/^[\s.]+|[\s.]+$/g, ''), entryOf = f => {
  let m; if (f.dir === 'Photos' && (m = /~([0-9a-f]{40})(\.[^.~]*)?$/.exec(f.name)) || f.dir === 'Edits' && (m = /^([0-9a-f]{40})\.(png|bin)$/.exec(f.name))) return { ref: f, k: 'part', h: m[1], made: f.made };
  if (f.dir === 'Edits' && (m = /^(photos|looks)\+([\w-]+)~([\w-]+)~(\d+)~([01])\.json$/.exec(f.name))) return { ref: f, k: 'item', id: m[1] + '/' + m[2], sig: m[3], at: +m[4], del: m[5] === '1', made: f.made }; };
const files = s => ({
  async open() {
    const all = await s.list(), libs = all.map(f => f.dir === 'Edits' && /^library~(\w+)\.json$/.exec(f.name)?.[1]).filter(Boolean).sort(); let key = libs[0]; if (!key) { key = rand() + rand(); await s.put('Edits', `library~${key}.json`, new Blob(['{"app":"Photo darkroom"}'])); }
    return { key, entries: all.map(entryOf).filter(Boolean) }; },
  who: s.who,
  async addPart(h, b, orig) { const dir = orig ? 'Photos' : 'Edits', m = orig && /^(.*?)(\.[^.]{1,8})?$/.exec(safe(orig)), name = orig ? `${m[1].slice(0, 80)}~${h}${m[2] || ''}` : h + (b.type === 'image/png' ? '.png' : '.bin'); return { k: 'part', h, made: Date.now(), ref: await s.put(dir, name, b) }; },
  async putItem(old, m, b) { const ref = await s.put('Edits', `${m.id.replace('/', '+')}~${m.sig}~${m.at}~${m.del ? 1 : 0}.json`, b), e = { ...entryOf(ref), made: Date.now() }; if (old && old.ref.name !== ref.name) await this.trash(old); return e; },
  async same() { return true; }, read: e => s.get(e.ref), made: async e => e.made ?? await s.made(e.ref), check: true,
  trash: e => s.del(e.ref).catch(x => { if (x.kind !== 'missing') throw x; }) });

const DB = 'https://api.dropboxapi.com/2/', DC = 'https://content.dropboxapi.com/2/files/', arg = o => ({ 'dropbox-api-arg': JSON.stringify(o).replace(/[\u007f-\uffff]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0')) }), rpc = (p, o) => call(DB + p, { method: 'POST', ...(o && { headers: J, body: JSON.stringify(o) }) }), OCT = { 'content-type': 'application/octet-stream' };
const dropbox = files({
  who: async () => (await rpc('users/get_current_account')).email,
  async list() { const out = []; let r = await rpc('files/list_folder', { path: '', recursive: true, limit: 2000 }); for (;;) { for (const f of r.entries) { const m = /^\/(photos|edits)\/([^/]+)$/i.exec(f.path_display); if (f['.tag'] === 'file' && m) out.push({ dir: m[1].toLowerCase() === 'photos' ? 'Photos' : 'Edits', name: f.name, made: Date.parse(f.server_modified) }); } if (!r.has_more) return out; r = await rpc('files/list_folder/continue', { cursor: r.cursor }); } },
  async put(dir, name, b) {
    const commit = { path: `/${dir}/${name}`, mode: 'overwrite', mute: true }, CH = 1e8;
    if (b.size <= CH) await call(DC + 'upload', { method: 'POST', headers: { ...arg(commit), ...OCT }, body: b.slice() });
    else { const { session_id } = await call(DC + 'upload_session/start', { method: 'POST', headers: { ...arg({}), ...OCT }, body: b.slice(0, CH) }); let at = CH; for (; b.size - at > CH; at += CH) await call(DC + 'upload_session/append_v2', { method: 'POST', headers: { ...arg({ cursor: { session_id, offset: at } }), ...OCT }, body: b.slice(at, at + CH) }, 'text'); await call(DC + 'upload_session/finish', { method: 'POST', headers: { ...arg({ cursor: { session_id, offset: at }, commit }), ...OCT }, body: b.slice(at) }); }
    return { dir, name }; },
  get: f => call(DC + 'download', { method: 'POST', headers: arg({ path: `/${f.dir}/${f.name}` }) }, 'blob'), del: f => rpc('files/delete_v2', { path: `/${f.dir}/${f.name}` }) });

const MG = 'https://graph.microsoft.com/v1.0/me/drive/', at = (dir, name) => `${MG}special/approot:/${dir}${name ? '/' + encodeURIComponent(name) : ''}:`;
const onedrive = files({
  who: async () => info().email || null,
  async list() { const out = [], root = await call(MG + 'special/approot'); setInfo({ link: root.webUrl }); for (const dir of ['Photos', 'Edits']) { let u = `${at(dir)}/children?$top=500&$select=id,name,file,lastModifiedDateTime`; while (u) { const r = await call(u, { ok: [404] }); if (!r.value) { await call(MG + 'special/approot/children', { method: 'POST', headers: J, body: JSON.stringify({ name: dir, folder: {}, '@microsoft.graph.conflictBehavior': 'fail' }), ok: [409] }); break; } for (const f of r.value) if (f.file) out.push({ dir, name: f.name, id: f.id, made: Date.parse(f.lastModifiedDateTime) }); u = r['@odata.nextLink']; } } return out; },
  async put(dir, name, b) {
    let r; if (b.size < 4e6) r = await call(at(dir, name) + '/content', { method: 'PUT', headers: { 'content-type': b.type || 'application/octet-stream' }, body: b });
    else { const { uploadUrl } = await json('POST', at(dir, name) + '/createUploadSession', { item: { '@microsoft.graph.conflictBehavior': 'replace' } }), CH = 327680 * 30; for (let o = 0; o < b.size; o += CH) { const e = Math.min(b.size, o + CH); r = await call(uploadUrl, { open: true, method: 'PUT', headers: { 'content-range': `bytes ${o}-${e - 1}/${b.size}` }, body: b.slice(o, e) }); } }
    return { dir, name, id: r.id }; },
  // The usual address answers with a redirect that browsers refuse, so the direct one is asked for first
  async get(f) { const r = await call(`${MG}items/${f.id}?$select=id,@microsoft.graph.downloadUrl`); return call(r['@microsoft.graph.downloadUrl'], { open: true }, 'blob'); }, del: f => call(`${MG}items/${f.id}`, { method: 'DELETE' }, 'text') });

const dav = (dir, name) => info().url + (dir ? encodeURIComponent(dir) + '/' : '') + (name ? encodeURIComponent(name) : '');
const webdav = files({
  who: async () => info().user,
  async list() { const out = []; for (const dir of ['Photos', 'Edits']) { const r = await call(dav(dir), { method: 'PROPFIND', headers: { depth: '1', 'content-type': 'application/xml' }, body: '<?xml version="1.0"?><propfind xmlns="DAV:"><prop><resourcetype/><getlastmodified/></prop></propfind>', ok: [404] }, 'res');
    if (r.status === 404) { for (const d of [dir, 'Removed']) await call(dav(d), { method: 'MKCOL', ok: [405] }, 'text'); continue; } const x = new DOMParser().parseFromString(await r.text(), 'text/xml'), g = (e, t) => e.getElementsByTagNameNS('DAV:', t)[0];
    if (!g(x, 'multistatus')) throw new Stop('nas'); for (const e of x.getElementsByTagNameNS('DAV:', 'response')) if (!g(e, 'collection')) out.push({ dir, name: decodeURIComponent(g(e, 'href').textContent.trim().split('/').pop()), made: Date.parse(g(e, 'getlastmodified')?.textContent) || Date.now() }); } return out; },
  async put(dir, name, b) { await call(dav(dir, name), { method: 'PUT', headers: { 'content-type': b.type || 'application/octet-stream' }, body: b }, 'text'); return { dir, name }; },
  get: f => call(dav(f.dir, f.name), {}, 'blob'),
  // A NAS may have no trash of its own, so originals are set aside
  del: f => f.dir === 'Photos' ? call(dav(f.dir, f.name), { method: 'MOVE', headers: { destination: dav('Removed', f.name), overwrite: 'T' } }, 'text') : call(dav(f.dir, f.name), { method: 'DELETE' }, 'text') });

let root = null, allowed = false; export const useFolder = h => root = h;
export async function checkFolder(ask) { allowed = !!root && await root[ask ? 'requestPermission' : 'queryPermission']({ mode: 'readwrite' }).catch(() => '') === 'granted'; return allowed; }
const fs = async f => { try { return await f(); } catch (e) { if (e instanceof Stop) throw e; if (e.name === 'NotAllowedError') { allowed = false; throw new Stop('signin'); } if (e.name === 'QuotaExceededError') throw new Stop('full'); throw new Stop('gone', e.message); } }, sub = d => root.getDirectoryHandle(d, { create: true });
const save = async (dir, name, b) => { const w = await (await (await sub(dir)).getFileHandle(name, { create: true })).createWritable(); try { await w.write(b); } catch (e) { await w.abort().catch(() => {}); throw e; } await w.close(); }, file = async f => { try { return await (await (await sub(f.dir)).getFileHandle(f.name)).getFile(); } catch (e) { throw e.name === 'NotFoundError' ? new Stop('missing') : e; } };
const folder = files({
  who: async () => null, list: () => fs(async () => { await root.keys().next(); const out = []; for (const dir of ['Photos', 'Edits']) for await (const [name, h] of await sub(dir)) if (h.kind === 'file') out.push({ dir, name }); return out; }),
  put: (dir, name, b) => fs(async () => { await save(dir, name, b); return { dir, name }; }), get: f => fs(async () => new Blob([await (await file(f)).arrayBuffer()])), /* a copy, because the file may be moved later */ made: f => fs(async () => (await file(f)).lastModified),
  del: f => fs(async () => { if (f.dir === 'Photos') await save('Removed', f.name, await file(f)); await (await sub(f.dir)).removeEntry(f.name).catch(e => { if (e.name !== 'NotFoundError') throw e; }); }) });
export const STORES = { google, dropbox, onedrive, webdav, folder };
