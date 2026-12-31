// Talks to the worker that runs AI Denoise, Super Resolution and the style check
let w, job, team = []; const free = () => { for (const t of team) t.terminate(); team = []; };
// The tile workers are started from the page, one per processor core, and talk to the AI worker directly
const hire = n => { free(); for (let i = 0; i < n; i++) { const t = new Worker(new URL('./tile-worker.js', import.meta.url), { type: 'module' }), c = new MessageChannel(); t.onerror = () => w?.postMessage({ lost: i }); t.postMessage({ port: c.port1 }, [c.port1]); w.postMessage({ port: c.port2, i }, [c.port2]); team.push(t); } };
const start = () => { w = new Worker(new URL('./enhance-worker.js', import.meta.url), { type: 'module' }); w.onmessage = ({ data: d }) => { if ('need' in d) return hire(d.need); if (!job) return; if ('r' in d || 'err' in d) { const j = job; job = null; 'err' in d ? j.no(new Error(d.err)) : j.ok(d.r); } else job.on(d); }; w.onerror = () => { const j = job; job = null; w = null; free(); j?.no(new Error('the AI tools could not start on this device')); }; };
export function work(msg, move = [], on = () => {}) { if (job) return Promise.reject(new Error('another AI tool is still running')); if (!w) start(); return new Promise((ok, no) => { job = { ok, no, on }; w.postMessage(msg, move); }); }
export const stop = () => w?.postMessage({ stop: true });
export const time = s => s < 50 ? `about ${Math.max(5, Math.ceil(s / 5) * 5)} seconds left` : `about ${Math.round(s / 60) || 1} minute${Math.round(s / 60) > 1 ? 's' : ''} left`;
