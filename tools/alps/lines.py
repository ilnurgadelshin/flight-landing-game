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
json.dump({'streets':streets,'ways':[{'kind':k,'width':11 if k=='motorway' else 8,'points':[[round(x,1),round(z,1)] for x,z in q.simplify(1.5).coords]} for k,q in long]},open(OUT+'streets.json','w'),separators=(',',':')); print(len(streets),'streets',sum(len(s) for s in streets),'numbers',os.path.getsize(OUT+'streets.json'),'B; ways',[(k,round(q.length)) for k,q in long])
