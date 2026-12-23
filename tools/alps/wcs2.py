from wcs import *
T2=2000
def jobs2(x0,x1,z0,z1,cov):
    e0,e1,n0,n1=bounds(x0,x1,z0,z1); out=[]
    for a in range(int(e0//T2),int(e1//T2)+1):
        for b in range(int(n0//T2),int(n1//T2)+1):
            # only tiles whose middle is in the rotated box
            from pyproj import Transformer
            lo,la=Transformer.from_crs('EPSG:31254','EPSG:4326',always_xy=True).transform((a+.5)*T2,(b+.5)*T2); gx,gz=game(lo,la)
            if gx<x0-1400 or gx>x1+1400 or gz<z0-1400 or gz>z1+1400: continue
            out.append((f'https://gis.tirol.gv.at/arcgis/services/Service_Public/terrain/MapServer/WCSServer?SERVICE=WCS&REQUEST=GetCoverage&VERSION=1.0.0&COVERAGE={cov}&CRS=EPSG:31254&BBOX={a*T2},{b*T2},{(a+1)*T2},{(b+1)*T2}&WIDTH=1000&HEIGHT=1000&FORMAT=GeoTIFF',f'{D}wcs/{cov}_2m_{a}_{b}.tif'))
    return out
J=[j for j in jobs2(-3500,14500,-2600,2600,8)+jobs2(-3500,14500,-2600,2600,7) if not os.path.exists(j[1])]; print(len(J)); t=time.time()
with cf.ThreadPoolExecutor(4) as ex: print(sum(f is not None for f in ex.map(lambda j:fetch(*j),J)),'in',round(time.time()-t),'s')
a=tifffile.imread(J[0][1]) if J else None
if a is not None: print(a.shape,a.dtype,float(np.nanmin(a)),float(np.nanmax(a)))
