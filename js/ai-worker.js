// Fills removed areas with the MI-GAN model, then borrows matching fine texture from around the hole.
import * as ort from '../vendor/ort/ort.wasm.min.mjs';
import { weights } from './weights.js';
ort.env.wasm.wasmPaths = new URL('../vendor/ort/', import.meta.url).href; ort.env.wasm.numThreads = self.crossOriginIsolated ? 4 : 1; ort.env.wasm.proxy = false;
let ses; const N = 512;
async function load() { const b = await weights('migan', 2, n => self.postMessage({ progress: Math.min(1, n / 35.5e6) })); ses = await ort.InferenceSession.create(b, { executionProviders: ['wasm'] }); }
const scale = (id, w, h) => { const a = new OffscreenCanvas(id.width, id.height); a.getContext('2d').putImageData(id, 0, 0); const b = new OffscreenCanvas(w, h), x = b.getContext('2d', { willReadFrequently: true }); x.imageSmoothingQuality = 'high'; x.drawImage(a, 0, 0, w, h); return x.getImageData(0, 0, w, h); };
function dilate(m, r) { const t = new Uint8Array(N * N), o = new Uint8Array(N * N); for (let y = 0; y < N; y++) { let l = -1e9; for (let x = 0; x < N; x++) { if (m[y * N + x]) l = x; if (x - l <= r) t[y * N + x] = 1; } l = 1e9; for (let x = N - 1; x >= 0; x--) { if (m[y * N + x]) l = x; if (l - x <= r) t[y * N + x] = 1; } } for (let x = 0; x < N; x++) { let l = -1e9; for (let y = 0; y < N; y++) { if (t[y * N + x]) l = y; if (y - l <= r) o[y * N + x] = 1; } l = 1e9; for (let y = N - 1; y >= 0; y--) { if (t[y * N + x]) l = y; if (l - y <= r) o[y * N + x] = 1; } } return o; }
function soften(m, r) { let a = Float32Array.from(m), b = new Float32Array(N * N); for (let k = 0; k < 2; k++) { for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { let s = 0; for (let i = -r; i <= r; i++) s += a[y * N + Math.max(0, Math.min(N - 1, x + i))]; b[y * N + x] = s / (2 * r + 1); } for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { let s = 0; for (let i = -r; i <= r; i++) s += b[Math.max(0, Math.min(N - 1, y + i)) * N + x]; a[y * N + x] = s / (2 * r + 1); } } return a; }
async function fill({ img, mask, w, h, grow, own }) {
  if (!ses) await load(); self.postMessage({ progress: 2 });
  const crop = new ImageData(img, w, h), small = scale(crop, N, N).data, ms = scale(new ImageData(mask, w, h), N, N).data, m0 = new Uint8Array(N * N); for (let i = 0; i < N * N; i++) m0[i] = ms[i * 4 + 3] > 60 ? 1 : 0;
  const hole = dilate(m0, grow), P = N * N, x = new Float32Array(4 * P);
  for (let i = 0; i < P; i++) { const k = 1 - hole[i]; x[i] = k - .5; x[P + i] = (small[i * 4] / 127.5 - 1) * k; x[2 * P + i] = (small[i * 4 + 1] / 127.5 - 1) * k; x[3 * P + i] = (small[i * 4 + 2] / 127.5 - 1) * k; }
  const y = (await ses.run({ x: new ort.Tensor('float32', x, [1, 4, N, N]) })).y.data, res = new ImageData(N, N), al = soften(dilate(m0.map((v, i) => { const X = (i % N + .5) / N, Y = ((i / N | 0) + .5) / N; return v && X > own[0] && X < own[2] && Y > own[1] && Y < own[3] ? 1 : 0; }), Math.max(1, grow - 3)), 2), am = new ImageData(N, N);
  for (let i = 0; i < P; i++) { const g = hole[i]; for (let c = 0; c < 3; c++) res.data[i * 4 + c] = g ? (y[c * P + i] + 1) * 127.5 : small[i * 4 + c]; res.data[i * 4 + 3] = 255; am.data[i * 4 + 3] = Math.min(255, al[i] * 255); }
  const up = scale(res, w, h), a = scale(am, w, h), o = up.data;
  if (w > N * 1.15 || h > N * 1.15) detail(o, img, scale(new ImageData(new Uint8ClampedArray(small), N, N), w, h).data, a.data, res.data, small, hole, w, h);
  for (let i = 3; i < o.length; i += 4) o[i] = a.data[i]; return { data: o, w, h };
}
// Patch-wise transfer of the detail lost by working at 512 px
function detail(o, full, low, alpha, fillS, realS, hole, w, h) {
  const B = 16, H = 8, sx = w / N, sy = h / N, add = new Float32Array(w * h * 3), wt = new Float32Array(w * h), sum = new Uint32Array((N + 1) * (N + 1)); let sd = 12345; const rnd = () => (sd = sd * 1103515245 + 12345 & 0x7fffffff) / 0x7fffffff;
  for (let y = 0; y < N; y++) { let r = 0; for (let x = 0; x < N; x++) { r += hole[y * N + x]; sum[(y + 1) * (N + 1) + x + 1] = sum[y * (N + 1) + x + 1] + r; } }
  const cnt = (x, y) => sum[(y + B) * (N + 1) + x + B] - sum[y * (N + 1) + x + B] - sum[(y + B) * (N + 1) + x] + sum[y * (N + 1) + x];
  const cost = (ax, ay, bx, by, lim) => { let s = 0; for (let j = 0; j < B; j += 2) { for (let i = 0; i < B; i += 2) { const p = ((ay + j) * N + ax + i) * 4, q = ((by + j) * N + bx + i) * 4; for (let c = 0; c < 3; c++) { const d = fillS[p + c] - realS[q + c]; s += d * d; } } if (s > lim) return s; } return s; };
  let prev = null;
  for (let y = 0; y <= N - B; y += H) { prev = null; for (let x = 0; x <= N - B; x += H) {
    if (!cnt(x, y)) { prev = null; continue; } let best = 1e12, bx = -1, by = -1; const tryIt = (qx, qy) => { qx |= 0; qy |= 0; if (qx < 0 || qy < 0 || qx > N - B || qy > N - B || cnt(qx, qy)) return; const c = cost(x, y, qx, qy, best); if (c < best) { best = c; bx = qx; by = qy; } };
    if (prev) tryIt(x + prev[0], y + prev[1]); for (let k = 0; k < 90; k++) { const r = 24 + k * 5; tryIt(x + (rnd() - .5) * 2 * r, y + (rnd() - .5) * r); } for (let r = 24; bx >= 0 && r > 1; r >>= 1) for (let k = 0; k < 4; k++) tryIt(bx + (rnd() - .5) * 2 * r, by + (rnd() - .5) * 2 * r);
    if (bx < 0) { prev = null; continue; } prev = [bx - x, by - y];
    const x0 = Math.round(x * sx), y0 = Math.round(y * sy), dx = Math.round(bx * sx) - x0, dy = Math.round(by * sy) - y0, bw = Math.round(B * sx), bh = Math.round(B * sy);
    for (let j = 0; j < bh; j++) { const py = y0 + j, qy = py + dy; if (py >= h || qy >= h || qy < 0) continue; const wy = Math.sin(Math.PI * (j + .5) / bh); for (let i = 0; i < bw; i++) { const px = x0 + i, qx = px + dx; if (px >= w || qx >= w || qx < 0) continue; const p = py * w + px; if (!alpha[p * 4 + 3]) continue; const q = (qy * w + qx) * 4, k = (wy * Math.sin(Math.PI * (i + .5) / bw)) ** 2; wt[p] += k; for (let c = 0; c < 3; c++) add[p * 3 + c] += (full[q + c] - low[q + c]) * k; } }
  } }
  for (let p = 0; p < w * h; p++) if (wt[p] > 1e-3) for (let c = 0; c < 3; c++) o[p * 4 + c] += add[p * 3 + c] / wt[p] * 1.15;
}
self.onmessage = async ({ data: m }) => { try { const r = await fill(m); self.postMessage({ id: m.id, r }, [r.data.buffer]); } catch (e) { self.postMessage({ id: m.id, err: String(e?.message || e) }); } };
