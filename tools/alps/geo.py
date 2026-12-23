import sys
import math,io,os,time,urllib.request,concurrent.futures as cf
import numpy as np; from PIL import Image; from pyproj import Transformer
Image.MAX_IMAGE_PIXELS=None
LAT0,LON0=47.2608227,11.3497160; TH=math.radians(80.94); D=os.environ.get('ALPS_WORK','./alps-work/').rstrip('/')+'/'; OUT=os.path.join(os.path.dirname(os.path.abspath(__file__)),'../../assets/alps/')
for d in ('tiles','wcs'): os.makedirs(D+d,exist_ok=True)
LOCAL=f'+proj=tmerc +lat_0={LAT0} +lon_0={LON0} +k=1 +datum=WGS84 +units=m'     # (with its datum: without one the survey, in Austria's own, lay 70 m off)
to_ll=Transformer.from_crs(LOCAL,'EPSG:4326',always_xy=True); from_ll=Transformer.from_crs('EPSG:4326',LOCAL,always_xy=True); to_gk=Transformer.from_crs(LOCAL,'EPSG:31254',always_xy=True)
def en(x,z): return x*math.sin(TH)+z*math.cos(TH), x*math.cos(TH)-z*math.sin(TH)
def game(lon,lat):
    e,n=from_ll.transform(lon,lat); e=np.asarray(e);n=np.asarray(n); return e*math.sin(TH)+n*math.cos(TH), e*math.cos(TH)-n*math.sin(TH)
def ll(x,z): return to_ll.transform(*en(np.asarray(x,float),np.asarray(z,float)))
def fetch(u,f):
    if os.path.exists(f): return f
    for k in range(4):
        try:
            b=urllib.request.urlopen(urllib.request.Request(u,headers={'User-Agent':'terrain-test'}),timeout=30).read(); open(f+'.part','wb').write(b); os.replace(f+'.part',f); return f
        except urllib.error.HTTPError as e:
            if e.code==404: return None
            err=e
        except Exception as e: err=e
        time.sleep(1.5*(k+1))
    return None
ORTHO=('o','https://mapsneu.wien.gv.at/basemap/bmaporthofoto30cm/normal/google3857/{z}/{y}/{x}.jpeg'); S2=('s','https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/{z}/{y}/{x}.jpg'); DEM=('d','https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png')
def grid(cx,cz,sx,sz,w,h):
    x=cx-sx/2+(np.arange(w)+.5)*sx/w; z=cz-sz/2+(np.arange(h)+.5)*sz/h; return np.meshgrid(x,z)
def tiles_for(src,z,X,Z,workers=8):
    """The pictures under game places X,Z (arrays): sampled bilinearly from web tiles. Returns float rgb and a mask of what there was."""
    lon,lat=ll(X,Z); n=2**z; u=(lon+180)/360*n; v=(1-np.log(np.tan(np.radians(lat))+1/np.cos(np.radians(lat)))/math.pi)/2*n
    tx,ty=np.floor(u).astype(int),np.floor(v).astype(int); need=np.unique(np.stack([tx.ravel(),ty.ravel()],1),axis=0); x0,y0=need.min(0); x1,y1=need.max(0)
    mos=np.zeros(((y1-y0+2)*256,(x1-x0+2)*256,3),np.uint8); ok=np.zeros((y1-y0+2,x1-x0+2),bool)
    def one(t):
        f=fetch(src[1].format(z=z,x=t[0],y=t[1]),f'{D}tiles/{src[0]}_{z}_{t[0]}_{t[1]}')
        try: return t,np.asarray(Image.open(f).convert('RGB')) if f else None
        except Exception: return t,None
    with cf.ThreadPoolExecutor(workers) as ex:
        for t,a in ex.map(one,need):
            if a is not None and a.shape==(256,256,3): mos[(t[1]-y0)*256:(t[1]-y0+1)*256,(t[0]-x0)*256:(t[0]-x0+1)*256]=a; ok[t[1]-y0,t[0]-x0]=True
    px=(u-x0)*256-.5; py=(v-y0)*256-.5; ix=np.clip(np.floor(px).astype(int),0,mos.shape[1]-2); iy=np.clip(np.floor(py).astype(int),0,mos.shape[0]-2); a=(px-ix)[...,None]; b=(py-iy)[...,None]
    out=(mos[iy,ix]*(1-a)+mos[iy,ix+1]*a)*(1-b)+(mos[iy+1,ix]*(1-a)+mos[iy+1,ix+1]*a)*b
    if src[0]=='d': out=mos[np.clip(np.round(py).astype(int),0,mos.shape[0]-1),np.clip(np.round(px).astype(int),0,mos.shape[1]-1)].astype(float)
    return out,ok[ty-y0,tx-x0],len(need),int(ok.sum())
