// Talks to the worker that runs AI Denoise, Super Resolution and the style check
let w, job; const start = () => { w = new Worker(new URL('./enhance-worker.js', import.meta.url), { type: 'module' }); w.onmessage = ({ data: d }) => { if (!job) return; if ('r' in d || 'err' in d) { const j = job; job = null; 'err' in d ? j.no(new Error(d.err)) : j.ok(d.r); } else job.on(d); }; w.onerror = () => { const j = job; job = null; w = null; j?.no(new Error('the AI tools could not start on this device')); }; };
export function work(msg, move = [], on = () => {}) { if (job) return Promise.reject(new Error('another AI tool is still running')); if (!w) start(); return new Promise((ok, no) => { job = { ok, no, on }; w.postMessage(msg, move); }); }
export const stop = () => w?.postMessage({ stop: true });
export const time = s => s < 50 ? `about ${Math.max(5, Math.ceil(s / 5) * 5)} seconds left` : `about ${Math.round(s / 60) || 1} minute${Math.round(s / 60) > 1 ? 's' : ''} left`;
