/*
 * 笔法: turn the shaped segments of a character into the path of a real brush tip.
 *
 * The brush touches the paper as a drop: a round belly with a point (锋) that trails behind the
 * movement. Pressing makes the drop bigger, lifting makes it smaller, and the point swings round a
 * little late when the direction changes. The outline of a stroke is what that drop sweeps over,
 * so slanted heads, square shoulders, sharp hooks and the foot of a 捺 come out by themselves.
 */
import {rng,gauss,clamp,lerp,smooth,bump,dist,unit,dirTo,polyLen,resample,noise2,bounds} from './util.js';
import {flat} from './structure.js';

const TIP=[-0.74,-0.67];        // where the point lands when the brush comes down: up and to the left
const END=[-0.42,-0.91];        // where it stands when a horizontal is pressed shut: nearly straight up
const cubic=(a,b,c,d,t)=>{const u=1-t;return[0,1].map(i=>u*u*u*a[i]+3*u*u*t*b[i]+3*u*t*t*c[i]+t*t*t*d[i])};
const quad=(a,b,c,t)=>{const u=1-t;return[0,1].map(i=>u*u*a[i]+2*u*t*b[i]+t*t*c[i])};

const short=(L,b)=>smooth(b*1.2,b*7,L);          // a short horizontal has no room for a full ending

/* One stroke. S: style, R: half width of a vertical stroke, cue: how it is entered and left. */
export function trace(s,S,o,R,cue,r){
  const pts=[],segs=s.segs,wob=noise2((r()*1e9)|0),rough=0.025+0.05*o.mess;
  const base=d=>R*(S.heng+(1-S.heng)*Math.pow(Math.abs(d[1]),0.85));
  let run=0;
  const put=(p,rad,o2={})=>{const l=pts.at(-1),gone=l?Math.hypot(p[0]-l.x,p[1]-l.y):0;
    if(l&&!o2.hold&&!l.hold&&gone<Math.min(3.4,rad*0.24)&&Math.abs(2*rad-l.w)<rad*0.12)return;
    run+=gone;
    pts.push({x:p[0],y:p[1],w:2*Math.max(0.12,rad*(1+rough*wob(run*0.11,7.3))),...o2})};
  segs.forEach((g,k)=>{
    const first=k===0,last=k===segs.length-1,next=segs[k+1],prev=segs[k-1];
    let p=g.p;const total=polyLen(p);
    if(g.kind==='d'){const a=p[0],e=p.at(-1),m=p.length-1;p=p.map((q,i)=>[lerp(q[0],lerp(a[0],e[0],i/m),0.55),lerp(q[1],lerp(a[1],e[1],i/m),0.55)])}
    if(g.kind==='g'){
      // hook: gather the point at the corner, then kick out and leave the paper
      const a=p[0],e=p.at(-1),din=dirTo(prev.p.at(-Math.min(6,prev.p.length)),a),rb=s.hook.dir==='down'?base(din)*1.25:R*(s.hook.dir==='up'?1.02:0.98);
      const f=S.hook*(1+gauss(r)*0.08)*(s.hook.dir==='up'?0.82:1),tip=[a[0]+(e[0]-a[0])*f,a[1]+(e[1]-a[1])*f],n=Math.max(8,Math.round(dist(a,tip)/1.6));
      const c=[lerp(a[0],tip[0],0.4)+din[0]*rb*0.30,lerp(a[1],tip[1],0.4)+din[1]*rb*0.30];
      for(let i=1;i<=n;i++){const t=i/n;put(quad(a,c,tip,t),rb*(0.98*Math.pow(1-t,1.1)+0.015),{e:1.15})}
      return;
    }
    // round corners are written through without stopping; square ones get a shoulder
    const joint=next&&next.kind!=='g',soft=1-S.square,cutA=!first&&g.kind!=='g'?Math.min(total*0.35,R*1.5*soft):0,cutB=joint?Math.min(total*0.35,R*1.5*soft):0;
    const n=p.length-1,step=total/n;
    // tips that leave the paper run on past the end of the printed skeleton
    if(last&&(g.kind==='p'||g.kind==='t')){const d=dirTo(p[Math.max(0,n-5)],p[n]),x=g.kind==='p'?5*S.taper:3;for(let q=1;q<=3;q++)p=[...p,[p[n][0]+d[0]*x*q/3,p[n][1]+d[1]*x*q/3]]}
    let kf=1;
    if(g.kind==='n'&&last){
      // 捺: press down at the ankle, then turn flat for the foot
      let q=0,acc=0;const part=total*(first?0.77:0.7);while(q<p.length-2&&acc<part){acc+=dist(p[q],p[q+1]);q++}
      const d=dirTo(p[Math.max(0,q-6)],p[q]),fl=unit(d[0],d[1]*0.30-0.02-0.05*S.level),L=Math.max(R*2.6*S.foot/1.5,total-acc+R*0.55),a=p[q],c=[a[0]+d[0]*L*0.22,a[1]+d[1]*L*0.22],b=[c[0]+fl[0]*L*0.78,c[1]+fl[1]*L*0.78];
      p=[...p.slice(0,q),...Array.from({length:16},(_,i)=>quad(a,c,b,i/15))];kf=acc/(acc+polyLen(p.slice(q)));
    }
    const L=polyLen(p),m=p.length;let at=0;
    // 尖入: the point touches first, up and to the left, and cuts in
    const cutIn=first&&!cue.enter&&(g.kind==='v'||g.kind==='p'||g.kind==='c')?S.wedge:0;
    if(cutIn){const b=base(dirTo(p[0],p[Math.min(6,m-1)])),v=g.kind==='p'?[-0.45,-0.95]:[-0.95,-0.62];
      for(let i=0;i<4;i++){const t=i/4,k=(1-t)*b*1.35*cutIn;put([p[0][0]+v[0]*k,p[0][1]+v[1]*k],b*(0.05+0.62*t),{e:1+0.3*t})}}
    const from=pts.length;
    for(let i=0;i<m;i++){
      if(i)at+=dist(p[i-1],p[i]);
      const d=dirTo(p[Math.max(0,i-2)],p[Math.min(m-1,i+2)]),t=at/L,rem=L-at,b=g.kind==='n'?R*0.98:base(d);
      if((cutA&&at<cutA)||(cutB&&rem<cutB))continue;
      let w=1,q=p[i],e;
      // lift in the middle (中段提笔)
      if(g.kind==='h'||g.kind==='v'||g.kind==='c')w*=1-S.waist*Math.pow(Math.sin(Math.PI*clamp(t*1.02,0,1)),1.4)*smooth(18,60,L);
      if(first&&g.kind!=='n'&&g.kind!=='d'){                     // the head
        const lead=cue.enter?0.3:lerp(0.92,0.3,S.open);
        if(S.wedge&&g.kind==='h')w*=lerp(lead+(1-lead)*smooth(0,b*1.5,at),0.05+1.0*Math.pow(clamp(at/Math.max(b*3,L*(last?0.86:0.6)),0,1),0.62),S.wedge);   // 渐重: a horizontal is a wedge
        else if(cutIn)w*=lerp(lead,0.8,cutIn)+(1-lerp(lead,0.8,cutIn))*smooth(0,b*1.2,at);
        else w*=(lead+(1-lead)*smooth(0,b*1.5,at))*(1+S.press*bump(at,b*1.1,b*1.5));
      }
      if(!first&&!cutA)w*=1+S.shoulder*0.9*bump(at,0,b*1.6);     // coming out of a pressed corner
      switch(g.kind){
        case 'h':if(last)w*=1+S.settle*0.22*(1-S.wedge)*bump(rem,0,b*3.2);break;
        case 'v':if(last){if(cue.needle)w*=1-0.985*Math.pow(smooth(L*0.48,L,at),1.25);else w*=1+S.settle*0.14*(1-S.wedge)*bump(rem,b*0.6,b*2.4)-0.16*S.wedge*smooth(0.5,1,t)}
          else if(next&&next.kind==='g')w*=1+0.10*bump(rem,0,b*2);break;
        case 'c':w*=1+0.16*smooth(0.6,1,t)*(1+S.settle);break;
        case 'p':{const t0=0.16,u=clamp((t-t0)/(1-t0),0,1);if(last)w*=0.985*Math.pow(1-u,0.62+0.3*(1-S.taper))*(1-0.12*Math.sin(Math.PI*u))+0.015;break}
        case 't':w*=1.08*Math.pow(1-t,0.85)+0.015;break;
        case 'n':{if(!last){w=1;break}                          // light in, heavier and heavier, then the point leaves flat
          const lead=cue.enter?0.2:0.34;
          if(t<kf)w=lead+(S.foot-lead)*Math.pow(t/kf,1.15);
          else{const u=(t-kf)/(1-kf);w=S.foot*(0.985*Math.pow(1-u,0.86)+0.015);const x=(S.foot-w)*b*lerp(0.8,-0.1,S.level);q=[q[0]-d[1]*x,q[1]+d[0]*x]}
          break}
        case 'd':{const lead=lerp(lerp(0.62,0.3,S.open),0.04,S.wedge);w=lead+(1.2+0.25*Math.min(1,S.settle)-lead)*smooth(-0.1,0.82,t);e=1+0.8*(1-t)*(0.5+0.5*S.open);break}
      }
      if(joint&&!cutB)w*=1+S.shoulder*0.35*bump(rem,0,b*1.2);
      // 顺势挑起: towards the end of a horizontal, or its corner, the point swings up little by little
      let hold;if(S.wedge>0.5&&g.kind==='h'&&(last||joint)){const k=smooth(b*4.2,0,rem)*short(L,b);if(k>0){hold=[lerp(-0.92,END[0],k),lerp(-0.4,END[1],k)];e=1+(last?0.52:0.34)*k*k;w*=1+0.10*k}}
      put(q,b*w,hold?{e,hold}:e?{e}:{});
    }
    if(kf<1){const q=pts.slice(from);for(let k=0;k<4;k++)for(let i=1;i<q.length-1;i++)for(const f of['x','y','w'])q[i][f]=(q[i-1][f]+2*q[i][f]+q[i+1][f])/4}   // no knot at the ankle
    const E=p.at(-1),d=dirTo(p[Math.max(0,m-6)],E),b=base(d);
    if(joint){
      const dn=dirTo(next.p[0],next.p[Math.min(6,next.p.length-1)]),bn=base(dn),big=Math.max(b,bn);
      if(cutB){                                               // 圆转
        const A=[pts.at(-1).x,pts.at(-1).y];let B=next.p[0],acc=0;const cn=Math.min(polyLen(next.p)*0.35,R*1.5*soft);
        for(let i=1;i<next.p.length&&acc<cn;i++){acc+=dist(next.p[i-1],next.p[i]);B=next.p[i]}
        for(let i=1;i<8;i++){const t=i/8;put(quad(A,E,B,t),lerp(b,bn,t)*(1+S.shoulder*0.3*Math.sin(Math.PI*t)))}
      }
      // 方折: step up and out, press down, then turn
      const out=unit(d[0]-dn[0],d[1]-dn[1]),k=S.square*0.34*big,pr=1+S.shoulder;
      if(!cutB||S.square>0.45){const down=d[0]>0.5&&dn[1]>0.4;
        if(down){put([E[0]+out[0]*k,E[1]+out[1]*k],lerp(b,big,0.5)*pr,{e:S.wedge>0.5?1.34:1.08+0.5*S.cut+0.12*S.open,hold:END});put([E[0]+k*0.35,E[1]+k*0.9],big*pr*0.98,{hold:END,e:1.05})}
        else put(E,big*(1+S.shoulder*0.25))}
    }
    if(!last)return;
    // the end: settle and turn back (回锋)
    const sq=S.settle;
    if(S.wedge>0.5&&(g.kind==='h'||g.kind==='v'&&!cue.needle)){const z=short(L,b);    // 斜收: press, and leave with a slanting cut instead of turning back
      if(g.kind==='h'){put([E[0]+d[0]*b*0.12,E[1]+d[1]*b*0.12],b*(0.96+0.17*z),{hold:END,e:1.2+0.34*z});put([E[0]+d[0]*b*0.5*z,E[1]+d[1]*b*0.5*z+b*0.34*z],b*0.86,{hold:END,e:1.12})}
      else put([E[0]-b*0.1,E[1]+b*0.35],b*0.6,{hold:[-0.42,0.91],e:1.7});
    }else if(g.kind==='h'){
      const e=1.04+0.36*S.cut+0.2*S.open+0.12*sq,at=(f,y)=>[E[0]+d[0]*b*f,E[1]+d[1]*b*f+b*y];
      put(at(0.2,-0.04*sq),b*(1+0.24*sq),{hold:END,e:lerp(1,e,0.6)});
      put(at(0.62,0.16*sq),b*(1+0.32*sq),{hold:END,e});
      put(at(0.92,0.38*sq),b*(1+0.2*sq),{hold:END,e:1+(e-1)*0.7});
      put(at(0.5,0.42*sq),b*(0.98+0.12*sq),{hold:END,e:1.05});
    }else if(g.kind==='v'&&!cue.needle){
      put([E[0]+d[0]*b*0.3+b*0.06,E[1]+d[1]*b*0.3],b*(1+0.05*sq));put([E[0]-b*0.16,E[1]+d[1]*b*0.42],b*0.84);
    }else if(g.kind==='d')put([E[0]-b*0.12,E[1]+b*0.08],b*1.1);
  });
  const body=pts.length;
  // leaving towards the next stroke: a flick that points at it (呼应), or a thread that reaches it (牵丝)
  if(cue.to){
    const l=pts.at(-1),A=[l.x,l.y],B=cue.to.p,D=dist(A,B),last=segs.at(-1),tapered=['p','n','g','t'].includes(last.kind)||cue.needle;
    const pre=pts[Math.max(0,body-5)],leave=tapered?unit(l.x-pre.x,l.y-pre.y):unit((B[0]-A[0])/D*0.8+cue.to.bow*0.5,(B[1]-A[1])/D*0.8+0.45);
    const c1=[A[0]+leave[0]*D*0.34,A[1]+leave[1]*D*0.34],turn=(cue.to.d[0]*(B[0]-A[0])+cue.to.d[1]*(B[1]-A[1]))/D,h2=lerp(0.06,0.3,smooth(-0.6,0.7,turn)),c2=[B[0]-cue.to.d[0]*D*h2,B[1]-cue.to.d[1]*D*h2],n=Math.max(8,Math.round(D/2)),r0=l.w/2,thin=R*(0.09+0.10*S.linkW);
    const stop=cue.link?1:Math.min(1,cue.reach*R/D);
    for(let i=1;i<=n*(cue.link?1:2);i++){const t=i/(cue.link?n:n*2)*stop,u=t/stop;
      const w=cue.link?(tapered?thin*smooth(0,0.3,u):lerp(r0*0.75,thin,Math.pow(smooth(0,0.38,u),0.6)))+(R*0.24-thin)*smooth(0.75,1,u):r0*0.8*Math.pow(1-u,1.3);
      put(cubic(A,c1,c2,B,t),Math.max(cue.link?R*0.07:0.1,w),{link:1,e:1.1})}
  }
  swing(pts,S,R,cue);
  return{pts,body,len:run,kind:segs.length>1?segs.map(g=>g.kind).join(''):segs[0].kind};
}
/* where the point of the brush lies at every moment */
export function swing(pts,S,R,cue){
  let tip=cue.enter?[-cue.enter[0],-cue.enter[1]]:TIP.slice();
  for(let i=0;i<pts.length;i++){
    const p=pts[i],a=pts[Math.max(0,i-1)],b=pts[Math.min(pts.length-1,i+1)],d=unit(b.x-a.x,b.y-a.y),step=i?Math.hypot(p.x-pts[i-1].x,p.y-pts[i-1].y):0;
    const want=p.hold||unit(lerp(-d[0],TIP[0],S.side),lerp(-d[1],TIP[1],S.side)),f=p.hold?0.8:1-Math.exp(-step/(p.w*0.5*1.3+1));
    tip=unit(lerp(tip[0],want[0],f),lerp(tip[1],want[1],f));
    const head=Math.exp(-(p.s0=(i?pts[i-1].s0+step:0))/(R*1.5));
    const e=p.e??lerp(1.06+0.22*S.side,1.1+0.95*S.open*(cue.enter?0.6:1)+0.35*S.cut,head);
    p.tx=tip[0]*e;p.ty=tip[1]*e;
  }
}

/**
 * A thread from the end of one character to the start of the next (字间牵丝), as a stroke of its
 * own. a and b are {x,y}, da and db the directions the brush leaves and arrives in, w its width
 * where it leaves. Null when the hand would have to double back.
 */
export function thread(a,da,b,db,w,seed){
  const D=Math.hypot(b.x-a.x,b.y-a.y)||1,x=(b.x-a.x)/D,y=(b.y-a.y)/D;
  if(da[0]*x+da[1]*y<-0.2||db[0]*x+db[1]*y<-0.4)return null;
  const A=[a.x,a.y],B=[b.x,b.y],c1=[a.x+da[0]*D*0.3,a.y+da[1]*D*0.3],c2=[b.x-db[0]*D*0.24,b.y-db[1]*D*0.24],n=Math.max(8,Math.round(D/2)),pts=[];
  for(let i=0;i<=n;i++){const t=i/n,q=cubic(A,c1,c2,B,t),k=0.24+0.76*Math.pow(1-smooth(0,0.5,t),1.4)+0.4*smooth(0.72,1,t);pts.push({x:q[0],y:q[1],w:Math.max(0.7,w*k),ink:0.86,tx:0,ty:0})}
  return{pts,body:0,len:D,kind:'link',seed:seed|0,R:w/2};
}

/* ---------- a whole character ---------- */
/** Path of the brush for each stroke. */
export function inkCharacter(shape,S,o,r){
  const{sts,wt,box}=shape,total=sts.reduce((t,s)=>t+polyLen(flat(s)),0);
  const dense=clamp(Math.pow(620/(total||1),0.3+0.12*S.wedge),0.7-0.12*S.wedge,1.12);
  const W=S.weight*(0.5+o.press)*(1-0.16*o.speed)*dense;
  const starts=sts.map(s=>{const p=s.segs[0].p;return{p:p[0],d:dirTo(p[0],p[Math.min(6,p.length-1)])}}),ends=sts.map(s=>s.segs.at(-1).p.at(-1));
  const out=[];let enter=null;
  sts.forEach((s,i)=>{
    const cue={enter,to:null,link:false,reach:0,needle:false};enter=null;
    const g=s.segs.at(-1),R=W/2*s.rel*wt[i],nx=starts[i+1];
    if(g.kind==='v'&&!s.joints.some(j=>j.at==='end')&&i>=sts.length-2&&polyLen(g.p)>box.h*0.42)cue.needle=r()<S.needle;
    if(nx){
      const E=ends[i],dx=nx.p[0]-E[0],dy=nx.p[1]-E[1],D=Math.hypot(dx,dy)||1,k=g.kind;
      // a thread is only natural where the hand would really travel on: not far, not straight back over the stroke
      const back=(()=>{const p=g.p,d=dirTo(p[Math.max(0,p.length-7)],p.at(-1));return(d[0]*dx+d[1]*dy)/D})();
      const easy=D>R*2.2&&D<box.w*(k==='h'?0.7:k==='g'?0.36:s.segs.length>1?0.34:0.5)&&!(k==='v'&&dy<-D*0.2)&&!(k==='h'&&dy<-D*0.35)&&!((k==='p'||k==='n')&&(back<-0.35||D>box.w*0.4))&&!(k==='g'&&(back<0.45||dy<-D*0.5))&&!(k==='h'&&dx<0&&dy<-dx*0.3)&&!(nx.d[0]*dx+nx.d[1]*dy<-0.45*D);
      const want=clamp(S.link*(0.35+0.9*o.speed+0.35*(o.mess-0.35)),0,0.95)*(k==='d'?1.5:k==='g'?1.2:1);
      const roll=r(),roll2=r(),bow=dx<0?0.55:-0.15;
      if(easy&&roll<want){cue.to={...nx,bow};cue.link=true;enter=unit(nx.p[0]-(E[0]*0.5+nx.p[0]*0.5),nx.p[1]-(E[1]*0.5+nx.p[1]*0.5))}
      else if(D>R*2&&roll2<S.flick*(k==='d'?0.7:k==='h'?(dy>D*0.25&&polyLen(g.p)>40?0.42:0):k==='v'?0.3:0)&&!cue.needle){cue.to={...nx,bow};cue.reach=(k==='d'?1.6:2.2)+S.flick*1.8*r()}
    }
    const st=trace(s,S,o,R,cue,r);st.seed=(r()*1e9)|0;st.R=R;out.push(st);
  });
  dryness(out,S,o);
  return out;
}
/* Ink runs out from the first stroke to the last, and faster where the brush moves fast. */
export function dryness(strokes,S,o){
  if(o.chip){for(const s of strokes)for(const p of s.pts)p.ink=1;return}       // cut in stone
  const all=strokes.reduce((t,s)=>t+s.len,0)||1;let gone=0;
  const load=o.ink??1,thirst=clamp((S.dry*0.55+0.75*Math.pow(o.speed,1.6))*1.1,0,1.3);
  for(const s of strokes){let l=0;
    s.pts.forEach((p,i)=>{if(i)l+=Math.hypot(p.x-s.pts[i-1].x,p.y-s.pts[i-1].y);
      const t=l/(s.len||1),used=clamp(1-load+0.35*(gone+l)/all,0,1.2),fast=smooth(0.12,0.5,t)*smooth(24,80,s.len)*(p.link?0.6:1);
      p.ink=1-clamp(thirst*(0.15+0.85*used)*(0.25+0.95*fast)*1.25+Math.max(0,0.3-load)*0.8*fast,0,0.62)});
    gone+=s.len}
}

/* ---------- painting ---------- */
let canvasFactory=null,tmp=null,tctx=null;
/** Use your own canvas maker, e.g. node-canvas's createCanvas, where there is no DOM. */
export function setCanvasFactory(fn){canvasFactory=fn;tmp=tctx=null}
export function makeCanvas(w,h){
  const c=canvasFactory?canvasFactory(w,h):typeof OffscreenCanvas!=='undefined'?new OffscreenCanvas(w,h):document.createElement('canvas');
  if(c.width!==w)c.width=w;if(c.height!==h)c.height=h;
  return c;
}
export const INK='#100f0e',PENINK='#1d2340';

function hull(q){
  q.sort((a,b)=>a[0]-b[0]||a[1]-b[1]);const n=q.length,h=[];let k=0;
  const x=(o,a,b)=>(a[0]-o[0])*(b[1]-o[1])-(a[1]-o[1])*(b[0]-o[0]);
  for(let i=0;i<n;i++){while(k>1&&x(h[k-2],h[k-1],q[i])<=0)k--;h[k++]=q[i]}
  for(let i=n-2,t=k+1;i>=0;i--){while(k>=t&&x(h[k-2],h[k-1],q[i])<=0)k--;h[k++]=q[i]}
  h.length=k-1;return h;
}
/* the swept outline as convex pieces, in the 256 grid; kept with the stroke once made */
const pieces=new WeakMap();
function sweep(st,cut,chip){
  let c=pieces.get(st);if(c)return c;
  const no=noise2(st.seed),asp=1-0.5*cut;
  const foot=p=>{
    const rr=p.w/2,N=rr>6?16:rr>2.5?12:8,e=Math.hypot(p.tx,p.ty)||1,a0=Math.atan2(p.ty,p.tx),ux=Math.cos(a0),uy=Math.sin(a0),amp=0.10+0.42*(1-p.ink)+rr*0.008,o=[];
    const jag=(x,y)=>[x+no(x*0.13,y*0.13)*amp+no(x*0.5,y*0.5)*amp*0.35,y+no(x*0.13+50,y*0.13)*amp+no(x*0.5+50,y*0.5)*amp*0.35],worn=q=>{const k=chip*Math.min(1,0.35+rr*0.11),x=q[0],y=q[1];return[x+k*(no(x*0.21+80,y*0.21)*0.85+no(x*0.7+90,y*0.7)*0.65),y+k*(no(x*0.21+20,y*0.21)*0.85+no(x*0.7+30,y*0.7)*0.65)]};
    for(let i=0;i<N;i++){const a=i/N*6.28318,u=Math.cos(a)*rr,v=Math.sin(a)*rr*asp;o.push(jag(p.x+ux*u-uy*v,p.y+uy*u+ux*v))}
    if(e>1.02)o.push(jag(p.x+ux*rr*e,p.y+uy*rr*e));
    return chip?o.map(worn):o};
  const F=st.pts.map(foot);c=F.map((f,i)=>i?hull([...F[i-1],...f]):hull([...f]));
  pieces.set(st,c);return c;
}
/* flying white (飞白): where the brush is dry its hairs part and the paper shows in long streaks */
function streaks(st,upto){
  const P=st.pts,max=P.reduce((m,p)=>Math.max(m,p.w),0),nb=clamp(Math.round(max*1.15),7,30),no=noise2(st.seed^0x51),out=[];
  for(let b=0;b<nb;b++){
    const u=(b+0.5)/nb*2-1;let run=null,l=0;
    for(let i=1;i<=upto;i++){
      const p=P[i],q=P[i-1];let k=-1,a,c,n;
      if(p&&i<upto){l+=Math.hypot(p.x-q.x,p.y-q.y);
        const dry=1-p.ink,v=no(l*0.035+b*3.1,b*1.37)*0.62+no(l*0.16,b*2.9+40)*0.38;
        k=dry*(0.72+0.42*Math.abs(u))-0.52-0.42*v;
        a=P[Math.max(0,i-3)];c=P[Math.min(P.length-1,i+3)];n=unit(-(c.y-a.y),c.x-a.x)}
      if(k>0&&!p.hold){const h=p.w/2,x=p.x+n[0]*u*h,y=p.y+n[1]*u*h,w=Math.min(1,k*3.2)*max/nb*0.62;(run||=[]).push([x,y,n[0]*w,n[1]*w])}
      else if(run){if(run.length>2)out.push(run);run=null}
    }
  }
  return out;
}
/* 剥蚀: bits broken out of a carved stroke, mostly along its edges */
function pits(st,upto){
  const P=st.pts,r=rng(st.seed^0x3d),out=[],n=Math.round(st.len*0.20);
  for(let k=0;k<n;k++){
    const i=Math.floor(r()*P.length),p=P[i],a=P[Math.max(0,i-2)],c=P[Math.min(P.length-1,i+2)],d=unit(c.x-a.x,c.y-a.y),u=(r()<0.5?-1:1)*(1-0.75*Math.pow(r(),1.6))*p.w*0.5,s=(0.22+1.9*Math.pow(r(),3.4))*Math.min(1,p.w/13),t=r()*6.28,m=5,q=[];
    for(let j=0;j<m;j++){const b=t+j/m*6.28,l=s*(0.5+0.8*r());q.push([p.x-d[1]*u+Math.cos(b)*l,p.y+d[0]*u+Math.sin(b)*l])}
    if(i<upto)out.push(q)}
  return out;
}
/** Paint one stroke (its first `upto` points) with the 256 grid scaled by sc and moved to ox, oy. */
export function drawStroke(ctx,st,upto,sc,ox,oy,opt){
  const n=Math.min(st.pts.length,Math.max(1,upto)),color=opt.color||(opt.tool==='pen'?PENINK:INK),chip=opt.chip||0,polys=sweep(st,opt.cut||0,chip);
  let dry=chip>0;for(let i=0;i<n;i++)if(st.pts[i].ink<0.67){dry=true;break}
  let g=ctx,dx=ox,dy=oy,box=null;
  if(dry&&opt.tool!=='pen'){
    const b=bounds(st.pts.map(p=>[p.x,p.y])),m=st.R*3+4,x0=Math.floor((b.x0-m)*sc+ox),y0=Math.floor((b.y0-m)*sc+oy),w=Math.ceil((b.w+2*m)*sc)+2,h=Math.ceil((b.h+2*m)*sc)+2;
    if(!tmp){tmp=makeCanvas(w,h);tctx=tmp.getContext('2d')}
    if(tmp.width<w||tmp.height<h){tmp.width=Math.max(tmp.width,w);tmp.height=Math.max(tmp.height,h)}
    tctx.setTransform(1,0,0,1,0,0);tctx.globalCompositeOperation='source-over';tctx.globalAlpha=1;tctx.clearRect(0,0,w+2,h+2);
    g=tctx;dx=ox-x0;dy=oy-y0;box=[x0,y0,w,h];
  }
  g.fillStyle=color;g.beginPath();
  for(let i=0;i<n;i++){const q=polys[i];for(let j=0;j<q.length;j++)j?g.lineTo(q[j][0]*sc+dx,q[j][1]*sc+dy):g.moveTo(q[j][0]*sc+dx,q[j][1]*sc+dy);g.closePath()}
  g.fill();
  if(!box)return;
  g.globalCompositeOperation='destination-out';g.fillStyle='rgba(0,0,0,.88)';g.beginPath();
  if(chip)for(const q of pits(st,n)){q.forEach((v,j)=>j?g.lineTo(v[0]*sc+dx,v[1]*sc+dy):g.moveTo(v[0]*sc+dx,v[1]*sc+dy));g.closePath()}
  else for(const s of streaks(st,n)){const m=s.length-1;
    for(let i=0;i<=m;i++){const k=Math.min(1,i/2,(m-i)/2),q=s[i],x=(q[0]+q[2]*k)*sc+dx,y=(q[1]+q[3]*k)*sc+dy;i?g.lineTo(x,y):g.moveTo(x,y)}
    for(let i=m;i>=0;i--){const k=Math.min(1,i/2,(m-i)/2),q=s[i];g.lineTo((q[0]-q[2]*k)*sc+dx,(q[1]-q[3]*k)*sc+dy)}
    g.closePath()}
  g.fill();g.globalCompositeOperation='source-over';
  ctx.drawImage(tmp,0,0,box[2],box[3],box[0],box[1],box[2],box[3]);
}
