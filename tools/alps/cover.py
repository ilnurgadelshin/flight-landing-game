# Where there is water, wood and town: one picture over the approach photograph's square (24 km), 5.9 m a pixel.
from dem import *
import duckdb,shapely
from PIL import ImageDraw,ImageFilter
CX,CZ,SIZE,PX=6000,0,24000,4096
def poly(g): return shapely.transform(shapely.from_wkb(bytes(g)),lambda a:np.stack(game(a[:,0],a[:,1]),1))
def draw(im,p,v):
    d=ImageDraw.Draw(im); f=lambda c:[((x-CX+SIZE/2)/SIZE*im.size[0],(z-CZ+SIZE/2)/SIZE*im.size[1]) for x,z in c]
    for q in getattr(p,'geoms',[p]):
        if q.geom_type!='Polygon': continue
        d.polygon(f(q.exterior.coords),fill=v)
        for h in q.interiors: d.polygon(f(h.coords),fill=0)
if __name__=='__main__':
    c=duckdb.connect(); X,Z=grid(CX,CZ,SIZE,SIZE,PX,PX); S=mosaic(2); G=mosaic(1); can=(sample(S,X,Z)-sample(G,X,Z)).astype(np.float32); have=~np.isnan(can)
    wat=Image.new('L',(PX*2,PX*2)); n=0
    for g,s,k in c.execute(f"SELECT g,subtype,class FROM '{D}ov_water.parquet' WHERE subtype IN ('river','water','pond','lake','reservoir','canal','human_made') AND ST_AsText(ST_GeomFromWKB(g)) LIKE '%POLYGON%'" if False else "SELECT g,subtype,class FROM 'ov_water.parquet'").fetchall():
        p=shapely.from_wkb(bytes(g))
        if 'Polygon' not in p.geom_type or k=='swimming_pool': continue
        p=poly(g)
        if p.area>250: draw(wat,p,255); n+=1
    wat=np.asarray(wat.resize((PX,PX),Image.BOX)); print('water polygons',n,'share',(wat>127).mean())
    bld=Image.new('L',(PX,PX))
    for (g,) in c.execute(f"SELECT g FROM '{D}ov_buildings.parquet'").fetchall(): draw(bld,poly(g).buffer(2),255)
    b=np.asarray(bld)>0; wood=Image.new('L',(PX,PX))
    for (g,) in c.execute(f"SELECT g FROM '{D}ov_cover.parquet' WHERE subtype='forest'").fetchall(): draw(wood,poly(g),255)
    f=np.where(have,(can>4)&~b,np.asarray(wood)>127); f=np.asarray(Image.fromarray((f*255).astype(np.uint8)).filter(ImageFilter.MedianFilter(3)))
    town=np.asarray(Image.fromarray((b*255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(14))).astype(float); town=np.clip(town*3.2,0,255)
    np.save(D+'canopy.npy',np.nan_to_num(can)); Image.fromarray(np.stack([wat,f,town.astype(np.uint8)],2)).save('cover.png'); print('wood',(f>127).mean(),'town',(town>90).mean())
