// Finds people, selects what you tap, and asks the worker to fill the gap.
import { weights } from './weights.js';
const V = new URL('../vendor/mp/', import.meta.url).href; let mp, seg, worker, id = 0; const wait = new Map(); let onProg = () => {};
async function lib() {
  if (mp) return mp; const m = await import('../vendor/mp/vision_bundle.mjs');
  mp = { m, set: { wasmLoaderPath: V + 'vision_wasm_internal.js', wasmBinaryPath: V + 'vision_wasm_internal.wasm' } }; return mp;
}
const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const cut = (src, x, y, w, h, max) => { const k = Math.min(1, max / Math.max(w, h)), c = canvas(Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))), g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingQuality = 'high'; g.drawImage(src, x, y, w, h, 0, 0, c.width, c.height); return c; };
export async function findPeople(src, prog = () => {}) {
  onProg = prog; const bmp = await createImageBitmap(src); return ask({ bmp }, [bmp]);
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
// Where a person stands and how tall they are, from their outline
function feet(m) {
  const t = canvas(128, 128), u = t.getContext('2d', { willReadFrequently: true }), sx = 128 / m.w, sy = 128 / m.h; u.drawImage(m.canvas, 0, 0, 128, 128); const a = u.getImageData(0, 0, 128, 128).data; let x0 = 128, x1 = -1, y0 = 128, y1 = -1;
  for (let y = 0; y < 128; y++) { let n = 0; for (let x = 0; x < 128; x++) if (a[(y * 128 + x) * 4 + 3] > 127) n++; if (n > 1) { y0 = Math.min(y0, y); y1 = y; } } if (y1 < 0) return null;
  for (let y = Math.max(y0, Math.round(y1 - (y1 - y0) * .12)); y <= y1; y++) for (let x = 0; x < 128; x++) if (a[(y * 128 + x) * 4 + 3] > 127) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); }
  const tall = Math.max(8, (y1 + 1 - y0) / sy), fx = m.x + (x0 + x1 + 1) / 2 / sx, fy = m.y + (y1 + 1) / sy; return { fx, fy, tall };
}
// Keeps the marked parts that start at the feet, allowing small gaps, and drops loose ones farther away
function joined(r, S) { const n = S * S, tag = new Uint8Array(n), cx = S * .5, cy = S * .45, st = [], near = TALL * .45; for (let i = 0; i < n; i++) if (r[i] > -.5 && Math.hypot(i % S - cx, (i / S | 0) - cy) < near) { tag[i] = 1; st.push(i); } while (st.length) { const i = st.pop(), X = i % S, Y = i / S | 0; for (let v = -3; v <= 3; v++) for (let u = -3; u <= 3; u++) { const A = X + u, B = Y + v, j = B * S + A; if (A >= 0 && B >= 0 && A < S && B < S && !tag[j] && r[j] > -.5) { tag[j] = 1; st.push(j); } } } for (let i = 0; i < n; i++) if (!tag[i]) r[i] = -9; }
// The shadow a person throws. A small model looks at a square around the feet, sized by how tall the person appears,
// together with the person's outline, and marks only the shadow that belongs to them.
const SV = 144, TALL = 28;
async function shadow(src, b, m) {
  const F = feet(m); if (!F) return null; const { fx, fy, tall } = F, k = TALL / tall, x = fx - SV * .5 / k, y = fy - SV * .45 / k, w = SV / k;
  const c = canvas(SV, SV), g = c.getContext('2d', { willReadFrequently: true }), n = SV * SV, f = new Float32Array(5 * n); g.imageSmoothingQuality = 'high';
  const X0 = Math.max(0, x), Y0 = Math.max(0, y), X1 = Math.min(src.width, x + w), Y1 = Math.min(src.height, y + w); g.drawImage(src, X0, Y0, X1 - X0, Y1 - Y0, (X0 - x) * k, (Y0 - y) * k, (X1 - X0) * k, (Y1 - Y0) * k); const d = g.getImageData(0, 0, SV, SV).data; g.clearRect(0, 0, SV, SV); g.drawImage(m.canvas, (m.x - x) * k, (m.y - y) * k, m.w * k, m.h * k); const q = g.getImageData(0, 0, SV, SV).data;
  for (let i = 0; i < n; i++) { const v = d[i * 4 + 3] > 127 ? 1 : 0; for (let e = 0; e < 3; e++) f[e * n + i] = v ? d[i * 4 + e] / 127.5 - 1 : -1; f[3 * n + i] = v ? q[i * 4 + 3] / 255 : 0; f[4 * n + i] = v; }
  const r = await ask({ shade: f }, [f.buffer]); joined(r, SV); const o = new ImageData(SV, SV); let sum = 0; for (let i = 0; i < n; i++) { const v = 1 / (1 + Math.exp(-r[i])); if (v > .5) sum++; o.data[i * 4 + 3] = Math.max(0, Math.min(255, (v - .2) / .3 * 255)); } if (sum < 14) return null;
  g.clearRect(0, 0, SV, SV); g.putImageData(o, 0, 0); const z = canvas(SV * 4, SV * 4), e = z.getContext('2d'); e.imageSmoothingQuality = 'high'; for (let i = 0; i < 8; i++) e.drawImage(c, Math.cos(i * .785) * 3.5, Math.sin(i * .785) * 3.5, SV * 4, SV * 4); let mx = 0, my = 0, ms = 0; const far = []; for (let i = 0; i < n; i++) if (r[i] > 0) { const X = i % SV - SV * .5, Y = (i / SV | 0) - SV * .45; mx += X; my += Y; ms++; far.push(Math.hypot(X, Y)); } far.sort((a, b) => a - b);
  return { canvas: z, x, y, w, h: w, sun: sum > 24 && Math.hypot(mx, my) / ms > TALL * .22 ? { a: Math.atan2(my, mx), len: far[far.length * .95 | 0] / TALL } : null };
}
// Everyone in a photo stands under the same sun. This follows a shadow in that direction, along the darker ground,
// and keeps to the width of a person so it doesn't run off into the shadow of a tree.
export function along(src, m, foot, sun) {
  const U = 48, { fx, fy, tall } = foot, W = src.width, H = src.height, reach = Math.min(4, sun.len * 1.5 + .5) + .8, x = Math.max(0, fx - tall * reach), y = Math.max(0, fy - tall * reach), w = Math.min(W, fx + tall * reach) - x, q = Math.min(H, fy + tall * reach) - y, k = U / tall, n = Math.round(w * k), h = Math.round(q * k); if (n < 12 || h < 12) return null;
  const c = canvas(n, h), g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; g.drawImage(src, x, y, w, q, 0, 0, n, h); const d = g.getImageData(0, 0, n, h).data; g.clearRect(0, 0, n, h); g.drawImage(m.canvas, (m.x - x) * k, (m.y - y) * k, m.w * k, m.h * k); const a = g.getImageData(0, 0, n, h).data, X0 = (fx - x) * k, Y0 = (fy - y) * k, L = new Float32Array(n * h); for (let i = 0; i < n * h; i++) L[i] = d[i * 4] * .3 + d[i * 4 + 1] * .59 + d[i * 4 + 2] * .11;
  const at = (X, Y) => { X = Math.round(X); Y = Math.round(Y); return X < 0 || Y < 0 || X >= n || Y >= h ? -1 : Y * n + X; }; let best = null;
  // brightness of open ground beside the path, and how dark the path is against it
  for (let t = -6; t <= 6; t++) { const A = sun.a + t * .06, ca = Math.cos(A), sa = Math.sin(A), lit = []; for (let r = -U * .3; r < U * (reach - .8); r++) for (let e = -U * .9; e <= U * .9; e += 4) { const i = at(X0 + ca * r - sa * e, Y0 + sa * r + ca * e); if (i >= 0 && a[i * 4 + 3] < 90) lit.push(L[i]); } if (lit.length < 60) continue; lit.sort((p, q) => p - q); const ref = lit[lit.length * .72 | 0], cut = ref * .74; let sum = 0, miss = 0, len = 0, edge = 0, dim = 0;
    for (let r = 4; r < U * (reach - .8); r++) { let on = 0, all = 0; for (let e = -U * .1; e <= U * .1; e += 2) { const i = at(X0 + ca * r - sa * e, Y0 + sa * r + ca * e); if (i < 0) continue; if (a[i * 4 + 3] > 90) continue; all++; if (L[i] < cut) on++; } if (!all) continue; on /= all; for (const e of [-U * .55, U * .55]) { const i = at(X0 + ca * r - sa * e, Y0 + sa * r + ca * e); if (i >= 0 && a[i * 4 + 3] < 90) { edge++; if (L[i] < cut) dim++; } } if (on > .45) { len = r; miss = 0; sum += on; } else if (++miss > U * .22) break; }
    const s = sum * (1 - Math.abs(t) * .06); if (len > U * .3 && dim < edge * .5 && (!best || s > best.s)) best = { s, A, len, cut }; }
  if (!best) return null; const cap = Math.min(best.len, sun.len * U * 1.35 + 6), ca = Math.cos(best.A), sa = Math.sin(best.A), on = new Uint8Array(n * h), st = [], side = U * .23, inside = (X, Y) => { const r = (X - X0) * ca + (Y - Y0) * sa, e = Math.abs(-(X - X0) * sa + (Y - Y0) * ca); return r > -U * .12 && r < cap + 3 && e < side; };
  for (let r = 2; r < cap; r++) for (let e = -U * .1; e <= U * .1; e += 2) { const i = at(X0 + ca * r - sa * e, Y0 + sa * r + ca * e); if (i >= 0 && !on[i] && L[i] < best.cut && a[i * 4 + 3] < 90) { on[i] = 1; st.push(i); } }
  let cnt = st.length; while (st.length) { const i = st.pop(), X = i % n, Y = i / n | 0; for (let v = -1; v <= 1; v++) for (let u = -1; u <= 1; u++) { const j = at(X + u, Y + v); if (j < 0 || on[j] || a[j * 4 + 3] > 90 || L[j] > best.cut * 1.12 || !inside(X + u, Y + v)) continue; on[j] = 1; cnt++; st.push(j); } }
  if (cnt < U * U * .025) return null; const o = new ImageData(n, h); for (let i = 0; i < n * h; i++) o.data[i * 4 + 3] = on[i] ? 255 : 0; g.clearRect(0, 0, n, h); g.putImageData(o, 0, 0); const z = canvas(n * 2, h * 2), e = z.getContext('2d'); e.imageSmoothingQuality = 'high'; for (let i = 0; i < 8; i++) e.drawImage(c, Math.cos(i * .785) * 4, Math.sin(i * .785) * 4, n * 2, h * 2); e.drawImage(c, 0, 0, n * 2, h * 2); return { canvas: z, x, y, w, h: q };
}
// Finds the shadows of a group. Clear ones give the sun's direction for the rest.
export async function shadows(src, group) {
  for (const p of group) if (!('own' in p)) { p.own = await shadow(src, p, p.mask).catch(() => null); }
  const suns = group.map(p => p.own?.sun).filter(Boolean); let main = null; if (suns.length) { const near = (a, b) => Math.cos(a.a - b.a) > .8, fans = suns.map(s => suns.filter(t => near(s, t)).length), top = suns[fans.indexOf(Math.max(...fans))], team = suns.filter(t => near(top, t)), lens = team.map(t => t.len).sort((a, b) => a - b); if (suns.length === 1 || team.length > 1) main = { a: Math.atan2(team.reduce((s, t) => s + Math.sin(t.a), 0), team.reduce((s, t) => s + Math.cos(t.a), 0)), len: lens[lens.length >> 1], team }; }
  for (const p of group) { const s = p.own?.sun, ok = s && (!main || main.team.includes(s)); p.sh = [ok || (p.own && !s) ? p.own : null, main && (p.feet ||= feet(p.mask)) ? along(src, p.mask, p.feet, ok ? { a: s.a, len: s.len * .9 } : main) : null].filter(Boolean); }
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
const ask = (m, move) => new Promise((ok, no) => { ai(); const i = id++; wait.set(i, [ok, no]); worker.postMessage({ id: i, ...m }, move); });
// Separate marked areas, each handled on its own so it keeps as much detail as possible
export function regions(mask) {
  const G = 256, k = G / Math.max(mask.width, mask.height), w = Math.max(1, Math.ceil(mask.width * k)), h = Math.max(1, Math.ceil(mask.height * k)), c = canvas(w, h), g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; g.drawImage(mask, 0, 0, w, h); const d = g.getImageData(0, 0, w, h).data, seen = new Uint8Array(w * h), out = [];
  for (let s = 0; s < w * h; s++) { if (seen[s] || d[s * 4 + 3] < 24) continue; let x0 = w, y0 = h, x1 = 0, y1 = 0; const st = [s]; seen[s] = 1; while (st.length) { const p = st.pop(), x = p % w, y = p / w | 0; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) { const X = x + i, Y = y + j, q = Y * w + X; if (X >= 0 && Y >= 0 && X < w && Y < h && !seen[q] && d[q * 4 + 3] >= 24) { seen[q] = 1; st.push(q); } } } out.push({ x: x0 / w, y: y0 / h, w: (x1 - x0 + 1) / w, h: (y1 - y0 + 1) / h }); }
  for (let m = true; m;) { m = false; for (let i = 0; i < out.length && !m; i++) for (let j = i + 1; j < out.length; j++) { const a = out[i], b = out[j], gx = Math.max(a.x, b.x) - Math.min(a.x + a.w, b.x + b.w), gy = Math.max(a.y, b.y) - Math.min(a.y + a.h, b.y + b.h); if (gx < .01 && gy < .01) { const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y); out[i] = { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y }; out.splice(j, 1); m = true; break; } } }
  return out;
}
export async function erase(src, mask, r, prog) {
  onProg = prog; const W = src.width, H = src.height, bw = r.w * W, bh = r.h * H, s = Math.max(256, Math.max(bw, bh) * 1.8), w = Math.round(Math.min(W, s)), h = Math.round(Math.min(H, s)), x = Math.round(Math.max(0, Math.min(W - w, r.x * W + bw / 2 - w / 2))), y = Math.round(Math.max(0, Math.min(H - h, r.y * H + bh / 2 - h / 2)));
  const a = canvas(w, h), g = a.getContext('2d', { willReadFrequently: true }); g.drawImage(src, x, y, w, h, 0, 0, w, h); const img = g.getImageData(0, 0, w, h).data; g.clearRect(0, 0, w, h); g.imageSmoothingQuality = 'high'; const mx = mask.width / W, my = mask.height / H; g.drawImage(mask, x * mx, y * my, w * mx, h * my, 0, 0, w, h); const mk = g.getImageData(0, 0, w, h).data;
  const res = await ask({ img, mask: mk, w, h, own: [(r.x * W - x) / w - .012, (r.y * H - y) / h - .012, ((r.x + r.w) * W - x) / w + .012, ((r.y + r.h) * H - y) / h + .012] }, [img.buffer, mk.buffer]);
  const c = canvas(w, h); c.getContext('2d').putImageData(new ImageData(res.data, w, h), 0, 0); return { x, y, canvas: c };
}
