// Opens a picture file by what is inside it, not by its name.
import { profileOf, isWide, isSrgb, exifSpace } from './color.js';
import { canWide, sheet } from './wide.js';
const w = new Worker(new URL('./codec-worker.js', import.meta.url), { type: 'module' }), wait = new Map(); let n = 0;
w.onmessage = ({ data: d }) => { const p = wait.get(d.id); wait.delete(d.id); d.err ? p[1](new Error(d.err)) : p[0](d.r); };
w.onerror = e => { for (const p of wait.values()) p[1](new Error('The file converter could not start.')); wait.clear(); };
const call = (m, t) => new Promise((ok, no) => { m.id = n++; wait.set(m.id, [ok, no]); w.postMessage(m, t || []); });
export const encode = m => call({ op: 'encode', ...m }, [m.data.buffer]);
export const RAW = 'dng,cr2,cr3,crw,nef,nrw,arw,srf,sr2,raf,orf,rw2,rwl,pef,srw,x3f,3fr,fff,iiq,mrw,mos,kdc,dcr,erf,mef,raw';
export const ACCEPT = 'image/*,.heic,.heif,.hif,.avif,.jxl,.tif,.tiff,.psd,.psb,.tga,.qoi,.ppm,.pgm,.pbm,.pnm,.bmp,.ico,.svg,' + RAW.split(',').map(x => '.' + x).join(',');
const rawSet = new Set(RAW.split(','));
function sniff(b, ext) {
  const s = String.fromCharCode(...b.slice(0, 32)), t4 = s.slice(4, 8), br = s.slice(8, 32);
  if (rawSet.has(ext)) return 'raw'; if (s.startsWith('FUJIFILM')) return 'raw'; if (b[0] === 0xff && b[1] === 0xd8) return 'native';
  if (t4 === 'ftyp') return /avi[fs]/.test(br) ? 'avif' : /crx/.test(br) ? 'raw' : /hei|hev|mif1|msf1/.test(br) ? 'heic' : 'native';
  if ((s.startsWith('II') && (b[2] === 42 || b[2] === 43)) || (s.startsWith('MM') && (b[3] === 42 || b[3] === 43))) return s.slice(8, 10) === 'CR' ? 'raw' : 'tiff';
  if (s.startsWith('8BPS')) return 'psd'; if ((b[0] === 0xff && b[1] === 0x0a) || s.slice(4, 8) === 'JXL ') return 'jxl'; if (s.startsWith('qoif')) return 'qoi'; if (/^P[1-6]\s/.test(s)) return 'pnm';
  if (s.slice(4, 8) === 'jP  ' || (b[0] === 0xff && b[1] === 0x4f)) return 'jp2'; if (b[0] === 0x76 && b[1] === 0x2f && b[2] === 0x31) return 'exr'; if (s.startsWith('%PDF')) return 'pdf';
  if (ext === 'tga') return 'tga'; if (ext === 'svg' || /^\s*(<\?xml|<svg|<!--)/.test(s)) return 'svg'; return 'native';
}
const canvas = sheet;
function fromRgba(r, max, wide) { const c = canvas(r.width, r.height, wide); c.getContext('2d').putImageData(new ImageData(r.data, r.width, r.height, { colorSpace: wide ? 'display-p3' : 'srgb' }), 0, 0); return fit(orient(c, r.orient), max); }
function orient(c, o) { if (!o || o === 1 || o > 8) return c; const s = o > 4, d = canvas(s ? c.height : c.width, s ? c.width : c.height, c.wide), x = d.getContext('2d'), W = c.width, H = c.height; x.setTransform(...{ 2: [-1, 0, 0, 1, W, 0], 3: [-1, 0, 0, -1, W, H], 4: [1, 0, 0, -1, 0, H], 5: [0, 1, 1, 0, 0, 0], 6: [0, 1, -1, 0, H, 0], 7: [0, -1, -1, 0, H, W], 8: [0, -1, 1, 0, 0, W] }[o]); x.drawImage(c, 0, 0); return d; }
function fit(src, max, wide = src.wide) { const w = src.width, h = src.height, k = Math.min(1, max.edge / Math.max(w, h), Math.sqrt(max.px / (w * h))); if (k === 1 && src.getContext) return src; const c = canvas(Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k)), wide), x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(src, 0, 0, c.width, c.height); c.reduced = k < 1 ? [w, h] : null; src.close?.(); return c; }
async function native(blob, max, prof, wide) {
  const b = await createImageBitmap(blob); if (!prof?.bare) return fit(b, max, wide);
  const c = fit(b, max), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data, r = c.reduced, o = fromRgba(await call({ op: 'convert', data: d, width: c.width, height: c.height, prof, to: wide ? 'p3' : 'srgb' }, [d.buffer]), max, wide); o.reduced = r; return o;
}
async function svg(blob, max) { const u = URL.createObjectURL(new Blob([blob], { type: 'image/svg+xml' })); try { const i = new Image(); i.src = u; await i.decode(); const w = i.naturalWidth || 1024, h = i.naturalHeight || 1024, k = Math.max(1, 2048 / Math.max(w, h)), c = canvas(Math.round(w * k), Math.round(h * k)); c.getContext('2d').drawImage(i, 0, 0, c.width, c.height); return c; } finally { URL.revokeObjectURL(u); } }
async function raw(blob, max, note) { const wide = canWide();
  const { default: LibRaw } = await import('../vendor/raw/index.js'), r = new LibRaw(); let c = null, th = null;
  const lim = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error('The camera file took too long.')), ms))]);
  try {
    await lim(r.open(new Uint8Array(await blob.arrayBuffer()), { useCameraWb: true, outputColor: wide ? 7 : 1, outputBps: 8, userQual: 3, highlight: 2 }), 60000);
    try { const d = await lim(r.imageData(), 120000), W = d.width, H = d.height, s = d.data, ch = d.colors || Math.round(s.length / (W * H)), o = new Uint8ClampedArray(W * H * 4), sh = d.bits === 16 ? 8 : 0; for (let i = 0, k = 0, n = W * H; i < n; i++) { const p = i * ch; o[k++] = s[p] >> sh; o[k++] = s[p + (ch > 2 ? 1 : 0)] >> sh; o[k++] = s[p + (ch > 2 ? 2 : 0)] >> sh; o[k++] = 255; } c = fromRgba({ width: W, height: H, data: o }, max, wide); }
    catch (e) { th = await r.thumbnailData(); if (!th?.data?.length) throw e; c = await native(new Blob([th.data]), max); note('This camera\'s raw data is not supported, so its built-in preview was opened instead.'); }
  } finally { r.dispose(); }
  return c;
}
// The canvas that comes back is marked wide when it holds Display P3, and says which color space the file was in
export async function open(blob, name, max, note = () => {}) {
  const ext = (name.split('.').pop() || '').toLowerCase(), k = sniff(new Uint8Array(await blob.slice(0, 64).arrayBuffer()), ext), prof = k === 'raw' || k === 'svg' ? null : await profileOf(blob, k), wide = isWide(prof) && canWide(), mark = c => { c.space = k === 'raw' ? 'Camera RAW' : prof?.n || 'sRGB'; return c; }, dec = async kind => fromRgba(await call({ op: 'decode', kind, buf: await blob.arrayBuffer(), ...(kind !== 'jxl' && !isSrgb(prof) ? { prof, to: wide ? 'p3' : 'srgb' } : {}) }), max, wide && kind !== 'jxl');
  if (k === 'jp2' || k === 'exr' || k === 'pdf') throw new Error({ jp2: 'JPEG 2000', exr: 'OpenEXR', pdf: 'PDF' }[k] + ' files are not supported yet.');
  if (k === 'raw') { try { return mark(await raw(blob, max, note)); } catch (e) { if (ext === 'dng' || ext === 'raw') try { return mark(await dec('tiff')); } catch {} throw new Error('This camera\'s raw format could not be read. Try exporting it as DNG or JPEG first.'); } }
  if (k === 'svg') return mark(await svg(blob, max));
  if (k === 'native' || k === 'heic' || k === 'avif') { try { return mark(await native(blob, max, prof, wide)); } catch (e) { if (k === 'native') throw new Error('This file is damaged, or is not a picture format the editor knows.'); } }
  return mark(await dec(k));
}
// Camera details (EXIF) copied from one JPEG to another, with rotation cleared because it is already applied
export async function exifOf(blob, space = 'srgb') {
  const b = new Uint8Array(await blob.slice(0, 262144).arrayBuffer()); if (b[0] !== 0xff || b[1] !== 0xd8) return null; let p = 2;
  while (p < b.length - 4 && b[p] === 0xff && b[p + 1] !== 0xda) { const len = b[p + 2] << 8 | b[p + 3]; if (b[p + 1] === 0xe1 && String.fromCharCode(...b.slice(p + 4, p + 8)) === 'Exif') { const s = b.slice(p, p + 2 + len); if (s.length < len + 2) return null; const v = new DataView(s.buffer), t = 10, le = s[t] === 73; try { const d = t + v.getUint32(t + 4, le), c = v.getUint16(d, le); for (let i = 0; i < c; i++) if (v.getUint16(d + 2 + i * 12, le) === 0x112) v.setUint16(d + 10 + i * 12, 1, le); } catch { return null; } return exifSpace(s, space); } p += 2 + len; }
  return null;
}
export const withExif = (jpg, ex) => { if (!ex) return jpg; const o = new Uint8Array(jpg.length + ex.length); o.set(jpg.subarray(0, 2)); o.set(ex, 2); o.set(jpg.subarray(2), 2 + ex.length); return o; };
