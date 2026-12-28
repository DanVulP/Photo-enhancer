// Auto enhance. A small network, trained on freely licensed photos, looks at the picture and says how its light,
// contrast, white balance and color should change. A search then moves the editor's own sliders until they do.
import { find } from './light.js';
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), PC = [1, 5, 25, 50, 75, 95, 99];
let net; const load = async () => net ||= await fetch(new URL('../models/auto-1.json', import.meta.url)).then(r => { if (!r.ok) throw new Error('the Auto model could not be downloaded'); return r.json(); });
// Sliders the search may move: name, size of one step unit, lowest, highest
const P = [['exposure', 1.5, -2.2, 2.6], ['contrast', 40, -45, 60], ['highlights', 60, -80, 40], ['shadows', 50, -40, 75], ['whites', 40, -45, 60], ['blacks', 40, -60, 45], ['temp', 40, -70, 70], ['tint', 30, -45, 45], ['vibrance', 40, -30, 55], ['saturation', 20, -25, 25], ['clarity', 25, -10, 32], ['dehaze', 40, -5, 60]];
const TOL = [.05, .04, .03, .02, .03, .035, .04, .035, .02, .02, .008, .04];
// What the network and the search measure. px is RGBA, top row first.
export function measure({ w, h, d }) {
  const n = w * h, y = new Float32Array(n), hist = new Uint32Array(1025); let sb = 0, sg = 0, sc = 0, sm = 0, sy = 0;
  for (let i = 0, j = 0; i < n; i++, j += 4) { const r = d[j] / 255, g = d[j + 1] / 255, b = d[j + 2] / 255, v = y[i] = r * .2126 + g * .7152 + b * .0722, lo = Math.min(r, g, b); hist[Math.round(v * 1024)]++; sb += b - r; sg += g - (r + b) / 2; sc += Math.max(r, g, b) - lo; sm += lo; sy += v; }
  const out = []; let k = 0, s = hist[0]; for (const p of PC) { const at = p / 100 * (n - 1); while (s <= at) s += hist[++k]; out.push((k - clamp((s - at) / hist[k], 0, 1) + .5) / 1024); }
  const m = sy / n + .02, R = 4, W = w + 1, I = new Float64Array(W * (h + 1)); for (let j = 0; j < h; j++) { let q = 0; for (let i = 0; i < w; i++) { q += y[j * w + i]; I[(j + 1) * W + i + 1] = I[j * W + i + 1] + q; } }
  let lc = 0; for (let j = 0; j < h; j++) { const a = Math.max(0, j - R), b = Math.min(h, j + R + 1); for (let i = 0; i < w; i++) { const e = Math.max(0, i - R), f = Math.min(w, i + R + 1); lc += Math.abs(y[j * w + i] - (I[b * W + f] - I[a * W + f] - I[b * W + e] + I[a * W + e]) / ((b - a) * (f - e))); } }
  out.push(sb / n / m, sg / n / m, sc / n, lc / n, sm / n); return out;
}
function features({ w, h, d }, at) {
  const f = [...at], n = w * h, c = new Float32Array(144), l = new Float32Array(24), cell = (r, b) => (clamp((r + 1.2) / 2.4 * 12, 0, 11.999) | 0) * 12 + (clamp((b + 1.2) / 2.4 * 12, 0, 11.999) | 0);
  for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) { const y0 = j * h >> 2, y1 = (j + 1) * h >> 2, x0 = i * w >> 2, x1 = (i + 1) * w >> 2, s = [0, 0, 0], N = Math.max(1, (y1 - y0) * (x1 - x0)) * 255; for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) for (let k = 0; k < 3; k++) s[k] += d[(y * w + x) * 4 + k]; f.push(s[0] / N, s[1] / N, s[2] / N); }
  for (let i = 0; i < n * 4; i += 4) { const r = d[i] / 255, g = d[i + 1] / 255, b = d[i + 2] / 255, G = Math.log(g + .02); c[cell(Math.log(r + .02) - G, Math.log(b + .02) - G)]++; l[clamp((r * .2126 + g * .7152 + b * .0722) * 24, 0, 23.999) | 0]++; }
  for (const v of c) f.push(Math.sqrt(v / n)); for (const v of l) f.push(Math.sqrt(v / n)); return f;
}
export function predict(m, f) { let x = f.map((v, i) => clamp((v - m.m[i]) / m.s[i], -5, 5)); m.l.forEach((l, q) => { const n = x.length, o = new Array(l.b.length); for (let i = 0; i < o.length; i++) { let s = l.b[i]; for (let j = 0; j < n; j++) s += l.w[i * n + j] * x[j]; o[i] = q < m.l.length - 1 ? Math.max(0, s) : s; } x = o; }); return x.map((v, i) => v * m.d[i]); }
function solve(A, b) { const n = b.length; for (let i = 0; i < n; i++) { let p = i; for (let j = i + 1; j < n; j++) if (Math.abs(A[j][i]) > Math.abs(A[p][i])) p = j; [A[i], A[p]] = [A[p], A[i]]; [b[i], b[p]] = [b[p], b[i]]; for (let j = i + 1; j < n; j++) { const k = A[j][i] / A[i][i]; if (!k) continue; for (let c = i; c < n; c++) A[j][c] -= k * A[i][c]; b[j] -= k * b[i]; } } for (let i = n - 1; i >= 0; i--) { for (let j = i + 1; j < n; j++) b[i] -= A[i][j] * b[j]; b[i] /= A[i][i]; } return b; }
// How much of the picture is sky, leaves and skin, and how its bright parts lean, to choose the color grade
function colors({ w, h, d }) {
  let sky = 0, leaf = 0, skin = 0, hiN = 0, hiC = 0, sat = 0; const n = w * h;
  for (let i = 0; i < n; i++) { const r = d[i * 4], g = d[i * 4 + 1], b = d[i * 4 + 2], M = Math.max(r, g, b), c = M - Math.min(r, g, b), v = r * .2126 + g * .7152 + b * .0722; sat += c / 255; if (v > 165) { hiN++; hiC += (r - b) / 255; } if (c < 18) continue; const u = 60 * (M === r ? ((g - b) / c + 6) % 6 : M === g ? (b - r) / c + 2 : (r - g) / c + 4), s = c / M; if (u > 185 && u < 250 && v > 70 && i < n * .7) sky++; else if (u > 62 && u < 165 && s > .15) leaf++; else if (u > 8 && u < 38 && s > .18 && s < .65 && v > 70) skin++; }
  return { sky: sky / n, leaf: leaf / n, skin: skin / n, warm: hiN ? hiC / hiN : 0, hi: hiN / n, sat: sat / n };
}
// Noise from the flattest parts of a full-size piece of the photo, in 8-bit steps
export function noise(src) {
  const S = Math.min(512, src.width, src.height), c = document.createElement('canvas'); if (S < 64) return 0; c.width = c.height = S; const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(src, (src.width - S) >> 1, (src.height - S) >> 1, S, S, 0, 0, S, S); const d = x.getImageData(0, 0, S, S).data, L = (i, j) => { const q = (j * S + i) * 4; return d[q] * .3 + d[q + 1] * .59 + d[q + 2] * .11; }, v = [];
  for (let by = 1; by + 16 < S; by += 16) for (let bx = 1; bx + 16 < S; bx += 16) { let s = 0, m = 0; for (let j = by; j < by + 15; j++) for (let i = bx; i < bx + 15; i++) { s += Math.abs(L(i - 1, j - 1) + L(i + 1, j - 1) + L(i - 1, j + 1) + L(i + 1, j + 1) - 2 * (L(i, j - 1) + L(i, j + 1) + L(i - 1, j) + L(i + 1, j)) + 4 * L(i, j)); m += L(i, j); } m /= 225; if (m > 12 && m < 243) v.push(s / 225 * Math.sqrt(Math.PI / 2) / 6); }
  if (v.length < 8) return 0; v.sort((a, b) => a - b); return v[v.length * .2 | 0];
}
// Moves the sliders until the picture measures like the goal
async function reach(shot, blank, goal, lock) { // lock keeps the white balance that is already set
  const n = P.length, at = () => ({ ...blank }), still = i => lock && (i === 6 || i === 7);
  const put = x => { const o = at(); P.forEach(([k, s, lo, hi], i) => { if (!still(i)) o[k] = clamp(x[i] * s, lo, hi); }); return o; }, res = x => { const v = measure(shot(put(x))); return [...v.map((q, i) => lock && (i === 7 || i === 8) ? 0 : (q - goal[i]) / TOL[i]), ...x.map(q => q * .55)]; }, cost = r => r.reduce((s, v) => s + (Math.abs(v) < 1.5 ? v * v : 3 * Math.abs(v) - 2.25), 0);
  let x = new Array(n).fill(0), r = res(x), c = cost(r), mu = .3;
  for (let it = 0; it < 7; it++) {
    await new Promise(q => setTimeout(q)); const J = P.map((_, i) => { if (still(i)) return r.map(() => 0); const z = [...x]; const e = x[i] > .9 ? -.12 : .12; z[i] += e; return res(z).map((v, k) => (v - r[k]) / e); }), W = r.map(v => Math.abs(v) < 1.5 ? 1 : 1.5 / Math.abs(v)); let ok = false, gain = 0;
    for (let t = 0; t < 4 && !ok; t++) { const M = P.map((_, i) => P.map((_, j) => { let s = i === j ? mu : 0; for (let k = 0; k < r.length; k++) s += J[i][k] * J[j][k] * W[k]; return s; })), g = P.map((_, i) => { let s = 0; for (let k = 0; k < r.length; k++) s -= J[i][k] * r[k] * W[k]; return s; }), st = solve(M, g), z = x.map((v, i) => clamp(v + clamp(st[i], -.8, .8), P[i][2] / P[i][1], P[i][3] / P[i][1])), q = res(z), e = cost(q); if (e < c) { gain = (c - e) / c; x = z; r = q; c = e; mu *= .4; ok = true; } else mu *= 4; }
    if (!ok || gain < .015) break;
  }
  return put(x);
}
// shot(settings) renders the photo small with those settings. Returns the slider values Auto chose.
export async function enhance(shot, blank, src) {
  const m = await load(), raw = shot({ ...blank, temp: 0, tint: 0 }), wb = measure(raw)[9] < .025 ? { temp: 0, tint: 0 } : await find(raw), base = { ...blank, ...wb }, at = () => ({ ...base }), first = shot(at()), a0 = measure(first), dl = predict(m, features(first, a0)), goal = a0.map((v, i) => v + dl[i]), mono = a0[9] < .025;
  // White balance is set first, by its own network, so this one only judges light, contrast and color. Strong color is not drained.
  goal[9] = Math.max(goal[9], a0[9] * .96); if (mono) goal[9] = a0[9];
  // White that is already blown out holds no detail, so darkening it would only turn it gray
  if (a0[4] > .9) goal[4] = Math.max(goal[4], .84); if (a0[5] > .95) goal[5] = Math.max(goal[5], .92); if (a0[6] > .97) goal[6] = Math.max(goal[6], .955);
  const y = await reach(shot, base, goal, true);
  const o = {}; for (const [k] of P) o[k] = k === 'exposure' ? Math.round(y[k] * 20) / 20 : Math.round(y[k]);
  // Color grade: warmth in the bright parts against cooler shadows, lighter when the photo already has strong color
  const q = colors(shot({ ...at(), ...o })), f = clamp(1.25 - q.sat * 1.6, .45, 1), R = Math.round;
  if (mono) { o.temp = o.tint = o.vibrance = o.saturation = 0; }
  o.grade = mono ? structuredClone(blank.grade) : [[q.leaf > .25 ? 195 : 215, R(15 * f), 0], [32, R((q.skin > .06 ? 7 : 4) * f), 0], [q.warm < -.12 ? 50 : 42, R((q.warm > .18 ? 6 : 10) * f * clamp(1.25 - q.hi * 1.6, .45, 1)), 0]]; o.gradeBal = 0;
  o.mix = Array.from({ length: 8 }, () => [0, 0, 0]); if (q.sky > .05) { const s = clamp(q.sky * 4, .4, 1); o.mix[5] = [0, R(12 * s), R(-14 * s)]; o.mix[4] = [R(6 * s), R(6 * s), R(-8 * s)]; } if (q.leaf > .08) { o.mix[3] = [0, 6, -5]; o.mix[2] = [4, 0, 0]; } if (q.skin > .06) o.mix[1] = [0, q.sat > .35 ? -6 : 0, 6];
  const s = src ? noise(src) : 0; o.nr = R(clamp((s - 2) * 7, 0, 45)); o.cnr = R(clamp((s - 1.2) * 12, 0, 60)); o.sharpen = R(clamp(28 - s * 3, 8, 28)); return o;
}

// The average color of the dark, middle and bright parts, apart from their brightness
function zones({ w, h, d }) { const z = [0, 1, 2].map(() => [0, 0, 0, 0]); for (let i = 0; i < w * h * 4; i += 4) { const y = (d[i] * .2126 + d[i + 1] * .7152 + d[i + 2] * .0722) / 255, q = z[y < .33 ? 0 : y < .66 ? 1 : 2]; for (let c = 0; c < 3; c++) q[c] += d[i + c] / 255 - y; q[3]++; } return z.map(q => q[3] > w * h * .02 ? [q[0] / q[3], q[1] / q[3], q[2] / q[3]] : null); }
// Finds slider values that give this photo the light, contrast and color mood of another one
export async function match(shot, blank, ref) {
  const a0 = measure(shot({ ...blank })), b = measure(ref), mono = b[9] < .02, pull = [.85, .85, .8, .75, .8, .85, .85, .55, .55, .75, .3, .6], y = await reach(shot, blank, a0.map((v, i) => v + (b[i] - v) * pull[i])), o = {};
  for (const [k] of P) o[k] = k === 'exposure' ? Math.round(y[k] * 20) / 20 : Math.round(y[k]); if (mono) return { ...o, temp: 0, tint: 0, bw: true };
  const m = zones(shot({ ...blank, ...o })), z = zones(ref);
  o.grade = [0, 1, 2].map(i => { if (!m[i] || !z[i]) return [0, 0, 0]; const e = [0, 1, 2].map(c => (z[i][c] - m[i][c]) * .8), lo = Math.min(...e), hi = Math.max(...e), D = hi - lo; if (D < .008) return [0, 0, 0]; const [r, g, q] = e, H = 60 * (hi === r ? ((g - q) / D + 6) % 6 : hi === g ? (q - r) / D + 2 : (r - g) / D + 4); return [Math.round(H) % 360, Math.round(clamp(D / .38 * 100, 0, 45)), 0]; }); o.gradeBal = 0; o.bw = false; return o;
}
