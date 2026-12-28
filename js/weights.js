// Model weights are kept as base64 text in .json files, one string each
export async function weights(name, parts, onProgress = () => {}) {
  const out = []; let got = 0;
  for (let i = 1; i <= parts; i++) {
    const r = await fetch(new URL(`../models/${name}-${i}.json`, import.meta.url)); if (!r.ok) throw new Error('the model could not be downloaded');
    const rd = r.body.getReader(), td = new TextDecoder(); let s = '';
    for (;;) { const { done, value } = await rd.read(); if (done) break; s += td.decode(value, { stream: true }); got += value.length; onProgress(got); }
    const b = atob(JSON.parse(s)[0]); s = ''; const u = new Uint8Array(b.length); for (let k = 0; k < b.length; k++) u[k] = b.charCodeAt(k); out.push(u);
  }
  if (out.length === 1) return out[0]; const all = new Uint8Array(out.reduce((n, u) => n + u.length, 0)); let p = 0; for (const u of out) { all.set(u, p); p += u.length; } return all;
}
