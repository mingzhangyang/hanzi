/*
 * 行书 (trial, rule-based): the same Kaiti skeleton and the same brush, written the way a running
 * hand writes it. No new shapes: only rules on top of structure.js and brush.js.
 *
 *   连笔  the brush does not leave the paper between strokes that follow each other easily: a thin
 *         thread (牵丝) runs from one stroke's end to the next stroke's start, in stroke order.
 *         Where the next stroke is very close, or both are small dots, the thread is thick and the
 *         two read as one stroke (合笔).
 *   简化  dots and short strokes get smaller and rounder; a dot turns towards the stroke after it.
 *         Runs of small strokes (氵 灬 the dots of 心) are written as one movement.
 *   节奏  a run of linked strokes speeds up: lighter and drier as it goes, with flying white; where
 *         the hand stops and lands again, and on the main stroke, it is slower, heavier and wet.
 *
 * Same arguments as write() in hanzi.js, plus run (行书化程度, 0 = Kaiti with the usual links,
 * 1 = as running as the rules go). Returns the same glyph shape, so draw() and measure() take it.
 */
import {rng,clamp,lerp,smooth,dist,unit,dirTo,polyLen,rotate} from './util.js';
import {makeHand,fullHand,penHand,mood} from './style.js';
import {shapeCharacter,flat} from './structure.js';
import {trace} from './brush.js';
import {DEFAULTS,measure} from './hanzi.js';
import {writeCursive} from './cursive.js';

/* what a running hand changes in any style: rounder turns, open tips, fewer full stops */
function runningHand(h,run){
  return{...h,
    square:lerp(h.square,h.square*0.35,run),        // 转多折少
    shoulder:lerp(h.shoulder,h.shoulder*0.6,run),
    open:lerp(h.open,Math.max(h.open,0.9),run),       // 露锋
    settle:lerp(h.settle,h.settle*0.55,run),          // 收笔少顿
    press:lerp(h.press,h.press*0.7,run),
    waist:lerp(h.waist,h.waist+0.12,run),
    hook:lerp(h.hook,h.hook*0.82,run),
    flick:lerp(h.flick,1.2,run),
    lively:lerp(h.lively,h.lively+0.25,run),
    rise:h.rise+1.2*run,
    vary:h.vary+0.06*run,
    link:0};                                          // links are decided here, not in brush.js
}

const kindOf=s=>s.segs.length===1?s.segs[0].kind:s.segs.map(g=>g.kind).join('');
const isSmall=(s,size)=>{const L=polyLen(flat(s)),k=kindOf(s);return(k==='d'&&L<size*0.3)||(k==='t'&&L<size*0.32)||(k==='pt'&&L<size*0.5)||(k==='h'&&L<size*0.18)||(L<size*0.14)};

/** 简化: dots and short strokes get smaller and lean towards what follows. */
function simplify(sts,main,box,run){
  const size=Math.max(box.w,box.h)||1;
  sts.forEach((s,i)=>{
    if(i===main)return;
    const f=flat(s),L=polyLen(f),k=kindOf(s),c=f[0],nx=sts[i+1];
    let scale=1,turn=0;
    if(k==='d'){
      scale=lerp(1,0.72,run);
      // the dot points at the next stroke: rotate it a little that way
      if(nx){const e=f.at(-1),to=flat(nx)[0],a=Math.atan2(e[1]-c[1],e[0]-c[0]),b=Math.atan2(to[1]-c[1],to[0]-c[0]);let d=b-a;while(d>Math.PI)d-=2*Math.PI;while(d<-Math.PI)d+=2*Math.PI;turn=clamp(d,-0.6,0.6)*0.35*run}
    }else if(k==='t'&&L<size*0.4)scale=lerp(1,0.85,run);
    else if(k==='h'&&L<size*0.42)scale=lerp(1,0.86,run);    // 短横更短
    else if(k==='p'&&L<size*0.25)scale=lerp(1,0.85,run);
    if(scale===1&&!turn)return;
    // shrink towards the point the stroke is attached by: its start, or its middle for a dot
    const o=k==='d'?[(c[0]+f.at(-1)[0])/2,(c[1]+f.at(-1)[1])/2]:c;
    for(const g of s.segs)g.p=g.p.map(p=>rotate([o[0]+(p[0]-o[0])*scale,o[1]+(p[1]-o[1])*scale],o,turn));
  });
}

/* does the straight way from a to b cut through a stroke? The stroke it leaves and the one it
   reaches count too, all but the parts next to the thread's two ends. */
function crosses(sts,i,way){
  const X=(p,q,r)=>(q[0]-p[0])*(r[1]-p[1])-(q[1]-p[1])*(r[0]-p[0]);
  if(dist(way[0],way.at(-1))<14)return false;
  const w=way.slice(1,-1);   // keep off the two ends: the thread touches the strokes it joins
  return sts.some((s,j)=>{let f=flat(s);
    if(j===i)f=f.slice(0,Math.floor(f.length*0.8));else if(j===i+1)f=f.slice(Math.ceil(f.length*0.2));
    for(let m=1;m<w.length;m++){const A=w[m-1],B=w[m];
      for(let k=1;k<f.length;k++){const p=f[k-1],q=f[k];if(X(A,B,p)*X(A,B,q)<0&&X(p,q,A)*X(p,q,B)<0)return true}}
    return false});
}

/* 笔势: a stroke that goes on to another bends towards it before it ends */
function lean(sts,links,run){
  sts.forEach((s,i)=>{
    const L=links[i],nx=sts[i+1];if(!L||!nx)return;
    const g=s.segs.at(-1);if(!'hvdt'.includes(g.kind)||g.p.length<6)return;
    const p=g.p,n=p.length-1,E=p[n],A=flat(nx)[0],out=dirTo(p[Math.max(0,n-6)],E),to=dirTo(E,A);
    let a=Math.atan2(to[1],to[0])-Math.atan2(out[1],out[0]);while(a>Math.PI)a-=2*Math.PI;while(a<-Math.PI)a+=2*Math.PI;
    const th=clamp(a,-1.2,1.2)*(L==='flick'?0.16:0.26)*run,k0=Math.floor(n*(g.kind==='d'?0.4:0.68)),c=p[k0];
    g.p=p.map((q,j)=>j<=k0?q:rotate(q,c,th*smooth(k0,n,j)));
  });
}

/**
 * 连笔: for every stroke, how the brush goes on to the next one.
 *   'merge'   thick join, the two read as one stroke (合笔)
 *   'thread'  a thin thread that stays on the paper (牵丝)
 *   'flick'   the brush leaves the paper pointing at the next stroke (呼应, 笔断意连)
 *   null      a real stop
 */
function plan(sts,box,run,r){
  const size=Math.max(box.w,box.h)||1,small=sts.map(s=>isSmall(s,size));
  return sts.map((s,i)=>{
    const nx=sts[i+1];if(!nx)return null;
    const g=s.segs.at(-1),k=g.kind,E=g.p.at(-1),f=flat(nx),A=f[0],dn=dirTo(A,f[Math.min(6,f.length-1)]);
    const dx=A[0]-E[0],dy=A[1]-E[1],D=Math.hypot(dx,dy)||1;
    const out=dirTo(g.p[Math.max(0,g.p.length-7)],E),along=(out[0]*dx+out[1]*dy)/D;   // 1: straight on, -1: back over the stroke
    const into=(dn[0]*dx+dn[1]*dy)/D;                // >0: arriving the way the next stroke goes
    if(D<4)return'merge';
    // a hand does not run far, and does not run back over a stroke it has just finished
    if(D>size*(small[i]||small[i+1]?0.6:0.8))return D<size*0.95?'flick':null;
    // a thread that would cut across another stroke is left in the air (笔断意连). The way is the
    // curve brush.js draws: out along the stroke for a short taper, or bending down towards the next
    const tap=['p','n','g','t'].includes(k),bow=dx<0?0.55:-0.15,lv=tap?out:unit(dx/D*0.8+bow*0.5,dy/D*0.8+0.45);
    const c1=[E[0]+lv[0]*D*0.34,E[1]+lv[1]*D*0.34],c2=[A[0]-dn[0]*D*0.18,A[1]-dn[1]*D*0.18];
    const way=Array.from({length:13},(_,j)=>{const t=j/12,v=1-t;return[0,1].map(m=>v*v*v*E[m]+3*v*v*t*c1[m]+3*v*t*t*c2[m]+t*t*t*A[m])});
    if(crosses(sts,i,way))return'flick';
    // runs of small strokes are one movement (氵 灬 心的点): down and straight up again is fine
    if(small[i]&&small[i+1]&&D<size*0.55)return'merge';
    if((k==='p'||k==='n')&&along<-0.3)return'flick';  // a 撇 or 捺 leaves the paper as it goes
    if(k==='g'&&along<0.2)return'flick';
    if(along<-0.5&&D>size*0.3)return'flick';           // a long way back is taken in the air
    if(polyLen(flat(s))>size*0.62&&!small[i+1])return'flick';   // after a long stroke the hand pauses
    if(into<-0.8)return'flick';                       // the next stroke would start right against the thread
    if(D<size*0.16&&along>-0.2)return r()<0.75*run+0.1?'merge':'thread';
    const want=clamp((0.25+0.8*run)*(k==='d'||k==='t'?1.2:k==='h'?1:k==='v'&&dy<-D*0.2?0.55:0.9),0,0.97);
    return r()<want?'thread':'flick';
  });
}

/** 节奏: how fast and how hard each stroke is written. pace 0 slow and heavy .. 1 fast and light. */
function rhythm(sts,links,main,run,r){
  const pace=[],heavy=[];let chain=0;
  sts.forEach((s,i)=>{
    const before=i?links[i-1]:null;
    if(before==='thread'||before==='merge')chain++;else chain=0;   // a new landing after a stop starts slow
    let p=clamp(0.18+chain*0.2+(r()-0.5)*0.2,0,1);
    const k=kindOf(s);
    if(i===main||k==='n'||k.endsWith('n'))p*=0.45;                // the main stroke and a 捺 are laid down slowly
    if(k==='d')p=Math.min(1,p+0.15);
    pace.push(lerp(0.3,p,run));
    // heavy where the brush lands again or on the main stroke, light in the middle of a run
    heavy.push(1+run*(0.2*(chain===0)+0.16*(i===main)-0.22*Math.min(chain,3)/3*smooth(0,0.8,p)+(r()-0.5)*0.16));
  });
  return{pace,heavy};
}

/* ink runs out along the run; fast strokes run dry sooner and show flying white */
function dryness(out,pace,S,o){
  const all=out.reduce((t,s)=>t+s.len,0)||1,load=o.ink??1;let gone=0;
  out.forEach((s,i)=>{let l=0;const sp=lerp(o.speed*0.6,Math.min(1,o.speed+0.45),pace[i]),thirst=clamp((S.dry*0.55+0.8*Math.pow(sp,1.5))*1.15,0,1.35);
    s.pts.forEach((p,j)=>{if(j)l+=Math.hypot(p.x-s.pts[j-1].x,p.y-s.pts[j-1].y);
      const t=l/(s.len||1),used=clamp(1-load+0.35*(gone+l)/all,0,1.2),fast=smooth(0.1,0.5,t)*smooth(20,70,s.len)*(p.link?0.75:1);
      p.ink=1-clamp(thirst*(0.15+0.85*used)*(0.25+0.95*fast)*1.25+Math.max(0,0.3-load)*0.8*fast,0,0.66)});
    gone+=s.len});
}

/**
 * Write one character in running script. strokes come from loader.load(), as for write().
 * The extra option run (0..1, default 0.75) says how far the rules go.
 */
export function writeXing(strokes,{seed=1,hand=1,style='junyi',run=0.75,...options}={}){
  const opt={...DEFAULTS,speed:0.55,form:0.6,...options};
  const r=rng((seed>>>0)^0x6a09e667);
  let h=fullHand(typeof hand==='number'?makeHand(hand,style):hand);
  const sd=(opt.side-0.4)/0.6;
  h={...h,side:clamp(h.side+sd*0.4,0,1),cut:clamp(h.cut+sd*0.5,0,1.1),heng:clamp(h.heng*(1-sd*0.18),0.3,1)};
  h=runningHand(mood(h,r,0.35+opt.mess*1.3),run);
  if(opt.tool==='pen')h=penHand(h);
  const{sts,wt,main,box}=shapeCharacter(strokes,h,opt,r);
  simplify(sts,main,box,run);
  const links=plan(sts,box,run,r);lean(sts,links,run);
  const{pace,heavy}=rhythm(sts,links,main,run,r);
  const total=sts.reduce((t,s)=>t+polyLen(flat(s)),0);
  const dense=clamp(Math.pow(620/(total||1),0.3),0.7,1.12),W=h.weight*(0.5+opt.press)*(1-0.16*opt.speed)*dense;
  const starts=sts.map(s=>{const p=s.segs[0].p;return{p:p[0],d:dirTo(p[0],p[Math.min(6,p.length-1)])}});
  const out=[];let enter=null;
  sts.forEach((s,i)=>{
    const R=W/2*s.rel*wt[i]*heavy[i]*lerp(1,1-0.22*pace[i],run),L=links[i],nx=starts[i+1];
    const cue={enter,to:null,link:false,reach:0,needle:false};enter=null;
    let S=h;
    if(L&&nx){
      const E=s.segs.at(-1).p.at(-1),bow=nx.p[0]-E[0]<0?0.55:-0.15;
      cue.to={...nx,bow};
      if(L==='flick'){cue.reach=2.2+h.flick*2.2*r()}
      else{cue.link=true;enter=unit(nx.p[0]-E[0],nx.p[1]-E[1]);
        S={...h,linkW:L==='merge'?2.4:lerp(h.linkW,1.5,run)*(0.65+0.45*(1-pace[i]))}}
    }
    const st=trace(s,S,opt,R,cue,r);st.seed=(r()*1e9)|0;st.R=R;st.link=L;out.push(st);
  });
  dryness(out,pace,h,opt);
  const g={strokes:out,options:{...opt,cut:h.cut},links};
  g.box=measure(g);
  return g;
}

/*
 * 描帖版: a running-script skeleton traced from a copybook (trace.html, 书体 行书) is a list of
 * brush movements, the same format as the cursive data, so it goes to the same brush through
 * writeCursive(). Its links, simplifications and pressure come from the copybook itself, not
 * from the rules above. A running hand is squarer and calmer than a cursive one.
 */
export const TRACED_DEFAULTS=Object.freeze({aspect:0.95,mess:0.3,speed:0.45,press:0.45});
export function writeXingTraced(moves,options={}){return writeCursive(moves,{...TRACED_DEFAULTS,...options})}
