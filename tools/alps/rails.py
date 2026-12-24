# What runs in the valley: the railways, the trams, the funicular and the cable cars, from OpenStreetMap by way of Overture
# -> rails.json: routes a train can run without turning back at a switch, sidings with wagons on them, ropes with their pylons.
from dem import *
import duckdb,shapely,json,heapq,collections
c=duckdb.connect(); geo=lambda g: shapely.transform(shapely.from_wkb(bytes(g)),lambda a:np.stack(game(a[:,0],a[:,1]),1)); BOX=shapely.box(-9000,-6000,17800,6000); FIELD=shapely.box(-1720,-330,1800,680)
R=[(k,n or '',json.loads(l) if l and l!='null' else [],geo(g)) for k,n,l,g in c.execute(f"SELECT class,name,levels,g FROM '{D}ov_segments.parquet' WHERE subtype='rail'").fetchall()]
def open_(l,p):
    """Without what lies in a tunnel."""
    out=p
    for r in l:
        if r.get('value') is not None and r['value']<0:
            b=r.get('between') or [0,1]; q=shapely.ops.substring(p,b[0],b[1],normalized=True)
            if q.length>45: out=out.difference(q.buffer(.4))
    return out
import shapely.ops
def net(kinds,drop=(),cut=False):
    L=[(open_(l,p) if cut else p).intersection(BOX) for k,n,l,p in R if k in kinds and p.intersects(BOX) and not any(d in n for d in drop)]; u=shapely.union_all([q for q in L if not q.is_empty]); u=shapely.set_precision(u,.05); E=[q for q in getattr(u,'geoms',[u]) if q.geom_type=='LineString' and q.length>.2]
    G=collections.defaultdict(list)
    for i,q in enumerate(E):
        a=np.array(q.coords); G[tuple(a[0].round(1))].append((i,0)); G[tuple(a[-1].round(1))].append((i,1))
    return E,G
way_=lambda v:v/max(1e-9,np.hypot(*v))
def run(E,G,start,goal,avoid=None,bend=.72):
    """The shortest way over the net from near one place to near another; at each node on, not back."""
    S=[]; near=lambda p:min(G,key=lambda n:math.hypot(n[0]-p[0],n[1]-p[1])); s,g=near(start),near(goal); H=[]; seen={}; k=0
    for i,e in G[s]: H.append((E[i].length,k,(i,e),None)); k+=1
    heapq.heapify(H)
    while H:
        d,_,st,back=heapq.heappop(H)
        if st in seen: continue
        seen[st]=back; i,e=st; a=np.array(E[i].coords); a=a if e==0 else a[::-1]; end=tuple(a[-1].round(1))
        if end==g:
            path=[]
            while st is not None: path.append(st); st=seen[st]
            pts=[]
            for i,e in path[::-1]: b=np.array(E[i].coords); b=b if e==0 else b[::-1]; pts+=list(b if not pts else b[1:])
            return shapely.LineString(pts),set(i for i,_ in path)
        out=way_(a[-1]-(a[-2] if len(a)>1 else a[0]))
        for j,f in G[end]:
            if j==i: continue
            b=np.array(E[j].coords); b=b if f==0 else b[::-1]; into=way_(b[1]-b[0])
            if float(out@into)>bend: heapq.heappush(H,(d+E[j].length*(3 if avoid and j in avoid else 1),k,(j,f),(i,e))); k+=1
    return None,None
G5=None
def ground(x,z): return sample(G5,np.atleast_1d(np.asarray(x,float)),np.atleast_1d(np.asarray(z,float)))-577.7
def spans(line,kinds,test,least,off=2.):
    """Where on a route its pieces have a level that passes the test: [[from, to], ...] (m along it), at least so long."""
    out=[]
    for k,n,l,p in R:
        if k not in kinds or not p.intersects(line.buffer(off)): continue
        for r in l:
            if r.get('value') is None or not test(r['value']): continue
            b=r.get('between') or [0,1]; q=shapely.ops.substring(p,b[0],b[1],normalized=True); w=q.intersection(line.buffer(off))
            if w.length<q.length*.6 or w.is_empty: continue
            a=[line.project(shapely.Point(v)) for v in shapely.get_coordinates(q)]; out.append([min(a),max(a)])
    out.sort(); m=[]
    for a,b in out:
        if m and a<m[-1][1]+25: m[-1][1]=max(m[-1][1],b)
        else: m.append([a,b])
    return [[round(a),round(b)] for a,b in m if b-a>=least]
def rounded(line):
    """Its points, few where it is straight."""
    return [[round(float(a),1),round(float(b),1)] for a,b in line.simplify(.6).coords]
if __name__=='__main__':
    G5=mosaic(1); E,G=net(('standard_gauge',),('Umfahrung','Neue Unterinntalbahn','Brennerbasistunnel')); X=[n for n in G if len(G[n])==1]; used=set()
    def best(f,g):
        o=None
        for a in [n for n in X if f(n)]:
            for b in [n for n in X if g(n)]:
                l,u=run(E,G,a,b)
                if l is not None and (o is None or l.length<o[0].length): o=(l,u)
        return o
    def past(line):
        """Round the corner of our airport, which is longer than the real one: z at least 716 there, eased in over a kilometre."""
        q=shapely.get_coordinates(shapely.segmentize(line,40)); x,z=q.T; s=lambda t:np.clip(t,0,1)**2*(3-2*np.clip(t,0,1)); on=s((x+3000)/1200)*s((900-x)/700); z2=np.where((x>-3000)&(x<900),z+np.maximum(0,(716-z))*on,z); return shapely.LineString(np.stack([x,z2],1))
    trains=[]
    for name,f,g in (('Arlberg-Unterinntal',lambda n:n[0]<-8990 and n[1]>-3000,lambda n:n[0]>17790),('Brenner-Unterinntal',lambda n:n[1]>5990 and n[0]<4000,lambda n:n[0]>17790)):
        l,u=best(f,g); used|=u; l=past(l); k=('standard_gauge',); t=dict(name=name,points=rounded(l),tunnels=spans(l,k,lambda v:v<0,60),raised=spans(l,k,lambda v:v>0,150),station=round(l.project(shapely.Point(4000,450)))); 
        if not trains:        # (our bend goes through the shoulder of a hill)
            v=shapely.get_coordinates(shapely.line_interpolate_point(l,np.arange(0,l.length,10))); h=np.nonzero((v[:,0]>-2500)&(v[:,0]<-1700)&(ground(v[:,0],v[:,1])>13))[0]*10; t['tunnels']=sorted(t['tunnels']+[[int(h.min()),int(h.max())]])
        trains.append(t); print(name,round(l.length),'m',len(t['points']),'points, tunnels',t['tunnels'],'raised',t['raised'],'station at',t['station'])
    # the wagons that stand in the yards: rows on sidings no train of ours runs on
    rng=np.random.default_rng(12); busy=shapely.union_all([shapely.LineString(t['points']) for t in trains]).buffer(6.5); m=shapely.ops.linemerge([E[i] for i in range(len(E)) if i not in used]); rows=[]
    for q in sorted(getattr(m,'geoms',[m]),key=lambda q:-q.length):
        if not (150<q.length<1500) or q.intersects(FIELD) or q.intersection(busy).length>30 or not (-6000<q.centroid.x<16000): continue
        a=np.array(q.coords); 
        if any(q.distance(r[2])<4 for r in rows): continue
        n=int(min(q.length-60,rng.uniform(90,420))//17)
        if n<4 or len(rows)>=30: continue
        rows.append((n,round(float(rng.uniform(25,max(26,q.length-n*17-25)))),q))
    print('sidings',len(rows),'wagons',sum(r[0] for r in rows),[tuple(int(v) for v in r[2].centroid.coords[0]) for r in rows][:12])
    # the trams: out and back, ending before our airport
    T,TG=net(('tram','light_rail')); trams=[]
    for name,a,b in (('2',(8484,-554),(-137,-935)),('3',(5681,1137),(1629,-185)),('6',(3417,1418),(4267,3680)),('STB',(1230,6000),(3370,1458))):
        l,u=run(T,TG,a,b,bend=.5)
        if name=='6': l,u=max(((q,v) for q,v in (run(T,TG,a,(x,z),bend=.5) for x,z in ((4267,3680),(5900,4700),(6200,4300))) if q is not None),key=lambda r:r[0].length)
        l=shapely.ops.substring(l,0,min([l.length]+[l.project(shapely.Point(v)) for v in l.coords if v[0]<1850 and name in '23'])) if name in '23' else l
        # where a line comes on to the tracks of one before it, it turns back: no two lines on one track
        taken=[shapely.LineString(t['points']).buffer(9) for t in trams]
        for q in taken:
            r=l.difference(q); r=max(getattr(r,'geoms',[r]),key=lambda v:v.length); l=shapely.ops.substring(r,20,r.length-20) if r.length<l.length-1 else l
        trams.append(dict(name=name,points=rounded(l),tunnels=spans(l,('tram','light_rail'),lambda v:v<0,40))); print('tram',name,round(l.length),'m, tunnels',trams[-1]['tunnels'],trams[-1]['points'][0],trams[-1]['points'][-1])
    # the ropes: their pylons, high enough that the cabins clear the ground
    names={'Seegrubenbahn':('car',26),'Hafelekarbahn':('car',18),'Patscherkofelbahn':('gondola',13),'Muttereralmbahn':('gondola',13),'Nockspitzbahn':('gondola',13),'Glungezerbahn I':('gondola',13)}; ropes=[]
    for k,n,g in c.execute(f"SELECT class,name,g FROM '{D}ov_aerialways.parquet'").fetchall():
        if n not in names or k not in ('cable_car','gondola'): continue
        p=geo(g); a=np.array(p.coords); a=a if ground(*a[0])[0]<ground(*a[-1])[0] else a[::-1]; kind,h=names[n]; H=np.array([7.]+[h]*(len(a)-2)+[7.])
        for _ in range(60):
            low=1e9
            for i in range(len(a)-1):
                t=np.linspace(0,1,40)[1:-1]; q=a[i]+(a[i+1]-a[i])*t[:,None]; y=ground(q[:,0],q[:,1]); e=ground(a[[i,i+1],0],a[[i,i+1],1])+H[[i,i+1]]; L=np.hypot(*(a[i+1]-a[i])); rope=e[0]+(e[1]-e[0])*t-4*.02*L*t*(1-t); d=np.minimum(np.hypot(*(q-a[0]).T),np.hypot(*(q-a[-1]).T)); clear=np.where(d>70,rope-y,99).min(); low=min(low,clear)
                if clear<9: H[i]+=0 if i==0 else 1; H[i+1]+=0 if i+1==len(a)-1 else 1
            if low>=9: break
        y=ground(a[:,0],a[:,1])+H; ropes.append(dict(name=n,kind=kind,at=[[round(float(u),1),round(float(v),1),round(float(w),1),round(float(o),1)] for u,v,w,o in zip(a[:,0],y,a[:,1],H)])); print(n,kind,round(p.length),'m, pylons',len(a)-2,'to',H.max(),'m; least clearance',round(float(low),1))
    f=shapely.ops.linemerge([geo(g) for n,g in c.execute(f"SELECT name,g FROM '{D}ov_segments.parquet' WHERE class='funicular' AND name='Hungerburgbahn'").fetchall()]); f=max(getattr(f,'geoms',[f]),key=lambda q:q.length); fun=dict(name='Hungerburgbahn',points=rounded(f),tunnels=spans(f,('funicular',),lambda v:v<0,30)); print('funicular',round(f.length),fun['tunnels'],fun['points'][0],fun['points'][-1])
    json.dump(dict(trains=trains,trams=trams,funicular=fun,ropes=ropes,sidings=[dict(n=n,start=s,points=rounded(q)) for n,s,q in rows]),open(OUT+'rails.json','w'),separators=(',',':'),ensure_ascii=False); print(os.path.getsize(OUT+'rails.json'),'B')
