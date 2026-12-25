// 描帖自检：用笔刷写一个草书字，再把这张图描回骨架，看描得准不准。
// 用法：node scripts/trace-check.mjs <输出目录> [字...]
// 也可以描一张真的字图：node scripts/trace-check.mjs <输出目录> --image 图.png
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { draw, setCanvasFactory } from '../public/lib/hanzi.js';
import { writeCursive } from '../public/lib/cursive.js';
import { traceImage } from '../public/lib/trace.js';
import { paintPaper } from '../public/lib/sheet.js';

setCanvasFactory((w, h) => createCanvas(w, h));
const [out = 'out', ...rest] = process.argv.slice(2);
await mkdir(out, { recursive: true });
const data = JSON.parse(await readFile(new URL('../public/data/cursive/trial.json', import.meta.url), 'utf8'));
const S = 320, cell = 260;
const font = (px) => `${px}px "WenQuanYi Zen Hei", sans-serif`;

const sources = [];
if (rest[0] === '--image') {
  const im = await loadImage(await readFile(rest[1]));
  const c = createCanvas(im.width, im.height); c.getContext('2d').drawImage(im, 0, 0);
  sources.push({ name: rest[1].split('/').pop(), canvas: c });
} else {
  for (const ch of rest.length ? rest.join('') : '人学成流直遗') {
    const c = createCanvas(S, S), x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, S, S);
    draw(x, writeCursive(data[ch], { hand: 5, style: 'junyi', seed: 21, mess: 0.4 }), { x: 20, y: 20, size: S - 40, color: '#111' });
    sources.push({ name: ch, canvas: c, truth: data[ch] });
  }
}
const W = 4 * cell + 20, H = sources.length * (cell + 30) + 20, cv = createCanvas(W, H), ctx = cv.getContext('2d');
paintPaper(ctx, W, H, 2, 1, 'xuan');
const colors = ['#c0392b', '#2471a3', '#1e8449', '#b9770e', '#7d3c98', '#117a65', '#a04000'];
sources.forEach((s, r) => {
  const y = 10 + r * (cell + 30), img = s.canvas.getContext('2d').getImageData(0, 0, s.canvas.width, s.canvas.height);
  const t0 = Date.now(), res = traceImage(img), ms = Date.now() - t0;
  // 1 原图
  ctx.drawImage(s.canvas, 10, y, cell, cell * s.canvas.height / s.canvas.width);
  // 2 细化中线
  const sk = createCanvas(res.width, res.height), sx = sk.getContext('2d'), id = sx.createImageData(res.width, res.height);
  for (let i = 0; i < res.mask.length; i++) { const v = res.skel && res.skel[i] ? [200, 30, 30, 255] : res.mask[i] ? [215, 215, 215, 255] : [255, 255, 255, 255]; id.data.set(v, i * 4); }
  sx.putImageData(id, 0, 0); ctx.drawImage(sk, 10 + cell, y, cell, cell * res.height / res.width);
  // 3 提出的笔势和控制点
  const k = cell / 256; ctx.save(); ctx.translate(10 + 2 * cell, y);
  res.strokes.forEach((st, i) => {
    ctx.strokeStyle = ctx.fillStyle = colors[i % colors.length]; ctx.lineWidth = 1.6; ctx.beginPath();
    st.forEach(([px, py], j) => (j ? ctx.lineTo(px * k, py * k) : ctx.moveTo(px * k, py * k))); ctx.stroke();
    st.forEach(([px, py, p, c]) => { ctx.beginPath(); ctx.arc(px * k, py * k, c ? 4 : 2.5, 0, 7); ctx.fill(); });
    ctx.font = font(13); ctx.fillText(String(i + 1), st[0][0] * k - 12, st[0][1] * k - 4);
  });
  ctx.restore();
  // 4 用描出的骨架重写
  if (res.strokes.length) draw(ctx, writeCursive(res.strokes, { hand: 5, style: 'junyi', seed: 3, mess: 0.3 }), { x: 10 + 3 * cell, y, size: cell, color: '#1a1714' });
  ctx.fillStyle = '#6b5e4e'; ctx.font = font(14);
  ctx.fillText(`${s.name}　描出 ${res.strokes.length} 笔${s.truth ? `（原 ${s.truth.length} 笔）` : ''}，${res.strokes.reduce((a, b) => a + b.length, 0)} 个控制点，${ms} ms`, 14, y + cell + 20);
});
await writeFile(`${out}/描帖自检.png`, await cv.encode('png'));
console.log('wrote 描帖自检.png');
