# Where the Inn and its streams flow, for the water in js/alps/river.js: every 10 m from -3 to 9 km along the approach, 2.5 km to
# either side, the way of the current, as long as the water is deep there (0 at the bank, 1 from 28 m on) -> river.bin.gz (x, z as bytes)
from geo import *
import duckdb,gzip,heapq,os,shapely
from PIL import Image,ImageDraw; from scipy.ndimage import distance_transform_edt,gaussian_filter
X0,Z0,NX,NZ,STEP=-3000,-2500,1200,500,10; F=4
def raster():
    im=Image.new('L',(NX*F,NZ*F)); d=ImageDraw.Draw(im); at=lambda q:[((a-X0)/STEP*F,(b-Z0)/STEP*F) for a,b in q.coords]
    for g, in duckdb.connect().execute(f"SELECT g FROM '{D}ov_water.parquet' WHERE subtype IN ('river','stream','canal')").fetchall():
        p=shapely.from_wkb(bytes(g))
        if 'Polygon' not in p.geom_type: continue
        p=shapely.transform(p,lambda a:np.stack(game(a[:,0],a[:,1]),1))
        for q in getattr(p,'geoms',[p]):
            d.polygon(at(q.exterior),fill=255)
            for h in q.interiors: d.polygon(at(h),fill=0)
    return im
def blur(a,r): return gaussian_filter(a.astype(float),r)
if __name__=='__main__':
    im=raster(); deep=np.asarray(Image.fromarray(np.minimum(distance_transform_edt(np.asarray(im)>127)*STEP/F,60).astype(np.float32),'F').resize((NX,NZ),Image.BOX)); m=deep>.6
    # how far it is by water to where the river leaves the map in the east: the current goes the shorter way
    far=np.full((NZ,NX),np.inf); heap=[]
    for a in np.nonzero(m[:,-1])[0]: far[a,-1]=0; heapq.heappush(heap,(0.,int(a),NX-1))
    while heap:
        d,a,b=heapq.heappop(heap)
        if d>far[a,b]: continue
        for i,j in ((0,1),(1,0),(0,-1),(-1,0),(1,1),(1,-1),(-1,1),(-1,-1)):
            p,q=a+i,b+j
            if 0<=p<NZ and 0<=q<NX and m[p,q]:
                e=d+(i*i+j*j)**.5*(1+6/(2+deep[p,q]))
                if e<far[p,q]: far[p,q]=e; heapq.heappush(heap,(e,p,q))
    ok=np.isfinite(far); f=np.where(ok,far,0); w=blur(ok*1.,3); s=blur(f,3)/np.maximum(w,1e-6); gz,gx=np.gradient(np.where(ok,s,0)); inner=ok&np.roll(ok,1,0)&np.roll(ok,-1,0)&np.roll(ok,1,1)&np.roll(ok,-1,1); gx,gz=-gx*inner,-gz*inner; w=np.maximum(blur(inner*1.,4),1e-6); gx,gz=blur(gx,4)/w,blur(gz,4)/w; l=np.hypot(gx,gz)+1e-9
    k=np.clip(deep/28,0,1)*ok; out=np.stack([gx/l*k,gz/l*k],-1); by=np.clip(np.round(128+127*out),0,255).astype(np.uint8); p=os.path.join(os.path.dirname(os.path.abspath(__file__)),'../../assets/alps/river.bin.gz')
    with open(p,'wb') as o:
        with gzip.GzipFile('',mode='wb',compresslevel=9,fileobj=o,mtime=0) as z: z.write(by.transpose(2,0,1).tobytes())
    print('water',int(m.sum()),'cells, joined to the river',int(ok.sum()),'deepest',deep.max().round(1),'mean way',out[ok].mean(0).round(2),os.path.getsize(p),'B'); Image.fromarray(np.dstack([by,np.full((NZ,NX),128,np.uint8)])).save(D+'river.png')
