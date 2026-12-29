// Whether this browser can hold colors beyond sRGB, as Display P3
let ok; export const canWide = () => ok ??= (() => { try { const c = document.createElement('canvas'); c.width = c.height = 1; return c.getContext('2d', { colorSpace: 'display-p3' }).getContextAttributes().colorSpace === 'display-p3' && 'unpackColorSpace' in WebGL2RenderingContext.prototype && 'drawingBufferColorSpace' in WebGL2RenderingContext.prototype; } catch { return false; } })();
// A canvas that holds sRGB, or Display P3 when wide
export function sheet(w, h, wide) { const c = document.createElement('canvas'); c.width = w; c.height = h; if (wide) { c.getContext('2d', { colorSpace: 'display-p3' }); c.wide = true; } return c; }
