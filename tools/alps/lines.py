# Streets (their lamps) and the long roads (cars), in the game's frame.
from dem import *
import duckdb,shapely,json
from shapely.ops import linemerge
c=duckdb.connect(); R=c.execute(f"SELECT g,subtype,class,name,levels FROM '{D}ov_segments.parquet'").fetchall(); box=shapely.box(-9000,-5600,17500,5600); clear=shapely.box(-1720,-330,1800,680); K={}
for g,s,k,n,l in R:
    if s!='road': continue
    if l and '-1' in l and 'null' not in l[:3]: pass
    p=shapely.transform(shapely.from_wkb(bytes(g)),lambda a:np.stack(game(a[:,0],a[:,1]),1)).intersection(box).difference(clear)
    for q in getattr(p,'geoms',[p]):
        if q.geom_type=='LineString' and q.length>12: K.setdefault(k,[]).append((q,n))
kinds=['motorway','trunk','primary','secondary','tertiary','residential','unclassified']; streets=[]
for i,k in enumerate(kinds):
    for q,n in K.get(k,[]): e=q.simplify(3); streets.append([i]+[int(round(v)) for xy in e.coords for v in xy])
long=[]
for k in ('motorway','trunk','primary','secondary'):
    m=linemerge([q for q,_ in K.get(k,[])]); L=sorted(getattr(m,'geoms',[m]),key=lambda q:-q.length); L=[q for q in L if q.length>(2500 if k=='motorway' else 1800)][:14 if k=='motorway' else 10]; long+=[(k,q) for q in L]
# the city's own, under the approach: slower cars, closer together
city=[]; near=shapely.box(1500,-1500,9300,1500)
for k in ('primary','secondary','tertiary','residential'):
    m=linemerge([q for q,_ in K.get(k,[])]); L=[p for q in getattr(m,'geoms',[m]) for g in [q.intersection(near)] for p in getattr(g,'geoms',[g]) if p.geom_type=='LineString' and p.length>(420 if k!='residential' else 520)]; city+=[(k,q) for q in sorted(L,key=lambda q:-q.length)[:16]]
json.dump({'city':[{'kind':k,'width':7,'points':[[round(x,1),round(z,1)] for x,z in q.simplify(1.2).coords]} for k,q in city],'streets':streets,'ways':[{'kind':k,'width':11 if k=='motorway' else 8,'points':[[round(x,1),round(z,1)] for x,z in q.simplify(1.5).coords]} for k,q in long]},open(OUT+'streets.json','w'),separators=(',',':')); print(len(streets),'streets',sum(len(s) for s in streets),'numbers',os.path.getsize(OUT+'streets.json'),'B; ways',[(k,round(q.length)) for k,q in long])
