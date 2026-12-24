# What stands out in the valley: church towers where the laser found them and as high, the bridges over the Inn, the
# ski jump's profile and the land about it in finer steps -> landmarks.json (heights in metres over the airport).
from buildings import *
import json
S2,G2,S5,G5=mosaic2(8),mosaic2(7),mosaic(2),mosaic(1); c=duckdb.connect()
def geo(g): return shapely.transform(shapely.from_wkb(bytes(g)),lambda a:np.stack(game(a[:,0],a[:,1]),1))
def at(M,x,z): return np.nan_to_num(sample(M,np.atleast_1d(np.asarray(x,float)),np.atleast_1d(np.asarray(z,float)))-DATUM)
# the helmet of a tower: 0 a spire, 1 an onion, 2 a dome, 3 a low pyramid; those of the city as they are, others by what is usual there
KNOWN={'Dom zu St. Jakob':1,'Stiftskirche Wilten':1,'Basilika Wilten':1,'St. Nikolaus':0,'Höttinger Kirche':3,'Servitenkirche':1,'Spitalskirche':1,'Hofkirche (Schwarzmanderkirche)':1,'Jesuitenkirche':2,'Landschaftliche Kirche Mariahilf':2,'Pfarrkirche Pradl':3,'Alte Höttinger Kirche':0,'Dreiheiligen':1,'Serbisch Orthodoxe Kirche':1,'Pauluskirche':3,'Evangelische Christuskirche':0,'Stadtturm':4}
towers=[]
def peaks(p,name,kind):
    x0,z0,x1,z1=p.bounds; X,Z=np.meshgrid(np.arange(x0-4,x1+4,1.),np.arange(z0-4,z1+4,1.)); m=shapely.contains_xy(p.buffer(3),X.ravel(),Z.ravel()).reshape(X.shape); q=sample(S2,X,Z)-sample(G2,X,Z)
    if np.isnan(q).mean()>.3: q=sample(S5,X,Z)-sample(G5,X,Z)
    q=np.nan_to_num(np.where(m,q,0)); body=q[m&(q>2)]
    if len(body)<20: return
    body=float(np.median(body)); r=q.copy(); r0=minrect(p); found=[]
    for t in range(3):
        j=np.unravel_index(r.argmax(),r.shape); h=float(r[j]); near=(X-X[j])**2+(Z-Z[j])**2; area=int(((q>h*.68)&(near<100)).sum()); r[near<81]=0
        if h<max(11,body*1.25+4) or area>190 and kind!='cathedral' and name not in KNOWN: continue
        if found and h<found[0][3]*.72: continue
        w=float(np.clip(area**.5,3.2,8.6)); found.append((float(X[j]),float(Z[j]),w,h))
    for x,z,w,h in found:
        dome=name in ('Dom zu St. Jakob','Jesuitenkirche') and w>8.5 and h<found[0][3]*.95; s=KNOWN.get(name) if x<7000 else None; s=2 if dome else s if s is not None else (0 if (abs(math.sin(x*12.9898+z*78.233))*43758.5453)%1<.56 else 1)
        towers.append([round(x,1),round(z,1),round(float(at(G2,x,z)[0]) if h and not np.isnan(sample(G2,np.array([x]),np.array([z]))[0]) else float(at(G5,x,z)[0]),1),round(h+(2.5 if s in(0,1) else 1),1),round(w,1),round(r0,3),s,name or ''])
def minrect(p):
    a=np.array(p.minimum_rotated_rectangle.exterior.coords)[:4]; e=max(((a[(i+1)%4]-a[i]) for i in range(4)),key=lambda v:np.hypot(*v)); return math.atan2(-e[1],e[0])
B=[(geo(g),k,n) for g,k,n in c.execute(f"SELECT g,class,name FROM '{D}ov_buildings.parquet' WHERE class IN ('church','cathedral','chapel') OR name='Stadtturm'").fetchall()]
for p,k,n in B:
    x,z=p.centroid.x,p.centroid.y
    if -10000<x<17900 and abs(z)<6400 and p.area>55 and not (-1720<x<1800 and -330<z<680): peaks(p,n,k)
if not any(t[7]=='Stadtturm' for t in towers): towers.append([3397.0,-291.5,round(float(at(G2,3397,-300)[0]),1),51.0,7.4,0.12,4,'Stadtturm'])
# bridges: kind (0 beam, 1 iron lattice, 2 hung from pylons), width, where they cross the river
bridges=[[0,20,[2140,483],[2200,539],'Freiburger Brücke'],[1,6,[1984,762],[1927,697],'Karwendelbrücke'],[0,25,[2664,-104],[2714,-36],'Universitätsbrücke'],[0,17,[3196,-397],[3244,-328],'Innbrücke'],[1,4,[3584,-849],[3641,-806],'Emile-Béthouart-Steg'],[2,4,[4064,-1295],[4014,-1366],'Hans-Psenner-Steg'],[2,6,[3808,-1040],[3846,-1212],'Hungerburgbahn'],[1,4,[4402,-1434],[4393,-1525],'Alte Hungerburgbahn'],[0,16,[4492,-1527],[4430,-1437],'Mühlauer Brücke'],[0,11,[5284,-1218],[5205,-1160],'Unterinntalbahn'],[0,27,[6284,-562],[6215,-504],'Grenobler Brücke'],[0,9,[7440,331],[7379,412],'New-Orleans-Brücke']]
out=[]
for k,w,a,b,n in bridges: ha,hb=(float(np.nanmax([at(G2,p[0]+dx,p[1]+dz)[0] for dx in (-4,0,4) for dz in (-4,0,4)])) for p in (a,b)); out.append([k,w,a,b,round(ha,1),round(hb,1),n])
# the ski jump: the top of its run-in along the axis, and the hill and its stands every 6 m
axis=lambda z: 3507.5-(z-2040)*.075
run=[[round(axis(z),1),z,round(float(np.max(at(S2,[axis(z)+d for d in (-4,-2,0,2,4)],[z]*5))),1)] for z in range(2036,2126,8)]
hx,hz=np.arange(3432,3594.1,6.),np.arange(1770,2100.1,6.); HX,HZ=np.meshgrid(hx,hz); hill=np.round(at(G2,HX.ravel(),HZ.ravel()).reshape(HX.shape),1)
json.dump({'towers':towers,'bridges':out,'jump':{'run':run,'head':[3496.5,2139,round(float(at(G2,3496.5,2150)[0]),1),213.3],'hill':{'x':3432,'z':1770,'step':6,'nx':len(hx),'nz':len(hz),'h':[float(v) for v in hill.ravel()]}}},open(OUT+'landmarks.json','w'),separators=(',',':'),ensure_ascii=False)
print(len(towers),'towers',np.bincount([t[6] for t in towers]),os.path.getsize(OUT+'landmarks.json'),'B'); print([t for t in towers if t[7] in KNOWN]); print(out); print(run)
