# The valley's houses: outlines from Overture (OpenStreetMap), heights and roofs from the laser scan, roof colours from the photograph.
from dem import *
import duckdb,shapely,struct,gzip,glob,collections
from heights import DATUM,NEAR
def mosaic2(cov):
    F=[tuple(f.split('/')[-1][:-4].split('_')) for f in glob.glob(f'{D}wcs/{cov}_2m_*.tif')]; A=[int(f[2]) for f in F];B=[int(f[3]) for f in F]; a0,b0,b1=min(A),min(B),max(B); m=np.full(((b1-b0+1)*1000,(max(A)-a0+1)*1000),np.nan,np.float32)
    for f,a,b in zip(F,A,B):
        t=tifffile.imread(f"{D}wcs/{'_'.join(f)}.tif").astype(np.float32); t=t[...,0] if t.ndim==3 else t; t[(t<200)|(t>4500)]=np.nan; m[(b1-b)*1000:(b1-b+1)*1000,(a-a0)*1000:(a-a0+1)*1000]=t
    return m,a0*2000,(b1+1)*2000,2.0
# what a building is, by its class in OpenStreetMap (0: not said)
KIND={k:n for n,ks in {1:'detached house semidetached_house farm cabin bungalow terrace static_caravan',2:'apartments residential dormitory',3:'retail office commercial hotel hospital train_station parking supermarket government',4:'industrial warehouse hangar factory manufacture transportation',5:'church cathedral chapel monastery',6:'school university public kindergarten civic college fire_station military sports_centre stadium library museum',7:'garage garages shed service roof shelter carport allotment_house hut greenhouse farm_auxiliary barn cowshed stable kiosk'}.items() for k in ks.split()}
class Photo:
    def __init__(s,n,cx,cz,size,deep=None): s.a=np.asarray(Image.open(f'{D}{n}.png').convert('RGB')); s.c=(cx,cz,size,deep or size)
    def at(s,x,z):
        cx,cz,size,deep=s.c; m,n=s.a.shape[:2]; i=((x-cx)/size+.5)*n; j=((z-cz)/deep+.5)*m; ok=(i>=1)&(j>=1)&(i<n-1)&(j<m-1); return s.a[np.clip(j,0,m-1).astype(int),np.clip(i,0,n-1).astype(int)] if ok.all() else None
def viaduct():
    """The ground under the raised tracks (rails.py), and that of the bend round our airport, where houses stand in the way; nothing if there are no rails yet."""
    from shapely.ops import substring
    f=OUT+'rails.json'
    if not os.path.exists(f): return shapely.Polygon(),shapely.Polygon()
    import json
    R=json.load(open(f))['trains']; return shapely.union_all([substring(shapely.LineString(t['points']),a,b).buffer(6) for t in R for a,b in t['raised']]),shapely.LineString(R[0]['points']).buffer(7.5).intersection(shapely.box(-3000,-400,-1000,1000))
def pack(T,name):
    """The houses of each square kilometre, the largest first, as js/alps/city.js reads them."""
    hx,hz,hb,hh,hr,hn,hc,hp,hk,tab=[],[],[],[],[],[],[],[],[],[]
    for t in sorted(T):
        L=sorted(T[t],key=lambda b:b[0]); tab.append((t[0],t[1],len(L)))
        for _,x,z,base,real,top,roof,col,pts,kind in L:
            hx.append(round((x-t[0]*1000)*32));hz.append(round((z-t[1]*1000)*32)); hb.append(round(min(base,real)*10)); hh.append(round(top*10)); hr.append(min(255,round(roof*10))); hn.append(len(pts)); hk.append(kind); hc.append(col); hp.append(np.round((pts-[x,z])*16).astype(np.int16))
    n=len(hx); cols=np.array(hc).clip(0,255).astype(np.uint8); pp=np.concatenate(hp)
    b=struct.pack('<4sIII',b'ALP2',len(tab),n,len(pp))+np.array(tab,'<i4').tobytes()+b''.join(np.array(v,t).tobytes() for v,t in ((hx,'<u2'),(hz,'<u2'),(hb,'<i2'),(hh,'<u2'),(hr,'u1'),(hn,'u1'),(hk,'u1')))+cols.T.tobytes()+pp[:,0].astype('<i2').tobytes()+pp[:,1].astype('<i2').tobytes()
    open(OUT+name,'wb').write(gzip.compress(b,9)); print(name,n,'buildings',len(tab),'tiles',len(pp),'corners raw',len(b),'gz',os.path.getsize(OUT+name),'kinds',np.bincount(hk),'blocks with roofs',sum(1 for a,b in zip(hn,hr) if a!=4 and b))
if __name__=='__main__':
    VIADUCT,BEND=viaduct()
    c=duckdb.connect(); G5,S5=mosaic(1),mosaic(2); G2,S2m=mosaic2(7),mosaic2(8); P=[Photo('strip-1',2500,0,3000,1500),Photo('strip-2',5500,0,3000,1500),Photo('airport',0,0,8000),Photo('final',6000,0,8000),Photo('approach',6000,0,24000)]; near=np.load(D+'near.npy')
    rows=c.execute(f"SELECT g,height,class,name FROM '{D}ov_buildings.parquet'").fetchall(); polys=[]
    for g,h,k,name in rows:
        p=shapely.from_wkb(bytes(g)); p=shapely.transform(p,lambda a:np.stack(game(a[:,0],a[:,1]),1))
        if p.geom_type!='Polygon': p=max(p.geoms,key=lambda q:q.area)
        if p.area<38: continue
        x,z=p.centroid.x,p.centroid.y
        if not(-10000<x<17900 and abs(z)<6400): continue
        # (the arches under the railway: rails.js has the viaduct)
        if x<9500 and p.distance(VIADUCT)<1 and p.intersection(VIADUCT).area>.3*p.area or p.intersects(BEND): continue
        # (what landmarks.py builds: the City Tower, the ski jump and its judges' stand)
        if (math.hypot(x-3397,z+292)<5 and p.area<110) or (3480<x<3525 and 2010<z<2175) or (math.hypot(x-3492,z-1902)<30 and p.area>5000): continue
        if (-1720<x<1800 and -330<z<680) or (abs(z)<75 and -2520<x<2520): continue
        polys.append((p,h,k,name,x,z))
    print(len(rows),'->',len(polys)); from scipy.spatial import cKDTree; xz=np.array([[q[4],q[5]] for q in polys]); tree=cKDTree(xz); lone=np.array([len(t)<14 for t in tree.query_ball_point(xz,130)]); print('lone',int(lone.sum())); T=collections.defaultdict(list); st=collections.Counter(); hs=[]
    for p,h,k,name,x,z in polys:
        x0,z0,x1,z1=p.bounds; s=max(1.5,min(6,(p.area**.5)/9)); X,Z=np.meshgrid(np.arange(x0+s/2,x1,s),np.arange(z0+s/2,z1,s)); X=X.ravel();Z=Z.ravel(); m=shapely.contains_xy(p,X,Z); X,Z=(X[m],Z[m]) if m.sum()>2 else (np.array([x]*3),np.array([z]*3))
        q=sample(S2m,X,Z)-sample(G2,X,Z)
        if np.isnan(q).mean()>.3: q=sample(S5,X,Z)-sample(G5,X,Z)
        q=q[~np.isnan(q)]; src='laser' if len(q)>2 and np.percentile(q,80)>1.8 else 'guess'
        r=p.minimum_rotated_rectangle; compact=p.area/max(1,r.area); c4=np.array(r.exterior.coords)[:4]; L=[np.hypot(*(c4[(i+1)%4]-c4[i])) for i in range(4)]
        if L[0]<L[1]: c4=np.roll(c4,-1,0); L=L[1:]+L[:1]
        roof=0; slope=0; axis=c4
        if src=='guess': top=float(h or (6.5 if p.area<400 else 8))
        else:
            top=float(np.percentile(q,78)); lo,hi=np.percentile(q[q>1.5],12) if (q>1.5).sum()>3 else top,np.percentile(q,97)
            if compact>.78 and p.area<1100 and L[1]>5 and hi-lo>1.5 and len(q)==m.sum():
                # which way the ridge runs: height falls off with the distance from it
                mid=c4.mean(0); u=(c4[1]-c4[0])/L[0]; v=np.array([-u[1],u[0]]); a=(X-mid[0])*u[0]+(Z-mid[1])*u[1]; b=(X-mid[0])*v[0]+(Z-mid[1])*v[1]
                ca=np.corrcoef(np.abs(a),q)[0,1] if np.ptp(a)>1 else 0; cb=np.corrcoef(np.abs(b),q)[0,1] if np.ptp(b)>1 else 0
                w=L[1]
                if ca<cb-.12: axis=np.roll(c4,-1,0); w=L[0]
                roof=float(np.clip(hi-lo,1.2,w*.42)); top=max(2.4,float(hi-roof))
        # a hut under trees: the scan met the crowns
        if src=='laser' and not h and lone[len(hs)] and ((p.area<130 and top+roof>9.5) or (p.area<320 and top+roof>14.5) or (p.area<700 and top+roof>30)): src='guess'; roof=0; axis=c4; top=5.5 if p.area<130 else 7.5 if p.area<320 else 12
        if roof==0 and src=='guess' and compact>.8 and p.area<420 and L[1]>5: roof=min(L[1]*.3,3.5); top=max(2.6,top-roof*.6)
        if roof: pts=axis
        else:
            e=p.simplify(1.2 if p.area<600 else 1.8); pts=np.array(e.exterior.coords)[:-1]
            if len(pts)>40: pts=np.array(p.simplify(4).exterior.coords)[:-1]
            if p.exterior.is_ccw: pts=pts[::-1]
            # a block with a roof of its own, all round: how high it rises over its eaves
            # (more than a roof's height between its low and its high parts: wings of different height, and no roof to be read)
            if src=='laser' and (q>1.5).sum()>8 and p.area>90 and 2.2<hi-lo<9.5 and len(pts)<=24: slope=float(np.clip(hi-lo,2,min(8,hi*.45)))
            # (in the middle of the town such a one has tiled roofs all the same)
            elif src=='laser' and hi-lo>=9.5 and p.area>90 and len(pts)<=40 and math.hypot(x-3500,z-100)<1500 and KIND.get(k,0) not in (3,4): slope=4.5; hi=float(np.percentile(q[q>1.5],55))+2.5
        if roof:
            a2=sum(pts[i][0]*pts[(i+1)%4][1]-pts[(i+1)%4][0]*pts[i][1] for i in range(4))
            if a2>0: pts=pts[[1,0,3,2]]                      # one way round, the first edge along the ridge
        col=None
        for ph in P:
            t=ph.at(X,Z)
            if t is not None: col=np.median(t,0); break
        col=np.array([150,120,105]) if col is None else col
        gx=np.clip((pts[:,0]+12000)/50,0,719.99); gz=np.clip((pts[:,1]+12000)/50,0,479.99); base=float(near[gz.astype(int),gx.astype(int)].min()); base=min(base,float(near[np.minimum(480,gz.astype(int)+1),np.minimum(720,gx.astype(int)+1)].min()))
        real=sample(G5,np.array([x]),np.array([z]))[0]-DATUM; st[src]+=1; st['pitched' if roof else 'flat']+=1; hs.append(top+roof)
        T[(int(x//1000),int(z//1000))].append((-(p.area**.5)*(top+roof),x,z,base,real,(max(2.4,hi-slope) if slope else top),roof or slope,col,pts,KIND.get(k,0)))
    pack(T,'buildings.bin.gz'); print(dict(st),'height 5/50/95/max',np.percentile(hs,[5,50,95,100]).round(1))
