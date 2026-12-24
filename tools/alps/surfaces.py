# The surfaces of the city's houses and streets: CC0 scans from Poly Haven, as what they add to a colour (128: nothing),
# and the airport's own grass, seven squares one under the other -> surfaces.webp, surfaces.json (where each is from: js/alps/surfaces.js)
import json,os,sys,hashlib,urllib.request
import numpy as np; from PIL import Image,ImageFilter
D=os.environ.get('ALPS_WORK','./alps-work/').rstrip('/')+'/surfaces/'; OUT=os.path.join(os.path.dirname(os.path.abspath(__file__)),'../../assets/alps/'); os.makedirs(D,exist_ok=True); N=512
# name, contrast, how much of its own hue stays, how far its broad patches are evened out (0..1), a turn of 90 degrees
LAYERS=[('painted_plaster_wall',1.7,.4,.35,0),('clay_roof_tiles_02',.85,.55,.6,0),('grey_roof_tiles_02',1.25,.6,.5,0),('bitumen',2.2,.5,0,0),('weathered_brown_planks',1.0,.5,.4,1),('aerial_asphalt_01',1.7,.4,.3,0),('grass',1.,.3,.4,0)]
def get(u): return urllib.request.urlopen(urllib.request.Request(u,headers={'User-Agent':'texture-prep'}),timeout=60).read()
def blur(a,r):
    """A blur that goes on over the edges, as the picture does when it is repeated."""
    p=np.tile(a,(3,3,1)); im=Image.fromarray(np.clip(p*255,0,255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(r)); h=a.shape[0]; return np.asarray(im).astype(float)[h:2*h,h:2*h]/255
rows=[];src=[]
for name,contrast,hue,even,turn in LAYERS:
    if name=='grass':          # (a scan this game has already: assets/README.md)
        a=np.asarray(Image.open(OUT+'../scenery/grass-color.jpg').convert('RGB').resize((N,N),Image.LANCZOS)).astype(float)/255
        src.append(dict(layer=len(rows),name=name,file='assets/scenery/grass-color.jpg'))
    else:
        r=json.loads(get(f'https://api.polyhaven.com/files/{name}'))['Diffuse']['1k']['jpg']; i=json.loads(get(f'https://api.polyhaven.com/info/{name}')); f=D+name+'.jpg'
        if not os.path.exists(f): open(f,'wb').write(get(r['url']))
        assert hashlib.md5(open(f,'rb').read()).hexdigest()==r['md5'],name
        a=np.asarray(Image.open(f).convert('RGB').resize((N,N),Image.LANCZOS)).astype(float)/255; src.append(dict(layer=len(rows),name=name,page=f'https://polyhaven.com/a/{name}',authors=list(i['authors']),licence='CC0',metres=round(i['dimensions'][0]/1000,2),url=r['url'],md5=r['md5']))
    a=np.rot90(a) if turn else a; m=a.reshape(-1,3).mean(0)
    q=a/m; b=blur(np.clip(a,0,1),N/9)/m; q=q/(1+(b-1)*even); l=q.mean(2,keepdims=True); q=l+(q-l)*hue; q=1+(q-1)*contrast; q/=q.reshape(-1,3).mean(0); rows.append(np.clip(q*128,0,255)); print(name,'spread',(q-1).std().round(3),'clipped',float(((q*128>255)).mean().round(4)))
Image.fromarray(np.concatenate(rows,0).astype(np.uint8)).save(OUT+'surfaces.webp',quality=82,method=6); json.dump(src,open(OUT+'surfaces.json','w'),indent=1); print(os.path.getsize(OUT+'surfaces.webp'),'B')
