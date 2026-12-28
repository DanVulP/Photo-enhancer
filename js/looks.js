// Ready-made looks, made for this app. Each one is a set of slider values, so it can be adjusted afterwards.
const L = [[0, 0], [1, 1]], cv = (m, r = L, g = L, b = L) => [m, r, g, b], fade = (lo, hi) => [[0, lo], [.25, .25 + lo * .3], [.75, .75], [1, hi]], S = k => [[0, 0], [.25, .25 - k], [.75, .75 + k], [1, 1]];
const mix = o => Array.from({ length: 8 }, (_, i) => o[i] || [0, 0, 0]); // red, orange, yellow, green, aqua, blue, purple, magenta
export const LOOKS = [
  ['Film', [
    ['Soft film', { contrast: -6, highlights: -25, shadows: 18, saturation: -8, grain: 18, curve: cv(fade(.06, .97)), grade: [[190, 10, 0], [35, 5, 0], [45, 12, 0]], mix: mix({ 3: [12, -18, 0], 5: [-8, -8, 0] }) }],
    ['Golden film', { temp: 14, contrast: 10, highlights: -20, vibrance: 14, grain: 16, curve: cv(fade(.04, .98)), grade: [[28, 12, 0], [38, 8, 0], [46, 20, 0]], mix: mix({ 1: [0, 8, 4], 2: [-10, 10, 4], 3: [-18, -12, 0] }) }],
    ['Rich slide film', { contrast: 24, vibrance: 22, blacks: -14, highlights: -18, curve: cv(S(.03)), mix: mix({ 0: [0, 14, -4], 5: [0, 16, -14], 4: [6, 8, -6] }), grain: 8 }],
    ['Vintage fade', { contrast: -14, saturation: -20, temp: 8, grain: 24, curve: cv(fade(.11, .92), [[0, .03], [1, 1]], L, [[0, .05], [1, .94]]), vignette: -10 }],
    ['Party flash', { exposure: .25, contrast: 26, whites: 18, highlights: 10, blacks: -16, saturation: 6, temp: -6, tint: 5, sharpen: 25, vignette: -24, grain: 10 }]]],
  ['Moody', [
    ['Moody', { exposure: -.3, contrast: 18, highlights: -40, shadows: -15, saturation: -18, temp: -8, vignette: -30, grade: [[205, 28, 0], [30, 0, 0], [40, 14, 0]] }],
    ['Deep forest', { exposure: -.2, contrast: 14, highlights: -35, dehaze: 8, vignette: -20, mix: mix({ 2: [28, -25, -10], 3: [22, -35, -18], 1: [-6, 6, 4] }), grade: [[165, 16, 0], [0, 0, 0], [42, 14, 0]] }],
    ['Espresso', { temp: 16, saturation: -26, contrast: 14, highlights: -28, blacks: 8, clarity: 6, grade: [[25, 24, -4], [28, 14, 0], [40, 14, 0]], mix: mix({ 5: [0, -40, -10], 3: [0, -40, -5] }) }],
    ['Teal and orange', { contrast: 16, vibrance: 14, highlights: -20, grade: [[190, 30, -4], [25, 6, 0], [35, 20, 0]], mix: mix({ 1: [-4, 14, 6], 4: [0, 10, -6], 5: [-22, 6, -8], 3: [20, -20, -6] }) }],
    ['Cinema', { contrast: 8, highlights: -38, shadows: 12, saturation: -10, curve: cv(fade(.045, .95)), grade: [[210, 18, 0], [30, 4, 0], [48, 14, 0]], vignette: -16, grain: 8 }]]],
  ['Bright', [
    ['Bright and airy', { exposure: .45, highlights: -45, shadows: 45, blacks: 15, vibrance: 18, temp: 6, contrast: -8 }],
    ['Pastel dream', { exposure: .35, contrast: -22, highlights: -20, shadows: 35, blacks: 22, saturation: -14, clarity: -8, grade: [[300, 10, 4], [0, 0, 0], [200, 8, 0]], mix: mix({ 5: [-10, 0, 14], 3: [10, -14, 12], 0: [6, -8, 10] }) }],
    ['Clean', { exposure: .15, contrast: 10, whites: 14, highlights: -18, shadows: 16, saturation: -6, vibrance: 12, sharpen: 20 }],
    ['Vanilla', { exposure: .3, temp: 12, contrast: -12, saturation: -22, highlights: -24, shadows: 24, grade: [[40, 10, 0], [42, 8, 0], [48, 14, 0]] }],
    ['Punchy', { contrast: 28, clarity: 22, vibrance: 30, blacks: -12, whites: 10 }]]],
  ['Travel and season', [
    ['Landscape', { highlights: -50, shadows: 35, clarity: 25, dehaze: 22, vibrance: 35, texture: 20, sharpen: 30 }],
    ['Coast', { exposure: .15, highlights: -35, shadows: 20, temp: -4, vibrance: 22, dehaze: 8, mix: mix({ 4: [-8, 20, 6], 5: [-18, 12, 4], 1: [0, 6, 6], 2: [-8, 0, 8] }), grade: [[195, 10, 0], [0, 0, 0], [45, 12, 0]] }],
    ['Golden hour', { temp: 22, tint: 4, highlights: -30, shadows: 14, vibrance: 16, grade: [[260, 8, 0], [30, 10, 0], [42, 26, 0]], mix: mix({ 1: [0, 10, 6], 2: [-12, 10, 6] }) }],
    ['Autumn', { temp: 12, contrast: 10, vibrance: 16, highlights: -20, mix: mix({ 2: [-30, 12, 0], 3: [-55, -5, -4], 1: [-6, 16, 0] }), grade: [[20, 10, 0], [0, 0, 0], [42, 14, 0]] }],
    ['Winter', { temp: -14, exposure: .15, highlights: -22, whites: 10, saturation: -12, clarity: 10, grade: [[215, 18, 0], [210, 5, 0], [200, 8, 0]], mix: mix({ 5: [0, 8, 6], 1: [0, 10, 4] }) }],
    ['Night city', { highlights: -35, shadows: 25, temp: -18, vibrance: 28, dehaze: 12, cnr: 35, nr: 20, contrast: 12 }]]],
  ['People and rooms', [
    ['Portrait', { shadows: 18, highlights: -20, texture: -22, clarity: -8, vibrance: 12, temp: 5 }],
    ['Warm skin', { temp: 8, highlights: -24, shadows: 14, texture: -12, contrast: 6, mix: mix({ 0: [10, -8, 4], 1: [2, 4, 10], 3: [0, -25, 0] }), grade: [[28, 8, 0], [30, 8, 0], [42, 10, 0]] }],
    ['Quiet neutral', { saturation: -30, contrast: 6, highlights: -18, shadows: 10, clarity: 4, temp: 3, curve: cv(fade(.03, .97)) }],
    ['Bright room', { exposure: .35, highlights: -55, shadows: 48, whites: 12, clarity: 8, temp: -3, vibrance: 10, mix: mix({ 2: [0, -25, 8], 1: [0, -10, 6] }) }],
    ['Matte', { blacks: 45, contrast: -10, saturation: -15, curve: [[[0, .08], [.25, .25], [.75, .76], [1, .95]], L, L, L] }]]],
  ['Artistic', [
    ['HDR look', { highlights: -80, shadows: 70, whites: 14, blacks: -14, clarity: 42, texture: 22, dehaze: 14, vibrance: 28, sharpen: 25 }],
    ['High contrast', { contrast: 48, whites: 16, blacks: -26, clarity: 12, vibrance: 8 }],
    ['Cross-processed', { contrast: 18, saturation: 8, curve: cv(L, S(.06), [[0, 0], [.3, .27], [.7, .77], [1, 1]], [[0, .14], [.5, .5], [1, .84]]), grade: [[175, 10, 0], [0, 0, 0], [58, 16, 0]] }],
    ['Fine art', { contrast: -8, highlights: -30, saturation: -24, clarity: -6, vignette: -26, grain: 10, curve: cv(fade(.05, .92)), grade: [[35, 12, 0], [40, 8, 0], [48, 12, 0]] }],
    ['Muted', { saturation: -42, contrast: -4, highlights: -22, shadows: 14, curve: cv(fade(.04, .96)), grade: [[205, 8, 0], [0, 0, 0], [40, 6, 0]] }],
    ['Neon glow', { exposure: -.15, contrast: 22, blacks: -16, vibrance: 45, dehaze: 10, clarity: -10, temp: -14, tint: 16, grade: [[265, 30, 0], [310, 12, 0], [185, 14, 0]], mix: mix({ 0: [-14, 20, 6], 5: [8, 20, 4], 7: [0, 25, 8], 4: [0, 20, 8] }) }],
    ['Pop art', { contrast: 38, saturation: 45, vibrance: 40, whites: 18, blacks: -14, clarity: 18, sharpen: 20 }],
    ['Low-key', { exposure: -.75, contrast: 26, highlights: -10, shadows: -40, blacks: -22, saturation: -12, vignette: -45, clarity: 10 }]]],
  ['Black and white', [
    ['Strong mono', { bw: true, contrast: 35, clarity: 30, grain: 25, vignette: -18 }],
    ['Soft mono', { bw: true, contrast: -6, highlights: -20, shadows: 22, grain: 12, curve: cv(fade(.05, .97)) }],
    ['Gritty film mono', { bw: true, contrast: 26, clarity: 18, texture: 14, grain: 55, blacks: -18, whites: 12 }],
    ['Film noir', { bw: true, exposure: -.35, contrast: 52, shadows: -35, blacks: -22, whites: 16, clarity: 14, vignette: -48, grain: 22 }]]]];
export const look = n => LOOKS.flatMap(g => g[1]).find(l => l[0] === n);
