// Decodes formats the browser cannot open, and encodes exports, away from the page's main thread.
import { convert, tag, icc } from './color.js';
import { add, dirs, chunk } from './exif.js';
const V = new URL('../vendor/', import.meta.url).href, cache = {};
const script = n => cache[n] ||= import(V + n);
const wasm = (n, f) => cache[n] ||= import(V + n + '.js').then(m => m.default({ noInitialRun: true, locateFile: p => V + n.split('/')[0] + '/' + (f || p) }));
const psd = async () => { await script('psd.mjs'); self.agPsd.initializeCanvas((w, h) => new OffscreenCanvas(w, h)); return self.agPsd; };
const u8 = b => new Uint8Array(b);
const DEC = {
  async heic(buf) {
    await (cache.heif ||= (async () => { const { default: heif } = await import(V + 'heif/libheif.mjs'); self.__heifMod = await heif({ locateFile: p => V + 'heif/' + p, wasmBinary: await (await fetch(V + 'heif/libheif.wasm')).arrayBuffer() }); })());
    const M = self.__heifMod, list = new M.HeifDecoder().decode(u8(buf)); if (!list?.length) throw new Error('No picture inside this HEIC file.');
    const im = list.find(i => i.is_primary?.()) || list[0], width = im.get_width(), height = im.get_height(), data = new Uint8ClampedArray(width * height * 4).fill(255);
    await new Promise((ok, no) => im.display({ data, width, height }, r => r ? ok() : no(new Error('This HEIC file could not be decoded.')))); list.forEach(i => i.free?.()); return { width, height, data };
  },
  async tiff(buf) {
    await script('pako.min.mjs'); await script('utif.mjs'); const U = self.UTIF, ifds = U.decode(buf); let best = null, a = 0;
    for (const i of ifds) { const w = (i.t256 || [0])[0], h = (i.t257 || [0])[0]; if (w * h > a) { a = w * h; best = i; } }
    if (!best) throw new Error('No picture inside this TIFF file.'); U.decodeImage(buf, best, ifds);
    let d = U.toRGBA8(best), w = best.width, h = best.height; const o = (best.t274 || [1])[0]; if (!d.length) throw new Error('This kind of TIFF is not supported.'); return { width: w, height: h, data: new Uint8ClampedArray(d.buffer, d.byteOffset, w * h * 4), orient: o };
  },
  async psd(buf) { const p = (await psd()).readPsd(buf, { useImageData: true, skipLayerImageData: true, skipThumbnail: true, skipLinkedFilesData: true }); if (!p.imageData) throw new Error('This PSD has no flattened preview. Save it with "Maximize compatibility" on.'); return norm(p.imageData); },
  async jxl(buf) { return (await wasm('jxl/jxl_dec')).decode(u8(buf)); },
  async avif(buf) { return norm(await (await wasm('avif/avif_dec')).decode(u8(buf), 8)); },
  async qoi(buf) {
    const b = u8(buf), v = new DataView(buf), w = v.getUint32(4), h = v.getUint32(8), n = w * h * 4; dim(w, h); const o = new Uint8ClampedArray(n), ix = new Uint8Array(256); let p = 14, r = 0, g = 0, bl = 0, a = 255, run = 0;
    for (let i = 0; i < n; i += 4) { if (run) run--; else { const c = b[p++]; if (c === 254) { r = b[p++]; g = b[p++]; bl = b[p++]; } else if (c === 255) { r = b[p++]; g = b[p++]; bl = b[p++]; a = b[p++]; } else if (c < 64) { const j = c * 4; r = ix[j]; g = ix[j + 1]; bl = ix[j + 2]; a = ix[j + 3]; } else if (c < 128) { r = r + (c >> 4 & 3) - 2 & 255; g = g + (c >> 2 & 3) - 2 & 255; bl = bl + (c & 3) - 2 & 255; } else if (c < 192) { const d = b[p++], y = (c & 63) - 32; r = r + y - 8 + (d >> 4) & 255; g = g + y & 255; bl = bl + y - 8 + (d & 15) & 255; } else run = c & 63; const j = (r * 3 + g * 5 + bl * 7 + a * 11) % 64 * 4; ix[j] = r; ix[j + 1] = g; ix[j + 2] = bl; ix[j + 3] = a; } o[i] = r; o[i + 1] = g; o[i + 2] = bl; o[i + 3] = a; }
    return { width: w, height: h, data: o };
  },
  async tga(buf) {
    const b = u8(buf), t = b[2], w = b[12] | b[13] << 8, h = b[14] | b[15] << 8, bp = b[16] >> 3, top = b[17] & 32; if (![2, 3, 10, 11].includes(t) || ![1, 3, 4].includes(bp)) throw new Error('This kind of TGA is not supported.'); dim(w, h);
    let p = 18 + b[0] + (b[1] ? (b[5] | b[6] << 8) * Math.ceil(b[7] / 8) : 0); const o = new Uint8ClampedArray(w * h * 4); let run = 0, rle = 0;
    for (let i = 0; i < w * h; i++) { if (t > 8) { if (!run) { const c = b[p++]; rle = c & 128; run = (c & 127) + 1; } else if (rle) p -= bp; run--; } const y = Math.floor(i / w), k = ((top ? y : h - 1 - y) * w + i % w) * 4; if (bp === 1) o[k] = o[k + 1] = o[k + 2] = b[p]; else { o[k] = b[p + 2]; o[k + 1] = b[p + 1]; o[k + 2] = b[p]; } o[k + 3] = bp === 4 ? b[p + 3] : 255; p += bp; }
    return { width: w, height: h, data: o };
  },
  async pnm(buf) {
    const b = u8(buf), t = b[1] - 48; let p = 2; const num = () => { while (b[p] < 48 || b[p] > 57) { if (b[p] === 35) while (b[p] !== 10 && p < b.length) p++; p++; if (p >= b.length) throw new Error('This file is cut short.'); } let v = 0; while (b[p] >= 48 && b[p] <= 57) v = v * 10 + b[p++] - 48; return v; };
    const w = num(), h = num(), mx = t === 1 || t === 4 ? 1 : num(); dim(w, h); if (t > 3) p++; const ch = t % 3 === 0 ? 3 : 1, o = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < w * h; i++) { let c = []; for (let k = 0; k < ch; k++) { let v; if (t === 4) v = 1 - (b[p + Math.floor(i / w) * Math.ceil(w / 8) + (i % w >> 3)] >> 7 - (i % w & 7) & 1); else if (t < 4) { v = num() / mx; if (t === 1) v = 1 - v; } else if (mx > 255) { v = (b[p] << 8 | b[p + 1]) / mx; p += 2; } else v = b[p++] / mx; c.push(v * 255); } o[i * 4] = c[0]; o[i * 4 + 1] = c[1] ?? c[0]; o[i * 4 + 2] = c[2] ?? c[0]; o[i * 4 + 3] = 255; }
    return { width: w, height: h, data: o };
  },
};
function dim(w, h) { if (!w || !h || w * h > 2.5e8) throw new Error('This file has an impossible picture size.'); }
function norm(i) { let d = i.data; if (!(d instanceof Uint8ClampedArray)) { if (d.BYTES_PER_ELEMENT === 1) d = new Uint8ClampedArray(d.buffer, d.byteOffset, d.length); else { const f = d instanceof Uint16Array ? 1 / 257 : 255; d = Uint8ClampedArray.from(d, v => v * f); } } return { width: i.width, height: i.height, data: d }; }

const JPG = { quality: 75, baseline: false, arithmetic: false, progressive: true, optimize_coding: true, smoothing: 0, color_space: 3, quant_table: 3, trellis_multipass: false, trellis_opt_zero: false, trellis_opt_table: false, trellis_loops: 1, auto_subsample: true, chroma_subsample: 2, separate_chroma_quality: false, chroma_quality: 75 };
const WEBP = { quality: 75, target_size: 0, target_PSNR: 0, method: 4, sns_strength: 50, filter_strength: 60, filter_sharpness: 0, filter_type: 1, partitions: 0, segments: 4, pass: 1, show_compressed: 0, preprocessing: 0, autofilter: 0, partition_limit: 0, alpha_compression: 1, alpha_filtering: 1, alpha_quality: 100, lossless: 0, exact: 0, image_hint: 0, emulate_jpeg_size: 0, thread_level: 0, low_memory: 0, near_lossless: 100, use_delta_palette: 0, use_sharp_yuv: 0 };
const AVIF = { quality: 50, qualityAlpha: -1, denoiseLevel: 0, tileColsLog2: 0, tileRowsLog2: 0, speed: 8, subsample: 1, chromaDeltaQ: false, sharpness: 0, tune: 0, enableSharpYUV: false, bitDepth: 8, lossless: false };
const flat = d => { const o = new Uint8ClampedArray(d); for (let i = 3; i < o.length; i += 4) if (o[i] < 255) { const a = o[i] / 255; for (let j = 1; j < 4; j++) o[i - j] = o[i - j] * a + 255 * (1 - a); o[i] = 255; } return o; };
const ENC = {
  async jpeg(d, w, h, q) { return (await wasm('jpeg/mozjpeg_enc')).encode(d, w, h, { ...JPG, quality: q, auto_subsample: q < 90, chroma_subsample: q < 90 ? 2 : 1 }); },
  async webp(d, w, h, q) { return (await wasm('webp/webp_enc')).encode(d, w, h, { ...WEBP, quality: q }); },
  async webpl(d, w, h) { return (await wasm('webp/webp_enc')).encode(d, w, h, { ...WEBP, lossless: 1, quality: 60, exact: 1 }); },
  async avif(d, w, h, q) { return (await wasm('avif/avif_enc')).encode(d, w, h, { ...AVIF, quality: q }); },
  async png(d, w, h, q, space, { alpha } = {}) { if (d instanceof Uint16Array) return ENC.png16(d, w, h, alpha); const c = new OffscreenCanvas(w, h); c.getContext('2d').putImageData(new ImageData(d, w, h), 0, 0); return new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer()); },
  async tiff(d, w, h, q, space, { alpha, tags } = {}) { // baseline, uncompressed, 8 or 16 bits per color
    const deep = d instanceof Uint16Array; let al = !!alpha; if (!deep) for (let i = 3; i < d.length; i += 4) if (d[i] < 255) { al = true; break; }
    const s = al ? 4 : 3, n = w * h * s * (deep ? 2 : 1), u16 = (...v) => new Uint8Array(new Uint16Array(v).buffer), u32 = (...v) => new Uint8Array(new Uint32Array(v).buffer), e = (t, ty, c, b) => ({ t, ty, n: c, b }), prof = space ? icc(space) : null, at = 8 + n + (n & 1);
    const own = [e(256, 4, 1, u32(w)), e(257, 4, 1, u32(h)), e(258, 3, s, u16(...Array(s).fill(deep ? 16 : 8))), e(259, 3, 1, u16(1)), e(262, 3, 1, u16(2)), e(273, 4, 1, u32(8)), e(274, 3, 1, u16(1)), e(277, 3, 1, u16(s)), e(278, 4, 1, u32(h)), e(279, 4, 1, u32(n)), e(282, 5, 1, u32(300, 1)), e(283, 5, 1, u32(300, 1)), e(296, 3, 1, u16(2))]; if (al) own.push(e(338, 3, 1, u16(2))); if (prof) own.push(e(34675, 7, prof.length, prof));
    const end = dirs(tags, at, own, { space: space || 'srgb', w, h }), o = new Uint8Array(at + end.length); o.set([73, 73, 42, 0]); o.set(u32(at), 4); o.set(end, at);
    if (deep) { const p = new Uint16Array(o.buffer, 8, w * h * s); if (al) for (let i = 0, k = 0, j = 0; j < w * h; j++) { p[k++] = d[i++]; p[k++] = d[i++]; p[k++] = d[i++]; p[k++] = alpha[j]; } else p.set(d); }
    else if (al) o.set(d, 8); else for (let i = 0, k = 8; i < d.length; i += 4) { o[k++] = d[i]; o[k++] = d[i + 1]; o[k++] = d[i + 2]; } return o;
  },
  async png16(d, w, h, alpha) {
    const c = alpha ? 4 : 3, bpp = c * 2, R = w * bpp, z = new CompressionStream('deflate'), wr = z.writable.getWriter(), out = new Response(z.readable).arrayBuffer(); let up = new Uint8Array(R);
    const rows = Math.max(1, Math.floor(4e6 / R)); for (let y = 0; y < h; y += rows) { const e = Math.min(h, y + rows), b = new Uint8Array((e - y) * (R + 1)); let k = 0;
      for (let j = y; j < e; j++) { const cur = new Uint8Array(R); for (let x = 0, p = 0, i = j * w * 3, a = j * w; x < w; x++) { for (let q = 0; q < 3; q++) { const v = d[i++]; cur[p++] = v >> 8; cur[p++] = v; } if (alpha) { const v = alpha[a + x]; cur[p++] = v >> 8; cur[p++] = v; } }
        b[k++] = 4; for (let i = 0; i < R; i++) { const A = i < bpp ? 0 : cur[i - bpp], B = up[i], C = i < bpp ? 0 : up[i - bpp], pa = Math.abs(B - C), pb = Math.abs(A - C), pc = Math.abs(A + B - 2 * C); b[k++] = cur[i] - (pa <= pb && pa <= pc ? A : pb <= pc ? B : C); } up = cur; }
      await wr.write(b); }
    await wr.close(); const head = new Uint8Array(13), v = new DataView(head.buffer); v.setUint32(0, w); v.setUint32(4, h); head[8] = 16; head[9] = alpha ? 6 : 2; const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), ...chunk('IHDR', head), ...chunk('IDAT', new Uint8Array(await out)), ...chunk('IEND', new Uint8Array())], o = new Uint8Array(parts.reduce((s, x) => s + x.length, 0)); let p = 0; for (const x of parts) { o.set(x, p); p += x.length; } return o;
  },
};
// Our own small build of libjxl, which goes through the photo in pieces. Encoders that take it whole need over 1 GB for a phone photo.
async function jxl(d, w, h, q, lossless, space) {
  const m = await wasm('jxl/jxl_enc'), p = m._malloc(d.length); if (!p) throw new RangeError('out of memory'); m.HEAPU8.set(d, p);
  try { const n = m._encode(p, w, h, q, lossless ? 1 : 0, lossless ? 2 : 3, space === 'p3' ? 1 : 0) >>> 0, o = m._result() >>> 0; if (!n) throw new RangeError('out of memory'); return m.HEAPU8.slice(o, o + n); } finally { m._done(); m._free(p); }
}
Object.assign(ENC, {
  jxl: (d, w, h, q, space) => jxl(d, w, h, q, false, space),
  jxll: (d, w, h, q, space) => jxl(d, w, h, 100, true, space),
  async gif(d, w, h) { // 256 colours, with dithering so skies stay smooth
    const { GIFEncoder, quantize } = await import(V + 'gifenc.mjs'), f = flat(d), st = Math.max(1, Math.floor(Math.sqrt(w * h / 4e5))), smp = []; for (let y = 0; y < h; y += st) for (let x = 0; x < w; x += st) { const i = (y * w + x) * 4; smp.push(f[i], f[i + 1], f[i + 2], 255); }
    const pal = quantize(new Uint8Array(smp), 256), memo = new Int16Array(32768).fill(-1), out = new Uint8Array(w * h); let er = new Float32Array((w + 2) * 3), nx = new Float32Array((w + 2) * 3); const c8 = v => v < 0 ? 0 : v > 255 ? 255 : v;
    for (let y = 0; y < h; y++) { nx.fill(0); for (let x = 0; x < w; x++) { const i = (y * w + x) * 4, e = (x + 1) * 3, r = c8(f[i] + er[e]), g = c8(f[i + 1] + er[e + 1]), b = c8(f[i + 2] + er[e + 2]), k = (r >> 3) << 10 | (g >> 3) << 5 | b >> 3; let n = memo[k]; if (n < 0) { let best = 1e9; for (let j = 0; j < pal.length; j++) { const p = pal[j], D = (p[0] - r) ** 2 * .3 + (p[1] - g) ** 2 * .59 + (p[2] - b) ** 2 * .11; if (D < best) { best = D; n = j; } } memo[k] = n; } out[y * w + x] = n; const p = pal[n]; [r - p[0], g - p[1], b - p[2]].forEach((v, c) => { v *= .85; er[e + 3 + c] += v * 7 / 16; nx[e - 3 + c] += v * 3 / 16; nx[e + c] += v * 5 / 16; nx[e + 3 + c] += v / 16; }); } [er, nx] = [nx, er]; }
    const g = GIFEncoder(); g.writeFrame(out, w, h, { palette: pal }); g.finish(); return g.bytes();
  },
  async pdf(d, w, h, q, space) { // one page, sized so the longer side prints at up to 11 inches
    const j = new Uint8Array(await ENC.jpeg(flat(d), w, h, q)), k = Math.min(792 / Math.max(w, h), .75), W = (w * k).toFixed(2), H = (h * k).toFixed(2), te = new TextEncoder(), parts = [], at = []; let n = 0; const put = x => { const b = typeof x === 'string' ? te.encode(x) : x; parts.push(b); n += b.length; }, obj = (i, s) => { at[i] = n; put(`${i} 0 obj\n${s}`); }, c = `q ${W} 0 0 ${H} 0 0 cm /I Do Q`;
    put('%PDF-1.4\n'); obj(1, '<</Type/Catalog/Pages 2 0 R>>\nendobj\n'); obj(2, '<</Type/Pages/Kids[3 0 R]/Count 1>>\nendobj\n'); obj(3, `<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${W} ${H}]/Resources<</XObject<</I 4 0 R>>>>/Contents 5 0 R>>\nendobj\n`); obj(4, `<</Type/XObject/Subtype/Image/Width ${w}/Height ${h}/ColorSpace${space ? '[/ICCBased 6 0 R]' : '/DeviceRGB'}/BitsPerComponent 8/Filter/DCTDecode/Length ${j.length}>>\nstream\n`); put(j); put('\nendstream\nendobj\n'); obj(5, `<</Length ${c.length}>>\nstream\n${c}\nendstream\nendobj\n`);
    if (space) { const p = icc(space); obj(6, `<</N 3/Alternate/DeviceRGB/Length ${p.length}>>\nstream\n`); put(p); put('\nendstream\nendobj\n'); }
    const x = n; put(`xref\n0 ${at.length}\n0000000000 65535 f \n` + at.slice(1).map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('') + `trailer\n<</Size ${at.length}/Root 1 0 R>>\nstartxref\n${x}\n%%EOF\n`); const o = new Uint8Array(n); let p = 0; for (const b of parts) { o.set(b, p); p += b.length; } return o;
  },
  async bmp(d, w, h) { d = flat(d); const row = w * 3 + 3 & ~3, o = new Uint8Array(54 + row * h), v = new DataView(o.buffer); o[0] = 66; o[1] = 77; v.setUint32(2, o.length, true); v.setUint32(10, 54, true); v.setUint32(14, 40, true); v.setInt32(18, w, true); v.setInt32(22, h, true); v.setUint16(26, 1, true); v.setUint16(28, 24, true); v.setUint32(34, row * h, true); v.setUint32(38, 11811, true); v.setUint32(42, 11811, true); for (let y = 0; y < h; y++) { let k = 54 + (h - 1 - y) * row, i = y * w * 4; for (let x = 0; x < w; x++, i += 4) { o[k++] = d[i + 2]; o[k++] = d[i + 1]; o[k++] = d[i]; } } return o; },
  async tga(d, w, h) { if (w > 65535 || h > 65535) throw new Error('TGA files cannot be this large.'); const o = new Uint8Array(18 + w * h * 4); o[2] = 2; o[12] = w; o[13] = w >> 8; o[14] = h; o[15] = h >> 8; o[16] = 32; o[17] = 40; for (let i = 0, k = 18; i < d.length; i += 4) { o[k++] = d[i + 2]; o[k++] = d[i + 1]; o[k++] = d[i]; o[k++] = d[i + 3]; } return o; },
  async qoi(d, w, h) {
    const o = new Uint8Array(14 + w * h * 5 + 8), v = new DataView(o.buffer), ix = new Uint8Array(256); o.set([113, 111, 105, 102]); v.setUint32(4, w); v.setUint32(8, h); o[12] = 4; let p = 14, r = 0, g = 0, b = 0, a = 255, run = 0;
    for (let i = 0; i < d.length; i += 4) { const R = d[i], G = d[i + 1], B = d[i + 2], A = d[i + 3]; if (R === r && G === g && B === b && A === a) { if (++run === 62) { o[p++] = 192 | run - 1; run = 0; } continue; } if (run) { o[p++] = 192 | run - 1; run = 0; } const k = (R * 3 + G * 5 + B * 7 + A * 11) % 64, j = k * 4; if (ix[j] === R && ix[j + 1] === G && ix[j + 2] === B && ix[j + 3] === A) o[p++] = k; else { ix[j] = R; ix[j + 1] = G; ix[j + 2] = B; ix[j + 3] = A; if (A === a) { const s = x => x << 24 >> 24, x = s(R - r), y = s(G - g), z = s(B - b), m = x - y, n = z - y; if (x > -3 && x < 2 && y > -3 && y < 2 && z > -3 && z < 2) o[p++] = 64 | x + 2 << 4 | y + 2 << 2 | z + 2; else if (y > -33 && y < 32 && m > -9 && m < 8 && n > -9 && n < 8) { o[p++] = 128 | y + 32; o[p++] = m + 8 << 4 | n + 8; } else { o[p++] = 254; o[p++] = R; o[p++] = G; o[p++] = B; } } else { o[p++] = 255; o[p++] = R; o[p++] = G; o[p++] = B; o[p++] = A; } } r = R; g = G; b = B; a = A; }
    if (run) o[p++] = 192 | run - 1; o[p + 7] = 1; return o.slice(0, p + 8);
  },
  async psd(d, w, h) { const im = { width: w, height: h, data: d }; return new Uint8Array((await psd()).writePsd({ width: w, height: h, imageData: im, children: [{ name: 'Photo', imageData: im }] }, { generateThumbnail: false })); },
});
async function shrink(d, w, h, k) { const a = new OffscreenCanvas(w, h); a.getContext('2d').putImageData(new ImageData(d, w, h), 0, 0); const W = Math.max(1, Math.round(w * k)), H = Math.max(1, Math.round(h * k)), b = new OffscreenCanvas(W, H), x = b.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(a, 0, 0, W, H); return { d: x.getImageData(0, 0, W, H).data, w: W, h: H }; }
// An encoder keeps the memory it grew to, so it is let go after each file
const letGo = () => { for (const k in cache) if (/_enc$/.test(k)) delete cache[k]; };
async function encode(m) { let r; if (m.maxBytes && m.space) m.maxBytes = Math.max(5e3, m.maxBytes - icc(m.space).length - 64); try { r = await pack(m); } finally { letGo(); } if (m.space && r.bytes) r.bytes = await tag(r.bytes, m.fmt, m.space, r.w, r.h); if (m.exif && m.fmt !== 'tiff') { try { r.bytes = add(r.bytes, m.fmt, m.exif, r.w, r.h); } catch { r.bare = true; } } return r; }
async function pack({ data, w, h, fmt, q, maxBytes, fixed, space, alpha, tags }) {
  let d = fmt === 'jpeg' ? flat(data) : data;
  if (!maxBytes || !['jpeg', 'webp', 'avif', 'jxl', 'pdf'].includes(fmt)) { const o = await ENC[fmt](d, w, h, q, space, { alpha, tags }); if (!o) throw new Error('The photo could not be saved in this format.'); return { bytes: new Uint8Array(o), w, h, q }; }
  let best = null, W = w, H = h; d = fmt === 'pdf' ? flat(d) : d;
  for (let round = 0; round < 6; round++) {
    let lo = 40, hi = 95, seen = null;
    while (lo <= hi) { const m = lo + hi >> 1, o = new Uint8Array(await ENC[fmt](d, W, H, m, space)); seen = o.length; if (o.length <= maxBytes) { best = { bytes: o, w: W, h: H, q: m }; lo = m + 4; } else hi = m - 4; }
    if (best) return best;
    if (fixed) throw new Error(`At ${w} by ${h} pixels this photo cannot be that small. Raise the file size limit or choose a smaller photo size.`);
    const s = await shrink(d, W, H, Math.max(.35, Math.min(.85, Math.sqrt(maxBytes / seen) * .95))); d = s.d; W = s.w; H = s.h;
  }
  throw new Error('That size limit is too small for this photo.');
}
let tail = Promise.resolve();
self.onmessage = ({ data: m }) => { tail = tail.then(async () => {
  try { const r = m.op === 'decode' ? await DEC[m.kind](m.buf) : m.op === 'convert' ? { width: m.width, height: m.height, data: m.data } : await encode(m); if (m.prof) convert(r.data, m.prof, m.to); const t = (r.data || r.bytes).buffer; self.postMessage({ id: m.id, r }, t instanceof ArrayBuffer ? [t] : []); }
  catch (e) { const s = String(e?.message || e), full = e instanceof WebAssembly.RuntimeError || e instanceof RangeError || /abort|memory|allocat|unreachable/i.test(s); self.postMessage({ id: m.id, err: full && m.op === 'encode' ? 'This device ran out of memory while saving this format. Close other apps and try again, choose a smaller photo size, or use PNG or JPEG, which need less.' : full ? 'This device ran out of memory while opening this photo. Close other apps and try again.' : s }); }
}); };
