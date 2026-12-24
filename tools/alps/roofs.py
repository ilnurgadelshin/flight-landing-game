# The roofs under the approach (after buildings.py and photos.py close-1 .. close-7): where the sun stood when the photographs
# were taken, from the two slopes of thousands of gabled roofs (`roofs.py sun`), and each roof's own colour without that light,
# into buildings.bin.gz: its material shows what differs from it (js/alps/close.js ROOF_PHOTO, js/alps/houses.js).
import gzip,os,struct,sys
import numpy as np; from PIL import Image
D=os.environ.get('ALPS_WORK','./alps-work/').rstrip('/')+'/'; FILE=os.path.join(os.path.dirname(os.path.abspath(__file__)),'../../assets/alps/buildings.bin.gz')
SUN=np.array([-.055,.848,.527]); LIGHT=np.array([6.2,4.4,2.6]); PHOTOS=[(2520+1640*(i//2),-410+820*(i%2),1640,820) for i in range(6)]+[(8220,0,3200,1600)]      # (close.js: THAT_SUN, THAT_LIGHT)
def read():
    b=bytearray(gzip.open(FILE).read()); assert b[:4]==b'ALP2'; t,n,c=struct.unpack('<III',b[4:16]); at=[16]; d=dict(n=n,raw=b)
    def take(dt,k): a=np.frombuffer(b,dt,k,at[0]); at[0]+=a.nbytes; return a
    tab=take('<i4',t*3).reshape(-1,3); x,z=take('<u2',n),take('<u2',n); take('<i2',n); d['eaves']=take('<u2',n)/10; d['roof']=take('u1',n)/10; s=take('u1',n); take('u1',n); d['at']=at[0]; at[0]+=3*n
    d.update(x=np.repeat(tab[:,0],tab[:,2])*1000+x/32,z=np.repeat(tab[:,1],tab[:,2])*1000+z/32,sides=s,first=np.concatenate([[0],np.cumsum(s.astype(int))])); d['dx'],d['dz']=take('<i2',c)/16,take('<i2',c)/16; return d
def ring(d,i): f=d['first'][i]; k=slice(f,f+d['sides'][i]); return np.stack([d['x'][i]+d['dx'][k],d['z'][i]+d['dz'][k]],1)
def pictures():
    o=[]
    for k in range(7): a=np.asarray(Image.open(D+f'close-{k+1}.png').convert('RGB')).astype(np.float32)/255; o.append(np.where(a<.04045,a/12.92,((a+.055)/1.055)**2.4).astype(np.float32))
    return o
def look(pics,p):
    """The photographs' light at places (m); nan where there is none."""
    o=np.full((len(p),3),np.nan,np.float32)
    for a,(x,z,w,h) in zip(pics,PHOTOS):
        u,v=(p[:,0]-x)/w+.5,(p[:,1]-z)/h+.5; m=(u>=0)&(u<1)&(v>=0)&(v<1)&np.isnan(o[:,0]); o[m]=a[(v[m]*a.shape[0]).astype(int),(u[m]*a.shape[1]).astype(int)]
    return o
def slopes(r,rise,area):
    """Places on a roof, 0.8 m apart, and which way it faces there: as js/alps/city.js builds it."""
    lo,hi=r.min(0),r.max(0); g=np.stack(np.meshgrid(np.arange(lo[0]+.4,hi[0],.8),np.arange(lo[1]+.4,hi[1],.8)),-1).reshape(-1,2); q=np.roll(r,-1,0); e=q-r; L=np.maximum(np.hypot(*e.T),1e-6)
    inside=(((r[:,1]>g[:,None,1])!=(q[:,1]>g[:,None,1]))&(g[:,None,0]<(q[:,0]-r[:,0])*(g[:,None,1]-r[:,1])/np.where(q[:,1]==r[:,1],1e-9,q[:,1]-r[:,1])+r[:,0])).sum(1)%2==1; g=g[inside]
    if not len(g): return g,g
    t=np.clip(((g[:,None]-r)*e).sum(2)/L**2,0,1); near=np.hypot(*np.moveaxis(g[:,None]-r-t[...,None]*e,2,0)); ridge=rise>0 and len(r)==4 and area<1100
    if ridge: near=near[:,[0,2]]; k=near.argmin(1)*2; run=L[3]/2
    else: k=near.argmin(1); run=min(7,max(2.2,rise/.72)) if rise else 1
    d=near.min(1); keep=d>.7; out=np.stack([-e[k,1]/L[k],e[k,0]/L[k]],1); m=r.mean(0); n=np.zeros((len(g),3)); n[:,1]=1
    if rise:
        out=out*np.where((((r[k]+q[k])/2-m)*out).sum(1)<0,-1,1)[:,None]; f=min(rise,run*1.25) if not ridge else rise; on=ridge|(d<run); n[on,0],n[on,2]=(out*f/run)[on].T; n/=np.linalg.norm(n,axis=1,keepdims=True)
    return g[keep],n[keep]
def srgb(a): return np.where(a<.0031308,a*12.92,1.055*np.maximum(a,1e-9)**(1/2.4)-.055)
if __name__=='__main__':
    d=read(); pics=pictures(); pairs=[]; put=0; raw=d['raw']; n=d['n']
    for i in range(n):
        if not(1650<d['x'][i]<9900 and abs(d['z'][i])<860): continue
        r=ring(d,i); area=abs((r[:,0]*np.roll(r[:,1],-1)-np.roll(r[:,0],-1)*r[:,1]).sum())/2; p,f=slopes(r,d['roof'][i],area)
        if len(p)<4: continue
        c=look(pics,p); ok=~np.isnan(c[:,0])
        if ok.mean()<.6: continue
        c,f=c[ok],f[ok]
        if 'sun' in sys.argv:
            if d['roof'][i]>1.2 and len(r)==4 and 90<area<900: s=f[:,0]*f[0,0]+f[:,2]*f[0,2]>0; (0<s.sum()<len(s)) and pairs.append((f[s][0],np.median(c[s],0),f[~s][0],np.median(c[~s],0)))
            continue
        c=c*(1+LIGHT*SUN[1])/(1+LIGHT*np.maximum(0,f@SUN)[:,None])*.8; l=c@[.2126,.7152,.0722]; m=np.median(l); c=c[(l>.45*m)&(l<2.2*m)].mean(0)      # (without what lies in a shadow, or shines)
        v=np.clip(np.round(srgb(c)*255),1,255).astype(int); put+=1
        for k in range(3): raw[d['at']+k*n+i]=v[k]
    if 'sun' in sys.argv:
        # both slopes of a roof are of one stuff: how much lighter the one is, by the way it faces, the middle of all that face so
        nA,cA,nB,cB=[np.array(q) for q in zip(*pairs)]; y=np.log(np.maximum(cA,.003)/np.maximum(cB,.003)); nA,nB,y=np.concatenate([nA,nB]),np.concatenate([nB,nA]),np.concatenate([y,-y])
        cell=np.round(nA[:,[0,2]]/.12).astype(int); keys,which,count=np.unique(cell,axis=0,return_inverse=True,return_counts=True); which=which.ravel(); use=[k for k in range(len(keys)) if count[k]>=12]; w=np.sqrt(count[use]); at=lambda v:np.array([np.median(v[which==k],0) for k in use]); a,b,m=at(nA),at(nB),at(y); best=[]
        for az in range(150,226,3):
            for el in range(24,66,2):
                p,e=np.radians(az),np.radians(el); s=np.array([np.sin(p)*np.cos(e),np.sin(e),-np.cos(p)*np.cos(e)]); A,B=np.maximum(0,a@s),np.maximum(0,b@s); fit=[min((float((w*(m[:,ch]-np.log((1+k*A)/(1+k*B)))**2).sum()/w.sum())**.5,k) for k in np.geomspace(1,14,40)) for ch in range(3)]; best.append((sum(q[0] for q in fit)/3,az,el,s.round(3).tolist(),[round(float(q[1]),2) for q in fit]))
        none=float(((w[:,None]*m**2).sum()/w.sum()/3)**.5); print(len(pairs),'gabled roofs in',len(use),'directions; unexplained without a sun %.3f'%none); [print(*q) for q in sorted(best)[:5]]
    else:
        with open(FILE,'wb') as o:
            with gzip.GzipFile('',mode='wb',compresslevel=9,fileobj=o,mtime=0) as z: z.write(raw)
        print(put,'roofs',os.path.getsize(FILE),'B')
