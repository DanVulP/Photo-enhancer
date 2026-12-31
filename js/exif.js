// Camera details (EXIF): finds them in a photo of any kind, and puts them into an exported file.
const SIZE = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8, 4], tx = (b, p, n) => String.fromCharCode(...b.subarray(p, p + n)), enc = s => Uint8Array.from(s, c => c.charCodeAt(0));
const join = a => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let p = 0; for (const x of a) { o.set(x, p); p += x.length; } return o; }, view = b => new DataView(b.buffer, b.byteOffset, b.length);
const be = (n, l = 4) => Uint8Array.from({ length: l }, (_, i) => n / 256 ** (l - 1 - i) & 255), le = (n, l = 4) => be(n, l).reverse();

/* ---------- reading ---------- */
// Which facts about the whole picture are kept. The others describe how the original file was stored.
const MAIN = [0x10e, 0x10f, 0x110, 0x11a, 0x11b, 0x128, 0x131, 0x132, 0x13b, 0x4746, 0x8298], SKIP = [0x927c, 0xa005, 0xea1c]; // the maker's own notes break when they are moved
const LINK = [0x8769, 0x8825];
// get(at, length) reads a piece of the file, so that a large RAW file is never read whole
async function dir(get, base, at, L) {
  const n = view(await get(base + at, 2)).getUint16(0, L); if (n > 600) return []; const b = await get(base + at + 2, n * 12), v = view(b), out = [];
  for (let i = 0; i < n && i * 12 + 12 <= b.length; i++) {
    const p = i * 12, t = v.getUint16(p, L), ty = v.getUint16(p + 2, L), c = v.getUint32(p + 4, L), z = c * (SIZE[ty] || 0); if (!z || z > 60000) continue;
    const q = z > 4 ? await get(base + v.getUint32(p + 8, L), z) : b.slice(p + 8, p + 8 + z); if (q.length < z) continue; const w = ty === 5 || ty === 10 ? 4 : SIZE[ty]; if (!L && w > 1) for (let j = 0; j < z; j += w) q.subarray(j, j + w).reverse(); out.push({ t, ty, n: c, b: q });
  } return out;
}
const num = e => e && (e.ty === 3 ? e.b[0] | e.b[1] << 8 : view(e.b).getUint32(0, true));
async function tiff(get, base = 0, whole = true) {
  const h = await get(base, 8); if (h.length < 8 || !/^(II|MM)$/.test(tx(h, 0, 2))) return null; const L = h[0] === 73, m = await dir(get, base, view(h).getUint32(4, L), L); if (!whole) return m;
  const sub = async t => { const e = m.find(q => q.t === t); return e ? await dir(get, base, num(e), L).catch(() => []) : []; }; return { main: m.filter(e => MAIN.includes(e.t)), exif: (await sub(0x8769)).filter(e => !SKIP.includes(e.t)), gps: await sub(0x8825), all: m };
}
async function boxes(get, at, end) { const o = []; while (at < end - 8) { const h = await get(at, 16), v = view(h); let n = v.getUint32(0), k = 8; if (n === 1) { n = Number(v.getBigUint64(8)); k = 16; } if (!n) n = end - at; if (n < 8) break; o.push({ t: tx(h, 4, 4), at: at + k, end: at + n }); at += n; } return o; }
// The camera details item inside a HEIC or AVIF file
async function item(get, size) {
  const meta = (await boxes(get, 0, size)).find(b => b.t === 'meta'); if (!meta) return null; const inn = await boxes(get, meta.at + 4, meta.end), inf = inn.find(b => b.t === 'iinf'), loc = inn.find(b => b.t === 'iloc'); if (!inf || !loc) return null;
  let v = view(await get(inf.at, 8)), id = null; for (const e of await boxes(get, inf.at + (v.getUint8(0) ? 8 : 6), inf.end)) { const b = await get(e.at, 16), w = view(b), s = b[0] === 3 ? 4 : 2; if (b[0] > 1 && tx(b, 4 + s + 2, 4) === 'Exif') id = s === 4 ? w.getUint32(4) : w.getUint16(4); } if (id == null) return null;
  for (const e of iloc(await get(loc.at, loc.end - loc.at)).items) if (e.id === id && e.ex[0]) { const idat = e.how === 1 ? inn.find(b => b.t === 'idat')?.at : 0, b = await get(idat + e.base + e.ex[0].at, e.ex[0].n); return b.slice(4 + view(b).getUint32(0)); } return null;
}
function iloc(b) {
  const v = view(b), ver = b[0], os = b[4] >> 4, ls = b[4] & 15, bs = b[5] >> 4, is = ver ? b[5] & 15 : 0, rd = s => { const x = s === 8 ? Number(v.getBigUint64(p)) : s === 4 ? v.getUint32(p) : s === 2 ? v.getUint16(p) : 0; p += s; return x; }; let p = 6; const n = rd(ver === 2 ? 4 : 2), items = [];
  for (let i = 0; i < n; i++) { const e = { id: rd(ver === 2 ? 4 : 2), how: ver ? rd(2) & 15 : 0, ref: rd(2), base: rd(bs), ex: [] }; for (let j = rd(2); j > 0; j--) { rd(is); e.ex.push({ at: rd(os), n: rd(ls) }); } items.push(e); } return { ver, items };
}
// Returns {tags, block}. block is the original piece of data, kept as it is where the original has one of its own
export async function find(blob, kind) {
  const get = async (a, n) => new Uint8Array(await blob.slice(a, a + n).arrayBuffer()), of = async b => b?.length > 16 ? { block: b, tags: await tiff(async (a, n) => b.slice(a, a + n)) } : null;
  const jpeg = async at => { for (let p = at + 2, i = 0; i < 60; i++) { const h = await get(p, 10), n = h[2] << 8 | h[3]; if (h[0] !== 255 || h[1] === 0xda || h.length < 10) return null; if (h[1] === 0xe1 && tx(h, 4, 4) === 'Exif') return of(await get(p + 10, n - 8)); p += 2 + n; } return null; };
  try {
    const h = await get(0, 128), v = view(h), s = tx(h, 0, 16);
    if (h[0] === 255 && h[1] === 0xd8) return await jpeg(0);
    if (s.startsWith('FUJIFILM')) return await jpeg(v.getUint32(84));
    if (tx(h, 1, 3) === 'PNG') { for (let p = 8; p < blob.size;) { const c = await get(p, 8), n = view(c).getUint32(0); if (tx(c, 4, 4) === 'eXIf') return of(await get(p + 8, n)); p += n + 12; } return null; }
    if (s.startsWith('RIFF')) { for (let p = 12; p < blob.size;) { const c = await get(p, 8), n = view(c).getUint32(4, true); if (tx(c, 0, 4) === 'EXIF') { const b = await get(p + 8, n); return of(tx(b, 0, 4) === 'Exif' ? b.slice(6) : b); } p += 8 + n + (n & 1); } return null; }
    if (s.startsWith('8BPS')) { let p = 30 + v.getUint32(26); const end = p + 4 + view(await get(p, 4)).getUint32(0); p += 4; while (p < end) { const c = await get(p, 300), l = c[6] + 1, q = 6 + l + (l & 1), n = view(c).getUint32(q); if (view(c).getUint16(4) === 1058) return of(await get(p + q + 4, n)); p += q + 4 + n + (n & 1); } return null; }
    if (tx(h, 4, 4) === 'JXL ') { const b = (await boxes(get, 0, blob.size)).find(q => q.t === 'Exif'); if (!b) return null; const d = await get(b.at, b.end - b.at); return of(d.slice(4 + view(d).getUint32(0))); }
    if (tx(h, 4, 4) === 'ftyp') {
      if (tx(h, 8, 3) !== 'crx') return of(await item(get, blob.size)); const moov = (await boxes(get, 0, blob.size)).find(b => b.t === 'moov'), out = { main: [], exif: [], gps: [] };
      for (const u of await boxes(get, moov.at, moov.end)) if (u.t === 'uuid') for (const c of await boxes(get, u.at + 16, u.end)) { const k = { CMT1: 'main', CMT2: 'exif', CMT4: 'gps' }[c.t]; if (k) out[k] = (await tiff(get, c.at, false) || []).filter(e => k === 'main' ? MAIN.includes(e.t) : !SKIP.includes(e.t)); } return { tags: out };
    }
    if (/^(II|MM)/.test(s)) { if (h[2] === 0x55) { const m = await dir(get, 0, v.getUint32(4, true), true).catch(() => []), L = await jpg(get, v); if (L) { const j = await jpeg(L); if (j?.tags) return { tags: j.tags }; } } const t = await tiff(get); return t && (t.main.length || t.exif.length) ? { tags: t } : null; }
  } catch {} return null;
}
// Panasonic keeps the details inside a JPEG in the RAW file
async function jpg(get, v) { const at = v.getUint32(4, true), n = view(await get(at, 2)).getUint16(0, true), b = await get(at + 2, n * 12), w = view(b); for (let i = 0; i < n; i++) if (w.getUint16(i * 12, true) === 0x2e) return w.getUint32(i * 12 + 8, true); return 0; }
// What LibRaw knows about the photo, for RAW kinds whose details cannot be read directly
export function known(m) {
  if (!m?.camera_model) return null; const s = (t, v) => v ? [{ t, ty: 2, n: v.length + 1, b: enc(v + '\0') }] : [], r = (t, v) => v > 0 && isFinite(v) ? [{ t, ty: 5, n: 1, b: join(v < 1 && t === 0x829a ? [le(1000), le(Math.round(1000 / v))] : [le(Math.round(v * 1000)), le(1000)]) }] : [], d = m.timestamp instanceof Date && m.timestamp > 1e11 ? m.timestamp.toISOString().slice(0, 19).replace('T', ' ').replace(/-/g, ':') : '';
  return { main: [...s(0x10f, m.camera_make), ...s(0x110, m.camera_model), ...s(0x132, d), ...s(0x13b, (m.artist || '').trim())], exif: [...r(0x829a, m.shutter), ...r(0x829d, m.aperture), ...(m.iso_speed > 0 && m.iso_speed < 65536 ? [{ t: 0x8827, ty: 3, n: 1, b: le(m.iso_speed, 2) }] : []), ...s(0x9003, d), ...r(0x920a, m.focal_len)], gps: [] };
}

/* ---------- writing ---------- */
const short = (t, v) => ({ t, ty: 3, n: 1, b: le(v, 2) }), long = (t, v) => ({ t, ty: 4, n: 1, b: le(v) }), even = n => n + (n & 1), room = es => 6 + es.length * 12 + es.reduce((s, e) => s + (e.b.length > 4 ? even(e.b.length) : 0), 0);
function put(es, at) { es = [...es].sort((a, b) => a.t - b.t); const o = new Uint8Array(room(es)), v = view(o); let x = 6 + es.length * 12; v.setUint16(0, es.length, true); es.forEach((e, i) => { const p = 2 + i * 12; v.setUint16(p, e.t, true); v.setUint16(p + 2, e.ty, true); v.setUint32(p + 4, e.n, true); if (e.b.length > 4) { v.setUint32(p + 8, at + x, true); o.set(e.b, x); x += even(e.b.length); } else o.set(e.b, p + 8); }); return o; }
// The directories of a TIFF file, placed at `at`. own: what the file itself needs to say
export function dirs(tags, at, own, { space, w, h }) {
  const main = [...own, ...(tags?.main || []).filter(e => !own.some(o => o.t === e.t))]; if (!tags) return put(main, at);
  const exif = [...tags.exif.filter(e => ![0xa001, 0xa002, 0xa003].includes(e.t)), short(0xa001, space === 'srgb' ? 1 : 65535), long(0xa002, w), long(0xa003, h)], gps = tags.gps; if (!exif.some(e => e.t === 0x9000)) exif.push({ t: 0x9000, ty: 7, n: 4, b: enc('0232') });
  const a = at + room([...main, long(LINK[0], 0), ...(gps.length ? [long(LINK[1], 0)] : [])]), b = a + room(exif); return join([put([...main, long(LINK[0], a), ...(gps.length ? [long(LINK[1], b)] : [])], at), put(exif, a), ...(gps.length ? [put(gps, b)] : [])]);
}
// A block for other kinds of file. The original block is used where there is one, with what changed corrected
export function block(found, to, limit = 65000) {
  if (!found) return null; const { space, w, h } = to;
  if (found.block && found.block.length < limit) try {
    const b = found.block.slice(), v = view(b), L = b[0] === 73, set = (at, f) => { const n = v.getUint16(at, L); for (let i = 0; i < n; i++) { const p = at + 2 + i * 12; f(v.getUint16(p, L), p); } return at + 2 + n * 12; }, val = (p, x) => v.getUint16(p + 2, L) === 3 ? v.setUint16(p + 8, x, L) : v.setUint32(p + 8, x, L); let ex = 0, inter = 0;
    const next = set(v.getUint32(4, L), (t, p) => { if (t === 0x112) val(p, 1); if (t === 0x8769) ex = v.getUint32(p + 8, L); });
    if (ex) set(ex, (t, p) => { if (t === 0xa001) val(p, space === 'srgb' ? 1 : 65535); if (t === 0xa002) val(p, w); if (t === 0xa003) val(p, h); if (t === 0xa005) inter = v.getUint32(p + 8, L); }); if (inter) set(inter, (t, p) => { if (t === 1) b.set(enc(space === 'adobe' ? 'R03' : 'R98'), p + 8); });
    // The small preview still shows the photo before editing, so it is taken out
    const one = v.getUint32(next, L); if (one) { let at = 0, n = 0; set(one, (t, p) => { if (t === 0x201) at = v.getUint32(p + 8, L); if (t === 0x202) n = v.getUint32(p + 8, L); }); if (at && n) b.fill(0, at, at + n); v.setUint32(next, 0, L); } return b;
  } catch {}
  if (!found.tags) return null; return join([new Uint8Array([73, 73, 42, 0, 8, 0, 0, 0]), dirs(found.tags, 8, [short(0x112, 1)], to)]);
}
let T; const crc = b => { T ||= Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ n >>> 1 : n >>> 1; return n; }); let c = -1; for (let i = 0; i < b.length; i++) c = T[(c ^ b[i]) & 255] ^ c >>> 8; return ~c >>> 0; };
export const chunk = (t, d) => { const b = join([enc(t), d]); return [be(d.length), b, be(crc(b))]; };
export const HOLDS = ['jpeg', 'webp', 'webpl', 'png', 'tiff', 'psd', 'avif', 'jxl', 'jxll'];
const box = (t, ...d) => { const b = join(d); return join([be(b.length + 8), enc(t), b]); };
// Puts the block into a finished file. TIFF is written with its details from the start.
export function add(b, f, x, w, h) {
  const v = view(b);
  if (f === 'jpeg') return join([b.subarray(0, 2), new Uint8Array([255, 0xe1]), be(x.length + 8, 2), enc('Exif\0\0'), x, b.subarray(2)]);
  if (f === 'png') return join([b.subarray(0, 33), ...chunk('eXIf', x), b.subarray(33)]);
  if (f === 'psd') { const at = 30 + v.getUint32(26), res = join([enc('8BIM'), be(1058, 2), new Uint8Array(2), be(x.length), x, new Uint8Array(x.length & 1)]); return join([b.subarray(0, at), be(v.getUint32(at) + res.length), res, b.subarray(at + 4)]); }
  if (f === 'webp' || f === 'webpl') { let body = b.subarray(12); if (tx(b, 12, 4) !== 'VP8X') { const al = tx(b, 12, 4) === 'VP8L' && b[24] >> 4 & 1 ? 16 : 0; body = join([enc('VP8X'), le(10), new Uint8Array([al, 0, 0, 0]), le(w - 1, 3), le(h - 1, 3), body]); } else body = body.slice(); body[8] |= 8; const all = join([enc('WEBP'), body, enc('EXIF'), le(x.length), x, new Uint8Array(x.length & 1)]); return join([enc('RIFF'), le(all.length), all]); }
  if (f === 'jxl' || f === 'jxll') { const e = box('Exif', be(0), x); if (b[0] === 255 && b[1] === 10) return join([box('JXL ', new Uint8Array([13, 10, 0x87, 10])), box('ftyp', enc('jxl '), be(0), enc('jxl ')), e, box('jxlc', b)]); const at = 12 + v.getUint32(12); return join([b.subarray(0, at), e, b.subarray(at)]); }
  if (f === 'avif') return avif(b, x);
  return b;
}
function avif(b, x) {
  const v = view(b), kids = (a, e) => { const o = []; while (a < e - 7) { const n = v.getUint32(a); if (n < 8) throw 0; o.push({ t: tx(b, a + 4, 4), a, at: a + 8, end: a + n }); a += n; } return o; }, top = kids(0, b.length), meta = top.find(q => q.t === 'meta'), inn = kids(meta.at + 4, meta.end), of = t => inn.find(q => q.t === t), L = iloc(b.subarray(of('iloc').at, of('iloc').end)), main = v.getUint16(of('pitm').at + 4), id = Math.max(...L.items.map(i => i.id)) + 1, inf = of('iinf'), n = v.getUint16(inf.at + 4);
  if (b[inf.at] || b[of('pitm').at]) throw 0; const data = join([be(0), x]);
  const make = shift => { const loc = box('iloc', new Uint8Array([1, 0, 0, 0, 0x44, 0]), be(L.items.length + 1, 2), ...[...L.items, { id, how: 0, ex: [{ at: b.length + 8, n: data.length }] }].map(i => join([be(i.id, 2), be(i.how, 2), be(0, 2), be(i.ex.length, 2), ...i.ex.map(e => join([be((i.base || 0) + e.at + (i.how ? 0 : shift)), be(e.n)]))])));
    const link = join([be(2 + 2 + 2 + 8), enc('cdsc'), be(id, 2), be(1, 2), be(main, 2)]), ref = of('iref'), out = inn.map(q => q.t === 'iloc' ? loc : q.t === 'iinf' ? box('iinf', be(0), be(n + 1, 2), b.subarray(inf.at + 6, inf.end), box('infe', new Uint8Array([2, 0, 0, 1]), be(id, 2), be(0, 2), enc('Exif'), new Uint8Array(1))) : q.t === 'iref' ? box('iref', b.subarray(q.at, q.end), link) : b.subarray(q.a, q.end)); if (!ref) out.push(box('iref', be(0), link)); return box('meta', b.subarray(meta.at, meta.at + 4), ...out); };
  const grown = make(0).length - (meta.end - meta.a); return join([b.subarray(0, meta.a), make(grown), b.subarray(meta.end), box('mdat', data)]);
}
