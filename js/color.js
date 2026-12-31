// RGB color spaces: reads the color profile inside a photo, converts pixels, and writes profiles into exported files.
// Matrices turn linear RGB into XYZ with the D50 white that color profiles use, one row after another.
export const SPACE = {
  srgb: { n: 'sRGB', m: [.4360747, .3850649, .1430804, .2225045, .7168786, .0606169, .0139322, .0971045, .7141733] },
  adobe: { n: 'Adobe RGB', m: [.6097559, .2052401, .149224, .3111242, .625656, .0632197, .0194811, .0608902, .7448387], g: 563 / 256 },
  p3: { n: 'Display P3', m: [.515102, .291965, .157153, .241182, .692236, .0665819, -.00104941, .0418818, .784378] },
};
const low = v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4, high = v => v <= .0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - .055;
const inv = ([a, b, c, d, e, f, g, h, i]) => { const A = e * i - f * h, B = f * g - d * i, C = d * h - e * g, k = 1 / (a * A + b * B + c * C); return [A * k, (c * h - b * i) * k, (b * f - c * e) * k, B * k, (a * i - c * g) * k, (c * d - a * f) * k, C * k, (b * g - a * h) * k, (a * e - b * d) * k]; };
const mul = (a, b) => a.map((_, i) => { const r = i - i % 3, c = i % 3; return a[r] * b[c] + a[r + 1] * b[c + 3] + a[r + 2] * b[c + 6]; });
export const between = (from, to) => mul(inv(to), from);
const curveOf = s => Float32Array.from({ length: 256 }, (_, i) => s.g ? (i / 255) ** s.g : low(i / 255));
export const known = k => ({ n: SPACE[k].n, m: SPACE[k].m, c: Array(3).fill(curveOf(SPACE[k])) });

// The profile's matrix and tone curves. Null when it is missing or not a plain RGB profile.
export function readIcc(b) {
  try {
    const v = new DataView(b.buffer, b.byteOffset, b.length), tx = (p, n) => String.fromCharCode(...b.subarray(p, p + n)); if (b.length < 132 || tx(16, 4) !== 'RGB ' || tx(36, 4) !== 'acsp') return null; const T = {}; for (let i = 0, n = v.getUint32(128); i < n; i++) T[tx(132 + i * 12, 4)] = v.getUint32(136 + i * 12);
    if (!['rXYZ', 'gXYZ', 'bXYZ', 'rTRC', 'gTRC', 'bTRC'].every(k => k in T)) return null; const f = p => v.getInt32(p) / 65536, X = ['rXYZ', 'gXYZ', 'bXYZ'].map(k => [0, 1, 2].map(i => f(T[k] + 8 + i * 4)));
    const c = ['rTRC', 'gTRC', 'bTRC'].map(k => { const p = T[k], n = v.getUint32(p + 8); let at; if (tx(p, 4) === 'curv') at = !n ? x => x : n === 1 ? x => x ** (v.getUint16(p + 12) / 256) : x => { const q = x * (n - 1), i = Math.min(n - 2, q | 0), y = j => v.getUint16(p + 12 + j * 2) / 65535; return y(i) + (y(i + 1) - y(i)) * (q - i); }; else if (tx(p, 4) === 'para') { const t = v.getUint16(p + 8), [g, A = 1, B = 0, C = 0, D = 0, E = 0, F = 0] = Array.from({ length: [1, 3, 4, 5, 7][t] }, (_, i) => f(p + 12 + i * 4)), pw = x => Math.max(0, A * x + B) ** g; at = [x => x ** g, x => x >= -B / A ? pw(x) : 0, x => x >= -B / A ? pw(x) + C : C, x => x >= D ? pw(x) : C * x, x => x >= D ? pw(x) + E : C * x + F][t]; } else throw 0; return Float32Array.from({ length: 256 }, (_, i) => at(i / 255)); });
    let n = ''; if (T.desc) { const p = T.desc; if (tx(p, 4) === 'desc') n = tx(p + 12, Math.min(90, v.getUint32(p + 8) - 1)); else if (tx(p, 4) === 'mluc') { const l = Math.min(120, v.getUint32(p + 20)), o = p + v.getUint32(p + 24); for (let i = 0; i < l; i += 2) n += String.fromCharCode(v.getUint16(o + i)); } }
    return { n: name(n, X), m: [0, 1, 2].flatMap(i => X.map(q => q[i])), c };
  } catch { return null; }
}
const name = (n, X) => { for (const s of Object.values(SPACE)) if ([0, 1, 2].every(i => X.every((q, j) => Math.abs(q[i] - s.m[i * 3 + j]) < .004))) return s.n; return /pro ?photo|romm/i.test(n) ? 'ProPhoto RGB' : n.replace(/[^\x20-\x7e]/g, '').trim() || 'its own color space'; };
// Whether a profile holds colors that sRGB cannot
export const isWide = p => !!p && between(p.m, SPACE.srgb.m).some((v, i) => i % 4 ? v < -.02 : v > 1.03);
export const isSrgb = p => !p || (between(p.m, SPACE.srgb.m).every((v, i) => Math.abs(v - (i % 4 ? 0 : 1)) < .012) && p.c.every(c => [32, 96, 160, 224].every(i => Math.abs(high(c[i]) * 255 - i) < 1.5)));
// Changes RGBA pixels from one profile to 'srgb' or 'p3', in place
export function convert(d, p, to) {
  const m = between(p.m, SPACE[to].m), H = 4096, up = new Uint8ClampedArray(H + 1); for (let i = 0; i <= H; i++) up[i] = high((i / H) ** 2) * 255; const [R, G, B] = p.c, e = v => v <= 0 ? 0 : v >= 1 ? 255 : up[Math.sqrt(v) * H + .5 | 0];
  for (let i = 0; i < d.length; i += 4) { const r = R[d[i]], g = G[d[i + 1]], b = B[d[i + 2]]; d[i] = e(m[0] * r + m[1] * g + m[2] * b); d[i + 1] = e(m[3] * r + m[4] * g + m[5] * b); d[i + 2] = e(m[6] * r + m[7] * g + m[8] * b); } return d;
}

/* ---------- finding the profile in a file ---------- */
const join = a => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let p = 0; for (const x of a) { o.set(x, p); p += x.length; } return o; }, enc = s => Uint8Array.from(s, c => c.charCodeAt(0)), be = (...v) => { const o = new Uint8Array(v.length * 4), w = new DataView(o.buffer); v.forEach((x, i) => w.setUint32(i * 4, x)); return o; };
const pipe = async (b, s) => new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(s)).arrayBuffer());
// Entries of a TIFF directory: tag to position of its value, type and count
function dir(v, t, at, le) { const o = {}, n = v.getUint16(at, le); for (let i = 0; i < n; i++) { const p = at + 2 + i * 12; if (p + 12 > v.byteLength) break; const y = v.getUint16(p + 2, le), c = v.getUint32(p + 4, le), z = c * ([0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8][y] || 1); o[v.getUint16(p, le)] = { at: z > 4 ? t + v.getUint32(p + 8, le) : p + 8, n: c }; } return o; }
// Cameras mark Adobe RGB photos in the camera details, often with no profile
function exifAdobe(b) { try { const v = new DataView(b.buffer, b.byteOffset, b.length), le = b[0] === 73, a = dir(v, 0, v.getUint32(4, le), le)[0x8769], e = dir(v, 0, v.getUint32(a.at, le), le), i = e[0xa005] && dir(v, 0, v.getUint32(e[0xa005].at, le), le)[1]; return v.getUint16(e[0xa001].at, le) === 2 || !!i && b[i.at] === 82 && b[i.at + 1] === 48 && b[i.at + 2] === 51; } catch { return false; } }
export async function profileOf(blob, kind) {
  try {
    const head = new Uint8Array(await blob.slice(0, 4e6).arrayBuffer()), v = new DataView(head.buffer), tx = (p, n) => String.fromCharCode(...head.subarray(p, p + n));
    if (head[0] === 0xff && head[1] === 0xd8) { const icc = []; let ad = false; for (let p = 2; p < head.length - 4 && head[p] === 0xff && head[p + 1] !== 0xda;) { const n = v.getUint16(p + 2); if (head[p + 1] === 0xe2 && tx(p + 4, 11) === 'ICC_PROFILE') icc[head[p + 16]] = head.subarray(p + 18, p + 2 + n); if (head[p + 1] === 0xe1 && tx(p + 4, 4) === 'Exif') ad = exifAdobe(head.slice(p + 10, p + 2 + n)); p += 2 + n; } if (icc.length) return readIcc(join(icc.filter(Boolean))); return ad ? { ...known('adobe'), bare: true } : null; }
    if (tx(1, 3) === 'PNG') { for (let p = 8; p < head.length - 12;) { const n = v.getUint32(p), t = tx(p + 4, 4); if (t === 'iCCP') { let q = p + 8; while (head[q]) q++; return readIcc(await pipe(head.slice(q + 2, p + 8 + n), new DecompressionStream('deflate'))); } if (t === 'IDAT') break; p += 12 + n; } return null; }
    if (tx(0, 4) === 'RIFF') { for (let p = 12; p < head.length - 8;) { const n = v.getUint32(p + 4, true); if (tx(p, 4) === 'ICCP') return readIcc(head.slice(p + 8, p + 8 + n)); p += 8 + n + (n & 1); } return null; }
    if (kind === 'tiff') { const b = new Uint8Array(await blob.arrayBuffer()), w = new DataView(b.buffer), le = b[0] === 73; let at = w.getUint32(4, le), best = null, big = -1; for (let i = 0; at && i < 20; i++) { const d = dir(w, 0, at, le), s = d[256] ? w.getUint32(d[256].at, le) : 0; if (s > big) { big = s; best = d; } at = w.getUint32(at + 2 + w.getUint16(at, le) * 12, le); } const t = best?.[34675]; return t ? readIcc(b.slice(t.at, t.at + t.n)) : null; }
    if (kind === 'psd') { let p = 26 + 4 + v.getUint32(26); const end = p + 4 + v.getUint32(p); p += 4; while (p < end && p < head.length - 12) { const id = v.getUint16(p + 4), l = head[p + 6] + 1, q = p + 6 + l + (l & 1), n = v.getUint32(q); if (id === 1039) return readIcc(head.slice(q + 4, q + 4 + n)); p = q + 4 + n + (n & 1); } return null; }
    if (tx(4, 4) === 'ftyp') { let coded = null; for (let p = 16; p < Math.min(head.length - 20, 2e5); p++) if (head[p] === 99 && tx(p, 4) === 'colr') { const t = tx(p + 4, 4); if (t === 'prof' || t === 'rICC') return readIcc(head.slice(p + 8, p - 4 + v.getUint32(p - 4))); if (t === 'nclx' && v.getUint16(p + 8) === 12) coded = known('p3'); } return coded; }
  } catch {} return null;
}

/* ---------- writing profiles ---------- */
const made = {};
export function icc(k) {
  if (made[k]) return made[k]; const s = SPACE[k], x = v => Math.round(v * 65536), xyz = (a, b, c) => join([enc('XYZ '), be(0, x(a), x(b), x(c))]), pad = b => join([b, new Uint8Array(-b.length & 3)]), title = k === 'adobe' ? 'Compatible with Adobe RGB (1998)' : s.n + (k === 'srgb' ? ' IEC61966-2.1' : '');
  const desc = join([enc('desc'), be(0, title.length + 1), enc(title + '\0'), new Uint8Array(78)]), N = s.g ? 1 : 1024, trc = new Uint8Array(12 + N * 2), w = new DataView(trc.buffer); trc.set(enc('curv')); w.setUint32(8, N); if (s.g) w.setUint16(12, 563); else for (let i = 0; i < N; i++) w.setUint16(12 + i * 2, Math.round(low(i / (N - 1)) * 65535));
  const body = { desc, cprt: join([enc('text'), be(0), enc('No copyright, use freely\0')]), wtpt: xyz(.9642, 1, .8249), rXYZ: xyz(s.m[0], s.m[3], s.m[6]), gXYZ: xyz(s.m[1], s.m[4], s.m[7]), bXYZ: xyz(s.m[2], s.m[5], s.m[8]), rTRC: trc }, tags = []; let at = 132 + 9 * 12; const parts = []; for (const t in body) { const b = pad(body[t]); tags.push([t, at, body[t].length]); if (t === 'rTRC') for (const q of ['gTRC', 'bTRC']) tags.push([q, at, body[t].length]); parts.push(b); at += b.length; }
  const h = new Uint8Array(128); h.set(be(at)); h.set(be(0x02400000), 8); h.set(enc('mntrRGB XYZ '), 12); h.set([7, 234, 0, 1, 0, 1], 24); h.set(enc('acsp'), 36); h.set(be(x(.9642), x(1), x(.8249)), 68); return made[k] = join([h, be(tags.length), ...tags.map(([t, o, n]) => join([enc(t), be(o, n)])), ...parts]);
}
const crc = b => { let c = -1; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = c >>> 1 ^ (c & 1 ? 0xedb88320 : 0); } return ~c >>> 0; };
// Kinds of file that can carry each color space
export const CARRY = { adobe: ['jpeg', 'webp', 'pdf', 'tiff', 'png', 'psd', 'webpl'], p3: ['jpeg', 'webp', 'pdf', 'tiff', 'png', 'psd', 'webpl', 'avif', 'jxl', 'jxll'] };
// Puts the profile into a finished file. TIFF and PDF are written with it from the start.
export async function tag(b, f, k, w, h) {
  const p = icc(k), v = new DataView(b.buffer, b.byteOffset, b.length);
  if (f === 'jpeg') { let at = 2; if (b[3] === 0xe0) at += 2 + v.getUint16(4); const n = p.length + 16; return join([b.subarray(0, at), new Uint8Array([0xff, 0xe2, n >> 8, n]), enc('ICC_PROFILE\0'), new Uint8Array([1, 1]), p, b.subarray(at)]); }
  if (f === 'png') { const body = join([enc('iCCP' + k + '\0\0'), await pipe(p, new CompressionStream('deflate'))]), out = [b.subarray(0, 33), be(body.length - 4), body, be(crc(body))]; for (let q = 33; q < b.length;) { const n = v.getUint32(q) + 12; if (!/iCCP|sRGB|gAMA|cHRM|cICP/.test(String.fromCharCode(...b.subarray(q + 4, q + 8)))) out.push(b.subarray(q, q + n)); q += n; } return join(out); }
  if (f === 'webp' || f === 'webpl') { const le = n => new Uint8Array([n, n >> 8, n >> 16, n >> 24]), odd = p.length & 1, id = String.fromCharCode(...b.subarray(12, 16)); let flags = 32, rest = b.subarray(12); if (id === 'VP8X') { flags |= b[20]; rest = b.subarray(30); } else if (id === 'VP8L') flags |= b[24] >> 4 & 1 ? 16 : 0; const body = join([enc('WEBPVP8X'), le(10), new Uint8Array([flags, 0, 0, 0, w - 1, w - 1 >> 8, w - 1 >> 16, h - 1, h - 1 >> 8, h - 1 >> 16]), enc('ICCP'), le(p.length), p, new Uint8Array(odd), rest]); return join([enc('RIFF'), le(body.length), body]); }
  if (f === 'psd') { const at = 30 + v.getUint32(26), n = v.getUint32(at), res = join([enc('8BIM'), new Uint8Array([4, 15, 0, 0]), be(p.length), p, new Uint8Array(p.length & 1)]); return join([b.subarray(0, at), be(n + res.length), res, b.subarray(at + 4)]); }
  if (f === 'avif' && k === 'p3') { let hit = 0; for (let q = 16; q < Math.min(b.length - 16, 4e3); q++) if (String.fromCharCode(...b.subarray(q, q + 8)) === 'colrnclx') { v.setUint16(q + 8, 12); v.setUint16(q + 10, 13); hit = 1; } if (!hit) throw new Error('AVIF could not be saved in Display P3.'); }
  return b;
}
// Notes the color space in camera details copied from the original
export function exifSpace(s, k) { try { const b = s.subarray(10), v = new DataView(b.buffer, b.byteOffset, b.length), le = b[0] === 73, a = dir(v, 0, v.getUint32(4, le), le)[0x8769], e = dir(v, 0, v.getUint32(a.at, le), le); if (e[0xa001]) v.setUint16(e[0xa001].at, k === 'srgb' ? 1 : 65535, le); const i = e[0xa005] && dir(v, 0, v.getUint32(e[0xa005].at, le), le)[1]; if (i) b.set(enc(k === 'adobe' ? 'R03' : 'R98'), i.at); } catch {} return s; }
