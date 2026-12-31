// AI Denoise and Fix blur (both NAFNet), Super Resolution (Real-ESRGAN general, small) and the style check (TinyCLIP).
// The first three cut the photo into tiles. Every processor core takes tiles from one list, and so does the graphics chip.
import { weights } from './weights.js';
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), post = (m, t) => self.postMessage(m, t); let stop = false, halt = () => {};
const KIND = { denoise: { file: 'denoise', parts: 2, bytes: 39.9e6, size: 512, up: 1, mb: 180 }, deblur: { file: 'sharpen', parts: 2, bytes: 23.7e6, size: 512, up: 1, mb: 160 }, sr: { file: 'enlarge', parts: 1, bytes: 3.3e6, size: 384, up: 4, mb: 200 }, style: { file: 'style', parts: 1, bytes: 11.6e6, size: 224 } };
let made; async function session() {
  if (made) return made; const k = KIND.style, bytes = await weights(k.file, k.parts, n => post({ load: Math.min(1, n / k.bytes) })); post({ load: 2 }); const ort = await import('../vendor/ort/ort.wasm.min.mjs');
  ort.env.wasm.wasmPaths = new URL('../vendor/ort/', import.meta.url).href; ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(8, navigator.hardwareConcurrency || 4) : 1; ort.env.wasm.proxy = false; return made = { ort, ses: await ort.InferenceSession.create(bytes, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' }) };
}
/* ---------- sharing the tiles out ---------- */
let have = null, chip = null, sleep = 0; const proven = {}, ports = new Map(); // have: weights in memory, chip: the graphics chip, set up for one kind
const net = async kind => { if (have?.kind !== kind) { const k = KIND[kind]; have = null; have = { kind, bytes: await weights(k.file, k.parts, n => post({ load: Math.min(1, n / k.bytes) })) }; } return have.bytes; };
const graphics = async (kind, bytes) => { if (chip?.kind === kind && !chip.bad) return chip.g; chip?.g?.close(); chip = null; const g = navigator.gpu ? await (await import('./tiles-gpu.js')).start(kind, bytes, KIND[kind].size) : null; if (g) chip = { kind, g }; return g; };
// Phones hold a few hundred megabytes per tab, so the number of cores follows the memory
function cores(kind, all) { const c = navigator.hardwareConcurrency || 4, gb = navigator.deviceMemory || (/iPhone|iPad|Android/.test(navigator.userAgent) ? 4 : 8); return Math.min(all, 8, c > 4 ? c - 2 : c, Math.max(1, Math.floor(gb * 1000 / 5 / KIND[kind].mb))); }
// The graphics chip counts only once its first tile agrees with the processor's: some phones have faulty drivers
function agrees(a, b, kind) { const A = kind === 'deblur' ? new Int16Array(a) : new Uint8Array(a), B = kind === 'deblur' ? new Int16Array(b) : new Uint8Array(b), k = kind === 'deblur' ? 8 : 1; let s = 0, far = 0; for (let i = 0; i < A.length; i++) { const d = Math.abs(A[i] - B[i]) / k; s += d; if (d > 12) far++; } return s / A.length < .6 && far < A.length / 5000; }
// tiles: [{ x, y, w, h }]. pixels(t) gives a tile's photo pixels, use(t, result) takes the results, always in order. True when finished, false when stopped.
async function share(kind, tiles, pixels, use) {
  const bytes = await net(kind); if (stop) return false; post({ load: 2 }); const n = KIND[kind].size, all = tiles.length, got = new Array(all), away = kind === 'sr' ? 18 : 200, now = () => performance.now(); let next = 0, drawn = 0, done = 0, over, fail, last = null, alive = 0, zero = false, cpuTile0 = null, t0 = 0;
  const end = new Promise((ok, no) => { over = ok; fail = no; }), src = []; halt = () => over(false);
  const said = () => { const r = src.reduce((s, q) => s + (q.ms && !q.off ? 1 / q.ms : 0), 0); post({ done, all, left: done && r ? (all - done) / r / 1000 : null }); };
  const take = (s, i, out) => {
    if (s.gpu && !proven[kind]) { if (i === 0 && !s.first) { s.first = out; if (cpuTile0) judge(); } s.held.push([i, out]); return; }
    if (got[i]) return; got[i] = out; done++; while (got[drawn] && got[drawn] !== 1) { use(tiles[drawn], got[drawn]); got[drawn++] = 1; } said(); if (drawn === all) over(true);
  };
  const judge = () => { const s = src.find(q => q.gpu); if (!s?.first || proven[kind]) return; if (agrees(cpuTile0, s.first, kind)) { proven[kind] = true; for (const [i, o] of s.held) take(s, i, o); } else retire(s, 'the graphics chip gave other results'); s.held = []; };
  const retire = (s, why) => { if (s.off) return; s.off = true; if (s.on) { redo.push(s.on.i); if (s.on.i === 0 && !s.gpu) zero = false; } s.on = null; if (why) last = why; if (s.gpu && why) { chip = chip && { ...chip, bad: true }; for (const [i] of s.held) redo.push(i); s.held = []; } s.quit?.(); alive--; const g = src.find(q => q.gpu && !q.off); if (g && alive === 1 && !proven[kind]) { proven[kind] = true; for (const [i, o] of g.held.splice(0)) take(g, i, o); } // nothing left to compare with
    if (!alive && drawn < all) fail(new Error(last || 'the AI tools could not start on this device')); else for (const q of src) feed(q); };
  const redo = [];
  // What a source should do next: a fresh tile, or one that a slower source would finish later than this one could
  const pick = s => {
    if (s.gpu && !proven[kind] && !s.first) return 0; // the tile both sides make, for the comparison
    if (!s.gpu && !zero && !cpuTile0) { zero = true; if (!got[0]) return 0; }
    const held = i => got[i] || src.some(q => q.held.some(h => h[0] === i)), busy = src.filter(q => q !== s && q.on), rest = busy.reduce((r, q) => r + (q.ms ? 1 / q.ms : 0), 0);
    const open = () => { while (redo.length && got[redo[0]]) redo.shift(); if (redo.length) return redo[0]; while (next < all && (held(next) || src.some(q => q.on?.i === next))) next++; return next < all && next < drawn + away ? next : -1; }, i = open();
    if (i >= 0) { if (s.ms && rest && s.ms > (all - next + redo.length) / rest + Math.min(...busy.map(q => q.ms || 1e9))) return -1; if (redo[0] === i) redo.shift(); return i; }
    let best = -1, late = now() + (s.ms || 1e9) * 1.15; for (const q of busy) if (q.ms && !got[q.on.i] && q.on.t + q.ms > late && !src.some(o => o !== q && o.on?.i === q.on.i)) { late = q.on.t + q.ms; best = q.on.i; } return best;
  };
  const feed = async s => {
    if (s.off || s.on || !s.ready) return; const i = pick(s); if (i < 0) return; const t = tiles[i], on = s.on = { i, t: now() };
    try { const out = await s.run(pixels(t), t.w, t.h); if (s.on !== on) return; const ms = now() - on.t; s.ms = s.ms ? s.ms * .5 + ms * .5 : ms; s.on = null; if (!s.gpu && i === 0 && !cpuTile0) { cpuTile0 = kind === 'sr' || !got[0] ? out.slice(0) : out; judge(); } take(s, i, out); for (const q of src) feed(q); } catch (e) { retire(s, String(e?.message || e)); }
  };
  const add = s => { Object.assign(s, { held: [], on: null }); src.push(s); alive++; return s; };
  post({ done: 0, all, fast: false });
  const team = cores(kind, all); post({ need: team }); const lines = []; let here = 0; await new Promise(ok => { ports.set('take', (p, i) => { lines[i] = p; if (++here === team) ok(); }); }); ports.set('lost', i => src[i] && retire(src[i], 'a processor core could not start'));
  for (const port of lines) { let ok, no; const s = add({ quit: () => { port.postMessage({}); port.close(); }, run: (rgba, w, h) => new Promise((a, b) => { ok = a; no = b; port.postMessage({ rgba, w, h }, [rgba]); }) }); port.onmessage = ({ data: m }) => { if (m.ready) { s.ready = true; feed(s); } else if (m.err) { no ? no(new Error(m.err)) : retire(s, m.err); } else ok(m.out); }; port.postMessage({ kind, n, bytes }); }
  if (navigator.gpu) { const s = add({ gpu: true }); graphics(kind, bytes).then(g => { if (!g || s.off || drawn === all) return retire(s); s.run = (rgba, w, h) => g.run(new Uint8Array(rgba), w, h); s.ready = true; feed(s); }).catch(() => retire(s, 'the graphics chip could not start')); }
  try { return await end; } finally { halt = () => {}; for (const s of src) { s.off = true; s.on = null; } post({ need: 0 }); clearTimeout(sleep); sleep = setTimeout(() => { chip?.g?.close(); chip = null; have = null; }, 60000); }
}
// Copies part of the photo, mirroring past the edges
function read(cx, W, H, x, y, tw, th) {
  const x0 = clamp(x, 0, W - 1), y0 = clamp(y, 0, H - 1), w = Math.min(W, x + tw) - x0, h = Math.min(H, y + th) - y0, im = cx.getImageData(x0, y0, w, h); if (w === tw && h === th) return im.data.buffer; const d = new Uint32Array(im.data.buffer), t = new Uint32Array(tw * th), m = (v, s) => { if (s === 1) return 0; const p = 2 * (s - 1); v = ((v % p) + p) % p; return v < s ? v : p - v; }, mx = Int32Array.from({ length: tw }, (_, i) => clamp(m(x + i, W) - x0, 0, w - 1));
  for (let j = 0; j < th; j++) { const r = clamp(m(y + j, H) - y0, 0, h - 1) * w; for (let i = 0; i < tw; i++) t[j * tw + i] = d[r + mx[i]]; } return t.buffer;
}
// Corners of the tiles, row by row
const grid = (W, H, by, ramp, size) => { const xs = [], ys = []; for (const [L, q] of [[W, xs], [H, ys]]) for (let p = 0; p === 0 || p + ramp < L; p += by) q.push(p); return ys.flatMap(y => xs.map(x => ({ x, y, ...size(x, y) }))); };
// The Denoise model invents bright patterns where a photo is almost black. Tiles with such parts are shown to it lighter,
// and its answer is turned back with the opposite curve. All other tiles are left exactly as they are.
const LIFT = new Uint8Array(256), DROP = new Uint8Array(256);
{ const f = v => { const t = v / 255; return 40 + 215 * (.7 * t + .3 * (1 - (1 - t) ** 3)); }; for (let v = 0; v < 256; v++) LIFT[v] = Math.round(f(v)); for (let q = 0, v = 0; q < 256; q++) { while (v < 255 && f(v + 1) <= q) v++; const a = f(v), b = f(v + 1); DROP[q] = clamp(Math.round(v + (q - a) / (b - a)), 0, 255); } }
const curve = (d, k) => { for (let i = 0; i < d.length; i += 4) { d[i] = k[d[i]]; d[i + 1] = k[d[i + 1]]; d[i + 2] = k[d[i + 2]]; } };
const black = (d, w, h) => { const B = 32; for (let y = 0; y + B <= h; y += B) for (let x = 0; x + B <= w; x += B) { let s = 0; for (let j = y; j < y + B; j++) for (let i = x, q = (j * w + x) * 4; i < x + B; i++, q += 4) s += d[q] * .2126 + d[q + 1] * .7152 + d[q + 2] * .0722; if (s < 24 * B * B) return true; } return false; };
// Drawing a see-through tile rounds dark colors down, which shows as faint lines once the photo is brightened. So these are mixed by hand.
function seam(ox, o, n, x, y, x1, y1, edge, mix, cs) {
  const im = ox.getImageData(x, y, x1 - x, y1 - y, cs), d = im.data; for (let j = 0, p = 0; j < im.height; j++) for (let i = 0; i < im.width; i++, p += 4) { const q = ((j + edge) * n + i + edge) * 4, a = d[p + 3] ? mix(j + edge, i + edge) : 1; for (let c = 0; c < 3; c++) d[p + c] = Math.round(d[p + c] + (o[q + c] - d[p + c]) * a); d[p + 3] = 255; }
  ox.putImageData(im, x, y);
}
async function run(m) {
  stop = false; if (m.kind === 'deblur') return deblur(m); const { kind, bmp, W2, H2, quality, wide } = m, cs = { colorSpace: wide ? 'display-p3' : 'srgb' }, { size: n, up } = KIND[kind], W = bmp.width, H = bmp.height, a = new OffscreenCanvas(W, H), cx = a.getContext('2d', { willReadFrequently: true, ...cs }); cx.drawImage(bmp, 0, 0); bmp.close();
  const out = new OffscreenCanvas(W2, H2), ox = out.getContext('2d', cs), tile = new OffscreenCanvas(n * up, n * up), tx = tile.getContext('2d', cs), edge = up === 1 ? 16 : 12, ramp = up === 1 ? 32 : 8, E = edge * up, R = ramp * up, fx = W2 / W, fy = H2 / H, c = n - edge; ox.imageSmoothingQuality = 'high';
  const tiles = grid(W, H, n - 2 * edge - ramp, ramp, (x, y) => up === 1 ? { w: n, h: n } : { w: Math.min(n, W - x + 2 * edge), h: Math.min(n, H - y + 2 * edge) }), al = (q, first) => first ? 1 : q < E ? 0 : Math.min(1, (q - E + .5) / R);
  const ok = await share(kind, tiles, t => { const b = read(cx, W, H, t.x - edge, t.y - edge, t.w, t.h), d = new Uint8Array(b); if (kind === 'denoise' && (t.dark = black(d, t.w, t.h))) curve(d, LIFT); return b; }, ({ x, y, w, h, dark }, r) => {
    const o = new Uint8ClampedArray(r); if (dark) { curve(o, DROP); if (fx === 1 && fy === 1) return seam(ox, o, w, x, y, Math.min(W, x - edge + c), Math.min(H, y - edge + n - edge), edge, (j, k) => al(j, !y) * al(k, !x), cs); } const tw = w * up, th = h * up; if (x || y) for (let j = 0; j < th; j++) { const ay = al(j, !y), to = ay < 1 ? tw : x ? E + R : 0; for (let k = 0; k < to; k++) o[(j * tw + k) * 4 + 3] = ay * al(k, !x) * 255; }
    tx.putImageData(new ImageData(o, tw, th, cs), 0, 0); ox.save(); ox.beginPath(); const l = x ? Math.floor(x * fx) : 0, t = y ? Math.floor(y * fy) : 0; ox.rect(l, t, Math.ceil((x - edge + c) * fx) - l, Math.ceil((y - edge + c) * fy) - t); ox.clip(); ox.drawImage(tile, 0, 0, tw, th, (x - edge) * fx, (y - edge) * fy, w * fx, h * fy); ox.restore();
  }); if (!ok) return { stopped: true };
  const blob = await out.convertToBlob({ type: 'image/jpeg', quality }); return up === 1 ? { blob, bmp: out.transferToImageBitmap() } : { blob };
}
// Fix blur looks at a photo of at most EDGE pixels, where blur is small enough to undo, and adds only the change it
// made to the full-size photo. Large photos finish sooner, and parts that were already sharp keep their finest detail.
const EDGE = 2560;
async function deblur({ bmp, quality, wide }) {
  const cs = { colorSpace: wide ? 'display-p3' : 'srgb' }; const n = KIND.deblur.size, W = bmp.width, H = bmp.height, out = new OffscreenCanvas(W, H), ox = out.getContext('2d', { willReadFrequently: true, ...cs }); ox.drawImage(bmp, 0, 0);
  const k = Math.min(1, EDGE / Math.max(W, H)), w = Math.max(1, Math.round(W * k)), h = Math.max(1, Math.round(H * k)), a = new OffscreenCanvas(w, h), cx = a.getContext('2d', { willReadFrequently: true, ...cs }); cx.imageSmoothingQuality = 'high'; cx.drawImage(bmp, 0, 0, w, h); bmp.close();
  // The change for the whole photo, kept with 1/8 level precision
  const D = new Int16Array(w * h * 3), edge = 24, ramp = 32, wt = (q, first) => first && q >= edge ? 1 : q < edge ? 0 : Math.min(1, (q - edge + .5) / ramp);
  const ok = await share('deblur', grid(w, h, n - 2 * edge - ramp, ramp, () => ({ w: n, h: n })), t => read(cx, w, h, t.x - edge, t.y - edge, n, n), ({ x, y }, r) => {
    const hi = new Int16Array(r); for (let j = edge; j < n - edge && y - edge + j < h; j++) { const ay = wt(j, !y); for (let q = edge; q < n - edge && x - edge + q < w; q++) { const v = ay * wt(q, !x), p = (j * n + q) * 4, o = ((y - edge + j) * w + x - edge + q) * 3; for (let c = 0; c < 3; c++) D[o + c] += (hi[p + c] - D[o + c]) * v; } }
  }); if (!ok) return { stopped: true };
  const fx = w / W, fy = h / H, X0 = new Int32Array(W), FX = new Float32Array(W); for (let x = 0; x < W; x++) { const u = clamp((x + .5) * fx - .5, 0, w - 1), q = Math.min(u | 0, Math.max(0, w - 2)); X0[x] = q * 3; FX[x] = u - q; }
  const right = w > 1 ? 3 : 0; for (let y0 = 0; y0 < H; y0 += 256) {
    const im = ox.getImageData(0, y0, W, Math.min(256, H - y0)), d = im.data; for (let y = 0; y < im.height; y++) { const v = clamp((y0 + y + .5) * fy - .5, 0, h - 1), r = v | 0, f = v - r, A = r * w * 3, B = Math.min(h - 1, r + 1) * w * 3; for (let x = 0, q = y * W * 4; x < W; x++, q += 4) { const g = FX[x], a0 = A + X0[x], b0 = B + X0[x]; for (let c = 0; c < 3; c++) d[q + c] += ((D[a0 + c] * (1 - g) + D[a0 + right + c] * g) * (1 - f) + (D[b0 + c] * (1 - g) + D[b0 + right + c] * g) * f) / 8; } }
    ox.putImageData(im, 0, y0);
  }
  const blob = await out.convertToBlob({ type: 'image/jpeg', quality }); return { blob, bmp: out.transferToImageBitmap() };
}
// Which style of photography this is: one score per style, in the order scan.js lists them
async function style(d) { const s = await session(), P = 224 * 224, t = new Float32Array(3 * P); for (let i = 0; i < P; i++) for (let c = 0; c < 3; c++) t[c * P + i] = d[i * 4 + c] / 255; const q = [...(await s.ses.run({ x: new s.ort.Tensor('float32', t, [1, 3, 224, 224]) })).y.data], m = Math.max(...q), e = q.map(v => Math.exp(v - m)), z = e.reduce((a, b) => a + b); return e.map(v => v / z); }
self.onmessage = async ({ data: m }) => { if (m.stop) { stop = true; halt(); return; } if (m.port) { ports.get('take')?.(m.port, m.i); return; } if ('lost' in m) { ports.get('lost')?.(m.lost); return; } try { const r = m.style ? await style(m.style) : await run(m); post({ r }, r.bmp ? [r.bmp] : []); } catch (e) { post({ err: String(e?.message || e) }); } };
