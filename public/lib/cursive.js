/*
 * 草书骨架 (trial): a second source of skeletons for the same brush.
 *
 * Kaiti data gives one median per printed stroke, and structure.js reads each one as 横 竖 撇 捺.
 * Cursive does not work that way: one movement of the brush runs through several printed strokes,
 * turns round, loops and only sometimes leaves the paper. So a cursive skeleton is a list of brush
 * movements ("笔势"), each a few control points the line passes through:
 *
 *   [x, y]            a point on the line, ordinary pressure
 *   [x, y, p]         p = pressure 0..1 at that point (0.5 ordinary, 0.15 or less is a thin thread)
 *   [x, y, p, 1]      a sharp turn (折): the line does not round off here
 *
 * The same 256 x 256 box as the Kaiti data. The brush itself (outline, tip, dry streaks, ink
 * running out) is brush.js, unchanged: this file only decides where the tip goes and how hard
 * it presses, then hands the path to swing() and dryness().
 */
import {rng,gauss,clamp,lerp,smooth,dist,unit,rotate,resample,noise2,bounds} from './util.js';
import {fullHand,makeHand,mood} from './style.js';
import {swing,dryness} from './brush.js';

const THREAD=0.16;

/* centripetal Catmull-Rom through control points, with sharp turns kept */
export function centerline(cp){return spline(cp)}
function spline(cp){
  const runs=[];let cur=[cp[0]];
  for(let i=1;i<cp.length;i++){cur.push(cp[i]);if(cp[i][3]&&i<cp.length-1){runs.push(cur);cur=[cp[i]]}}
  runs.push(cur);
  const out=[];
  runs.forEach((run,ri)=>{
    const P=run.map(c=>[c[0],c[1]]),W=run.map(c=>c[2]??0.5),n=P.length;
    if(n===1){out.push([...P[0],W[0]]);return}
    const ext=[[2*P[0][0]-P[1][0],2*P[0][1]-P[1][1]],...P,[2*P[n-1][0]-P[n-2][0],2*P[n-1][1]-P[n-2][1]]];
    for(let i=0;i<n-1;i++){
      const p0=ext[i],p1=ext[i+1],p2=ext[i+2],p3=ext[i+3];
      const t0=0,t1=t0+Math.sqrt(dist(p0,p1)||1e-3),t2=t1+Math.sqrt(dist(p1,p2)||1e-3),t3=t2+Math.sqrt(dist(p2,p3)||1e-3);
      const m=Math.max(4,Math.ceil(dist(p1,p2)/1.5));
      for(let k=(i===0&&ri===0)?0:1;k<=m;k++){
        const t=lerp(t1,t2,k/m),L=(a,b,ta,tb)=>[0,1].map(j=>((tb-t)*a[j]+(t-ta)*b[j])/(tb-ta||1e-6));
        const A1=L(p0,p1,t0,t1),A2=L(p1,p2,t1,t2),A3=L(p2,p3,t2,t3),B1=L(A1,A2,t0,t2),B2=L(A2,A3,t1,t3),C=L(B1,B2,t1,t2);
        out.push([C[0],C[1],lerp(W[i],W[i+1],k/m)]);
      }
    }
  });
  return out;
}
/* resample with the pressure carried along */
function even(q,step){
  const xy=resample(q.map(v=>[v[0],v[1]]),step);
  // pressure: nearest original sample along the way
  const acc=[0];for(let i=1;i<q.length;i++)acc.push(acc[i-1]+dist(q[i-1],q[i]));
  const total=acc.at(-1)||1;let j=0;
  return xy.map((p,i)=>{const s=i/(xy.length-1)*total;while(j<q.length-2&&acc[j+1]<s)j++;const f=clamp((s-acc[j])/((acc[j+1]-acc[j])||1),0,1);return[p[0],p[1],lerp(q[j][2],q[Math.min(j+1,q.length-1)][2],f)]});
}

/** One cursive character's movements from its data entry. */
export const parseCursive=entry=>entry?entry.map(s=>s.map(c=>c.slice())):null;

/**
 * Write one cursive character. Same arguments and same result shape as write() in hanzi.js, so
 * draw() and measure() take it unchanged.
 */
export function writeCursive(moves,{seed=1,hand=1,style,...options}={}){
  const o={tool:'brush',mess:0.35,slant:0.5,press:0.5,speed:0.5,side:0.4,form:0.55,tilt:0,ink:1,...options};
  const r=rng((seed>>>0)^0x2545f491);
  let S=fullHand(typeof hand==='number'?makeHand(hand,style):hand);
  S=mood(S,r,0.35+o.mess*1.3);
  const amp=0.4+o.mess*1.6;
  // the whole character leans, stretches and shifts a little each time (同字异形)
  const tilt=(gauss(r)*2.6*amp+(o.slant-0.5)*10+(o.tilt||0))*Math.PI/180;
  const sx=(o.aspect??0.88)*(1+gauss(r)*0.035*amp),sy=1+gauss(r)*0.04*amp,shear=gauss(r)*0.04*amp+S.lean*0.6;
  const C=[128,128],wob=[0,1,2,3].map(()=>[r()*6.28,0.012+r()*0.01]);
  const place=([x,y])=>{
    x+=Math.sin(y*wob[0][1]+wob[0][0])*2.2*amp;y+=Math.sin(x*wob[1][1]+wob[1][0])*2.2*amp;   // a slow drift shared by neighbours
    let u=(x-C[0])*sx,v=(y-C[1])*sy;u+=-v*shear;
    return rotate([C[0]+u,C[1]+v],C,tilt);
  };
  const R=S.weight/2*0.62*(0.5+o.press)*(1-0.25*o.speed);
  const out=[];
  moves.forEach((cp0,si)=>{
    // each control point moves a little on its own, the line stays smooth because the spline does
    const cp=cp0.map(c=>{const q=place([c[0]+gauss(r)*2.8*amp,c[1]+gauss(r)*2.8*amp]);return[q[0],q[1],clamp((c[2]??0.5)*(1+gauss(r)*0.12*amp),0.04,1),c[3]]});
    const line=even(spline(cp),1.2);
    const n=line.length,len=line.reduce((t,p,i)=>i?t+dist(line[i-1],p):0,0);
    const no=noise2((r()*1e9)|0),pts=[];
    let s=0;
    const tail=cp0.at(-1)[2]===undefined||cp0.at(-1)[2]<0.45;           // ends that leave the paper taper out
    line.forEach((p,i)=>{
      if(i)s+=dist(line[i-1],p);
      const a=line[Math.max(0,i-4)],b=line[Math.min(n-1,i+4)],c=line[Math.max(0,i-8)],d=line[Math.min(n-1,i+8)];
      const d1=unit(b[0]-a[0],b[1]-a[1]),d0=unit(a[0]-c[0],a[1]-c[1]),d2=unit(d[0]-b[0],d[1]-b[1]);
      const turn=Math.acos(clamp(d0[0]*d2[0]+d0[1]*d2[1],-1,1));
      let w=Math.pow(p[2]/0.5,1.45);
      const thread=p[2]<=THREAD;
      // the brush slows down and sinks a little where the line turns (转处稍顿)
      if(!thread)w*=1+0.22*smooth(0.35,1.4,turn);
      // horizontal movements are a touch lighter than vertical ones
      w*=0.86+0.2*Math.pow(Math.abs(d1[1]),0.8);
      // landing: the tip touches, presses, then moves on (起笔)
      const head=s/(R*1.8);if(!thread)w*=lerp(0.35,1,smooth(0,1,head))*(1+0.18*Math.exp(-(((s-R*1.3)/R)**2)));
      // leaving the paper
      const rem=len-s;if(tail)w*=0.06+0.94*Math.pow(smooth(0,Math.min(len*0.28,R*5.5),rem),0.8);else w*=1+0.18*Math.exp(-(((rem-R)/(R*1.2))**2));
      // rhythm along the line
      w*=1+no(s*0.025,si*3.7)*0.22*amp*(1+S.vary);
      if(o.speed>0.5)w*=1-(o.speed-0.5)*0.4*smooth(0,0.5,1-turn);
      pts.push({x:p[0],y:p[1],w:2*(thread?Math.max(0.35,R*0.16*w/Math.pow(THREAD/0.5,1.45)):Math.max(0.45,R*w)),...(thread?{link:1,e:1.05}:{})});
    });
    swing(pts,S,R,{enter:null});
    out.push({pts,body:pts.length,len,kind:'cao',seed:(r()*1e9)|0,R});
  });
  dryness(out,{...S,dry:S.dry*0.6},{...o,speed:o.speed*0.7});
  const g={strokes:out,options:{...o,cut:S.cut}};
  let x0=1e9,y0=1e9,x1=-1e9,y1=-1e9,mx=0,my=0,mw=0;
  for(const st of out)for(const p of st.pts){x0=Math.min(x0,p.x-p.w/2);y0=Math.min(y0,p.y-p.w/2);x1=Math.max(x1,p.x+p.w/2);y1=Math.max(y1,p.y+p.w/2);mx+=p.x*p.w;my+=p.y*p.w;mw+=p.w}
  g.box={x0,y0,x1,y1,w:x1-x0,h:y1-y0,cx:mx/(mw||1),cy:my/(mw||1)};
  return g;
}
/** Where the brush leaves the character and where it lands, for threads between characters. */
export function ends(glyph){
  const a=glyph.strokes[0].pts,b=glyph.strokes.at(-1).pts,u=(p,q)=>unit(q.x-p.x,q.y-p.y);
  return{first:a[0],firstDir:u(a[0],a[Math.min(6,a.length-1)]),last:b.at(-1),lastDir:u(b[Math.max(0,b.length-7)],b.at(-1)),lastW:b[Math.max(0,b.length-12)].w};
}
export {bounds};
