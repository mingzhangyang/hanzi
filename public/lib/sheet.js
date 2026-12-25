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
 *   界格  on ruled paper every column keeps to its own lane, and the signature takes a lane too
 *
 * composeSheet makes a whole piece on its own paper. composeColumns writes given lines at a given
 * size, for a page that is laid out elsewhere.
 *
 * Everything is in CSS pixels; paint functions take the canvas pixel ratio.
 */
import {rng,gauss,clamp,lerp,smooth,noise2} from './util.js';
import {write,draw,DEFAULTS} from './hanzi.js';
import {drawStroke,makeCanvas,thread} from './brush.js';
import {fullHand} from './style.js';

/** 幅式: height divided by width. 自然 lets the paper follow the text; the others are exact. */
export const FORMATS={auto:{name:'自然',ratio:1.5},scroll:{name:'条幅',ratio:2.6},square:{name:'斗方',ratio:1.04},banner:{name:'横披',ratio:0.4}};
export const PAPER='#fbf8ef',SEAL='#bf2c1c';
/**
 * 纸墨: what is written on and with. ink runs from full to nearly dry; rule and frame are the thin
 * lines between columns and the heavy border around them. mottle is how unevenly the colour lies.
 * fleck scatters gold leaf (洒金); stone makes the ground a rubbing, and chip wears the characters (碑拓).
 */
export const PAPERS={
  xuan:{name:'宣纸墨书',base:PAPER,ink:[[13,12,11],[52,48,44]],pen:'#1d2340',rule:'#b4553f',frame:'#a8432f',seal:SEAL,miss:'#b9b1a3',light:'255,255,255',shade:'150,120,70',fibre:['140,115,75',1,'255,255,255',0.35]},
  indigo:{name:'磁青泥金',base:'#17305a',ink:[[236,220,176],[190,166,112]],pen:'#ecdcb0',rule:'#0a1630',frame:'#5a2a26',seal:'#cf3a26',miss:'#7f8cab',light:'70,105,165',shade:'4,12,34',fibre:['150,175,220',0.8,'0,6,24',0.22]},
  red:{name:'红笺墨书',base:'#cd3323',ink:[[16,10,9],[42,15,11]],pen:'#1a0d0b',rule:'#e0ae55',frame:'#e6bb62',seal:'#f3d483',miss:'#f6cdb0',light:'232,84,56',shade:'120,10,6',fibre:['255,190,120',0.7,'90,5,0',0.14],mottle:0.05,soft:0.08,fleck:1},
  redgold:{name:'红笺泥金',base:'#b0231c',ink:[[250,224,154],[222,178,98]],pen:'#f6dc9a',rule:'#d9a54c',frame:'#e6bb62',seal:'#f3d483',miss:'#f6cdb0',light:'222,74,50',shade:'95,6,5',fibre:['255,190,120',0.7,'80,4,0',0.14],mottle:0.05,soft:0.08,fleck:0.3},
  stele:{name:'碑拓',base:'#201f1e',ink:[[240,235,223],[226,220,206]],pen:'#ece7da',rule:'#8f8a7e',frame:'#aaa598',seal:'#cf3a26',miss:'#a9a497',light:'104,101,96',shade:'0,0,0',fibre:['200,195,185',0.35,'0,0,0',0.25],mottle:0.22,soft:0.16,stone:1,chip:1},
  sutra:{name:'硬黄写经',base:'#dfbf7c',ink:[[26,19,13],[68,50,32]],pen:'#2b2016',rule:'#8f6c37',frame:'#9a6532',seal:SEAL,miss:'#6b4e25',light:'246,222,160',shade:'165,115,45',fibre:['130,90,35',1,'255,240,195',0.25],mottle:0.022,soft:0.07},
};
const EM=0.9;                                       // a character's 256 box, in units of the character size u
const inkLen=st=>st.reduce((t,p)=>{let L=0;for(let i=1;i<p.length;i++)L+=Math.hypot(p[i][0]-p[i-1][0],p[i][1]-p[i-1][1]);return t+L},0);
const median=a=>{const s=[...a].sort((x,y)=>x-y);return s.length?s[s.length>>1]:1};
const tone=(ink,paper)=>{const k=clamp(1-ink,0,1),[a,b]=PAPERS[paper].ink;return`rgb(${a.map((v,i)=>Math.round(lerp(v,b[i],k*0.8)))})`};
/** The ink colour for a paper and tool; ink is 1 for a full brush, 0 for a dry one. */
export const inkOn=(paper,tool,ink=1)=>tool==='pen'?PAPERS[paper].pen:tone(ink,paper);
/** How a paper changes the writing itself: characters cut in stone are worn, and never run dry. */
export const wearOn=(paper,tool)=>tool==='pen'?0:PAPERS[paper].chip||0;

/* 1. the rhythm: how big, how heavy and how wet each character is, and how it leans */
function pace(chars,h,o,P,r){
  P={...P,vary:P.vary*(1-0.6*h.calm)};
  const med=median(chars.filter(c=>c.strokes).map(c=>inkLen(c.strokes))),items=[];
  let i=0,load=1,prevTilt=0,side=r()<0.5?1:-1,quiet=1,prev=1;
  while(i<chars.length){
    let n=2+Math.floor(r()*2.6);for(let k=0;k<n&&i+k<chars.length;k++)if(chars[i+k].stop){n=k+1;break}
    n=Math.min(n,chars.length-i);
    if(chars.length-i-n===1&&n<4&&!chars[i+n-1].stop)n++;
    if(items.length&&(load<0.5||r()<0.35))load=1;                          // dip before a breath, not inside it
    const lift=1+P.vary*gauss(r)*0.09;side=-side;const off=side*(0.35+0.65*r());
    // at most one character in a breath is let go, and not in every breath
    let star=-1;if(--quiet<=0&&r()<0.75*(1-h.calm)){star=Math.floor(r()*n);quiet=1+Math.floor(r()*2)}
    for(let k=0;k<n;k++,i++){
      const c=chars[i],L=c.strokes?inkLen(c.strokes):med,z=clamp((L-med)/med,-0.8,0.9),big=k===star?1:0,near=star>=0&&Math.abs(k-star)===1?1:0;
      let size=lift*(1+P.vary*(0.30*z+0.30*big-0.10*near+gauss(r)*0.06));
      size-=P.vary*0.25*(prev-1);prev=size;
      size*=1+h.grade*(z<0?0.26:0.10)*z;size=clamp(size,0.62,1.5);            // 大小随字: 二 stays small, 燕 stands tall
      const tilt=-0.55*prevTilt+gauss(r)*1.7*h.lively*(o.form*2);prevTilt=tilt;
      const co={...o,tilt,ink:lerp(load,1,h.calm*0.6),press:clamp(o.press+P.vary*(0.22*big-0.14*Math.max(0,z)+0.16*Math.max(0,-z))+(load-0.6)*0.30*(1-0.7*h.calm),0.12,1),speed:clamp(o.speed+(1-load)*0.35*(1-h.calm)-0.1*big,0,1)};
      co.color=inkOn(P.paper,o.tool,load);co.chip=wearOn(P.paper,o.tool);
      const g=c.strokes?write(c.strokes,{...co,hand:h,seed:(r()*4294967296)>>>0}):null;
      items.push({c:c.c,g,o:g?{...g.options}:co,size,off,first:k===0,last:k===n-1,stop:!!c.stop,breath:lerp(0.55+r()*0.75,1,h.calm*0.8)});
      load=Math.max(0.1,load-L/med*(0.10+0.07*o.speed+0.05*h.dry)*(0.8+r()*0.4)*(1-0.5*h.calm));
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
const signLane=n=>n<=2?0.55:1;                      // beside a few large characters the signature needs only a narrow lane
function choose(items,gap,W,format,colK,signU,leadU,rule){
  const n=items.length,all=lengthOf(items,gap),longest=Math.max(...items.map(tall)),ratio=FORMATS[format].ratio,fixed=format!=='auto';let best=null;
  const consider=(cols,ah,row)=>{
    const c=cols.length,end=lengthOf(cols.at(-1),gap),under=signU>0&&ah-end>signU+0.4&&c>1,beside=signU>0&&!under;
    let u=W*0.85/(c*colK*(row?1.06:1)+(beside?0.72:0)+leadU*0.5),cost;
    if(rule){u=(W-2*rule.m)/((c+(beside?signLane(c):0))*colK);if(fixed)u=Math.min(u,(W*ratio-2*rule.m)/(ah+2*rule.pad))}
    if(fixed){if(!rule)u=Math.min(u,W*ratio*0.83/ah);cost=-Math.log(u/W)*1.6-(row?1.1:0)}       // on given paper: write as large as it allows
    else cost=Math.abs(Math.log(ah*u/0.83/W/ratio))*2.2+(u>W*0.4?(u/W-0.4)*3:0);
    if(!row)cols.forEach((col,j)=>{const s=ah-lengthOf(col,gap);if(j<c-1)cost+=Math.min(1.5,s*s)*0.25;else if(!under)cost+=clamp(s-0.5,0,2)*0.3});
    if(cols.at(-1).length===1&&n>c)cost+=0.9;                               // no character left standing alone
    if(under)cost-=0.12;
    if(!best||cost<best.cost)best={cost,ah,cols,u,under,beside,row};
  };
  if(format==='banner'&&n<=6)consider(items.map(it=>[it]),longest,true);      // a few large characters in one row
  for(let c=1;c<=Math.min(n,16);c++)for(let k=0;k<36;k++){const ah=Math.max(longest,all/c*(0.96+k*0.022)),cols=flow(items,gap,ah);if(cols.length===c)consider(cols,ah,false)}
  return best;
}

/**
 * 3. set the characters: down the axis of each column, giving way to the column on the right.
 * Fills in out.items and out.links. given: the columns are lines of the text, not cut to fit.
 */
function setColumns(out,cols,h,o,r,{u,gap,ah,run,most,right,colW,row,rule,foot=0,vary,sway,miss,given}){
  const band=Math.max(2,u/16),edges=[];
  const profile=(g,sc,y)=>{const m=new Map();for(const s of g.strokes)for(const p of s.pts){if(p.link)continue;
    const Y=(p.y-g.box.y0)*sc+y,X=(p.x-g.box.cx)*sc,w=p.w/2*sc;
    for(let b=Math.floor((Y-w)/band);b<=Math.floor((Y+w)/band);b++){const e=m.get(b);if(e){e[0]=Math.min(e[0],X-w);e[1]=Math.max(e[1],X+w)}else m.set(b,[X-w,X+w])}}return m};
  const place=(it,ax,y,nbr,clear,give,lane)=>{
    const sc=EM*it.size*u/256,pr=profile(it.g,sc,y);let need=-Infinity;
    if(nbr)for(const[b,[,xr]]of pr)for(const bb of[b-1,b,b+1]){const L=nbr.get(bb);if(L!==undefined)need=Math.max(need,ax+xr+clear-L)}
    if(need>0)ax-=Math.min(need,u*0.55);else if(need>-Infinity)ax-=Math.max(need,-u*0.14)*give;
    if(lane){const b=it.g.box,l=lane[0]+(b.cx-b.x0)*sc,r=lane[1]-(b.x1-b.cx)*sc;ax=l>r?(l+r)/2:clamp(ax,l,r)}
    it.sc=sc;it.ox=ax-it.g.box.cx*sc;it.oy=y-it.g.box.y0*sc;it.ax=ax;return pr};
  const mark=(e,pr,ax)=>{for(const[b,[xl]]of pr)e.set(b,Math.min(e.get(b)??1e9,ax+xl))};
  const ends=[],axes=[],n=cols.length;let pitch=run>ah&&most>1?(run-ah)/(most-1):0,blank=0;
  cols.forEach((col,j)=>{
    const axis=right-(j+0.5-blank/2)*colW,e=new Map();edges.push(e);axes.push(axis);
    if(!col.length){blank++;ends.push(0);return}                             // an empty line: half a column of air
    const slack=run-lengthOf(col,gap),give=(rule?0.5:0.10)*(col.length-1);
    let fill=(given?slack<2*give:j<n-1)&&col.length>1?clamp(slack-Math.abs(gauss(r))*0.12*vary,0,give)/(col.length-1):0;   // given lines: level only those that nearly match
    if(rule&&!row){if(j===n-1&&col.length>1)fill=Math.min(pitch,Math.max(0,slack-foot)/(col.length-1));pitch=fill}   // the last column keeps the pitch of the one before
    const ph=r()*6.28,w=0.8+r()*0.5;let y=(row?(ah-tall(col[0]))*u/2:0)+(j?gauss(r)*u*0.07*vary:0),lean=0,prev=null;
    col.forEach(it=>{
      lean=lerp(lean,it.off,0.62);
      let ax=axis+(lean*0.10+Math.sin(ph+y/(ah*u)*w*6.28)*0.05)*sway*(rule?0.9:1.6)*u;
      const t=tall(it)*u;
      if(it.g){
        const pr=place(it,ax,y,edges[j-1],u*0.05,vary*0.7,rule&&[axis-colW/2,axis+colW/2]);mark(e,pr,it.ax);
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
      }else{it.miss={x:ax,y:y+t/2,s:t*0.9,color:miss};prev=null}
      it.y0=y;it.y1=y+t;y+=t+(gap(it)+fill)*u;
    });
    ends.push(col.at(-1).y1);
  });
  return{place,edges,axes,ends};
}
/* the ink of a piece, all characters together: left, right, top, bottom */
function inkBounds(all){
  let L=1e9,R=-1e9,T=1e9,Z=-1e9;
  for(const it of all)if(it.g)for(const s of it.g.strokes)for(const p of s.pts){const x=p.x*it.sc+it.ox,w=p.w/2*it.sc;L=Math.min(L,x-w);R=Math.max(R,x+w);const y=p.y*it.sc+it.oy;T=Math.min(T,y-w);Z=Math.max(Z,y+w)}
    else{L=Math.min(L,it.miss.x-it.miss.s/2);R=Math.max(R,it.miss.x+it.miss.s/2);T=Math.min(T,it.miss.y-it.miss.s/2);Z=Math.max(Z,it.miss.y+it.miss.s/2)}
  return[L,R,T,Z];
}
function shift(all,links,dx,dy){
  for(const it of all){it.y0+=dy;it.y1+=dy;if(it.g){it.ox+=dx;it.oy+=dy;it.ax+=dx}else{it.miss.x+=dx;it.miss.y+=dy}}
  for(const l of links)for(const p of l.l.pts){p.x+=dx;p.y+=dy}
}
/* spacing down a column, in units of u, and how wide a column is */
const gapOf=(h,vary,space)=>it=>(0.02+space*0.24+0.07*h.calm)*it.breath+(it.last?0.05+0.06*vary:0);
const pitchOf=(h,space)=>lerp(1.0,1.2,clamp(1.2-space,0,1))*lerp(1,h.aspect,0.6);

/**
 * Compose a piece. chars, sign, seal and lead are arrays of {c, strokes} (strokes null when the
 * data has no such character); a character with stop:true ends a phrase. Returns plain geometry
 * for the paint functions below. paper is one of PAPERS; grid rules the paper into columns (界格).
 */
export function composeSheet({chars,sign=[],seal=[],lead=[]},{hand,options,seed=1,width=720,vary=0.55,sway=0.45,space=0.35,format='auto',paper='xuan',grid=false}){
  if(!PAPERS[paper])paper='xuan';
  const r=rng(seed>>>0),h=fullHand(hand),o={...DEFAULTS,...options},W=width;
  const items=pace(chars,h,o,{vary,paper},r);
  const gap=gapOf(h,vary,space),colK=pitchOf(h,space);
  const sizeS=0.40,signIn=sign.filter(c=>c.c.trim()).map(c=>{
    const so={...o,press:o.press*lerp(0.72,0.95,h.calm),mess:Math.min(1,o.mess+0.12),speed:Math.min(1,o.speed+0.12),ink:0.8,color:inkOn(paper,o.tool,0.86),chip:wearOn(paper,o.tool)};
    const g=c.strokes?write(c.strokes,{...so,hand:h,seed:(r()*4294967296)>>>0}):null;return{c:c.c,g,o:g?{...g.options}:so,size:(0.92+0.16*r())*sizeS}});
  const sealN=seal.length,sc2=sealN>2?2:1,sr=Math.ceil(sealN/sc2)||1,sealW=sealN?(sc2===1?0.27:0.42):0,sealH=sealN?(sc2===1&&sr===1?0.27:sc2===1?0.46:0.42):0;
  const signLen=signIn.reduce((t,it)=>t+tall(it)+0.035,0),signU=signLen+(sealN?0.16+sealH:0);
  const leadW=lead.length?0.22:0,form=FORMATS[format]?format:'auto',fixed=form!=='auto';
  // ruled paper: the same margin all round, and no character wider than its lane
  const rule=grid?{m:Math.min(W,fixed?W*FORMATS[form].ratio:W)*0.08,pad:0.2}:null;
  if(rule)for(const it of items)if(it.g)it.size=Math.min(it.size,colK*0.95*256/(EM*it.g.box.w));
  const B=choose(items,gap,W,form,colK,signU,leadW,rule);
  const{u,cols,row}=B,top=0,n=cols.length,lanes=n+(B.beside?1:0),colW=rule?(W-2*rule.m)/(n+(B.beside?signLane(n):0)):colK*u*(row?1.06:1);
  // on ruled paper of a given height the columns run down to its foot
  const run=rule&&fixed&&!row?clamp((W*FORMATS[form].ratio-2*rule.m)/u-2*rule.pad,B.ah,B.ah*1.35):B.ah,most=Math.max(...cols.map(c=>c.length));
  const out={W,H:0,u,items,links:[],sign:signIn,seals:[],seed,paper,grid:null};
  const right=rule?W-rule.m:W-(W-(n*colW+(B.under||!signU?0:0.72*u)))/2;

  const{place,edges,axes,ends}=setColumns(out,cols,h,o,r,{u,gap,ah:B.ah,run,most,right,colW,row,rule,foot:B.under?signU+0.4:0,vary,sway,miss:PAPERS[paper].miss});

  // 4. signature and seals
  const last=n-1,bottom=Math.max(...ends);let sy,ax,nbr,k=1;
  if(B.under){sy=ends[last]+u*0.42;ax=axes[last]-(rule?0:u*0.10);nbr=edges[last-1]}
  else{sy=top+u*(0.5+0.35*r());if(signU*u>bottom-sy)sy=Math.max(top+u*0.12,bottom-signU*u);if(signU*u>bottom-sy)k=(bottom-sy)/(signU*u);ax=rule?axes[last]-colW*(1+signLane(n))/2:axes[last]-colW*0.5-u*0.36;nbr=edges[last]}
  let sx=ax;
  signIn.forEach((it,i)=>{it.size*=k;const t=tall(it)*u,a=ax+Math.sin(i*1.3+seed%7)*u*0.018*(1+sway);
    if(it.g){place(it,a,sy,nbr,u*0.16,0);sx=it.ax}else it.miss={x:a,y:sy+t/2,s:t,color:PAPERS[paper].miss};sy+=t+u*0.035*k});
  if(sealN)out.seals.push({x:sx-sealW*u*k/2+u*0.02,y:sy+u*0.13*k,w:sealW*u*k,h:sealH*u*k,chars:seal,cols:sc2,rows:sr,cut:'white',color:PAPERS[paper].seal,seed:seed^0x5ea1});

  // 5. centre the ink on the paper; a little more air above than below (天头大于地脚)
  const all=[...items,...signIn];let[L,Rr,T,Z]=inkBounds(all);
  for(const s of out.seals){L=Math.min(L,s.x);Z=Math.max(Z,s.y+s.h)}
  const tallInk=Z-T,air=clamp(tallInk*0.1,W*0.07,W*0.16);
  if(rule){const pad=rule.pad*u;out.H=Math.round(fixed?Math.max(W*FORMATS[form].ratio,tallInk+2*(rule.m+pad)):tallInk+2*(rule.m+pad));
    out.grid={x0:rule.m,y0:rule.m,x1:W-rule.m,y1:out.H-rule.m,lines:Array.from({length:lanes-1},(_,i)=>W-rule.m-(i+1)*colW),frame:rule.m*0.15}}
  else out.H=Math.round(form==='auto'?Math.max(tallInk+2*air,W*0.62):Math.max(W*FORMATS[form].ratio,tallInk+W*0.08));
  const dx=rule?0:(W-Rr-L)/2,blank=rule?out.H-2*(rule.m+rule.pad*u)-tallInk:0,
    dy=rule?rule.m+rule.pad*u+(row||blank>u*0.6?blank/2:0)-T:(out.H-tallInk)*0.515-T;       // ruled paper is written from the top, unless a few characters leave much of it empty
  shift(all,out.links,dx,dy);
  for(const s of out.seals){s.x+=dx;s.y+=dy}
  // the opening seal stands beside the first column, where it leaves room
  if(lead.length){const w=0.2*u,hh=0.2*u*Math.min(2.1,0.35+0.85*lead.length);
    const free=y=>{let x=axes[0]+dx+u*0.3;
      for(const it of cols[0])if(it.g&&it.y1>y-u*0.1&&it.y0<y+hh+u*0.1)for(const s of it.g.strokes)for(const p of s.pts){const Y=p.y*it.sc+it.oy;if(Y>y-u*0.08&&Y<y+hh+u*0.08)x=Math.max(x,(p.x+p.w/2)*it.sc+it.ox+u*0.10)}
      return x};
    let y=top+dy+u*0.55,x=free(y);
    // in a ruled lane it takes the first place beside the writing where it does not touch the border
    if(rule){const edge=W-rule.m*0.97-w,foot=Math.min(cols[0].at(-1).y1,y+u*3.2)-hh;let best=1e9;
      for(let t=top+dy+u*0.12;t<=foot;t+=u*0.06){const f=free(t)-u*0.05;if(f<best-u*0.02){best=f;y=t;x=f}if(f<=edge){x=Math.min(edge,f+u*0.05);break}}
      if(x>edge){                                              // no room anywhere: the character beside it is written a little smaller and gives way
        for(const it of cols[0])if(it.g&&it.y1>y-u*0.1&&it.y0<y+hh+u*0.1){
          const b=it.g.box,l=b.x0*it.sc+it.ox,m=(b.y0+b.h/2)*it.sc+it.oy,k=clamp(1-(x-edge)/(b.w*it.sc),0.7,1);
          it.sc*=k;it.size*=k;it.ox=l-b.x0*it.sc;it.oy=m-(b.y0+b.h/2)*it.sc;it.ax=b.cx*it.sc+it.ox;
          out.links=out.links.filter(q=>q.after!==it&&items[items.indexOf(q.after)+1]!==it)}
        x=edge}}
    out.seals.push({x:Math.min(x,W-w-W*0.02),y,w,h:hh,chars:lead,cols:1,rows:lead.length,cut:'red',color:PAPERS[paper].seal,seed:seed^0x1ead})}
  return out;
}

/* a given line too long for the page: as few columns as it takes, about as long as each other, and
   ending with a phrase where one ends nearby */
function fold(line,gap,ah){
  const parts=flow(line,gap,ah).length;if(parts<2)return[line];
  const goal=lengthOf(line,gap)/parts;let at=1,cost=Infinity;
  for(let k=1;k<line.length;k++){
    const head=lengthOf(line.slice(0,k),gap);if(head>ah)break;
    if(flow(line.slice(k),gap,ah).length>=parts)continue;
    const c=Math.abs(head-goal)-(line[k-1].stop?1.5:0);if(c<cost){cost=c;at=k}
  }
  return[line.slice(0,at),...fold(line.slice(at),gap,ah)];
}
/**
 * Write given lines, each a column, from right to left, with the rhythm of a whole piece but no
 * paper, signature or seals: for a page that is laid out elsewhere. columns is a list of lines of
 * {c, strokes}; an empty line leaves half a column of air. size is the side of an ordinary
 * character, as in draw(); a line longer than height is folded. The result fits its ink closely:
 * w by h, from 0,0. Paint it with drawColumns.
 * previous is an earlier result for the same characters and options but another height: when the
 * columns come out the same it is returned as it is, so dragging a height does not write again.
 */
export function composeColumns(columns,{hand,options,seed=1,size=48,height=Infinity,vary=0.55,sway=0.45,space=0.35,previous}={}){
  const r=rng(seed>>>0),h=fullHand(hand),o={...DEFAULTS,...options},u=size/EM,out={w:0,h:0,size,columns:[],items:[],links:[]};
  const chars=columns.flatMap(line=>line.map((c,i)=>i===line.length-1?{...c,stop:true}:c));
  if(!chars.length)return out;
  const gap=gapOf(h,vary,space),split=items=>{let i=0;return columns.flatMap(line=>line.length?fold(items.slice(i,i+=line.length),gap,height/u):[[]])};
  if(previous&&split(previous.items).every((c,i)=>c.length===previous.columns[i]))return previous;
  out.items=pace(chars,h,o,{vary,paper:'xuan'},r);
  const cols=split(out.items);out.columns=cols.map(c=>c.length);
  const ah=Math.max(...cols.map(c=>lengthOf(c,gap)));
  setColumns(out,cols,h,o,r,{u,gap,ah,run:ah,right:0,colW:pitchOf(h,space)*u,vary,sway,miss:PAPERS.xuan.miss,given:true});
  const[L,R,T,Z]=inkBounds(out.items);shift(out.items,out.links,-L,-T);out.w=R-L;out.h=Z-T;
  // a thread becomes a small character of one stroke, on the same grid as the others, so draw() can paint it
  const sc=size/256;
  out.links=out.links.map(({after,l,o})=>{
    const m=l.pts[l.pts.length>>1],ox=m.x-size/2,oy=m.y-size/2;
    return{after,sc,ox,oy,g:{strokes:[{...l,len:l.len/sc,R:l.R/sc,pts:l.pts.map(p=>({...p,x:(p.x-ox)/sc,y:(p.y-oy)/sc,w:p.w/sc}))}],options:o}}});
  return out;
}

/* ---------- painting ---------- */
/** Bare paper, with a few fibres and a slightly uneven tone: warm 宣纸, or one of the coloured papers. */
export function paintPaper(ctx,w,h,seed=1,px=1,paper='xuan'){
  const P=PAPERS[paper]||PAPERS.xuan,dyed=P!==PAPERS.xuan,soft=P.soft??(dyed?0.10:0.03),mot=P.mottle??0.10;
  ctx.globalAlpha=1;ctx.globalCompositeOperation='source-over';ctx.fillStyle=P.base;ctx.fillRect(0,0,w,h);
  const r=rng(seed^0x9a9e),n=Math.min(1600,Math.round(w*h/(px*px)/420));
  // the uneven tone is soft, so it is painted small and stretched
  const sw=96,sh=Math.max(8,Math.round(96*h/w)),c=makeCanvas(sw,sh),x2=c.getContext('2d');x2.fillStyle=P.base;x2.fillRect(0,0,sw,sh);
  for(let i=0;i<14;i++){const x=r()*sw,y=r()*sh,R=(0.15+0.3*r())*Math.max(sw,sh),g=x2.createRadialGradient(x,y,0,x,y,R),t=r()<0.5?P.shade:P.light;g.addColorStop(0,`rgba(${t},${soft})`);g.addColorStop(1,`rgba(${t},0)`);x2.fillStyle=g;x2.fillRect(0,0,sw,sh)}
  if(dyed){                                                    // dye takes unevenly: a fine mottle, and darker towards the edges
    const no=noise2(seed),im=x2.getImageData(0,0,sw,sh),d=im.data;
    for(let y=0,i=0;y<sh;y++)for(let x=0;x<sw;x++,i+=4){const e=Math.min(x,y,sw-1-x,sh-1-y)/sw,k=1+mot*no(x*0.35,y*0.35)+0.4*mot*no(x*0.9+9,y*0.9)-0.22*Math.min(1,mot*5+0.5)*Math.exp(-e*22);d[i]*=k;d[i+1]*=k;d[i+2]*=k}
    x2.putImageData(im,0,0)}
  ctx.imageSmoothingEnabled=true;ctx.drawImage(c,0,0,sw,sh,0,0,w,h);
  ctx.lineCap='round';
  for(let i=0;i<n;i++){const x=r()*w,y=r()*h,a=r()*6.28,l=(2+r()*8)*px,b=a+(r()-0.5)*1.6;ctx.strokeStyle=r()<0.65?`rgba(${P.fibre[0]},${(0.03+0.05*r())*P.fibre[1]})`:`rgba(${P.fibre[2]},${P.fibre[3]})`;ctx.lineWidth=(0.25+0.35*r())*px;
    ctx.beginPath();ctx.moveTo(x,y);ctx.quadraticCurveTo(x+Math.cos(a)*l*0.5,y+Math.sin(a)*l*0.5,x+Math.cos(a)*l*0.5+Math.cos(b)*l*0.5,y+Math.sin(a)*l*0.5+Math.sin(b)*l*0.5);ctx.stroke()}
  if(P.fleck)goldLeaf(ctx,w,h,seed,P.fleck);
  if(P.stone)rubbing(ctx,w,h,seed);
}
/* lengths are in units of the sheet, so a phone and a saved picture show the same paper */
const unitOf=(w,h)=>Math.min(w,h*1.4)/600;
const shard=(ctx,x,y,s,r)=>{const a=r()*6.28,n=4+Math.floor(r()*3);for(let k=0;k<n;k++){const b=a+k/n*6.28,d=s*(0.55+0.6*r());k?ctx.lineTo(x+Math.cos(b)*d,y+Math.sin(b)*d*0.8):ctx.moveTo(x+Math.cos(b)*d,y+Math.sin(b)*d*0.8)}ctx.closePath()};
/* 洒金: gold leaf shaken over the paper, mostly dust, here and there a flake, thicker in some places */
function goldLeaf(ctx,w,h,seed,much){
  const r=rng(seed^0x601d),no=noise2(seed^0x601d),U=unitOf(w,h),A=w*h/(U*U*1e5);
  for(const[tint,alpha,n,lo,hi,p]of[['#f0cd78',0.55,150,0.25,0.7,1],['#e8c066',0.75,120*much,0.7,2.8,2],['#f3d487',0.88,46*much,1.6,6.4,2],['#c98f38',0.7,40*much,0.8,4,2]]){
    ctx.fillStyle=tint;ctx.globalAlpha=alpha;ctx.beginPath();
    for(let i=0;i<n*A;i++){const x=r()*w,y=r()*h,s=lo+(hi-lo)*Math.pow(r(),p),keep=0.55+0.6*no(x/U*0.011,y/U*0.011);if(r()<keep)shard(ctx,x,y,s*U,r);else for(let k=0;k<3;k++)r()}
    ctx.fill()}
  ctx.globalAlpha=1;
}
/* 碑拓: ink dabbed over paper laid on a stone. Whatever is broken in the stone stays white. */
function rubbing(ctx,w,h,seed){
  const r=rng(seed^0x57e1),no=noise2(seed^0x57e1),U=unitOf(w,h),A=w*h/(U*U*1e5),bone='#e6dfcf';
  // the weave of the dabber, uneven and dry in places
  for(const[tint,alpha,n]of[['#000',0.22,1500],['#b9b3a6',0.10,1700]]){ctx.fillStyle=tint;ctx.globalAlpha=alpha;ctx.beginPath();
    for(let i=0;i<n*A;i++){const x=r()*w,y=r()*h,s=(0.3+0.9*r())*U;ctx.rect(x,y,s*(1+r()),s)}ctx.fill()}
  // 石花: pits, crowded where the stone has weathered
  for(const[alpha,n,lo,hi,p]of[[0.32,1500,0.2,0.9,1],[0.62,900,0.25,1.7,2],[0.85,300,0.4,4.2,3]]){ctx.fillStyle=bone;ctx.globalAlpha=alpha;ctx.beginPath();
    for(let i=0;i<n*A;i++){const x=r()*w,y=r()*h,v=no(x/U*0.012,y/U*0.012)+0.5*no(x/U*0.05+7,y/U*0.05),q=r(),s=lo+(hi-lo)*Math.pow(r(),p);if(q<0.05+0.95*smooth(0.25,0.95,v))shard(ctx,x,y,s*U*(1+0.5*smooth(0.4,1,v)),r)}
    ctx.fill()}
  // a few cracks
  ctx.fillStyle=bone;ctx.globalAlpha=0.55;ctx.beginPath();
  for(let c=0,n=1+Math.floor(r()*2.6);c<n;c++){let x=r()*w,y=r()<0.5?0:r()*h,a=(r()<0.5?0.5:1.1)+r()*1.3;const L=(140+320*r())*U;
    for(let l=0;l<L;l+=1.1*U){a+=(r()-0.5)*0.3;x+=Math.cos(a)*1.1*U;y+=Math.sin(a)*1.1*U;const t=0.75*Math.sin(Math.PI*l/L)+0.5*no(l/U*0.06,c*9);if(t>0.1)shard(ctx,x,y,(0.5+t*1.3)*U,r)}}
  ctx.fill();
  // the paper is larger than the stone: a bare, ragged margin
  const m=0.020*Math.min(w,h*1.4),pt=[],edge=(x0,y0,x1,y1,nx,ny,k)=>{const L=Math.hypot(x1-x0,y1-y0),n=Math.ceil(L/(1.6*U));for(let i=0;i<n;i++){const t=i/n,s=t*L/U,d=m*(0.35*no(s*0.018,k*7)+0.16*no(s*0.12,k*7+3)+0.10*no(s*0.6,k*7+5)+0.5*Math.max(0,no(s*0.035,k*7+11)-0.45));pt.push([x0+(x1-x0)*t+nx*d,y0+(y1-y0)*t+ny*d])}};
  edge(m,m,w-m,m,0,1,1);edge(w-m,m,w-m,h-m,-1,0,2);edge(w-m,h-m,m,h-m,0,-1,3);edge(m,h-m,m,m,1,0,4);
  ctx.globalAlpha=1;ctx.fillStyle='#ece5d5';ctx.beginPath();ctx.rect(0,0,w,h);pt.forEach((q,i)=>i?ctx.lineTo(q[0],q[1]):ctx.moveTo(q[0],q[1]));ctx.closePath();ctx.fill('evenodd');
}
/** 界格: thin rules between the columns and a worn heavy border, as printed from a block. */
export function paintGrid(ctx,sheet,px){
  const G=sheet.grid;if(!G)return;
  const P=PAPERS[sheet.paper]||PAPERS.xuan,no=noise2(sheet.seed^0x9c1d),dyed=P!==PAPERS.xuan;
  // a printed line: its width comes and goes, and here and there it has not taken at all
  const line=(ax,ay,bx,by,w,worn,k)=>{
    const L=Math.hypot(bx-ax,by-ay),ux=(bx-ax)/L,uy=(by-ay)/L,step=Math.max(0.8,w*0.35),n=Math.ceil(L/step);let run=[];
    const flush=()=>{if(run.length>1){run.forEach(([x,y,t],i)=>i?ctx.lineTo(x-uy*t[0],y+ux*t[0]):ctx.moveTo(x-uy*t[0],y+ux*t[0]));for(let i=run.length-1;i>=0;i--){const[x,y,t]=run[i];ctx.lineTo(x+uy*t[1],y-ux*t[1])}ctx.closePath()}run=[]};
    for(let i=0;i<=n;i++){const s=Math.min(L,i*step),v=no(s/W0*9+k*17,k*5.3)*0.75+no(s/W0*60,k*3.1+40)*0.4,off=v<-1+worn;
      if(off){flush();continue}
      const wear=smooth(worn-1,worn-0.72,v),e=j=>w/2*(1+0.30*no(s/w*0.55+j*31,k*7.7)+0.22*no(s/w*2.1+j*13,k*2.9))*(0.12+0.88*Math.pow(wear,0.6+0.9*(no(s/w*0.8+j*50,k)*0.5+0.5)));run.push([(ax+ux*s)*px,(ay+uy*s)*px,[Math.max(0.1,e(1))*px,Math.max(0.1,e(2))*px]])}
    flush()};
  const W0=sheet.W,thin=Math.max(0.8,Math.min(W0,sheet.H)*0.0020);let k=1;
  ctx.globalAlpha=dyed?0.85:0.6;ctx.fillStyle=P.rule;ctx.beginPath();
  for(const x of G.lines)line(x,G.y0,x,G.y1,thin,0.3,k++);
  line(G.x0,G.y0,G.x1,G.y0,thin,0.2,k++);line(G.x0,G.y1,G.x1,G.y1,thin,0.2,k++);line(G.x0,G.y0,G.x0,G.y1,thin,0.2,k++);line(G.x1,G.y0,G.x1,G.y1,thin,0.2,k++);ctx.fill();
  const f=G.frame,d=f*1.9;ctx.globalAlpha=dyed?0.95:0.8;ctx.fillStyle=P.frame;ctx.beginPath();
  line(G.x0-d-f/2,G.y0-d,G.x1+d+f/2,G.y0-d,f,0.42,k++);line(G.x0-d-f/2,G.y1+d,G.x1+d+f/2,G.y1+d,f,0.42,k++);line(G.x0-d,G.y0-d,G.x0-d,G.y1+d,f,0.42,k++);line(G.x1+d,G.y0-d,G.x1+d,G.y1+d,f,0.42,k++);
  ctx.fill();ctx.globalAlpha=1;
}
/** Everything that is there before the first stroke: the paper and its ruling. */
export function paintGround(ctx,sheet,px){
  paintPaper(ctx,Math.round(sheet.W*px),Math.round(sheet.H*px),sheet.seed,px,sheet.paper);paintGrid(ctx,sheet,px);
}
/** One character of the piece; upto and part limit it to its first strokes, for animation. */
export function paintItem(ctx,it,px,upto=Infinity,part=1){
  if(!it.g){const m=it.miss;ctx.fillStyle=m.color||PAPERS.xuan.miss;ctx.font=`${m.s*px}px "Noto Serif SC",serif`;ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(it.c,m.x*px,m.y*px);return}
  it.g.strokes.forEach((s,i)=>{if(i<upto)drawStroke(ctx,s,i===upto-1?Math.ceil(s.pts.length*part):s.pts.length,it.sc*px,it.ox*px,it.oy*px,it.o)});
}
export function paintThread(ctx,l,px,part=1){drawStroke(ctx,l.l,Math.ceil(l.l.pts.length*part),px,0,0,l.o)}
/** A seal cut in stone: characters fill their cells; white on red, or red lines in a red frame. */
const KNIFE=fullHand({weight:25,heng:0.96,waist:0.02,open:0.1,cut:0.9,press:0,settle:0.05,square:1.5,shoulder:0.05,foot:1.05,hook:0.55,taper:0.3,needle:0,side:0.4,dry:0,aspect:1,rise:-3.5,arch:0,bow:0,sweep:0.2,core:-0.4,reach:0,lively:0,link:0,flick:0,size:1,vary:0.05});
export function paintSeal(ctx,S,px){
  const w=Math.max(4,Math.round(S.w*px)),h=Math.max(4,Math.round(S.h*px)),r=rng(S.seed),no=noise2(S.seed),paste=S.color||SEAL,c=makeCanvas(w,h),x=c.getContext('2d'),red=S.cut==='red',m=Math.min(w,h);
  // an edge the knife has knocked about
  const edge=d=>{const q=[],n=26,R=m*0.09,put=(X,Y)=>q.push([X+no(X/m*9,Y/m*9)*m*0.018,Y+no(X/m*9+31,Y/m*9)*m*0.018]);
    const P=[[d+R,d],[w-d-R,d],[w-d,d+R],[w-d,h-d-R],[w-d-R,h-d],[d+R,h-d],[d,h-d-R],[d,d+R]];
    P.forEach((a,i)=>{const b=P[(i+1)%8];for(let k=0;k<n;k++)put(lerp(a[0],b[0],k/n),lerp(a[1],b[1],k/n))});
    q.forEach((p,i)=>i?x.lineTo(...p):x.moveTo(...p));x.closePath()};
  x.fillStyle=paste;x.beginPath();edge(m*0.02);x.fill();
  x.globalCompositeOperation='destination-out';
  if(red){x.beginPath();edge(m*0.085);x.fill();x.globalCompositeOperation='source-over'}
  const pad=m*(red?0.15:0.07),cw=(w-2*pad)/S.cols,ch=(h-2*pad)/S.rows;
  S.chars.forEach((q,i)=>{
    if(!q.strokes)return;const col=S.cols-1-Math.floor(i/S.rows),row=i%S.rows,many=q.strokes.length;
    const g=write(q.strokes,{seed:S.seed+i,hand:{...KNIFE,weight:(red?24:42)*clamp(1.3-many*0.05,0.5,1.1)},mess:0.08,form:0.2,press:0.5,speed:0,side:0.4}),b=g.box;
    const kx=cw*0.9/b.w,ky=ch*0.9/b.h,k=Math.min(kx,ky),fx=Math.min(kx,k*1.7),fy=Math.min(ky,k*1.5);
    x.setTransform(fx,0,0,fy,pad+(col+0.5)*cw-(b.x0+b.w/2)*fx,pad+(row+0.5)*ch-(b.y0+b.h/2)*fy);
    for(const s of g.strokes)drawStroke(x,s,s.pts.length,1,0,0,{...g.options,color:red?paste:'#000'});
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
  paintGround(ctx,sheet,px);
  for(const it of sheet.items){for(const l of sheet.links)if(l.after===it)paintThread(ctx,l,px);paintItem(ctx,it,px)}
  for(const it of sheet.sign)paintItem(ctx,it,px);
  for(const s of sheet.seals)paintSeal(ctx,s,px);
}
/**
 * Paint the result of composeColumns with its corner at x, y, scale canvas pixels to one of its own.
 * Like draw(), it honours the context's transform, shadow and alpha. color is one colour, or a
 * function of how much ink the brush holds (1 full .. 0 nearly dry); font draws the characters the
 * data lacks.
 */
export function drawColumns(ctx,piece,{x=0,y=0,scale=1,color,font='"Noto Serif SC",serif'}={}){
  const ink=typeof color==='function'?color:()=>color,put=(q,c)=>draw(ctx,q.g,{x:x+q.ox*scale,y:y+q.oy*scale,size:256*q.sc*scale,color:c});
  for(const it of piece.items){
    if(it.g){const c=ink(it.o.ink);for(const l of piece.links)if(l.after===it)put(l,c);put(it,c);continue}
    const m=it.miss;ctx.save();ctx.fillStyle=ink(1)||m.color;ctx.font=`${m.s*scale}px ${font}`;ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(it.c,x+m.x*scale,y+m.y*scale);ctx.restore();
  }
}
/** Split running text into characters to write; punctuation is left out but ends a phrase. */
export function readText(text){
  const out=[];for(const c of text){if(/[\s\p{P}\p{S}]/u.test(c)){if(out.length)out.at(-1).stop=true}else out.push({c})}return out;
}
