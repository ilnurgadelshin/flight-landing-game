# The valley's photographs in the game's frame: basemap.at's orthophoto, Sentinel-2 beyond Austria's border.
from geo import *
LAY=dict(region=(16000,0,80000,4096,12),approach=(6000,0,24000,4096,14),valley=(29500,-4500,24000,4096,14),airport=(0,0,8000,4000,16),final=(6000,0,8000,4000,16)); STRIP={'strip-1':(2500,0),'strip-2':(5500,0)}       # 3000 x 1500 m (for the colours of roofs)
# the ground under the approach, close up: middle, width and depth (m), and the zoom of the tiles; 4096 x 2048 each (js/alps/close.js)
CLOSE={f'close-{i+1}':(x,z,1640,820,18) for i,(x,z) in enumerate([(2520,-410),(2520,410),(4160,-410),(4160,410),(5800,-410),(5800,410)])}|{'close-7':(8220,0,3200,1600,17)}
# under the approach, 0.73 m a pixel
def rows(cx,cz,size,px,z,src,step=512):
    X,Z=grid(cx,cz,size,size,px,px); o=np.zeros((px,px,3),np.float32); m=np.zeros((px,px),bool)
    for a in range(0,px,step):
        for b in range(0,px,step):
            s=np.s_[a:a+step,b:b+step]; o[s],m[s],_,_=tiles_for(src,z,X[s],Z[s],10)
    return o,m
def grade(a):
    l=(a@np.array([.2126,.7152,.0722]))[...,None]; a=l+(a-l)*1.16; return np.clip((a-128)*1.06+126,0,255)
def river(im,cx,cz,size,west):
    """The Inn and the lakes in the colour of the game's own water (js/alps/land.js: beyond `west` its map of the water has ended)."""
    import duckdb,shapely
    from PIL import ImageDraw,ImageFilter
    px=im.size[0]; k=px/size; m=Image.new('L',(px*2,px*2)); d=ImageDraw.Draw(m); at=lambda q:[((a-cx+size/2)*k*2,(b-cz+size/2)*k*2) for a,b in q.coords]
    for g,s in duckdb.connect().execute(f"SELECT g,subtype FROM '{D}ov_water.parquet' WHERE subtype IN ('river','lake','reservoir')").fetchall():
        p=shapely.from_wkb(bytes(g))
        if 'Polygon' not in p.geom_type: continue
        p=shapely.transform(p,lambda a:np.stack(game(a[:,0],a[:,1]),1))
        for q in getattr(p,'geoms',[p]):
            d.polygon(at(q.exterior),fill=255)
            for h in q.interiors: d.polygon(at(h),fill=0)
    w=np.asarray(m.resize((px,px),Image.BOX).filter(ImageFilter.GaussianBlur(.6))).astype(np.float32)/255; x=(np.arange(px)+.5)/k+cx-size/2; w=(w*np.clip((x-west)/100,0,1)[None])[...,None]*.6
    a=(np.asarray(im)/255.).astype(np.float32); a=np.where(a<=.04045,a/12.92,((a+.055)/1.055)**2.4); a=a*(1-w)+np.array([.085,.17,.165],np.float32)*w; a=np.where(a<=.0031308,a*12.92,1.055*a**(1/2.4)-.055); return Image.fromarray(np.round(np.clip(a,0,1)*255).astype(np.uint8))
if __name__=='__main__':
    for n in [a for a in sys.argv[1:] if a in CLOSE]:
        t=time.time(); cx,cz,w,d,z=CLOSE[n]; X,Z=grid(cx,cz,w,d,4096,2048); o=np.zeros((2048,4096,3),np.float32)
        for a in range(0,2048,512):
            for b in range(0,4096,512): q=np.s_[a:a+512,b:b+512]; o[q]=tiles_for(ORTHO,z,X[q],Z[q],6)[0]
        Image.fromarray(grade(o).astype(np.uint8)).save(f'{D}{n}.png'); print(n,round(time.time()-t),'s',flush=True)
    for n in [a for a in sys.argv[1:] if a in STRIP]:
        t=time.time(); X,Z=grid(*STRIP[n],3000,1500,4096,2048); o=np.zeros((2048,4096,3),np.float32)
        for a in range(0,2048,512):
            for b in range(0,4096,512): q=np.s_[a:a+512,b:b+512]; o[q]=tiles_for(ORTHO,17,X[q],Z[q],10)[0]
        Image.fromarray(grade(o).astype(np.uint8)).save(f'{D}{n}.png'); print(n,round(time.time()-t),'s',flush=True)
    for n in ([a for a in sys.argv[1:] if a in LAY] if len(sys.argv)>1 else LAY):
        cx,cz,size,px,z=LAY[n]; t=time.time(); a,m=rows(*LAY[n],ORTHO)
        blank=(a.min(2)>250)|~m                         # outside the country the service is white
        if n=='region' or blank.mean()>.001:
            s,_=rows(cx,cz,size,px,min(z,13),S2); ok=~blank; k=[(a[ok][:,c].mean(),a[ok][:,c].std(),s[ok][:,c].mean(),s[ok][:,c].std()) for c in range(3)]
            for c,(ma,sa,ms,ss) in enumerate(k): s[...,c]=(s[...,c]-ms)/ss*sa*.92+ma
            from PIL import ImageFilter
            w=np.asarray(Image.fromarray((blank*255).astype(np.uint8)).filter(ImageFilter.MaxFilter(9)).filter(ImageFilter.GaussianBlur(6))).astype(np.float32)[...,None]/255; a=a*(1-w)+s*w
        im=Image.fromarray(grade(a).astype(np.uint8)); im=river(im,cx,cz,size,17900) if n=='valley' else im; im.save(f'{D}{n}.png'); print(n,im.size,'blank',round(float(blank.mean()),3),round(time.time()-t),'s',flush=True)
