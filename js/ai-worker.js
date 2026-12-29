// Fills removed areas with the LaMa model, then borrows matching fine texture from around the hole.
import { weights } from './weights.js';
let made, gpu; const DIR = new URL('../vendor/ort/', import.meta.url).href, BYTES = 76.7e6;
async function load() {
  if (made) return made; const bytes = await weights('lama', 3, n => self.postMessage({ progress: Math.min(1, n / BYTES) })); self.postMessage({ progress: 2 });
  if (gpu === undefined) try { gpu = typeof WebAssembly.Suspending === 'function' && navigator.gpu && await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' }) ? await import('../vendor/ort/ort.jspi.min.mjs') : null; } catch { gpu = null; }
  for (const ort of [gpu, await import('../vendor/ort/ort.wasm.min.mjs')]) {
    if (!ort) continue; const fast = ort === gpu, threads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 4) : 1; ort.env.wasm.wasmPaths = DIR; ort.env.wasm.numThreads = threads; ort.env.wasm.proxy = false;
    try { const ses = await ort.InferenceSession.create(bytes, { executionProviders: [fast ? 'webgpu' : 'wasm'] }); made = { ort, ses, fast, size: fast ? 1024 : threads > 1 ? 768 : 512, most: fast ? 12 : threads > 1 ? 8 : 5 }; if (fast) await late(infer(new Float32Array(4 * 256 * 256), 256, 256), 25000); return made; } catch (e) { made = null; if (!fast) throw e; gpu = null; }
  }
}
const late = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error('too slow')), ms))]);
// The model needs Fourier transforms, which are handed to it as plain matrices for the size in use
const waves = {};
function wave(n) { if (waves[n]) return waves[n]; const h = (n >> 1) + 1, q = Math.sqrt(n), c = new Float32Array(n * n), s = new Float32Array(n * n), cw = new Float32Array(n * h), sw = new Float32Array(n * h), iw = new Float32Array(n * h), jw = new Float32Array(n * h); for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { const t = 2 * Math.PI * (i * j % n) / n, a = Math.cos(t) / q, b = -Math.sin(t) / q; c[i * n + j] = a; s[i * n + j] = b; if (j < h) { cw[i * h + j] = a; sw[i * h + j] = b; const k = j && j * 2 !== n ? 2 : 1; iw[j * n + i] = a * k; jw[j * n + i] = b * k; } } return waves[n] = { n, h, c, s, cw, sw, iw, jw }; }
async function infer(x, w, h) {
  const { ort, ses } = made, X = wave(w / 8), Y = wave(h / 8), t = (d, ...s) => new ort.Tensor('float32', d, s); return (await ses.run({ x: t(x, 1, 4, h, w), cw: t(X.cw, X.n, X.h), sw: t(X.sw, X.n, X.h), iw: t(X.iw, X.h, X.n), jw: t(X.jw, X.h, X.n), ch: t(Y.c, Y.n, Y.n), sh: t(Y.s, Y.n, Y.n) })).y.data;
}
const scale = (id, w, h) => { const a = new OffscreenCanvas(id.width, id.height); a.getContext('2d').putImageData(id, 0, 0); const b = new OffscreenCanvas(w, h), x = b.getContext('2d', { willReadFrequently: true }); x.imageSmoothingQuality = 'high'; x.drawImage(a, 0, 0, w, h); return x.getImageData(0, 0, w, h); };
function dilate(m, r, N, M) { const t = new Uint8Array(N * M), o = new Uint8Array(N * M); for (let y = 0; y < M; y++) { let l = -1e9; for (let x = 0; x < N; x++) { if (m[y * N + x]) l = x; if (x - l <= r) t[y * N + x] = 1; } l = 1e9; for (let x = N - 1; x >= 0; x--) { if (m[y * N + x]) l = x; if (l - x <= r) t[y * N + x] = 1; } } for (let x = 0; x < N; x++) { let l = -1e9; for (let y = 0; y < M; y++) { if (t[y * N + x]) l = y; if (y - l <= r) o[y * N + x] = 1; } l = 1e9; for (let y = M - 1; y >= 0; y--) { if (t[y * N + x]) l = y; if (l - y <= r) o[y * N + x] = 1; } } return o; }
function soften(m, r, N, M) { let a = Float32Array.from(m), b = new Float32Array(N * M); for (let k = 0; k < 2; k++) { for (let y = 0; y < M; y++) for (let x = 0; x < N; x++) { let s = 0; for (let i = -r; i <= r; i++) s += a[y * N + Math.max(0, Math.min(N - 1, x + i))]; b[y * N + x] = s / (2 * r + 1); } for (let y = 0; y < M; y++) for (let x = 0; x < N; x++) { let s = 0; for (let i = -r; i <= r; i++) s += b[Math.max(0, Math.min(M - 1, y + i)) * N + x]; a[y * N + x] = s / (2 * r + 1); } } return a; }
// How far the middle of the marked area is from its edge, in photo pixels
function reach(mask, w, h) { const k = Math.min(1, 200 / Math.max(w, h)), n = Math.max(4, Math.round(w * k)), m = Math.max(4, Math.round(h * k)), d = scale(new ImageData(mask, w, h), n, m).data; let f = new Uint8Array(n * m), r = 0; for (let i = 0; i < n * m; i++) f[i] = d[i * 4 + 3] > 60 ? 1 : 0; for (;;) { const g = new Uint8Array(n * m); let any = 0; for (let y = 0; y < m; y++) for (let x = 0; x < n; x++) { const i = y * n + x; if (f[i] && (x === 0 || f[i - 1]) && (x === n - 1 || f[i + 1]) && (y === 0 || f[i - n]) && (y === m - 1 || f[i + n])) { g[i] = 1; any = 1; } } if (!any || r > 200) break; f = g; r++; } return (r + 1) / k; }
// Long or thin areas are filled in several windows close to full size, wide ones in one smaller view. Windows with the most
// real background go first, and each one sees what the earlier ones filled in.
async function fill({ img, mask, w, h, own, id }) {
  const m = await load(), { most } = m; self.postMessage({ progress: 2 }); const deep = reach(mask, w, h), size = deep * 5.5 > m.size * 1.3 ? 512 : m.size, L = Math.max(w, h), // behind a crowd, the model keeps more structure when it works small
    O = [own[0] * w, own[1] * h, own[2] * w, own[3] * h], done = new Uint8Array(w * h); let S = Math.round(Math.max(size, deep * 5.5)), jobs;
  const zone = j => [j.x ? j.x + j.w * .16 : 0, j.y ? j.y + j.h * .16 : 0, j.x + j.w < w ? j.x + j.w * .84 : w, j.y + j.h < h ? j.y + j.h * .84 : h], todo = j => { const z = zone(j); let mine = 0, all = 0, n = 0; for (let y = j.y; y < j.y + j.h; y += 4) for (let x = j.x; x < j.x + j.w; x += 4) { n++; if (mask[(y * w + x) * 4 + 3] <= 60) continue; all++; if (mask[(y * w + x) * 4] > 127 && x >= z[0] && x < z[2] && y >= z[1] && y < z[3] && x >= O[0] && x < O[2] && y >= O[1] && y < O[3]) mine++; } return mine ? all / n : 2; };
  for (;; S *= 1.2) { jobs = []; if (S > L * .8) { jobs.push({ x: 0, y: 0, w, h }); break; } const W = Math.min(w, S | 0), H = Math.min(h, S | 0), at = (a, b, n, all) => { a = Math.max(0, a - n * .2); b = Math.min(all, b + n * .2); const c = Math.max(1, Math.ceil((b - a - n) / (n * .55)) + 1); return Array.from({ length: c }, (_, i) => Math.round(Math.max(0, Math.min(all - n, c === 1 ? (a + b - n) / 2 : a + (b - a - n) * i / (c - 1))))); }; for (const y of at(O[1], O[3], H, h)) for (const x of at(O[0], O[2], W, w)) jobs.push({ x, y, w: W, h: H }); if (jobs.filter(j => todo(j) <= 1).length <= most) break; }
  const total = jobs.length; for (let c = 0; jobs.length; c++) { jobs.forEach(j => j.f = todo(j)); jobs.sort((a, b) => b.f - a.f); const j = jobs.pop(); if (j.f > 1) break; self.postMessage({ progress: 3 + c / total }); await part(img, mask, done, w, h, O, j, size, zone(j)); }
  // anything the windows left over
  let rest = false; for (let y = Math.max(0, O[1] | 0); y < Math.min(h, O[3]) && !rest; y += 3) for (let x = Math.max(0, O[0] | 0); x < Math.min(w, O[2]); x += 3) if (mask[(y * w + x) * 4 + 3] > 60 && mask[(y * w + x) * 4] > 127) { rest = true; break; } if (rest) await part(img, mask, done, w, h, O, { x: 0, y: 0, w, h }, size, [0, 0, w, h]);
  for (let i = 0; i < w * h; i++) img[i * 4 + 3] = done[i] ? 255 : 0; return { data: img, w, h };
}
const sub = (d, W, j) => { const o = new Uint8ClampedArray(j.w * j.h * 4); for (let y = 0; y < j.h; y++) o.set(d.subarray(((j.y + y) * W + j.x) * 4, ((j.y + y) * W + j.x + j.w) * 4), y * j.w * 4); return o; };
async function part(IMG, MASK, done, W0, H0, O, J, size, Z) {
  const { w, h } = J, img = sub(IMG, W0, J), mask = sub(MASK, W0, J), k = Math.min(1, size / Math.max(w, h)), N = Math.max(64, Math.round(w * k / 8) * 8), M = Math.max(64, Math.round(h * k / 8) * 8), P = N * M, grow = Math.max(4, Math.round(Math.max(N, M) / 90));
  const small = scale(new ImageData(img, w, h), N, M).data, ms = scale(new ImageData(mask, w, h), N, M).data, m0 = new Uint8Array(P); for (let i = 0; i < P; i++) m0[i] = ms[i * 4 + 3] > 60 ? 1 : 0;
  const hole = dilate(m0, grow, N, M), x = new Float32Array(4 * P);
  for (let i = 0; i < P; i++) { const q = 1 - hole[i]; for (let c = 0; c < 3; c++) x[c * P + i] = small[i * 4 + c] / 255 * q; x[3 * P + i] = hole[i]; }
  const inZ = (X, Y) => X >= Z[0] && X < Z[2] && Y >= Z[1] && Y < Z[3] && X >= O[0] && X < O[2] && Y >= O[1] && Y < O[3] && MASK[((Y | 0) * W0 + (X | 0)) * 4] > 127;
  const y = await infer(x, N, M), res = new ImageData(N, M), al = soften(dilate(m0.map((v, i) => v && inZ(J.x + (i % N + .5) / N * w, J.y + ((i / N | 0) + .5) / M * h) ? 1 : 0), Math.max(1, grow - 3), N, M), 2, N, M), am = new ImageData(N, M);
  for (let i = 0; i < P; i++) { const g = hole[i]; for (let c = 0; c < 3; c++) res.data[i * 4 + c] = g ? y[c * P + i] * 255 + .5 : small[i * 4 + c]; res.data[i * 4 + 3] = 255; am.data[i * 4 + 3] = Math.min(255, al[i] * 255); }
  const same = N === w && M === h, up = same ? res : scale(res, w, h), a = same ? am : scale(am, w, h), o = up.data;
  if (w > N * 1.1) detail(o, img, scale(new ImageData(new Uint8ClampedArray(small), N, M), w, h).data, a.data, res.data, small, hole, w, h, N, M);
  for (let Y = 0; Y < h; Y++) for (let X = 0; X < w; X++) { const q = (Y * w + X) * 4, p = ((J.y + Y) * W0 + J.x + X), A = a.data[q + 3] / 255; if (A) { for (let c = 0; c < 3; c++) IMG[p * 4 + c] += (o[q + c] - IMG[p * 4 + c]) * A; done[p] = 1; } if (inZ(J.x + X, J.y + Y)) MASK[p * 4 + 3] = 0; }
}
// Patch-wise transfer of the detail lost by working at a smaller size
function detail(o, full, low, alpha, fillS, realS, hole, w, h, N, M) {
  const B = 16, H = 8, sx = w / N, sy = h / M, add = new Float32Array(w * h * 3), wt = new Float32Array(w * h), sum = new Uint32Array((N + 1) * (M + 1)); let sd = 12345; const rnd = () => (sd = sd * 1103515245 + 12345 & 0x7fffffff) / 0x7fffffff;
  for (let y = 0; y < M; y++) { let r = 0; for (let x = 0; x < N; x++) { r += hole[y * N + x]; sum[(y + 1) * (N + 1) + x + 1] = sum[y * (N + 1) + x + 1] + r; } }
  const cnt = (x, y) => sum[(y + B) * (N + 1) + x + B] - sum[y * (N + 1) + x + B] - sum[(y + B) * (N + 1) + x] + sum[y * (N + 1) + x];
  const cost = (ax, ay, bx, by, lim) => { let s = 0; for (let j = 0; j < B; j += 2) { for (let i = 0; i < B; i += 2) { const p = ((ay + j) * N + ax + i) * 4, q = ((by + j) * N + bx + i) * 4; for (let c = 0; c < 3; c++) { const d = fillS[p + c] - realS[q + c]; s += d * d; } } if (s > lim) return s; } return s; };
  let prev = null;
  for (let y = 0; y <= M - B; y += H) { prev = null; for (let x = 0; x <= N - B; x += H) {
    if (!cnt(x, y)) { prev = null; continue; } let best = 1e12, bx = -1, by = -1; const tryIt = (qx, qy) => { qx |= 0; qy |= 0; if (qx < 0 || qy < 0 || qx > N - B || qy > M - B || cnt(qx, qy)) return; const c = cost(x, y, qx, qy, best); if (c < best) { best = c; bx = qx; by = qy; } };
    if (prev) tryIt(x + prev[0], y + prev[1]); for (let k = 0; k < 90; k++) { const r = 24 + k * 5; tryIt(x + (rnd() - .5) * 2 * r, y + (rnd() - .5) * r); } for (let r = 24; bx >= 0 && r > 1; r >>= 1) for (let k = 0; k < 4; k++) tryIt(bx + (rnd() - .5) * 2 * r, by + (rnd() - .5) * 2 * r);
    if (bx < 0) { prev = null; continue; } prev = [bx - x, by - y]; const good = Math.max(0, Math.min(1, 1.35 - Math.sqrt(best / (B * B / 4 * 3)) / 20)); if (!good) continue;
    const x0 = Math.round(x * sx), y0 = Math.round(y * sy), dx = Math.round(bx * sx) - x0, dy = Math.round(by * sy) - y0, bw = Math.round(B * sx), bh = Math.round(B * sy);
    for (let j = 0; j < bh; j++) { const py = y0 + j, qy = py + dy; if (py >= h || qy >= h || qy < 0) continue; const wy = Math.sin(Math.PI * (j + .5) / bh); for (let i = 0; i < bw; i++) { const px = x0 + i, qx = px + dx; if (px >= w || qx >= w || qx < 0) continue; const p = py * w + px; if (!alpha[p * 4 + 3]) continue; const q = (qy * w + qx) * 4, k = (wy * Math.sin(Math.PI * (i + .5) / bw)) ** 2; wt[p] += k; for (let c = 0; c < 3; c++) add[p * 3 + c] += (full[q + c] - low[q + c]) * k * good; } }
  } }
  for (let p = 0; p < w * h; p++) if (wt[p] > 1e-3) for (let c = 0; c < 3; c++) o[p * 4 + c] += add[p * 3 + c] / wt[p];
}
// Finds people with YOLOX: once over the whole photo, then over overlapping parts of it at full size for small, distant ones
const kept = {}, SEE = 640;
async function small(name, size) { if (kept[name]) return kept[name]; const bytes = await weights(name, 1, n => size > 5e6 && self.postMessage({ progress: Math.min(1, n / size) })), ort = await import('../vendor/ort/ort.wasm.min.mjs'); ort.env.wasm.wasmPaths = DIR; ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 4) : 1; ort.env.wasm.proxy = false; return kept[name] = { ort, ses: await ort.InferenceSession.create(bytes, { executionProviders: ['wasm'] }) }; }
async function shade(f) { const { ort, ses } = await small('shadow', 1e6); return (await ses.run({ x: new ort.Tensor('float32', f, [1, 5, 144, 144]) })).y.data; }
async function people(bmp) {
  const eye = await small('people', 12.6e6); self.postMessage({ progress: 2 });
  const W = bmp.width, H = bmp.height, c = new OffscreenCanvas(SEE, SEE), g = c.getContext('2d', { willReadFrequently: true }), found = []; g.imageSmoothingQuality = 'high'; const inp = eye.ses.inputNames[0], out = eye.ses.outputNames[0];
  const look = async (x, y, w, h, whole) => {
    const k = Math.min(SEE / w, SEE / h); g.fillStyle = 'rgb(114,114,114)'; g.fillRect(0, 0, SEE, SEE); g.drawImage(bmp, x, y, w, h, 0, 0, Math.round(w * k), Math.round(h * k)); const d = g.getImageData(0, 0, SEE, SEE).data, P = SEE * SEE, t = new Float32Array(3 * P); let m = 0, v = 0, n = 0;
    for (let i = 0; i < P; i++) { t[i] = d[i * 4 + 2]; t[P + i] = d[i * 4 + 1]; t[2 * P + i] = d[i * 4]; if (i % 37 === 0) { m += t[P + i]; v += t[P + i] ** 2; n++; } } if (!whole && v / n - (m / n) ** 2 < 40) return;
    const r = (await eye.ses.run({ [inp]: new eye.ort.Tensor('float32', t, [1, 3, SEE, SEE]) }))[out], q = r.data, C = r.dims[2]; let i = 0;
    for (const s of [8, 16, 32]) for (let v = 0; v < SEE / s; v++) for (let u = 0; u < SEE / s; u++, i += C) { const p = q[i + 4] * q[i + 5]; if (p < .3) continue; const w1 = Math.exp(q[i + 2]) * s / k, h1 = Math.exp(q[i + 3]) * s / k, b = { x: x + (q[i] + u) * s / k - w1 / 2, y: y + (q[i + 1] + v) * s / k - h1 / 2, w: w1, h: h1, s: p + (whole ? .1 : 0) }, e = 8 / k; if (h1 * k < 14) continue; if (!whole && ((x > 0 && b.x < x + e) || (y > 0 && b.y < y + e) || (x + w < W - 1 && b.x + b.w > x + w - e) || (y + h < H - 1 && b.y + b.h > y + h - e))) continue; found.push(b); }
  };
  await look(0, 0, W, H, true); const T = Math.max(SEE, Math.max(W, H) / 3.4), at = L => { if (T >= L) return [0]; const n = Math.ceil((L - T) / (T * .72)) + 1; return Array.from({ length: n }, (_, i) => (L - T) * i / (n - 1)); };
  if (Math.max(W, H) > SEE * 1.3) for (const y of at(H)) for (const x of at(W)) await look(x, y, Math.min(T, W), Math.min(T, H));
  bmp.close(); found.sort((a, b) => b.s - a.s); const keep = [];
  for (const b of found) { b.x = Math.max(0, b.x); b.y = Math.max(0, b.y); b.w = Math.min(W - b.x, b.w); b.h = Math.min(H - b.y, b.h); if (!keep.some(k => { const i = Math.max(0, Math.min(k.x + k.w, b.x + b.w) - Math.max(k.x, b.x)) * Math.max(0, Math.min(k.y + k.h, b.y + b.h) - Math.max(k.y, b.y)), A = k.w * k.h, B = b.w * b.h; return i / (A + B - i) > .45 || (i / Math.min(A, B) > .8 && Math.min(k.h, b.h) > Math.max(k.h, b.h) * .55); })) keep.push(b); }
  return keep.slice(0, 60);
}
// Sky or subject, as how sure the model is at each spot
async function look(kind, x) {
  const { ort, ses } = await small(kind, kind === 'sky' ? 8.1e6 : 6.1e6); self.postMessage({ progress: 2 }); const t = (await ses.run({ [ses.inputNames[0]]: new ort.Tensor('float32', x, [1, 3, 320, 320]) }))[ses.outputNames[0]], d = Float32Array.from(t.data), n = t.dims[3];
  if (kind === 'sky') for (let i = 0; i < d.length; i++) d[i] = 1 / (1 + Math.exp(-d[i])); return { d, n };
}
self.onmessage = async ({ data: m }) => { try { if (m.look) return self.postMessage({ id: m.id, r: await look(m.look, m.x) }); if (m.bmp) return self.postMessage({ id: m.id, r: await people(m.bmp) }); if (m.shade) return self.postMessage({ id: m.id, r: await shade(m.shade) }); const r = await fill(m); self.postMessage({ id: m.id, r }, [r.data.buffer]); } catch (e) { self.postMessage({ id: m.id, err: String(e?.message || e) }); } };
