/*
 * hanzi: write one Chinese character with a personality, the way a brush would.
 *
 * The same character comes out slightly different every time, but the changes follow
 * calligraphy: a main stroke that leads, a tight centre, horizontals that are neither equal
 * nor parallel, strokes with hidden entries, pressing and lifting, and tips let out or turned
 * back. Shapes are based on Kaiti stroke data (Make Me a Hanzi / hanzi-writer-data, Arphic
 * Public License), loaded on demand from data/dNN.json.
 *
 * Coordinates: a character lives in a 256 x 256 box, x to the right, y downwards.
 * Everything is deterministic for a given seed and hand.
 *
 * Code: MIT. Stroke data: Arphic Public License (see data/ARPHICPL.txt).
 */

/* ---------- random ---------- */
export function rng(seed){let a=seed>>>0;return()=>{a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}}
export function gauss(r){let u=0;for(let i=0;i<3;i++)u+=r();return (u-1.5)*1.15}
export const newSeed=()=>(Math.random()*4294967296)>>>0;

/* ---------- a writer's hand: habits that stay the same across writings ---------- */
/** Stable habits from one number. Pass the same seed to get the same writer back. */
export function makeHand(seed){
  const r=rng(seed);
  return{
    rise:2+r()*5,            // degrees horizontal strokes rise to the right
    narrow:0.9+r()*0.16,     // x scale
    tight:0.9+r()*0.1,       // overall size
    lenBias:0.95+r()*0.1,    // stroke length habit
    curl:r(),                // how round the corners get
    weight:0.85+r()*0.3,     // natural line weight
    hookLong:r(),            // hook / taper length habit
    lrB:(r()-0.5)*0.5,       // structure habits, added to the options
    tbB:(r()-0.5)*0.5,
    gapB:(r()-0.5)*0.5,
    stagB:(r()-0.5)*0.5,
    nib:(r()-0.5)*14,        // how this hand holds the brush, degrees
    id:(seed>>>0).toString(16).slice(-4).toUpperCase()
  };
}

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

/* ---------- geometry ---------- */
function catmull(pts,step){
  if(pts.length<2)return pts.slice();
  const out=[];
  const P=i=>pts[Math.max(0,Math.min(pts.length-1,i))];
  for(let i=0;i<pts.length-1;i++){
    const p0=P(i-1),p1=P(i),p2=P(i+1),p3=P(i+2);
    const L=Math.hypot(p2[0]-p1[0],p2[1]-p1[1]);
    const n=Math.max(1,Math.ceil(L/step));
    for(let k=0;k<n;k++){
      const t=k/n,t2=t*t,t3=t2*t;
      out.push([0,1].map(j=>0.5*((2*p1[j])+(-p0[j]+p2[j])*t+(2*p0[j]-5*p1[j]+4*p2[j]-p3[j])*t2+(-p0[j]+3*p1[j]-3*p2[j]+p3[j])*t3)));
    }
  }
  out.push(pts[pts.length-1].slice());
  return out;
}
function chaikin(pts,f){
  if(pts.length<3||f<=0)return pts;
  const o=[pts[0]];
  for(let i=1;i<pts.length-1;i++){
    const a=pts[i-1],b=pts[i],c=pts[i+1];
    o.push([b[0]+(a[0]-b[0])*f,b[1]+(a[1]-b[1])*f]);
    o.push([b[0]+(c[0]-b[0])*f,b[1]+(c[1]-b[1])*f]);
  }
  o.push(pts[pts.length-1]);return o;
}
const rot=(p,c,a)=>{const s=Math.sin(a),k=Math.cos(a),x=p[0]-c[0],y=p[1]-c[1];return[c[0]+x*k-y*s,c[1]+x*s+y*k]};

/* ---------- structure: split a character into parts by stroke order ---------- */
export function box(sts){let a=1e9,b=1e9,c=-1e9,d=-1e9;for(const st of sts)for(const[x,y]of st){a=Math.min(a,x);b=Math.min(b,y);c=Math.max(c,x);d=Math.max(d,y)}return{x0:a,y0:b,x1:c,y1:d,w:c-a,h:d-b}}
// densify a polyline so long straight strokes count by their length
function dense(st){const o=[st[0]];for(let i=1;i<st.length;i++){const[a,b]=[st[i-1],st[i]],n=Math.max(1,Math.ceil(Math.hypot(b[0]-a[0],b[1]-a[1])/6));for(let k=1;k<=n;k++)o.push([a[0]+(b[0]-a[0])*k/n,a[1]+(b[1]-a[1])*k/n])}return o}
// share of points on the wrong side of the best dividing line (0 = clean split)
function mixed(pa,pb){
  const v=[...pa.map(x=>[x,0]),...pb.map(x=>[x,1])].sort((a,b)=>a[0]-b[0]);
  let wrongB=0,wrongA=pa.length,best=wrongA;          // line before everything: all A wrong
  for(const[,g]of v){g?wrongB++:wrongA--;best=Math.min(best,wrongA+wrongB)}
  return best/v.length;
}
function findSplit(sts){
  let best=null;const D=sts.map(dense);
  for(let k=2;k<sts.length-1;k++){              // each part has at least two strokes
    const A=box(sts.slice(0,k)),B=box(sts.slice(k));
    const pa=D.slice(0,k).flat(),pb=D.slice(k).flat();
    const tie=Math.abs(k/sts.length-0.5)*0.01;
    const U=box(sts),ua=(U.w||1)*(U.h||1);
    if(A.w*A.h<ua*0.08||B.w*B.h<ua*0.08)continue;   // skip tiny parts like the two dots on top
    // side by side: A on the left, real y overlap
    if(A.w>14&&B.w>14&&B.x0>A.x0+A.w*0.5){
      const sc=Math.max(0.05,mixed(pa.map(p=>p[0]),pb.map(p=>p[0])))+tie,yo=(Math.min(A.y1,B.y1)-Math.max(A.y0,B.y0))/Math.min(A.h||1,B.h||1);
      if(sc<0.09&&yo>0.35&&(!best||sc<best.score))best={k,dir:'lr',score:sc,A,B};
    }
    // stacked: A on top
    if(A.h>14&&B.h>14&&B.y0>A.y0+A.h*0.5){
      const sc=Math.max(0.05,mixed(pa.map(p=>p[1]),pb.map(p=>p[1])))+tie,xo=(Math.min(A.x1,B.x1)-Math.max(A.x0,B.x0))/Math.min(A.w||1,B.w||1);
      if(sc<0.09&&xo>0.35&&(!best||sc<best.score))best={k,dir:'tb',score:sc,A,B};
    }
  }
  return best;
}
function restructure(sts,P,depth){
  if(depth>1||sts.length<2)return sts;
  const sp=findSplit(sts);if(!sp)return sts;
  let A=sts.slice(0,sp.k),B=sts.slice(sp.k);
  const T=(g,f)=>g.map(st=>{const n=st.map(f);n.fw=st.fw;return n});
  if(sp.dir==='lr'){
    const L=sp.A.x0,Rr=sp.B.x1,X0=(sp.A.x1+sp.B.x0)/2;
    const X1=Math.max(L+20,Math.min(Rr-20,X0+P.lr*0.13*(Rr-L)));
    const sa=(X1-L)/(X0-L||1),sb=(Rr-X1)/(Rr-X0||1),g=P.gap*9,o=P.stag*9;
    A=T(A,([x,y])=>[L+(x-L)*sa-g,y-o]);B=T(B,([x,y])=>[Rr-(Rr-x)*sb+g,y+o]);
  }else{
    const Tp=sp.A.y0,Bt=sp.B.y1,Y0=(sp.A.y1+sp.B.y0)/2;
    const Y1=Math.max(Tp+20,Math.min(Bt-20,Y0+P.tb*0.13*(Bt-Tp)));
    const sa=(Y1-Tp)/(Y0-Tp||1),sb=(Bt-Y1)/(Bt-Y0||1),g=P.gap*9;
    A=T(A,([x,y])=>[x,Tp+(y-Tp)*sa-g]);B=T(B,([x,y])=>[x,Bt-(Bt-y)*sb+g]);
  }
  return restructure(A,P,depth+1).concat(restructure(B,P,depth+1));
}


/* Variation that follows how calligraphers shape a character, not noise:
   one main stroke is written longer and heavier and the rest give way to it (主次);
   the centre is drawn in and the outer strokes reach out (中宫收紧);
   several horizontals differ in length and do not run parallel (横不等长、不平行);
   several verticals differ in length and lean towards or away from each other (竖有向背).
   How strongly, and small choices within each rule, change from writing to writing. */
function principles(sts,r,v){
  if(v<0.02||sts.length<2)return sts.map(()=>1);
  const len=st=>{let L=0;for(let i=1;i<st.length;i++)L+=Math.hypot(st[i][0]-st[i-1][0],st[i][1]-st[i-1][1]);return L};
  const B=box(sts),cw=B.w||1;
  const info=sts.map((st,i)=>{const a=st[0],b=st.at(-1),dx=b[0]-a[0],dy=b[1]-a[1],L=len(st);
    const type=Math.abs(dy)<Math.abs(dx)*0.45&&dx>0?'h':Math.abs(dx)<Math.abs(dy)*0.4&&dy>0?'v':dx>0&&dy>0?'na':dx<0&&dy>0?'pie':'o';
    const cx=st.reduce((t,p)=>t+p[0],0)/st.length,cy=st.reduce((t,p)=>t+p[1],0)/st.length;
    return{i,L,type,cx,cy}});
  const hs=info.filter(o=>o.type==='h'),vs=info.filter(o=>o.type==='v');
  // the main stroke
  const score=o=>o.L*({h:hs.length>1||o.L>cw*0.6?1:0.6,na:1.35,v:Math.abs(o.cx-(B.x0+B.x1)/2)<cw*0.2?0.9:0.5,pie:0.75,o:0.85}[o.type]);
  const main=info.reduce((a,b)=>score(b)>score(a)?b:a);
  const wm=sts.map(()=>1);
  const out=sts.map(st=>st.map(p=>p.slice()));
  const scaleFrom=(st,ax,ay,k)=>st.map(p=>[ax+(p[0]-ax)*k,ay+(p[1]-ay)*k]);
  if(main.L>cw*0.35){
    const st=out[main.i],k=1+v*(0.08+0.08*r());
    if(main.type==='h'){const a=st[0],b=st.at(-1);out[main.i]=scaleFrom(st,a[0]+(b[0]-a[0])*0.38,a[1]+(b[1]-a[1])*0.38,k)}
    else out[main.i]=scaleFrom(st,st[0][0],st[0][1],k);
    wm[main.i]=1+v*0.14;
  }
  // horizontals, top to bottom: alternate lengths and angles
  hs.filter(o=>o!==main).sort((a,b)=>a.cy-b.cy).forEach((o,j,arr)=>{
    const st=out[o.i],c=[o.cx,o.cy];
    const k=1-v*(j%2?0.1:0.04)*(0.6+0.8*r())-(arr.length>2&&j>0&&j<arr.length-1?v*0.05:0);
    const ang=(j%2?1:-1)*v*(0.6+1.2*r())*Math.PI/180;
    out[o.i]=st.map(p=>rot([c[0]+(p[0]-c[0])*k,c[1]+(p[1]-c[1])*k],c,ang));
    wm[o.i]*=1-v*0.06;
  });
  // verticals, left to right: the left one shorter, the right one longer, leaning towards each other
  if(vs.length>1){vs.filter(o=>o!==main).sort((a,b)=>a.cx-b.cx).forEach((o,j,arr)=>{
    const st=out[o.i],f=arr.length>1?j/(arr.length-1):0.5;
    const k=1+v*(-0.07+0.11*f)*(0.7+0.6*r()),ang=v*(f-0.5)*-2.2*Math.PI/180;
    out[o.i]=scaleFrom(st,st[0][0],st[0][1],k).map(p=>rot(p,st[0],ang));
  })}
  // draw the centre in, let the outer strokes reach out
  const cx=(B.x0+B.x1)/2,cy=(B.y0+B.y1)/2,R0=Math.max(B.w,B.h)/2||1;
  const pull=v*(0.06+0.04*r());
  for(let i=0;i<out.length;i++)out[i]=out[i].map(p=>{const d=Math.hypot(p[0]-cx,p[1]-cy)/R0,k=1-pull+pull*1.6*Math.min(1,d);return[cx+(p[0]-cx)*k,cy+(p[1]-cy)*k]});
  for(let i=0;i<out.length;i++)out[i].fw=sts[i].fw;
  sts.splice(0,sts.length,...out);
  return wm;
}

/* Turn one character's median strokes into brush strokes for one writing. */
export function writeChar(strokes,h,r,opt){
  const m=opt.mess, amp=0.12+m*1.05;
  const cl=v=>Math.max(-1.3,Math.min(1.3,v));
  strokes=strokes.map(st=>{const n=st.map(p=>p.slice());n.fw=st.fw;return n});
  const wms=principles(strokes,r,opt.form??0.5);
  strokes.forEach((st,i)=>{if(st.fw)st.fw=st.fw.map(w=>w*wms[i])});
  strokes=restructure(strokes,{lr:cl(opt.lr+h.lrB+gauss(r)*0.12*amp),tb:cl(opt.tb+h.tbB+gauss(r)*0.12*amp),gap:cl(opt.gap+h.gapB+gauss(r)*0.15*amp),stag:cl(opt.stag+h.stagB+gauss(r)*0.15*amp)},0);
  const slant=(opt.slant-0.5)*0.5;           // radians-ish shear
  const C=[128,128];
  const cRot=gauss(r)*0.018*amp+(opt.tilt||0)*Math.PI/180, cSc=1+gauss(r)*0.035*amp, cdx=gauss(r)*3*amp, cdy=gauss(r)*3*amp;
  const res=[];
  for(const st of strokes){
    let pts=st.map(p=>p.slice());const fw=st.fw;
    // stroke direction
    const a=pts[0],b=pts[pts.length-1];
    const dx=b[0]-a[0],dy=b[1]-a[1],len=Math.hypot(dx,dy);
    // habit: horizontal strokes rise to the right
    if(len>20&&Math.abs(dy)<Math.abs(dx)*0.5&&dx>0){
      const ang=-(h.rise*(0.6+m*0.8)+gauss(r)*1.2*amp)*Math.PI/180;
      pts=pts.map(p=>rot(p,a,ang));
    }
    // per-stroke jitter: shift, rotate about start, length
    const sdx=gauss(r)*2.4*amp,sdy=gauss(r)*2.4*amp,sr=gauss(r)*0.035*amp,sl=h.lenBias*(1+gauss(r)*0.06*amp);
    pts=pts.map(p=>{let q=[a[0]+(p[0]-a[0])*sl,a[1]+(p[1]-a[1])*sl];q=rot(q,a,sr);return[q[0]+sdx,q[1]+sdy]});
    // per-point jitter
    pts=pts.map((p,i)=>i===0||i===pts.length-1?[p[0]+gauss(r)*1*amp,p[1]+gauss(r)*1*amp]:[p[0]+gauss(r)*1.1*amp,p[1]+gauss(r)*1.1*amp]);
    // rounder corners when messy
    pts=chaikin(pts,Math.min(0.32,(h.curl*0.5+m*0.6)*0.32));
    // whole-character habits and jitter
    pts=pts.map(p=>{
      let x=(p[0]-C[0])*h.narrow*h.tight*cSc, y=(p[1]-C[1])*h.tight*cSc;
      x+= -y*slant;                 // lean
      [x,y]=rot([x,y],[0,0],cRot);
      return[x+C[0]+cdx,y+C[1]+cdy];
    });
    let path=catmull(pts,1.1);
    // low-frequency wobble across the stroke
    const ph=r()*6.28,fr=0.02+r()*0.03,wob=(0.4+m*1.6)*(opt.tool==='pen'?0.6:1);
    path=path.map((p,i)=>{
      const q=path[Math.min(i+1,path.length-1)],o=path[Math.max(i-1,0)];
      let nx=-(q[1]-o[1]),ny=q[0]-o[0];const nl=Math.hypot(nx,ny)||1;
      const w=Math.sin(i*fr+ph)*wob;return[p[0]+nx/nl*w,p[1]+ny/nl*w];
    });
    res.push(shape(path,h,r,opt,fw));
  }
  return res;
}

/* Give each point a width and an ink amount. */
function shape(path,h,r,opt,fw){
  const n=path.length, L=[0];
  for(let i=1;i<n;i++)L.push(L[i-1]+Math.hypot(path[i][0]-path[i-1][0],path[i][1]-path[i-1][1]));
  const total=L[n-1]||1;
  // curvature
  const turn=path.map((p,i)=>{
    const a=path[Math.max(0,i-4)],c=path[Math.min(n-1,i+4)];
    const a1=Math.atan2(p[1]-a[1],p[0]-a[0]),a2=Math.atan2(c[1]-p[1],c[0]-p[0]);
    let d=Math.abs(a2-a1);if(d>Math.PI)d=2*Math.PI-d;return d;
  });
  const end=path[n-1],pre=path[Math.max(0,n-8)];
  const ex=end[0]-pre[0],ey=end[1]-pre[1];
  // ending style
  let kind='press';
  const hookAt=(()=>{for(let i=Math.floor(n*0.7);i<n-3;i++)if(turn[i]>1.1)return L[i];return -1})();
  if(total<26)kind='dot';
  else if(hookAt>0&&total-hookAt<total*0.3)kind='hook';
  else if(ex<-0.3*Math.abs(ey)&&ey>0)kind='pie';
  else if(ex>0.3*Math.abs(ey)&&ey>0.2*ex&&total>45)kind='na';
  else if(Math.abs(ey)>Math.abs(ex)*2&&ey>0&&total>70&&r()<0.45)kind='needle';
  const pen=opt.tool==='pen';
  if(!pen)return brushShape(path,h,r,opt,L,total,turn,hookAt,fw);
  const W=(pen?5.5:21)*(0.55+opt.press*0.9)*h.weight*(pen?1:1-opt.speed*0.25);
  const sp=opt.speed;
  const out=[];
  for(let i=0;i<n;i++){
    const s=L[i],t=s/total,rem=total-s;
    // brush speed: slow at start, end and corners
    const v=Math.min(1,s/9)*Math.min(1,rem/12+0.3)/(1+turn[i]*2.2);
    let w=pen?1-v*0.15:0.8+(1-v)*0.3;
    if(!pen){
      if(s<6)w*=0.78+s*0.05;                            // entry press
      if(kind==='dot')w=0.45+Math.sin(Math.min(1,t*1.15)*Math.PI*0.62)*0.95;
      else if(kind==='pie'){const k=0.35+h.hookLong*0.2;if(t>1-k)w*=Math.pow((1-t)/k,0.9)+0.03}
      else if(kind==='na'){if(t>0.55&&t<0.88)w*=1+(t-0.55)*1.1;if(t>=0.88)w*=1.36*Math.pow((1-t)/0.12,0.8)+0.02}
      else if(kind==='hook'){if(s>hookAt){const k=Math.max(4,rem+(s-hookAt));w*=Math.pow(rem/k,0.8)+0.02}else if(hookAt-s<6)w*=1.15}
      else if(kind==='needle'){if(t>0.65)w*=Math.pow((1-t)/0.35,0.7)+0.03}
      else if(rem<7)w*=1.06-(7-rem)*0.03;                // press at end
    }else{
      if(s<3)w*=0.7+s*0.1;
      if(rem<4)w*=0.65+rem*0.09;
    }
    const ink=pen?1:Math.max(0,1-sp*sp*1.2*Math.pow(t,1.6)*(0.6+v*0.6));
    out.push({x:path[i][0],y:path[i][1],w:Math.max(0.3,w*W),ink});
  }
  return{pts:out,len:total,seed:(r()*1e9)|0};
}

/* Brush strokes written the way a calligrapher writes them: each kind of stroke has its own
   entry (藏锋, hidden tip), pressing and lifting along the way (提按), and its own ending
   (回锋 turning back, or 出锋 letting the tip out). Widths are in the 256 grid. */
function brushShape(path,h,r,opt,L,total,turn,hookAt,fw){
  const n=path.length;
  const idxAt=d=>{let i=0;while(i<n-1&&L[i]<d)i++;return i};
  const unit=(a,b)=>{const x=b[0]-a[0],y=b[1]-a[1],l=Math.hypot(x,y)||1;return[x/l,y/l]};
  const ds=unit(path[0],path[idxAt(Math.min(10,total*0.4))]);
  const de=unit(path[idxAt(Math.max(0,total-10,total*0.6))],path[n-1]);
  const flat=v=>Math.abs(v[1])<Math.abs(v[0])*0.55, down=v=>v[1]>0&&Math.abs(v[1])>=Math.abs(v[0])*0.55;
  let kind;
  if(total<26)kind='dot';
  else if(hookAt>0&&total-hookAt<total*0.3)kind='hook';
  else if(ds[0]>0.3&&ds[1]<-0.25&&total<90&&de[1]<0)kind='ti';
  else if(de[0]<-0.3*Math.abs(de[1])&&de[1]>0)kind='pie';
  else if(de[0]>0.3*Math.abs(de[1])&&de[1]>0.2*de[0]&&total>45&&!flat(ds))kind='na';
  else if(flat(de))kind='heng';
  else if(down(de))kind=total>70&&r()<0.4?'needle':'shu';
  else kind='heng';
  // corners in the middle of a stroke (横折 and the like): press into the turn
  const corners=[];
  for(let i=3;i<n-3;i++)if(turn[i]>0.85&&turn[i]>=turn[i-1]&&turn[i]>=turn[i+1]&&L[i]>total*0.12&&L[i]<total*0.88&&(!corners.length||L[i]-corners.at(-1)>12))corners.push(L[i]);
  const W=21*(0.55+opt.press*0.9)*h.weight*(1-opt.speed*0.25);
  const ss=(a,b,x)=>{const t=Math.max(0,Math.min(1,(x-a)/(b-a)));return t*t*(3-2*t)};
  const bump=(x,c,wd)=>Math.exp(-(((x-c)/wd)**2));
  const sp=opt.speed,lift=0.04+0.05*sp;           // writing faster lifts the brush more in the middle
  const FT=[0,0.03,0.07,0.12,0.2,0.35,0.5,0.65,0.8,0.88,0.93,0.97,1];
  const fwAt=t=>{let k=1;while(k<FT.length-1&&FT[k]<t)k++;const f=Math.max(0,Math.min(1,(t-FT[k-1])/(FT[k]-FT[k-1])));return fw[k-1]+(fw[k]-fw[k-1])*f};
  const wph=r()*6.28;
  const wAt=(s,i)=>{
    const t=s/total,rem=total-s;
    if(fw){
      // the Kaiti stroke's own width here, with this writer's pressing and lifting on top
      let w=fwAt(t)/21*(1-lift*0.6*Math.sin(Math.PI*t))*(1+0.05*Math.sin(t*7+wph)*(0.3+opt.mess));
      if(kind==='pie'||kind==='needle'||kind==='ti'||kind==='hook')w*=1-0.3*sp*ss(0.7,1,t);   // faster lets the tip out sooner
      return w*1.2;              // a brush writes a little bolder than the printed Kaiti
    }
    let w=0.84-lift*Math.sin(Math.PI*t)/(1+turn[i]*3);
    if(kind!=='na'&&kind!=='dot')w*=1+0.16*bump(s,5,8);      // the press after the hidden entry
    for(const c of corners)w*=1+0.32*bump(s,c,5)-0.08*bump(s,c-9,4);
    switch(kind){
      case 'heng':w*=1+0.12*bump(rem,6,7);break;                  // press down before turning back
      case 'shu':w*=1+0.06*bump(rem,6,7);break;                   // 垂露: dew-drop end
      case 'needle':w*=1-0.94*ss(total*0.6,total,s);break;      // 悬针: needle end
      case 'pie':w*=1-0.93*ss(total*(0.25+h.hookLong*0.15),total,s);break;
      case 'ti':w*=1-0.95*ss(total*0.2,total,s);break;
      case 'hook':if(s<hookAt)w*=1+0.3*bump(s,hookAt-3,5);else w*=(1.25)*(1-0.95*ss(hookAt,total,s));break;
      case 'na':{const k=0.8;w=t<k?0.32+1.2*ss(0,k,t):1.52*(1-0.94*ss(k,1,t));break}  // light in, heavy foot, tip out flat
      case 'dot':w=0.35+1.05*ss(0,0.7,t)-0.1*ss(0.85,1,t);break;
    }
    return w;
  };
  const out=[];
  const inkAt=(t,v)=>Math.max(0.3,1-sp*sp*1.2*Math.pow(t,1.6)*(0.6+v*0.6));   // the middle of the brush never runs fully dry
  // hidden entry: the tip comes in against the direction of the stroke, then turns
  const hidden=!fw&&['heng','shu','needle','hook','pie','ti'].includes(kind);
  if(hidden){
    // the tip lands a little up and to the left, then presses down to the right into the stroke,
    // which gives the slanted head of a regular-script stroke
    const ex=0.72,ey=0.69,a=W*(0.2+0.08*(1-opt.mess));
    for(let k=0;k<5;k++){const f=k/5;out.push({x:path[0][0]-ex*a*(1-f),y:path[0][1]-ey*a*(1-f),w:W*(0.5+0.45*f),ink:1,cap:1})}
  }
  for(let i=0;i<n;i++){
    const s=L[i],t=s/total,rem=total-s;
    const v=Math.min(1,s/9)*Math.min(1,rem/12+0.3)/(1+turn[i]*2.2);
    out.push({x:path[i][0],y:path[i][1],w:Math.max(0.25,wAt(s,i)*W),ink:inkAt(t,v)});
  }
  // turning back at the end (回锋) for strokes that end with a press
  if(!fw&&(kind==='heng'||kind==='shu'||kind==='dot')){
    // press down to the lower right, then lift back towards the stroke
    const e=out.at(-1),q=W*0.08;
    const S=[[0.55,0.6,1],[0.7,0.35,0.9],[0.35,0,0.72]];
    for(const[fx,fy,fw]of S)out.push({x:path[n-1][0]+q*fx-de[0]*q*(1-fy)*0.6,y:path[n-1][1]+q*fy,w:e.w*fw,ink:1,cap:1});
  }
  return{pts:out,len:total,seed:(r()*1e9)|0,kind};
}

/* links between strokes when writing fast */
// direction a stroke leaves (end) or arrives (start), as a unit vector
export function dirOf(pts,atEnd){const n=pts.length,k=Math.min(6,n-1);const a=atEnd?pts[n-1-k]:pts[0],b=atEnd?pts[n-1]:pts[k];const l=Math.hypot(b.x-a.x,b.y-a.y)||1;return{x:(b.x-a.x)/l,y:(b.y-a.y)/l}}
// a short thread that leaves along the last stroke and arrives along the next one;
// skipped when it would have to double back or cross the character
export function makeLink(a,da,b,db,maxD,r){
  const dx=b.x-a.x,dy=b.y-a.y,d=Math.hypot(dx,dy);
  if(d<1||d>maxD)return null;
  if((da.x*dx+da.y*dy)/d<-0.1)return null;          // the next stroke is behind the pen
  if((db.x*dx+db.y*dy)/d<-0.5)return null;          // would arrive going backwards
  const k=d*0.3;
  return{a,b,c1:{x:a.x+da.x*k,y:a.y+da.y*k},c2:{x:b.x-db.x*k,y:b.y-db.y*k},al:0.55+r()*0.3};
}
export function links(strokes,r,opt){
  // threads inside a character only when the writer chose to write fast; a dry brush alone does not add them
  const sp=opt.baseSpeed??opt.speed,o=[];if(sp<0.6)return o;
  for(let i=0;i<strokes.length-1;i++){
    if(r()>sp*0.9-0.35)continue;
    const A=strokes[i].pts,B=strokes[i+1].pts;
    const l=makeLink(A.at(-1),dirOf(A,true),B[0],dirOf(B,false),40,r);
    if(l)o.push(l);
  }
  return o;
}

/* ---------- drawing ---------- */
let tmp=null,tctx=null,gcv=null,gctx=null,canvasFactory=null;
/** Use your own canvas maker, e.g. node-canvas's createCanvas, where there is no DOM. */
export function setCanvasFactory(fn){canvasFactory=fn;tmp=tctx=gcv=gctx=null}
function makeCanvas(w,h){
  const c=canvasFactory?canvasFactory(w,h):typeof OffscreenCanvas!=='undefined'?new OffscreenCanvas(w,h):document.createElement('canvas');
  if(c.width!==w)c.width=w;if(c.height!==h)c.height=h;
  return c;
}
function ensureTmp(w,h){
  if(!tmp){tmp=makeCanvas(w,h);tctx=tmp.getContext('2d')}
  if(tmp.width<w||tmp.height<h){tmp.width=Math.max(tmp.width,w);tmp.height=Math.max(tmp.height,h)}
}
function ensureGlyphCanvas(w,h){
  if(!gcv){gcv=makeCanvas(w,h);gctx=gcv.getContext('2d')}
  if(gcv.width<w||gcv.height<h){gcv.width=Math.max(gcv.width,w);gcv.height=Math.max(gcv.height,h)}
}
const INK='#121110',PENINK='#1d2340';
// region: [x,y,w,h] in canvas pixels limits the work to one character's box
export function drawStroke(ctx,st,upto,sc,ox,oy,opt,region){
  const P=st.pts.slice(0,Math.max(2,upto));if(P.length<2)return;
  const X=p=>p.x*sc+ox,Y=p=>p.y*sc+oy;
  const cw=ctx.canvas.width,ch=ctx.canvas.height;
  let [rx,ry,rw,rh]=region||[0,0,cw,ch];
  rx=Math.max(0,Math.floor(rx));ry=Math.max(0,Math.floor(ry));rw=Math.min(cw-rx,Math.ceil(rw));rh=Math.min(ch-ry,Math.ceil(rh));
  if(rw<=0||rh<=0)return;
  ensureTmp(cw,ch);
  tctx.setTransform(1,0,0,1,0,0);tctx.clearRect(rx,ry,rw,rh);
  tctx.globalCompositeOperation='source-over';
  tctx.fillStyle=opt.color||(opt.tool==='pen'?PENINK:INK);
  const r=rng(st.seed);
  if(opt.tool!=='pen'){stampBrush(P,X,Y,sc,opt,r)}else{
  // outline
  const L=[],R=[];
  for(let i=0;i<P.length;i++){
    const a=P[Math.max(0,i-1)],b=P[Math.min(P.length-1,i+1)];
    let nx=-(b.y-a.y),ny=b.x-a.x;const nl=Math.hypot(nx,ny)||1;nx/=nl;ny/=nl;
    const rough=opt.tool==='pen'?0:(r()-0.5)*0.12;
    const hw=P[i].w/2;
    L.push([X(P[i])+nx*hw*(1+rough)*sc,Y(P[i])+ny*hw*(1+rough)*sc]);
    R.push([X(P[i])-nx*hw*(1-rough)*sc,Y(P[i])-ny*hw*(1-rough)*sc]);
  }
  tctx.beginPath();tctx.moveTo(L[0][0],L[0][1]);
  for(const p of L)tctx.lineTo(p[0],p[1]);
  for(let i=R.length-1;i>=0;i--)tctx.lineTo(R[i][0],R[i][1]);
  tctx.closePath();tctx.fill();
  // fill the core with round stamps too: where a stroke turns sharply the outline crosses
  // itself and would leave holes
  tctx.beginPath();
  for(let i=0;i<P.length;i++){const rr=P[i].w/2*sc*(i===0||i===P.length-1?1:0.9),x=X(P[i]),y=Y(P[i]);tctx.moveTo(x+rr,y);tctx.arc(x,y,rr,0,6.2832)}
  tctx.fill();
  }
  // dry brush: bristles run out of ink
  if(opt.tool!=='pen'){
    tctx.globalCompositeOperation='destination-out';
    const nb=14;
    for(let b=0;b<nb;b++){
      const off=((b+0.5)/nb-0.5)*1.22, thr=Math.max(0,(Math.abs(off)-0.25)*1.6)*(0.7+0.5*r());   // the inner hairs never dry out   // outer hairs run dry first, the middle last
      const mw=P.reduce((a,p)=>a+p.w,0)/P.length;
      tctx.lineWidth=Math.max(0.6,mw*sc*1.22/nb*(0.55+r()*0.6));
      tctx.strokeStyle=`rgba(0,0,0,${0.55+r()*0.3})`;
      let on=false;tctx.beginPath();
      // streaks come and go in short broken lengths, the way paper shows through a dry brush
      const ph=r()*50,fq=0.15+r()*0.2;
      for(let i=1;i<P.length;i++){
        const p=P[i];
        const gapNow=Math.sin(i*fq+ph)+Math.sin(i*fq*2.3+ph*1.7)*0.6<-0.2;
        // smoothed direction over a few points, so a streak follows the stroke and never cuts across it
        const a=P[Math.max(0,i-4)],c=P[Math.min(P.length-1,i+4)];let nx=-(c.y-a.y),ny=c.x-a.x;const nl=Math.hypot(nx,ny)||1;
        const tn=nl<1e-6?9:Math.abs(Math.atan2(c.y-p.y,c.x-p.x)-Math.atan2(p.y-a.y,p.x-a.x));
        const bend=Math.min(tn,6.2832-tn)>0.45;            // no streaks through corners and hooks
        const dry=p.ink<thr&&!p.cap&&!bend&&!gapNow;               // the entry and the turn-back at the ends stay solid
        const x=X(p)+nx/nl*off*p.w*sc,y=Y(p)+ny/nl*off*p.w*sc;
        if(dry){if(!on){tctx.moveTo(x,y);on=true}else tctx.lineTo(x,y)}else if(on){tctx.stroke();tctx.beginPath();on=false}
      }
      if(on)tctx.stroke();
    }
    tctx.globalCompositeOperation='source-over';
  }
  ctx.globalAlpha=opt.alpha||(opt.tool==='pen'?0.95:0.9);
  ctx.drawImage(tmp,rx,ry,rw,rh,rx,ry,rw,rh);
  ctx.globalAlpha=1;
}

/* The brush tip is a slightly flattened oval held at a fixed slant, so horizontal strokes come
   out thinner than vertical ones (横细竖粗) and heads and corners get slanted facets.
   A faint wider pass underneath is the ink spreading into the paper (洇墨). */
function stampBrush(P,X,Y,sc,opt,r){
  const asp=1-0.75*(opt.side??0.4),rot=(opt.nib??-20)*Math.PI/180,kx=1/Math.sqrt(asp);
  const pts=[];
  for(let i=0;i<P.length;i++){
    if(i){const a=P[i-1],b=P[i],d=Math.hypot(X(b)-X(a),Y(b)-Y(a)),m=Math.max(0.35,Math.min(a.w,b.w)/2*sc*asp*0.6),k=Math.min(8,Math.ceil(d/m));
      for(let j=1;j<k;j++){const f=j/k;pts.push([X(a)+(X(b)-X(a))*f,Y(a)+(Y(b)-Y(a))*f,(a.w+(b.w-a.w)*f)/2*sc,a.ink])}}
    pts.push([X(P[i]),Y(P[i]),P[i].w/2*sc,P[i].ink]);
  }
  const ell=(g,grow,add,every,wet)=>{tctx.beginPath();
    for(let i=0;i<pts.length;i+=every){const[x,y,rr,ink]=pts[i];if(wet&&ink<0.8)continue;const j=1+(r()-0.5)*0.07;const rx=(rr*kx*grow+add)*j,ry=(rr*kx*asp*grow+add)*j;tctx.moveTo(x+rx*Math.cos(rot),y+rx*Math.sin(rot));tctx.ellipse(x,y,rx,ry,rot,0,6.2832)}
    tctx.globalAlpha=g;tctx.fill();tctx.globalAlpha=1};
  ell(0.16,1.03,0.35,2,true);     // ink spreading into the paper, only where the brush is wet
  ell(1,1,0,1);
}
export function drawLink(ctx,l,sc,ox,oy,opt,frac=1){
  if(!l.c1)return;
  ctx.save();ctx.strokeStyle=opt.color||(opt.tool==='pen'?PENINK:INK);ctx.globalAlpha=l.al;ctx.lineCap='round';
  const lw=l.lw||Math.max(0.7,(opt.tool==='pen'?1.2:1.8)*sc);
  const P=t=>{const u=1-t;return[u*u*u*l.a.x+3*u*u*t*l.c1.x+3*u*t*t*l.c2.x+t*t*t*l.b.x,u*u*u*l.a.y+3*u*u*t*l.c1.y+3*u*t*t*l.c2.y+t*t*t*l.b.y]};
  const N=18;let p=P(0);
  for(let i=1;i<=N*frac;i++){const t=i/N,q=P(t);
    ctx.lineWidth=lw*(0.3+0.7*Math.abs(1-2*t)**1.5);   // thin in the middle, fuller where it meets the strokes
    ctx.beginPath();ctx.moveTo(p[0]*sc+ox,p[1]*sc+oy);ctx.lineTo(q[0]*sc+ox,q[1]*sc+oy);ctx.stroke();p=q}
  ctx.restore();
}


/* ---------- high-level API ---------- */
export const DEFAULTS=Object.freeze({
  tool:'brush',   // 'brush' or 'pen'
  mess:0.35,      // 潦草度 0..1: how much small irregularity
  slant:0.55,     // 倾斜 0..1, 0.5 upright
  press:0.5,      // 笔压 0..1
  speed:0.4,      // 速度 0..1: faster is thinner, drier, more threads
  side:0.4,       // 笔锋 0 centred tip (round) .. 1 side of the brush (flat)
  form:0.55,      // 结字变化 0 regular .. 1 strong main stroke, tight centre
  lr:0,tb:0,gap:0,stag:0,   // structure, -1..1: left-right ratio, top-bottom ratio, spacing, left higher
  tilt:0,         // extra lean of the whole character, degrees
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
export function write(strokes,{seed=1,hand=1,...options}={}){
  const h=typeof hand==='number'?makeHand(hand):hand;
  const opt={...DEFAULTS,...options};
  if(opt.nib===undefined)opt.nib=-20+(h.nib||0);
  const r=rng((seed>>>0)^0x9e3779b9);
  const st=writeChar(strokes,h,r,opt);
  const g={strokes:st,links:links(st,r,opt),options:opt};
  g.box=measure(g);
  return g;
}
/**
 * Paint a written character. (x,y) is the top-left of its square and size its side in canvas
 * pixels (the 256 box is scaled to fit, like a font em). frac 0..1 draws only the first part,
 * for stroke-by-stroke animation. color overrides the ink colour.
 */
export function draw(ctx,glyph,{x=0,y=0,size=256,frac=1,color,alpha}={}){
  const o={...glyph.options};
  if(color)o.color=color;if(alpha)o.alpha=alpha;
  // Paint the character on its own small canvas at the resolution the target will show it,
  // then place that canvas with drawImage, so the target's transform (scale, rotation,
  // translation), shadow and alpha apply exactly as they would to fillText.
  const t=typeof ctx.getTransform==='function'?ctx.getTransform():{a:1,b:0,c:0,d:1};
  const k=Math.max(Math.hypot(t.a,t.b),Math.hypot(t.c,t.d))||1;
  const PAD=0.25,box=size*(1+2*PAD);   // brush ink can reach past the 256 box
  const px=Math.max(8,Math.min(4096,Math.ceil(box*k)));
  ensureGlyphCanvas(px,px);
  gctx.setTransform(1,0,0,1,0,0);gctx.globalAlpha=1;gctx.globalCompositeOperation='source-over';gctx.clearRect(0,0,gcv.width,gcv.height);   // all of it: smoothing samples just past the source rect
  const sc=px/(256*(1+2*PAD)),off=256*PAD*sc,region=[0,0,px,px];
  const st=glyph.strokes,total=st.length*Math.max(0,Math.min(1,frac));
  st.forEach((s,i)=>{if(i<total){const part=Math.min(1,total-i);drawStroke(gctx,s,Math.ceil(s.pts.length*part),sc,off,off,o,region)}});
  if(frac>=1)for(const l of glyph.links)drawLink(gctx,l,sc,off,off,o);
  ctx.drawImage(gcv,0,0,px,px,x-size*PAD,y-size*PAD,box,box);
}
/** Load, write and paint in one call. Returns the written glyph, or null when it is not in the data. */
export async function drawChar(ctx,ch,{loader,seed,hand,x,y,size,color,...options}={}){
  const strokes=await(loader||(drawChar.loader||=createLoader())).load(ch);
  if(!strokes)return null;
  const g=write(strokes,{seed,hand,...options});
  draw(ctx,g,{x,y,size,color});
  return g;
}
