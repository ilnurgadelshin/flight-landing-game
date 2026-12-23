from geo import *
import tifffile,glob
def mosaic(cov,px=1000,T=5000):
    F=[tuple(int(v) for v in f.split('/')[-1][:-4].split('_')) for f in glob.glob(f'{D}wcs/{cov}_{px}_*.tif')]; a0=min(f[2] for f in F);a1=max(f[2] for f in F);b0=min(f[3] for f in F);b1=max(f[3] for f in F)
    m=np.full(((b1-b0+1)*px,(a1-a0+1)*px),np.nan,np.float32)
    for f in F:
        a=tifffile.imread(f'{D}wcs/{f[0]}_{f[1]}_{f[2]}_{f[3]}.tif').astype(np.float32); a=a[...,0] if a.ndim==3 else a; a[(a<200)|(a>4500)]=np.nan; r=(b1-f[3])*px;c=(f[2]-a0)*px; m[r:r+px,c:c+px]=a
    return m,a0*T,(b1+1)*T,T/px
def sample(M,X,Z):
    m,e0,n1,s=M; e,n=to_gk.transform(*en(X,Z)); u=(e-e0)/s-.5; v=(n1-n)/s-.5; ix=np.floor(u).astype(int); iy=np.floor(v).astype(int); ok=(ix>=0)&(iy>=0)&(ix<m.shape[1]-1)&(iy<m.shape[0]-1); ix=np.clip(ix,0,m.shape[1]-2); iy=np.clip(iy,0,m.shape[0]-2); a=u-ix;b=v-iy
    o=(m[iy,ix]*(1-a)+m[iy,ix+1]*a)*(1-b)+(m[iy+1,ix]*(1-a)+m[iy+1,ix+1]*a)*b; o[~ok]=np.nan; return o
def terrarium(X,Z,z=11):
    a,ok,n,k=tiles_for(DEM,z,X,Z); print('terrarium',n,k); return a[...,0]*256+a[...,1]+a[...,2]/256-32768
if __name__=='__main__':
    G=mosaic(1); S=mosaic(2); print('ground mosaic',G[0].shape,'missing',float(np.isnan(G[0]).mean()))
    x=np.linspace(-1500,1500,61); r=sample(G,x,x*0); print('along our runway',np.round(np.nanmin(r),1),np.round(np.nanmedian(r),1),np.round(np.nanmax(r),1)); print(np.round(r[::6],1))
    for z in (-400,-200,135,300,433,600,750): q=sample(G,x,x*0+z); print('z',z,np.round(q[::10],1))
    X,Z=grid(3000,0,12000,6000,1600,800); g=sample(G,X,Z); s=sample(S,X,Z); gy,gx=np.gradient(g,7.5); sh=np.clip(.55+(-gx*.6-gy*.6)*.5,0,1); h=np.clip((s-g)/30,0,1); im=np.concatenate([np.nan_to_num(sh)*255,np.nan_to_num(h)*255],0).astype(np.uint8); Image.fromarray(im).save('relief.png'); print('heights over ground: 50/90/99 %',np.nanpercentile(s-g,[50,90,99]).round(1))
