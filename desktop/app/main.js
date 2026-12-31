// Photo darkroom for Windows. The editor's own files are bundled, so it works offline from the first start.
// They are served under the website's address, so storage and sign-ins behave as on the site.
// Updates: whatever is on the main branch of the repository is fetched file by file and checked against GitHub's list.
const { app, BrowserWindow, Menu, dialog, ipcMain, net, protocol, screen, session, shell } = require('electron');
const fs = require('fs'), path = require('path'), crypto = require('crypto'), { pathToFileURL } = require('url');

const REPO = 'DanVulP/Photo-enhancer', SITE = 'https://danvulp.github.io/Photo-enhancer/', { origin, pathname: BASE } = new URL(SITE);
const RES = app.isPackaged ? process.resourcesPath : path.join(__dirname, '..', 'res');
if (process.env.DARKROOM_DATA) app.setPath('userData', process.env.DARKROOM_DATA); // used by the tests
if (!app.requestSingleInstanceLock()) app.exit();
const UP = path.join(app.getPath('userData'), 'site'), BLOBS = path.join(UP, 'files'), CUR = path.join(UP, 'current.json'), WIN = path.join(app.getPath('userData'), 'window.json');
const json = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const put = (f, d) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f + '.part', d); fs.renameSync(f + '.part', f); };
const links = json(path.join(RES, 'links.json')) || {};

// ---- which version of the editor is running
const bundled = json(path.join(RES, 'site.json')); // { commit, date, files: { path: git blob hash } }
const own = new Set(Object.keys(bundled.files).map(p => p + ' ' + bundled.files[p]));
const where = (p, sha) => own.has(p + ' ' + sha) ? path.join(RES, 'site', p) : path.join(BLOBS, sha);
const whole = v => Object.entries(v.files).every(([p, s]) => fs.existsSync(where(p, s)));
let active = bundled, ready = null, win;
const saved = json(CUR); if (saved?.files && saved.date > bundled.date && whole(saved)) active = saved;
const use = v => { put(CUR, JSON.stringify(v)); active = v; ready = null; const keep = new Set(Object.values(v.files)); try { for (const f of fs.readdirSync(BLOBS)) if (!keep.has(f)) fs.rmSync(path.join(BLOBS, f)); } catch {} };

// ---- updates
const get = async (u, type) => { const r = await net.fetch(u, { bypassCustomProtocolHandlers: true, headers: { accept: type || '*/*' }, signal: AbortSignal.timeout(6e5) }); if (!r.ok) throw new Error(`${r.status} for ${u}`); return r; };
let checking = null, last = 0;
const check = () => checking ||= (async () => {
  last = Date.now(); const api = `https://api.github.com/repos/${REPO}/`, t = 'application/vnd.github+json';
  const c = await (await get(api + 'commits/main', t)).json(); if (c.sha === (ready || active).commit) return !!ready;
  const tree = await (await get(api + `git/trees/${c.commit.tree.sha}?recursive=1`, t)).json(); if (tree.truncated) throw new Error('The file list is incomplete');
  const files = {}; for (const f of tree.tree) if (f.type === 'blob' && !/(^|\/)\.|^sw\.js$|^README/.test(f.path)) { if (!/^[0-9a-f]{40}$/.test(f.sha) || f.path.split('/').includes('..')) throw new Error('Unexpected file list'); files[f.path] = f.sha; }
  if (!files['index.html'] || !files['js/app.js']) throw new Error('The update has no editor in it');
  const v = { commit: c.sha, date: c.commit.committer.date, files };
  for (const [p, sha] of Object.entries(files)) if (!fs.existsSync(where(p, sha))) {
    const b = Buffer.from(await (await get(`https://raw.githubusercontent.com/${REPO}/${c.sha}/${p.split('/').map(encodeURIComponent).join('/')}`)).arrayBuffer());
    if (crypto.createHash('sha1').update(`blob ${b.length}\0`).update(b).digest('hex') !== sha) throw new Error(p + ' arrived damaged');
    put(path.join(BLOBS, sha), b);
  }
  if (Object.keys(files).length === Object.keys(active.files).length && Object.entries(files).every(([p, s]) => active.files[p] === s)) { use(v); return false; } // nothing the editor uses has changed
  ready = v; put(path.join(UP, 'next.json'), JSON.stringify(v)); win?.webContents.send('update'); return true;
})().finally(() => { checking = null; });
const quiet = () => check().catch(e => console.log('update check:', e.message));
const apply = () => { if (ready) { use(ready); fs.rmSync(path.join(UP, 'next.json'), { force: true }); win.reload(); } };
{ const n = json(path.join(UP, 'next.json')); if (n?.files && n.date > active.date && whole(n)) use(n); fs.rmSync(path.join(UP, 'next.json'), { force: true }); } // fetched last time, so start with it

// ---- serving the editor
const MIME = { html: 'text/html', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', json: 'application/json', webmanifest: 'application/manifest+json', wasm: 'application/wasm', png: 'image/png', jpg: 'image/jpeg', txt: 'text/plain' };
const serve = async req => {
  const u = new URL(req.url); if (u.origin !== origin || !u.pathname.startsWith(BASE)) return net.fetch(req, { bypassCustomProtocolHandlers: true });
  const p = decodeURIComponent(u.pathname.slice(BASE.length)) || 'index.html', sha = Object.hasOwn(active.files, p) && active.files[p];
  if (!sha || p === 'sw.js') return new Response('Not found', { status: 404 }); // this app does the service worker's job itself
  const r = await net.fetch(pathToFileURL(where(p, sha)).href), ext = p.split('.').pop();
  return new Response(r.body, { headers: { 'content-type': (MIME[ext] || 'application/octet-stream') + (/html|js|css|json|txt/.test(ext) ? '; charset=utf-8' : ''), 'cache-control': 'no-cache',
    'cross-origin-opener-policy': 'same-origin', 'cross-origin-embedder-policy': 'credentialless', 'cross-origin-resource-policy': 'same-origin' } }); // lets the AI tools use every processor core
};

// ---- saving photos
const folder = () => { let d; try { d = app.getPath('pictures'); } catch { d = app.getPath('downloads'); } d = path.join(d, 'Photo darkroom'); fs.mkdirSync(d, { recursive: true }); return d; };
const taken = new Set();
const free = n => { const d = folder(), { name, ext } = path.parse(path.basename(n)); let f = path.join(d, name + ext); for (let i = 1; fs.existsSync(f) || taken.has(f); i++) f = path.join(d, `${name} (${i})${ext}`); taken.add(f); return f; };
const outside = u => { if (/^https:\/\//.test(u)) shell.openExternal(u); };

const open = () => {
  const s = json(WIN) || {}, a = screen.getPrimaryDisplay().workAreaSize, seen = s.x != null && screen.getAllDisplays().some(d => s.x >= d.bounds.x - 50 && s.y >= d.bounds.y - 50 && s.x < d.bounds.x + d.bounds.width - 100 && s.y < d.bounds.y + d.bounds.height - 100);
  win = new BrowserWindow({ width: s.width || Math.min(1440, a.width), height: s.height || Math.min(900, a.height), ...(seen ? { x: s.x, y: s.y } : {}), minWidth: 380, minHeight: 480, backgroundColor: '#191919', title: 'Photo darkroom', show: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false } });
  if (s.max) win.maximize(); win.once('ready-to-show', () => win.show());
  win.on('close', () => { try { put(WIN, JSON.stringify({ ...win.getNormalBounds(), max: win.isMaximized() })); } catch {} }); win.on('closed', () => { win = null; });
  win.on('focus', () => { if (Date.now() - last > 18e5) quiet(); });
  win.webContents.setWindowOpenHandler(({ url }) => { outside(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith(SITE)) { e.preventDefault(); outside(url); } });
  win.loadURL(SITE);
};
const ask = async () => { let m; try { m = await check() ? 'An update is ready. Press "Update app" at the top, or it is used the next time you start the app.' : 'You have the latest version.'; } catch { m = 'Could not check for updates. Are you connected to the internet?'; }
  dialog.showMessageBox(win, { message: m, detail: `App ${app.getVersion()}, editor from ${active.date.slice(0, 10)} (${active.commit.slice(0, 7)})`, buttons: ['OK'], noLink: true }); };

app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.on('window-all-closed', () => app.quit());
app.whenReady().then(() => {
  const s = session.defaultSession, may = new Set(['persistent-storage', 'fullscreen', 'clipboard-sanitized-write']);
  s.setSpellCheckerEnabled(false);
  s.setPermissionRequestHandler((_, p, done) => done(may.has(p))); s.setPermissionCheckHandler((_, p) => may.has(p));
  s.on('will-download', (_, item) => { const f = free(item.getFilename()); item.setSavePath(f); item.once('done', (_, how) => { taken.delete(f); if (how !== 'completed' && win) dialog.showMessageBox(win, { type: 'error', message: `${path.basename(f)} could not be saved.`, detail: 'Is the disk full, or is the Pictures folder protected?' }); }); });
  protocol.handle('https', serve);
  const mine = e => e.senderFrame?.url.startsWith(SITE);
  ipcMain.handle('state', e => mine(e) && { ready: !!ready, claude: !!links.claude }); ipcMain.on('apply', e => mine(e) && apply()); ipcMain.on('claude', e => mine(e) && links.claude && outside(links.claude)); ipcMain.on('folder', e => mine(e) && shell.openPath(folder()));
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'File', submenu: [{ label: 'Saved photos folder', click: () => shell.openPath(folder()) }, { type: 'separator' }, { role: 'quit', label: 'Exit' }] },
    { label: 'View', submenu: [{ role: 'reload' }, { role: 'togglefullscreen' }, { role: 'toggleDevTools' }] },
    { label: 'Help', submenu: [...(links.claude ? [{ label: 'Ask Claude for a change', click: () => outside(links.claude) }] : []), { label: 'Check for updates', click: ask }] }]));
  open(); setTimeout(quiet, 4000); setInterval(quiet, 4 * 36e5);
});
