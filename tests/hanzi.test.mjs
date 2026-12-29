// Run with: node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createLoader, write, measure, makeHand, chunkOf, setCanvasFactory, STYLES } from '../public/lib/hanzi.js';
import { readCharacter } from '../public/lib/structure.js';
import { composeSheet, composeColumns, drawColumns, readText, FORMATS, PAPERS, wearOn } from '../public/lib/sheet.js';

const dataDir = new URL('../public/data/', import.meta.url);
const loader = createLoader({
  fetchChunk: async (i) => JSON.parse(await readFile(new URL(`d${String(i).padStart(2, '0')}.json`, dataDir), 'utf8')),
});

test('loads a character and returns strokes with measured widths', async () => {
  const s = await loader.load('永');
  assert.equal(s.length, 5);
  assert.equal(s[0].fw.length, 13);
  assert.ok(s.every((st) => st.every(([x, y]) => x >= 0 && x <= 255 && y >= 0 && y <= 255)));
});

test('a character missing from the data gives null', async () => {
  assert.equal(await loader.load('A'), null);
});

test('loadMany keeps order and fetches each chunk once', async () => {
  let fetched = 0;
  const counting = createLoader({ fetchChunk: async (i) => { fetched++; return JSON.parse(await readFile(new URL(`d${String(i).padStart(2, '0')}.json`, dataDir), 'utf8')); } });
  const text = '春风春风';
  const got = await counting.loadMany(text);
  assert.equal(got.length, 4);
  assert.deepEqual(got[0], got[2]);
  assert.equal(fetched, new Set([...text].map(chunkOf)).size);
});

test('the same seed and hand give the same writing', async () => {
  const s = await loader.load('想');
  const a = write(s, { seed: 7, hand: 42 });
  const b = write(s, { seed: 7, hand: 42 });
  assert.deepEqual(a.strokes, b.strokes);
  assert.deepEqual(a.box, b.box);
});

test('another seed gives a different writing of the same character', async () => {
  const s = await loader.load('想');
  const a = write(s, { seed: 7, hand: 42 });
  const b = write(s, { seed: 8, hand: 42 });
  assert.notDeepEqual(a.strokes[0].pts, b.strokes[0].pts);
});

test('writing does not change the loaded strokes', async () => {
  const s = await loader.load('明');
  const before = JSON.stringify(s);
  write(s, { seed: 3, hand: 3, form: 1, lr: 1, gap: 1 });
  assert.equal(JSON.stringify(s), before);
});

test('every point is finite and the ink stays near the box for all tools and extremes', async () => {
  const strokes = await loader.loadMany('三春里書事永国想地前乡望');
  for (const s of strokes) for (const tool of ['brush', 'pen']) for (const v of [0, 1]) {
    const g = write(s, { seed: 11, hand: 5, tool, mess: v, form: v, speed: v, press: v, side: v, lr: v * 2 - 1, gap: v * 2 - 1 });
    for (const st of g.strokes) for (const p of st.pts) assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.w) && p.w > 0);
    const m = measure(g);
    assert.ok(m.x0 > -75 && m.x1 < 331 && m.y0 > -75 && m.y1 < 345, `ink out of range: ${JSON.stringify(m)}`);
  }
});

test('a hand is stable for its seed', () => {
  assert.deepEqual(makeHand(99), makeHand(99));
  assert.notDeepEqual(makeHand(99), makeHand(100));
});

test('strokes are read as the segments a calligrapher would name', async () => {
  const kinds = async (c) => readCharacter(await loader.load(c)).map((s) => s.segs.map((g) => g.kind).join('')).join(' ');
  assert.equal(await kinds('永'), 'd hvg hp p n');       // 点 横折钩 横撇 撇 捺
  assert.equal(await kinds('日'), 'v hv h h');           // the turning stroke of a box ends without a hook
  assert.equal(await kinds('月'), 'p hvg h h');
  assert.equal(await kinds('心'), 'd cg d d');           // 卧钩 is one curve and a hook
  assert.equal(await kinds('九'), 'p hcg');
  assert.equal(await kinds('之'), 'd hp n');
});

test('each style stands apart in weight or proportion', async () => {
  const s = await loader.load('春'), look = {};
  for (const id of Object.keys(STYLES)) {
    let w = 0, n = 0, ratio = 0;
    for (let seed = 1; seed <= 6; seed++) { const g = write(s, { seed, hand: seed, style: id }); for (const st of g.strokes) for (const p of st.pts) { w += p.w; n++; } ratio += g.box.w / g.box.h / 6; }
    look[id] = { w: w / n, ratio };
  }
  assert.ok(look.shoujin.w < look.junyi.w * 0.75 && look.xionghou.w > look.junyi.w * 1.15, JSON.stringify(look));
  assert.ok(look.xianjun.ratio < look.junyi.ratio * 0.95 && look.pumao.ratio > look.junyi.ratio * 1.1, JSON.stringify(look));
});

test('a box stays closed however it is written', async () => {
  // 口: the left upright and the turning stroke start at one corner; the closing stroke meets the upright's foot
  const s = await loader.load('口');
  for (let seed = 1; seed <= 40; seed++) {
    const g = write(s, { seed, hand: seed, mess: 1, form: 1, gap: 1 }), [a, b, c] = g.strokes;
    const gap = (p, q) => Math.min(...q.pts.map((v) => Math.hypot(v.x - p.x, v.y - p.y) - v.w / 2 - p.w / 2));
    assert.ok(gap(b.pts[0], a) < 12, `corner open, seed ${seed}`);
    assert.ok(gap(c.pts[0], a) < 12, `foot open, seed ${seed}`);
  }
});

const sheetOf = async (text, opts = {}) => {
  const fill = async (t) => { const q = readText(t), st = await loader.loadMany(q.map((c) => c.c).join('')); return q.map((c, i) => ({ ...c, strokes: st[i] })); };
  return composeSheet({ chars: await fill(text), sign: await fill(opts.sign ?? '冬夜试笔'), seal: await fill('个性'), lead: await fill('自在') }, { hand: makeHand(opts.hand ?? 5, opts.style), seed: 1, width: 640, ...opts });
};
const POEM = '床前明月光，疑是地上霜。举头望明月，低头思故乡。';
const inkOf = (it) => it.g.strokes.flatMap((s) => s.pts.map((p) => [p.x * it.sc + it.ox, p.y * it.sc + it.oy, p.w / 2 * it.sc]));

test('punctuation is left out and ends a phrase', () => {
  const q = readText(POEM);
  assert.equal(q.length, 20);
  assert.deepEqual(q.map((c, i) => (c.stop ? i : -1)).filter((i) => i >= 0), [4, 9, 14, 19]);
});

test('a sheet keeps every character, on the paper, for every format and style', async () => {
  for (const [i, format] of Object.keys(FORMATS).entries()) for (const style of Object.keys(STYLES)) {
    const s = await sheetOf(POEM, { format, style, seed: i + 3 });
    assert.equal(s.items.length, 20);
    for (const it of [...s.items, ...s.sign]) for (const [x, y, r] of inkOf(it)) assert.ok(x - r > 0 && x + r < s.W && y - r > 0 && y + r < s.H, `${it.c} leaves the paper: ${format} ${style}`);
    for (const q of s.seals) assert.ok(q.x >= 0 && q.y >= 0 && q.x + q.w <= s.W && q.y + q.h <= s.H, `seal off the paper: ${format} ${style}`);
    if (format !== 'auto') assert.ok(Math.abs(s.H / s.W / FORMATS[format].ratio - 1) < 0.12, `${format} ${style}: ${s.H / s.W}`);
  }
});

test('columns run from right to left and give way to each other', async () => {
  // height by height, the ink of a column stays clear of the ink of the column on its right
  let crossed = 0, bands = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const s = await sheetOf(POEM, { seed, hand: seed, style: seed % 2 ? 'pumao' : 'diedang', space: 1, vary: 1 }), cols = [];   // wide characters, columns at their closest
    s.items.forEach((it, i) => { if (!i || it.y0 < s.items[i - 1].y0) cols.push([]); cols.at(-1).push(it); });
    const edges = cols.map((c) => { const m = new Map(); for (const it of c) for (const [x, y, r] of inkOf(it)) { const b = Math.round(y / 6), e = m.get(b) ?? [1e9, -1e9]; m.set(b, [Math.min(e[0], x - r), Math.max(e[1], x + r)]); } return m; });
    for (let j = 1; j < cols.length; j++) {
      assert.ok(cols[j][0].ax < cols[j - 1][0].ax);
      for (const [b, [, right]] of edges[j]) { const e = edges[j - 1].get(b); if (e) { bands++; if (right > e[0]) crossed++; } }
    }
  }
  assert.ok(bands > 1000);
  assert.equal(crossed, 0, `${crossed} of ${bands} bands run into the next column`);
});

test('the same seed composes the same sheet; the same character is written differently in it', async () => {
  const a = await sheetOf(POEM), b = await sheetOf(POEM);
  assert.deepEqual(a.items.map((i) => [i.ox, i.oy, i.sc]), b.items.map((i) => [i.ox, i.oy, i.sc]));
  const moons = a.items.filter((i) => i.c === '月');
  assert.equal(moons.length, 2);
  assert.notDeepEqual(moons[0].g.strokes[0].pts, moons[1].g.strokes[0].pts);
});

test('odd sheets still compose: one character, no signature, characters the data lacks', async () => {
  for (const [text, opts] of [['福', {}], ['一', { sign: '' }], ['A春B', { sign: 'X' }], ['山高水长'.repeat(30), { format: 'scroll' }]]) {
    const s = await sheetOf(text, opts);
    assert.ok(Number.isFinite(s.W) && Number.isFinite(s.H) && s.H > 0 && s.H < s.W * 6, text);
    assert.equal(s.items.length, [...text].length);
  }
});

test('小楷: horizontals grow from a point, no threads, and only on request', async () => {
  const s = await loader.load('三');
  for (let seed = 1; seed <= 12; seed++) for (const st of write(s, { seed, hand: seed, style: 'xiaokai' }).strokes) {
    const at = (f) => st.pts[Math.round((st.body - 1) * f)].w;
    assert.ok(at(0) < at(0.5) * 0.45 && at(0.5) < at(0.85), `not a wedge: ${at(0)} ${at(0.5)} ${at(0.85)}`);
    assert.equal(st.pts.length, st.body);
  }
  // a seed keeps meaning the same person: the small script is never drawn by chance
  for (let seed = 0; seed < 400; seed++) assert.notEqual(makeHand(seed).style, 'xiaokai');
  assert.equal(makeHand(7, 'xiaokai').style, 'xiaokai');
});

test('ruled paper: every character keeps to its lane, inside the border, in every format', async () => {
  for (const [i, format] of Object.keys(FORMATS).entries()) for (const style of ['xiaokai', 'pumao', 'diedang', 'xianjun']) for (const text of [POEM, '宁静致远', '福']) {
    const s = await sheetOf(text, { format, style, seed: i * 7 + 2, grid: true, vary: 1, sway: 1 }), G = s.grid, name = `${format} ${style} ${text}`;
    const xs = [G.x1, ...G.lines, G.x0], lane = xs[0] - xs[1];
    for (let j = 1; j < xs.length; j++) assert.ok(Math.abs(xs[j - 1] - xs[j] - lane) < 0.01 || (j === xs.length - 1 && j <= 3 && xs[j - 1] - xs[j] > lane * 0.5), `uneven lanes: ${name}`);
    for (const it of [...s.items, ...s.sign]) {
      const q = inkOf(it), l = Math.min(...q.map(([x, , r]) => x - r)), r = Math.max(...q.map(([x, , w]) => x + w)), k = xs.findIndex((x) => x < (l + r) / 2);
      assert.ok(r < xs[k - 1] + lane * 0.02 && l > xs[k] - lane * 0.02, `${it.c} leaves its lane: ${name}`);
      for (const [, y, w] of q) assert.ok(y - w > G.y0 && y + w < G.y1, `${it.c} crosses the ruling: ${name}`);
    }
    for (const q of s.seals) {
      assert.ok(q.x > G.x0 && q.y > G.y0 && q.x + q.w < G.x1 + G.frame && q.y + q.h < G.y1, `seal on the border: ${name}`);
      for (const it of [...s.items, ...s.sign]) for (const [x, y] of inkOf(it)) assert.ok(!(x > q.x + 1 && x < q.x + q.w - 1 && y > q.y + 1 && y < q.y + q.h - 1), `seal over ${it.c}: ${name}`);
    }
  }
});

test('writing, labels and seals can be read on every paper, with the brush and with the pen', async () => {
  // contrast as WCAG measures it: 3 is the least for large letters
  const light = (c) => { const v = (c[0] === '#' ? [1, 3, 5].map((k) => parseInt(c.slice(k, k + 2), 16)) : c.match(/\d+/g).map(Number)).map((x) => (x /= 255) <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4); return v[0] * 0.2126 + v[1] * 0.7152 + v[2] * 0.0722; };
  const contrast = (a, b) => { const [hi, lo] = [light(a), light(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };
  for (const tool of ['brush', 'pen']) for (const paper of Object.keys(PAPERS)) {
    const s = await sheetOf(POEM, { paper, style: 'xiaokai', options: { tool, speed: 1 } });
    for (const it of [...s.items, ...s.sign]) assert.ok(contrast(it.o.color, PAPERS[paper].base) >= 3, `${it.c} hard to read: ${tool} on ${paper}, ${it.o.color}`);
  }
  // the seal must not sink into a red paper
  for (const [k, p] of Object.entries(PAPERS)) assert.ok(contrast(p.seal, p.base) >= 2.2, `the seal is lost on ${k}`);
  assert.equal((await sheetOf(POEM, { paper: 'nonsense' })).paper, 'xuan');
});

test('碑拓: carved strokes never run dry, only the brush is worn, and the layout is that of any other paper', async () => {
  const options = { speed: 1 }, [stone, plain] = await Promise.all(['stele', 'xuan'].map((paper) => sheetOf(POEM, { paper, style: 'diedang', options })));
  const inks = (s) => s.items.flatMap((it) => it.g.strokes.flatMap((st) => st.pts.map((p) => p.ink)));
  assert.ok(inks(stone).every((v) => v === 1) && inks(plain).some((v) => v < 0.7));
  assert.deepEqual([stone.W, stone.H, stone.seals.length], [plain.W, plain.H, plain.seals.length]);
  assert.deepEqual(stone.items.map((it) => [it.c, it.ox, it.oy, it.sc]), plain.items.map((it) => [it.c, it.ox, it.oy, it.sc]));
  for (const it of [...stone.items, ...stone.sign]) assert.ok(it.o.chip > 0, `${it.c} is not worn`);
  for (const k of Object.keys(PAPERS)) { assert.equal(wearOn(k, 'pen'), 0); assert.equal(wearOn(k, 'brush') > 0, k === 'stele'); }
});

const columnsOf = async (text, opts = {}) => {
  const lines = await Promise.all(text.split('\n').map(async (l) => { const q = readText(l), st = await loader.loadMany(q.map((c) => c.c).join('')); return q.map((c, i) => ({ ...c, strokes: st[i] })); }));
  return composeColumns(lines, { hand: makeHand(5, opts.style ?? 'junyi'), size: 50, ...opts });
};
// characters of a piece column by column, from the right
const read = (p) => { const cols = []; p.items.forEach((it, i) => { if (!i || it.y0 < p.items[i - 1].y0) cols.push([]); cols.at(-1).push(it); }); return cols; };

test('given lines stay lines, from right to left, close to their ink', async () => {
  for (const style of Object.keys(STYLES)) {
    const p = await columnsOf(POEM.replace(/，|。/g, '\n').trim(), { style });
    assert.deepEqual(read(p).map((c) => c.map((it) => it.c).join('')), ['床前明月光', '疑是地上霜', '举头望明月', '低头思故乡'], style);
    const pts = p.items.flatMap(inkOf), near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${style}: ${a} ${b}`);
    near(Math.min(...pts.map(([x, , r]) => x - r)), 0); near(Math.min(...pts.map(([, y, r]) => y - r)), 0);
    near(Math.max(...pts.map(([x, , r]) => x + r)), p.w); near(Math.max(...pts.map(([, y, r]) => y + r)), p.h);
  }
});

test('size sets the characters, and scales the whole piece with them', async () => {
  const a = await columnsOf('明月松间照\n清泉石上流', { size: 100 }), b = await columnsOf('明月松间照\n清泉石上流', { size: 200 });
  const mean = a.items.reduce((t, it) => t + it.sc * 256, 0) / a.items.length;
  assert.ok(mean > 85 && mean < 115, `${mean}`);
  assert.ok(Math.abs(b.w / a.w - 2) < 0.05 && Math.abs(b.h / a.h - 2) < 0.05);
});

test('a height that gives the same columns gives back the same piece', async () => {
  const text = '春江潮水连海平，海上明月共潮生。', p = await columnsOf(text, { height: 480 });
  assert.deepEqual(p.columns, [7, 7]);
  assert.equal(await columnsOf(text, { height: 500, previous: p }), p);
  // exactly when writing it again would give the same columns
  for (let height = 200; height < 900; height += 25) {
    const again = await columnsOf(text, { height }), kept = await columnsOf(text, { height, previous: p });
    assert.deepEqual(kept.columns, again.columns, `${height}`);
    assert.equal(kept === p, String(again.columns) === String(p.columns), `${height}`);
  }
  const q = await columnsOf(text, { height: 300, previous: p });
  assert.ok(q.columns.length > 2, `${q.columns}`);
  assert.deepEqual(q, await columnsOf(text, { height: 300 }));
});

test('a line too long for the page is folded, at a phrase when it can be', async () => {
  const p = await columnsOf('春江潮水连海平，海上明月共潮生。\n江天一色', { height: 500 });
  assert.deepEqual(read(p).map((c) => c.map((it) => it.c).join('')), ['春江潮水连海平', '海上明月共潮生', '江天一色']);
  const long = await columnsOf('山高水长'.repeat(20), { height: 400 });
  assert.equal(long.items.length, 80);
  assert.ok(long.h < 430, `${long.h}`);
  assert.ok(read(await columnsOf('山高', { height: 1 })).every((c) => c.length === 1));
});

test('an empty line opens a space between columns', async () => {
  const a = await columnsOf('明月松间照\n清泉石上流'), b = await columnsOf('明月松间照\n\n清泉石上流');
  assert.ok(b.w > a.w + 15 && b.w < a.w + 50, `${a.w} ${b.w}`);
  assert.deepEqual({ ...await columnsOf('') }, { w: 0, h: 0, size: 50, columns: [], items: [], links: [] });
});

test('columns are painted in one colour or by the ink left, and characters without data in a font', async () => {
  const stub = () => new Proxy({ globalAlpha: 1, images: [], texts: [] }, { get: (t, k) => k === 'drawImage' ? (...a) => t.images.push(a) : k === 'fillText' ? (...a) => t.texts.push([...a, t.font, t.fillStyle]) : k === 'getTransform' ? undefined : k in t ? t[k] : () => {}, set: (t, k, v) => { t[k] = v; return true; } });
  setCanvasFactory((width, height) => { const c = stub(); return { width, height, getContext: () => c }; });
  let p, threads = 0;
  for (let seed = 1; seed < 9 && !threads; seed++) { p = await columnsOf('明月A松间照\n清泉石上流', { seed, options: { speed: 1 } }); threads = p.links.length; }
  assert.ok(threads > 0);
  for (const l of p.links) for (const q of l.g.strokes[0].pts) assert.ok(q.x > -64 && q.x < 320 && q.y > -64 && q.y < 320);   // inside what draw() paints
  const ctx = stub(), inks = [];
  drawColumns(ctx, p, { x: 10, y: 20, scale: 2, color: (ink) => { inks.push(ink); return '#123456'; }, font: 'serif' });
  assert.equal(ctx.images.length, 10 + threads);
  assert.equal(ctx.texts.length, 1);
  assert.equal(ctx.texts[0][0], 'A');
  assert.match(ctx.texts[0][3], /px serif$/);
  assert.ok(inks.every((k) => k >= 0 && k <= 1) && Math.min(...inks) < 1);
});

test('cursive trial: every character writes, stays in its box and repeats for a seed', async () => {
  const { writeCursive } = await import('../public/lib/cursive.js');
  const data = JSON.parse(await readFile(new URL('cursive/trial.json', dataDir), 'utf8'));
  const chars = Object.keys(data).filter((k) => !k.startsWith('_'));
  assert.ok(chars.length >= 20);
  for (const ch of chars) {
    const g = writeCursive(data[ch], { seed: 3, hand: 5 });
    assert.ok(g.strokes.length === data[ch].length, ch);
    assert.ok(g.box.x0 > -40 && g.box.x1 < 296 && g.box.y0 > -40 && g.box.y1 < 296, ch);
    assert.deepEqual(g.box, writeCursive(data[ch], { seed: 3, hand: 5 }).box);
  }
});

test('tracing: a picture of a brush character comes back as movements in the 256 box', async () => {
  const { traceImage, join } = await import('../public/lib/trace.js');
  // a ring and a stroke through it, drawn into a plain RGBA buffer
  const w = 200, h = 200, data = new Uint8ClampedArray(w * h * 4).fill(255);
  const ink = (x, y) => { for (let dy = -5; dy <= 5; dy++) for (let dx = -5; dx <= 5; dx++) if (dx * dx + dy * dy <= 25) { const i = ((y + dy) * w + (x + dx)) * 4; if (i >= 0 && i < data.length) data[i] = data[i + 1] = data[i + 2] = 0; } };
  for (let t = 0; t <= 1; t += 0.002) ink(Math.round(40 + 120 * t), Math.round(100 + 10 * Math.sin(t * 6)));
  for (let t = 0; t <= 1; t += 0.002) ink(100, Math.round(30 + 140 * t));
  const res = traceImage({ width: w, height: h, data });
  assert.ok(res.strokes.length >= 1 && res.strokes.length <= 3, `strokes ${res.strokes.length}`);
  for (const s of res.strokes) for (const [x, y, p] of s) { assert.ok(x > 0 && x < 256 && y > 0 && y < 256); assert.ok(p > 0 && p <= 1); }
  // movements that end and start close together join up
  assert.equal(join([[[0, 0], [10, 0], [20, 0]], [[24, 0], [34, 0], [44, 0]]], 8).length, 1);
  assert.equal(join([[[0, 0], [10, 0], [20, 0]], [[80, 0], [90, 0], [99, 0]]], 8).length, 2);
});

test('running script (行书 trial): links, same result for the same seed, stays in the box', async () => {
  const { writeXing } = await import('../public/lib/xing.js');
  const loader = createLoader({ fetchChunk: async (i) => JSON.parse(await readFile(new URL(`d${String(i).padStart(2, '0')}.json`, dataDir), 'utf8')) });
  const chars = '永之不以人天日月山水心和清流有年自生其也';
  let linked = 0;
  for (const ch of chars) {
    const s = await loader.load(ch);
    const g = writeXing(s, { seed: 3, hand: 5 });
    assert.equal(g.strokes.length, s.length, ch);
    assert.equal(g.links.length, s.length, ch);
    assert.equal(g.links.at(-1), null, ch);
    assert.ok(g.links.every((l) => l === null || ['thread', 'merge', 'flick'].includes(l)), ch);
    assert.ok(g.box.x0 > -40 && g.box.x1 < 296 && g.box.y0 > -40 && g.box.y1 < 296, ch);
    assert.deepEqual(g.box, writeXing(s, { seed: 3, hand: 5 }).box, ch);
    linked += g.links.filter((l) => l === 'thread' || l === 'merge').length;
  }
  assert.ok(linked >= 15, `links ${linked}`);
  // the three dots of 氵 run together
  const qing = writeXing(await loader.load('清'), { seed: 3, hand: 5 });
  assert.equal(qing.links[0], 'merge');
  // run 0 keeps strokes apart where the rules would join them
  const quiet = writeXing(await loader.load('清'), { seed: 3, hand: 5, run: 0 });
  assert.ok(quiet.links.filter((l) => l === 'merge').length <= qing.links.filter((l) => l === 'merge').length);
});

test('running script traced from a copybook goes to the same brush', async () => {
  const { writeXingTraced } = await import('../public/lib/xing.js');
  const xing = JSON.parse(await readFile(new URL('xing/traced.json', dataDir), 'utf8'));
  assert.ok(Object.keys(xing).every((k) => k.startsWith('_') || Array.isArray(xing[k])));
  const traced = Object.keys(xing).filter((k) => !k.startsWith('_'));
  assert.ok(traced.length >= 60, `traced ${traced.length}`);
  for (const ch of traced) {
    const g = writeXingTraced(xing[ch], { seed: 3, hand: 5 });
    assert.equal(g.strokes.length, xing[ch].length, ch);
    assert.ok(g.box.x0 > -40 && g.box.x1 < 296 && g.box.y0 > -40 && g.box.y1 < 296, ch);
  }
  // the format is the cursive one, so a cursive skeleton stands in for a traced one here
  const data = JSON.parse(await readFile(new URL('cursive/trial.json', dataDir), 'utf8'));
  const g = writeXingTraced(data['人'], { seed: 3, hand: 5 });
  assert.equal(g.strokes.length, data['人'].length);
  assert.ok(g.box.w > 20 && g.box.x0 > -40 && g.box.x1 < 296);
  assert.deepEqual(g.box, writeXingTraced(data['人'], { seed: 3, hand: 5 }).box);
});
