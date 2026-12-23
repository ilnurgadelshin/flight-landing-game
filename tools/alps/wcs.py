from geo import *
import tifffile
def bounds(x0,x1,z0,z1):
    x=np.array([x0,x1,x0,x1]);z=np.array([z0,z0,z1,z1]); e,n=to_gk.transform(*en(x,z)); return e.min(),e.max(),n.min(),n.max()
T=5000
def jobs(x0,x1,z0,z1,cov,px):
    e0,e1,n0,n1=bounds(x0,x1,z0,z1); out=[]
    for a in range(int(e0//T),int(e1//T)+1):
        for b in range(int(n0//T),int(n1//T)+1):
            out.append((f'https://gis.tirol.gv.at/arcgis/services/Service_Public/terrain/MapServer/WCSServer?SERVICE=WCS&REQUEST=GetCoverage&VERSION=1.0.0&COVERAGE={cov}&CRS=EPSG:31254&BBOX={a*T},{b*T},{(a+1)*T},{(b+1)*T}&WIDTH={px}&HEIGHT={px}&FORMAT=GeoTIFF',f'{D}wcs/{cov}_{px}_{a}_{b}.tif'))
    return out
if __name__=='__main__':
    J=jobs(-13000,25000,-12500,12500,1,1000)+jobs(-9000,21000,-6500,6500,2,1000); J=[j for j in J if not os.path.exists(j[1])]; print(len(J),'to fetch'); t=time.time(); done=0
    with cf.ThreadPoolExecutor(5) as ex:
        F=[ex.submit(fetch,*j) for j in J]
        for f in cf.as_completed(F): done+=f.result() is not None
    print(done,'fetched in',round(time.time()-t),'s'); f=J[0][1] if J else None
    if f: a=tifffile.imread(f); print(a.shape,a.dtype,float(np.nanmin(a)),float(np.nanmax(a)))
