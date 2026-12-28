// Finds people, selects what you tap, and asks the worker to fill the gap.
import { weights } from './weights.js';
const V = new URL('../vendor/mp/', import.meta.url).href; let mp, det, seg, worker, id = 0; const wait = new Map(); let onProg = () => {};
async function lib() {
  if (mp) return mp; const m = await import('../vendor/mp/vision_bundle.mjs');
  mp = { m, set: { wasmLoaderPath: V + 'vision_wasm_internal.js', wasmBinaryPath: V + 'vision_wasm_internal.wasm' } }; return mp;
}
const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const cut = (src, x, y, w, h, max) => { const k = Math.min(1, max / Math.max(w, h)), c = canvas(Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))), g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingQuality = 'high'; g.drawImage(src, x, y, w, h, 0, 0, c.width, c.height); return c; };
export async function findPeople(src) {
  const { m, set } = await lib(); det ||= await m.ObjectDetector.createFromOptions(set, { baseOptions: { modelAssetBuffer: await weights('efficientdet_lite0', 1), delegate: 'CPU' }, scoreThreshold: .3, categoryAllowlist: ['person'], maxResults: 25, runningMode: 'IMAGE' });
  const W = src.width, H = src.height, boxes = [], run = (x, y, w, h, bias) => { const c = cut(src, x, y, w, h, 640), k = w / c.width; for (const d of det.detect(c).detections) { const b = d.boundingBox, r = { x: x + b.originX * k, y: y + b.originY * k, w: b.width * k, h: b.height * k, s: d.categories[0].score + bias }; const e = 6 * k, cutOff = (x > 0 && b.originX * k < e) || (y > 0 && b.originY * k < e) || (x + w < W - 1 && (b.originX + b.width) * k > w - e) || (y + h < H - 1 && (b.originY + b.height) * k > h - e); if (!cutOff || bias > .05) boxes.push(r); } };
  run(0, 0, W, H, .1); const tw = W * .6, th = H * .6; for (const x of [0, W - tw]) for (const y of [0, H - th]) { await new Promise(r => setTimeout(r)); run(x, y, tw, th, 0); }
  boxes.sort((a, b) => b.s - a.s); const keep = [];
  for (const b of boxes) if (!keep.some(k => { const ix = Math.max(0, Math.min(k.x + k.w, b.x + b.w) - Math.max(k.x, b.x)), iy = Math.max(0, Math.min(k.y + k.h, b.y + b.h) - Math.max(k.y, b.y)), i = ix * iy; return i / (k.w * k.h + b.w * b.h - i) > .4 || i / Math.min(k.w * k.h, b.w * b.h) > .75; })) keep.push(b);
  return keep;
}
// Selects the thing at (px,py). With a box, looks only around that box.
export async function pick(src, px, py, box) {
  const { m, set } = await lib(); seg ||= await m.InteractiveSegmenter.createFromOptions(set, { baseOptions: { modelAssetBuffer: await weights('magic_touch', 1), delegate: 'CPU' }, outputCategoryMask: false, outputConfidenceMasks: true });
  const W = src.width, H = src.height; let x = 0, y = 0, w = W, h = H;
  if (box) { const s = Math.max(box.w, box.h) * 1.5; w = Math.min(W, s); h = Math.min(H, s); x = Math.max(0, Math.min(W - w, box.x + box.w / 2 - w / 2)); y = Math.max(0, Math.min(H - h, box.y + box.h / 2 - h / 2)); }
  const c = cut(src, x, y, w, h, 768); let out = null;
  const at = (kx, ky) => seg.segment(c, { keypoint: { x: (kx - x) / w, y: (ky - y) / h } }, r => { const q = r.confidenceMasks, f = q[q.length - 1], d = f.getAsFloat32Array(); if (!out) out = { d: new Float32Array(d), w: f.width, h: f.height }; else for (let i = 0; i < d.length; i++) if (d[i] > out.d[i]) out.d[i] = d[i]; });
  at(px, py); if (box) { at(box.x + box.w / 2, box.y + box.h * .62); at(box.x + box.w / 2, box.y + box.h * .14); }
  const k = canvas(out.w, out.h), id = new ImageData(out.w, out.h), inB = (i, j) => { if (!box) return true; const X = x + (i + .5) / out.w * w, Y = y + (j + .5) / out.h * h, e = Math.max(box.w, box.h) * .05; return X > box.x - e && X < box.x + box.w + e && Y > box.y - e && Y < box.y + box.h + e; }; let n = 0;
  for (let j = 0; j < out.h; j++) for (let i = 0; i < out.w; i++) { const p = j * out.w + i, v = inB(i, j) ? out.d[p] : 0; if (v > .5) n++; id.data[p * 4 + 3] = Math.max(0, Math.min(255, (v - .3) / .3 * 255)); }
  k.getContext('2d').putImageData(id, 0, 0); return { canvas: k, x, y, w, h, area: n / (out.w * out.h) };
}
// The shadow a person throws: a darker patch of ground that touches their feet
export function shadow(src, b, m) {
  const W = src.width, H = src.height, x = Math.max(0, b.x - b.w * 1.6 - b.h * .25), y = b.y + b.h * .8, w = Math.min(W, b.x + b.w * 2.6 + b.h * .25) - x, h = Math.min(H, b.y + b.h * 1.6) - y; if (w < 12 || h < 12) return null;
  const c = cut(src, x, y, w, h, 200), n = c.width, q = c.height, d = c.getContext('2d').getImageData(0, 0, n, q).data, k = canvas(n, q), g = k.getContext('2d'), s = n / w; g.drawImage(m.canvas, (m.x - x) * s, (m.y - y) * s, m.w * s, m.h * s); const a = g.getImageData(0, 0, n, q).data, l = new Float32Array(n * q), ref = [];
  for (let i = 0; i < n * q; i++) { l[i] = d[i * 4] * .3 + d[i * 4 + 1] * .59 + d[i * 4 + 2] * .11; if (a[i * 4 + 3] < 20) ref.push(l[i]); } if (ref.length < 100) return null; ref.sort((p, r) => p - r); const lim = ref[ref.length * .6 | 0] * .74, on = new Uint8Array(n * q), st = [];
  for (let i = 0; i < n * q; i++) if (a[i * 4 + 3] > 120 && (i / n | 0) / q > .1) { on[i] = 2; st.push(i); } let cnt = 0, edge = 0;
  while (st.length) { const i = st.pop(), X = i % n, Y = i / n | 0; for (let v = -2; v <= 2; v++) for (let u = -2; u <= 2; u++) { const A = X + u, B = Y + v, j = B * n + A; if (A < 0 || B < 0 || A >= n || B >= q || on[j] || l[j] > lim) continue; on[j] = 1; cnt++; if (A < 2 || A > n - 3 || B > q - 3 || B < 1) edge++; st.push(j); } }
  if (cnt < 25 || cnt > n * q * .4 || edge > (n + q) * .12) return null; const o = new ImageData(n, q); for (let i = 0; i < n * q; i++) o.data[i * 4 + 3] = on[i] === 1 ? 255 : 0; g.clearRect(0, 0, n, q); g.putImageData(o, 0, 0); const f = canvas(n, q), e = f.getContext('2d'); e.lineJoin = 'round'; for (let t = 0; t < 8; t++) e.drawImage(k, Math.cos(t * .785) * 3, Math.sin(t * .785) * 3); e.drawImage(k, 0, 0); return { canvas: f, x, y, w, h };
}
// Thin things they hold (poles, straps, leashes): narrow, high-contrast lines joined to the outline
export function held(src, b, m) {
  const W = src.width, H = src.height, x = Math.max(0, b.x - b.w * .35), y = Math.max(0, b.y + b.h * .15), w = Math.min(W, b.x + b.w * 1.35) - x, h = Math.min(H, b.y + b.h * 1.06) - y; if (w < 20 || h < 20) return null;
  const c = cut(src, x, y, w, h, 320), n = c.width, q = c.height, d = c.getContext('2d').getImageData(0, 0, n, q).data, k = canvas(n, q), g = k.getContext('2d'), s = n / w; g.drawImage(m.canvas, (m.x - x) * s, (m.y - y) * s, m.w * s, m.h * s); const a = g.getImageData(0, 0, n, q).data, l = new Float32Array(n * q), on = new Uint8Array(n * q), st = []; let body = 0, busyBg = 0, bg = 0;
  for (let i = 0; i < n * q; i++) l[i] = d[i * 4] * .3 + d[i * 4 + 1] * .59 + d[i * 4 + 2] * .11;
  const thin = new Uint8Array(n * q), R0 = 7; for (let Y = 0; Y < q; Y++) for (let X = 0; X < n; X++) { const i = Y * n + X, v = []; if (a[i * 4 + 3] > 120) { body++; on[i] = 2; st.push(i); continue; } for (const [u, t] of [[-R0, 0], [R0, 0], [0, -R0], [0, R0], [-5, -5], [5, 5], [-5, 5], [5, -5]]) { const A = X + u, B = Y + t; if (A >= 0 && B >= 0 && A < n && B < q && a[(B * n + A) * 4 + 3] < 60) v.push(l[B * n + A]); } bg++; if (v.length < 4) { thin[i] = 2; continue; } v.sort((p, r) => p - r); if (Math.abs(l[i] - v[v.length >> 1]) > 34) { thin[i] = 1; busyBg++; } }
  if (!body || busyBg > bg * .12) return null; let cnt = 0;
  while (st.length) { const i = st.pop(), X = i % n, Y = i / n | 0; for (let v = -3; v <= 3; v++) for (let u = -3; u <= 3; u++) { const A = X + u, B = Y + v, j = B * n + A; if (A < 0 || B < 0 || A >= n || B >= q || on[j] || thin[j] !== 1) continue; on[j] = 1; cnt++; st.push(j); } }
  if (cnt < 12 || cnt > body * .4) return null; const o = new ImageData(n, q); for (let i = 0; i < n * q; i++) o.data[i * 4 + 3] = on[i] === 1 ? 255 : 0; g.clearRect(0, 0, n, q); g.putImageData(o, 0, 0); const f = canvas(n, q), e = f.getContext('2d'); for (let t = 0; t < 8; t++) e.drawImage(k, Math.cos(t * .785) * 2, Math.sin(t * .785) * 2); e.drawImage(k, 0, 0); return { canvas: f, x, y, w, h };
}
function ai() { if (worker) return; worker = new Worker(new URL('./ai-worker.js', import.meta.url), { type: 'module' }); worker.onmessage = ({ data: d }) => { if ('progress' in d) return onProg(d.progress); const p = wait.get(d.id); wait.delete(d.id); d.err ? p[1](new Error(d.err)) : p[0](d.r); }; worker.onerror = () => { for (const p of wait.values()) p[1](new Error('The removal model could not start.')); wait.clear(); worker = null; }; }
// Separate marked areas, each handled on its own so it keeps as much detail as possible
export function regions(mask) {
  const G = 256, k = G / Math.max(mask.width, mask.height), w = Math.max(1, Math.ceil(mask.width * k)), h = Math.max(1, Math.ceil(mask.height * k)), c = canvas(w, h), g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; g.drawImage(mask, 0, 0, w, h); const d = g.getImageData(0, 0, w, h).data, seen = new Uint8Array(w * h), out = [];
  for (let s = 0; s < w * h; s++) { if (seen[s] || d[s * 4 + 3] < 24) continue; let x0 = w, y0 = h, x1 = 0, y1 = 0; const st = [s]; seen[s] = 1; while (st.length) { const p = st.pop(), x = p % w, y = p / w | 0; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) { const X = x + i, Y = y + j, q = Y * w + X; if (X >= 0 && Y >= 0 && X < w && Y < h && !seen[q] && d[q * 4 + 3] >= 24) { seen[q] = 1; st.push(q); } } } out.push({ x: x0 / w, y: y0 / h, w: (x1 - x0 + 1) / w, h: (y1 - y0 + 1) / h }); }
  for (let m = true; m;) { m = false; for (let i = 0; i < out.length && !m; i++) for (let j = i + 1; j < out.length; j++) { const a = out[i], b = out[j], gx = Math.max(a.x, b.x) - Math.min(a.x + a.w, b.x + b.w), gy = Math.max(a.y, b.y) - Math.min(a.y + a.h, b.y + b.h); if (gx < .01 && gy < .01) { const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y); out[i] = { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y }; out.splice(j, 1); m = true; break; } } }
  return out;
}
export async function erase(src, mask, r, prog) {
  ai(); onProg = prog; const W = src.width, H = src.height, bw = r.w * W, bh = r.h * H, s = Math.max(256, Math.max(bw, bh) * 1.8), w = Math.round(Math.min(W, s)), h = Math.round(Math.min(H, s)), x = Math.round(Math.max(0, Math.min(W - w, r.x * W + bw / 2 - w / 2))), y = Math.round(Math.max(0, Math.min(H - h, r.y * H + bh / 2 - h / 2)));
  const a = canvas(w, h), g = a.getContext('2d', { willReadFrequently: true }); g.drawImage(src, x, y, w, h, 0, 0, w, h); const img = g.getImageData(0, 0, w, h).data; g.clearRect(0, 0, w, h); g.imageSmoothingQuality = 'high'; const mx = mask.width / W, my = mask.height / H; g.drawImage(mask, x * mx, y * my, w * mx, h * my, 0, 0, w, h); const mk = g.getImageData(0, 0, w, h).data;
  const res = await new Promise((ok, no) => { const i = id++; wait.set(i, [ok, no]); worker.postMessage({ id: i, img, mask: mk, w, h, grow: 9, own: [(r.x * W - x) / w - .012, (r.y * H - y) / h - .012, ((r.x + r.w) * W - x) / w + .012, ((r.y + r.h) * H - y) / h + .012] }, [img.buffer, mk.buffer]); });
  const c = canvas(w, h); c.getContext('2d').putImageData(new ImageData(res.data, w, h), 0, 0); return { x, y, canvas: c };
}
