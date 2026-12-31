// OKLab (Bjorn Ottosson, public domain): a way to write colors in which equal steps look equal.
import { SPACE, between } from './color.js';
const inv = ([a, b, c, d, e, f, g, h, i]) => { const A = e * i - f * h, B = f * g - d * i, C = d * h - e * g, k = 1 / (a * A + b * B + c * C); return [A * k, (c * h - b * i) * k, (b * f - c * e) * k, B * k, (a * i - c * g) * k, (c * d - a * f) * k, C * k, (b * g - a * h) * k, (a * e - b * d) * k]; };
const mul = (a, b) => a.map((_, i) => { const r = i - i % 3, c = i % 3; return a[r] * b[c] + a[r + 1] * b[c + 3] + a[r + 2] * b[c + 6]; });
const M1 = [.4122214708, .5363325363, .0514459929, .2119034982, .6806995451, .1073969566, .0883024619, .2817188376, .6299787005], M2 = [.2104542553, .7936177850, -.0040720468, 1.9779984951, -2.4285922050, .4505937099, .0259040371, .7827717662, -.8086757660];
// The rows of M1 are made to add up to exactly 1, so that gray stays gray
for (let i = 0; i < 9; i += 3) { const s = M1[i] + M1[i + 1] + M1[i + 2]; for (let j = 0; j < 3; j++) M1[i + j] /= s; }
export const OK = { m2: M2, m2i: inv(M2) };
const whole = m => { for (let i = 0; i < 9; i += 3) { const s = m[i] + m[i + 1] + m[i + 2]; for (let j = 0; j < 3; j++) m[i + j] /= s; } return m; };
export const okIn = space => space === 'srgb' ? M1 : whole(mul(M1, between(SPACE[space].m, SPACE.srgb.m))), okOut = space => inv(okIn(space));
const lin = v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4;
export function okLab(c) { const l = c.map(lin), q = [0, 3, 6].map(i => Math.cbrt(M1[i] * l[0] + M1[i + 1] * l[1] + M1[i + 2] * l[2])); return [0, 3, 6].map(i => M2[i] * q[0] + M2[i + 1] * q[1] + M2[i + 2] * q[2]); }
const hsl = (h, s, l) => [0, 4, 2].map(o => l + s * (Math.max(0, Math.min(1, Math.abs(((h / 60 + o) % 6 + 6) % 6 - 3) - 1)) - .5) * (1 - Math.abs(2 * l - 1)));
const hue = (h, s = 1) => { const [, a, b] = okLab(hsl(h, s, .5)); return (Math.atan2(b, a) * 180 / Math.PI + 360) % 360; };
// Where the mixer's eight colors sit: red, orange, yellow, green, aqua, blue, purple, magenta
const AT = [0, 30, 60, 120, 180, 225, 275, 320]; export const HUES = AT.map(h => hue(h));
// Degrees that a hue slider turns its color, as far as the slider always did
const T = AT.map(h => [-32.4, 32.4].map(d => { const v = hue(h + d, .7) - hue(h, .7); return ((v + 540) % 360) - 180; }));
export const turnOf = (i, v) => v < 0 ? -v * T[i][0] : v * T[i][1];
