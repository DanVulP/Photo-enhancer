// Masks: finds the sky or the subject, refines outlines, and draws a mask from its parts.
import { ask } from './remove.js';
const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }, clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const pixels = (src, w, h) => { const c = canvas(w, h), g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.drawImage(src, 0, 0, w, h); return g.getImageData(0, 0, w, h).data; };
export const EMPTY = { exposure: 0, contrast: 0, highlights: 0, shadows: 0, whites: 0, blacks: 0, temp: 0, tint: 0, vibrance: 0, saturation: 0, texture: 0, clarity: 0, dehaze: 0, sharpen: 0, grade: [[220, 0, 0], [30, 0, 0], [45, 0, 0]], gradeBal: 0 };
export const rid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
export const sizeOf = (src, max) => { const k = Math.min(1, max / Math.max(src.width, src.height)); return [Math.max(1, Math.round(src.width * k)), Math.max(1, Math.round(src.height * k))]; };
// kind: 'sky' or 'subject'. Gives { canvas, area }, area being the part of the photo that is covered.
export async function find(src, kind, max, prog) {
  const n = 320, d = pixels(src, n, n), P = n * n, x = new Float32Array(3 * P), M = [.485, .456, .406], S = [.229, .224, .225]; for (let i = 0; i < P; i++) for (let c = 0; c < 3; c++) x[c * P + i] = (d[i * 4 + c] / 255 - M[c]) / S[c];
  const r = await ask({ look: kind, x }, [x.buffer], prog); let area = 0; for (const v of r.d) area += v > .5; area /= r.d.length;
  return { canvas: refine(src, r.d, r.n, r.n, max, kind === 'sky'), area };
}
// Outline of a tapped object, from the outline tool in the Remove panel, laid over the whole photo
export function fromPick(src, m, max) {
  const [w, h] = sizeOf(src, 768), k = w / src.width, c = canvas(w, h), g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(m.canvas, m.x * k, m.y * k, m.w * k, m.h * k); const a = g.getImageData(0, 0, w, h).data, d = new Float32Array(w * h); for (let i = 0; i < d.length; i++) d[i] = a[i * 4 + 3] / 255; return refine(src, d, w, h, max);
}
function box(a, w, h, r) { // mean over a square, any radius at the same cost
  const t = new Float32Array(w * h), o = new Float32Array(w * h);
  for (let y = 0; y < h; y++) { let s = 0, n = 0; const q = y * w; for (let x = 0; x < Math.min(r, w); x++) { s += a[q + x]; n++; } for (let x = 0; x < w; x++) { if (x + r < w) { s += a[q + x + r]; n++; } if (x - r - 1 >= 0) { s -= a[q + x - r - 1]; n--; } t[q + x] = s / n; } }
  for (let x = 0; x < w; x++) { let s = 0, n = 0; for (let y = 0; y < Math.min(r, h); y++) { s += t[y * w + x]; n++; } for (let y = 0; y < h; y++) { if (y + r < h) { s += t[(y + r) * w + x]; n++; } if (y - r - 1 >= 0) { s -= t[(y - r - 1) * w + x]; n--; } o[y * w + x] = s / n; } }
  return o;
}
// The models draw a coarse outline. This moves it onto the real edges in the photo (a guided filter: the mask is
// explained by the colors nearby, worked out small and applied large).
// Along the border of the sky, each spot goes to whichever side it matches better in color: the clear sky nearby or the things nearby
function sides(I, p, w, h) {
  const N = w * h, near = box(p, w, h, 3), wide = box(p, w, h, 9), sky = new Float32Array(N), not = new Float32Array(N), R = 34, o = new Float32Array(N); for (let i = 0; i < N; i++) { sky[i] = clamp((Math.min(p[i], near[i]) - .85) / .1, 0, 1); not[i] = clamp((.15 - Math.max(p[i], wide[i])) / .1, 0, 1); }
  const of = k => { const n = box(k, w, h, R), t = new Float32Array(N); return { n, c: I.map(a => { for (let i = 0; i < N; i++) t[i] = a[i] * k[i]; const m = box(t, w, h, R); for (let i = 0; i < N; i++) t[i] = a[i] * a[i] * k[i]; return [m, box(t, w, h, R)]; }) }; }, S = of(sky), T = of(not);
  const fit = (q, i) => { let l = 0; for (let c = 0; c < 3; c++) { const m = q.c[c][0][i] / q.n[i], v = Math.max(0, q.c[c][1][i] / q.n[i] - m * m) + 6e-4; l -= (I[c][i] - m) ** 2 / v / 2 + Math.log(v) / 2; } return l; };
  for (let i = 0; i < N; i++) { if (sky[i] >= 1 || not[i] >= 1 || S.n[i] < .004) { o[i] = p[i] > .5 ? 1 : 0; continue; } const a = clamp(p[i], .02, .98), l = Math.log(a / (1 - a)); o[i] = 1 / (1 + Math.exp(-(l * 1.2 + (T.n[i] < .004 ? 0 : clamp(fit(S, i) - fit(T, i), -5, 5))))); }
  return o;
}
export function refine(src, m, mw, mh, max, sky) {
  const [w, h] = sizeOf(src, 512), N = w * h, d = pixels(src, w, h), I = [0, 1, 2].map(c => { const a = new Float32Array(N); for (let i = 0; i < N; i++) a[i] = d[i * 4 + c] / 255; return a; }), p0 = new Float32Array(N), r = sky ? 4 : Math.max(2, Math.round(512 / Math.max(mw, 128) * 3)), eps = 4e-4;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const u = clamp((x + .5) / w * mw - .5, 0, mw - 1), v = clamp((y + .5) / h * mh - .5, 0, mh - 1), a = Math.min(mw - 2, u | 0), b = Math.min(mh - 2, v | 0), s = u - a, t = v - b, q = b * mw + a; p0[y * w + x] = (m[q] * (1 - s) + m[q + 1] * s) * (1 - t) + (m[q + mw] * (1 - s) + m[q + mw + 1] * s) * t; }
  const p = sky ? sides(I, p0, w, h) : p0, B = a => box(a, w, h, r), mul = (a, b) => { const o = new Float32Array(N); for (let i = 0; i < N; i++) o[i] = a[i] * b[i]; return o; }, mI = I.map(B), mp = B(p), Ip = I.map(a => B(mul(a, p))), V = [[0, 0], [0, 1], [0, 2], [1, 1], [1, 2], [2, 2]].map(([a, b]) => B(mul(I[a], I[b]))), A = [0, 1, 2, 3].map(() => new Float32Array(N));
  for (let i = 0; i < N; i++) {
    const R = mI[0][i], G = mI[1][i], L = mI[2][i], a = V[0][i] - R * R + eps, b = V[1][i] - R * G, c = V[2][i] - R * L, e = V[3][i] - G * G + eps, f = V[4][i] - G * L, g = V[5][i] - L * L + eps, x = Ip[0][i] - R * mp[i], y = Ip[1][i] - G * mp[i], z = Ip[2][i] - L * mp[i];
    const C0 = e * g - f * f, C1 = c * f - b * g, C2 = b * f - c * e, D = 1 / (a * C0 + b * C1 + c * C2), k0 = (C0 * x + C1 * y + C2 * z) * D, k1 = (C1 * x + (a * g - c * c) * y + (b * c - a * f) * z) * D, k2 = (C2 * x + (b * c - a * f) * y + (a * e - b * b) * z) * D; A[0][i] = k0; A[1][i] = k1; A[2][i] = k2; A[3][i] = mp[i] - k0 * R - k1 * G - k2 * L;
  }
  // well inside or outside the outline the model is trusted as it is, so a bright helmet or a dark window doesn't drop out
  const trust = new Float32Array(N); for (let i = 0; i < N; i++) trust[i] = 1 - clamp((Math.abs(mp[i] - .5) - .4) / .08, 0, 1); const [a0, a1, a2, a3] = A.map(B), sure = box(p, w, h, 1), [W, H] = sizeOf(src, max), q = pixels(src, W, H), o = new ImageData(W, H), sx = w / W, sy = h / H;
  for (let y = 0; y < H; y++) { const v = clamp((y + .5) * sy - .5, 0, h - 1.001), Y = v | 0, t = v - Y; for (let x = 0; x < W; x++) { const u = clamp((x + .5) * sx - .5, 0, w - 1.001), X = u | 0, s = u - X, j = Y * w + X, i = (y * W + x) * 4, k = (1 - s) * (1 - t), l = s * (1 - t), n = (1 - s) * t, z = s * t, f = c => c[j] * k + c[j + 1] * l + c[j + w] * n + c[j + w + 1] * z; const e = f(trust), v = e ? (f(a0) * q[i] + f(a1) * q[i + 1] + f(a2) * q[i + 2]) / 255 + f(a3) : 0; o.data[i + 3] = clamp((v * e + (e < 1 ? f(sure) * (1 - e) : 0) - .15) / .7, 0, 1) * 255; } }
  const c = canvas(W, H); c.getContext('2d').putImageData(o, 0, 0); return c;
}
// Turns selected into not selected
export function flip(c) { const o = canvas(c.width, c.height), g = o.getContext('2d'); g.fillRect(0, 0, o.width, o.height); g.globalCompositeOperation = 'destination-out'; g.drawImage(c, 0, 0); return o; }
// A mask is a list of parts, drawn in order: found areas and brush strokes, each adding or taking away. New strokes are drawn on top of what is there already.
const done = new Map(); export const forget = () => done.clear();
export function raster(m, maps, src, max) {
  const [w, h] = sizeOf(src, max); let e = done.get(m.id); const n = e?.list.length || 0;
  if (!e || e.c.width !== w || e.c.height !== h || n > m.ops.length || e.list.some((q, i) => q[0] !== m.ops[i].i || q[1] > (m.ops[i].p?.length || 0) || (i < n - 1 && q[1] !== (m.ops[i].p?.length || 0)))) { if (e) { e.c.getContext('2d').clearRect(0, 0, e.c.width, e.c.height); if (e.c.width !== w || e.c.height !== h) e = null; } e = { c: e?.c || canvas(w, h), v: (e?.v || 0) + 1, list: [] }; done.set(m.id, e); }
  const g = e.c.getContext('2d'); let drew = false;
  m.ops.forEach((o, i) => {
    const was = e.list[i]?.[1] ?? -1, len = o.p?.length || 0; if (was >= len) return; g.globalCompositeOperation = o.e ? 'destination-out' : 'source-over'; drew = true;
    if (o.k) { const c = maps.get(o.k)?.c; if (c) { g.imageSmoothingQuality = 'high'; g.drawImage(c, 0, 0, w, h); } }
    else { g.lineCap = g.lineJoin = 'round'; g.lineWidth = Math.max(1, o.r * w); g.strokeStyle = '#000'; g.beginPath(); const s = Math.max(0, was - 2); g.moveTo(o.p[s] * w, o.p[s + 1] * h); if (len - s === 2) g.lineTo(o.p[s] * w + .01, o.p[s + 1] * h); for (let j = s + 2; j < len; j += 2) g.lineTo(o.p[j] * w, o.p[j + 1] * h); g.stroke(); }
    e.list[i] = [o.i, len];
  }); if (drew) e.v++; return e;
}
