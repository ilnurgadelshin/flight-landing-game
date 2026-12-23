# Trees where the laser found them: a tall point in each cell, thinner the farther it is from where we fly.
from dem import *
import gzip
G,S=mosaic(1),mosaic(2); im=np.asarray(Image.open(D+'cover.png')); rng=np.random.default_rng(7); px=5.0; X,Z=np.meshgrid(np.arange(-8500,17500,px),np.arange(-5200,5200,px)); h=sample(S,X,Z)-sample(G,X,Z); h=np.nan_to_num(h)
ci=np.clip(((X-6000)/24000+.5)*4096,0,4095).astype(int); cj=np.clip((Z/24000+.5)*4096,0,4095).astype(int); town=im[cj,ci,2]>0; ph={n:(np.asarray(Image.open(f'{D}{n}.png').convert('RGB')),c) for n,c in (('airport',(0,0,8000)),('final',(6000,0,8000)),('approach',(6000,0,24000)))}
T=[]
for cell,near,far in ((3,0,1500),(5,1500,2600),(8,2600,5200)):          # cells of 15, 25 and 40 m
    n0,n1=h.shape[0]//cell*cell,h.shape[1]//cell*cell; b=h[:n0,:n1].reshape(n0//cell,cell,n1//cell,cell).transpose(0,2,1,3).reshape(n0//cell,n1//cell,-1); k=b.argmax(2); H=b.max(2); j,i=np.meshgrid(np.arange(b.shape[0]),np.arange(b.shape[1]),indexing='ij'); zz=j*cell+k//cell; xx=i*cell+k%cell; x,z=X[0][xx],Z[:,0][zz]; d=np.abs(z); ok=(H>7)&(H<48)&(d>=near)&(d<far)&~((x>-1850)&(x<1950)&(z>-420)&(z<760))&~((d<90)&(np.abs(x)<2600)); 
    # not a house: a wood's point, or a tree among houses that the photograph shows green
    a,c=ph['approach']; col=a[np.clip((z/24000+.5)*4096,0,4095).astype(int),np.clip(((x-6000)/24000+.5)*4096,0,4095).astype(int)].astype(int); green=(col[...,1]>col[...,0]+2)&(col[...,1]>col[...,2]-4); ok&=np.where(town[zz,xx],green&(H<22),True)
    T+=[(x_,z_,h_,d_,c_) for x_,z_,h_,d_,c_ in zip(x[ok]+rng.uniform(-2,2,ok.sum()),z[ok]+rng.uniform(-2,2,ok.sum()),H[ok],d[ok],col[ok].sum(1))]
T=np.array(T); print('candidates',len(T)); 
# first what stands beside the approach and the airport: the order they are planted in, so that a phone takes the first of them
w=np.maximum(0,np.abs(T[:,1])-300)/1500+np.maximum(0,T[:,0]-7000)/6000+np.maximum(0,-2500-T[:,0])/3500; T=T[np.argsort(w+rng.uniform(0,.9,len(T)))][:46000]; q=np.round(np.stack([T[:,0]*2,T[:,1]*2,T[:,2]*4,T[:,4]/3],1)).astype('<i2'); open(OUT+'trees.bin.gz','wb').write(gzip.compress(q.T.tobytes(),9)); print(len(q),'trees, heights',np.percentile(T[:,2],[5,50,95]).round(1),os.path.getsize(OUT+'trees.bin.gz'),'first 14000 within',np.abs(T[:14000,1]).mean().round())
