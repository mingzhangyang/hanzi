/*
 * 骨架与结字: read each stroke of the Kaiti skeleton as the segments a calligrapher thinks in
 * (横 竖 撇 捺 点 提 钩), then shape the character: parts, main stroke, tight centre, posture.
 * Strokes that touch in the model still touch afterwards.
 */
import {gauss,clamp,lerp,smooth,dist,unit,dirTo,rotate,polyLen,resample,relax,fitCurve,bounds} from './util.js';

/* ---------- reading the skeleton ---------- */
const STEP=2;
const angle=(a,b)=>Math.atan2(a[0]*b[1]-a[1]*b[0],a[0]*b[0]+a[1]*b[1]);   // signed turn from a to b
const median=a=>{const s=[...a].sort((x,y)=>x-y);return s[s.length>>1]};

/* where a polyline turns sharply: [{i,at,turn}]. Directions are taken a little away from the
   point itself, because the data rounds its corners off. */
function corners(p){
  const n=p.length,at=i=>p[clamp(i,0,n-1)],T=p.map((_,i)=>i<3||i>n-4?0:angle(dirTo(at(i-9),at(Math.max(i-3,1))),dirTo(at(Math.min(i+3,n-2)),at(i+9))));
  const out=[];
  for(let i=3;i<n-3;i++){
    const a=Math.abs(T[i]);if(a<0.8)continue;
    let top=true;for(let j=Math.max(0,i-7);j<=Math.min(n-1,i+7);j++)if(Math.abs(T[j])>a||(Math.abs(T[j])===a&&j<i))top=false;
    if(!top)continue;
    // put the corner back where the two directions meet
    const A=at(i-4),B=at(i+4),u=dirTo(at(i-9),A),v=dirTo(B,at(i+9)),den=u[0]*v[1]-u[1]*v[0];let q=p[i];
    if(Math.abs(den)>0.35){const s=((B[0]-A[0])*v[1]-(B[1]-A[1])*v[0])/den,c=[A[0]+u[0]*s,A[1]+u[1]*s];if(s>0&&dist(c,p[i])<10)q=c}
    out.push({i,at:q,turn:T[i]});
  }
  return out;
}
/* Medians begin and end inside the printed serif, with a small dog-leg. Straighten it: the brush
   model makes its own heads. */
function trimHead(p){
  const n=p.length;if(n<14)return p;
  const c=Math.min(7,Math.floor(n/4)),main=dirTo(p[c],p[Math.min(n-1,c+8)]),own=dirTo(p[0],p[3]);
  if(Math.abs(angle(own,main))<0.16)return p;
  const q=p[c],back=clamp((q[0]-p[0][0])*main[0]+(q[1]-p[0][1])*main[1],2,14);
  return[[q[0]-main[0]*back,q[1]-main[1]*back],...p.slice(c)];
}
const trimTail=p=>trimHead([...p].reverse()).reverse();

function kindOf(p,fw,first,last){
  const a=p[0],b=p.at(-1),dx=b[0]-a[0],dy=b[1]-a[1],L=polyLen(p),whole=first&&last,top=fw?Math.max(...fw):0;
  const thinEnd=!!fw&&last&&fw[12]<0.62*median(fw)&&fw[10]<0.85*fw[5];
  if(whole&&fw){
    const blunt=fw[12]>0.5*top,swells=fw[1]<0.62*Math.max(...fw.slice(6,11));
    if(dy>0&&dx>0.3*dy&&dy>0.36*dx&&blunt)return'd';                    // 点, 长点 (反捺)
    if(L<62&&dy>0&&dx<=0.3*dy&&dx>-1.2*dy&&swells&&blunt)return'd';      // the left dot of 心 小
    if(L<34&&dx>0&&dy>0.36*dx&&dy>0)return'd';
  }
  if(whole&&dx>0&&dy<-0.24*dx&&(thinEnd||L<34))return't';
  if(dx>0&&dy>=-0.5*dx&&dy<0.46*dx){
    if(whole&&L>70&&dy>0&&fw&&Math.max(...fw.slice(7,11))>1.3*fw[4]&&fw[12]<0.5*top)return'n';   // 平捺, under 辶
    return dy>0.36*dx&&L>50?(last&&!first&&fw&&fw[12]>0.48*fw[10]?'v':'n'):'h'}
  if(dy>0&&Math.abs(dx)<0.4*dy)return dx<(first?-0.12:-0.24)*dy&&thinEnd?'p':'v';
  if(dx<0&&dy>0)return'p';
  if(dx>0&&dy>0)return last&&!first&&fw&&fw[12]>0.48*fw[10]?'v':'n';   // 撇点 ends in a press, not in a foot
  return dx>0?'t':'p';
}
function readStroke(st){
  const fw=st.fw;let p=resample(st,STEP);const total=polyLen(p);
  let cs=total<30?[]:corners(p).filter(c=>c.i>7||total<44&&c.i>5);
  cs=cs.filter(c=>c.i>12||dirTo(p[0],c.at)[1]<0.4||c.turn<0);           // the dog-leg of a printed head, not a turn
  // the last turn: a hook, or only the brush settling at the end?
  let hook=null;const lc=cs.at(-1);
  if(lc){
    const tail=polyLen(p.slice(lc.i)),before=dirTo(p[Math.max(0,lc.i-7)],p[Math.max(0,lc.i-2)]),e=p.at(-1),d=dirTo(lc.at,e);
    const prevLen=polyLen(p.slice(cs.length>1?cs.at(-2).i:0,lc.i));
    const thin=!fw||fw[12]<0.55*median(fw);
    if(thin&&tail<Math.max(62,prevLen*0.5)){
      if(tail<48&&before[1]>0.75&&before[0]<0.5&&d[0]<-0.3&&d[1]<0.35)hook={dir:'left',len:tail};
      else if(d[1]<-0.6&&before[0]>-0.2)hook={dir:'up',len:tail};
      else if(before[0]>0.75&&d[0]<0&&d[1]>0.3&&tail<Math.max(30,prevLen*0.42))hook={dir:'down',len:tail};
    }
    if(!hook&&tail<16&&total>40){p=p.slice(0,lc.i+1);cs.pop()}
  }
  // down, round the bend and up into a hook (乚, 心, 九) is one curve, not a corner
  if(hook&&hook.dir==='up')cs=cs.filter((c,k)=>k===cs.length-1||!(c.turn<0&&dirTo(p[Math.max(0,c.i-6)],p[c.i])[1]>0.6));
  const cut=[0,...cs.map(c=>c.i),p.length-1],segs=[];
  for(let k=0;k<cut.length-1;k++){
    const first=k===0,last=k===cut.length-2;
    let q=p.slice(cut[k],cut[k+1]+1);
    if(!first){q=q.slice(Math.min(3,q.length-2));q.unshift(cs[k-1].at)}
    if(!last){q=q.slice(0,Math.max(1,q.length-3));q.push(cs[k].at)}
    q=resample(q,STEP);
    if(first&&total>=30)q=trimHead(q);
    const isHook=last&&hook&&k>0;
    let kind=isHook?'g':kindOf(q,fw,first,last);
    if(last&&!isHook&&(kind==='h'||kind==='v'))q=trimTail(q);
    if(last&&hook&&!isHook)kind='c';
    q=resample(q,STEP);
    const curve=!isHook&&q.length>4&&fitCurve(q,kind==='c'?3:6);     // one clean gesture instead of the grid's zigzag
    segs.push({kind,p:curve?resample(curve,STEP):relax(q,isHook?1:q.length>30?24:10)});
  }
  // the body that carries an upward hook bends all the way: treat it as a curve
  if(hook&&hook.dir==='up'&&segs.length>1&&segs.at(-2).kind!=='h')segs.at(-2).kind='c';
  // brush weight relative to a normal stroke running in this direction
  const m=fw?median(fw):11,all=segs.flatMap(s=>s.p),d=dirTo(all[0],all.at(-1)),want=9.5+4.5*Math.abs(d[1]);
  return{segs,hook,rel:clamp(Math.pow(m/want,0.7),0.72,1.12)};
}
const cache=new WeakMap();
/** Strokes of one character as segments. Read once per loaded character. */
export function readCharacter(strokes){
  let c=cache.get(strokes);
  if(!c){c=strokes.map(readStroke);unhookBoxes(c);findJoints(c);cache.set(strokes,c)}
  return c.map(s=>({...s,segs:s.segs.map(g=>({...g,p:g.p.map(v=>v.slice())}))}));
}
/* 口 日 目 田: a turning stroke closed by a horizontal under it ends in a press, not a hook */
function unhookBoxes(sts){
  sts.forEach((s,i)=>{
    if(s.segs.length!==3||s.segs[0].kind!=='h'||s.segs[1].kind!=='v'||!'gp'.includes(s.segs[2].kind)||polyLen(s.segs[2].p)>30)return;
    const c=s.segs[1].p.at(-1);
    for(let j=i+1;j<sts.length;j++){const g=sts[j].segs;if(g.length===1&&g[0].kind==='h'&&dist(g[0].p.at(-1),c)<30&&Math.abs(g[0].p[0][0]-s.segs[0].p[0][0])<22){s.segs.pop();s.hook=null;s.boxed=true;break}}
  });
}
export const flat=s=>s.segs.flatMap((g,i)=>i?g.p.slice(1):g.p);
const freeEnd=s=>['p','n','g','t','d'].includes(s.segs.at(-1).kind);

/* which stroke ends rest on another stroke, and where (搭接) */
function findJoints(sts){
  const F=sts.map(flat);
  sts.forEach((s,i)=>{s.joints=[];
    for(const at of['start','end']){
      if(at==='end'&&freeEnd(s))continue;
      if(s.segs.length===1&&s.segs[0].kind==='d')continue;
      const q=at==='start'?F[i][0]:F[i].at(-1);let best=null;
      F.forEach((f,j)=>{if(j===i)return;f.forEach((v,k)=>{const d=dist(v,q);if(d<13&&(!best||d<best.d))best={j,k,d,end:k<4?'start':k>f.length-5?'end':null}})});
      if(!best)continue;
      if(best.end&&best.j>i)continue;               // two ends meeting: the later stroke comes to the earlier one
      const v=F[best.j][best.k];s.joints.push({at,j:best.j,f:best.k/(F[best.j].length-1),off:[q[0]-v[0],q[1]-v[1]]});
    }
  });
}
function rejoin(sts,loose){
  for(let pass=0;pass<2;pass++)sts.forEach(s=>{for(const J of s.joints){
    const f=flat(sts[J.j]),v=f[Math.round(J.f*(f.length-1))],g=J.at==='start'?s.segs[0].p:s.segs.at(-1).p,n=g.length-1;
    const q=J.at==='start'?g[0]:g[n],D=[(v[0]+J.off[0]-q[0])*(1-loose),(v[1]+J.off[1]-q[1])*(1-loose)];
    if(Math.hypot(...D)>40)continue;
    g.forEach((p,i)=>{const w=J.at==='start'?1-i/n:i/n;p[0]+=D[0]*w;p[1]+=D[1]*w});
    const k=J.at==='start'?1:s.segs.length-2,near=s.segs[k];   // keep the corner closed
    if(s.segs.length>1&&near){if(J.at==='start')near.p[0]=s.segs[0].p.at(-1).slice();else near.p[near.p.length-1]=s.segs.at(-1).p[0].slice()}
  }});
}

/* ---------- parts, found by stroke order ---------- */
const mapS=(s,f)=>{for(const g of s.segs)g.p=g.p.map(f)};
const boxOf=sts=>bounds(sts.flatMap(flat));
// share of points on the wrong side of the best dividing line (0 = clean split)
function mixed(pa,pb){
  const v=[...pa.map(x=>[x,0]),...pb.map(x=>[x,1])].sort((a,b)=>a[0]-b[0]);
  let wrongB=0,wrongA=pa.length,best=wrongA;
  for(const[,g]of v){g?wrongB++:wrongA--;best=Math.min(best,wrongA+wrongB)}
  return best/v.length;
}
export function findSplit(sts){
  let best=null;const D=sts.map(flat),U=boxOf(sts),ua=(U.w||1)*(U.h||1);
  for(let k=2;k<sts.length-1;k++){              // each part has at least two strokes
    const pa=D.slice(0,k).flat(),pb=D.slice(k).flat(),A=bounds(pa),B=bounds(pb),tie=Math.abs(k/sts.length-0.5)*0.01;
    if(A.w*A.h<ua*0.08||B.w*B.h<ua*0.08)continue;   // skip tiny parts like the two dots on top
    if(A.w>14&&B.w>14&&B.x0>A.x0+A.w*0.5){
      const sc=Math.max(0.05,mixed(pa.map(p=>p[0]),pb.map(p=>p[0])))+tie,yo=(Math.min(A.y1,B.y1)-Math.max(A.y0,B.y0))/Math.min(A.h||1,B.h||1);
      if(sc<0.09&&yo>0.35&&(!best||sc<best.score))best={k,dir:'lr',score:sc,A,B};
    }
    if(A.h>14&&B.h>14&&B.y0>A.y0+A.h*0.5){
      const sc=Math.max(0.05,mixed(pa.map(p=>p[1]),pb.map(p=>p[1])))+tie,xo=(Math.min(A.x1,B.x1)-Math.max(A.x0,B.x0))/Math.min(A.w||1,B.w||1);
      if(sc<0.09&&xo>0.35&&(!best||sc<best.score))best={k,dir:'tb',score:sc,A,B};
    }
  }
  return best;
}
function parts(sts,P,depth){
  if(depth>1||sts.length<2)return;
  const sp=findSplit(sts);if(!sp)return;
  const A=sts.slice(0,sp.k),B=sts.slice(sp.k),d=1-depth*0.4;
  if(sp.dir==='lr'){
    const L=sp.A.x0,R=sp.B.x1,X0=(sp.A.x1+sp.B.x0)/2,X1=clamp(X0+P.lr*0.13*(R-L),L+20,R-20);
    if(X0-L<16||R-X0<16)return;                 // no real gap to move: leave the parts where they are
    const sa=clamp((X1-L)/(X0-L),0.6,1.5),sb=clamp((R-X1)/(R-X0),0.6,1.5),g=P.gap*9;
    // a narrow left radical sits high and small and lets the right side stand (左让右)
    const small=sp.A.w<sp.B.w*0.72?P.yield:0,ka=1-0.1*small*d,up=(P.stag*9+small*5)*d;
    const ca=sp.A.y0+sp.A.h*0.36,ta=P.sway*0.05*d,pa=[(L+X1)/2,sp.A.cy],pb=[(R+X1)/2,sp.B.cy];
    A.forEach(s=>mapS(s,([x,y])=>rotate([L+(x-L)*sa-g,ca+(y-ca)*ka-up],pa,-ta)));
    B.forEach(s=>mapS(s,([x,y])=>rotate([R-(R-x)*sb+g,y+P.stag*9*d+small*2*d],pb,ta*0.6)));
  }else{
    const T=sp.A.y0,Z=sp.B.y1,Y0=(sp.A.y1+sp.B.y0)/2,Y1=clamp(Y0+P.tb*0.13*(Z-T),T+20,Z-20);
    if(Y0-T<16||Z-Y0<16)return;
    const sa=clamp((Y1-T)/(Y0-T),0.6,1.5),sb=clamp((Z-Y1)/(Z-Y0),0.6,1.5),g=P.gap*8,sh=P.sway*5*d;   // the two halves do not share one centre line
    A.forEach(s=>mapS(s,([x,y])=>[x-sh,T+(y-T)*sa-g]));B.forEach(s=>mapS(s,([x,y])=>[x+sh,Z-(Z-y)*sb+g]));
  }
  parts(A,P,depth+1);parts(B,P,depth+1);
}

/* ---------- shaping a character ---------- */
const only=(s,k)=>s.segs.length===1&&s.segs[0].kind===k;
/* how far a stroke may grow past its end before it runs into its neighbours */
function room(sts,i,from,dir,want){
  let free=want;
  sts.forEach((s,j)=>{if(j===i)return;for(const v of flat(s)){const x=v[0]-from[0],y=v[1]-from[1],a=x*dir[0]+y*dir[1],o=Math.abs(-x*dir[1]+y*dir[0]);if(a>2&&o<13)free=Math.min(free,Math.max(0,a-16))}});
  return free;
}
function grow(sts,i,at,len){
  const s=sts[i],g=at==='end'?s.segs.at(-1).p:s.segs[0].p,n=g.length-1,tip=at==='end'?g[n]:g[0],k=Math.min(n,8);
  const d=at==='end'?dirTo(g[n-k],g[n]):dirTo(g[k],g[0]),L=polyLen(g),m=len<0?len:room(sts,i,tip,d,len);
  if(Math.abs(m)<0.5)return;
  // stretch along the stroke, so its curve opens up instead of getting a straight extension
  const anchor=at==='end'?g[0]:g[n],f=1+m/L;
  const q=g.map(p=>[anchor[0]+(p[0]-anchor[0])*f,anchor[1]+(p[1]-anchor[1])*f]);
  s.segs[at==='end'?s.segs.length-1:0].p=q;
}
/**
 * Shape one character. S holds the writer's style (see style.js), o the sliders, r the random
 * source. Returns the strokes as segments, plus which stroke is the main one.
 */
export function shapeCharacter(strokes,S,o,r){
  const sts=readCharacter(strokes),v=clamp(o.form*2,0,2),amp=0.15+o.mess*1.0;
  const cl=x=>clamp(x,-1.3,1.3);
  // 1. relative size and place of the parts
  parts(sts,{lr:cl(o.lr+S.lrB+gauss(r)*0.14*amp),tb:cl(o.tb+S.tbB+gauss(r)*0.14*amp),gap:cl(o.gap+S.gapB-0.12*v*S.core+gauss(r)*0.14*amp),
    stag:cl(o.stag+S.stagB+gauss(r)*0.14*amp),yield:v*0.55,sway:v*S.lively*(gauss(r)*0.9)},0);
  const B=boxOf(sts),len=sts.map(s=>polyLen(flat(s)));
  // 2. one main stroke leads: it is written longer and fuller and the others give way (主次)
  const info=sts.map((s,i)=>{const f=flat(s),b=bounds(f),k=s.segs.length===1?s.segs[0].kind:s.hook&&s.hook.dir==='up'?'c':'o';return{i,k,L:len[i],b,cx:b.cx,cy:b.cy}});
  const hs=info.filter(q=>q.k==='h'),vs=info.filter(q=>q.k==='v');
  const score=q=>q.L*({h:q.b.w>B.w*0.6?1.15:0.6,n:1.3,c:1.15,v:Math.abs(q.cx-B.cx)<B.w*0.2?0.95:0.5,p:0.8}[q.k]||0.6);
  const main=sts.length>1?info.reduce((a,b)=>score(b)>score(a)?b:a).i:-1;
  const wt=sts.map(()=>1);
  sts.forEach((s,i)=>{wt[i]*=1+gauss(r)*S.vary*1.3});              // some strokes land heavy, some light
  const ext=(i,at,f)=>grow(sts,i,at,Math.min(len[i]*f,30));
  if(main>=0&&len[main]>B.w*0.35){
    const k=info[main].k,e=v*S.reach*(0.10+0.07*r());
    if(k==='h'){ext(main,'start',e*0.55);ext(main,'end',e*0.75)}
    else if(k==='v')ext(main,'end',e*0.9);
    else if(k==='n'||k==='p')ext(main,'end',e*1.1);
    wt[main]=Math.max(wt[main],1)+0.07*v*S.reach;
  }
  // a left-falling and a right-falling stroke spread like arms even when neither leads
  info.forEach(q=>{if(q.i===main)return;
    if((q.k==='p'||q.k==='n')&&q.L>B.w*0.38&&q.b.y1>B.cy)ext(q.i,'end',v*S.reach*0.09*(0.7+0.6*r()));
    else if(q.k==='v'&&q.b.y1>B.y1-6&&Math.abs(q.cx-B.cx)<B.w*0.25)ext(q.i,'end',v*S.reach*0.07);
  });
  // 长戈: the slanting hook of 成 城 哉 strides out below the rest
  if(S.level)sts.forEach(s=>{const[c,g]=s.segs;if(s.segs.length!==2||c.kind!=='c'||g.kind!=='g')return;
    const a=c.p[0],e=c.p.at(-1),dx=e[0]-a[0],dy=e[1]-a[1];if(dx<dy*0.25||dx>dy*1.3||dy<B.h*0.5)return;
    const f=1+v*S.level*0.13,m=c.p.length-1;c.p=c.p.map(p=>[a[0]+(p[0]-a[0])*f,a[1]+(p[1]-a[1])*f]);const z=c.p[m];g.p=g.p.map(p=>[p[0]+z[0]-e[0],p[1]+z[1]-e[1]])});
  // 3. horizontals: no two alike in length or tilt; the others are shorter than the main one
  hs.filter(q=>q.i!==main).sort((a,b)=>a.cy-b.cy).forEach((q,j)=>{
    const s=sts[q.i],c=[q.cx,q.cy],k=1-v*(j%2?0.07:0.025)*(0.5+r()),a=((j%2?0.9:-0.7)*(0.5+r())+gauss(r)*0.8*amp)*v*Math.PI/180;
    mapS(s,p=>rotate([c[0]+(p[0]-c[0])*k,c[1]+(p[1]-c[1])*k],c,a));wt[q.i]*=1-0.05*v;
  });
  // 4. curves: horizontals arch, verticals bow out (向) or in (背), falling strokes bend
  const bend=(g,f)=>{const a=g[0],b=g.at(-1),n=[-(b[1]-a[1]),b[0]-a[0]],m=g.length-1;return g.map((p,i)=>{const t=i/m,w=f(t);return[p[0]+n[0]*w,p[1]+n[1]*w]})};
  sts.forEach((s,i)=>{for(const g of s.segs){const L=polyLen(g.p);if(L<26)continue;
    const j=gauss(r)*0.012*amp;
    if(g.kind==='h'){const a=S.arch*(i===main?1.25:0.8)*0.034+j;g.p=bend(g.p,t=>-a*Math.sin(Math.PI*t)-S.arch*0.012*Math.sin(2*Math.PI*t))}
    else if(g.kind==='v'){const side=clamp((bounds(g.p).cx-B.cx)/(B.w*0.3||1),-1,1);g.p=bend(g.p,t=>(-S.bow*side*0.05+j)*Math.sin(Math.PI*t))}
    else if(g.kind==='p'){const a=S.sweep*0.035+j;g.p=bend(g.p,t=>-a*Math.sin(Math.PI*Math.pow(t,0.85)))}
    else if(g.kind==='n'){const a=S.sweep*0.03+j;g.p=bend(g.p,t=>a*Math.sin(Math.PI*Math.pow(t,1.15)))}
    if(g.kind==='n'&&S.level&&s.segs.length===1){              // 平捺: straight down and out, without the wave at its head
      const a=g.p[0],b=g.p.at(-1),flatness=smooth(0.62,0.3,Math.abs(b[1]-a[1])/(b[0]-a[0]||1)),m=g.p.length-1,sag=0.055*flatness+0.03;
      const top=[a[0]+4*flatness,a[1]-13*flatness],end=[b[0],b[1]+3*flatness],n=[-(end[1]-top[1]),end[0]-top[0]];
      g.p=g.p.map((p,i)=>{const t=i/m,k=sag*Math.sin(Math.PI*Math.pow(t,1.25)),f=S.level*(0.35+0.6*flatness);
        return[lerp(p[0],lerp(top[0],end[0],t)+n[0]*k,f),lerp(p[1],lerp(top[1],end[1],t)+n[1]*k,f)]})}
  }});
  // 5. posture: the centre is drawn in, the outside reaches out, the right shoulder rises (斜画紧结)
  const C=[B.cx,B.y0+B.h*0.46],R0=Math.max(B.w,B.h)/2||1,pull=v*S.core*(0.085+0.03*r());
  const rise=Math.tan((S.rise*(0.75+0.25*v)+gauss(r)*1.1*amp)*Math.PI/180),lean=(o.slant-0.5)*0.5+S.lean+gauss(r)*0.018*amp;
  const tilt=gauss(r)*0.02*amp*S.lively+(o.tilt||0)*Math.PI/180,sc=S.size*(1+gauss(r)*0.03*amp);
  // a slow, shared drift of the whole hand: neighbours move together, so nothing comes apart
  const w=[0,1,2,3].map(()=>[r()*6.28,r()*6.28,0.013+r()*0.012,0.013+r()*0.012]),dr=2.3*amp;
  const drift=(x,y,a,b)=>(Math.sin(x*w[a][2]+y*w[b][3]+w[a][0])+Math.sin(y*w[a][3]*1.6-x*w[b][2]+w[a][1])*0.7)*dr;
  const pose=p=>{
    const d=Math.hypot(p[0]-C[0],p[1]-C[1])/R0,k=1-pull+pull*1.55*Math.min(1.1,d);
    let x=(p[0]-C[0])*k,y=(p[1]-C[1])*k;
    y-=x*rise;x+=-y*lean;
    x=x*S.aspect*sc;y=y*sc/Math.sqrt(S.aspect);
    [x,y]=rotate([x,y],[0,0],tilt);
    return[x+128+drift(p[0],p[1],0,1),y+122+drift(p[0],p[1],2,3)];
  };
  sts.forEach(s=>mapS(s,pose));
  // 6. each stroke's own small freedom, then strokes that touched come back together
  sts.forEach(s=>{const f=flat(s),a=f[0],sx=gauss(r)*1.7*amp,sy=gauss(r)*1.7*amp,ro=gauss(r)*0.022*amp,k=S.lenBias*(1+gauss(r)*0.045*amp);
    mapS(s,p=>{const q=rotate([a[0]+(p[0]-a[0])*k,a[1]+(p[1]-a[1])*k],a,ro);return[q[0]+sx,q[1]+sy]})});
  rejoin(sts,0.12);
  return{sts,wt,main,box:B};
}
