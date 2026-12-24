/*
 * 章法: compose a whole piece, columns from right to left, the way a hand paces itself.
 *
 *   字组  characters come in breaths of two to four: close inside a breath, a little air between
 *   轻重  the brush is dipped before a breath, starts full and dark, then thins and dries
 *   大小  dense characters are written larger and finer, sparse ones smaller and heavier; now and
 *         then one character is let go, and its neighbours give way
 *   行气  characters sit close down a column and columns stand apart, so the eye runs downwards;
 *         each breath leans a little off the axis and the next one brings it back
 *   穿插  long strokes reach into the empty places of the neighbouring column, never into its ink
 *   落款  signature and seals close the piece where the last column leaves room
 *
 * Everything is in CSS pixels; paint functions take the canvas pixel ratio.
 */
import {rng,gauss,clamp,lerp,noise2} from './util.js';
import {write,DEFAULTS} from './hanzi.js';
import {drawStroke,makeCanvas,thread} from './brush.js';
import {fullHand} from './style.js';

/** 幅式: height divided by width. 自然 lets the paper follow the text; the others are exact. */
export const FORMATS={auto:{name:'自然',ratio:1.5},scroll:{name:'条幅',ratio:2.6},square:{name:'斗方',ratio:1.04},banner:{name:'横披',ratio:0.4}};
export const PAPER='#fbf8ef',SEAL='#bf2c1c';
const EM=0.9;                                       // a character's 256 box, in units of the character size u
const inkLen=st=>st.reduce((t,p)=>{let L=0;for(let i=1;i<p.length;i++)L+=Math.hypot(p[i][0]-p[i-1][0],p[i][1]-p[i-1][1]);return t+L},0);
const median=a=>{const s=[...a].sort((x,y)=>x-y);return s.length?s[s.length>>1]:1};
const tone=ink=>{const k=clamp(1-ink,0,1);return`rgb(${[13,12,11].map((v,i)=>Math.round(lerp(v,[52,48,44][i],k*0.8)))})`};

/* 1. the rhythm: how big, how heavy and how wet each character is, and how it leans */
function pace(chars,h,o,P,r){
  const med=median(chars.filter(c=>c.strokes).map(c=>inkLen(c.strokes))),items=[];
  let i=0,load=1,prevTilt=0,side=r()<0.5?1:-1,quiet=1,prev=1;
  while(i<chars.length){
    let n=2+Math.floor(r()*2.6);for(let k=0;k<n&&i+k<chars.length;k++)if(chars[i+k].stop){n=k+1;break}
    n=Math.min(n,chars.length-i);
    if(chars.length-i-n===1&&n<4&&!chars[i+n-1].stop)n++;
    if(items.length&&(load<0.5||r()<0.35))load=1;                          // dip before a breath, not inside it
    const lift=1+P.vary*gauss(r)*0.09;side=-side;const off=side*(0.35+0.65*r());
    // at most one character in a breath is let go, and not in every breath
    let star=-1;if(--quiet<=0&&r()<0.75){star=Math.floor(r()*n);quiet=1+Math.floor(r()*2)}
    for(let k=0;k<n;k++,i++){
      const c=chars[i],L=c.strokes?inkLen(c.strokes):med,z=clamp((L-med)/med,-0.8,0.9),big=k===star?1:0,near=star>=0&&Math.abs(k-star)===1?1:0;
      let size=lift*(1+P.vary*(0.30*z+0.30*big-0.10*near+gauss(r)*0.06));
      size-=P.vary*0.25*(prev-1);prev=size;size=clamp(size,0.62,1.5);
      const tilt=-0.55*prevTilt+gauss(r)*1.7*h.lively*(o.form*2);prevTilt=tilt;
      const co={...o,tilt,ink:load,press:clamp(o.press+P.vary*(0.22*big-0.14*Math.max(0,z)+0.16*Math.max(0,-z))+(load-0.6)*0.30,0.12,1),speed:clamp(o.speed+(1-load)*0.35-0.1*big,0,1)};
      co.color=o.tool==='pen'?undefined:tone(load);
      const g=c.strokes?write(c.strokes,{...co,hand:h,seed:(r()*4294967296)>>>0}):null;
      items.push({c:c.c,g,o:g?{...g.options}:co,size,off,first:k===0,last:k===n-1,breath:0.55+r()*0.75});
      load=Math.max(0.1,load-L/med*(0.10+0.07*o.speed+0.05*h.dry)*(0.8+r()*0.4));
    }
  }
  return items;
}
const tall=it=>(it.g?Math.max(70,it.g.box.h):170)*EM*it.size/256;             // in units of u

/* 2. break into columns: try the plausible ones and keep the best filled page */
function flow(items,gap,ah){
  const cols=[[]];let y=0;
  for(const it of items){const t=tall(it);if(y>0&&y+t>ah){cols.push([]);y=0}cols.at(-1).push(it);y+=t+gap(it)}
  return cols;
}
const lengthOf=(col,gap)=>col.reduce((t,it,i)=>t+tall(it)+(i<col.length-1?gap(it):0),0);
function choose(items,gap,W,format,colK,signU,leadU){
  const n=items.length,all=lengthOf(items,gap),longest=Math.max(...items.map(tall)),ratio=FORMATS[format].ratio,fixed=format!=='auto';let best=null;
  const consider=(cols,ah,row)=>{
    const c=cols.length,end=lengthOf(cols.at(-1),gap),under=signU>0&&ah-end>signU+0.4&&c>1,beside=signU>0&&!under;
    let u=W*0.85/(c*colK*(row?1.06:1)+(beside?0.72:0)+leadU*0.5),cost;
    if(fixed){u=Math.min(u,W*ratio*0.83/ah);cost=-Math.log(u/W)*1.6-(row?1.1:0)}       // on given paper: write as large as it allows
    else cost=Math.abs(Math.log(ah*u/0.83/W/ratio))*2.2+(u>W*0.4?(u/W-0.4)*3:0);
    if(!row)cols.forEach((col,j)=>{const s=ah-lengthOf(col,gap);if(j<c-1)cost+=Math.min(1.5,s*s)*0.25;else if(!under)cost+=clamp(s-0.5,0,2)*0.3});
    if(cols.at(-1).length===1&&n>c)cost+=0.9;                               // no character left standing alone
    if(under)cost-=0.12;
    if(!best||cost<best.cost)best={cost,ah,cols,u,under,row};
  };
  if(format==='banner'&&n<=6)consider(items.map(it=>[it]),longest,true);      // a few large characters in one row
  for(let c=1;c<=Math.min(n,16);c++)for(let k=0;k<36;k++){const ah=Math.max(longest,all/c*(0.96+k*0.022)),cols=flow(items,gap,ah);if(cols.length===c)consider(cols,ah,false)}
  return best;
}

/**
 * Compose a piece. chars, sign, seal and lead are arrays of {c, strokes} (strokes null when the
 * data has no such character); a character with stop:true ends a phrase. Returns plain geometry
 * for the paint functions below.
 */
export function composeSheet({chars,sign=[],seal=[],lead=[]},{hand,options,seed=1,width=720,vary=0.55,sway=0.45,space=0.35,format='auto'}){
  const r=rng(seed>>>0),h=fullHand(hand),o={...DEFAULTS,...options},W=width;
  const items=pace(chars,h,o,{vary},r);
  const gap=it=>(0.02+space*0.24)*it.breath+(it.last?0.05+0.06*vary:0);
  const colK=lerp(1.0,1.2,clamp(1.2-space,0,1))*lerp(1,h.aspect,0.6);
  const sizeS=0.40,signIn=sign.filter(c=>c.c.trim()).map(c=>{
    const so={...o,press:o.press*0.72,mess:Math.min(1,o.mess+0.12),speed:Math.min(1,o.speed+0.12),ink:0.8,color:o.tool==='pen'?undefined:tone(0.86)};
    const g=c.strokes?write(c.strokes,{...so,hand:h,seed:(r()*4294967296)>>>0}):null;return{c:c.c,g,o:g?{...g.options}:so,size:(0.92+0.16*r())*sizeS}});
  const sealN=seal.length,sc2=sealN>2?2:1,sr=Math.ceil(sealN/sc2)||1,sealW=sealN?(sc2===1?0.27:0.42):0,sealH=sealN?(sc2===1&&sr===1?0.27:sc2===1?0.46:0.42):0;
  const signLen=signIn.reduce((t,it)=>t+tall(it)+0.035,0),signU=signLen+(sealN?0.16+sealH:0);
  const leadW=lead.length?0.22:0,form=FORMATS[format]?format:'auto',B=choose(items,gap,W,form,colK,signU,leadW);
  const{u,cols,row}=B,top=0,colW=colK*u*(row?1.06:1),n=cols.length;
  const out={W,H:0,u,items,links:[],sign:signIn,seals:[],seed};
  const right=W-(W-(n*colW+(B.under||!signU?0:0.72*u)))/2;

  // 3. set the characters: down the axis of each column, giving way to the column on the right
  const band=Math.max(2,u/16),edges=[];
  const profile=(g,sc,y)=>{const m=new Map();for(const s of g.strokes)for(const p of s.pts){if(p.link)continue;
    const Y=(p.y-g.box.y0)*sc+y,X=(p.x-g.box.cx)*sc,w=p.w/2*sc;
    for(let b=Math.floor((Y-w)/band);b<=Math.floor((Y+w)/band);b++){const e=m.get(b);if(e){e[0]=Math.min(e[0],X-w);e[1]=Math.max(e[1],X+w)}else m.set(b,[X-w,X+w])}}return m};
  const place=(it,ax,y,nbr,clear,give)=>{
    const sc=EM*it.size*u/256,pr=profile(it.g,sc,y);let need=-Infinity;
    if(nbr)for(const[b,[,xr]]of pr)for(const bb of[b-1,b,b+1]){const L=nbr.get(bb);if(L!==undefined)need=Math.max(need,ax+xr+clear-L)}
    if(need>0)ax-=Math.min(need,u*0.55);else if(need>-Infinity)ax-=Math.max(need,-u*0.14)*give;
    it.sc=sc;it.ox=ax-it.g.box.cx*sc;it.oy=y-it.g.box.y0*sc;it.ax=ax;return pr};
  const mark=(e,pr,ax)=>{for(const[b,[xl]]of pr)e.set(b,Math.min(e.get(b)??1e9,ax+xl))};
  const ends=[],axes=[];
  cols.forEach((col,j)=>{
    const axis=right-(j+0.5)*colW,e=new Map();edges.push(e);axes.push(axis);
    const slack=B.ah-lengthOf(col,gap),fill=j<n-1&&col.length>1?clamp(slack-Math.abs(gauss(r))*0.12*vary,0,0.10*(col.length-1))/(col.length-1):0;
    const ph=r()*6.28,w=0.8+r()*0.5;let y=top+(row?(B.ah-tall(col[0]))*u/2:0)+(j?gauss(r)*u*0.07*vary:0),lean=0,prev=null;
    col.forEach(it=>{
      lean=lerp(lean,it.off,0.62);
      let ax=axis+(lean*0.10+Math.sin(ph+(y-top)/(B.ah*u)*w*6.28)*0.05)*sway*1.6*u;
      const t=tall(it)*u;
      if(it.g){
        const pr=place(it,ax,y,edges[j-1],u*0.05,vary*0.7);mark(e,pr,it.ax);
        // the brush does not always leave the paper inside a breath
        if(prev&&!it.first&&r()<h.link*(0.15+1.1*o.speed)){
          const a=prev.g.strokes.at(-1).pts,b=it.g.strokes[0].pts,pa=a.at(-1),pb=b[0],k=Math.max(0,a.length-6);
          const A={x:pa.x*prev.sc+prev.ox,y:pa.y*prev.sc+prev.oy},Z={x:pb.x*it.sc+it.ox,y:pb.y*it.sc+it.oy},len=(x,y)=>{const l=Math.hypot(x,y)||1;return[x/l,y/l]};
          const low=(pa.y-prev.g.box.y0)/prev.g.box.h>0.6,high=(pb.y-it.g.box.y0)/it.g.box.h<0.35;
          if(low&&high&&Z.y>A.y&&Math.abs(Z.x-A.x)<u*0.42&&Z.y-A.y<u*0.5){
            const l=thread(A,len(pa.x-a[k].x,Math.max(0.3,pa.y-a[k].y)),Z,len(b[Math.min(5,b.length-1)].x-pb.x,b[Math.min(5,b.length-1)].y-pb.y),Math.max(0.9,u*0.022),r()*1e9);
            if(l)out.links.push({after:it,l,o:it.o})}
        }
        prev=it;
      }else{it.miss={x:ax,y:y+t/2,s:t*0.9};prev=null}
      it.y0=y;it.y1=y+t;y+=t+(gap(it)+fill)*u;
    });
    ends.push(col.at(-1).y1);
  });

  // 4. signature and seals
  const last=n-1,bottom=Math.max(...ends);let sy,ax,nbr,k=1;
  if(B.under){sy=ends[last]+u*0.42;ax=axes[last]-u*0.10;nbr=edges[last-1]}
  else{sy=top+u*(0.5+0.35*r());if(signU*u>bottom-sy)sy=Math.max(top+u*0.12,bottom-signU*u);if(signU*u>bottom-sy)k=(bottom-sy)/(signU*u);ax=axes[last]-colW*0.5-u*0.36;nbr=edges[last]}
  let sx=ax;
  signIn.forEach((it,i)=>{it.size*=k;const t=tall(it)*u,a=ax+Math.sin(i*1.3+seed%7)*u*0.018*(1+sway);
    if(it.g){place(it,a,sy,nbr,u*0.16,0);sx=it.ax}else it.miss={x:a,y:sy+t/2,s:t};sy+=t+u*0.035*k});
  if(sealN)out.seals.push({x:sx-sealW*u*k/2+u*0.02,y:sy+u*0.13*k,w:sealW*u*k,h:sealH*u*k,chars:seal,cols:sc2,rows:sr,cut:'white',seed:seed^0x5ea1});

  // 5. centre the ink on the paper; a little more air above than below (天头大于地脚)
  let L=1e9,Rr=-1e9,T=1e9,Z=-1e9;const all=[...items,...signIn];
  for(const it of all)if(it.g)for(const s of it.g.strokes)for(const p of s.pts){const x=p.x*it.sc+it.ox,w=p.w/2*it.sc;L=Math.min(L,x-w);Rr=Math.max(Rr,x+w);const y=p.y*it.sc+it.oy;T=Math.min(T,y-w);Z=Math.max(Z,y+w)}
    else{L=Math.min(L,it.miss.x-it.miss.s/2);Rr=Math.max(Rr,it.miss.x+it.miss.s/2);T=Math.min(T,it.miss.y-it.miss.s/2);Z=Math.max(Z,it.miss.y+it.miss.s/2)}
  for(const s of out.seals){L=Math.min(L,s.x);Z=Math.max(Z,s.y+s.h)}
  const tallInk=Z-T,air=clamp(tallInk*0.1,W*0.07,W*0.16);
  out.H=Math.round(form==='auto'?Math.max(tallInk+2*air,W*0.62):Math.max(W*FORMATS[form].ratio,tallInk+W*0.08));
  const dx=(W-Rr-L)/2,dy=(out.H-tallInk)*0.515-T;
  for(const it of all){if(it.g){it.ox+=dx;it.oy+=dy;it.ax+=dx;it.y0+=dy;it.y1+=dy}else{it.miss.x+=dx;it.miss.y+=dy}}
  for(const l of out.links)for(const p of l.l.pts){p.x+=dx;p.y+=dy}
  for(const s of out.seals){s.x+=dx;s.y+=dy}
  // the opening seal stands beside the first column, where it leaves room
  if(lead.length){const w=0.2*u,hh=0.2*u*Math.min(2.1,0.35+0.85*lead.length),y=top+dy+u*0.55;let x=axes[0]+dx+u*0.3;
    for(const it of cols[0])if(it.g&&it.y1>y-u*0.1&&it.y0<y+hh+u*0.1)for(const s of it.g.strokes)for(const p of s.pts){const Y=p.y*it.sc+it.oy;if(Y>y-u*0.08&&Y<y+hh+u*0.08)x=Math.max(x,(p.x+p.w/2)*it.sc+it.ox+u*0.10)}
    out.seals.push({x:Math.min(x,W-w-W*0.02),y,w,h:hh,chars:lead,cols:1,rows:lead.length,cut:'red',seed:seed^0x1ead})}
  return out;
}

/* ---------- painting ---------- */
/** 宣纸: warm, with a few fibres and a slightly uneven tone. */
export function paintPaper(ctx,w,h,seed=1,px=1){
  ctx.globalAlpha=1;ctx.globalCompositeOperation='source-over';ctx.fillStyle=PAPER;ctx.fillRect(0,0,w,h);
  const r=rng(seed^0x9a9e),n=Math.min(1600,Math.round(w*h/(px*px)/420));
  // the uneven tone is soft, so it is painted small and stretched
  const sw=96,sh=Math.max(8,Math.round(96*h/w)),c=makeCanvas(sw,sh),x2=c.getContext('2d');x2.fillStyle=PAPER;x2.fillRect(0,0,sw,sh);
  for(let i=0;i<14;i++){const x=r()*sw,y=r()*sh,R=(0.15+0.3*r())*Math.max(sw,sh),g=x2.createRadialGradient(x,y,0,x,y,R),t=r()<0.5?'150,120,70':'255,255,255';g.addColorStop(0,`rgba(${t},.03)`);g.addColorStop(1,`rgba(${t},0)`);x2.fillStyle=g;x2.fillRect(0,0,sw,sh)}
  ctx.imageSmoothingEnabled=true;ctx.drawImage(c,0,0,sw,sh,0,0,w,h);
  ctx.lineCap='round';
  for(let i=0;i<n;i++){const x=r()*w,y=r()*h,a=r()*6.28,l=(2+r()*8)*px,b=a+(r()-0.5)*1.6;ctx.strokeStyle=r()<0.65?`rgba(140,115,75,${0.03+0.05*r()})`:'rgba(255,255,255,.35)';ctx.lineWidth=(0.25+0.35*r())*px;
    ctx.beginPath();ctx.moveTo(x,y);ctx.quadraticCurveTo(x+Math.cos(a)*l*0.5,y+Math.sin(a)*l*0.5,x+Math.cos(a)*l*0.5+Math.cos(b)*l*0.5,y+Math.sin(a)*l*0.5+Math.sin(b)*l*0.5);ctx.stroke()}
}
/** One character of the piece; upto and part limit it to its first strokes, for animation. */
export function paintItem(ctx,it,px,upto=Infinity,part=1){
  if(!it.g){const m=it.miss;ctx.fillStyle='#b9b1a3';ctx.font=`${m.s*px}px "Noto Serif SC",serif`;ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(it.c,m.x*px,m.y*px);return}
  it.g.strokes.forEach((s,i)=>{if(i<upto)drawStroke(ctx,s,i===upto-1?Math.ceil(s.pts.length*part):s.pts.length,it.sc*px,it.ox*px,it.oy*px,it.o)});
}
export function paintThread(ctx,l,px,part=1){drawStroke(ctx,l.l,Math.ceil(l.l.pts.length*part),px,0,0,l.o)}
/** A seal cut in stone: characters fill their cells; white on red, or red lines in a red frame. */
const KNIFE=fullHand({weight:25,heng:0.96,waist:0.02,open:0.1,cut:0.9,press:0,settle:0.05,square:1.5,shoulder:0.05,foot:1.05,hook:0.55,taper:0.3,needle:0,side:0.4,dry:0,aspect:1,rise:-3.5,arch:0,bow:0,sweep:0.2,core:-0.4,reach:0,lively:0,link:0,flick:0,size:1,vary:0.05});
export function paintSeal(ctx,S,px){
  const w=Math.max(4,Math.round(S.w*px)),h=Math.max(4,Math.round(S.h*px)),r=rng(S.seed),no=noise2(S.seed),c=makeCanvas(w,h),x=c.getContext('2d'),red=S.cut==='red',m=Math.min(w,h);
  // an edge the knife has knocked about
  const edge=d=>{const q=[],n=26,R=m*0.09,put=(X,Y)=>q.push([X+no(X/m*9,Y/m*9)*m*0.018,Y+no(X/m*9+31,Y/m*9)*m*0.018]);
    const P=[[d+R,d],[w-d-R,d],[w-d,d+R],[w-d,h-d-R],[w-d-R,h-d],[d+R,h-d],[d,h-d-R],[d,d+R]];
    P.forEach((a,i)=>{const b=P[(i+1)%8];for(let k=0;k<n;k++)put(lerp(a[0],b[0],k/n),lerp(a[1],b[1],k/n))});
    q.forEach((p,i)=>i?x.lineTo(...p):x.moveTo(...p));x.closePath()};
  x.fillStyle=SEAL;x.beginPath();edge(m*0.02);x.fill();
  x.globalCompositeOperation='destination-out';
  if(red){x.beginPath();edge(m*0.085);x.fill();x.globalCompositeOperation='source-over'}
  const pad=m*(red?0.15:0.07),cw=(w-2*pad)/S.cols,ch=(h-2*pad)/S.rows;
  S.chars.forEach((q,i)=>{
    if(!q.strokes)return;const col=S.cols-1-Math.floor(i/S.rows),row=i%S.rows,many=q.strokes.length;
    const g=write(q.strokes,{seed:S.seed+i,hand:{...KNIFE,weight:(red?24:42)*clamp(1.3-many*0.05,0.5,1.1)},mess:0.08,form:0.2,press:0.5,speed:0,side:0.4}),b=g.box;
    const kx=cw*0.9/b.w,ky=ch*0.9/b.h,k=Math.min(kx,ky),fx=Math.min(kx,k*1.7),fy=Math.min(ky,k*1.5);
    x.setTransform(fx,0,0,fy,pad+(col+0.5)*cw-(b.x0+b.w/2)*fx,pad+(row+0.5)*ch-(b.y0+b.h/2)*fy);
    for(const s of g.strokes)drawStroke(x,s,s.pts.length,1,0,0,{...g.options,color:red?SEAL:'#000'});
  });
  x.setTransform(1,0,0,1,0,0);
  // where the paste did not take
  x.globalCompositeOperation='destination-out';x.fillStyle='#000';
  for(let i=0;i<70;i++){const e=r()<0.5,X=r()*w,Y=r()*h;x.globalAlpha=0.35+0.6*r();x.beginPath();x.arc(e?X:(r()<0.5?r()*m*0.05:w-r()*m*0.05),e?(r()<0.5?r()*m*0.05:h-r()*m*0.05):Y,m*(0.004+0.02*r()*r()),0,6.3);x.fill()}
  for(let i=0;i<60;i++){x.globalAlpha=0.25+0.5*r();x.beginPath();x.arc(r()*w,r()*h,m*(0.003+0.010*r()*r()),0,6.3);x.fill()}
  ctx.globalAlpha=0.93;ctx.drawImage(c,Math.round(S.x*px),Math.round(S.y*px));ctx.globalAlpha=1;
}
/** The finished piece. */
export function paintSheet(ctx,sheet,px){
  paintPaper(ctx,Math.round(sheet.W*px),Math.round(sheet.H*px),sheet.seed,px);
  for(const it of sheet.items){for(const l of sheet.links)if(l.after===it)paintThread(ctx,l,px);paintItem(ctx,it,px)}
  for(const it of sheet.sign)paintItem(ctx,it,px);
  for(const s of sheet.seals)paintSeal(ctx,s,px);
}
/** Split running text into characters to write; punctuation is left out but ends a phrase. */
export function readText(text){
  const out=[];for(const c of text){if(/[\s\p{P}\p{S}]/u.test(c)){if(out.length)out.at(-1).stop=true}else out.push({c})}return out;
}
