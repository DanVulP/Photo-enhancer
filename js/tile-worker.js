// One processor core working on photo tiles for Denoise, Fix blur and Super Resolution (engine: tiles-build/tiles.c)
const NAF = { denoise: [2, 2, 4, 8, 12, 2, 2, 2, 2], deblur: [1, 1, 1, 28, 1, 1, 1, 1, 1] }, idle = new Proxy({}, { get: () => () => 0 });
let E, px, kind; const mem = () => E.memory.buffer;
async function begin(m) {
  for (const f of ['tiles-fma', 'tiles']) try { const r = await fetch(new URL(`../vendor/tiles/${f}.wasm`, import.meta.url)); E = (await WebAssembly.instantiate(await r.arrayBuffer(), { env: idle, wasi_snapshot_preview1: idle })).instance.exports; break; } catch (e) { if (f === 'tiles') throw e; }
  E._initialize?.(); const best = { 4: 1e9, 6: 1e9 }; for (let i = 0; i < 6; i++) for (const p of [4, 6]) { const t = performance.now(); E.trial(p); best[p] = Math.min(best[p], performance.now() - t); } E.trial(best[4] < best[6] ? 4 : 6);
  kind = m.kind; const n = m.n, b = new Uint8Array(m.bytes), full = () => { throw new Error('not enough memory'); }; let p = kind === 'sr' ? E.sr_alloc(b.length) : E.naf_init(n, b.length, ...NAF[kind]); if (!p) full(); new Uint8Array(mem(), p >>> 0, b.length).set(b); if (kind === 'sr' && !E.sr_init(n)) full();
  px = E.pixels(n * n * (kind === 'sr' ? 8 : 1)) >>> 0; if (!px) full();
}
function tile({ rgba, w, h }) {
  new Uint8Array(mem(), px, w * h * 4).set(new Uint8Array(rgba)); E.load(kind === 'sr' ? E.sr_in() : E.naf_in(), w * h); let size = w * h * 4;
  if (kind === 'sr') { const o = E.sr_run(h, w); E.faithful(h, w, .4); E.save(o, w * h * 16); size *= 16; } else { const o = E.naf_run(); if (kind === 'deblur') { E.change(w * h); size *= 2; } else E.save(o, w * h); } return mem().slice(px, px + size);
}
self.onmessage = ({ data: { port } }) => { port.onmessage = async ({ data: m }) => { try { if (m.bytes) { await begin(m); port.postMessage({ ready: true }); } else { const r = tile(m); port.postMessage({ out: r }, [r]); } } catch (e) { port.postMessage({ err: String(e?.message || e) }); } }; };
