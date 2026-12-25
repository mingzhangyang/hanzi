// 草书 20 字试验的出图脚本。用法：node scripts/cursive-trial.mjs <输出目录>
// 需要 @napi-rs/canvas（不在 package.json 里，只用于本地出图）。
import { createCanvas } from '@napi-rs/canvas';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { createLoader, write, draw, makeHand, setCanvasFactory } from '../public/lib/hanzi.js';
import { writeCursive, ends } from '../public/lib/cursive.js';
import { thread, drawStroke } from '../public/lib/brush.js';
import { paintPaper } from '../public/lib/sheet.js';

setCanvasFactory((w, h) => createCanvas(w, h));
const out = process.argv[2] || 'out';
await mkdir(out, { recursive: true });
const data = JSON.parse(await readFile(new URL('../public/data/cursive/trial.json', import.meta.url), 'utf8'));
const dataDir = new URL('../public/data/', import.meta.url);
const loader = createLoader({ fetchChunk: async (i) => JSON.parse(await readFile(new URL(`d${String(i).padStart(2, '0')}.json`, dataDir), 'utf8')) });
const LINES = ['古人学问无遗力', '少壮工夫老始成', '飞流直下三千尺'];
const CHARS = LINES.join('');
const HAND = makeHand(5, 'junyi');
const INK = '#1a1714';
const opts = { hand: HAND, mess: 0.4, speed: 0.5, press: 0.45 };
const font = (px) => `${px}px "WenQuanYi Zen Hei", sans-serif`;

const save = async (cv, name) => { await writeFile(`${out}/${name}`, await cv.encode('png')); console.log('wrote', name); };

// 1. 楷 / 草 对照，每字三格：楷书引擎、草书骨架（中线）、草书笔刷
{
  const cell = 170, cols = 3, per = 7, W = per * cols * cell + 40, H = Math.ceil(CHARS.length / per) * (cell + 34) + 70;
  const cv = createCanvas(W, H), ctx = cv.getContext('2d');
  paintPaper(ctx, W, H, 3, 1, 'xuan');
  ctx.fillStyle = '#6b5e4e'; ctx.font = font(18);
  ctx.fillText('每字三格：现在的楷书引擎　·　草书骨架（手写控制点）　·　同一支笔刷写草书', 20, 34);
  let i = 0;
  for (const ch of CHARS) {
    const gx = 20 + (i % per) * cols * cell, gy = 56 + Math.floor(i / per) * (cell + 34);
    const kai = await loader.load(ch);
    if (kai) draw(ctx, write(kai, { ...opts, seed: 11 }), { x: gx + 10, y: gy + 10, size: cell - 20, color: INK });
    // skeleton
    const g0 = writeCursive(data[ch], { ...opts, seed: 1, mess: 0 });
    ctx.save(); ctx.translate(gx + cell + 10, gy + 10); const k = (cell - 20) / 256;
    ctx.strokeStyle = 'rgba(190,60,40,.25)'; ctx.strokeRect(0, 0, 256 * k, 256 * k);
    for (const st of g0.strokes) {
      ctx.beginPath(); st.pts.forEach((p, j) => j ? ctx.lineTo(p.x * k, p.y * k) : ctx.moveTo(p.x * k, p.y * k));
      ctx.strokeStyle = '#8a3b2a'; ctx.lineWidth = 1.4; ctx.stroke();
      const p = st.pts[0]; ctx.fillStyle = '#8a3b2a'; ctx.beginPath(); ctx.arc(p.x * k, p.y * k, 3, 0, 7); ctx.fill();
    }
    ctx.restore();
    draw(ctx, writeCursive(data[ch], { ...opts, seed: 7 }), { x: gx + 2 * cell + 10, y: gy + 10, size: cell - 20, color: INK });
    ctx.fillStyle = '#6b5e4e'; ctx.font = font(16); ctx.fillText(ch, gx + 6, gy + cell + 18);
    i++;
  }
  await save(cv, '1-对照.png');
}

// 2. 竖排三行，字与字之间按笔势牵丝
{
  const size = 190, step = size * 0.86, W = 3 * size * 1.05 + 160, H = 7 * step + 240;
  const cv = createCanvas(W, H), ctx = cv.getContext('2d');
  paintPaper(ctx, W, H, 9, 1, 'xuan');
  LINES.forEach((line, li) => {
    const x = W - 90 - (li + 1) * size * 1.05;
    let y = 90, prev = null, seed = 100 + li * 17;
    [...line].forEach((ch, j) => {
      const g = writeCursive(data[ch], { ...opts, seed: seed + j, ink: 1 - ((j % 3) * 0.32), mess: 0.5 });
      // 字的大小随笔画多少变一点，重心对齐行中线
      const big = 0.78 + 0.3 * Math.min(1, g.box.h * g.box.w / 34000) + 0.12 * Math.sin(j * 2.3 + li * 1.1);
      const scale = size * big / 256, gs = 256 * scale;
      const gx = x + size / 2 - g.box.cx * scale + Math.sin(j * 1.3 + li * 2) * 14, gy = y - g.box.y0 * scale - 4;
      draw(ctx, g, { x: gx, y: gy, size: gs, color: INK });
      const e = ends(g), map = (p) => ({ x: gx + p.x * scale, y: gy + p.y * scale });
      if (prev) {
        const a = prev.last, b = map(e.first);
        const t = thread(a, prev.dir, b, e.firstDir, Math.max(1.2, prev.w * 0.35), seed + j);
        if (t && Math.hypot(b.x - a.x, b.y - a.y) < size * 0.75 && b.y > a.y) drawStroke(ctx, t, t.pts.length, 1, 0, 0, { color: INK });
      }
      prev = { last: map(e.last), dir: e.lastDir, w: e.lastW * scale };
      y = gy + g.box.y1 * scale + size * 0.02;
    });
  });
  await save(cv, '2-整幅试写.png');
}

// 3. 同一个字写四遍
{
  const pick = '人学成流', cell = 200, W = 4 * cell + 40, H = pick.length * cell + 40;
  const cv = createCanvas(W, H), ctx = cv.getContext('2d');
  paintPaper(ctx, W, H, 4, 1, 'xuan');
  [...pick].forEach((ch, r) => { for (let s = 0; s < 4; s++) draw(ctx, writeCursive(data[ch], { ...opts, seed: 30 + s * 13, mess: 0.55, ink: 1 - s * 0.25 }), { x: 20 + s * cell + 10, y: 20 + r * cell + 10, size: cell - 20, color: INK }); });
  await save(cv, '3-同字异形.png');
}
