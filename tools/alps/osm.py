from geo import *
import duckdb,json
from concurrent.futures import ThreadPoolExecutor
def con():
    c=duckdb.connect(); c.execute("LOAD httpfs; LOAD spatial; SET threads=2; CREATE SECRET pub (TYPE s3, PROVIDER config, KEY_ID '', SECRET '', REGION 'us-west-2');"); return c
def bbox(x0,x1,z0,z1):
    x=np.array([x0,x1,x0,x1]);z=np.array([z0,z0,z1,z1]); lo,la=ll(x,z); return lo.min(),lo.max(),la.min(),la.max()
R='s3://overturemaps-us-west-2/release/2026-12-16.0/'
B=bbox(-10500,22000,-8500,8500); W=bbox(-24000,56000,-40000,40000); F=bbox(17000,46000,-20000,7000); C=bbox(1500,8900,-1900,1900)       # (F: down the valley, where the long approach begins; C: the city under the approach)
def where(b): return f"bbox.xmin<{b[1]} AND bbox.xmax>{b[0]} AND bbox.ymin<{b[3]} AND bbox.ymax>{b[2]}"
Q={'buildings':(f"SELECT id,subtype,class,height,num_floors,roof_shape,roof_color,facade_color,names.primary AS name,list_transform(sources, lambda s: s.dataset) AS src,ST_AsWKB(geometry) AS g FROM read_parquet('{R}theme=buildings/type=building/*') WHERE {where(B)}"),
 'water':(f"SELECT id,subtype,class,names.primary AS name,ST_AsWKB(geometry) AS g FROM read_parquet('{R}theme=base/type=water/*') WHERE {where(W)}"),
 'segments':(f"SELECT id,subtype,class,names.primary AS name,to_json(road_flags) AS flags,to_json(level_rules) AS levels,ST_AsWKB(geometry) AS g FROM read_parquet('{R}theme=transportation/type=segment/*') WHERE {where(B)} AND (subtype='rail' OR class IN ('motorway','trunk','primary','secondary','tertiary','residential','unclassified'))"),
 'cover':(f"SELECT id,subtype,ST_AsWKB(geometry) AS g FROM read_parquet('{R}theme=base/type=land_cover/*') WHERE {where(W)} AND cartography.max_zoom>=13"),
 'paths':(f"SELECT id,class,names.primary AS name,to_json(road_flags) AS flags,ST_AsWKB(geometry) AS g FROM read_parquet('{R}theme=transportation/type=segment/*') WHERE {where(B)} AND class IN ('footway','cycleway','path','pedestrian','service','track') AND to_json(road_flags) LIKE '%is_bridge%'"),
 'far_buildings':(f"SELECT id,subtype,class,height,num_floors,names.primary AS name,ST_AsWKB(geometry) AS g FROM read_parquet('{R}theme=buildings/type=building/*') WHERE {where(F)}"),
 'far_segments':(f"SELECT id,subtype,class,names.primary AS name,to_json(road_flags) AS flags,ST_AsWKB(geometry) AS g FROM read_parquet('{R}theme=transportation/type=segment/*') WHERE {where(F)} AND (subtype='rail' OR class IN ('motorway','trunk','primary','secondary','tertiary','residential','unclassified'))"),
 'aerialways':(f"SELECT id,class,names.primary AS name,ST_AsWKB(geometry) AS g FROM read_parquet('{R}theme=base/type=infrastructure/*') WHERE {where(B)} AND subtype='aerialway'"),
 'lanes':(f"SELECT id,class,names.primary AS name,to_json(level_rules) AS levels,ST_AsWKB(geometry) AS g FROM read_parquet('{R}theme=transportation/type=segment/*') WHERE {where(C)} AND class IN ('service','pedestrian','living_street')"),
 'parking':(f"SELECT id,subtype,class,names.primary AS name,ST_AsWKB(geometry) AS g FROM read_parquet('{R}theme=base/type=infrastructure/*') WHERE {where(C)} AND class IN ('parking','parking_space','motorcycle_parking')"),
 'use':(f"SELECT id,subtype,class,names.primary AS name,ST_AsWKB(geometry) AS g FROM read_parquet('{R}theme=base/type=land_use/*') WHERE {where(B)}")}
def run(k):
    t=time.time()
    try: c=con(); c.execute(f"COPY ({Q[k]}) TO '{D}ov_{k}.parquet' (FORMAT parquet)"); n=c.execute(f"SELECT count(*) FROM '{D}ov_{k}.parquet'").fetchone()[0]; return k,n,round(time.time()-t,1)
    except Exception as e: return k,str(e)[:300]
if __name__=='__main__':
    with ThreadPoolExecutor(3) as ex:
        for r in ex.map(run,[k for k in Q if not os.path.exists(f'{D}ov_{k}.parquet')]): print(r)
    c=duckdb.connect(); 
    for q in [f"SELECT count(*), count(height), count(num_floors), count(roof_shape), count(name) FROM '{D}ov_buildings.parquet'",f"SELECT src,count(*) n FROM '{D}ov_buildings.parquet' GROUP BY 1 ORDER BY 2 DESC LIMIT 5","SELECT subtype,class,count(*) FROM 'ov_water.parquet' GROUP BY 1,2 ORDER BY 3 DESC LIMIT 10","SELECT subtype,class,count(*) FROM 'ov_segments.parquet' GROUP BY 1,2 ORDER BY 3 DESC","SELECT subtype,count(*) FROM 'ov_cover.parquet' GROUP BY 1 ORDER BY 2 DESC"]:
        try: print(c.execute(q).fetchall())
        except Exception as e: print(str(e)[:200])
