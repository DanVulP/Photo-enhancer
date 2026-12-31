import { Engine } from './gl.js';
import * as LT from './light.js';
import { CARRY, SPACE } from './color.js';
import { sheet } from './wide.js';
import * as F from './formats.js';
import * as AE from './auto.js';
import * as SC from './scan.js';
import { OWNER, PARTS } from './about.js';
import { LOOKS, look } from './looks.js';
import { work, stop as stopAI, time } from './enhance.js';
import * as L from './luts.js';
import * as R from './remove.js';
import * as K from './masks.js';
import * as C from './cloud.js';
import { zipSync } from '../vendor/fflate.js';
const $ = i => document.getElementById(i), touch = matchMedia('(pointer:coarse)').matches, clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const mk = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const el = (t, p = {}, ...k) => { const e = Object.assign(document.createElement(t), p); e.append(...k); return e; };

/* ---------- settings ---------- */
const BASE = { denoise: 0, deblur: 0, exposure: 0, contrast: 0, highlights: 0, shadows: 0, whites: 0, blacks: 0, temp: 0, tint: 0, vibrance: 0, saturation: 0, texture: 0, clarity: 0, dehaze: 0, vignette: 0, grain: 0, sharpen: 0, nr: 0, cnr: 0, bw: false,
  curve: [0, 1, 2, 3].map(() => [[0, 0], [1, 1]]), mix: Array.from({ length: 8 }, () => [0, 0, 0]), grade: [[220, 0, 0], [30, 0, 0], [45, 0, 0]], gradeBal: 0, lut: null, lutAmt: 100, crop: [0, 0, 1, 1], angle: 0, rot: 0, fx: 1, fy: 1, masks: [], pv: 2 }; // pv: which color engine. 1 is the one before OKLab and full-depth RAW, for photos edited back then
// Kept when a look is applied or edits are reset
const GEO = ['crop', 'angle', 'rot', 'fx', 'fy', 'denoise', 'deblur'], KEEP = [...GEO, 'masks'], fresh = () => structuredClone(BASE);
const TEMP = 'linear-gradient(90deg,#3f7fd6,#8a8a8a 67%,#e8b33c)', TINT = 'linear-gradient(90deg,#4caf50,#8a8a8a,#c74fc0)', HUE = 'linear-gradient(90deg,red,#ff0,lime,cyan,blue,magenta,red)';
const SECS = [
  ['light', 'Light', [['exposure', 'Exposure', -5, 5, .05], ['contrast', 'Contrast'], ['highlights', 'Highlights'], ['shadows', 'Shadows'], ['whites', 'Whites'], ['blacks', 'Blacks']]],
  ['color', 'Color', [['temp', 'Temperature (K)', ...LT.TEMP, 1, TEMP], ['tint', 'Tint', -100, 100, 1, TINT], ['vibrance', 'Vibrance'], ['saturation', 'Saturation']]],
  ['curve', 'Tone curve', []], ['mixer', 'Color mixer', []], ['grading', 'Color grading', []],
  ['effects', 'Effects', [['texture', 'Texture'], ['clarity', 'Clarity'], ['dehaze', 'Dehaze'], ['vignette', 'Vignette'], ['grain', 'Grain', 0, 100]]],
  ['detail', 'Detail', [['sharpen', 'Sharpening', 0, 100], ['nr', 'Noise reduction', 0, 100], ['cnr', 'Color noise reduction', 0, 100]]],
];

/* ---------- state ---------- */
let eng; try { eng = new Engine($('view')); } catch (e) { $('stage').textContent = e.message; throw e; }
const photos = []; let cur = null, clip = null, tool = 'edit', nextId = 1, looks = [], myPresets = [];
const luts = new Map(L.builtinLuts.map(l => [l.id, l])), lutOf = a => a.lut ? luts.get(a.lut) : null;
const MAX = { edge: Math.min(eng.maxTex, touch ? 6144 : 12000), px: touch ? 2.6e7 : 7e7, deep: eng.half };
const source = c => { eng.setSource(c); eng.noise = AE.noise(c); };
const view = { z: 0, x: 0, y: 0, split: null, hold: false }; // z 0 means fit
let geoA = null, maskAt = null, maskNew = false, mmode = 'move', showM = false;

/* ---------- storage: this browser only ---------- */
const db = new Promise(ok => { try { const r = indexedDB.open('photo-darkroom', 1); r.onupgradeneeded = () => { r.result.createObjectStore('photos', { keyPath: 'id' }); r.result.createObjectStore('looks', { keyPath: 'id' }); }; r.onsuccess = () => ok(r.result); r.onerror = r.onblocked = () => ok(null); } catch { ok(null); } });
const tx = async (st, mode, f) => { const d = await db; if (!d) return null; return new Promise(ok => { try { const t = d.transaction(st, mode), q = f(t.objectStore(st)); t.oncomplete = () => ok(q?.result ?? true); t.onerror = t.onabort = () => ok(null); } catch { ok(null); } }); };
// Marked before and after, so a sync that runs in between cannot miss the change
const store = async (st, r) => { C.mark(st, r.id); const ok = await tx(st, 'readwrite', s => s.put(r)); C.mark(st, r.id); return ok; }, wipe = async (st, id) => { const ok = await tx(st, 'readwrite', s => s.delete(id)); C.mark(st, id, true); return ok; };
const saveT = new Map();
// The areas its masks use, as files
async function mapBlobs(p, all) { const use = new Set((p.adj.masks || []).flatMap(m => m.ops.map(o => o.k))), out = []; for (const [k, m] of p.maps) if (all || use.has(k)) out.push({ k, blob: m.blob ||= await new Promise(r => m.c.toBlob(r, 'image/png')) }); return out; }
function keep(p) { if (p.sample) return; clearTimeout(saveT.get(p)); const t = setTimeout(async () => { const patches = []; for (const q of p.stored.length ? p.stored : p.patches.slice(0, p.np)) patches.push({ x: q.x, y: q.y, blob: q.blob ||= await new Promise(r => q.canvas.toBlob(r, 'image/png')) }); const maps = await mapBlobs(p); if (photos.includes(p)) p.saved = await store('photos', { id: p.id, name: p.name, blob: p.blob, dnBlob: p.dnBlob, dbBlob: p.dbBlob, first: p.first, adj: p.adj, patches, maps, order: p.order, thumb: p.thumb }); if (saveT.get(p) === t) saveT.delete(p); }, 700); saveT.set(p, t); }

/* ---------- messages ---------- */
let toastT; const toast = (m, ms = 6000) => { $('toast').hidden = false; $('toast').firstElementChild.textContent = m; clearTimeout(toastT); toastT = setTimeout(() => $('toast').hidden = true, ms); };
$('toast').lastElementChild.onclick = () => $('toast').hidden = true;
const busy = (m, v, stoppable) => { $('busy').hidden = !m; if (m) { $('busy').firstElementChild.textContent = m; const p = $('busy').children[1]; $('busyStop').hidden = !stoppable; v == null ? p.removeAttribute('value') : p.value = v; } };
const mb = n => n >= 1e6 ? (n / 1e6).toFixed(n < 1e7 ? 2 : 1) + ' MB' : Math.max(1, Math.round(n / 1e3)) + ' KB';

/* ---------- geometry: finished photo <-> original pixels ---------- */
// A crop that starts and ends between pixels would soften the whole photo, so it is moved to the nearest pixel
const whole = ([x, y, w, h], W, H) => { const l = Math.round(x * W), t = Math.round(y * H), r = Math.max(l + 1, Math.round((x + w) * W)), b = Math.max(t + 1, Math.round((y + h) * H)); return [l / W, t / H, (r - l) / W, (b - t) / H]; };
function geom(a, full = false) {
  const W = cur.base.width, H = cur.base.height, odd = a.rot % 2, w = odd ? H : W, h = odd ? W : H, t = a.angle * Math.PI / 180, c = Math.cos(t), s = Math.sin(t), k = Math.abs(c) + Math.abs(s) * Math.max(w / h, h / w), [cx, cy, cw, ch] = full ? [0, 0, 1, 1] : a.angle ? a.crop : whole(a.crop, w, h);
  const map = (u, v) => { let x = (cx + u * cw - .5) * w / k, y = (cy + v * ch - .5) * h / k; [x, y] = [x * c + y * s, -x * s + y * c]; x *= a.fx; y *= a.fy; for (let i = 0; i < a.rot; i++) [x, y] = [y, -x]; return [x / W + .5, y / H + .5]; };
  const o = map(0, 0), i = map(1, 0), j = map(0, 1), m = [i[0] - o[0], i[1] - o[1], 0, j[0] - o[0], j[1] - o[1], 0, o[0], o[1], 1];
  return { m, w: Math.max(1, Math.round(w * cw / k)), h: Math.max(1, Math.round(h * ch / k)), map, inv(x, y) { const d = m[0] * m[4] - m[3] * m[1], X = x - m[6], Y = y - m[7]; return [(X * m[4] - Y * m[3]) / d, (Y * m[0] - X * m[1]) / d]; } };
}

/* ---------- drawing ---------- */
let queued = false; const draw = () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; paint(); }); } };
let box = null, histT;
function layout() {
  const st = $('stage'), sw = st.clientWidth, sh = st.clientHeight, g = geoA = geom(cur.adj, tool === 'crop'), pad = tool === 'crop' ? 26 : 0, fit = Math.min((sw - pad * 2) / g.w, (sh - pad * 2) / g.h), dpr = devicePixelRatio || 1, z = view.z ? Math.max(view.z / dpr, .02) : Math.min(fit, Math.max(1, 1.5));
  const w = g.w * z, h = g.h * z; if (!view.z) { view.x = 0; view.y = 0; }
  view.x = clamp(view.x, -Math.max(0, (w - sw) / 2), Math.max(0, (w - sw) / 2)); view.y = clamp(view.y, -Math.max(0, (h - sh) / 2), Math.max(0, (h - sh) / 2));
  return box = { x: (sw - w) / 2 + view.x, y: (sh - h) / 2 + view.y, w, h, z, sw, sh, dpr, fit };
}
function paint() {
  if (!cur?.base) return; depthOk(cur); const b = layout(), g = geoA, v = $('view'), cap = Math.min(eng.maxTex, touch ? 3000 : 5000), k = Math.min(1, cap / Math.max(b.w * b.dpr, b.h * b.dpr), Math.max(1, g.w / (b.w * b.dpr))), w = Math.max(1, Math.round(b.w * b.dpr * k)), h = Math.max(1, Math.round(b.h * b.dpr * k));
  if (v.width !== w || v.height !== h) { v.width = w; v.height = h; } Object.assign(v.style, { width: b.w + 'px', height: b.h + 'px', transform: `translate(${b.x}px,${b.y}px)` });
  const sp = view.hold ? 1 : view.split ?? 0; eng.setCurve(curveBytes(cur.adj.curve));
  eng.render(cur.adj, { w, h, matrix: g.m, full: [g.w, g.h], lut: lutOf(cur.adj), split: sp, screen: true, masks: masksOf(cur.adj), show: showM && tool === 'masks' && !view.hold && mask() ? matte(mask()) : null });
  const s = $('split'); s.hidden = view.split == null; if (!s.hidden) Object.assign(s.style, { left: b.x + b.w * view.split + 'px', top: Math.max(0, b.y) + 'px', height: Math.min(b.sh, b.h) + 'px' });
  $('tagB').hidden = !(view.hold || view.split != null); $('tagA').hidden = view.split == null; overlay();
  $('zfit').setAttribute('aria-pressed', !view.z); $('z100').setAttribute('aria-pressed', view.z === 1); clearTimeout(histT); histT = setTimeout(histogram, 60);
}
function small(a, edge, full) { const g = geom(a, full), k = Math.min(1, edge / Math.max(g.w, g.h)), w = Math.max(1, Math.round(g.w * k)), h = Math.max(1, Math.round(g.h * k)); eng.setCurve(curveBytes(a.curve)); const t = eng.render(a, { w, h, matrix: g.m, full: [g.w, g.h], lut: lutOf(a), pre: 't', masks: masksOf(a) }); return { w, h, d: eng.read(t) }; }
function histogram() {
  if (!cur?.base || !$('hist').offsetWidth) return; const { d } = small(cur.adj, 256), H = [0, 1, 2].map(() => new Uint32Array(128)); for (let i = 0; i < d.length; i += 4) for (let c = 0; c < 3; c++) H[c][d[i + c] >> 1]++;
  const c = $('histo'), x = c.getContext('2d'); let m = 1; for (const h of H) for (let i = 2; i < 126; i++) m = Math.max(m, h[i]); x.clearRect(0, 0, 512, 128); x.globalCompositeOperation = 'lighter';
  H.forEach((h, k) => { x.fillStyle = ['#b03a34', '#3a9147', '#3b62bd'][k]; x.beginPath(); x.moveTo(0, 128); for (let i = 0; i < 128; i++) x.lineTo(i * 4 + 2, 128 - Math.min(1, Math.sqrt(h[i] / m)) * 118); x.lineTo(512, 128); x.fill(); }); x.globalCompositeOperation = 'source-over';
}
function spline(p) { // monotone cubic
  const n = p.length, o = new Float32Array(256), d = [], m = []; for (let i = 0; i < n - 1; i++) d.push((p[i + 1][1] - p[i][1]) / Math.max(1e-4, p[i + 1][0] - p[i][0]));
  for (let i = 0; i < n; i++) m.push(i === 0 ? d[0] : i === n - 1 ? d[n - 2] : d[i - 1] * d[i] <= 0 ? 0 : 2 * d[i - 1] * d[i] / (d[i - 1] + d[i])); let k = 0;
  for (let i = 0; i < 256; i++) { const x = i / 255; if (x <= p[0][0]) { o[i] = p[0][1]; continue; } if (x >= p[n - 1][0]) { o[i] = p[n - 1][1]; continue; } while (x > p[k + 1][0]) k++; const h = p[k + 1][0] - p[k][0], t = (x - p[k][0]) / h, t2 = t * t, t3 = t2 * t; o[i] = clamp((2 * t3 - 3 * t2 + 1) * p[k][1] + (t3 - 2 * t2 + t) * h * m[k] + (3 * t2 - 2 * t3) * p[k + 1][1] + (t3 - t2) * h * m[k + 1], 0, 1); }
  return o;
}
let cKey, cVal; function curveBytes(c) { const k = JSON.stringify(c); if (k === cKey) return cVal; const [m, r, g, b] = c.map(spline), o = new Float32Array(1024), at = (t, v) => { const q = v * 255, i = Math.min(254, q | 0); return t[i] + (t[i + 1] - t[i]) * (q - i); }; for (let i = 0; i < 256; i++) { o[i * 4] = at(r, m[i]); o[i * 4 + 1] = at(g, m[i]); o[i * 4 + 2] = at(b, m[i]); o[i * 4 + 3] = 1; } cKey = k; return cVal = o; }

/* ---------- history ---------- */
const snap = p => JSON.stringify([p.adj, p.np]);
function commit() { const p = cur; if (!p) return; const s = snap(p); if (p.hist[p.hi] === s) return; if (tool === 'ai') setTimeout(aiUi); p.hist.length = p.hi + 1; p.hist.push(s); if (p.hist.length > 120) p.hist.shift(); p.hi = p.hist.length - 1; p.dirtyOut = true; hbtn(); keep(p); clearTimeout(p.tt); p.tt = setTimeout(() => thumb(p), 400); }
const hbtn = () => { $('undo').disabled = !cur || cur.hi <= 0; $('redo').disabled = !cur || cur.hi >= cur.hist.length - 1; $('paste').disabled = !clip; };
function step(d) { const p = cur; if (!p?.base || !$('busy').hidden || p.hi + d < 0 || p.hi + d >= p.hist.length) return; p.hi += d; const [a, n] = JSON.parse(p.hist[p.hi]); p.adj = a; if (n !== p.np || a.denoise !== p.dnAt || a.deblur !== p.dbAt) { p.np = n; bake(p); source(p.base); clearSel(); } hbtn(); sync(); draw(); keep(p); lookPics(); estimate(); clearTimeout(p.tt); p.tt = setTimeout(() => thumb(p), 400); }
// Denoise and Fix blur each start from what the other left, so they are drawn in the order they were made
const layers = p => { const a = [[p.dn, p.adj.denoise], [p.db, p.adj.deblur]]; return p.first === 'db' ? a.reverse() : a; };
function bake(p) { const x = p.base.getContext('2d'); x.clearRect(0, 0, p.base.width, p.base.height); x.drawImage(p.orig, 0, 0); for (const [c, v] of layers(p)) if (c && v) { x.globalAlpha = v / 100; x.drawImage(c, 0, 0, p.base.width, p.base.height); } x.globalAlpha = 1; p.dnAt = p.adj.denoise; p.dbAt = p.adj.deblur; for (const q of p.patches.slice(0, p.np)) x.drawImage(q.canvas, q.x, q.y); full(p); }
// A camera RAW photo keeps its full depth under the AI layers and removed areas
function full(p) { p.base.deep = p.orig.deep && p.adj.pv !== 1 ? { ...p.orig.deep, lay: layers(p).some(([c, v]) => c && v), patches: p.patches.slice(0, p.np) } : null; }
// A photo edited before RAW kept its full depth stays as it was, until the person moves it to the new colors
function depthOk(p) { if (p.orig?.deep && !p.base.deep === (p.adj.pv !== 1)) { full(p); source(p.base); } }
function thumb(p) { if (p !== cur || !p.base) return; const s = small(p.adj, 160), c = mk(s.w, s.h); c.getContext('2d').putImageData(new ImageData(s.d, s.w, s.h), 0, 0); p.thumb = c.toDataURL('image/jpeg', .8); strip(); keep(p); }

/* ---------- photos ---------- */
const edited = a => Object.keys(BASE).some(k => k !== 'pv' && !GEO.includes(k) && k in a && JSON.stringify(a[k]) !== JSON.stringify(BASE[k]));
function add(blob, name, more = {}) { const p = { id: more.id || Date.now() + '-' + nextId++, order: more.order ?? Date.now() + nextId, name, blob, adj: Object.assign(fresh(), more.adj && !more.adj.pv && edited(more.adj) ? { pv: 1 } : {}, more.adj), patches: [], np: 0, stored: more.patches || [], dnBlob: more.dnBlob || null, dbBlob: more.dbBlob || null, first: more.first || 'dn', db: null, maps: new Map((more.maps || []).map(m => [m.k, m])), dn: null, hist: [], hi: -1, thumb: more.thumb || '', saved: !!more.id, ...(more.sample ? { sample: more.sample } : {}) }; photos.push(p); return p; }
async function load(p) {
  p.orig = await F.open(p.blob, p.name, MAX, m => toast(m)); for (const q of p.stored) { const b = await createImageBitmap(q.blob), c = mk(b.width, b.height); c.getContext('2d').drawImage(b, 0, 0); p.patches.push({ x: q.x, y: q.y, canvas: c, blob: q.blob }); } p.np = p.patches.length; p.stored = []; for (const m of p.maps.values()) if (!m.c) { const b = await createImageBitmap(m.blob); m.c = mk(b.width, b.height); m.c.getContext('2d').drawImage(b, 0, 0); b.close(); } if (p.dnBlob) p.dn = await createImageBitmap(p.dnBlob); if (p.dbBlob) p.db = await createImageBitmap(p.dbBlob);
  if (p.orig.reduced) toast(`This photo is ${p.orig.reduced.join(' by ')} pixels, more than this device can edit at once. It was opened at ${p.orig.width} by ${p.orig.height}.`, 9000);
}
let turn = 0;
async function show(p) {
  const my = ++turn; if (cur && cur !== p) { cur.orig = null; cur.base = null; cur.dn = null; cur.db = null; cur.stored = cur.patches.slice(0, cur.np); const was = cur; for (const q of was.stored) q.blob ||= await new Promise(r => q.canvas.toBlob(r)); was.patches = []; await mapBlobs(was, true); if (my === turn) for (const m of was.maps.values()) m.c = null; }
  if (my !== turn) return; cur = p; strip(); $('fname').textContent = p.name; $('credit').replaceChildren(); clearSel(); view.z = 0; people = []; K.forget(); eng.clearMasks(); maskAt = null; maskNew = false; mmode = 'move'; showM = false; busy('Opening ' + p.name);
  try { p.patches = []; await load(p); } catch (e) { if (my !== turn) return; busy(); if (p.saved && C.info()?.on) { cur = null; blank(); strip(); } else drop(p); toast(p.name + ': ' + e.message, 9000); return; }
  if (my !== turn) { p.stored = p.patches; p.patches = []; p.orig = p.base = null; return; }
  p.base = sheet(p.orig.width, p.orig.height, p.orig.wide); bake(p); source(p.base); if (!p.hist.length) { p.hist = [snap(p)]; p.hi = 0; } else { p.hist[p.hi] = snap(p); }
  if (p.sample) $('credit').append('Sample: ', el('a', { href: p.sample.url, target: '_blank', rel: 'noopener', textContent: p.sample.title }), ` by ${p.sample.by}, `, el('a', { href: p.sample.lic, target: '_blank', rel: 'noopener', textContent: 'CC BY 2.0' }));
  busy(); hbtn(); sync(); paint(); thumb(p); lookPics(); estimate(); if (tool === 'remove') hint(); if (tool === 'ai') aiUi(); keep(p);
}
// With sync on, closing a photo reaches the other devices too, so it asks first
function askDrop(p) { if (p.sample || !C.info()?.on) return drop(p); $('goneN').textContent = p.name; $('goneW').textContent = { webdav: 'The original is moved to the "Removed" folder on your NAS.', folder: 'The original is moved to the "Removed" folder next to your synced photos.', onedrive: 'OneDrive keeps the original in its recycle bin for 30 days.', dropbox: 'Dropbox keeps deleted files for 30 days on most plans.' }[C.info().p] || 'Drive keeps the original in its trash for 30 days.'; $('goneGo').onclick = () => { $('goneBox').close(); drop(p); }; $('goneBox').showModal(); }
function drop(p) { const i = photos.indexOf(p); if (i < 0) return; photos.splice(i, 1); clearTimeout(saveT.get(p)); saveT.delete(p); if (!p.sample) { wipe('photos', p.id); } away(p, i); }
function blank() { $('view').style.width = 0; $('over').getContext('2d').clearRect(0, 0, 9999, 9999); $('fname').textContent = 'Open a photo to start'; $('credit').replaceChildren(); $('split').hidden = true; }
function away(p, i) { if (p === cur) { cur = null; const n = photos[Math.min(i, photos.length - 1)]; if (n) show(n); else blank(); } if (scanStyle?.p === p) scanStyle = null; strip(); }
async function openFiles(fs) {
  fs = [...fs]; const lk = fs.filter(f => /\.(cube|3dl|xmp|zip)$/i.test(f.name)); if (lk.length) { setTool('looks'); await install(lk); } fs = fs.filter(f => !lk.includes(f)); if (!fs.length) return;
  for (const p of photos.filter(p => p.sample)) { if (p === cur) { cur = null; } photos.splice(photos.indexOf(p), 1); } const ps = fs.map(f => add(f, f.name)); await show(ps[0]); for (const p of ps.slice(1)) { keep(p); quick(p); }
}
async function quick(p) { try { const b = await createImageBitmap(p.blob), k = 160 / Math.max(b.width, b.height), c = mk(b.width * k | 0 || 1, b.height * k | 0 || 1); c.getContext('2d').drawImage(b, 0, 0, c.width, c.height); p.thumb ||= c.toDataURL('image/jpeg', .8); b.close(); strip(); } catch {} }
function strip() { $('strip').replaceChildren(...(photos.length > 1 ? photos.map(p => { const i = el('img', { src: p.thumb || 'data:,', alt: '' }), b = el('button', { className: 'ph', title: p.name, onclick: () => p !== cur && $('busy').hidden && show(p) }, i), x = el('button', { className: 'x', textContent: '\u00d7', onclick: () => $('busy').hidden && askDrop(p) }); b.setAttribute('aria-label', 'Edit ' + p.name); x.setAttribute('aria-label', (C.info()?.on ? 'Remove ' : 'Close ') + p.name); return el('div', { className: p === cur ? 'on' : '' }, b, x); }) : [])); $('saveAll').hidden = photos.length < 2; $('saveAll').textContent = `Save all ${photos.length} as a zip`; }

/* ---------- sliders ---------- */
const sliders = []; let sid = 0;
function slider(host, label, min, max, st, get, set, o = {}) {
  const id = 's' + sid++, r = el('input', { type: 'range', id, min, max, step: st }), n = el('input', { type: 'number', min: o.to ? o.fmt(min) : min, max: o.to ? o.fmt(max) : max, step: o.to ? 50 : st, inputMode: 'decimal' }), l = el('label', { htmlFor: id, textContent: label, title: 'Double-click to reset' }), d = el('div', { className: 'sl' }, l, n, r); n.setAttribute('aria-label', label + ' value');
  const pos = v => (v - min) / (max - min) * 100, upd = () => { const v = get(); r.value = v; if (document.activeElement !== n) n.value = o.fmt ? o.fmt(v) : st < 1 ? (+v).toFixed(2) : Math.round(v); if (o.track) r.style.setProperty('--tr', o.track); else { const z = pos(o.zero ?? clamp(0, min, max)), p = pos(v), a = Math.min(z, p), b = Math.max(z, p); r.style.setProperty('--tr', `linear-gradient(90deg,#4a4a4a ${a}%,#cfcfcf ${a}% ${b}%,#4a4a4a ${b}%)`); } };
  const live = v => { set(v); upd(); (o.live || draw)(); }, done = o.done || commit; r.oninput = () => live(+r.value); r.onchange = () => done(); n.oninput = () => { if (n.value !== '' && isFinite(+n.value)) live(clamp(o.to ? o.to(+n.value) : +n.value, min, max)); }; n.onchange = () => { done(); n.blur(); upd(); };
  l.ondblclick = r.ondblclick = () => { live(o.def ?? 0); done(); }; host.append(d); sliders.push(upd); return { d, upd };
}
const sync = () => { if (!cur) return; sliders.forEach(f => f()); strengthUI(); used(); maskUi(); $('bw').setAttribute('aria-pressed', cur.adj.bw); drawCurve(); marks(); ratios(); };
const A = () => cur?.adj || BASE;
// A dot on each phone tab whose sliders are in use
const used = () => { for (const c of $('chips').children) { const k = c.dataset.k, a = cur.adj, r = SECS.find(q => q[0] === k)[2], on = k === 'curve' ? JSON.stringify(a.curve) !== JSON.stringify(BASE.curve) : k === 'mixer' ? a.mix.flat().some(Boolean) : k === 'grading' ? a.grade.some(g => g[1] || g[2]) : r.some(([q]) => a[q]); c.classList.toggle('used', on); } };
/* edit sections */
// White balance: the light the photo was taken in, or a spot that should be gray
let spot = false; const setWb = (temp, tint) => { Object.assign(cur.adj, { temp, tint }); sync(); draw(); commit(); lookPics(); };
function lightUi(s) {
  const at = (n, tint, b) => { b.dataset.wb = JSON.stringify([n, tint]); return b; }, row = el('div', { className: 'lights' });
  row.append(at(0, 0, el('button', { textContent: 'As shot', onclick: () => cur && setWb(0, 0) })), el('button', { textContent: 'Auto', id: 'wbAuto', title: 'Find the light in this photo', onclick: async () => { if (!cur?.base) return; const p = cur; try { const n = fresh(); for (const k of GEO) n[k] = p.adj[k]; const w = await LT.find(small(n, 192)); if (p !== cur) return; setWb(w.temp, w.tint); const d = LT.describe(w.temp, w.tint); toast(d ? `The light looks like ${d}. The colors are balanced for it.` : 'The white balance already looks right.'); } catch (e) { toast('White balance could not be set: ' + e.message, 9000); } } }),
    ...LT.LIGHTS.slice(1).map(l => at(l.temp, l.tint, el('button', { textContent: l.n, title: l.k + 'K', onclick: () => cur && setWb(l.temp, l.tint) }))));
  const pick = el('button', { id: 'spot', textContent: 'Tap something gray', onclick: () => { if (!cur?.base) return; setSpot(!spot); if (spot) toast('Tap a spot in the photo that should be white or gray, such as a wall, paper or cloud.'); } }); pick.setAttribute('aria-pressed', false);
  s.append(el('p', { className: 'note', textContent: 'White balance: choose the light the photo was taken in.' }), row, el('div', { className: 'row' }, pick));
  sliders.push(() => { for (const b of row.children) if (b.dataset.wb) b.setAttribute('aria-pressed', b.dataset.wb === JSON.stringify([A().temp, A().tint])); });
}
const setSpot = v => { spot = v; $('spot').setAttribute('aria-pressed', v); st.style.cursor = v ? 'crosshair' : ''; };
function spotAt(x, y) {
  const c = cur.base, r = Math.max(2, Math.round(Math.max(c.width, c.height) * .004)), X = clamp(Math.round(x * c.width) - r, 0, c.width - 2 * r), Y = clamp(Math.round(y * c.height) - r, 0, c.height - 2 * r), d = c.getContext('2d').getImageData(X, Y, 2 * r, 2 * r).data, m = [0, 0, 0]; for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) m[k] += d[i + k] / (d.length / 4);
  if (Math.min(...m) < 12) return toast('That spot is too dark to judge. Tap something lighter.'); if (Math.max(...m) > 251) return toast('That spot is too bright to judge. Tap something a little darker.'); const w = LT.neutral(...m); setSpot(false); setWb(w.temp, w.tint); toast('That spot is now neutral. Undo if the colors look worse.');
}
let ci = 0, mi = 0, gi = 0; const dots = (cols, names, get, set) => { const d = el('div', { className: 'dots' }); d.setAttribute('role', 'radiogroup'); cols.forEach((c, i) => { const b = el('button', { onclick: () => { set(i); up(); sync(); }, title: names[i] }); b.style.setProperty('--c', c); b.setAttribute('role', 'radio'); b.setAttribute('aria-label', names[i]); d.append(b); }); const up = () => [...d.children].forEach((b, i) => b.setAttribute('aria-checked', i === get())); up(); return d; };
let curveC;
for (const [k, name, rows] of SECS) {
  const s = el('details', { className: 's-' + k, open: true }, el('summary', { textContent: name })); if (['mixer', 'grading', 'curve'].includes(k) && innerWidth > 780) s.open = k === 'curve'; $('secs').append(s);
  if (k === 'color') { const old = el('div', { className: 'row oldpv' }, el('p', { className: 'note', textContent: 'You edited this photo before the new color engine, so it keeps the look it had.' }), el('button', { textContent: 'Use the new colors', onclick: () => { if (!cur) return; cur.adj.pv = 2; sync(); draw(); commit(); lookPics(); toast('Now using the new colors. Undo brings the old look back.'); } })); s.append(old); sliders.push(() => old.hidden = A().pv !== 1); lightUi(s); }
  for (const [key, lab, a = -100, b = 100, st = 1, tr] of rows) slider(s, lab, a, b, st, () => A()[key], v => cur && (cur.adj[key] = v), { track: tr, ...(key === 'temp' ? { fmt: LT.kelvin, to: LT.steps } : {}) });
  if (k === 'curve') { curveC = el('canvas', { id: 'curve', width: 600, height: 480 }); s.append(dots(['#ddd', '#d9534a', '#4fae5b', '#4f7fe0'], ['All channels', 'Red', 'Green', 'Blue'], () => ci, i => ci = i), curveC, el('p', { className: 'note', textContent: 'Tap to add a point and drag to bend. Double-tap a point to delete it.' })); }
  if (k === 'mixer') { const N = ['Red', 'Orange', 'Yellow', 'Green', 'Aqua', 'Blue', 'Purple', 'Magenta'], C = ['#e2453c', '#ee8a2e', '#ecd13e', '#52ae4b', '#46bfc0', '#4176dd', '#8d54d6', '#d44fae']; s.append(dots(C, N, () => mi, i => mi = i)); ['Hue', 'Saturation', 'Luminance'].forEach((t, j) => slider(s, t, -100, 100, 1, () => A().mix[mi][j], v => cur && (cur.adj.mix[mi][j] = v))); }
  if (k === 'grading') { s.append(dots(['#333', '#808080', '#f0f0f0'], ['Shadows', 'Midtones', 'Highlights'], () => gi, i => { gi = i; gl.textContent = ['Shadows', 'Midtones', 'Highlights'][i]; })); const gl = el('p', { className: 'note', textContent: 'Shadows' }); s.append(gl); slider(s, 'Hue', 0, 360, 1, () => A().grade[gi][0], v => { if (cur) { cur.adj.grade[gi][0] = v; if (!cur.adj.grade[gi][1]) cur.adj.grade[gi][1] = 25; sync(); } }, { track: HUE }); slider(s, 'Strength', 0, 100, 1, () => A().grade[gi][1], v => cur && (cur.adj.grade[gi][1] = v)); slider(s, 'Brightness', -100, 100, 1, () => A().grade[gi][2], v => cur && (cur.adj.grade[gi][2] = v)); slider(s, 'Balance', -100, 100, 1, () => A().gradeBal, v => cur && (cur.adj.gradeBal = v)); }
  const c = el('button', { textContent: name, onclick: () => { document.body.dataset.sec = k; chip(); drawCurve(); } }); c.setAttribute('role', 'tab'); c.dataset.k = k; $('chips').append(c);
}
const chip = () => [...$('chips').children].forEach(c => c.setAttribute('aria-selected', c.dataset.k === document.body.dataset.sec)); chip();
/* curve editor */
function drawCurve() {
  if (!curveC.offsetWidth) return; const W = curveC.width = curveC.offsetWidth * 2, H = curveC.height = curveC.offsetHeight * 2, x = curveC.getContext('2d'), p = A().curve[ci], s = spline(p); x.strokeStyle = '#333'; x.lineWidth = 2; for (let i = 1; i < 4; i++) { x.beginPath(); x.moveTo(W * i / 4, 0); x.lineTo(W * i / 4, H); x.moveTo(0, H * i / 4); x.lineTo(W, H * i / 4); x.stroke(); }
  x.strokeStyle = ['#eee', '#ea6a60', '#66c572', '#6d98ef'][ci]; x.lineWidth = 4; x.beginPath(); for (let i = 0; i < 256; i++) x.lineTo(i / 255 * W, H - s[i] * H); x.stroke(); x.fillStyle = x.strokeStyle; for (const q of p) { x.beginPath(); x.arc(clamp(q[0] * W, 9, W - 9), clamp(H - q[1] * H, 9, H - 9), 10, 0, 7); x.fill(); }
}
{ let i = -1, last = 0, li = -1; const at = e => { const b = curveC.getBoundingClientRect(); return [clamp((e.clientX - b.left) / b.width, 0, 1), clamp(1 - (e.clientY - b.top) / b.height, 0, 1), b.width]; };
  curveC.onpointerdown = e => { if (!cur) return; curveC.setPointerCapture(e.pointerId); const [x, y, w] = at(e), p = cur.adj.curve[ci]; i = p.findIndex(q => Math.hypot(q[0] - x, (q[1] - y) * .8) < 24 / w); if (i >= 0 && i === li && e.timeStamp - last < 350 && i > 0 && i < p.length - 1) { p.splice(i, 1); i = -1; drawCurve(); draw(); commit(); return; } if (i < 0 && p.length < 12) { i = p.findIndex(q => q[0] > x); if (i <= 0) i = i === 0 ? 0 : p.length - 1; else p.splice(i, 0, [x, y]); } last = e.timeStamp; li = i; drawCurve(); draw(); };
  curveC.onpointermove = e => { if (i < 0 || !cur) return; const [x, y] = at(e), p = cur.adj.curve[ci]; p[i] = [clamp(x, i ? p[i - 1][0] + .02 : 0, i < p.length - 1 ? p[i + 1][0] - .02 : 1), y]; drawCurve(); draw(); }; curveC.onpointerup = curveC.onpointercancel = () => { if (i >= 0) { i = -1; commit(); } }; }
/* actions */
$('bw').onclick = () => { if (cur) { cur.adj.bw = !cur.adj.bw; sync(); draw(); commit(); } };
$('reset').onclick = () => { if (!cur) return; const g = {}; for (const k of GEO) g[k] = cur.adj[k]; cur.adj = Object.assign(fresh(), structuredClone(g)); sync(); draw(); commit(); lookPics(); };
$('copy').onclick = () => { if (!cur) return; clip = structuredClone(cur.adj); hbtn(); toast('Edits copied. Open another photo and choose Paste.'); };
$('paste').onclick = () => { if (cur && clip) apply(clip); };
function apply(a) { const g = {}; for (const k of KEEP) g[k] = cur.adj[k]; cur.adj = Object.assign(fresh(), structuredClone(a), g); sync(); draw(); commit(); marks(); }
let autoBusy = false; const AUTO = ['exposure', 'contrast', 'highlights', 'shadows', 'whites', 'blacks', 'temp', 'tint', 'vibrance', 'saturation', 'clarity', 'dehaze', 'grade', 'gradeBal', 'mix', 'sharpen', 'nr', 'cnr'];
$('auto').onclick = async () => {
  if (!cur?.base || autoBusy || !$('busy').hidden) return; const p = cur, b = $('auto'); autoBusy = true; b.disabled = true; b.textContent = 'Enhancing';
  try {
    if (p.adj.pv === 1) { p.adj.pv = 2; depthOk(p); }
    const n = fresh(); for (const k of GEO) n[k] = p.adj[k]; const to = await AE.enhance(a => small(a, 192), n, p.base); if (p !== cur) return;
    Object.assign(p.adj, structuredClone(to), { pv: 2, auto: { k: 100, to, by: 'Auto' } }); for (const k of ['color', 'grading', 'mixer']) document.querySelector('.s-' + k).open = true;
    sync(); draw(); commit(); lookPics(); const d = LT.describe(to.temp, to.tint); toast('Auto set light, white balance, color and color grading.' + (d ? ` The light looks like ${d}.` : ''));
  } catch (e) { toast('Auto could not finish: ' + e.message, 9000); } finally { autoBusy = false; b.disabled = false; b.textContent = 'Auto'; }
};
// The strength slider scales what Auto, a look or a matched photo set, and leaves any slider changed by hand since then alone
const LIM = { exposure: [-5, 5], sharpen: [0, 100], nr: [0, 100], cnr: [0, 100], grain: [0, 100], temp: LT.TEMP };
function part(key, v, k) {
  const z = BASE[key], f = k / 100, r = q => key === 'exposure' ? Math.round(q * 20) / 20 : Math.round(q), [lo, hi] = LIM[key] || [-100, 100];
  if (typeof v !== 'number') return key === 'grade' ? v.map(g => [g[0], clamp(r(g[1] * f), 0, 100), clamp(r(g[2] * f), -100, 100)]) : key === 'mix' ? v.map(m => m.map(q => clamp(r(q * f), -100, 100))) : key === 'curve' ? v.map(c => c.map(([x, y]) => [x, clamp(+(x + (y - x) * f).toFixed(4), 0, 1)])) : v;
  return clamp(r(z + (v - z) * f), lo, hi);
}
const setK = v => { const a = cur?.adj, u = a?.auto; if (!u) return; for (const k in u.to) if (JSON.stringify(a[k]) === JSON.stringify(part(k, u.to[k], u.k))) a[k] = part(k, u.to[k], v); u.k = v; sync(); }, strong = ['autoBox', 'lookBox'].map(h => slider($(h), 'Strength', 0, 150, 1, () => A().auto?.k ?? 100, setK, { def: 100 }));
function strengthUI() { const u = cur.adj.auto; $('autoBox').hidden = $('lookBox').hidden = !u; if (u) for (const s of strong) s.d.firstChild.textContent = (u.by || 'Auto') + ' strength'; }
function useLook(a, by = 'Look') { apply(a); const to = {}; for (const k in a) if (k in BASE && !KEEP.includes(k) && !['lut', 'lutAmt', 'pv'].includes(k)) to[k] = structuredClone(a[k]); cur.adj.auto = { k: 100, to, by }; strengthUI(); commit(); }
$('undo').onclick = () => step(-1); $('redo').onclick = () => step(1);
$('cmp').onclick = () => { view.split = view.split == null ? .5 : null; $('cmp').setAttribute('aria-pressed', view.split != null); draw(); };
{ const s = $('split'); s.onpointerdown = e => { e.stopPropagation(); s.setPointerCapture(e.pointerId); }; s.onpointermove = e => { if (s.hasPointerCapture(e.pointerId)) { view.split = clamp((e.clientX - $('stage').getBoundingClientRect().left - box.x) / box.w, .001, .999); draw(); } }; }

/* ---------- tools ---------- */
const ICON = { ai: 'M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3M12 7.500l1.300 3.200 3.200 1.300-3.200 1.300L12 16.500l-1.300-3.200L7.500 12l3.200-1.300Z', edit: 'M4 7h9M17 7h3M15 5v4M4 12h3M11 12h9M9 10v4M4 17h11M19 17h1M17 15v4', crop: 'M7 2v15h15M2 7h15v15', masks: 'M3 5h18v14H3ZM12 15.500a3.500 3.500 0 1 0 0-7 3.500 3.500 0 0 0 0 7ZM3 9l3-4M3 14l5-7M3 19l5-6M8 19l2-2', remove: 'M9 11a3.500 3.500 0 1 0 0-7 3.500 3.500 0 0 0 0 7ZM3 20c0-4 2.500-6 6-6s6 2 6 6M16 8l5 5M21 8l-5 5', looks: 'M9 15A6 6 0 1 0 9 3a6 6 0 0 0 0 12ZM15 21a6 6 0 1 0 0-12 6 6 0 0 0 0 12Z', export: 'M12 3v12M7 10l5 5 5-5M4 20h16' };
for (const [k, n] of [['edit', 'Edit'], ['crop', 'Crop'], ['masks', 'Masks'], ['remove', 'Remove'], ['ai', 'AI tools'], ['looks', 'Looks'], ['export', 'Export']]) { const b = el('button', { onclick: () => setTool(k) }); b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ICON[k]}"/></svg>${n}`; b.dataset.k = k; $('rail').append(b); }
function setTool(t) { if (spot) setSpot(false); tool = t; document.body.dataset.tool = t; [...$('rail').children].forEach(b => b.setAttribute('aria-current', b.dataset.k === t)); $('panel').scrollTop = 0; if (t === 'crop') { view.z = 0; view.split = null; $('cmp').setAttribute('aria-pressed', false); } if (cur?.base) { sync(); draw(); if (t === 'looks') lookPics(); if (t === 'export') estimate(); if (t === 'remove') hint(); if (t === 'ai') aiUi(); } st.style.cursor = ''; }

/* ---------- crop ---------- */
let ratio = 'Free'; const RAT = { Free: 0, Original: -1, '1:1': 1, '4:5': .8, '3:2': 1.5, '4:3': 4 / 3, '16:9': 16 / 9, '9:16': 9 / 16 };
const rv = () => { const r = RAT[ratio], g = geom({ ...cur.adj, crop: [0, 0, 1, 1] }); return r < 0 ? g.w / g.h : r; };
function ratios() { if (!$('ratios').children.length) for (const k in RAT) $('ratios').append(el('button', { textContent: k, onclick: () => { ratio = k; fitRatio(); ratios(); draw(); commit(); } })); [...$('ratios').children].forEach(b => b.setAttribute('aria-pressed', b.textContent === ratio)); }
function fitRatio() { const r = rv(); if (!r) return; const g = geom(cur.adj, true), a = cur.adj, [x, y, w, h] = a.crop, k = r * g.h / g.w; let W = w, H = w / k; if (H > 1) { H = 1; W = k; } if (h * k > w && h * k <= 1) { H = h; W = h * k; } a.crop = [clamp(x + w / 2 - W / 2, 0, 1 - W), clamp(y + h / 2 - H / 2, 0, 1 - H), W, H]; }
slider($('angleBox'), 'Straighten', -45, 45, .1, () => A().angle, v => cur && (cur.adj.angle = v), { fmt: v => (+v).toFixed(1) });
function turnBy(d) { const a = cur?.adj; if (!a) return; const [x, y, w, h] = a.crop; a.crop = d > 0 ? [1 - y - h, x, h, w] : [y, 1 - x - w, h, w]; a.rot = (a.rot + (d > 0 ? 1 : 3)) % 4; [a.fx, a.fy] = [a.fx, a.fy]; if (a.fx * a.fy < 0) a.rot = (a.rot + 2) % 4; if (!['Free', 'Original', '1:1'].includes(ratio)) ratio = 'Free'; ratios(); draw(); commit(); }
$('rotl').onclick = () => turnBy(-1); $('rotr').onclick = () => turnBy(1);
$('fliph').onclick = () => { const a = cur?.adj; if (!a) return; flip(a, 'fx'); a.crop[0] = 1 - a.crop[0] - a.crop[2]; }; $('flipv').onclick = () => { const a = cur?.adj; if (!a) return; flip(a, 'fy'); a.crop[1] = 1 - a.crop[1] - a.crop[3]; };
function flip(a, k) { a[k] *= -1; a.angle *= -1; queueMicrotask(() => { sync(); draw(); commit(); }); }
$('cropReset').onclick = () => { if (!cur) return; Object.assign(cur.adj, { crop: [0, 0, 1, 1], angle: 0, rot: 0, fx: 1, fy: 1 }); ratio = 'Free'; sync(); draw(); commit(); }; $('cropDone').onclick = () => setTool('edit');

/* ---------- remove ---------- */
let sel = null, people = [], rmode = 'tap', brush = 40, stroke = null; const clearSel = () => { sel = null; people.forEach(p => p.on = false); $('rmGo').disabled = true; if (cur?.base) overlay(); };
const selC = () => { if (!sel) { const k = Math.min(1, 2048 / Math.max(cur.base.width, cur.base.height)); sel = mk(Math.max(1, Math.round(cur.base.width * k)), Math.max(1, Math.round(cur.base.height * k))); } $('rmGo').disabled = false; return sel; };
const bs = slider($('brushBox'), 'Brush size', 8, 160, 1, () => brush, v => brush = v, { def: 40, done: () => {}, live: overlayQ });
function overlayQ() { requestAnimationFrame(overlay); }
const hint = () => { $('allp').hidden = !people.length; $('allp').textContent = people.length && people.every(p => p.on) ? 'Select none' : 'Select all'; $('brushBox').hidden = rmode === 'tap'; }; hint();
for (const b of $('rmode').children) b.onclick = () => { rmode = b.dataset.m; [...$('rmode').children].forEach(c => c.setAttribute('aria-checked', c === b)); hint(); };
$('find').onclick = async () => { if (!cur?.base || !$('busy').hidden) return; const p = cur; busy('Looking for people'); try { clearSel(); const f = await R.findPeople(p.base, v => busy(v <= 1 ? 'Downloading the people finder, first time only' : 'Looking for people', v <= 1 ? v : null)); if (p !== cur) return; people = f; toast(f.length ? `Found ${f.length} ${f.length === 1 ? 'person' : 'people'}. Tap the ones to remove.` : 'No people found. Tap or brush over what you want to remove.'); } catch (e) { toast('People could not be searched for: ' + e.message + '. You can still brush over them.', 9000); } finally { busy(); hint(); overlay(); } };
// Shadows are looked for in a small group, because people nearby show where the sun is
async function lights(p) { const g = [p]; for (const q of [...people].sort((a, b) => b.h - a.h)) { if (g.length > 5) break; if (q === p) continue; q.mask ||= await R.pick(cur.base, q.x + q.w / 2, q.y + q.h * .38, q); g.push(q); } const had = new Map(g.map(q => [q, q.sh])); await R.shadows(cur.base, g); for (const [q, s] of had) if (q !== p) q.sh = s; }
async function person(p, on) { if (on && !p.hold) { p.mask ||= await R.pick(cur.base, p.x + p.w / 2, p.y + p.h * .38, p); p.hold = R.held(cur.base, p, p.mask, people); } if (on && $('shad').checked && !p.sh) await lights(p); const c = selC(), x = c.getContext('2d'), k = c.width / cur.base.width, m = p.mask; x.globalCompositeOperation = on ? 'source-over' : 'destination-out'; x.imageSmoothingQuality = 'high'; for (const q of [m, p.hold, ...($('shad').checked || !on ? p.sh || [] : [])]) if (q) x.drawImage(q.canvas, q.x * k, q.y * k, q.w * k, q.h * k); x.globalCompositeOperation = 'source-over'; p.on = on; }
$('allp').onclick = async () => { const on = !people.every(p => p.on); busy('Outlining people'); await new Promise(r => setTimeout(r, 30)); try { if (on && $('shad').checked) { for (const p of people) p.mask ||= await R.pick(cur.base, p.x + p.w / 2, p.y + p.h * .38, p); await R.shadows(cur.base, people); } for (const p of people) if (p.on !== on) await person(p, on); } catch (e) { toast(e.message); } busy(); hint(); overlay(); };
$('rmClear').onclick = clearSel;
async function tapAt(sx, sy) {
  const x = sx * cur.base.width, y = sy * cur.base.height, hit = people.filter(p => x >= p.x && x <= p.x + p.w && y >= p.y && y <= p.y + p.h).sort((a, b) => a.w * a.h - b.w * b.h)[0]; busy('Outlining'); await new Promise(r => setTimeout(r, 30));
  try { if (hit) await person(hit, !hit.on); else { const m = await R.pick(cur.base, x, y); if (m.area > .55 || m.area < 1e-5) toast('That is hard to outline. Use the brush for this one.'); else { const c = selC(), k = c.width / cur.base.width; c.getContext('2d').drawImage(m.canvas, m.x * k, m.y * k, m.w * k, m.h * k); } } } catch (e) { toast('The outline tool could not start: ' + e.message + '. Use the brush instead.', 9000); } busy(); hint(); overlay();
}
// Part of the photo that is marked, from 0 to 1
const share = c => { const t = mk(64, 64), g = t.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; g.drawImage(c, 0, 0, 64, 64); const d = g.getImageData(0, 0, 64, 64).data; let n = 0; for (let i = 3; i < d.length; i += 4) n += d[i]; return n / 255 / 4096; };
$('rmGo').onclick = async () => {
  if (!cur?.base || !sel || !$('busy').hidden) return; const p = cur, rs = R.regions(sel, Math.max(p.base.width, p.base.height)); if (!rs.length) return clearSel(); busy('Removing'); const wide = share(sel) > .14; const wk = mk(sel.width, sel.height); wk.getContext('2d').drawImage(sel, 0, 0); const t0 = p.np; p.patches.length = p.np;
  try { for (let i = 0; i < rs.length; i++) { const q = await R.erase(p.base, wk, rs[i], v => v <= 1 ? busy('Downloading the removal model, first time only', v) : busy(rs.length > 1 ? `Filling in area ${i + 1} of ${rs.length}` : 'Filling in the background', v >= 3 ? (i + v - 3) / rs.length : null)); if (p !== cur) return; p.patches.push(q); p.np++; p.base.getContext('2d').drawImage(q.canvas, q.x, q.y); R.finish(wk, rs[i]); } if (wide) toast('That was a large part of the photo. What stood behind it is a guess, so it can look plain or soft. Removing fewer people, or cropping, gives a cleaner result.', 9000); full(p); source(p.base); people = people.filter(x => !x.on); sel = null; $('rmGo').disabled = true; commit(); lookPics(); }
  catch (e) { p.patches.length = p.np = t0; bake(p); source(p.base); toast('Removal did not work: ' + e.message, 9000); } finally { busy(); hint(); draw(); }
};

/* ---------- masks: edits to a part of the photo ---------- */
const MAXM = touch ? 1536 : 2048, mask = () => cur?.adj.masks.find(m => m.id === maskAt); // maskAt, maskNew, mmode and showM are set up near the top
const still = a => !Object.keys(K.EMPTY).some(k => k === 'grade' ? a.grade.some(g => g[1] || g[2]) : k !== 'gradeBal' && a[k]);
function matte(m) { const e = K.raster(m, cur.maps, cur.base, MAXM); return { id: m.id, src: e.c, v: e.v, inv: m.inv, edge: m.edge, feather: m.feather, amt: m.amt, adj: { ...BASE, ...m.a, pv: cur.adj.pv }, key: [cur.adj.pv, m.id, e.v, m.inv, m.edge, m.feather, m.amt, JSON.stringify(m.a)].join() }; }
function masksOf(a) { return (a.masks || []).filter(m => m.on && m.amt && !still(m.a)).map(matte); }
const MK = { sky: ['Sky', 'Finding the sky', 'No sky was found in this photo. Brush over the part you want instead.'], subject: ['Subject', 'Finding the subject', 'No clear subject was found. Brush over the part you want instead.'], background: ['Background', 'Finding the background', 'No clear subject was found to tell the background from. Brush over the part you want instead.'], brush: ['Brush'] };
const mprog = what => v => busy(v <= 1 ? 'Downloading the mask finder, first time only' : what, v <= 1 ? v : null);
async function newMask(kind) {
  if (!cur?.base || !$('busy').hidden) return; const p = cur, [name, what, none] = MK[kind], ops = [];
  if (kind !== 'brush') { busy(what); await new Promise(r => setTimeout(r, 30)); try { const r = await K.find(p.base, kind === 'sky' ? 'sky' : 'subject', MAXM, mprog(what)); if (p !== cur) return; if (r.area < .002) return toast(none, 9000); const k = K.rid(); p.maps.set(k, { c: kind === 'background' ? K.flip(r.canvas) : r.canvas }); ops.push({ i: k, k, e: false }); } catch (e) { return toast('The mask finder could not start: ' + e.message + '. You can still use the brush.', 9000); } finally { busy(); } }
  let n = name, i = 2; while (p.adj.masks.some(m => m.name === n)) n = name + ' ' + i++; const m = { id: K.rid(), name: n, ops, on: true, inv: false, feather: kind === 'brush' ? 25 : 0, edge: 0, amt: 100, a: structuredClone(K.EMPTY) }; p.adj.masks.push(m); maskAt = m.id; maskNew = false; mmode = kind === 'brush' ? 'brush' : 'move'; showM = true; mtab(kind === 'brush' ? 'area' : 'light'); sync(); draw(); commit(); if (kind === 'brush') toast('Brush over the part you want to change, then choose Light or Color.');
}
for (const b of $('mkNew').children) b.onclick = () => newMask(b.dataset.m);
function mtab(k) { for (const c of $('mkTabs').children) c.setAttribute('aria-selected', c.dataset.k === k); for (const c of $('mkSecs').children) c.hidden = c.dataset.k !== k; }
function maskUi() {
  const ms = cur?.adj.masks || []; if (!mask()) maskAt = ms.length ? ms[ms.length - 1].id : null; const m = mask(), pick = !ms.length || maskNew; if (!m) mmode = 'move';
  $('mkList').hidden = !ms.length; $('mkList').replaceChildren(...ms.map(q => { const b = el('button', { textContent: q.name, onclick: () => { maskAt = q.id; maskNew = false; showM = true; mmode = 'move'; sync(); draw(); } }); b.setAttribute('aria-pressed', q === m && !pick); b.classList.toggle('off', !q.on); return b; }), el('button', { textContent: '+ New mask', onclick: () => { maskNew = !maskNew; maskUi(); } }));
  $('mkPick').hidden = !pick; $('mkBox').hidden = pick || !m; if (!m) return; $('mkShow').setAttribute('aria-pressed', showM); $('mkInv').setAttribute('aria-pressed', m.inv); $('mkOn').textContent = m.on ? 'Turn off' : 'Turn on'; for (const b of $('mkMode').children) b.setAttribute('aria-checked', b.dataset.m === mmode); $('mkBrush').hidden = mmode !== 'brush' && mmode !== 'erase'; $('mkHint').textContent = { move: 'Red shows the area this mask changes. Pick Tap or Brush to add to it, or Unbrush to take away.', tap: 'Tap a person or thing in the photo to add it.', brush: 'Draw on the photo to add. Use two fingers to zoom.', erase: 'Draw on the photo to take away. Use two fingers to zoom.' }[mmode];
  for (const c of $('mkTabs').children) { const r = MSEC.find(q => q[0] === c.dataset.k); c.classList.toggle('used', r[0] === 'grading' ? m.a.grade.some(g => g[1] || g[2]) : r[2].some(([k]) => m.a[k])); }
}
const setShow = v => { if (showM !== v) { showM = v; $('mkShow').setAttribute('aria-pressed', v); } };
$('mkShow').onclick = () => { setShow(!showM); draw(); }; $('mkInv').onclick = () => { const m = mask(); if (!m) return; m.inv = !m.inv; setShow(true); sync(); draw(); commit(); }; $('mkOn').onclick = () => { const m = mask(); if (!m) return; m.on = !m.on; sync(); draw(); commit(); };
$('mkDel').onclick = () => { const m = mask(); if (!m) return; cur.adj.masks = cur.adj.masks.filter(q => q !== m); maskAt = null; mmode = 'move'; sync(); draw(); commit(); toast(m.name + ' mask deleted. Undo brings it back.'); };
for (const b of $('mkMode').children) b.onclick = () => { mmode = b.dataset.m; if (mmode !== 'move') setShow(true); maskUi(); overlay(); draw(); };
const MSEC = [['area', 'Area', []], ['light', 'Light', SECS[0][2]], ['color', 'Color', [['temp', 'Temperature', -100, 100, 1, 'linear-gradient(90deg,#3f7fd6,#8a8a8a,#e8b33c)'], ['tint', 'Tint', -100, 100, 1, TINT], ['vibrance', 'Vibrance'], ['saturation', 'Saturation']]], ['grading', 'Grading', []], ['effects', 'Effects', [['texture', 'Texture'], ['clarity', 'Clarity'], ['dehaze', 'Dehaze'], ['sharpen', 'Sharpening', 0, 100]]]];
let mg = 0; for (const [k, name, rows] of MSEC) {
  const s = $('mkSecs').querySelector(`[data-k=${k}]`) || el('div'); s.dataset.k = k; $('mkSecs').append(s); const c = el('button', { textContent: name, onclick: () => { mtab(k); if (k === 'area') { setShow(true); draw(); } } }); c.setAttribute('role', 'tab'); c.dataset.k = k; $('mkTabs').append(c);
  const live = () => { setShow(false); draw(); }, area = () => { setShow(true); draw(); }; // the color shows the area, and gets out of the way for the edit
  if (k === 'area') { slider($('mkBrush'), 'Brush size', 8, 160, 1, () => brush, v => { brush = v; bs.upd(); }, { def: 40, done: () => {}, live: overlayQ }); slider(s, 'Feather', 0, 100, 1, () => mask()?.feather ?? 0, v => mask() && (mask().feather = v), { live: area }); slider(s, 'Edge', -100, 100, 1, () => mask()?.edge ?? 0, v => mask() && (mask().edge = v), { live: area }); slider(s, 'Mask strength', 0, 100, 1, () => mask()?.amt ?? 100, v => mask() && (mask().amt = v), { def: 100, live }); s.append(el('p', { className: 'note', textContent: 'Feather softens the border. Edge grows or shrinks the area. Mask strength fades everything this mask does.' })); }
  for (const [key, lab, a = -100, b = 100, step = 1, tr] of rows) slider(s, lab, a, b, step, () => mask()?.a[key] ?? 0, v => mask() && (mask().a[key] = v), { track: tr, live });
  if (k === 'grading') { const N = ['Shadows', 'Midtones', 'Highlights'], t = el('p', { className: 'note', textContent: N[0] }), at = i => () => mask()?.a.grade[mg][i] ?? K.EMPTY.grade[mg][i], put = i => v => { const m = mask(); if (!m) return; m.a.grade[mg][i] = v; if (!i && !m.a.grade[mg][1]) { m.a.grade[mg][1] = 25; sync(); } }; s.append(dots(['#333', '#808080', '#f0f0f0'], N, () => mg, i => { mg = i; t.textContent = N[i]; }), t); slider(s, 'Hue', 0, 360, 1, at(0), put(0), { track: HUE, live }); slider(s, 'Strength', 0, 100, 1, at(1), put(1), { live }); slider(s, 'Brightness', -100, 100, 1, at(2), put(2), { live }); slider(s, 'Balance', -100, 100, 1, () => mask()?.a.gradeBal ?? 0, v => mask() && (mask().a.gradeBal = v), { live }); }
}
mtab('light');
const painting = () => tool === 'masks' && mask() && (mmode === 'brush' || mmode === 'erase'), r4 = v => Math.round(v * 1e4) / 1e4;
async function maskTap(x, y) {
  const p = cur, m = mask(); if (!m) return; busy('Outlining'); await new Promise(r => setTimeout(r, 30));
  try { const q = await R.pick(p.base, x * p.base.width, y * p.base.height); if (p !== cur) return; if (q.area > .75 || q.area < 1e-5) return toast('That is hard to outline. Use the brush for this one.'); const k = K.rid(); p.maps.set(k, { c: K.fromPick(p.base, q, MAXM) }); m.ops.push({ i: k, k, e: m.inv }); setShow(true); sync(); draw(); commit(); }
  catch (e) { toast('The outline tool could not start: ' + e.message + '. Use the brush instead.', 9000); } finally { busy(); }
}
// Masks for an enlarged copy, which holds only the cropped part
function moveMasks(adj, g, o) {
  const maps = [], k = Math.min(1, MAXM / Math.max(o.w, o.h)), w = Math.max(1, Math.round(o.w * k)), h = Math.max(1, Math.round(o.h * k)); adj.masks = adj.masks.map(m => {
    const e = matte(m).src, c = mk(w, h), x = c.getContext('2d'), [a, b, d] = [g.inv(0, 0), g.inv(1, 0), g.inv(0, 1)].map(q => [q[0] * w, q[1] * h]); x.setTransform((b[0] - a[0]) / e.width, (b[1] - a[1]) / e.width, (d[0] - a[0]) / e.height, (d[1] - a[1]) / e.height, a[0], a[1]); x.imageSmoothingQuality = 'high'; x.drawImage(e, 0, 0); const key = K.rid(); maps.push({ k: key, c }); return { ...m, id: K.rid(), ops: [{ i: key, k: key, e: false }] };
  }); return maps;
}

/* ---------- AI tools: scanner, Denoise, Super Resolution, match a photo ---------- */
const plain = () => { const n = fresh(); for (const k of GEO) n[k] = cur.adj[k]; return n; }, awake = async () => { try { return await navigator.wakeLock?.request('screen'); } catch { return null; } };
const aiNote = what => m => { if ('load' in m) busy(m.load <= 1 ? 'Downloading the AI model, first time only' : 'Starting the AI model', m.load <= 1 ? m.load : null, false); else if ('all' in m) busy(m.left == null ? what : `${what}, ${time(m.left)}`, m.done / m.all, true); };
$('busyStop').onclick = () => { stopAI(); busy('Stopping'); };
let scanStyle = null; // the photo it belongs to, the scores, the chosen style, Auto's values and measurements
function aiUi() {
  if (!cur?.base) return; const g = geom(cur.adj); $('dnBox').hidden = !cur.dn; $('dnGo').textContent = cur.dn ? 'Denoised' : 'Denoise this photo'; $('dnGo').disabled = !!cur.dn; $('dbBox').hidden = !cur.db; $('dbGo').textContent = cur.db ? 'Blur fixed' : 'Fix blur in this photo'; $('dbGo').disabled = !!cur.db;
  for (const b of $('srBy').children) b.setAttribute('aria-checked', +b.dataset.m === srBy); const o = srSize(); $('srInfo').textContent = o.k < 1.15 ? `This photo is ${mp(g.w, g.h)}, already about as large as this device can edit. Crop to the part you want first, then enlarge that.` : `${Math.round(g.w)} \u00d7 ${Math.round(g.h)} becomes ${o.w} \u00d7 ${o.h}, ${mp(o.w, o.h)}.${o.cut ? ' That is the largest this device can edit.' : ''}`; $('srGo').disabled = o.k < 1.15; advice();
}
const mp = (w, h) => `${(w * h / 1e6).toFixed(w * h < 1e7 ? 1 : 0)} megapixels`;
$('scan').onclick = async () => {
  if (!cur?.base || !$('busy').hidden) return; const p = cur; busy('Looking at your photo');
  try {
    const f = small(plain(), 640), a = mk(f.w, f.h), b = mk(224, 224), x = b.getContext('2d', { willReadFrequently: true }); a.getContext('2d').putImageData(new ImageData(f.d, f.w, f.h), 0, 0); x.imageSmoothingQuality = 'high'; x.drawImage(a, 0, 0, 224, 224);
    const sc = await work({ style: x.getImageData(0, 0, 224, 224).data }, [], aiNote('')); if (p !== cur) return; busy('Working out what would help'); const auto = await AE.enhance(q => small(q, 192), plain(), p.base); if (p !== cur) return;
    const gray = AE.measure(f)[9] < .02, i = gray ? SC.KNOWN : sc.indexOf(Math.max(...sc)); scanStyle = { p, sc, i, own: i, gray, auto, noise: AE.noise(p.base), sharp: SC.crisp(p.base), lean: SC.tilt(small({ ...plain(), angle: 0 }, 512)) };
  } catch (e) { toast('The scan could not finish: ' + e.message, 9000); } finally { busy(); aiUi(); }
};
$('style').append(...[['Found by the scanner', 0, SC.KNOWN + 1], ['Choose these yourself', SC.KNOWN + 1, 99]].map(([label, a, b]) => el('optgroup', { label }, ...SC.STYLES.map((s, i) => el('option', { value: i, textContent: s.n })).slice(a, b)))); $('style').onchange = () => { if (scanStyle) { scanStyle.i = +$('style').value; advice(); } };
function advice() {
  const s = scanStyle?.p === cur ? scanStyle : null; $('scanOut').hidden = !s; $('scan').textContent = s ? 'Scan again' : 'Scan this photo'; if (!s) return; const st = SC.STYLES[s.i], sure = s.gray ? 1 : s.sc[s.i]; $('style').value = s.i;
  $('sure').textContent = s.i !== s.own ? 'Style chosen by you.' : sure > .75 ? 'Style recognized.' : 'Best guess. Change it if this is not right.';
  const g = geom(cur.adj), rec = SC.tune(s.auto, s.i), list = SC.advise({ now: small({ ...cur.adj, lut: null }, 192), adj: cur.adj, rec, i: s.i, noise: s.noise, sharp: s.sharp, lean: s.lean, mp: g.w * g.h / 1e6, w: Math.round(g.w), h: Math.round(g.h) }), sets = list.filter(q => q.set);
  const put = qs => { for (const q of qs) Object.assign(cur.adj, structuredClone(q.set)); cur.adj.pv = 2; delete cur.adj.auto; sync(); draw(); commit(); };
  $('advice').replaceChildren(...(list.length ? list.map(q => el('li', {}, el('div', {}, el('b', { textContent: q.t }), el('span', { textContent: q.w })), el('button', { textContent: q.act === 'sr' ? 'Enlarge' : q.act === 'deblur' ? 'Fix' : q.act ? 'Clean' : 'Apply', onclick: () => q.act === 'denoise' ? $('dnGo').click() : q.act === 'deblur' ? $('dbGo').click() : q.act ? $('srGo').click() : put([q]) }))) : [el('li', {}, el('div', {}, el('b', { textContent: 'Nothing left to fix' }), el('span', { textContent: `The light, color and detail suit ${st.a}. Try a look below for a different mood.` })))]));
  $('allFix').hidden = sets.length < 2; $('allFix').textContent = `Apply all ${sets.length} edits`; $('allFix').onclick = () => put(sets);
  $('tips').replaceChildren(...st.tips.map(t => el('li', { textContent: t }))); $('forStyle').replaceChildren(...st.look.map(n => { const l = look(n), b = el('button', { className: 'lk', onclick: () => useLook(l[1]) }, el('canvas'), el('span', { textContent: n })), q = small({ ...plain(), ...structuredClone(l[1]) }, 150), c = b.firstChild; c.width = q.w; c.height = q.h; c.getContext('2d').putImageData(new ImageData(q.d, q.w, q.h), 0, 0); return el('div', {}, b); }));
}
let dnQ; const redn = () => { cancelAnimationFrame(dnQ); dnQ = requestAnimationFrame(() => { if (!cur?.base) return; bake(cur); source(cur.base); draw(); }); }; slider($('dnBox'), 'Denoise strength', 0, 100, 1, () => A().denoise, v => cur && (cur.adj.denoise = v), { def: 80, live: redn });
slider($('dbBox'), 'Fix blur strength', 0, 100, 1, () => A().deblur, v => cur && (cur.adj.deblur = v), { def: 100, live: redn });
// The photo with the other AI layer already on it, but without removed people, which are drawn on top later
function under(p) { const c = sheet(p.orig.width, p.orig.height, p.orig.wide), x = c.getContext('2d'); x.drawImage(p.orig, 0, 0); for (const [l, v] of layers(p)) if (l && v) { x.globalAlpha = v / 100; x.drawImage(l, 0, 0, c.width, c.height); } return c; }
$('dnGo').onclick = async () => {
  if (!cur?.base || cur.dn || !$('busy').hidden) return; const p = cur, lock = await awake(); busy('Getting ready');
  try { const u = under(p), bmp = await createImageBitmap(u); u.width = 0; const r = await work({ kind: 'denoise', bmp, W2: p.orig.width, H2: p.orig.height, quality: .95, wide: p.orig.wide }, [bmp], aiNote('Removing noise')); if (r.stopped || p !== cur) return; p.dn = r.bmp; p.dnBlob = r.blob; p.first = p.db ? 'db' : 'dn'; p.adj.denoise = 80; bake(p); source(p.base); if (scanStyle?.p === p) scanStyle.noise = 0; sync(); draw(); commit(); lookPics(); toast('Noise removed. Use Denoise strength to bring some grain back.'); }
  catch (e) { toast('Denoise did not work: ' + e.message, 9000); } finally { lock?.release?.(); busy(); aiUi(); }
};
$('dbGo').onclick = async () => {
  if (!cur?.base || cur.db || !$('busy').hidden) return; const p = cur, lock = await awake(); busy('Getting ready');
  try { const u = under(p), bmp = await createImageBitmap(u); u.width = 0; const r = await work({ kind: 'deblur', bmp, W2: p.orig.width, H2: p.orig.height, quality: .95, wide: p.orig.wide }, [bmp], aiNote('Fixing blur')); if (r.stopped || p !== cur) return; p.db = r.bmp; p.dbBlob = r.blob; p.first = p.dn ? 'dn' : 'db'; p.adj.deblur = 100; bake(p); source(p.base); if (scanStyle?.p === p) scanStyle.sharp = SC.crisp(p.base); sync(); draw(); commit(); lookPics(); toast('Blur fixed. Hold the photo to compare, and lower Fix blur strength if it looks overdone.'); }
  catch (e) { toast('Fix blur did not work: ' + e.message, 9000); } finally { lock?.release?.(); busy(); aiUi(); }
};
let srBy = 2; for (const b of $('srBy').children) b.onclick = () => { srBy = +b.dataset.m; aiUi(); };
function srSize() { const g = geom(cur.adj), k = Math.min(srBy, MAX.edge / Math.max(g.w, g.h), Math.sqrt(MAX.px / (g.w * g.h))); return { k, w: Math.round(g.w * k), h: Math.round(g.h * k), cut: k < srBy - .01 }; }
$('srGo').onclick = async () => {
  if (!cur?.base || !$('busy').hidden) return; const p = cur, o = srSize(), lock = await awake(); if (o.k < 1.15) return toast($('srInfo').textContent, 9000); busy('Getting ready');
  try {
    const a = plain(), g = geom(a), w = Math.round(g.w), h = Math.round(g.h); eng.setCurve(curveBytes(a.curve)); const t = eng.picture(a, { w, h, matrix: g.m, full: [g.w, g.h], lut: null, out: eng.space }), wide = p.base.wide, c = sheet(w, h, wide); c.getContext('2d').putImageData(new ImageData(t.d, w, h, { colorSpace: wide ? 'display-p3' : 'srgb' }), 0, 0);
    const bmp = await createImageBitmap(c); c.width = 0; const r = await work({ kind: 'sr', bmp, W2: o.w, H2: o.h, quality: .96, wide }, [bmp], aiNote('Enlarging')); if (r.stopped || p !== cur) return; let blob = r.blob; try { const e = F.block(await camera(p), { space: wide ? 'p3' : 'srgb', w: o.w, h: o.h }); if (e) blob = new Blob([F.addDetails(new Uint8Array(await blob.arrayBuffer()), 'jpeg', e, o.w, o.h)], { type: 'image/jpeg' }); } catch {}
    const adj = structuredClone(p.adj); for (const k of GEO) adj[k] = structuredClone(BASE[k]); const maps = moveMasks(adj, g, o); const q = add(blob, p.name.replace(/\.[^.]+$/, '') + `-${srBy}x.jpg`, { adj, maps, ...(p.sample ? { sample: p.sample } : {}) }); busy(); await show(q); toast(`Enlarged to ${o.w} \u00d7 ${o.h}. The original is still open beside it.`);
  } catch (e) { toast('Super Resolution did not work: ' + e.message, 9000); } finally { lock?.release?.(); busy(); aiUi(); }
};
$('matchGo').onclick = () => $('matchFile').click(); $('matchFile').onchange = async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f || !cur?.base || !$('busy').hidden) return; const p = cur; busy('Matching the look');
  try { const c = await F.open(f, f.name, { edge: 1600, px: 2e6 }, () => {}), k = 192 / Math.max(c.width, c.height), m = mk(Math.max(1, Math.round(c.width * k)), Math.max(1, Math.round(c.height * k))), x = m.getContext('2d', { willReadFrequently: true }); x.imageSmoothingQuality = 'high'; x.drawImage(c, 0, 0, m.width, m.height); const o = await AE.match(q => small(q, 192), plain(), { w: m.width, h: m.height, d: x.getImageData(0, 0, m.width, m.height).data }); if (p !== cur) return; useLook(o, 'Match'); toast('Matched the light, colors and grading of ' + f.name + '. You can save it as a preset below.'); }
  catch (e) { toast('That photo could not be used: ' + e.message, 9000); } finally { busy(); }
};

/* ---------- overlay: crop frame, people, selection ---------- */
const ov = $('over');
function overlay() {
  if (!box || !cur?.base) return; const { sw, sh, dpr } = box, x = ov.getContext('2d'); if (ov.width !== Math.round(sw * dpr) || ov.height !== Math.round(sh * dpr)) { ov.width = Math.round(sw * dpr); ov.height = Math.round(sh * dpr); } x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, sw, sh);
  if (tool === 'crop') { const [cx, cy, cw, ch] = cur.adj.crop, X = box.x + cx * box.w, Y = box.y + cy * box.h, W = cw * box.w, H = ch * box.h; x.fillStyle = '#000a'; x.beginPath(); x.rect(box.x - 1, box.y - 1, box.w + 2, box.h + 2); x.rect(X, Y, W, H); x.fill('evenodd'); x.strokeStyle = '#fff8'; x.lineWidth = 1; x.beginPath(); for (let i = 1; i < 3; i++) { x.moveTo(X + W * i / 3, Y); x.lineTo(X + W * i / 3, Y + H); x.moveTo(X, Y + H * i / 3); x.lineTo(X + W, Y + H * i / 3); } x.stroke(); x.strokeStyle = '#fff'; x.strokeRect(X, Y, W, H); x.lineWidth = 4; const l = 18; x.beginPath(); for (const [a, b, i, j] of [[X, Y, 1, 1], [X + W, Y, -1, 1], [X, Y + H, 1, -1], [X + W, Y + H, -1, -1]]) { x.moveTo(a + i * l, b); x.lineTo(a, b); x.lineTo(a, b + j * l); } x.stroke(); }
  if (tool === 'export') { const b = keepBox(geoA); if (b) { x.fillStyle = '#000a'; x.beginPath(); x.rect(box.x, box.y, box.w, box.h); x.rect(box.x + b[0] * box.w, box.y + b[1] * box.h, b[2] * box.w, b[3] * box.h); x.fill('evenodd'); } }
  if (tool === 'remove' && !view.hold) {
    const P = (u, v) => { const q = geoA.inv(u, v); return [box.x + q[0] * box.w, box.y + q[1] * box.h]; }; x.save(); x.beginPath(); x.rect(box.x, box.y, box.w, box.h); x.clip();
    if (sel) { const t = overlay.t ||= mk(1, 1); if (t.width !== sel.width || t.height !== sel.height) { t.width = sel.width; t.height = sel.height; } const g = t.getContext('2d'); g.globalCompositeOperation = 'copy'; g.drawImage(sel, 0, 0); g.globalCompositeOperation = 'source-in'; g.fillStyle = '#ff3b4e'; g.fillRect(0, 0, t.width, t.height); const o = P(0, 0), i = P(1, 0), j = P(0, 1); x.save(); x.transform((i[0] - o[0]) / t.width, (i[1] - o[1]) / t.width, (j[0] - o[0]) / t.height, (j[1] - o[1]) / t.height, o[0], o[1]); x.globalAlpha = .55; x.drawImage(t, 0, 0); x.restore(); }
    for (const p of people) { const c = [[p.x, p.y], [p.x + p.w, p.y], [p.x + p.w, p.y + p.h], [p.x, p.y + p.h]].map(q => P(q[0] / cur.base.width, q[1] / cur.base.height)); x.beginPath(); c.forEach(q => x.lineTo(...q)); x.closePath(); x.strokeStyle = '#000a'; x.lineWidth = 4; x.stroke(); x.strokeStyle = p.on ? '#ff5c6c' : '#fff'; x.lineWidth = 2; x.stroke(); } x.restore();
    if (rmode !== 'tap' && overlay.p) ring(x);
  }
  if (painting() && overlay.p) ring(x);
}
function ring(x) { x.strokeStyle = '#fff'; x.lineWidth = 1.5; x.beginPath(); x.arc(overlay.p[0], overlay.p[1], brush / 2, 0, 7); x.stroke(); }

/* ---------- pointer: pan, zoom, crop, brush ---------- */
const st = $('stage'), pts = new Map(); let g0 = null, act = null, holdT;
const loc = e => { const b = st.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; }, toSrc = ([x, y]) => geoA.map((x - box.x) / box.w, (y - box.y) / box.h);
function zoomAt(z, [x, y]) { const b = box, o = b.z, u = (x - b.x) / b.w, v = (y - b.y) / b.h, n = clamp(z, Math.min(b.fit, 1 / b.dpr) * .999, 8); if (n <= b.fit * 1.001 && z < o) { view.z = 0; draw(); return; } view.z = n * b.dpr; view.x = x - u * geoA.w * n - (b.sw - geoA.w * n) / 2; view.y = y - v * geoA.h * n - (b.sh - geoA.h * n) / 2; draw(); }
$('zfit').onclick = () => { view.z = 0; draw(); }; $('z100').onclick = () => { if (!box) return; const b = box; zoomAt(1 / b.dpr, [b.sw / 2, b.sh / 2]); view.z = 1; draw(); };
$('zoom').onpointerdown = $('toast').onpointerdown = $('credit').onpointerdown = e => e.stopPropagation();
function dab(a, b) { const c = selC(), x = c.getContext('2d'), w = c.width, h = c.height, px = brush / box.w * geoA.w / cur.base.width * w; x.globalCompositeOperation = rmode === 'erase' ? 'destination-out' : 'source-over'; x.lineCap = 'round'; x.lineWidth = Math.max(1, px); x.strokeStyle = '#000'; x.beginPath(); x.moveTo(a[0] * w, a[1] * h); x.lineTo(b[0] * w + .01, b[1] * h); x.stroke(); x.globalCompositeOperation = 'source-over'; }
function stroke1(a) { const m = mask(); a.op = { i: K.rid(), e: (mmode === 'erase') !== m.inv, r: +(brush / box.w * geoA.w / cur.base.width).toFixed(5), p: a.s.map(r4) }; m.ops.push(a.op); setShow(true); draw(); }
st.onpointerdown = e => {
  if (!cur?.base || !$('busy').hidden || (e.button && e.button !== 1)) return; st.setPointerCapture(e.pointerId); const p = loc(e); pts.set(e.pointerId, p); clearTimeout(holdT);
  if (pts.size === 2 && tool !== 'crop') { const [a, b] = [...pts.values()]; g0 = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), z: box.z, m: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] }; if (act?.t === 'mbrush' && act.op) { const m = mask(); if (m) m.ops = m.ops.filter(q => q !== act.op); draw(); } if (act?.t === 'brush' && !act.late) { sel = act.was; $('rmGo').disabled = !sel; } act = null; overlay.p = null; overlay(); view.hold = false; return; } if (pts.size > 1) return;
  if (tool === 'crop') { const [cx, cy, cw, ch] = cur.adj.crop, X = box.x + cx * box.w, Y = box.y + cy * box.h, W = cw * box.w, H = ch * box.h, t = touch ? 30 : 16, l = Math.abs(p[0] - X) < t, r = Math.abs(p[0] - X - W) < t, u = Math.abs(p[1] - Y) < t, d = Math.abs(p[1] - Y - H) < t, inX = p[0] > X - t && p[0] < X + W + t, inY = p[1] > Y - t && p[1] < Y + H + t; act = inX && inY ? { t: 'crop', l: l && !r, r, u: u && !d, d, p, c: [...cur.adj.crop] } : null; if (act && !(act.l || act.r || act.u || act.d)) act.move = true; return; }
  if (tool === 'remove' && rmode !== 'tap' && e.button !== 1) { act = { t: 'brush', s: toSrc(p), p, was: null, late: e.pointerType === 'touch' }; if (sel) { act.was = mk(sel.width, sel.height); act.was.getContext('2d').drawImage(sel, 0, 0); } if (!act.late) dab(act.s, act.s); overlay.p = p; overlay(); return; }
  if (painting() && e.button !== 1) { act = { t: 'mbrush', p, s: toSrc(p), op: null, late: e.pointerType === 'touch' }; if (!act.late) stroke1(act); overlay.p = p; overlay(); return; }
  act = { t: 'pan', p, x: view.x, y: view.y, moved: false }; if (tool !== 'remove') holdT = setTimeout(() => { if (act?.t === 'pan' && !act.moved) { view.hold = true; draw(); } }, 280);
};
st.onpointermove = e => {
  const p = loc(e); if ((painting() || (tool === 'remove' && rmode !== 'tap')) && !pts.size) { overlay.p = p; overlayQ(); } if (!pts.has(e.pointerId)) return; pts.set(e.pointerId, p);
  if (g0 && pts.size === 2) { const [a, b] = [...pts.values()], m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; view.x += m[0] - g0.m[0]; view.y += m[1] - g0.m[1]; g0.m = m; layout(); zoomAt(g0.z * Math.hypot(a[0] - b[0], a[1] - b[1]) / g0.d, m); return; } if (!act) return;
  if (act.t === 'brush') { if (act.late && Math.hypot(p[0] - act.p[0], p[1] - act.p[1]) < 5) return; act.late = false; const s = toSrc(p); dab(act.s, s); act.s = s; overlay.p = p; overlayQ(); return; }
  if (act.t === 'mbrush') { if (act.late && Math.hypot(p[0] - act.p[0], p[1] - act.p[1]) < 5) return; act.late = false; if (!act.op) stroke1(act); if (Math.hypot(p[0] - act.p[0], p[1] - act.p[1]) > 1.5) { act.op.p.push(...toSrc(p).map(r4)); act.p = p; draw(); } overlay.p = p; overlayQ(); return; }
  if (act.t === 'pan') { if (Math.hypot(p[0] - act.p[0], p[1] - act.p[1]) > 6) { act.moved = true; clearTimeout(holdT); } if (act.moved && view.z && !view.hold) { view.x = act.x + p[0] - act.p[0]; view.y = act.y + p[1] - act.p[1]; draw(); } return; }
  const dx = (p[0] - act.p[0]) / box.w, dy = (p[1] - act.p[1]) / box.h; let [x, y, w, h] = act.c; const mn = .04;
  if (act.move) { x = clamp(x + dx, 0, 1 - w); y = clamp(y + dy, 0, 1 - h); } else { let x1 = x + w, y1 = y + h; if (act.l) x = clamp(x + dx, 0, x1 - mn); if (act.r) x1 = clamp(x1 + dx, x + mn, 1); if (act.u) y = clamp(y + dy, 0, y1 - mn); if (act.d) y1 = clamp(y1 + dy, y + mn, 1); w = x1 - x; h = y1 - y;
    const r = rv(); if (r) { const k = r * geoA.h / geoA.w, ay = act.u ? act.c[1] + act.c[3] : act.c[1], ax = act.l ? act.c[0] + act.c[2] : act.c[0]; if (act.l || act.r) h = w / k; else w = h * k; const mw = act.l ? ax : 1 - ax, mh = act.u ? ay : 1 - ay, q = Math.min(1, mw / w, mh / h); w *= q; h *= q; x = act.l ? ax - w : ax; y = act.u ? ay - h : ay; } } cur.adj.crop = [x, y, w, h]; overlayQ();
};
st.onpointerup = st.onpointercancel = e => {
  if (!pts.delete(e.pointerId)) return; clearTimeout(holdT); if (g0) { if (!pts.size) g0 = null; act = null; return; } const a = act; act = null; if (view.hold) { view.hold = false; draw(); return; } if (!a) return; if (a.t === 'brush' && a.late && e.type === 'pointerup') { dab(a.s, a.s); overlay.p = null; overlay(); } if (a.t === 'mbrush') { if (!a.op && e.type === 'pointerup') stroke1(a); if (e.pointerType === 'touch') overlay.p = null; overlay(); if (a.op) commit(); return; } if (a.t === 'crop') { draw(); commit(); }
  if (a.t === 'pan' && !a.moved && e.type === 'pointerup') { if (spot) { const s = toSrc(a.p); if (s[0] >= 0 && s[0] <= 1 && s[1] >= 0 && s[1] <= 1) spotAt(...s); } else if (tool === 'masks' && mmode === 'tap' && mask()) { const s = toSrc(a.p); if (s[0] >= 0 && s[0] <= 1 && s[1] >= 0 && s[1] <= 1) maskTap(...s); } else if (tool === 'remove') { const s = toSrc(a.p); if (s[0] >= 0 && s[0] <= 1 && s[1] >= 0 && s[1] <= 1) tapAt(...s); } else if (e.timeStamp - (st.last || -1e3) < 320) { st.last = -1e3; view.z ? (view.z = 0, draw()) : zoomAt(Math.max(1 / box.dpr, box.fit * 2), a.p); } else st.last = e.timeStamp; }
};
st.onpointerleave = () => { overlay.p = null; overlay(); };
st.addEventListener('wheel', e => { if (!cur?.base || tool === 'crop') return; e.preventDefault(); zoomAt(box.z * Math.exp(-e.deltaY * (e.ctrlKey ? .01 : .0018)), loc(e)); }, { passive: false });
new ResizeObserver(() => cur?.base && draw()).observe(st);

/* ---------- looks ---------- */
let picT; const lookPics = () => { clearTimeout(picT); if (tool === 'looks') picT = setTimeout(pics, 80); };
function tile(name, on, pick, del, over) { const c = mk(1, 1), b = el('button', { className: 'lk', onclick: pick }, c, name); b.setAttribute('aria-pressed', on); b.over = over; const d = el('div', {}, b); if (del) { const x = el('button', { className: 'x', textContent: '\u00d7', onclick: del }); x.setAttribute('aria-label', 'Delete ' + name); d.append(x); } return d; }
function marks() { if (!cur) return; [...$('luts').querySelectorAll('.lk')].forEach(b => b.setAttribute('aria-pressed', (b.over.lut || null) === (cur.adj.lut || null))); $('lutAmtBox').hidden = !cur.adj.lut; }
slider($('lutAmtBox'), 'LUT strength', 0, 100, 1, () => A().lutAmt, v => cur && (cur.adj.lutAmt = v), { def: 100 });
function grids() {
  const pickL = id => () => { if (!cur) return; cur.adj.lut = id; if (id && !cur.adj.lutAmt) cur.adj.lutAmt = 100; sync(); draw(); commit(); };
  $('luts').replaceChildren(tile('None', false, pickL(null), null, { lut: null }), ...[...luts.values()].sort((a, b) => !!a.builtin - !!b.builtin).map(l => tile(l.name, false, pickL(l.id), l.builtin ? null : () => { luts.delete(l.id); wipe('looks', l.id); if (cur?.adj.lut === l.id) { cur.adj.lut = null; commit(); } grids(); draw(); }, { lut: l.id, lutAmt: 100 })));
  $('presets').replaceChildren(...myPresets.map(p => tile(p.name, false, () => cur && useLook(p.adj), () => { myPresets = myPresets.filter(q => q !== p); wipe('looks', p.id); grids(); }, { ...p.adj, all: 1 }))); $('looks').replaceChildren(...LOOKS.map(([g, ls]) => el('details', { open: !touch || g === 'Film', ontoggle: lookPics }, el('summary', { textContent: g }), el('div', { className: 'grid' }, ...ls.map(([n, a]) => tile(n, false, () => cur && useLook(a), null, { ...a, all: 1 })))))); marks(); lookPics();
}
let picRun = 0; async function pics() { const run = ++picRun; if (!cur?.base) return; for (const b of document.querySelectorAll('.lk')) { if (!b.offsetWidth) continue; if (run !== picRun || !cur?.base || tool !== 'looks') return; const a = Object.assign(fresh(), b.over.all ? {} : structuredClone(cur.adj), structuredClone(b.over)); for (const k of KEEP) a[k] = cur.adj[k]; const s = small(a, 150), c = b.firstChild; c.width = s.w; c.height = s.h; c.getContext('2d').putImageData(new ImageData(s.d, s.w, s.h), 0, 0); await new Promise(r => setTimeout(r)); } }
async function install(fs) {
  let n = 0, k = 0; const bad = []; busy('Installing looks'); for (const f of fs) { try { const r = await L.readLookFile(f, BASE); bad.push(...r.bad); for (const o of r.out) { const id = 'u' + Date.now() + '-' + nextId++; if (o.kind === 'lut') { const l = { id, kind: 'lut', name: o.name, n: o.n, data: o.data, min: o.min, max: o.max }; luts.set(id, l); store('looks', l); n++; if (fs.length === 1 && r.out.length === 1 && cur) { cur.adj.lut = id; commit(); } } else { const p = { id, kind: 'preset', name: o.name, adj: o.adj }; myPresets.unshift(p); store('looks', p); k++; } } } catch (e) { bad.push(f.name + ': ' + e.message); } } busy(); grids(); if (cur?.base) { sync(); draw(); }
  toast([n && `Installed ${n} LUT${n > 1 ? 's' : ''}.`, k && `Installed ${k} preset${k > 1 ? 's' : ''}.`, bad.length && `Could not use ${bad.slice(0, 3).join('; ')}${bad.length > 3 ? ` and ${bad.length - 3} more` : ''}.`].filter(Boolean).join(' '), bad.length ? 10000 : 5000);
}
$('lutAdd').onclick = () => $('lutFile').click(); $('lutFile').onchange = async e => { const f = [...e.target.files]; e.target.value = ''; if (f.length) await install(f); };
$('psave').onclick = () => { if (!cur) return; const a = structuredClone(cur.adj); for (const k of KEEP) delete a[k]; delete a.auto; const p = { id: 'u' + Date.now(), kind: 'preset', name: $('pname').value.trim() || 'My preset ' + (myPresets.length + 1), adj: a }; myPresets.unshift(p); store('looks', p); $('pname').value = ''; grids(); toast('Preset saved.'); };
$('lutExport').onclick = () => { if (!cur) return; eng.setCurve(curveBytes(cur.adj.curve)); const n = cur.name.replace(/\.[^.]+$/, '') + ' look', t = L.writeCube(eng.bake(cur.adj, lutOf(cur.adj)), n); give(n + '.cube', new Blob([t])); };

/* ---------- export ---------- */
const inClaude = !!self.claude?.use, OK = /\.(png|jpe?g|webp|gif|tiff?|pdf|psd|zip)$/i; // file kinds Claude lets a page save directly

const FM = { // name, extension, note
  jpeg: ['JPEG, opens anywhere', 'jpg', 'JPEG drops detail you are unlikely to notice above quality 80.'], webp: ['WebP, smaller than JPEG', 'webp', 'WebP is about a quarter smaller than JPEG at the same look. Older programs may not open it.'], avif: ['AVIF, very small', 'avif', 'AVIF files are very small, but slow to make.'], jxl: ['JPEG XL, very small', 'jxl', 'JPEG XL keeps fine detail well. Many programs cannot open it yet.'], pdf: ['PDF, one page', 'pdf', 'Puts the photo on a single page for printing or sending as a document.'], gif: ['GIF, 256 colors', 'gif', 'GIF holds only 256 colors, so photos look grainier and files are larger than JPEG.'],
  tiff: ['TIFF, no compression', 'tif', 'TIFF stores every pixel with no compression at all. Files are large and suit print or more editing.'], png: ['PNG, lossless', 'png', 'PNG keeps every pixel exactly and still packs the file.'], psd: ['PSD, for Photoshop', 'psd', 'Opens in Photoshop with the photo on its own layer. Your slider edits are baked in.'], bmp: ['BMP, no compression', 'bmp', 'A plain Windows picture with no compression.'], webpl: ['WebP, lossless', 'webp', 'Keeps every pixel exactly, usually smaller than PNG.'], jxll: ['JPEG XL, lossless', 'jxl', 'Keeps every pixel exactly. Many programs cannot open it yet.'], tga: ['TGA, no compression', 'tga', 'Used by games and 3D programs.'], qoi: ['QOI, lossless', 'qoi', 'Keeps every pixel exactly and is quick to open in programs that know it.'] };
const LIST = { small: ['jpeg', 'webp', 'avif', 'jxl', 'pdf', 'gif'], full: ['tiff', 'png', 'psd', 'bmp', 'webpl', 'jxll', 'tga', 'qoi'] }, LOSSY = ['jpeg', 'webp', 'avif', 'jxl', 'pdf'];
const SIZES = [['orig', 'Original size'], ['pct', 'Percentage'], ['custom', 'Custom size'], ['1080x1080', 'Square post, 1080 \u00d7 1080'], ['1080x1350', 'Portrait post, 1080 \u00d7 1350'], ['1080x1920', 'Story, 1080 \u00d7 1920'], ['1920x1080', 'Full HD, 1920 \u00d7 1080'], ['3840x2160', '4K, 3840 \u00d7 2160'], ['1800x1200', '6 \u00d7 4 inch print, 1800 \u00d7 1200'], ['413x531', 'ID photo 35 \u00d7 45 mm, 413 \u00d7 531']];
const ex = { mode: 'small', fmt: { small: 'jpeg', full: 'tiff' }, q: { jpeg: 82, webp: 80, avif: 60, jxl: 78, pdf: 88 }, scale: 100, space: 'srgb', bits: 0, size: 'orig', w: 0, h: 0, lock: true, how: 'fill' }; const fmt = () => ex.fmt[ex.mode], lossy = () => ex.mode === 'small' && LOSSY.includes(fmt()), spaceOf = f => ex.space !== 'srgb' && CARRY[ex.space].includes(f) ? ex.space : 'srgb';
try { const o = JSON.parse(localStorage.getItem('darkroom-export') || '{}'); for (const k in o) if (k in ex && typeof o[k] === typeof ex[k]) ex[k] = k === 'q' || k === 'fmt' ? { ...ex[k], ...o[k] } : o[k]; if (!LIST[ex.mode]) ex.mode = 'small'; for (const m in LIST) if (!LIST[m].includes(ex.fmt[m])) ex.fmt[m] = LIST[m][0]; if (!SIZES.some(s => s[0] === ex.size)) ex.size = 'orig'; if (!SPACE[ex.space]) ex.space = 'srgb'; } catch {}
const keepEx = () => { try { localStorage.setItem('darkroom-export', JSON.stringify(ex)); } catch {} };
$('sizeSel').replaceChildren(...SIZES.map(([value, textContent]) => el('option', { value, textContent })));
const qs = slider($('qBox'), 'Quality', 10, 100, 1, () => ex.q[fmt()] ?? 100, v => ex.q[fmt()] = v, { zero: 10, live: () => {}, done: () => estimate(), def: 82 }), ss = slider($('szBox'), 'Percent of the photo', 10, 200, 1, () => ex.scale, v => ex.scale = v, { zero: 100, live: () => dims(), done: () => estimate(), def: 100 });
const fixed = () => !['orig', 'pct'].includes(ex.size), locked = () => ex.size === 'custom' && ex.lock, zipped = f => inClaude && !OK.test('.' + FM[f][1]);
function relock() { if (cur?.base && locked()) { const g = geom(cur.adj); if (!ex.w) ex.w = g.w; ex.h = Math.max(1, Math.round(ex.w * g.h / g.w)); } }
function exUi() {
  relock(); [...$('emode').children].forEach(b => b.setAttribute('aria-checked', b.dataset.m === ex.mode)); $('fmt').replaceChildren(...LIST[ex.mode].map(k => el('option', { value: k, textContent: FM[k][0] }))); $('fmt').value = fmt(); $('qBox').hidden = !lossy() || +$('lim').value > 0; $('limBox').hidden = !lossy(); $('exBox').hidden = !F.HOLDS.includes(fmt()); $('bitBox').hidden = $('bitNote').hidden = !DEEP.includes(fmt()) || !eng.half; $('bits').value = depth(fmt()); $('bitNote').textContent = depth(fmt()) === 8 ? cur?.base?.deep ? 'This is a camera RAW photo, so 16-bit would keep more of its color steps.' : '8-bit suits most photos.' : (cur?.base?.deep ? 'Keeps the fine color steps of your RAW photo for more editing or printing.' : 'This photo has 8 bits itself. 16-bit keeps your edits smoother, but adds no detail.') + ' The file is at least twice as large.';
  $('fmtNote').textContent = FM[fmt()][2] + (zipped(fmt()) ? ' It is saved inside a zip.' : '') + (ex.mode === 'small' ? '' : ' Saving a JPEG this way stops further loss, but cannot bring back detail the JPEG already dropped.');
  const can = k => k === 'srgb' || CARRY[k].includes(fmt()), sp = spaceOf(fmt()); for (const o of $('space').options) o.disabled = !can(o.value); $('space').value = sp;
  $('spaceNote').textContent = (cur?.orig ? `This photo came in as ${cur.orig.space}. ` : '') + (sp === 'srgb' ? can('adobe') ? 'sRGB looks right everywhere.' : `${FM[fmt()][0].split(',')[0]} files are saved in ${can('p3') ? 'sRGB or Display P3' : 'sRGB'}.` : (cur?.base && !cur.base.wide ? 'It has no colors beyond sRGB, so this will not make it more colorful. ' : '') + (sp === 'adobe' ? 'Choose Adobe RGB when a print shop asks for it. Apps that ignore color profiles show it too dull.' : 'Shows richer color on newer phones and Apple screens.'));
  $('sizeSel').value = ex.size; $('szBox').hidden = ex.size !== 'pct'; $('whBox').hidden = $('lockBox').hidden = ex.size !== 'custom'; $('howBox').hidden = !fixed() || locked(); $('lock').checked = ex.lock; $('how').value = ex.how; for (const k of ['w', 'h']) if (document.activeElement !== $('o' + k)) $('o' + k).value = ex[k] || ''; qs.upd(); ss.upd();
}
for (const b of $('emode').children) b.onclick = () => { ex.mode = b.dataset.m; exUi(); estimate(); }; $('fmt').onchange = () => { ex.fmt[ex.mode] = $('fmt').value; exUi(); estimate(); }; $('lim').onchange = () => { exUi(); estimate(); }; $('exif').onchange = () => estimate();
$('sizeSel').onchange = () => { ex.size = $('sizeSel').value; if (fixed() && ex.size !== 'custom') { [ex.w, ex.h] = ex.size.split('x').map(Number); ex.how = 'fill'; } else if (ex.size === 'custom' && cur?.base && !(ex.w && ex.h)) { const g = geom(cur.adj); ex.w = g.w; ex.h = g.h; } exUi(); estimate(); };
for (const k of ['w', 'h']) { $('o' + k).oninput = () => { const v = Math.round(+$('o' + k).value); if (!(v > 0)) return; ex[k] = Math.min(v, 20000); if (ex.lock && cur?.base) { const g = geom(cur.adj); if (k === 'w') $('oh').value = ex.h = Math.max(1, Math.round(ex.w * g.h / g.w)); else $('ow').value = ex.w = Math.max(1, Math.round(ex.h * g.w / g.h)); } dims(); overlay(); }; $('o' + k).onchange = () => { $('o' + k).value = ex[k] || ''; estimate(); }; }
$('bits').onchange = () => { ex.bits = +$('bits').value; estimate(); };
$('space').onchange = () => { ex.space = $('space').value; estimate(); };
$('lock').onchange = () => { ex.lock = $('lock').checked; exUi(); estimate(); }; $('how').onchange = () => { ex.how = $('how').value; estimate(); };
// The part of the finished photo that a fixed shape keeps, as x, y, width, height from 0 to 1
function keepBox(g) { if (!fixed() || locked() || ex.how !== 'fill' || !ex.w || !ex.h) return null; const k = (ex.w / ex.h) / (g.w / g.h); return k < 1 ? [(1 - k) / 2, 0, k, 1] : [0, (1 - 1 / k) / 2, 1, 1 / k]; }
// w,h: rendered size; W,H: size of the saved file, larger only when a border is added
function outSize(p) {
  let g = geom(p.adj); const cap = (w, h) => Math.min(1, eng.maxTex / Math.max(w, h), Math.sqrt(MAX.px * 1.5 / (w * h))), at = (w, h) => { const k = cap(w, h); return [Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))]; }, done = (w, h, W = w, H = h, cut = false) => ({ w, h, W, H, g, cut });
  if (!fixed() || !ex.w || !ex.h) { const k = ex.size === 'pct' ? ex.scale / 100 : 1, want = [g.w * k, g.h * k]; return done(...at(...want), undefined, undefined, cap(...want) < 1); }
  if (locked()) { const k = Math.max(ex.w, ex.h) / Math.max(g.w, g.h); return done(...at(g.w * k, g.h * k), undefined, undefined, cap(g.w * k, g.h * k) < 1); }
  const [W, H] = at(ex.w, ex.h), c = cap(ex.w, ex.h) < 1, b = keepBox(g); if (b) { const [x, y, w, h] = p.adj.crop; g = geom({ ...p.adj, crop: [x + b[0] * w, y + b[1] * h, b[2] * w, b[3] * h] }); return done(W, H, W, H, c); }
  if (ex.how === 'pad') { const k = Math.min(W / g.w, H / g.h); return done(Math.min(W, Math.max(1, Math.round(g.w * k))), Math.min(H, Math.max(1, Math.round(g.h * k))), W, H, c); } return done(W, H, W, H, c);
}
function dims() { if (!cur?.base) return; const o = outSize(cur); $('save').disabled = true; ready = null; clearTimeout(estT); ++estN; $('est').replaceChildren(el('b', { textContent: `${o.W} \u00d7 ${o.H}` }), 'The file size appears when you finish changing this'); }
const DEEP = ['tiff', 'png'], depth = f => DEEP.includes(f) && eng.half ? ex.bits || (cur?.base?.deep ? 16 : 8) : 8;
async function camera(p) { const f = await F.details(p.blob); return f?.tags || f?.block ? f : { tags: F.known(p.orig?.camera) }; }
async function make(p) {
  depthOk(p);   const { w, h, W, H, g, cut } = outSize(p); eng.setCurve(curveBytes(p.adj.curve)); const deep = depth(fmt()) === 16; let { d, alpha } = eng.picture(p.adj, { w, h, matrix: g.m, full: [g.w, g.h], lut: lutOf(p.adj), masks: masksOf(p.adj), out: spaceOf(fmt()), deep });
  if (W !== w || H !== h) { const N = d.length / w / h, put = (s, n, v) => { const o = new s.constructor(W * H * n).fill(v), x = W - w >> 1, y = H - h >> 1; for (let j = 0; j < h; j++) o.set(s.subarray(j * w * n, (j + 1) * w * n), ((y + j) * W + x) * n); return o; }; d = put(d, N, 65535); if (alpha) alpha = put(alpha, 1, 65535); } // Uint8ClampedArray turns 65535 into 255
  const f = fmt(), space = spaceOf(f), found = $('exif').checked && F.HOLDS.includes(f) ? await camera(p).catch(() => null) : null, exif = found && f !== 'tiff' ? F.block(found, { space, w: W, h: H }) : null, lim = lossy() && +$('lim').value > 0 ? $('lim').value * 1e6 : 0;
  const r = await F.encode({ space: CARRY.adobe.includes(f) || space !== 'srgb' ? space : null, data: d, alpha, w: W, h: H, fmt: f, q: ex.q[f] ?? 100, fixed: fixed(), maxBytes: lim && Math.max(5e3, lim - (exif ? exif.length + 200 : 0)), exif, tags: f === 'tiff' ? found?.tags : null }), b = r.bytes; return { bytes: b, w: r.w, h: r.h, q: r.q, cut, name: p.name.replace(/\.[^.]+$/, '') + '-edited.' + FM[f][1] };
}
let estT, estN = 0, ready = null; function estimate() { ready = null; clearTimeout(estT); if (tool !== 'export' || !cur?.base) return; exUi(); keepEx(); overlay(); $('save').disabled = true; $('est').textContent = 'Working out the file size'; estT = setTimeout(async () => { const n = ++estN, p = cur; try { const r = await make(p); if (n !== estN || p !== cur || ready) return; ready = r; const o = p.blob.size, s = r.bytes.length, c = Math.round((s / o - 1) * 100); $('est').replaceChildren(el('b', { textContent: mb(s) }), `${r.w} \u00d7 ${r.h}${$('lim').value > 0 && lossy() ? `, quality ${r.q}` : ''}.${r.cut ? ' That is the largest this device can make.' : ''} The original is ${mb(o)}${c ? `, so this is ${Math.abs(c) >= 1000 ? Math.round(s / o) + ' times the size' : Math.abs(c) + '% ' + (c < 0 ? 'smaller' : 'larger')}` : ''}.`); $('save').disabled = false; } catch (e) { if (n === estN) $('est').textContent = e.message; } }, 250); }
let dl = null; const dlP = inClaude ? self.claude.use('downloads').then(d => dl = d).catch(() => null) : Promise.resolve();
async function give(name, blob) {
  if (inClaude) { if (!dl) await Promise.race([dlP, new Promise(r => setTimeout(r, 4000))]); if (!dl) return toast('Saving is not available in this view. Open the page in your browser while signed in to Claude.', 9000); if (!OK.test(name)) { blob = new Blob([zipSync({ [name]: [new Uint8Array(await blob.arrayBuffer()), { level: 6 }] })]); name = name.replace(/\.[^.]+$/, '') + '.zip'; }
    try { await dl.save({ filename: name, data: blob }); toast('Saved ' + name); } catch (e) { const c = e?.code; if (c === 'declined') return; toast({ host_unavailable: 'This version of the Claude app cannot save files. Open this page in your phone\'s browser or on a computer to save.', too_large: 'This file is too large to save here. Choose a smaller size or Compressed.', rate_limited: 'A save is already waiting for your answer.' }[c] || 'The file could not be saved. Try again, or open the page in a browser.', 10000); } return; }
  const u = URL.createObjectURL(blob); el('a', { href: u, download: name }).click(); setTimeout(() => URL.revokeObjectURL(u), 3e4); toast('Saved ' + name);
}
$('save').onclick = () => { if (ready) give(ready.name, new Blob([ready.bytes])); };
$('saveAll').onclick = async () => { if (!$('busy').hidden) return; const back = cur, files = {}, bad = []; ++estN; for (let i = 0; i < photos.length; i++) { const p = photos[i]; try { if (p !== cur || !p.base) await show(p); if (cur !== p) { bad.push(p.name); continue; } busy(`Saving ${i + 1} of ${photos.length}`, i / photos.length); const r = await make(p); let n = r.name, k = 2; while (files[n]) n = r.name.replace(/(\.\w+)$/, `-${k++}$1`); files[n] = [r.bytes, { level: 0 }]; } catch (e) { bad.push(p.name); } } busy(); if (Object.keys(files).length) await give('photos-edited.zip', new Blob([zipSync(files)])); if (bad.length) toast('Could not include ' + bad.join(', '), 9000); if (photos.includes(back) && back !== cur) show(back); };
$('exif').checked = false; exUi();

/* ---------- about ---------- */
$('aboutGo').onclick = () => {
  const a = (t, href) => el('a', { href, target: '_blank', rel: 'noopener', textContent: t }); $('owner').textContent = OWNER + '.';
  if (!$('parts').children.length) for (const [t, rows] of PARTS) $('parts').append(el('h3', { textContent: t }), el('ul', {}, ...rows.map(([n, by, lic, url, more, src]) => el('li', {}, el('div', {}, url ? a(n, url) : n), el('span', {}, `${n === 'Auto enhance' ? OWNER : '\u00a9 ' + by}. ${lic}.${more ? ' ' + more : ''}`, ...(src ? [' ', a('Source', src)] : []))))));
  $('about').showModal(); $('about').scrollTop = 0;
};
$('aboutX').onclick = () => $('about').close(); $('about').onclick = e => { if (e.target === $('about')) $('about').close(); };
$('fullText').onclick = async () => { const f = $('full'); if (!f.textContent) try { f.textContent = await (await fetch(new URL('../LICENSES.txt', import.meta.url))).text(); } catch { f.textContent = 'The texts could not be loaded. Check your connection and try again.'; } f.hidden = !f.hidden; $('fullText').textContent = f.hidden ? 'Show full license texts' : 'Hide full license texts'; if (!f.hidden) f.scrollIntoView(); };

/* ---------- opening files, keys, start ---------- */
$('file').accept = F.ACCEPT; if (/Android/i.test(navigator.userAgent)) $('file').removeAttribute('accept'); // Android hides RAW and HEIC files behind a filter
$('open').onclick = () => $('file').click(); $('file').onchange = e => { const f = [...e.target.files]; e.target.value = ''; openFiles(f); };
let dc = 0; addEventListener('dragenter', e => { e.preventDefault(); dc++; $('drop').hidden = false; }); addEventListener('dragleave', () => { if (--dc <= 0) { dc = 0; $('drop').hidden = true; } }); addEventListener('dragover', e => e.preventDefault()); addEventListener('drop', e => { e.preventDefault(); dc = 0; $('drop').hidden = true; if (e.dataTransfer.files.length) openFiles(e.dataTransfer.files); });
addEventListener('paste', e => { const f = [...(e.clipboardData?.files || [])]; if (f.length) openFiles(f); });
addEventListener('keydown', e => { if (document.querySelector('dialog[open]')) return; if (/^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName) && e.target.type !== 'range') return; const k = e.key.toLowerCase(); if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); step(e.shiftKey ? 1 : -1); } else if ((e.ctrlKey || e.metaKey) && k === 'y') { e.preventDefault(); step(1); } else if (e.ctrlKey || e.metaKey || e.altKey) return; else if (k === 'y') $('cmp').click(); else if (k === '\\' && !e.repeat) { view.hold = !view.hold; draw(); } else if (k === 'a') $('auto').click(); else if (k === 'r') setTool('crop'); else if (k === 'e') setTool('edit'); else if (k === 'm') setTool('masks'); else if (k === 'o' && tool === 'masks') $('mkShow').click(); else if (k === 's') setTool('ai'); else if (k === '[') { brush = clamp(brush - 6, 8, 160); bs.upd(); overlay(); } else if (k === ']') { brush = clamp(brush + 6, 8, 160); bs.upd(); overlay(); } });
$('view').addEventListener('webglcontextlost', e => e.preventDefault()); $('view').addEventListener('webglcontextrestored', () => { eng.init(); if (cur?.base) { source(cur.base); draw(); } });
if (inClaude) self.claude.use('desktop').then(async d => { if (d?.fs) { const c = mk(256, 256), x = c.getContext('2d'); x.fillStyle = '#262626'; x.beginPath(); x.roundRect(8, 8, 240, 240, 52); x.fill(); x.globalCompositeOperation = 'lighter'; [['#d9402f', 128, 98], ['#2f9c4a', 98, 150], ['#3a66d8', 158, 150]].forEach(([f, u, v]) => { x.fillStyle = f; x.beginPath(); x.arc(u, v, 56, 0, 7); x.fill(); }); d.app.dock.setIcon(c.toDataURL('image/png')).catch(() => {}); return; } if (!d?.install) return; if (await d.install.state() === 'available') { $('install').hidden = false; $('install').onclick = async () => { try { await d.install.request(); } catch {} }; } }).catch(() => {});
setTool('edit'); hbtn();
const begun = (async () => {
  const lk = await tx('looks', 'readonly', s => s.getAll()); for (const l of Array.isArray(lk) ? lk : []) l.kind === 'lut' ? luts.set(l.id, l) : myPresets.unshift(l); grids();
  const ps = await tx('photos', 'readonly', s => s.getAll()); if (photos.length) return; if (Array.isArray(ps) && ps.length) { ps.sort((a, b) => a.order - b.order).forEach(p => add(p.blob, p.name, p)); await show(photos[0]); return; }
  try { const b = await (await fetch(new URL('../sample.jpg', import.meta.url))).blob(); if (!photos.length) await show(add(b, 'Glacier hikers.jpg', { sample: { title: 'moments for oneself IV', by: 'Procsilas Moscas', url: 'https://www.flickr.com/photos/procsilas/15128786', lic: 'https://creativecommons.org/licenses/by/2.0/' } })); } catch { $('fname').textContent = 'Open a photo to start'; }
})();
/* ---------- sync ---------- */
const cloud = { ids: async st => await tx(st, 'readonly', s => s.getAllKeys()) || [], get: (st, id) => tx(st, 'readonly', s => s.get(id)), waiting: (st, id) => st === 'photos' && [...saveT.keys()].some(p => p.id === id),
  async put(st, r) {
    if (st === 'looks') { if (!await tx(st, 'readwrite', s => s.put(r))) throw new Error('This device is out of storage.'); if (r.kind === 'lut') luts.set(r.id, r); else { myPresets = myPresets.filter(p => p.id !== r.id); myPresets.unshift(r); } grids(); if (cur?.adj.lut === r.id) draw(); return true; }
    const i = photos.findIndex(p => p.id === r.id), old = photos[i]; if (old && (old === cur && (!$('busy').hidden || matchMedia('(pointer:fine)').matches && $('panel').matches(':active')) || saveT.has(old))) return false;
    if (!await tx(st, 'readwrite', s => s.put(r))) throw new Error('This device is out of storage.'); const p = add(r.blob, r.name, r); if (old) { photos.pop(); photos[i] = p; } photos.sort((a, b) => a.order - b.order);
    if (old === cur && old) { toast('Updated with the edits from your other device.'); await show(p); } else if (!cur || cur.sample) { if (cur && $('busy').hidden) { photos.splice(photos.indexOf(cur), 1); cur = null; } if (!cur) await show(p); else strip(); } else strip(); return true; },
  async del(st, id) {
    if (st === 'looks') { await tx(st, 'readwrite', s => s.delete(id)); luts.delete(id); myPresets = myPresets.filter(p => p.id !== id); if (cur?.adj.lut === id) { cur.adj.lut = null; commit(); } grids(); draw(); return true; }
    const p = photos.find(p => p.id === id); if (p && (saveT.has(p) || p === cur && !$('busy').hidden)) return false; await tx(st, 'readwrite', s => s.delete(id)); if (p) { const i = photos.indexOf(p); photos.splice(i, 1); away(p, i); } return true; },
  // Both devices changed the same photo: this device's version becomes a copy
  async split(id) { const p = photos.find(p => p.id === id), r = await tx('photos', 'readonly', s => s.get(id)); if (!p || !r || saveT.has(p)) return false; p.id = r.id = Date.now() + '-' + nextId++ + 'c'; p.name = r.name = p.name.replace(/(\.[^.]*)?$/, ' (this device\'s edits)$1'.replace('this device', touch ? 'phone' : 'computer')); r.order = p.order += .5; if (!await store('photos', r)) return false; await tx('photos', 'readwrite', s => s.delete(id)); if (p === cur) $('fname').textContent = p.name; toast('This photo was edited on both devices, so both versions were kept.', 9000); return true; } };
const drv = (p, what = 'connect') => { location.href = `./drive.html?with=${p}&do=${what}`; }, HOUR = { google: 'about an hour', dropbox: 'about four hours', onedrive: 'a day' };
function cloudUi(s = C.status) {
  const i = C.info(), on = !!i?.on, p = i?.p, out = on && s.kind !== 'working' && !C.signedIn(), at = C.where(), ago = i?.last ? 'Last synced ' + new Date(i.last).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) + '.' : '';
  $('cloud').dataset.s = !on ? 'off' : out ? 'signin' : s.kind; $('cloudOff').hidden = on; $('cloudOn').hidden = !on; $('cloudT').textContent = on ? 'Sync with ' + at : 'Sync your devices'; if (!on) return; $('nasBox').hidden = true;
  $('cloudWho').textContent = i.email ? `Connected as ${i.email}.` : 'Connected.'; const f = $('cloudDir').firstElementChild; $('cloudDir').hidden = !i.link && !i.inside; f.textContent = i.link ? 'Open the synced folder' : ''; if (i.link) f.href = i.link; $('cloudIn').textContent = i.inside ? ` Saved in ${i.inside}.` : i.link ? '.' : '';
  $('cloudAgain').hidden = !out; $('cloudAgain').textContent = p === 'folder' ? 'Allow access and sync' : 'Sign in and sync'; $('cloudNow').hidden = out; $('cloudNow').disabled = s.kind === 'working'; $('cloudPick').hidden = $('cloudOpen').hidden = p !== 'google';
  $('cloudSt').textContent = out ? (p === 'folder' ? 'The browser needs your permission to open the folder again. ' : `${at} asks you to sign in again after ${HOUR[p]}. `) + 'Your changes are saved here until then. ' + ago : { working: s.n ? `Syncing ${s.i + 1} of ${s.n}. Keep the app open.` : 'Checking for changes.', offline: 'You are offline. Changes will sync when you are back online.', mobile: 'Waiting for Wi-Fi. Tap Sync now to use mobile data.', full: `There is no space left in ${at}. Free some, then tap Sync now.`, setup: 'The Google Drive API is not switched on in the Google Cloud project yet.', nas: 'Your NAS cannot be reached right now. It will try again.', password: 'Your NAS no longer accepts the name and password. Turn sync off and connect again.', gone: 'The folder cannot be opened. Check that the NAS or drive is connected. It will try again.', drive: 'Sync stopped. ' + (s.text || at + ' did not answer.') + ' It will try again.', partly: `Waiting to sync ${s.left} more item${s.left > 1 ? 's' : ''}. It will try again by itself.`, missing: 'Some files have not arrived yet. It will try again.' }[s.kind] || 'Everything is synced. ' + ago;
}
if (C.available()) {
  const err = m => { $('nasErr').textContent = m; $('nasErr').hidden = !m; }, tryIt = async f => { err(''); $('nasGo').disabled = true; try { await f(); $('nasPass').value = ''; } catch (e) { if (e.name !== 'AbortError') err(e.message); } $('nasGo').disabled = false; cloudUi(); }, has = C.offered();
  $('cloud').hidden = false; $('cloud').onclick = () => { cloudUi(); $('cloudBox').showModal(); }; $('cloudX').onclick = () => $('cloudBox').close(); $('goneX').onclick = () => $('goneBox').close(); $('cloudBox').onclick = e => { if (e.target === $('cloudBox')) $('cloudBox').close(); };
  for (const x of document.querySelectorAll('#cloudPicks button')) { const p = x.dataset.p; x.hidden = !has[p]; x.onclick = () => p === 'nas' ? ($('nasBox').hidden = !$('nasBox').hidden) : drv(p); }
  $('nasFolder').hidden = !has.folder; $('nasPick').onclick = () => tryIt(C.pickFolder); $('nasForm').onsubmit = e => { e.preventDefault(); tryIt(() => C.useNas($('nasUrl').value, $('nasUser').value, $('nasPass').value)); };
  $('cloudAgain').onclick = () => C.info().p === 'folder' ? C.allowFolder() : drv(C.info().p); $('cloudPick').onclick = () => drv('google', 'folder'); $('cloudOpen').onclick = () => drv('google', 'open'); $('cloudNow').onclick = () => C.go(true); $('cloudStop').onclick = async () => { await C.off(); cloudUi(); };
}
self.__dark = { get cur() { return cur; }, eng, get people() { return people; }, get sel() { return sel; }, get ready() { return ready; }, openFiles, draw };
begun.finally(() => { if (C.available()) { C.start(cloud, cloudUi); cloudUi(); } });
