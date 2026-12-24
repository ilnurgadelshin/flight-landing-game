# The mountainsides: the woods tree by tree, one for each 14 m of them, and the lie of the land in 12 m steps for its light.
# -> woods.bin.gz (a byte for each cell, js/alps/woods.js), relief.webp (two pictures one above the other: the fall to the east, to the south)
from dem import *
import gzip,duckdb,shapely
from scipy import ndimage as nd
from PIL import ImageDraw
CELL=14; WOODS=dict(x=-6000,z=-6500,nx=1715,nz=929); PX=24000/4096
def picture(n): return np.asarray(Image.open(f'{D}{n}.png').convert('RGB'))
def spot(a,x,z,cx=6000,cz=0,size=24000): return a[np.clip(((z-cz)/size+.5)*a.shape[0],0,a.shape[0]-1).astype(int),np.clip(((x-cx)/size+.5)*a.shape[1],0,a.shape[1]-1).astype(int)]
def forests():
    """Where the wood is a wood and not a row or a garden: at least 50 m across and a hectare."""
    w=picture('cover')[...,1]>127; r=int(22/PX); disc=np.hypot(*np.mgrid[-r:r+1,-r:r+1])<=r; m=nd.binary_opening(w,disc); lab,_=nd.label(m); m&=np.bincount(lab.ravel())[lab]>290; return m
if __name__=='__main__':
    G,S=mosaic(1),mosaic(2)
    if 'relief' not in sys.argv:
        W=WOODS; o=np.array([-4.6,0,4.6]); cx=W['x']+(np.arange(W['nx'])+.5)*CELL; cz=W['z']+(np.arange(W['nz'])+.5)*CELL; X,Z=np.meshgrid((cx[:,None]+o).ravel(),(cz[:,None]+o).ravel()); h=np.nan_to_num(sample(S,X,Z)-sample(G,X,Z))
        b=Image.new('L',(4096,4096)); d=ImageDraw.Draw(b)
        for (g,) in duckdb.connect().execute(f"SELECT g FROM '{D}ov_buildings.parquet'").fetchall():
            p=shapely.transform(shapely.from_wkb(bytes(g)),lambda a:np.stack(game(a[:,0],a[:,1]),1)).buffer(4)
            for q in getattr(p,'geoms',[p]): d.polygon([((a+6000)/PX,(c+12000)/PX) for a,c in q.exterior.coords],fill=1)
        wood=spot(forests(),X,Z); house=spot(np.asarray(b),X,Z)>0; col=spot(picture('approach'),X,Z).astype(int); green=(col[...,1]>col[...,0]+2)&(col[...,1]>col[...,2]-2)&(col.sum(-1)<520)
        box=(X>-2500)&(X<9600)&(np.abs(Z)<1700); field=(X>-1850)&(X<1950)&(Z>-420)&(Z<760); way=(np.abs(Z)<95)&(np.abs(X)<2600)
        ok=(h>5.2)&(h<46)&~house&~field&~way&np.where(wood,~box|(np.abs(Z)>1000),green&~box)
        q=np.where(ok,h,0).reshape(W['nz'],3,W['nx'],3).transpose(0,2,1,3).reshape(W['nz'],W['nx'],9); k=q.argmax(2); H=q.max(2); c=np.clip(np.round((H-3)/2.6),1,15).astype(np.uint8)
        if os.path.exists(OUT+'rails.json'):           # none on the tracks (rails.py)
            import json; J=json.load(open(OUT+'rails.json')); r=shapely.union_all([shapely.LineString(t['points']).buffer(7) for t in J['trains']+J['trams']]); shapely.prepare(r); a,b=np.meshgrid(cx,cz); H=np.where(shapely.contains_xy(r,a.ravel(),b.ravel()).reshape(a.shape),0,H)
        out=np.where(H>0,(c<<4)|k.astype(np.uint8),0).astype(np.uint8); open(OUT+'woods.bin.gz','wb').write(gzip.compress(out.tobytes(),9,mtime=0)); print(int((out>0).sum()),'trees of',out.size,'cells; heights',np.percentile(H[H>0],[5,50,95]).round(1),os.path.getsize(OUT+'woods.bin.gz'),'B')
    if 'trees' not in sys.argv:
        n=2048; X,Z=grid(6000,0,24000,24000,n,n); st=24000/n; g=np.mean([sample(G,X+dx,Z+dz) for dx in (-3,3) for dz in (-3,3)],0); bad=np.isnan(g); print('no survey',bad.mean().round(4))
        if bad.any(): t=terrarium(X,Z,12); g=np.where(bad,t,g)
        gz_,gx_=np.gradient(g,st); f=lambda v:np.clip(128+127*np.sign(v)*(np.abs(v)/3)**.7,0,255); a=np.concatenate([f(gx_),f(gz_)],0).astype(np.uint8); Image.fromarray(a).save(D+'relief.png')
        for q_ in (60,75): Image.fromarray(a).save(f'{D}relief-{q_}.webp',quality=q_,method=4); e=np.asarray(Image.open(f'{D}relief-{q_}.webp').convert('L')).astype(int)-a; print('quality',q_,os.path.getsize(f'{D}relief-{q_}.webp'),'error',np.abs(e).mean().round(2))
