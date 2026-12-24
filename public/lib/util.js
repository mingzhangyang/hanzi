/* Small shared helpers: random numbers, vectors, polylines. */
export function rng(seed){let a=seed>>>0;return()=>{a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}}
export function gauss(r){let u=0;for(let i=0;i<3;i++)u+=r();return (u-1.5)*1.15}
export const newSeed=()=>(Math.random()*4294967296)>>>0;

export const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
export const lerp=(a,b,t)=>a+(b-a)*t;
export const smooth=(a,b,x)=>{const t=clamp((x-a)/(b-a||1e-9),0,1);return t*t*(3-2*t)};
export const bump=(x,c,w)=>Math.exp(-(((x-c)/w)**2));
export const dist=(a,b)=>Math.hypot(b[0]-a[0],b[1]-a[1]);
export const unit=(x,y)=>{const l=Math.hypot(x,y)||1;return[x/l,y/l]};
export const dirTo=(a,b)=>unit(b[0]-a[0],b[1]-a[1]);
export const rotate=(p,c,a)=>{const s=Math.sin(a),k=Math.cos(a),x=p[0]-c[0],y=p[1]-c[1];return[c[0]+x*k-y*s,c[1]+x*s+y*k]};

export function polyLen(p){let L=0;for(let i=1;i<p.length;i++)L+=dist(p[i-1],p[i]);return L}
/** Points at even distances along a polyline, ends included. */
export function resample(p,step){
  const q=[p[0]];for(let i=1;i<p.length;i++)if(dist(q.at(-1),p[i])>0.01)q.push(p[i]);
  if(q.length<2)return[q[0].slice(),[q[0][0]+0.5,q[0][1]+0.5]];
  const L=polyLen(q),n=Math.max(1,Math.round(L/step)),d=L/n,out=[q[0].slice()];
  let i=1,acc=0,seg=dist(q[0],q[1]);
  for(let k=1;k<n;k++){
    const want=k*d;while(acc+seg<want&&i<q.length-1){acc+=seg;i++;seg=dist(q[i-1],q[i])}
    const f=(want-acc)/(seg||1);out.push([lerp(q[i-1][0],q[i][0],f),lerp(q[i-1][1],q[i][1],f)]);
  }
  out.push(q.at(-1).slice());return out;
}
/** Even out kinks in a polyline without moving its ends. */
export function relax(p,times){
  for(let k=0;k<times;k++){const q=p.map(v=>v.slice());for(let i=1;i<p.length-1;i++)q[i]=[(p[i-1][0]+2*p[i][0]+p[i+1][0])/4,(p[i-1][1]+2*p[i][1]+p[i+1][1])/4];p=q}
  return p;
}
export function bounds(pts){let a=1e9,b=1e9,c=-1e9,d=-1e9;for(const[x,y]of pts){if(x<a)a=x;if(y<b)b=y;if(x>c)c=x;if(y>d)d=y}return{x0:a,y0:b,x1:c,y1:d,w:c-a,h:d-b,cx:(a+c)/2,cy:(b+d)/2}}

/** Smooth 2D value noise in -1..1, repeatable for a seed. */
export function noise2(seed){
  const h=(x,y)=>{let n=Math.imul(x,374761393)+Math.imul(y,668265263)+Math.imul(seed|0,1274126177)|0;n=Math.imul(n^n>>>13,1274126177);return((n^n>>>16)>>>0)/2147483648-1};
  return(x,y)=>{const i=Math.floor(x),j=Math.floor(y);let u=x-i,v=y-j;u=u*u*(3-2*u);v=v*v*(3-2*v);
    return lerp(lerp(h(i,j),h(i+1,j),u),lerp(h(i,j+1),h(i+1,j+1),u),v)};
}

/** The single cubic curve closest to a polyline, ends kept; null when one curve cannot follow it. */
export function fitCurve(p,tol){
  const n=p.length-1,L=[0];for(let i=1;i<=n;i++)L.push(L[i-1]+dist(p[i-1],p[i]));
  let T=L.map(v=>v/(L[n]||1)),A=p[0],D=p[n],B,C;const at=(t,k)=>{const u=1-t;return u*u*u*A[k]+3*u*u*t*B[k]+3*u*t*t*C[k]+t*t*t*D[k]};
  for(let pass=0;pass<3;pass++){
    let a=1e-6,b=0,c=1e-6,x=[0,0],y=[0,0];
    for(let i=1;i<n;i++){const t=T[i],u=1-t,f=3*u*u*t,g=3*u*t*t;a+=f*f;b+=f*g;c+=g*g;for(const k of[0,1]){const q=p[i][k]-u*u*u*A[k]-t*t*t*D[k];x[k]+=f*q;y[k]+=g*q}}
    const det=a*c-b*b;if(Math.abs(det)<1e-9)return null;
    B=[0,1].map(k=>(x[k]*c-y[k]*b)/det);C=[0,1].map(k=>(y[k]*a-x[k]*b)/det);
    // move each point to where the curve passes closest
    T=T.map((t,i)=>{if(!i||i===n)return t;let best=t,bd=1e9;for(let j=-4;j<=4;j++){const v=clamp(t+j*0.012,0,1),d=Math.hypot(at(v,0)-p[i][0],at(v,1)-p[i][1]);if(d<bd){bd=d;best=v}}return best});
  }
  let worst=0;for(let i=0;i<=n;i++)worst=Math.max(worst,Math.hypot(at(T[i],0)-p[i][0],at(T[i],1)-p[i][1]));
  if(worst>tol)return null;
  return Array.from({length:Math.max(24,n)*2+1},(_,i)=>{const t=i/(Math.max(24,n)*2);return[at(t,0),at(t,1)]});
}
