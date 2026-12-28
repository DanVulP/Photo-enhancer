// White balance. Settings are relative to daylight at 5200K: one step of Temperature is .9 mired, so the slider can show
// the color temperature of the light, and a small network can work out which light a photo was taken in.
const DAY = 1e6 / 5200, clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const TEMP = [-200, 100], kelvin = t => Math.round(1e6 / (DAY - .9 * t) / 50) * 50, steps = k => clamp(Math.round((DAY - 1e6 / k) / .9), ...TEMP);
// Light sources: name, color temperature, tint that takes out their green or pink
export const LIGHTS = [['Daylight', 5200, 0], ['Cloudy', 6000, 0], ['Shade', 8000, -6], ['Flash', 5400, 0], ['Fluorescent', 4200, 38], ['Tungsten', 3000, 30], ['Street lamp', 2700, 42]].map(([n, k, tint]) => ({ n, k, temp: n === 'Daylight' ? 0 : steps(k), tint }));
export function describe(temp, tint) {
  if (Math.abs(temp) < 12 && Math.abs(tint) < 14) return ''; const k = kelvin(temp), what = tint > 24 && temp > -90 ? 'fluorescent or green light' : k < 3600 ? 'warm lamp light' : k < 4700 ? 'warm light' : k > 7000 ? 'blue shade' : k > 5700 ? 'cloudy light' : 'light with a color tint';
  return `${what}, about ${k}K`;
}
const lin = c => (c /= 255) <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4;
// Temperature and tint that turn this color gray. rgb is 0 to 255.
export function neutral(r, g, b) { [r, g, b] = [r, g, b].map(v => Math.log(lin(v) + 1e-4)); const T = (b - r) / .92, t = (g - r - .42 * T) / .3; return { temp: Math.round(clamp(T * 100, ...TEMP)), tint: Math.round(clamp(t * 100, -100, 100)) }; }

let net; const load = async () => net ||= await fetch(new URL('../models/light-1.json', import.meta.url)).then(r => { if (!r.ok) throw new Error('the white balance model could not be downloaded'); return r.json(); }).then(j => { const b = atob(j.d), q = Uint8Array.from(b, c => c.charCodeAt(0)), v = new Int16Array(q.buffer); let p = 0; return j.l.map(l => { const n = l.n.reduce((a, e) => a * e, 1), w = Float32Array.from(v.subarray(p, p + n), e => e * l.s); p += n; const B = Float32Array.from(v.subarray(p, p + l.n[0]), e => e * l.z); p += l.n[0]; return { ...l, w, b: B }; }); });
// 3x3 or 1x1 convolution, channels first
function conv(x, c, S, l) {
  const [o, , k] = l.n, st = l.t, p = k >> 1, R = Math.ceil(S / st), y = new Float32Array(o * R * R), dw = l.g > 1;
  for (let a = 0; a < o; a++) { const Y = y.subarray(a * R * R, (a + 1) * R * R); Y.fill(l.b[a]);
    for (let i = dw ? a : 0, e = dw ? a + 1 : c; i < e; i++) for (let u = 0; u < k; u++) for (let v = 0; v < k; v++) { const w = l.w[(a * (dw ? 1 : c) + (dw ? 0 : i)) * k * k + u * k + v], X = i * S * S;
      for (let j = 0; j < R; j++) { const m = j * st + u - p; if (m < 0 || m >= S) continue; const q = X + m * S + v - p; for (let h = 0; h < R; h++) { const f = h * st + v - p; if (f >= 0 && f < S) Y[j * R + h] += w * x[q + h * st]; } } } if (l.r) for (let i = 0; i < Y.length; i++) if (Y[i] < 0) Y[i] = 0; }
  return y;
}
function shrink({ w, h, d }, S) {
  const o = new Float32Array(3 * S * S), cut = (n, i) => [i * n / S, (i + 1) * n / S];
  for (let j = 0; j < S; j++) { const [y0, y1] = cut(h, j); for (let i = 0; i < S; i++) { const [x0, x1] = cut(w, i); let r = 0, g = 0, b = 0, n = 0; for (let y = y0 | 0; y < y1; y++) for (let x = x0 | 0; x < x1; x++) { const a = (Math.min(y + 1, y1) - Math.max(y, y0)) * (Math.min(x + 1, x1) - Math.max(x, x0)), q = (y * w + x) * 4; r += d[q] * a; g += d[q + 1] * a; b += d[q + 2] * a; n += a; } const q = j * S + i; o[q] = r / n / 255; o[q + S * S] = g / n / 255; o[q + 2 * S * S] = b / n / 255; } }
  return o;
}
export function run(L, a, S = 64) {
  const n = S * S; let x = new Float32Array(6 * n), c = 6; for (let i = 0; i < n; i++) { let m = 0; for (let k = 0; k < 3; k++) { x[k * n + i] = a[k * n + i] * 2 - 1; m += x[(k + 3) * n + i] = Math.log(a[k * n + i] + .03); } for (let k = 3; k < 6; k++) x[k * n + i] -= m / 3; }
  let i = 0; for (; L[i].k === 'c'; i++) { x = conv(x, c, S, L[i]); c = L[i].n[0]; S = Math.ceil(S / L[i].t); }
  const w = conv(x, c, S, L[i++]), N = S * S, top = Math.max(...w); let s = 0; for (let j = 0; j < N; j++) s += w[j] = Math.exp(w[j] - top); let f = new Float32Array(2 * c); for (let k = 0; k < c; k++) for (let j = 0; j < N; j++) { f[k] += x[k * N + j] * w[j] / s; f[k + c] += x[k * N + j] / N; }
  for (; i < L.length; i++) { const l = L[i], o = l.b.slice(); for (let a = 0; a < o.length; a++) { for (let j = 0; j < f.length; j++) o[a] += l.w[a * f.length + j] * f[j]; if (l.r) o[a] = Math.max(0, o[a]); } f = o; } return f;
}
// Looks at the photo and returns the temperature and tint it needs. px is RGBA, unedited color.
export async function find(px) {
  const a = shrink(px, 64), n = 4096; let c = 0; for (let i = 0; i < n; i++) c += Math.max(a[i], a[i + n], a[i + 2 * n]) - Math.min(a[i], a[i + n], a[i + 2 * n]); if (c / n < .02) return { temp: 0, tint: 0 }; // black and white
  const f = run(await load(), a), t = clamp(Math.round(f[0] * 100), ...TEMP), g = clamp(Math.round(f[1] * 100), -100, 100); return { temp: Math.abs(t) < 4 ? 0 : t, tint: Math.abs(g) < 4 ? 0 : g };
}
