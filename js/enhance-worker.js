// AI Denoise and Fix blur (both NAFNet), Super Resolution (Real-ESRGAN general, small) and the style check (TinyCLIP).
// The first three run tile by tile, on the graphics chip when the browser allows it.
import { weights } from './weights.js';
const wait = () => new Promise(r => setTimeout(r)), clamp = (v, a, b) => Math.max(a, Math.min(b, v)), post = (m, t) => self.postMessage(m, t); let stop = false, gpu; const made = {};
const KIND = { denoise: { file: 'nafnet', parts: 2, bytes: 40.2e6, size: 512, up: 1 }, deblur: { file: 'deblur', parts: 2, bytes: 40e6, size: 512, up: 1 }, sr: { file: 'realesr', parts: 1, bytes: 3.3e6, size: 256, up: 4 }, style: { file: 'style', parts: 1, bytes: 11.6e6, size: 224, cpu: true } };
async function runtime() {
  if (gpu !== undefined) return gpu;
  try { gpu = typeof WebAssembly.Suspending === 'function' && self.navigator.gpu && await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' }) ? await import('../vendor/ort/ort.jspi.min.mjs') : null; } catch { gpu = null; } return gpu;
}
async function session(kind) {
  if (made[kind]) return made[kind]; const k = KIND[kind], bytes = await weights(k.file, k.parts, n => post({ load: Math.min(1, n / k.bytes) })); post({ load: 2 });
  for (const ort of [k.cpu ? null : await runtime(), await import('../vendor/ort/ort.wasm.min.mjs')]) {
    if (!ort) continue; ort.env.wasm.wasmPaths = new URL('../vendor/ort/', import.meta.url).href; ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(8, navigator.hardwareConcurrency || 4) : 1; ort.env.wasm.proxy = false;
    try { const fast = ort === gpu, ses = await ort.InferenceSession.create(bytes, { executionProviders: [fast ? 'webgpu' : 'wasm'], graphOptimizationLevel: 'all' }); const warm = ses.run({ x: new ort.Tensor('float32', new Float32Array(3 * k.size * k.size).fill(.5), [1, 3, k.size, k.size]) }); await (fast ? Promise.race([warm, new Promise((_, no) => setTimeout(() => no(new Error('too slow')), 25000))]) : warm); return made[kind] = { ort, ses, fast }; } catch (e) { if (ort !== gpu) throw e; gpu = null; }
  }
}
// Copies a square of the photo into a tensor, mirroring past the edges
function read(cx, W, H, x, y, n) {
  const x0 = clamp(x, 0, W - 1), y0 = clamp(y, 0, H - 1), w = Math.min(W, x + n) - x0, h = Math.min(H, y + n) - y0, d = cx.getImageData(x0, y0, w, h).data, t = new Float32Array(3 * n * n), P = n * n, m = (v, s) => { if (s === 1) return 0; const p = 2 * (s - 1); v = ((v % p) + p) % p; return v < s ? v : p - v; }, mx = Int32Array.from({ length: n }, (_, i) => clamp(m(x + i, W) - x0, 0, w - 1));
  for (let j = 0; j < n; j++) { const r = clamp(m(y + j, H) - y0, 0, h - 1) * w; for (let i = 0; i < n; i++) { const q = (r + mx[i]) * 4, p = j * n + i; t[p] = d[q] / 255; t[P + p] = d[q + 1] / 255; t[2 * P + p] = d[q + 2] / 255; } } return t;
}
// Pulls the enlarged tile back towards the real pixels, so colors and tones stay those of the photo
function faithful(hi, lo, n, k) {
  const N = n * 4, A = n * n, B = N * N, e = new Float32Array(A);
  for (let c = 0; c < 3; c++) {
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { let s = 0; for (let j = 0; j < 4; j++) { const o = c * B + (y * 4 + j) * N + x * 4; s += hi[o] + hi[o + 1] + hi[o + 2] + hi[o + 3]; } e[y * n + x] = (lo[c * A + y * n + x] - s / 16) * k; }
    for (let y = 0; y < N; y++) { const v = clamp((y + .5) / 4 - .5, 0, n - 1), y0 = v | 0, y1 = Math.min(n - 1, y0 + 1), fy = v - y0; for (let x = 0; x < N; x++) { const u = clamp((x + .5) / 4 - .5, 0, n - 1), x0 = u | 0, x1 = Math.min(n - 1, x0 + 1), fx = u - x0; hi[c * B + y * N + x] += (e[y0 * n + x0] * (1 - fx) + e[y0 * n + x1] * fx) * (1 - fy) + (e[y1 * n + x0] * (1 - fx) + e[y1 * n + x1] * fx) * fy; } }
  }
}
async function run(m) {
  if (m.kind === 'deblur') return deblur(m); const { kind, bmp, W2, H2, quality, wide } = m;
  const cs = { colorSpace: wide ? 'display-p3' : 'srgb' };
  stop = false; const s = await session(kind), { size: n, up } = KIND[kind], W = bmp.width, H = bmp.height, a = new OffscreenCanvas(W, H), cx = a.getContext('2d', { willReadFrequently: true, ...cs }); cx.drawImage(bmp, 0, 0); bmp.close();
  const out = new OffscreenCanvas(W2, H2), ox = out.getContext('2d', cs), N = n * up, tile = new OffscreenCanvas(N, N), tx = tile.getContext('2d', cs), edge = up === 1 ? 16 : 12, ramp = up === 1 ? 32 : 8, stepBy = n - 2 * edge - ramp, xs = [], ys = [];
  for (const [L, q] of [[W, xs], [H, ys]]) for (let p = 0; p === 0 || p + ramp < L; p += stepBy) q.push(p);
  let i = 0, t0 = 0; const all = xs.length * ys.length; ox.imageSmoothingQuality = 'high'; post({ fast: s.fast, done: 0, all });
  for (const y of ys) for (const x of xs) {
    if (stop) return { stopped: true }; const lo = read(cx, W, H, x - edge, y - edge, n), r = await s.ses.run({ x: new s.ort.Tensor('float32', lo, [1, 3, n, n]) }), hi = r.y.data; if (up > 1) faithful(hi, lo, n, .4);
    const im = new ImageData(N, N, cs), o = im.data, P = N * N, E = edge * up, R = ramp * up, al = (q, first) => q < E ? (first ? 1 : 0) : first ? 1 : Math.min(1, (q - E + .5) / R);
    for (let j = 0; j < N; j++) { const ay = al(j, !y); for (let k = 0; k < N; k++) { const p = j * N + k, q = p * 4; o[q] = hi[p] * 255 + .5; o[q + 1] = hi[P + p] * 255 + .5; o[q + 2] = hi[2 * P + p] * 255 + .5; o[q + 3] = ay * al(k, !x) * 255; } }
    tx.putImageData(im, 0, 0); const fx = W2 / W, fy = H2 / H, c = n - edge; ox.save(); ox.beginPath(); const l = x ? Math.floor(x * fx) : 0, t = y ? Math.floor(y * fy) : 0; ox.rect(l, t, Math.ceil((x - edge + c) * fx) - l, Math.ceil((y - edge + c) * fy) - t); ox.clip(); ox.drawImage(tile, (x - edge) * fx, (y - edge) * fy, n * fx, n * fy); ox.restore();
    i++; const now = performance.now(); if (i === 1) t0 = now; post({ done: i, all, left: i > 1 ? (now - t0) / (i - 1) * (all - i) / 1000 : null }); await wait();
  }
  const blob = await out.convertToBlob({ type: 'image/jpeg', quality }); return up === 1 ? { blob, bmp: out.transferToImageBitmap(), fast: s.fast } : { blob, fast: s.fast };
}
// Fix blur looks at a photo of at most EDGE pixels, where blur is small enough to undo, and adds only the change it
// made to the full-size photo. Large photos finish sooner, and parts that were already sharp keep their finest detail.
const EDGE = 2560;
async function deblur({ bmp, quality, wide }) {
  const cs = { colorSpace: wide ? 'display-p3' : 'srgb' }; stop = false; const s = await session('deblur'), n = KIND.deblur.size, W = bmp.width, H = bmp.height, out = new OffscreenCanvas(W, H), ox = out.getContext('2d', { willReadFrequently: true, ...cs }); ox.drawImage(bmp, 0, 0);
  const k = Math.min(1, EDGE / Math.max(W, H)), w = Math.max(1, Math.round(W * k)), h = Math.max(1, Math.round(H * k)), a = new OffscreenCanvas(w, h), cx = a.getContext('2d', { willReadFrequently: true, ...cs }); cx.imageSmoothingQuality = 'high'; cx.drawImage(bmp, 0, 0, w, h); bmp.close();
  // The change for the whole photo, kept with 1/8 level precision
  const D = new Int16Array(w * h * 3), edge = 24, ramp = 32, by = n - 2 * edge - ramp, xs = [], ys = []; for (const [L, q] of [[w, xs], [h, ys]]) for (let p = 0; p === 0 || p + ramp < L; p += by) q.push(p);
  const all = xs.length * ys.length, wt = (q, first) => first && q >= edge ? 1 : q < edge ? 0 : Math.min(1, (q - edge + .5) / ramp); let i = 0, t0 = 0; post({ fast: s.fast, done: 0, all });
  for (const y of ys) for (const x of xs) {
    if (stop) return { stopped: true }; const lo = read(cx, w, h, x - edge, y - edge, n), hi = (await s.ses.run({ x: new s.ort.Tensor('float32', lo, [1, 3, n, n]) })).y.data, P = n * n;
    for (let j = edge; j < n - edge && y - edge + j < h; j++) { const ay = wt(j, !y); for (let q = edge; q < n - edge && x - edge + q < w; q++) { const v = ay * wt(q, !x), p = j * n + q, o = ((y - edge + j) * w + x - edge + q) * 3; for (let c = 0; c < 3; c++) { const e = (hi[c * P + p] - lo[c * P + p]) * 2040; D[o + c] += (e - D[o + c]) * v; } } }
    i++; const now = performance.now(); if (i === 1) t0 = now; post({ done: i, all, left: i > 1 ? (now - t0) / (i - 1) * (all - i) / 1000 : null }); await wait();
  }
  const fx = w / W, fy = h / H, X0 = new Int32Array(W), FX = new Float32Array(W); for (let x = 0; x < W; x++) { const u = clamp((x + .5) * fx - .5, 0, w - 1), q = Math.min(u | 0, Math.max(0, w - 2)); X0[x] = q * 3; FX[x] = u - q; }
  const right = w > 1 ? 3 : 0; for (let y0 = 0; y0 < H; y0 += 256) {
    const im = ox.getImageData(0, y0, W, Math.min(256, H - y0)), d = im.data; for (let y = 0; y < im.height; y++) { const v = clamp((y0 + y + .5) * fy - .5, 0, h - 1), r = v | 0, f = v - r, A = r * w * 3, B = Math.min(h - 1, r + 1) * w * 3; for (let x = 0, q = y * W * 4; x < W; x++, q += 4) { const g = FX[x], a0 = A + X0[x], b0 = B + X0[x]; for (let c = 0; c < 3; c++) d[q + c] += ((D[a0 + c] * (1 - g) + D[a0 + right + c] * g) * (1 - f) + (D[b0 + c] * (1 - g) + D[b0 + right + c] * g) * f) / 8; } }
    ox.putImageData(im, 0, y0);
  }
  const blob = await out.convertToBlob({ type: 'image/jpeg', quality }); return { blob, bmp: out.transferToImageBitmap(), fast: s.fast };
}
// Which style of photography this is: one score per style, in the order scan.js lists them
async function style(d) { const s = await session('style'), P = 224 * 224, t = new Float32Array(3 * P); for (let i = 0; i < P; i++) for (let c = 0; c < 3; c++) t[c * P + i] = d[i * 4 + c] / 255; const q = [...(await s.ses.run({ x: new s.ort.Tensor('float32', t, [1, 3, 224, 224]) })).y.data], m = Math.max(...q), e = q.map(v => Math.exp(v - m)), z = e.reduce((a, b) => a + b); return e.map(v => v / z); }
self.onmessage = async ({ data: m }) => { if (m.stop) { stop = true; return; } try { const r = m.style ? await style(m.style) : await run(m); post({ r }, r.bmp ? [r.bmp] : []); } catch (e) { post({ err: String(e?.message || e) }); } };
