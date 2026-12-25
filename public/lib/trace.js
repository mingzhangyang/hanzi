/*
 * 描帖: from a picture of one written character to a cursive skeleton (see cursive.js).
 *
 *   1. ink or paper: the picture is turned grey and split at the Otsu threshold; specks and the
 *      small holes that dry brush (飞白) leaves inside a stroke are cleaned away
 *   2. how wide the ink is everywhere (distance to the paper)
 *   3. thinning down to a one-pixel centre line (Zhang-Suen), short spurs at stroke ends removed
 *   4. the centre line read as a graph: ends, crossings and the lines between them
 *   5. the lines joined into brush movements, the way a hand would go on through a crossing,
 *      starting at the top; each movement is simplified to a few control points, and the ink
 *      width there gives the pressure
 *
 * This is only a proposal: crossings, loops and the order of movements are exactly where a
 * program guesses wrong, so the page lets a person fix them.
 * Pure functions on {width, height, data} (RGBA like ImageData); no DOM.
 */

/* ---------- 1. ink ---------- */
/** Grey levels 0 (black) .. 255 (white) from RGBA. */
export function toGray({width,height,data}){
  const g=new Uint8Array(width*height);
  for(let i=0;i<g.length;i++){const a=data[i*4+3]/255;g[i]=Math.round((0.3*data[i*4]+0.59*data[i*4+1]+0.11*data[i*4+2])*a+255*(1-a))}
  return g;
}
export function otsu(g){
  const h=new Float64Array(256);for(const v of g)h[v]++;
  let sum=0;for(let i=0;i<256;i++)sum+=i*h[i];
  let wb=0,sb=0,best=0,t=128;const n=g.length;
  for(let i=0;i<256;i++){wb+=h[i];if(!wb)continue;const wf=n-wb;if(!wf)break;sb+=i*h[i];const mb=sb/wb,mf=(sum-sb)/wf,v=wb*wf*(mb-mf)**2;if(v>best){best=v;t=i}}
  return t;
}
/* connected parts of value v (8-neighbours for ink, 4 for holes) */
function parts(m,w,h,v,eight){
  const lab=new Int32Array(w*h).fill(-1),out=[];const st=[];
  for(let i=0;i<m.length;i++){if(m[i]!==v||lab[i]>=0)continue;
    const id=out.length,px=[];lab[i]=id;st.push(i);
    while(st.length){const p=st.pop();px.push(p);const x=p%w,y=(p/w)|0;
      for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){if(!dx&&!dy)continue;if(!eight&&dx&&dy)continue;const X=x+dx,Y=y+dy;if(X<0||Y<0||X>=w||Y>=h)continue;const q=Y*w+X;if(m[q]===v&&lab[q]<0){lab[q]=id;st.push(q)}}}
    out.push(px)}
  return out;
}
/**
 * Ink mask (1 = ink). threshold: 0..255 or null for Otsu. invert: white ink on black (碑拓);
 * null guesses from which side covers less. speck: smallest ink part kept, hole: largest hole
 * filled, both in pixels.
 */
export function inkMask(img,{threshold=null,invert=null,speck=null,hole=null}={}){
  const{width:w,height:h}=img,g=toGray(img),t=threshold??otsu(g);
  const m=new Uint8Array(w*h);let n=0;for(let i=0;i<m.length;i++){m[i]=g[i]<=t?1:0;n+=m[i]}
  if(invert??(n>m.length*0.5))for(let i=0;i<m.length;i++)m[i]^=1;
  const area=w*h,sp=speck??Math.max(4,area*0.0004),ho=hole??Math.max(6,area*0.0012);
  for(const p of parts(m,w,h,1,true))if(p.length<sp)for(const i of p)m[i]=0;
  for(const p of parts(m,w,h,0,false)){if(p.length>ho)continue;let edge=false;for(const i of p){const x=i%w,y=(i/w)|0;if(!x||!y||x===w-1||y===h-1){edge=true;break}}if(!edge)for(const i of p)m[i]=1}
  return{mask:m,width:w,height:h,threshold:t};
}
/** Bounding box of the ink, or null. */
export function inkBox(m,w,h){
  let x0=w,y0=h,x1=-1,y1=-1;for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(m[y*w+x]){if(x<x0)x0=x;if(x>x1)x1=x;if(y<y0)y0=y;if(y>y1)y1=y}
  return x1<0?null:{x0,y0,x1,y1,w:x1-x0+1,h:y1-y0+1};
}

/* ---------- 2. width ---------- */
/** Distance from each ink pixel to the nearest paper (3-4 chamfer, in pixels). */
export function distance(m,w,h){
  const D=new Float32Array(w*h),INF=1e9;
  for(let i=0;i<D.length;i++)D[i]=m[i]?INF:0;
  const at=(x,y)=>x<0||y<0||x>=w||y>=h?0:D[y*w+x];
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=y*w+x;if(!D[i])continue;D[i]=Math.min(D[i],at(x-1,y)+3,at(x,y-1)+3,at(x-1,y-1)+4,at(x+1,y-1)+4)}
  for(let y=h-1;y>=0;y--)for(let x=w-1;x>=0;x--){const i=y*w+x;if(!D[i])continue;D[i]=Math.min(D[i],at(x+1,y)+3,at(x,y+1)+3,at(x+1,y+1)+4,at(x-1,y+1)+4)}
  for(let i=0;i<D.length;i++)D[i]/=3;
  return D;
}

/* ---------- 3. centre line ---------- */
const NX=[0,1,1,1,0,-1,-1,-1],NY=[-1,-1,0,1,1,1,0,-1];   // P2..P9, clockwise from north
/** Zhang-Suen thinning: a one-pixel-wide centre line of the mask. */
export function thin(mask,w,h){
  const m=Uint8Array.from(mask),del=[];
  const nb=(x,y)=>NX.map((dx,k)=>{const X=x+dx,Y=y+NY[k];return X<0||Y<0||X>=w||Y>=h?0:m[Y*w+X]});
  let changed=true;
  while(changed){changed=false;
    for(const step of[0,1]){del.length=0;
      for(let y=0;y<h;y++)for(let x=0;x<w;x++){if(!m[y*w+x])continue;
        const p=nb(x,y),B=p.reduce((a,b)=>a+b,0);if(B<2||B>6)continue;
        let A=0;for(let k=0;k<8;k++)if(!p[k]&&p[(k+1)%8])A++;if(A!==1)continue;
        if(step===0?(p[0]*p[2]*p[4]||p[2]*p[4]*p[6]):(p[0]*p[2]*p[6]||p[0]*p[4]*p[6]))continue;
        del.push(y*w+x)}
      if(del.length){changed=true;for(const i of del)m[i]=0}
    }
  }
  // remove the corner pixels of staircases, so a line has two neighbours and not three
  for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){const i=y*w+x;if(!m[i])continue;
    const n=m[i-w],s=m[i+w],e=m[i+1],wv=m[i-1];
    if((n&&e&&!m[i+w-1])||(e&&s&&!m[i-w-1])||(s&&wv&&!m[i-w+1])||(wv&&n&&!m[i+w+1])){
      const p=nb(x,y);let A=0;for(let k=0;k<8;k++)if(!p[k]&&p[(k+1)%8])A++;if(A===1&&p.reduce((a,b)=>a+b,0)>=2)m[i]=0}}
  return m;
}

/* ---------- 4. graph ---------- */
function neighbours(s,w,h,i){const x=i%w,y=(i/w)|0,o=[];for(let k=0;k<8;k++){const X=x+NX[k],Y=y+NY[k];if(X>=0&&Y>=0&&X<w&&Y<h&&s[Y*w+X])o.push(Y*w+X)}return o}
/**
 * The centre line as nodes (ends and crossings) and edges (pixel chains between them).
 * Crossing pixels that touch each other are one node.
 */
export function graph(s,w,h){
  const deg=new Uint8Array(w*h),node=new Int32Array(w*h).fill(-1),nodes=[];
  for(let i=0;i<s.length;i++)if(s[i])deg[i]=neighbours(s,w,h,i).length;
  for(let i=0;i<s.length;i++){if(!s[i]||node[i]>=0||deg[i]===2)continue;
    const id=nodes.length,px=[i],st=[i];node[i]=id;
    if(deg[i]>2)while(st.length){const p=st.pop();for(const q of neighbours(s,w,h,p))if(deg[q]>2&&node[q]<0){node[q]=id;px.push(q);st.push(q)}}
    let sx=0,sy=0;for(const p of px){sx+=p%w;sy+=(p/w)|0}
    nodes.push({id,px,x:sx/px.length,y:sy/px.length,end:deg[i]<=1,edges:[]});
  }
  const edges=[],seen=new Uint8Array(w*h);
  const walk=(from,start,first)=>{
    const path=[first];let prev=start,cur=first;
    while(node[cur]<0){seen[cur]=1;const nx=neighbours(s,w,h,cur).filter(q=>q!==prev&&!(node[q]>=0&&node[q]===node[start]&&path.length<2)&&(node[q]>=0||!seen[q]));
      if(!nx.length)return null;
      const q=nx.find(v=>node[v]>=0)??nx[0];prev=cur;cur=q;path.push(cur)}
    return{a:from,b:node[cur],px:path};
  };
  for(const n of nodes)for(const p of n.px)for(const q of neighbours(s,w,h,p)){
    if(node[q]===n.id)continue;
    if(node[q]>=0){ // two nodes side by side
      if(n.id<node[q]&&!edges.some(e=>e.a===n.id&&e.b===node[q]&&e.px.length<=2))edges.push({a:n.id,b:node[q],px:[p,q]});continue}
    if(seen[q])continue;
    const e=walk(n.id,p,q);if(e){e.px.unshift(p);edges.push(e)}
  }
  // closed loops with no node on them (an 口 written as one ring)
  for(let i=0;i<s.length;i++){if(!s[i]||seen[i]||node[i]>=0)continue;
    const id=nodes.length;nodes.push({id,px:[i],x:i%w,y:(i/w)|0,end:false,edges:[]});node[i]=id;
    const nx=neighbours(s,w,h,i);if(!nx.length)continue;const e=walk(id,i,nx[0]);if(e){e.px.unshift(i);edges.push(e)}}
  edges.forEach((e,k)=>{e.id=k;nodes[e.a].edges.push(k);if(e.b!==e.a)nodes[e.b].edges.push(k)});
  return{nodes,edges,w,h};
}
const len=(px,w)=>{let L=0;for(let i=1;i<px.length;i++)L+=Math.hypot(px[i]%w-px[i-1]%w,((px[i]/w)|0)-((px[i-1]/w)|0));return L};
/** Drop short spurs (an end joined to a crossing) shorter than about the ink width there. */
export function prune(G,D,factor=1.6){
  const{nodes,edges,w}=G;let again=true;
  const alive=new Set(edges.map(e=>e.id));
  while(again){again=false;
    for(const e of edges){if(!alive.has(e.id))continue;
      const A=nodes[e.a],B=nodes[e.b],live=n=>n.edges.filter(k=>alive.has(k)).length;
      const endA=live(A)===1,endB=live(B)===1;if(endA===endB)continue;
      const J=endA?B:A,wj=Math.max(...J.px.map(p=>D[p]));
      if(len(e.px,w)<wj*factor){alive.delete(e.id);again=true}
    }
  }
  return{...G,edges:edges.filter(e=>alive.has(e.id))};
}

/* ---------- 5. brush movements ---------- */
const xy=(p,w)=>[p%w,(p/w)|0];
function dirAt(pts,fromEnd){const n=pts.length,k=Math.min(n-1,8);if(fromEnd){const a=pts[n-1-k],b=pts[n-1];return norm(b[0]-a[0],b[1]-a[1])}const a=pts[0],b=pts[k];return norm(b[0]-a[0],b[1]-a[1])}
const norm=(x,y)=>{const l=Math.hypot(x,y)||1;return[x/l,y/l]};
/** Join the edges into movements: start at the top, go straight on through crossings. */
export function movements(G){
  const{nodes,edges,w}=G,used=new Set(),byId=new Map(edges.map(e=>[e.id,e]));
  const ptsOf=(e,fromA)=>{const p=e.px.map(q=>xy(q,w));return fromA?p:p.reverse()};
  const out=[];
  const startScore=n=>n.y+n.x*0.35-(n.end?40:0);
  while(used.size<edges.length){
    // where the next movement starts: the highest free end, else the highest node with a free edge
    let best=null;
    for(const n of nodes){const free=n.edges.filter(k=>byId.has(k)&&!used.has(k));if(!free.length)continue;
      const sc=startScore(n)-(free.length===1?20:0);if(!best||sc<best.sc)best={n,sc,free}}
    if(!best)break;
    let at=best.n,path=[];
    // first edge: the one heading most down/right from here
    let e=best.free.map(k=>byId.get(k)).sort((a,b)=>{const da=dirAt(ptsOf(a,a.a===at.id),false),db=dirAt(ptsOf(b,b.a===at.id),false);return(db[1]+db[0]*0.3)-(da[1]+da[0]*0.3)})[0];
    while(e){used.add(e.id);const fwd=e.a===at.id,p=ptsOf(e,fwd);path=path.length?[...path,...p.slice(1)]:p;at=nodes[fwd?e.b:e.a];
      const d=dirAt(path,true),free=at.edges.filter(k=>byId.has(k)&&!used.has(k)).map(k=>byId.get(k));
      let next=null,bestCos=-0.2;
      for(const f of free){const q=dirAt(ptsOf(f,f.a===at.id),false),c=d[0]*q[0]+d[1]*q[1];if(c>bestCos){bestCos=c;next=f}}
      e=next}
    out.push(path);
  }
  return out;
}
/**
 * Thin threads between movements are often too faint to survive as ink, which cuts one movement
 * of the hand into several. Join a movement to the next one that starts close to where it ends
 * and carries on in about the same direction; the gap becomes a thread. gap is in pixels.
 */
export function join(paths,gap){
  const left=paths.map(p=>p.slice()),out=[];
  while(left.length){
    let cur=left.shift();
    for(;;){
      const e=cur.at(-1),d=dirAt(cur,true);let best=null;
      left.forEach((p,k)=>{for(const rev of[false,true]){const q=rev?[...p].reverse():p,s0=q[0],dx=s0[0]-e[0],dy=s0[1]-e[1],L=Math.hypot(dx,dy);
        if(L>gap)continue;const g=norm(dx,dy),dn=dirAt(q,false),c1=L<2?1:d[0]*g[0]+d[1]*g[1],c2=L<2?1:g[0]*dn[0]+g[1]*dn[1];
        if(c1<-0.1||c2<-0.3||d[0]*dn[0]+d[1]*dn[1]<-0.5)continue;
        const sc=L*(2-c1-c2+(rev?0.3:0));if(!best||sc<best.sc)best={k,q,sc}}});
      if(!best)break;
      left.splice(best.k,1);
      const a=cur.at(-1),b=best.q[0],n=Math.max(1,Math.round(Math.hypot(b[0]-a[0],b[1]-a[1])));
      const bridge=Array.from({length:n-1},(_,i)=>[Math.round(a[0]+(b[0]-a[0])*(i+1)/n),Math.round(a[1]+(b[1]-a[1])*(i+1)/n)]);
      cur=[...cur,...bridge,...best.q];
    }
    out.push(cur);
  }
  return out;
}
const smoothPath=(p,k=2)=>{for(let t=0;t<k;t++)p=p.map((v,i)=>i&&i<p.length-1?[(p[i-1][0]+2*v[0]+p[i+1][0])/4,(p[i-1][1]+2*v[1]+p[i+1][1])/4]:v);return p};
/** One movement's pixels to control points [x, y, pressure, corner] in the same pixel space. */
export function controls(path,D,w,ref,{tol=2.2}={}){
  const sm=smoothPath(path,3),n=sm.length;
  // ink width along the line; crossings swell the distance map, so a short median stands in for it
  const raw=path.map(([x,y])=>D[y*w+x]||0),wid=raw.map((_,i)=>{const a=raw.slice(Math.max(0,i-5),i+6).sort((u,v)=>u-v);return Math.min(a[a.length>>1],ref*1.7)});
  const keep=new Uint8Array(n);keep[0]=keep[n-1]=1;const st=[[0,n-1]];
  while(st.length){const[a,b]=st.pop();let best=-1,bd=tol;const[x0,y0]=sm[a],[x1,y1]=sm[b],L=Math.hypot(x1-x0,y1-y0)||1;
    for(let i=a+1;i<b;i++){const d=Math.abs((x1-x0)*(y0-sm[i][1])-(x0-sm[i][0])*(y1-y0))/L;if(d>bd){bd=d;best=i}}
    if(best>0){keep[best]=1;st.push([a,best],[best,b])}}
  // no long gaps, and a point wherever the width changes a lot, so the pressure follows the ink
  let last=0;for(let i=1;i<n;i++){if(keep[i]){last=i;continue}
    const gap=Math.hypot(sm[i][0]-sm[last][0],sm[i][1]-sm[last][1]);
    if(gap>34||Math.abs(wid[i]-wid[last])>ref*0.55&&gap>8){keep[i]=1;last=i}}
  const idx=[];for(let i=0;i<n;i++)if(keep[i])idx.push(i);
  return idx.map((i,j)=>{
    const p=sm[i],ratio=wid[i]/(ref||1);
    let pr=ratio<0.38?0.12:Math.min(0.8,Math.max(0.2,0.5*Math.pow(ratio,0.7)));
    if(j===idx.length-1&&pr>0.12&&ratio<1.25)pr=Math.min(pr,0.35);   // most ends leave the paper
    let corner=0;if(j&&j<idx.length-1){const a=sm[idx[j-1]],b=sm[idx[j+1]],u=norm(p[0]-a[0],p[1]-a[1]),v=norm(b[0]-p[0],b[1]-p[1]);if(u[0]*v[0]+u[1]*v[1]<-0.25)corner=1}
    return corner?[p[0],p[1],pr,1]:[p[0],p[1],pr];
  });
}
/**
 * Whole pipeline on a picture of one character. Returns the movements in the 256 box (the ink
 * fitted to `fill` of the box and centred), plus what the page needs to show its work.
 */
export function traceImage(img,{threshold=null,invert=null,tol=3,spur=1.6,fill=0.86,joinGap=0.09}={}){
  const{mask,width:w,height:h,threshold:t}=inkMask(img,{threshold,invert});
  const box=inkBox(mask,w,h);if(!box)return{strokes:[],threshold:t,mask,skel:null,width:w,height:h};
  const D=distance(mask,w,h),skel=thin(mask,w,h);
  const G=prune(graph(skel,w,h),D,spur);
  const widths=[];for(let i=0;i<skel.length;i++)if(skel[i])widths.push(D[i]);widths.sort((a,b)=>a-b);
  const ref=widths[Math.floor(widths.length*0.7)]||1;
  const paths=join(movements(G).filter(p=>p.length>=3),Math.max(6,Math.max(box.w,box.h)*joinGap));
  const k=256*fill/Math.max(box.w,box.h),ox=128-(box.x0+box.w/2)*k,oy=128-(box.y0+box.h/2)*k,r1=v=>Math.round(v*10)/10;
  const strokes=paths.map(p=>controls(p,D,w,ref,{tol:tol/k*1.6})).filter(s=>s.length>=2)
    .map(s=>s.map(([x,y,p,c])=>c?[r1(x*k+ox),r1(y*k+oy),Math.round(p*100)/100,1]:[r1(x*k+ox),r1(y*k+oy),Math.round(p*100)/100]));
  return{strokes,threshold:t,mask,skel,width:w,height:h,map:{k,ox,oy},ref};
}
