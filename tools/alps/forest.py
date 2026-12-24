# Trees where the laser found them: a tall point in each cell, thinner the farther it is from where we fly.
from dem import *
import gzip
if 'gardens' not in sys.argv:
    G,S=mosaic(1),mosaic(2); im=np.asarray(Image.open(D+'cover.png')); rng=np.random.default_rng(7); px=5.0; X,Z=np.meshgrid(np.arange(-8500,17500,px),np.arange(-5200,5200,px)); h=sample(S,X,Z)-sample(G,X,Z); h=np.nan_to_num(h)
    ci=np.clip(((X-6000)/24000+.5)*4096,0,4095).astype(int); cj=np.clip((Z/24000+.5)*4096,0,4095).astype(int); town=im[cj,ci,2]>0; ph={n:(np.asarray(Image.open(f'{D}{n}.png').convert('RGB')),c) for n,c in (('airport',(0,0,8000)),('final',(6000,0,8000)),('approach',(6000,0,24000)))}
    T=[]
    for cell,near,far in ((3,0,2600),(5,2600,3600),(8,3600,5200)):          # cells of 15, 25 and 40 m; the gardens' own (below) are left to them
        n0,n1=h.shape[0]//cell*cell,h.shape[1]//cell*cell; b=h[:n0,:n1].reshape(n0//cell,cell,n1//cell,cell).transpose(0,2,1,3).reshape(n0//cell,n1//cell,-1); k=b.argmax(2); H=b.max(2); j,i=np.meshgrid(np.arange(b.shape[0]),np.arange(b.shape[1]),indexing='ij'); zz=j*cell+k//cell; xx=i*cell+k%cell; x,z=X[0][xx],Z[:,0][zz]; d=np.abs(z); ok=(H>7)&(H<48)&(d>=near)&(d<far)&~((x>-2500)&(x<9600)&(d<1700))&~((x>-1850)&(x<1950)&(z>-420)&(z<760))&~((d<90)&(np.abs(x)<2600)); 
        # not a house: a wood's point, or a tree among houses that the photograph shows green
        a,c=ph['approach']; col=a[np.clip((z/24000+.5)*4096,0,4095).astype(int),np.clip(((x-6000)/24000+.5)*4096,0,4095).astype(int)].astype(int); green=(col[...,1]>col[...,0]+2)&(col[...,1]>col[...,2]-4); ok&=np.where(town[zz,xx],green&(H<22),True)
        T+=[(x_,z_,h_,d_,c_) for x_,z_,h_,d_,c_ in zip(x[ok]+rng.uniform(-2,2,ok.sum()),z[ok]+rng.uniform(-2,2,ok.sum()),H[ok],d[ok],col[ok].sum(1))]
    T=np.array(T); print('candidates',len(T)); 
    # first what stands beside the approach and the airport: the order they are planted in, so that a phone takes the first of them
    w=np.maximum(0,np.abs(T[:,1])-1700)/1500+np.maximum(0,T[:,0]-7000)/6000+np.maximum(0,-2500-T[:,0])/3500; T=T[np.argsort(w+rng.uniform(0,.9,len(T)))][:46000]; q=np.round(np.stack([T[:,0]*2,T[:,1]*2,T[:,2]*4,T[:,4]/3],1)).astype('<i2'); open(OUT+'trees.bin.gz','wb').write(gzip.compress(q.T.tobytes(),9)); print(len(q),'trees, heights',np.percentile(T[:,2],[5,50,95]).round(1),os.path.getsize(OUT+'trees.bin.gz'),'first 14000 within',np.abs(T[:14000,1]).mean().round())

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
house=np.asarray(b)>0; h=np.where(house,0,h); s=gaussian_filter(h,.6); small=(maximum_filter(s,3)==s)&(h>2.4)&(h<8.5); big=(maximum_filter(s,5)==s)&(h>=8.5)&(h<42); ok=(small|big)&~((X>-1850)&(X<1950)&(Z>-420)&(Z<760))&~((np.abs(Z)<95)&(h>np.maximum(0,(np.abs(X)-1600)*.02)))       # (none into the way of the approach)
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
