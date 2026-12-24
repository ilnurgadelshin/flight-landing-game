# The valley where the long approach begins (x 18 to 45 km): its towns, woods, roads and churches, as they are seen from a
# thousand metres up. No survey here: heights by a house's kind and size, roofs along its long side, colours from the photograph.
from buildings import *
from heights import VALLEY,FAR
import json
from shapely.prepared import prep
from shapely.ops import linemerge
c=duckdb.connect(); rng=np.random.default_rng(11)
def geo(g): return shapely.transform(shapely.from_wkb(bytes(g)),lambda a:np.stack(game(a[:,0],a[:,1]),1))
# the ways flown there (js/alps/route.js), and how far to the side one looks
way=shapely.LineString([(43500,-12900),(41000,-11820),(34500,-9060),(27200,-2600),(24100,0),(17900,0)]); round_=shapely.LineString([(17900,-2900),(27200,-6000),(27200,-1500)]); near=way.buffer(3600).union(round_.buffer(2600)); P=prep(near); box=shapely.box(17900,-20000,45000,6400)
photo=[Photo('approach',6000,0,24000),Photo('valley',29500,-4500,24000),Photo('region',16000,0,80000)]
raw=np.frombuffer(gzip.decompress(open(OUT+'heights.bin.gz','rb').read()),'<i2'); g0=dict(x=-12000,z=-12000,step=50,nx=721,nz=481)
def grid_of(g,at):
    d=raw[at:at+g['nx']*g['nz']].reshape(g['nz'],g['nx']).astype(np.int64).copy(); d[:,0]=np.cumsum(d[:,0]); return np.cumsum(d,axis=1)/10
A=grid_of(g0,0); V=grid_of(VALLEY,A.size); F=grid_of(FAR,A.size+V.size)
def ground(x,z):
    for g,h in ((g0,A),(VALLEY,V),(FAR,F)):
        u=(x-g['x'])/g['step']; v=(z-g['z'])/g['step']
        if 0<=u<g['nx']-1 and 0<=v<g['nz']-1: i,j=int(u),int(v); a,b=u-i,v-j; return float((h[j,i]*(1-a)+h[j,i+1]*a)*(1-b)+(h[j+1,i]*(1-a)+h[j+1,i+1]*a)*b)
    return 0.
T=collections.defaultdict(list); n=0; churches=[]
for g,k,fl,h,name in c.execute(f"SELECT g,class,num_floors,height,name FROM '{D}ov_far_buildings.parquet'").fetchall():
    p=geo(g); p=max(p.geoms,key=lambda q:q.area) if p.geom_type!='Polygon' else p; x,z=p.centroid.x,p.centroid.y
    if x<=17900 or p.area<62 or not P.contains(p.centroid): continue
    kind=KIND.get(k,0); r=p.minimum_rotated_rectangle; c4=np.array(r.exterior.coords)[:4]; L=[np.hypot(*(c4[(i+1)%4]-c4[i])) for i in range(4)]
    if L[0]<L[1]: c4=np.roll(c4,-1,0); L=L[1:]+L[:1]
    if kind==7 and p.area<140: continue
    tall=float(h) if h else fl*2.9+.6 if fl else {2:10.5,3:9,4:8,5:11,6:10,7:4}.get(kind,5.6 if p.area<260 else 7.5); compact=p.area/max(1,r.area); roof=0; pts=None
    if compact>.74 and p.area<1000 and L[1]>5 and kind!=4: roof=float(np.clip(L[1]*.27,1.5,4.6)); pts=c4; a2=sum(pts[i][0]*pts[(i+1)%4][1]-pts[(i+1)%4][0]*pts[i][1] for i in range(4)); pts=pts[[1,0,3,2]] if a2>0 else pts
    else:
        e=p.simplify(2); pts=np.array(e.exterior.coords)[:-1]; pts=np.array(p.simplify(5).exterior.coords)[:-1] if len(pts)>24 else pts
        if len(pts)<3: continue
        if p.exterior.is_ccw: pts=pts[::-1]
        if p.area<2500 and kind not in (4,7) and len(pts)<=16: roof=3.6
    q=np.array([[x,z]]); col=next((t for t in (ph.at(q[:,0]+np.array([-2,0,2]),q[:,1]+np.array([0,0,0])) for ph in photo) if t is not None),None); col=np.median(col,0) if col is not None else np.array([150,120,105]); y=ground(x,z)
    T[(int(x//1000),int(z//1000))].append((-(p.area**.5)*(tall+roof),x,z,y,y,tall,roof,col,pts,kind)); n+=1
    if kind==5 and p.area>170: churches.append((x,z,p.area,name or '',math.atan2(-(c4[1]-c4[0])[1],(c4[1]-c4[0])[0]),c4,L))
pack(T,'far-buildings.bin.gz')
# a tower at one end of each church, as high as they are in the valley
towers=[]
for x,z,area,name,turn,c4,L in sorted(churches,key=lambda q:-q[2]):
    if any(math.hypot(x-t[0],z-t[1])<140 for t in towers): continue     # (one tower for a church and the chapels about it)
    u=(c4[1]-c4[0])/L[0]; s=1 if (abs(math.sin(x*12.9898+z*78.233))*43758.5453)%1<.5 else -1; h=27+area**.5*.55; w=float(np.clip(area**.5*.24,4,6.6)); tx,tz=np.array([x,z])+u*s*(L[0]/2-w*.55); towers.append([round(float(tx),1),round(float(tz),1),round(ground(tx,tz),1),round(h,1),round(w,1),round(turn,3),0 if (abs(math.sin(x*7.1+z*3.3))*9137.7)%1<.62 else 1,name])
# the trees that are seen as trees from up there: along the edges of the woods, on the river's banks, between the houses, and some
# in the woods themselves; each only where the photograph is dark and green. In the order of how near the way they stand.
wood=[q for q in (geo(g) for (g,) in c.execute(f"SELECT g FROM '{D}ov_cover.parquet' WHERE subtype='forest'").fetchall()) if q.intersects(near)]; W=shapely.union_all([q.buffer(0).intersection(near.buffer(200)) for q in wood]); print('wood',round(W.area/1e6),'km2')
R=shapely.union_all([q.buffer(0) for q in (geo(g) for (g,) in c.execute(f"SELECT g FROM '{D}ov_water.parquet' WHERE subtype='river'").fetchall()) if 'Polygon' in q.geom_type and q.intersects(near)]); H=shapely.STRtree([shapely.Polygon(b[8]) for L in T.values() for b in L])
def along(line,apart,side,n):
    """Points on a line, about so far apart, moved to and fro by `side`, at most n of them, those near the way first."""
    out=[]
    for l in getattr(line,'geoms',[line]):
        m=int(l.length/apart)
        if m: p=shapely.get_coordinates(shapely.line_interpolate_point(l,rng.uniform(0,l.length,m))); out.append(p+rng.normal(0,side,p.shape))
    p=np.concatenate(out); d=shapely.distance(shapely.points(p),path); return p[np.argsort(d+rng.uniform(0,900,len(p)))][:n]
def seen(p,most,green):
    """Those where the photograph is as dark and as green as leaves."""
    ph=photo[1]; cx,cz,size,_=ph.c; m=ph.a.shape[0]; i=np.clip(((p[:,0]-cx)/size+.5)*m,1,m-2).astype(int); j=np.clip(((p[:,1]-cz)/size+.5)*m,1,m-2).astype(int); col=ph.a[j,i].astype(int); ok=(col.sum(1)<most)&(col[:,1]>=col[:,0]+green)&(col[:,1]>=col[:,2]); return p[ok],col[ok]
path=way.union(round_); some=[]
box_=lambda n:np.stack([rng.uniform(17900,43600,n),rng.uniform(-16000,5500,n)],1)
some.append((*seen(along(W.buffer(-9).boundary,11,4,60000),330,-4),1)); some.append((*seen(along(R.buffer(11).boundary,9,4,30000),350,-2),2))
p=box_(900000); p=p[shapely.contains_xy(near,p[:,0],p[:,1])]; a,b=H.query(shapely.points(p),predicate='dwithin',distance=60); by=np.zeros(len(p),bool); by[a]=True; a,b=H.query(shapely.points(p),predicate='dwithin',distance=5); by[a]=False; some.append((*seen(p[by],310,3),3))
p=box_(200000); some.append((*seen(p[shapely.contains_xy(W,p[:,0],p[:,1])],300,-4),0))
xy=[];col=[];h=[]; share={1:14000,2:4500,3:11000,0:4500}
for p,q,k in some:
    ok=~shapely.contains_xy(R,p[:,0],p[:,1])&(p[:,0]>17900); p,q=p[ok],q[ok];          # (west of there the near valley has its own: forest.py)
    d=shapely.distance(shapely.points(p),path); o=np.argsort(d+rng.uniform(0,1500,len(p)))[:share[k]]; print({0:'in the woods',1:'edges',2:'banks',3:'gardens'}[k],len(p),'->',len(o)); xy.append(p[o]); col.append(q[o]); h.append(rng.uniform(*{0:(18,30),1:(14,27),2:(9,20),3:(7,16)}[k],len(o)))
xy,col,h=np.concatenate(xy),np.concatenate(col),np.concatenate(h); k=np.argsort(shapely.distance(shapely.points(xy),path)+rng.uniform(0,3000,len(xy))); xy,col,h=xy[k],col[k],h[k]
open(OUT+'far-trees.bin.gz','wb').write(gzip.compress(np.round(np.stack([xy[:,0]/2,xy[:,1]/2,h*4,col.sum(1)/3],1)).astype('<i2').T.tobytes(),9)); print(len(xy),'trees',os.path.getsize(OUT+'far-trees.bin.gz'))
# the roads: their lamps, and cars on the longest
K=collections.defaultdict(list)
for g,s,k,name,f in c.execute(f"SELECT g,subtype,class,name,flags FROM '{D}ov_far_segments.parquet'").fetchall():
    if s!='road': continue
    p=geo(g).intersection(near).intersection(box)
    for q in getattr(p,'geoms',[p]):
        if q.geom_type=='LineString' and q.length>20: K[k].append(q)
kinds=['motorway','trunk','primary','secondary','tertiary','residential','unclassified']; streets=[[i]+[int(round(v)) for xy_ in q.simplify(6).coords for v in xy_] for i,k in enumerate(kinds) if k!='unclassified' for q in K.get(k,[])]; ways=[]
for k in ('motorway','primary','secondary'):
    m_=linemerge(K.get(k,[])); ways+=[(k,q) for q in sorted(getattr(m_,'geoms',[m_]),key=lambda q:-q.length)[:6] if q.length>2500]
json.dump({'towers':towers,'streets':streets,'ways':[{'kind':k,'width':11 if k=='motorway' else 8,'points':[[round(a,1),round(b,1)] for a,b in q.simplify(2).coords]} for k,q in ways]},open(OUT+'far.json','w'),separators=(',',':'),ensure_ascii=False); print(n,'houses',len(towers),'towers',len(streets),'streets',[(k,round(q.length)) for k,q in ways],os.path.getsize(OUT+'far.json'))
