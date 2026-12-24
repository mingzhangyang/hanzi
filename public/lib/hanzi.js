/*
 * hanzi: write one Chinese character with a personality, the way a brush would.
 *
 * The same character comes out differently every time, but the changes follow calligraphy, in
 * three layers:
 *   style.js      书风: a hand is a coherent attitude, not a set of unrelated random numbers
 *   structure.js  结字: a main stroke that leads, a tight centre, parts that give way to each other
 *   brush.js      笔法: a brush tip that lands, presses, lifts, turns, and links one stroke to the next
 * sheet.js composes whole pieces (章法). Shapes are based on Kaiti stroke data (Make Me a Hanzi /
 * hanzi-writer-data, Arphic Public License), loaded on demand from data/dNN.json.
 *
 * Coordinates: a character lives in a 256 x 256 box, x to the right, y downwards.
 * Everything is deterministic for a given seed and hand.
 *
 * Code: MIT. Stroke data: Arphic Public License (see data/ARPHICPL.txt).
 */
import {rng,clamp} from './util.js';
import {makeHand,fullHand,penHand,mood} from './style.js';
import {shapeCharacter} from './structure.js';
import {inkCharacter,drawStroke,makeCanvas,setCanvasFactory as setFactory} from './brush.js';
export {rng,gauss,newSeed} from './util.js';
export {makeHand,STYLES} from './style.js';
export {drawStroke,makeCanvas} from './brush.js';

/* ---------- stroke data ---------- */
/** Turn one entry of a data chunk into strokes: arrays of [x,y] points, with .fw widths. */
export function parseStrokes(entry){
  if(!entry)return null;
  return entry.map(e=>{const a=Array.isArray(e[0])?e[0]:e,p=[];for(let i=0;i<a.length;i+=2)p.push([a[i],a[i+1]]);if(Array.isArray(e[0]))p.fw=e[1].map(v=>v/2);return p});
}
export const chunkOf=ch=>ch.codePointAt(0)%64;
/**
 * Loads characters on demand. baseUrl points at the folder that holds d00.json … d63.json;
 * fetchChunk(i) may replace fetch entirely (for example to read files in Node).
 */
export function createLoader({baseUrl='data/',fetchChunk}={}){
  const cache=new Map();
  const base=baseUrl.endsWith('/')?baseUrl:baseUrl+'/';
  const get=i=>{
    if(!cache.has(i)){
      const p=(fetchChunk?Promise.resolve(fetchChunk(i)):fetch(`${base}d${String(i).padStart(2,'0')}.json`).then(r=>{if(!r.ok)throw new Error(`hanzi: data chunk ${i} failed (${r.status})`);return r.json()}))
        .catch(e=>{cache.delete(i);throw e});
      cache.set(i,p);
    }
    return cache.get(i);
  };
  return{
    /** Strokes of one character, or null when the data has no such character. */
    async load(ch){const d=await get(chunkOf(ch));return parseStrokes(d[ch])},
    /** Several characters at once, fetching each chunk once. */
    async loadMany(text){const cs=[...text];await Promise.all([...new Set(cs.filter(c=>c.trim()).map(chunkOf))].map(get));return Promise.all(cs.map(c=>c.trim()?this.load(c):null))},
    async has(ch){return(await this.load(ch))!==null}
  };
}

/* ---------- high-level API ---------- */
export const DEFAULTS=Object.freeze({
  tool:'brush',   // 'brush' or 'pen'
  mess:0.35,      // 潦草度 0..1: how much small irregularity
  slant:0.5,      // 倾斜 0..1, 0.5 upright
  press:0.5,      // 笔压 0..1
  speed:0.4,      // 速度 0..1: faster is thinner, drier, more threads
  side:0.4,       // 笔锋 0 centred tip (round) .. 1 side of the brush (flat); 0.4 leaves it to the hand
  form:0.55,      // 结字变化 0 regular .. 1 strong main stroke, tight centre
  lr:0,tb:0,gap:0,stag:0,   // structure, -1..1: left-right ratio, top-bottom ratio, spacing, left higher
  tilt:0,         // extra lean of the whole character, degrees
  ink:1,          // how much ink the brush still holds, 1 freshly dipped .. 0 nearly dry
});
/** Ink bounds and ink-weighted centre of a written character, in the 256 grid. */
export function measure(glyph){
  let x0=1e9,y0=1e9,x1=-1e9,y1=-1e9,sx=0,sy=0,sw=0;
  for(const s of glyph.strokes)for(const p of s.pts){x0=Math.min(x0,p.x-p.w/2);y0=Math.min(y0,p.y-p.w/2);x1=Math.max(x1,p.x+p.w/2);y1=Math.max(y1,p.y+p.w/2);sx+=p.x*p.w;sy+=p.y*p.w;sw+=p.w}
  return{x0,y0,x1,y1,w:x1-x0,h:y1-y0,cx:sx/(sw||1),cy:sy/(sw||1)};
}
/**
 * Write one character. strokes come from loader.load(); seed picks this writing, hand the
 * writer (a number for makeHand, or a hand object). Returns plain data that draw() paints;
 * the same inputs always give the same result.
 */
export function write(strokes,{seed=1,hand=1,style,...options}={}){
  let h=fullHand(typeof hand==='number'?makeHand(hand,style):hand);
  const opt={...DEFAULTS,...options},r=rng((seed>>>0)^0x9e3779b9);
  const s=(opt.side-0.4)/0.6;
  h={...h,side:clamp(h.side+s*0.4,0,1),cut:clamp(h.cut+s*0.5,0,1.1),heng:clamp(h.heng*(1-s*0.18),0.3,1)};
  h=mood(h,r,0.35+opt.mess*1.3);
  if(opt.tool==='pen')h=penHand(h);
  const g={strokes:inkCharacter(shapeCharacter(strokes,h,opt,r),h,opt,r),options:{...opt,cut:h.cut}};
  g.box=measure(g);
  return g;
}
export function setCanvasFactory(fn){setFactory(fn);gcv=gctx=null}
let gcv=null,gctx=null;
/**
 * Paint a written character. (x,y) is the top-left of its square and size its side in canvas
 * pixels (the 256 box is scaled to fit, like a font em). frac 0..1 draws only the first part,
 * for stroke-by-stroke animation. color overrides the ink colour.
 */
export function draw(ctx,glyph,{x=0,y=0,size=256,frac=1,color,alpha}={}){
  const o={...glyph.options};if(color)o.color=color;
  // Paint the character on its own small canvas at the resolution the target will show it,
  // then place that canvas with drawImage, so the target's transform (scale, rotation,
  // translation), shadow and alpha apply exactly as they would to fillText.
  const t=typeof ctx.getTransform==='function'?ctx.getTransform():{a:1,b:0,c:0,d:1};
  const k=Math.max(Math.hypot(t.a,t.b),Math.hypot(t.c,t.d))||1;
  const PAD=0.25,box=size*(1+2*PAD);   // brush ink can reach past the 256 box
  const px=Math.max(8,Math.min(4096,Math.ceil(box*k)));
  if(!gcv){gcv=makeCanvas(px,px);gctx=gcv.getContext('2d')}
  if(gcv.width<px||gcv.height<px){gcv.width=Math.max(gcv.width,px);gcv.height=Math.max(gcv.height,px)}
  gctx.setTransform(1,0,0,1,0,0);gctx.globalAlpha=1;gctx.globalCompositeOperation='source-over';gctx.clearRect(0,0,gcv.width,gcv.height);   // all of it: smoothing samples just past the source rect
  const sc=px/(256*(1+2*PAD)),off=256*PAD*sc,st=glyph.strokes,total=st.length*clamp(frac,0,1);
  st.forEach((s,i)=>{if(i<total)drawStroke(gctx,s,Math.ceil(s.pts.length*Math.min(1,total-i)),sc,off,off,o)});
  const a=ctx.globalAlpha;ctx.globalAlpha=a*(alpha??o.alpha??1);
  ctx.drawImage(gcv,0,0,px,px,x-size*PAD,y-size*PAD,box,box);
  ctx.globalAlpha=a;
}
/** Load, write and paint in one call. Returns the written glyph, or null when it is not in the data. */
export async function drawChar(ctx,ch,{loader,seed,hand,x,y,size,color,...options}={}){
  const strokes=await(loader||(drawChar.loader||=createLoader())).load(ch);
  if(!strokes)return null;
  const g=write(strokes,{seed,hand,...options});
  draw(ctx,g,{x,y,size,color});
  return g;
}
