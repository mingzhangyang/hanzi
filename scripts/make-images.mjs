// Draws the site icons and the social sharing image with the hanzi module itself.
// Needs a canvas for Node, installed without saving:
//   npm install --no-save @napi-rs/canvas && node scripts/make-images.mjs
import { createCanvas } from '@napi-rs/canvas';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { createLoader, setCanvasFactory, write, draw, measure } from '../public/lib/hanzi.js';

setCanvasFactory((w, h) => createCanvas(w, h));
const pub = new URL('../public/', import.meta.url);
const loader = createLoader({ fetchChunk: async (i) => JSON.parse(await readFile(new URL(`data/d${String(i).padStart(2, '0')}.json`, pub), 'utf8')) });
const HAND = 20261223, RED = '#c8321f', PAPER = '#fbf8f0', INK = '#141210';

async function glyph(ch, seed, opts = {}) {
  return write(await loader.load(ch), { seed, hand: HAND, form: 0.6, press: 0.55, speed: 0.35, ...opts });
}
// Place a character so its ink box is centred in the square (x, y, size).
function drawCentred(ctx, g, x, y, size, color, alpha) {
  const b = measure(g), k = size / 256;
  draw(ctx, g, { x: x + size / 2 - ((b.x0 + b.x1) / 2) * k, y: y + size / 2 - ((b.y0 + b.y1) / 2) * k, size, color, alpha });
}

// Icons: a red seal with 字 written in white.
await mkdir(new URL('icons/', pub), { recursive: true });
const zi = await glyph('字', 7, { press: 0.7 });
for (const [name, px, round] of [['favicon-32.png', 32, 0.18], ['icon-192.png', 192, 0.18], ['icon-512.png', 512, 0.18], ['apple-touch-icon.png', 180, 0]]) {
  const c = createCanvas(px, px), x = c.getContext('2d');
  x.fillStyle = RED;
  x.beginPath(); x.roundRect(0, 0, px, px, px * round); x.fill();
  drawCentred(x, zi, px * 0.1, px * 0.1, px * 0.8, '#ffffff', 1);
  await writeFile(new URL(`icons/${name}`, pub), c.toBuffer('image/png'));
}
// Maskable icon: the seal fills the square and the character keeps to the safe centre.
{
  const px = 512, c = createCanvas(px, px), x = c.getContext('2d');
  x.fillStyle = RED; x.fillRect(0, 0, px, px);
  drawCentred(x, zi, px * 0.2, px * 0.2, px * 0.6, '#ffffff', 1);
  await writeFile(new URL('icons/icon-maskable-512.png', pub), c.toBuffer('image/png'));
}

// Sharing image, 1200 x 630: the title on the left, a vertical piece on the right.
{
  const W = 1200, H = 630, c = createCanvas(W, H), x = c.getContext('2d');
  x.fillStyle = PAPER; x.fillRect(0, 0, W, H);
  const title = '有个性的汉字';
  for (let i = 0; i < title.length; i++) drawCentred(x, await glyph(title[i], 100 + i, { press: 0.65 }), 70 + i * 96, 150, 104, INK);
  const sub = '每写一遍都不一样';
  for (let i = 0; i < sub.length; i++) drawCentred(x, await glyph(sub[i], 200 + i, { press: 0.45 }), 76 + i * 56, 300, 52, '#5d5850');
  x.fillStyle = RED; x.beginPath(); x.roundRect(76, 420, 64, 64, 6); x.fill();
  drawCentred(x, await glyph('印', 9, { press: 0.6 }), 80, 424, 56, '#ffffff', 1);
  // 静夜思, four columns right to left
  const cols = ['床前明月光', '疑是地上霜', '举头望明月', '低头思故乡'];
  for (let col = 0; col < cols.length; col++) for (let i = 0; i < 5; i++) {
    const ch = cols[col][i];
    drawCentred(x, await glyph(ch, 300 + col * 10 + i), 1056 - col * 112, 42 + i * 110, 104, INK);
  }
  await writeFile(new URL('og.png', pub), c.toBuffer('image/png'));
}
console.log('icons and og.png written to public/');
