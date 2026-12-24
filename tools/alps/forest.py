# Trees where the laser found them, beside the approach; the woods on the slopes: slopes.py.
from dem import *
import gzip
# ---- the gardens, avenues and river banks beside the approach, tree by tree: the survey at 2 m, without what stands on
# or against a house, where the photograph is green -> gardens.bin.gz (x, z, height, width of the crown, light, green)
import duckdb,shapely
from scipy.ndimage import maximum_filter,gaussian_filter
from PIL import ImageDraw
from buildings import mosaic2
x0,x1,z0,z1,px=-2500,9600,-1700,1700,2.0; X,Z=np.meshgrid(np.arange(x0,x1,px)+px/2,np.arange(z0,z1,px)+px/2); H,W=X.shape; h=np.nan_to_num(sample(mosaic2(8),X,Z)-sample(mosaic2(7),X,Z))
b=Image.new('L',(W,H),0); draw=ImageDraw.Draw(b)
for (g,) in duckdb.connect().execute(f"SELECT g FROM '{D}ov_buildings.parquet'").fetchall():
    p=shapely.transform(shapely.from_wkb(bytes(g)),lambda a:np.stack(game(a[:,0],a[:,1]),1)); u=p.bounds
    if u[2]<x0 or u[0]>x1 or u[3]<z0 or u[1]>z1: continue
    for q in (p.geoms if p.geom_type=='MultiPolygon' else [p]): draw.polygon([((a-x0)/px,(c-z0)/px) for a,c in q.buffer(1.6).exterior.coords],fill=1)
house=np.asarray(b)>0; h=np.where(house,0,h); s=gaussian_filter(h,.6); small=(maximum_filter(s,3)==s)&(h>2.4)&(h<8.5); big=(maximum_filter(s,5)==s)&(h>=8.5)&(h<42); from slopes import forests,spot
wood=spot(forests(),X,Z)&(np.abs(Z)>1000)       # (the woods beyond a kilometre are planted by slopes.py)
import json
rail=shapely.union_all([shapely.LineString(t['points']).buffer(5.5) for t in json.load(open(OUT+'rails.json'))['trains']]) if os.path.exists(OUT+'rails.json') else shapely.Polygon(); wood|=shapely.contains_xy(rail,X.ravel(),Z.ravel()).reshape(X.shape)        # (nor on the tracks)
ok=(small|big)&~wood&~((X>-1850)&(X<1950)&(Z>-420)&(Z<760))&~((np.abs(Z)<95)&(h>np.maximum(0,(np.abs(X)-1600)*.02)))       # (none into the way of the approach)
j,i=np.nonzero(ok); x,z,t=X[j,i],Z[j,i],h[j,i]
# how wide the crown is: the ring round the top where the height has fallen to half
wide=np.full(len(t),2.0)
for r in (1,2,3,4):
    a=np.arange(8)*np.pi/4; ring=np.stack([h[np.clip(j+np.round(np.sin(q)*r).astype(int),0,H-1),np.clip(i+np.round(np.cos(q)*r).astype(int),0,W-1)] for q in a]); wide=np.where((ring>t*.5).mean(0)>.6,2*r*px,wide)
def photo(n,cx,cz,w,d):
    a=np.asarray(Image.open(f'{D}{n}.png').convert('RGB')); m,k=a.shape[:2]; q=((x-cx)/w+.5)*k; p=((z-cz)/d+.5)*m; ok=(q>=3)&(p>=3)&(q<k-3)&(p<m-3); q=np.clip(q,3,k-4).astype(int); p=np.clip(p,3,m-4).astype(int); return ok,np.mean([a[p+u,q+v].astype(float) for u in (-2,0,2) for v in (-2,0,2)],0)
col=np.zeros((len(x),3)); have=np.zeros(len(x),bool)
for n,c in (('strip-1',(2500,0,3000,1500)),('strip-2',(5500,0,3000,1500)),('airport',(0,0,8000,8000)),('final',(6000,0,8000,8000)),('approach',(6000,0,24000,24000))):
    ok,a=photo(n,*c); take=ok&~have; col[take]=a[take]; have|=ok
# (green in the photograph: wagons, masts and cranes are not)
green=(col[:,1]>col[:,0]+np.where(t<9,5,1))&(col[:,1]>col[:,2]+np.where(t<9,3,-1))&(col.sum(1)<540); keep=green&(t>2.4); x,z,t,wide,col=x[keep],z[keep],t[keep],wide[keep],col[keep]
# in the woods on the slopes, no closer than their crowns
order=np.lexsort((-t,)); from scipy.spatial import cKDTree; tree=cKDTree(np.stack([x,z],1)); gone=np.zeros(len(x),bool)
for k in order:
    if not gone[k]:
        for q in tree.query_ball_point([x[k],z[k]],max(2.2,min(5.5,t[k]*.24))):
            if q!=k: gone[q]=True
x,z,t,wide,col=(a[~gone] for a in (x,z,t,wide,col)); w=np.maximum(0,np.abs(z)-250)/1450+np.maximum(0,x-6500)/5000+np.maximum(0,1500-x)/4000; o=np.argsort(w+np.random.default_rng(3).uniform(0,.35,len(x)))[:42000]
q=np.stack([x*2,z*2,t*8,wide*8,col[:,:3].sum(1)/3,(col[:,1]-(col[:,0]+col[:,2])/2)*4],1)[o]; open(OUT+'gardens.bin.gz','wb').write(gzip.compress(np.round(q).astype('<i2').T.tobytes(),9))
print(len(x),'->',len(q),'garden trees; heights',np.percentile(t,[5,50,95]).round(1),'crowns',np.percentile(wide,[5,50,95]),os.path.getsize(OUT+'gardens.bin.gz'))
