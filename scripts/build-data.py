import json, os, sys, glob, re, math
src=sys.argv[1]; out=sys.argv[2]
NB=64
T=[0,0.03,0.07,0.12,0.2,0.35,0.5,0.65,0.8,0.88,0.93,0.97,1]
def flatten(d):
    toks=re.findall(r'[MLQCZ]|-?\d+\.?\d*',d)
    pts=[];i=0;cur=None;start=None;cmd=None
    def num():
        nonlocal i; v=float(toks[i]); i+=1; return v
    while i<len(toks):
        t=toks[i]
        if t in 'MLQCZ': cmd=t;i+=1
        if cmd=='M': cur=(num(),num());start=cur;pts.append(cur)
        elif cmd=='L': cur=(num(),num());pts.append(cur)
        elif cmd=='Q':
            c=(num(),num());e=(num(),num())
            for k in range(1,7):
                u=k/6;pts.append(((1-u)**2*cur[0]+2*(1-u)*u*c[0]+u*u*e[0],(1-u)**2*cur[1]+2*(1-u)*u*c[1]+u*u*e[1]))
            cur=e
        elif cmd=='C':
            c1=(num(),num());c2=(num(),num());e=(num(),num())
            for k in range(1,9):
                u=k/8;a=(1-u)**3;b=3*(1-u)**2*u;cc=3*(1-u)*u*u;dd=u**3
                pts.append((a*cur[0]+b*c1[0]+cc*c2[0]+dd*e[0],a*cur[1]+b*c1[1]+cc*c2[1]+dd*e[1]))
            cur=e
        elif cmd=='Z':
            if start: pts.append(start)
            cmd=None
    return pts
def width_at(poly,P,n):
    sp=None;sn=None
    for j in range(len(poly)-1):
        A=poly[j];B=poly[j+1]
        ex,ey=B[0]-A[0],B[1]-A[1]
        den=n[0]*(-ey)-n[1]*(-ex)
        if abs(den)<1e-9: continue
        # P + s n = A + u e
        rx,ry=A[0]-P[0],A[1]-P[1]
        s=(rx*(-ey)-ry*(-ex))/den
        u=(n[0]*ry-n[1]*rx)/den
        if 0<=u<=1:
            if s>=0: sp=s if sp is None else min(sp,s)
            else: sn=-s if sn is None else min(sn,-s)
    if sp is None or sn is None:
        dmin=min(math.hypot(P[0]-q[0],P[1]-q[1]) for q in poly)
        return 2*dmin
    return sp+sn
def sample(med,t):
    L=[0]
    for i in range(1,len(med)):L.append(L[-1]+math.hypot(med[i][0]-med[i-1][0],med[i][1]-med[i-1][1]))
    tot=L[-1] or 1;d=t*tot
    i=1
    while i<len(med)-1 and L[i]<d:i+=1
    a,b=med[i-1],med[i];seg=(L[i]-L[i-1]) or 1;f=(d-L[i-1])/seg;f=max(0,min(1,f))
    P=(a[0]+(b[0]-a[0])*f,a[1]+(b[1]-a[1])*f)
    l=math.hypot(b[0]-a[0],b[1]-a[1]) or 1
    return P,(-(b[1]-a[1])/l,(b[0]-a[0])/l)
buckets=[dict() for _ in range(NB)];n=0;tot=0
for f in glob.glob(os.path.join(src,'*.json')):
    ch=os.path.basename(f)[:-5]
    if len(ch)!=1: continue
    d=json.load(open(f,encoding='utf-8'))
    meds=d.get('medians')
    if not meds: continue
    res=[]
    for k,st in enumerate(meds):
        pts=[]
        for x,y in st:
            pts.append(max(0,min(255,round(x/4))));pts.append(max(0,min(255,round((900-y)/4))))
        ws=[]
        try:
            poly=flatten(d['strokes'][k])
            for t in T:
                P,nn=sample(st,t)
                ws.append(max(1,min(255,round(width_at(poly,P,nn)/4*2))))   # half-units of the 256 grid
        except Exception as e:
            ws=[]
        if len(ws)==len(T):
            m=sorted(ws)[len(ws)//2]
            ws=[min(w,round(m*1.6)) for w in ws]   # a ray that runs along a turn reads far too wide
        res.append([pts,ws] if len(ws)==len(T) else pts)
    buckets[ord(ch)%NB][ch]=res;n+=1
os.makedirs(out,exist_ok=True)
for i,b in enumerate(buckets):
    t=json.dumps(b,ensure_ascii=False,separators=(',',':'));tot+=len(t.encode())
    open(os.path.join(out,f'd{i:02d}.json'),'w',encoding='utf-8').write(t)
print(n,tot)
