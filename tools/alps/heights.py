# The valley's heights for the game: one 50 m grid near, one of 100 m down the valley, one 200 m grid for the region, in decimetres over the airport.
from dem import *
import gzip
DATUM=577.7; smooth=lambda t:np.clip(t,0,1)**2*(3-2*np.clip(t,0,1))
NEAR=dict(x=-12000,z=-12000,step=50,nx=721,nz=481); VALLEY=dict(x=24000,z=-18000,step=100,nx=181,nz=241); FAR=dict(x=-30000,z=-40000,step=200,nx=431,nz=401)
def at(g): return np.meshgrid(g['x']+np.arange(g['nx'])*g['step'],g['z']+np.arange(g['nz'])*g['step'])
def pack(a): a=np.round(a*10).astype(np.int32); d=np.diff(a,axis=1,prepend=0); d[1:,0]=np.diff(a[:,0]); return d.astype('<i2').tobytes()
if __name__=='__main__':
    G=mosaic(1); X,Z=at(NEAR)
    # a mean over the cell, not one laser point: 9 samples
    h=np.nanmean([sample(G,X+dx,Z+dz) for dx in (-16,0,16) for dz in (-16,0,16)],0); t=terrarium(X,Z,12); h=np.where(np.isnan(h),t,h)-DATUM
    # the airport's earthworks: level where our airport stands, and under the lights before the eastern threshold
    rect=lambda x0,x1,z0,z1,w:smooth(np.hypot(np.maximum(0,np.maximum(x0-X,X-x1)),np.maximum(0,np.maximum(z0-Z,Z-z1)))/w)
    h*=rect(-1600,1750,-300,650,200); h*=rect(1500,2500,-100,100,150)
    U,V=at(FAR); f=np.mean([terrarium(U+dx,V+dz,11) for dx in (-50,50) for dz in (-50,50)],0)-DATUM
    # the two agree at the near grid's edge: the far one takes the near one's heights inside it
    ix=(U-NEAR['x'])/50; iz=(V-NEAR['z'])/50; ins=(ix>=0)&(iz>=0)&(ix<=720)&(iz<=480); f[ins]=h[np.round(iz[ins]).astype(int),np.round(ix[ins]).astype(int)]
    P,Q=at(VALLEY); v=np.mean([terrarium(P+dx,Q+dz,12) for dx in (-33,0,33) for dz in (-33,0,33)],0)-DATUM
    j=np.round((Q[:,0]-NEAR['z'])/50).astype(int); e=(j>=0)&(j<=480); v[e,0]=h[j[e],720]; v[e,1]=(v[e,0]+v[e,1]*2)/3   # (its western side is the near grid's edge)
    ix=(U-VALLEY['x'])/100; iz=(V-VALLEY['z'])/100; ins=(ix>=0)&(iz>=0)&(ix<=180)&(iz<=240); f[ins]=v[np.round(iz[ins]).astype(int),np.round(ix[ins]).astype(int)]
    b=pack(h)+pack(v)+pack(f); open(OUT+'heights.bin.gz','wb').write(gzip.compress(b,9)); print('near',h.min().round(),h.max().round(),'far',f.min().round(),f.max().round(),'raw',len(b),'gz',os.path.getsize(OUT+'heights.bin.gz'))
    print('zero cells',int((h==0).sum()),'steps below 0 on the airport',float(np.abs(h[(np.abs(X)<1550)&(Z>-250)&(Z<600)]).max()))
    np.save(D+'near.npy',h)
