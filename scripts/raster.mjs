// A tiny canvas for Node with no native parts: enough of CanvasRenderingContext2D for hanzi's
// brush (paths filled nonzero, destination-out, drawImage between canvases), one ink colour
// over paper. Only for checking pictures locally: node scripts/xing-trial.mjs <out dir>.
import { deflateSync, crc32 } from 'node:zlib';

const alphaOf = (s) => { const m = /rgba?\(([^)]*)\)/.exec(String(s)); if (!m) return 1; const v = m[1].split(',').map(Number); return v.length > 3 ? v[3] : 1; };

export class RasterCanvas {
  constructor(w = 300, h = 150) { this._w = w | 0; this._h = h | 0; this.a = new Float32Array(this._w * this._h); this._ctx = null; }
  get width() { return this._w } set width(v) { this._resize(v | 0, this._h) }
  get height() { return this._h } set height(v) { this._resize(this._w, v | 0) }
  _resize(w, h) { this._w = w; this._h = h; this.a = new Float32Array(w * h) }
  getContext() { return this._ctx ||= new Ctx(this) }
  /** PNG of ink colour `ink` ([r,g,b]) over paper colour `paper`. */
  png(ink = [20, 18, 16], paper = [251, 248, 239]) {
    const W = this._w, H = this._h, raw = Buffer.alloc((W * 3 + 1) * H);
    for (let y = 0; y < H; y++) { raw[y * (W * 3 + 1)] = 0; for (let x = 0; x < W; x++) { const a = Math.min(1, this.a[y * W + x]), o = y * (W * 3 + 1) + 1 + x * 3; for (let k = 0; k < 3; k++) raw[o + k] = Math.round(paper[k] + (ink[k] - paper[k]) * a); } }
    const chunk = (t, d) => { const len = Buffer.alloc(4); len.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc32(td) >>> 0); return Buffer.concat([len, td, c]); };
    const ih = Buffer.alloc(13); ih.writeUInt32BE(W, 0); ih.writeUInt32BE(H, 4); ih[8] = 8; ih[9] = 2;
    return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ih), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
  }
}
class Ctx {
  constructor(c) { this.canvas = c; this.t = [1, 0, 0, 1, 0, 0]; this.globalAlpha = 1; this.globalCompositeOperation = 'source-over'; this.fillStyle = '#000'; this.strokeStyle = '#000'; this.paths = []; this.stack = []; this.font = ''; this.lineWidth = 1; }
  setTransform(a, b, c, d, e, f) { this.t = typeof a === 'object' ? [a.a, a.b, a.c, a.d, a.e, a.f] : [a, b, c, d, e, f] }
  getTransform() { const [a, b, c, d, e, f] = this.t; return { a, b, c, d, e, f } }
  translate(x, y) { const t = this.t; t[4] += t[0] * x + t[2] * y; t[5] += t[1] * x + t[3] * y }
  scale(x, y) { const t = this.t; t[0] *= x; t[1] *= x; t[2] *= y; t[3] *= y }
  save() { this.stack.push([this.t.slice(), this.globalAlpha, this.globalCompositeOperation, this.fillStyle]) }
  restore() { const s = this.stack.pop(); if (s) [this.t, this.globalAlpha, this.globalCompositeOperation, this.fillStyle] = s }
  _p(x, y) { const t = this.t; return [t[0] * x + t[2] * y + t[4], t[1] * x + t[3] * y + t[5]] }
  beginPath() { this.paths = [] }
  moveTo(x, y) { this.paths.push([this._p(x, y)]) }
  lineTo(x, y) { if (!this.paths.length) this.paths.push([]); this.paths.at(-1).push(this._p(x, y)) }
  closePath() {}
  rect(x, y, w, h) { this.moveTo(x, y); this.lineTo(x + w, y); this.lineTo(x + w, y + h); this.lineTo(x, y + h) }
  fillRect(x, y, w, h) { const p = this.paths; this.paths = []; this.rect(x, y, w, h); this.fill(); this.paths = p }
  clearRect(x, y, w, h) { const W = this.canvas._w, H = this.canvas._h, [px, py] = this._p(x, y); for (let j = Math.max(0, Math.floor(py)); j < Math.min(H, Math.ceil(py + h)); j++) for (let i = Math.max(0, Math.floor(px)); i < Math.min(W, Math.ceil(px + w)); i++) this.canvas.a[j * W + i] = 0 }
  strokeRect() {} stroke() {} fillText() {} measureText(s) { return { width: String(s).length * 10 } } roundRect(x, y, w, h) { this.rect(x, y, w, h) } arc() {} ellipse() {} quadraticCurveTo(a, b, x, y) { this.lineTo(x, y) } bezierCurveTo(a, b, c, d, x, y) { this.lineTo(x, y) } createLinearGradient() { return { addColorStop() {} } } createRadialGradient() { return { addColorStop() {} } } createPattern() { return null }
  fill() {
    const W = this.canvas._w, H = this.canvas._h, S = 4, edges = [];
    for (const p of this.paths) for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; if (a[1] === b[1]) continue; const up = a[1] < b[1]; edges.push(up ? [a[0], a[1], b[0], b[1], 1] : [b[0], b[1], a[0], a[1], -1]); }
    if (!edges.length) return;
    let y0 = Infinity, y1 = -Infinity; for (const e of edges) { y0 = Math.min(y0, e[1]); y1 = Math.max(y1, e[3]); }
    const r0 = Math.max(0, Math.floor(y0 * S)), r1 = Math.min(H * S - 1, Math.ceil(y1 * S));
    if (r1 < r0) return;
    edges.sort((a, b) => a[1] - b[1]);
    const cov = new Map(), act = []; let k = 0;
    for (let r = r0; r <= r1; r++) {
      const y = (r + 0.5) / S;
      while (k < edges.length && edges[k][1] <= y) act.push(edges[k++]);
      const xs = [];
      for (let i = act.length - 1; i >= 0; i--) { const e = act[i]; if (e[3] <= y) { act.splice(i, 1); continue; } if (e[1] > y) continue; xs.push([e[0] + (e[2] - e[0]) * (y - e[1]) / (e[3] - e[1]), e[4]]); }
      if (xs.length < 2) continue;
      xs.sort((a, b) => a[0] - b[0]);
      const row = Math.floor(r / S); let line = cov.get(row); if (!line) cov.set(row, line = new Float32Array(W));
      let wind = 0;
      for (let i = 0; i < xs.length - 1; i++) { wind += xs[i][1]; if (!wind) continue;
        let a = Math.max(0, xs[i][0]), b = Math.min(W, xs[i + 1][0]); if (b <= a) continue;
        const ia = Math.floor(a), ib = Math.floor(b);
        if (ia === ib) { line[ia] += (b - a) / S; continue; }
        line[ia] += (ia + 1 - a) / S; for (let x = ia + 1; x < ib; x++) line[x] += 1 / S; if (ib < W) line[ib] += (b - ib) / S;
      }
    }
    const A = this.canvas.a, ga = this.globalAlpha * alphaOf(this.fillStyle), out = this.globalCompositeOperation === 'destination-out';
    for (const [row, line] of cov) for (let x = 0; x < W; x++) { const c = Math.min(1, line[x]) * ga; if (!c) continue; const o = row * W + x; A[o] = out ? A[o] * (1 - c) : c + A[o] * (1 - c); }
  }
  drawImage(src, sx, sy, sw, sh, dx, dy, dw, dh) {
    if (dx === undefined) { if (sw === undefined) { dx = sx; dy = sy; dw = src.width; dh = src.height; } else { dx = sx; dy = sy; dw = sw; dh = sh; } sx = 0; sy = 0; sw = src.width; sh = src.height; }
    const W = this.canvas._w, H = this.canvas._h, A = this.canvas.a, ga = this.globalAlpha, t = this.t;
    const [X0, Y0] = this._p(dx, dy), [X1, Y1] = this._p(dx + dw, dy + dh), kx = sw / (X1 - X0), ky = sh / (Y1 - Y0);
    for (let y = Math.max(0, Math.floor(Y0)); y < Math.min(H, Math.ceil(Y1)); y++) for (let x = Math.max(0, Math.floor(X0)); x < Math.min(W, Math.ceil(X1)); x++) {
      const u = sx + (x + 0.5 - X0) * kx - 0.5, v = sy + (y + 0.5 - Y0) * ky - 0.5, i = Math.floor(u), j = Math.floor(v), fu = u - i, fv = v - j;
      const g = (a, b) => (a < 0 || b < 0 || a >= src.width || b >= src.height) ? 0 : src.a[b * src._w + a];
      const c = (g(i, j) * (1 - fu) * (1 - fv) + g(i + 1, j) * fu * (1 - fv) + g(i, j + 1) * (1 - fu) * fv + g(i + 1, j + 1) * fu * fv) * ga; if (!c) continue;
      const o = y * W + x; A[o] = c + A[o] * (1 - c);
    }
    void t;
  }
}
export const createRaster = (w, h) => new RasterCanvas(w, h);
