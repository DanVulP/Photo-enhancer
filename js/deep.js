// Camera RAW at full depth: 16-bit light values, with what lies above white kept for the Highlights and Exposure sliders.
// 16-bit floating point numbers, as the graphics chip reads them
const F = new Float32Array(1), I = new Uint32Array(F.buffer);
export const half = v => { F[0] = v; const x = I[0] + 0x1000, e = (x >> 23 & 255) - 112; return e <= 0 ? Math.round(Math.max(0, v) * 16777216) : e > 30 ? 0x7bff : e << 10 | x >> 13 & 1023; };
const back = h => (h >> 10 ? (1 + (h & 1023) / 1024) * 2 ** ((h >> 10) - 15) : h / 16777216);
// The curve and the brightness are the ones LibRaw uses for its 8-bit pictures, so a photo opens looking the same: one part in a hundred lies above white
const curve = x => x < .018053968510807 ? 4.5 * x : 1.09929682680944 * x ** .45 - .09929682680944;
// s: linear 16-bit RGB. It is changed in place into floating point, which saves memory
export function deepen(s, W, H, ch) {
  const n = W * H; if (ch !== 3 || s.length < n * 3) return null; let white = 0, end = 0;
  for (let c = 0; c < 3; c++) { const h = new Uint32Array(8192); for (let i = c, e = n * 3; i < e; i += 3) h[s[i] >> 3]++; let v = 8192, t = 0; while (--v > 32) if ((t += h[v]) > n * .01) break; white = Math.max(white, v); v = 8192; t = 0; while (--v > 32) if ((t += h[v]) > n * 1e-5) break; end = Math.max(end, v + 1); }
  white *= 8; const top = Math.min(16, Math.max(1, curve(end * 8 / white))), to = new Uint16Array(65536); for (let i = 0; i < 65536; i++) to[i] = half(Math.min(top, curve(i / white)));
  for (let i = 0, e = n * 3; i < e; i++) s[i] = to[s[i]]; return { data: s, w: W, h: H, top };
}
// The same photo with 8 bits, for the tools that look at the picture
export function plain8(d) { const n = d.w * d.h, o = new Uint8ClampedArray(n * 4), to = new Uint8Array(65536); for (let i = 0; i < 0x7c00; i++) to[i] = Math.floor(Math.min(1, back(i)) * 255 + .5); for (let i = 0, k = 0, s = d.data; k < n * 4; i += 3, k += 4) { o[k] = to[s[i]]; o[k + 1] = to[s[i + 1]]; o[k + 2] = to[s[i + 2]]; o[k + 3] = 255; } return o; }
// Makes the photo smaller by averaging, for devices that cannot edit it at full size
export function less(d, w, h) {
  const W = d.w, H = d.h, o = new Uint16Array(w * h * 3), row = new Float64Array(w * 3), sum = new Float64Array(w * 3), at = new Float32Array(0x7c00); for (let i = 0; i < 0x7c00; i++) at[i] = back(i);
  const kx = W / w, ky = H / h; let y = 0, left = ky; const line = j => { row.fill(0); for (let x = 0; x < w; x++) { const a = x * kx, b = Math.min(W, a + kx); for (let i = a | 0; i < b; i++) { const f = Math.min(b, i + 1) - Math.max(a, i), p = (j * W + i) * 3; for (let c = 0; c < 3; c++) row[x * 3 + c] += at[d.data[p + c]] * f; } } };
  for (let j = 0; j < H && y < h; j++) { line(j); let has = 1; while (has > 1e-9 && y < h) { const f = Math.min(has, left); for (let i = 0; i < sum.length; i++) sum[i] += row[i] * f; has -= f; left -= f; if (left < 1e-7 || (j === H - 1 && has <= 1e-9)) { for (let i = 0; i < sum.length; i++) o[y * w * 3 + i] = half(sum[i] / (kx * (ky - Math.max(0, left)))); sum.fill(0); y++; left = ky; } } }
  return { data: o, w, h, top: d.top };
}
