// 行书规则版 20 字试验的出图脚本。用法：node scripts/xing-trial.mjs <输出目录> [字] [行书化 0..1]
// 不需要装任何东西：用 scripts/raster.mjs 这个纯 JS 的小画布出 PNG。
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { createRaster } from './raster.mjs';
import { createLoader, write, draw, measure, makeHand, setCanvasFactory } from '../public/lib/hanzi.js';
import { writeXing, writeXingTraced } from '../public/lib/xing.js';

setCanvasFactory(createRaster);
const out = process.argv[2] || 'out';
const CHARS = process.argv[3] || '永之不以人神日月山水心和清流有年自生其也';
const run = +(process.argv[4] ?? 0.75);
await mkdir(out, { recursive: true });
const dataDir = new URL('../public/data/', import.meta.url);
const loader = createLoader({ fetchChunk: async (i) => JSON.parse(await readFile(new URL(`d${String(i).padStart(2, '0')}.json`, dataDir), 'utf8')) });
const centred = (ctx, g, x, y, size) => { const b = measure(g), s = size * Math.min(1, 250 / Math.max(b.w, b.h)), k = s / 256; draw(ctx, g, { x: x + size / 2 - ((b.x0 + b.x1) / 2) * k, y: y + size / 2 - ((b.y0 + b.y1) / 2) * k, size: s }); };

// 每字一列：楷书引擎，行书规则版写三遍
const traced = JSON.parse(await readFile(new URL('xing/traced.json', dataDir), 'utf8'));
const cell = 150, per = 10, rows = Math.ceil([...CHARS].length / per), seeds = [3, 9, 21];
const cv = createRaster(per * cell, rows * (seeds.length + 2) * cell), ctx = cv.getContext('2d');
let i = 0;
for (const ch of CHARS) {
  const s = await loader.load(ch); if (!s) { i++; continue; }
  const x = (i % per) * cell, y = Math.floor(i / per) * (seeds.length + 2) * cell;
  centred(ctx, write(s, { seed: 3, hand: makeHand(5, 'junyi'), speed: 0.5 }), x + 8, y + 8, cell - 16);
  seeds.forEach((sd, j) => centred(ctx, writeXing(s, { seed: sd, hand: 5, run }), x + 8, y + (j + 1) * cell + 8, cell - 16));
  if (traced[ch]) centred(ctx, writeXingTraced(traced[ch], { seed: 3, hand: 5 }), x + 8, y + (seeds.length + 1) * cell + 8, cell - 16);
  i++;
}
await writeFile(`${out}/xing-trial.png`, cv.png());
console.log(`wrote ${out}/xing-trial.png（每组第一行楷书引擎，中间三行是行书规则版写三遍，最后一行是描帖版）`);
