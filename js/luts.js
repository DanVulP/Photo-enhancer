// LUT and preset files: .cube (1D and 3D), .3dl, HALD images, Lightroom .xmp, and zips of them.
import { unzipSync, strFromU8 } from '../vendor/fflate.js';
export function parseCube(text) {
  let n3 = 0, n1 = 0, min = [0, 0, 0], max = [1, 1, 1], title = ''; const v = [];
  for (let line of text.split(/\r?\n/)) {
    line = line.trim(); if (!line || line[0] === '#') continue; const p = line.split(/\s+/);
    if (/^TITLE/i.test(line)) title = line.slice(5).trim().replace(/^"|"$/g, '');
    else if (p[0] === 'LUT_3D_SIZE') n3 = +p[1]; else if (p[0] === 'LUT_1D_SIZE') n1 = +p[1];
    else if (p[0] === 'DOMAIN_MIN') min = p.slice(1, 4).map(Number); else if (p[0] === 'DOMAIN_MAX') max = p.slice(1, 4).map(Number);
    else if (/^LUT_[13]D_INPUT_RANGE/.test(p[0])) { min = Array(3).fill(+p[1]); max = Array(3).fill(+p[2]); }
    else if (p.length >= 3 && isFinite(+p[0])) v.push(+p[0], +p[1], +p[2]);
  }
  if (v.some(x => !isFinite(x))) throw new Error('it has values that are not numbers');
  if (n3) {
    if (n3 < 2 || n3 > 129 || v.length < n3 ** 3 * 3) throw new Error('the color table is incomplete');
    return { n: n3, data: new Float32Array(v.slice(-(n3 ** 3) * 3)), min, max, title };
  }
  if (n1 > 1 && v.length >= n1 * 3) {
    const n = 33, data = new Float32Array(n ** 3 * 3), at = (x, c) => { const q = x * (n1 - 1), i = Math.min(n1 - 2, Math.floor(q)), f = q - i; return v[i * 3 + c] * (1 - f) + v[i * 3 + 3 + c] * f; }; let k = 0;
    for (let b = 0; b < n; b++) for (let g = 0; g < n; g++) for (let r = 0; r < n; r++) { data[k++] = at(r / (n - 1), 0); data[k++] = at(g / (n - 1), 1); data[k++] = at(b / (n - 1), 2); }
    return { n, data, min, max, title };
  }
  throw new Error('no LUT table was found in it');
}
export function parse3dl(text) {
  const rows = text.split(/\r?\n/).map(l => l.trim()).filter(l => /^[\d.]/.test(l)).map(l => l.split(/\s+/).map(Number));
  const body = rows.filter(r => r.length === 3), n = Math.round(Math.cbrt(body.length));
  if (n < 2 || n ** 3 !== body.length) throw new Error('the color table is incomplete');
  let top = 0; for (const r of body) top = Math.max(top, ...r); const full = [1, 255, 1023, 4095, 16383, 65535].find(x => top <= x * 1.001) || top;
  const data = new Float32Array(n ** 3 * 3); // .3dl runs blue fastest
  body.forEach((c, i) => { const b = i % n, g = Math.floor(i / n) % n, r = Math.floor(i / n / n), k = (b * n * n + g * n + r) * 3; for (let j = 0; j < 3; j++) data[k + j] = c[j] / full; });
  return { n, data };
}
export async function parseHald(blob) {
  const bmp = await createImageBitmap(blob, { colorSpaceConversion: 'none' }), w = bmp.width, l = Math.round(Math.cbrt(w)); if (w !== bmp.height || l ** 3 !== w || l < 2 || l > 16) throw new Error('it is a picture, not a HALD LUT');
  const c = new OffscreenCanvas(w, w), x = c.getContext('2d'); x.drawImage(bmp, 0, 0); const d = x.getImageData(0, 0, w, w).data, N = l * l, n = Math.min(N, 64), data = new Float32Array(n ** 3 * 3); let k = 0;
  const s = i => Math.round(i * (N - 1) / (n - 1));
  for (let b = 0; b < n; b++) for (let g = 0; g < n; g++) for (let r = 0; r < n; r++) { const i = (s(b) * N * N + s(g) * N + s(r)) * 4; data[k++] = d[i] / 255; data[k++] = d[i + 1] / 255; data[k++] = d[i + 2] / 255; }
  return { n, data };
}
export function writeCube(l, title) {
  const o = [`TITLE "${title.replace(/["\r\n]/g, '')}"`, `LUT_3D_SIZE ${l.n}`]; for (let i = 0; i < l.data.length; i += 3) o.push(`${l.data[i].toFixed(6)} ${l.data[i + 1].toFixed(6)} ${l.data[i + 2].toFixed(6)}`); return o.join('\n') + '\n';
}
const XMP = { Exposure2012: ['exposure', 1], Contrast2012: ['contrast'], Highlights2012: ['highlights'], Shadows2012: ['shadows'], Whites2012: ['whites'], Blacks2012: ['blacks'], Texture: ['texture'], Clarity2012: ['clarity'], Dehaze: ['dehaze'], Vibrance: ['vibrance'], Saturation: ['saturation'], LuminanceSmoothing: ['nr'], ColorNoiseReduction: ['cnr'], PostCropVignetteAmount: ['vignette'], GrainAmount: ['grain'], IncrementalTemperature: ['temp'], IncrementalTint: ['tint'] };
export function parseXmp(text, base) {
  const get = k => { const m = text.match(new RegExp(`crs:${k}(?:="|>)\\s*([^"<]+)`)); return m ? m[1].trim() : null; };
  const a = structuredClone(base); let hits = 0; const num = k => { const v = parseFloat(get(k)); return isFinite(v) ? (hits++, v) : null; }, lim = v => Math.max(-100, Math.min(100, v));
  for (const k in XMP) { const v = num(k); if (v !== null) a[XMP[k][0]] = XMP[k][1] ? Math.max(-5, Math.min(5, v)) : lim(v); }
  const s = num('Sharpness'); if (s !== null) a.sharpen = Math.min(100, s / 1.5);
  ['Red', 'Orange', 'Yellow', 'Green', 'Aqua', 'Blue', 'Purple', 'Magenta'].forEach((c, i) => ['Hue', 'Saturation', 'Luminance'].forEach((t, j) => { const v = num(t + 'Adjustment' + c); if (v !== null) a.mix[i][j] = lim(v); }));
  [['SplitToningShadowHue', 'SplitToningShadowSaturation', 'ColorGradeShadowLum'], ['ColorGradeMidtoneHue', 'ColorGradeMidtoneSat', 'ColorGradeMidtoneLum'], ['SplitToningHighlightHue', 'SplitToningHighlightSaturation', 'ColorGradeHighlightLum']].forEach((ks, i) => ks.forEach((k, j) => { const v = num(k); if (v !== null) a.grade[i][j] = v; }));
  if (/crs:(ConvertToGrayscale(="|>)True|Treatment(="|>)Black)/i.test(text)) { a.bw = true; hits++; }
  [['ToneCurvePV2012', 0], ['ToneCurvePV2012Red', 1], ['ToneCurvePV2012Green', 2], ['ToneCurvePV2012Blue', 3]].forEach(([k, i]) => { const m = text.match(new RegExp(`<crs:${k}>([\\s\\S]*?)</crs:${k}>`)); if (m) { const p = [...m[1].matchAll(/<rdf:li>\s*(\d+)\s*,\s*(\d+)\s*<\/rdf:li>/g)].map(q => [q[1] / 255, q[2] / 255]); if (p.length > 1) { a.curve[i] = p; hits++; } } });
  if (!hits) throw new Error('no Lightroom settings were found in it');
  const nm = text.match(/<crs:Name>[\s\S]*?<rdf:li[^>]*>([^<]+)</); return { adj: a, name: nm ? nm[1] : '' };
}
export async function readLookFile(file, base) {
  const out = [], bad = [];
  const one = async (name, bytes) => {
    const ext = name.split('.').pop().toLowerCase(), nm = name.split('/').pop().replace(/\.[^.]+$/, '').slice(0, 80);
    if (/(^|\/)(__MACOSX|\.)/.test(name)) return;
    try {
      if (ext === 'cube') { const l = parseCube(strFromU8(bytes)); out.push({ kind: 'lut', name: nm, ...l }); }
      else if (ext === '3dl') out.push({ kind: 'lut', name: nm, ...parse3dl(strFromU8(bytes)) });
      else if (ext === 'xmp') { const p = parseXmp(strFromU8(bytes), base); out.push({ kind: 'preset', name: p.name || nm, adj: p.adj }); }
      else if (/^(png|tiff?|jpe?g)$/.test(ext)) out.push({ kind: 'lut', name: nm, ...await parseHald(new Blob([bytes])) });
    } catch (e) { if (/^(cube|3dl|xmp)$/.test(ext) || !file.name.toLowerCase().endsWith('.zip')) bad.push(`${nm}: ${e.message}`); }
  };
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) { const z = unzipSync(bytes, { filter: f => /\.(cube|3dl|xmp|png)$/i.test(f.name) && f.originalSize < 6e7 }); for (const k in z) await one(k, z[k]); }
  else await one(file.name, bytes);
  if (!out.length && !bad.length) bad.push('No .cube, .3dl, HALD or .xmp files were found in ' + file.name);
  return { out, bad };
}
// Starter LUTs, computed here rather than downloaded
const cl = x => x < 0 ? 0 : x > 1 ? 1 : x, S = x => x * x * (3 - 2 * x), mx = (a, b, t) => a + (b - a) * t, Yl = (r, g, b) => .2126 * r + .7152 * g + .0722 * b;
const sat = (c, s) => { const y = Yl(...c); return c.map(v => y + (v - y) * s); };
const DEF = {
  'Teal and orange': (r, g, b) => { const y = Yl(r, g, b), k = S(y); return sat([mx(r - .05, r * 1.07 + .02, k), mx(g + .02, g * 1.0, k), mx(b + .07, b * .86, k)].map(v => mx(v, S(cl(v)), .35)), 1.08); },
  'Faded film': (r, g, b) => sat([r, g, b].map((v, i) => mx([.09, .085, .105][i], [.95, .94, .89][i], mx(v, S(v), .25))), .82),
  'Warm print': (r, g, b) => sat([Math.pow(r, .9) * 1.0, Math.pow(g, .97) * .985, Math.pow(b, 1.12) * .93 + .015].map(v => mx(v, S(cl(v)), .3)), 1.05),
  'Slide film': (r, g, b) => sat([r, g, b * 1.02].map(v => mx(v, S(cl(v)), .6)), 1.28),
  'Bleach bypass': (r, g, b) => { const y = Yl(r, g, b); return sat([r, g, b].map(v => { const o = y < .5 ? 2 * v * y : 1 - 2 * (1 - v) * (1 - y); return mx(v, o, .65); }), .55); },
  'Cross process': (r, g, b) => [mx(r, S(r), .8), mx(g, S(g), .5) * 1.02, .12 + b * .72],
  'Golden hour': (r, g, b) => { const y = Yl(r, g, b); return [r * 1.04 + .05 * y, g * 1.0 + .012 * y, b * (.93 - .16 * y)].map(v => mx(v, S(cl(v)), .15)); },
  'Blue night': (r, g, b) => sat([Math.pow(r, 1.18) * .84, Math.pow(g, 1.1) * .92, Math.pow(b, .95) * 1.0 + .03], .8),
  'Silver mono': (r, g, b) => { const y = cl(.34 * r + .5 * g + .16 * b), v = mx(y, S(y), .55); return [v * 1.0, v * .995, v * .985]; },
  'Soft pastel': (r, g, b) => sat([r, g, b].map(v => .07 + .91 * Math.pow(v, .82)), .8),
};
export const builtinLuts = Object.entries(DEF).map(([name, f]) => { const n = 25, data = new Float32Array(n ** 3 * 3); let k = 0; for (let b = 0; b < n; b++) for (let g = 0; g < n; g++) for (let r = 0; r < n; r++) for (const v of f(r / (n - 1), g / (n - 1), b / (n - 1))) data[k++] = cl(v); return { id: 'b:' + name, name, n, data, builtin: true }; });
