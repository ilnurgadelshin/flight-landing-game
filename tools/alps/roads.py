# The streets, lanes and car parks beside the approach as they lie (OpenStreetMap by way of Overture), and the ground of the houses that are not in
# the game because the approach lights stand there (after buildings.py): js/alps/roads.js -> roads.json.gz
#   roads: [class, width in dm, x, z, x, z, ... in dm]; lawns, parks: [x, z, ... in dm]; rows of bays: [x, z of the first in dm,
#   way from bay to bay in degrees, bays, 1 where the cars stand one behind the other]
from geo import *
import duckdb,gzip,json,shapely
from shapely.strtree import STRtree
from roofs import read,ring
AREA=shapely.box(1560,-1840,8840,1840); CLASS=['primary','secondary','tertiary','residential','unclassified','service']; WIDE=dict(primary=7.6,secondary=8.5,tertiary=7.2,residential=7.4,unclassified=5.2,service=3.6,living_street=5,motorway=11)
if __name__=='__main__':
    c=duckdb.connect(); roads=[]; long=0; lay=lambda g:shapely.transform(shapely.from_wkb(bytes(g)),lambda a:np.stack(game(a[:,0],a[:,1]),1)); ways=[]; zone=None
    def add(g,k,levels):
        global long
        if k not in WIDE or (levels and '-' in levels): return                                              # (none in a tunnel)
        p=lay(g).intersection(AREA)
        if k in ('service','living_street'): p=p.difference(zone)                                            # (nor one to a house that is not there)
        for q in getattr(p,'geoms',[p]):
            if q.geom_type!='LineString' or q.length<4: continue
            ways.append(q); e=q.simplify(.35); long+=q.length; roads.append([CLASS.index(k) if k in CLASS else 4 if k=='living_street' else 0,round(WIDE[k]*10)]+[int(round(v*10)) for xy in e.coords for v in xy])
    # the map's houses that the game leaves out by the approach lights: they, their yards, and what lies between them
    d=read(); near=[i for i in range(d['n']) if 1500<d['x'][i]<2800 and abs(d['z'][i])<300]; have=STRtree([shapely.Polygon(ring(d,i)).buffer(0) for i in near]); gone=[]
    for g, in c.execute(f"SELECT g FROM '{D}ov_buildings.parquet'").fetchall():
        p=shapely.transform(shapely.from_wkb(bytes(g)),lambda a:np.stack(game(a[:,0],a[:,1]),1)); q=p.centroid
        if not(1700<q.x<2600 and abs(q.y)<170) or p.area<20: continue
        if sum(have.geometries[k].intersection(p).area for k in have.query(p,predicate='intersects'))<.3*p.area: gone.append(p)
    water=shapely.union_all([shapely.transform(shapely.from_wkb(bytes(g)),lambda a:np.stack(game(a[:,0],a[:,1]),1)) for g, in c.execute(f"SELECT g FROM '{D}ov_water.parquet' WHERE subtype IN ('river','stream')").fetchall() if 'Polygon' in shapely.from_wkb(bytes(g)).geom_type]); kept=shapely.union_all([have.geometries[k].buffer(5) for k in range(len(near))])
    zone=shapely.union_all([p.buffer(17) for p in gone]).buffer(-9).union(shapely.box(1760,-24,2530,24)).difference(water.buffer(3)).difference(kept).buffer(-1.5).buffer(1.5).simplify(.8); lawns=[]
    for q in getattr(zone,'geoms',[zone]):
        if q.area>150: lawns.append([int(round(v*10)) for xy in list(q.exterior.coords)[:-1] for v in xy]+(['holes']+[[int(round(v*10)) for xy in list(h.coords)[:-1] for v in xy] for h in q.interiors if shapely.Polygon(h).area>60] if q.interiors else []))
    for r in c.execute(f"SELECT g,class,levels FROM '{D}ov_segments.parquet' WHERE subtype='road' UNION ALL SELECT g,class,levels FROM '{D}ov_lanes.parquet'").fetchall(): add(*r)
    # the car parks, and the bays in them: along a narrow one one car behind the other, else side by side in rows with a lane between two
    near=[i for i in range(d['n']) if 1500<d['x'][i]<8900 and abs(d['z'][i])<1900]; houses=STRtree([shapely.Polygon(ring(d,i)).buffer(.6) for i in near]); lanes=STRtree([q.buffer(1.9) for q in ways]); parks=[]; rows=[]; bays=0
    free=lambda b: not any(houses.geometries[k].intersects(b) for k in houses.query(b)) and not any(lanes.geometries[k].intersects(b) for k in lanes.query(b))
    for g, in c.execute(f"SELECT g FROM '{D}ov_parking.parquet' WHERE class='parking'").fetchall():
        p=lay(g)
        if 'Polygon' not in p.geom_type or not AREA.contains(p) or p.centroid.within(zone): continue
        for q in getattr(p,'geoms',[p]):
            q=shapely.Polygon(q.exterior).buffer(0)
            if q.area<25 or q.geom_type!='Polygon': continue
            if sum(houses.geometries[k].intersection(q).area for k in houses.query(q))>.6*q.area: continue       # (under a house)
            e=q.simplify(.35); parks.append([int(round(v*10)) for xy in list(e.exterior.coords)[:-1] for v in xy])
            a=np.array(q.minimum_rotated_rectangle.exterior.coords)[:4]; u,v=a[1]-a[0],a[3]-a[0]
            if np.hypot(*u)<np.hypot(*v): u,v=v,u
            L,W=np.hypot(*u),np.hypot(*v); u,v=u/L,v/W; behind=W<3.6; step=5.9 if behind else 2.55
            deep=[W/2] if W<8.5 else [o for m in range(20) for o in (2.6+m*16.4,13.8+m*16.4) if o<W-2.2]
            for o in deep:
                run=None; n=int((L-.3)//step)
                for i in range(n+1):
                    m=a[0]+u*((L-n*step)/2+(i+.5)*step)+v*o if i<n else None; ok=False
                    if m is not None: h,w=(u*2.3,v*.95) if behind else (v*2.3,u*.95); b=shapely.Polygon([m+h+w,m+h-w,m-h-w,m-h+w]); ok=b.difference(q).area<.12*b.area and free(b)
                    if ok and run is None: run=[m,0]
                    if ok: run[1]+=1
                    if not ok and run: rows.append([int(round(run[0][0]*10)),int(round(run[0][1]*10)),int(round(np.degrees(np.arctan2(u[1],u[0]))*10))/10,run[1],int(behind)]); bays+=run[1]; run=None
    p=os.path.join(os.path.dirname(os.path.abspath(__file__)),'../../assets/alps/roads.json.gz')
    with open(p,'wb') as o:
        with gzip.GzipFile('',mode='wb',compresslevel=9,fileobj=o,mtime=0) as z: z.write(json.dumps(dict(roads=roads,lawns=lawns,parks=parks,rows=rows),separators=(',',':')).encode())
    print(len(roads),'roads,',round(long/1000),'km;',len(gone),'houses left out,',len(lawns),'lawns,',round(zone.area),'m2;',len(parks),'car parks,',bays,'bays in',len(rows),'rows;',os.path.getsize(p),'B')
