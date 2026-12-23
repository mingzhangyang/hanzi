// Run with: node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createLoader, write, measure, makeHand, chunkOf } from '../public/lib/hanzi.js';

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
    assert.ok(m.x0 > -60 && m.x1 < 316 && m.y0 > -60 && m.y1 < 316, `ink out of range: ${JSON.stringify(m)}`);
  }
});

test('a hand is stable for its seed', () => {
  assert.deepEqual(makeHand(99), makeHand(99));
  assert.notDeepEqual(makeHand(99), makeHand(100));
});
