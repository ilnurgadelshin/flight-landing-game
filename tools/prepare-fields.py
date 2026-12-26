#!/usr/bin/env python3
"""Westhaven's fields as outlines, and where its woods are: assets/scenery/fields.json (read by js/world/fields.js).

The outlines are traced from the bundled aerial photographs (USDA NAIP, public domain) and, round those, from
the same survey at the USGS (https://imagery.nationalmap.gov): a field is a smooth area with an edge round it.
What grows on each is that of the USDA Crop Sequence Boundaries at the same place
(public domain, https://www.nass.usda.gov/Research_and_Science/Crop-Sequence-Boundaries/), whose own outlines
are too coarse to draw (30 m steps); they are read from the GeoParquet copy at source.coop. What is fetched is
kept in the folder named on the command line.

    pip install numpy scipy opencv-python-headless scikit-image shapely duckdb
    python3 tools/prepare-fields.py /tmp/westhaven
"""
import json, os, sys, time, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor
import cv2
import numpy as np
import shapely
from shapely.geometry import LineString, Polygon, box
from skimage.measure import regionprops
from skimage.segmentation import watershed

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
SCENERY = os.path.join(ROOT, 'assets', 'scenery')
CROPS = 'https://data.source.coop/fiboa/us-usda-cropland/us_usda_cropland.parquet'
STRETCH, CENTRE = 1.3215702, (-8640062.278, 4987004.710)      # the photographs' Web Mercator frame at 40.85 N
started = time.time()


def say(*what): print(f'{time.time() - started:6.1f} s ', *what, flush=True)


# ---------------------------------------------------------------- what grows where (USDA)
def albers(x, z):
    """Game metres to EPSG:5070, the crop map's frame."""
    mx, my, r = CENTRE[0] + np.asarray(x) * STRETCH, CENTRE[1] - np.asarray(z) * STRETCH, 6378137.0
    lon, lat = mx / r, 2 * np.arctan(np.exp(my / r)) - np.pi / 2
    f = 1 / 298.257222101; e2 = 2 * f - f * f; e = np.sqrt(e2)
    q = lambda p: (1 - e2) * (np.sin(p) / (1 - e2 * np.sin(p) ** 2) - 1 / (2 * e) * np.log((1 - e * np.sin(p)) / (1 + e * np.sin(p))))
    m = lambda p: np.cos(p) / np.sqrt(1 - e2 * np.sin(p) ** 2)
    p1, p2, p0, l0 = np.radians([29.5, 45.5, 23, -96])
    n = (m(p1) ** 2 - m(p2) ** 2) / (q(p2) - q(p1)); c = m(p1) ** 2 + n * q(p1)
    rho = lambda p: r * np.sqrt(c - n * q(p)) / n
    return rho(lat) * np.sin(n * (lon - l0)), rho(p0) - rho(lat) * np.cos(n * (lon - l0))


def crops(folder):
    cache = os.path.join(folder, 'crops.json')
    if not os.path.exists(cache):
        import duckdb
        gx, gz = (a.ravel() for a in np.meshgrid(np.linspace(X0 - 500, X1 + 500, 20), np.linspace(Z0 - 500, Z1 + 500, 12)))
        e, n = albers(gx, gz); oe, on = e.mean(), n.mean()
        terms = lambda e, n: np.stack([u ** i * v ** j for u, v in [((e - oe) / 1e4, (n - on) / 1e4)] for i in range(5) for j in range(5 - i)], 1)
        fit = np.linalg.lstsq(terms(e, n), np.stack([gx, gz], 1), rcond=None)[0]
        db = duckdb.connect(); db.execute('INSTALL httpfs; LOAD httpfs; INSTALL spatial; LOAD spatial;')
        rows = db.execute(f'''SELECT ST_AsWKB(geometry), "crop:name" FROM read_parquet('{CROPS}') WHERE bbox.xmin < {e.max()}
            AND bbox.xmax > {e.min()} AND bbox.ymin < {n.max()} AND bbox.ymax > {n.min()}''').fetchall()
        with open(cache, 'w') as out:
            json.dump([[name, shapely.to_wkt(shapely.transform(shapely.from_wkb(bytes(g)), lambda a: terms(a[:, 0], a[:, 1]) @ fit), rounding_precision=1)] for g, name in rows], out)
    return [(name, shapely.make_valid(shapely.from_wkt(g))) for name, g in json.load(open(cache))]


# ---------------------------------------------------------------- the photographs in one picture
X0, X1, Z0, Z1, M = -12000, 16000, -8000, 8000, 2           # metres; metres a pixel
INNER = box(-9900, -1000, -4000, 1000).union(box(-4000, -4000, 10000, 4000))        # where the bundled photographs are fine enough
MOST = 700000 // M ** 2                                        # pixels of one field: more is several, joined by their colour
NEAR = box(-9900, -4000, 10000, 4000)                         # what is flown over; the rest is seen from a kilometre and more
NAIP = 'https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPImagery/ImageServer/exportImage?'


def paste(picture, known, image, x0, z0, side):
    """Lays a square photograph over the picture."""
    n = int(round(side / M)); image = cv2.resize(image, (n, n), interpolation=cv2.INTER_AREA)
    i0, j0 = int(round((x0 - X0) / M)), int(round((z0 - Z0) / M)); a, b, c, d = max(0, i0), max(0, j0), min(picture.shape[1], i0 + n), min(picture.shape[0], j0 + n)
    if c <= a or d <= b: return
    picture[b:d, a:c] = image[b - j0:d - j0, a - i0:c - i0]; known[b:d, a:c] = 1


def around(folder, side=4000):
    """The survey's photographs round the bundled ones, in squares of 4 km."""
    def fetch(at):
        x, z = at; file = os.path.join(folder, 'naip', f'{x}_{z}.jpg'); left, top = CENTRE[0] + x * STRETCH, CENTRE[1] - z * STRETCH
        if not os.path.exists(file):
            ask = dict(bbox=f'{left},{top - side * STRETCH},{left + side * STRETCH},{top}', bboxSR=3857, imageSR=3857, size=f'{side // M},{side // M}', format='jpg', compressionQuality=92, renderingRule='{"rasterFunction": "NaturalColor"}', f='image')
            with urllib.request.urlopen(urllib.request.Request(NAIP + urllib.parse.urlencode(ask), headers={'User-Agent': 'field-outlines/1.0'}), timeout=120) as r: data = r.read()
            with open(file, 'wb') as out: out.write(data)
        return x, z, file
    os.makedirs(os.path.join(folder, 'naip'), exist_ok=True); squares = [(x, z) for x in range(X0, X1, side) for z in range(Z0, Z1, side)]
    with ThreadPoolExecutor(3) as pool: return [(x, z, cv2.imread(file)) for x, z, file in pool.map(fetch, [q for q in squares if not box(q[0], q[1], q[0] + side, q[1] + side).within(INNER)])]


def photographs(folder):
    picture = np.zeros(((Z1 - Z0) // M, (X1 - X0) // M, 3), np.uint8); known = np.zeros(picture.shape[:2], np.uint8); read = lambda f: cv2.imread(os.path.join(SCENERY, f))
    for x, z, image in around(folder): paste(picture, known, image, x, z, 4000)
    paste(picture, known, read('final-approach.webp'), 2000, -4000, 8000); paste(picture, known, read('airport.webp'), -4000, -4000, 8000)
    for t in json.load(open(os.path.join(SCENERY, 'detail', 'manifest.json')))['tiles']:
        image = read(f"detail/{t['id']}-low.webp"); g = round(16 / t['side'] * image.shape[0]); paste(picture, known, image[g:-g, g:-g], t['center'][0] - t['side'] / 2 + 16, t['center'][1] - t['side'] / 2 + 16, t['side'] - 32)
    return picture, known


# ---------------------------------------------------------------- outlines
def spread(light, w):
    mean = cv2.blur(light, (w, w)); return np.sqrt(np.maximum(cv2.blur(light * light, (w, w)) - mean * mean, 0))


def trace(picture, known, smooth, wide, least):
    """Areas without grain and the edges round them."""
    lab = cv2.cvtColor(picture, cv2.COLOR_BGR2LAB).astype(np.float32); light = lab[..., 0]; r5, r11 = spread(light, 5), spread(light, 11)
    calm = cv2.cvtColor(cv2.medianBlur(cv2.bilateralFilter(picture, 11, 30, 8), 5), cv2.COLOR_BGR2LAB).astype(np.float32); calm = cv2.GaussianBlur(calm, (0, 0), 1.2)
    edge = np.zeros(light.shape, np.float32)
    for k in range(3): edge = np.maximum(edge, np.hypot(cv2.Sobel(calm[..., k], cv2.CV_32F, 1, 0, ksize=3), cv2.Sobel(calm[..., k], cv2.CV_32F, 0, 1, ksize=3)) / 8 * (1 if k == 0 else 1.6))
    oval = lambda n: cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (n, n))
    straw = (calm[..., 0] > 118) & (calm[..., 1] > 127) & (calm[..., 2] > 140)         # (its rows show; no wood is as light)
    core = (((r5 < smooth) & (r11 < wide) & (edge < 1.5) | straw & (r5 < 12) & (r11 < 15) & (edge < 3)) & (known > 0)).astype(np.uint8)
    if least > 300: core = cv2.morphologyEx(core, cv2.MORPH_OPEN, oval(5))
    _, parts, stats, _ = cv2.connectedComponentsWithStats(core, connectivity=4); keep = stats[:, cv2.CC_STAT_AREA] > least; keep[0] = False
    seeds = np.where(keep[parts], parts, 0).astype(np.int32); grown = watershed(edge + r5 * .25, seeds, mask=cv2.dilate((seeds > 0).astype(np.uint8), oval(15)) > 0)
    top = grown.max() + 1; count = np.maximum(np.bincount(seeds.ravel(), minlength=top), 1); mean = np.stack([np.bincount(seeds.ravel(), weights=lab[..., k].ravel(), minlength=top) / count for k in range(3)], 1)
    grown[np.sqrt(((calm - mean[grown]) ** 2 * np.array([1, 2.2, 2.2])).sum(2)) > 17] = 0
    # neighbours of one colour with no edge between them are one field
    between = {}
    for dy, dx in ((0, 1), (1, 0)):
        a, b, e = grown[:grown.shape[0] - dy, :grown.shape[1] - dx], grown[dy:, dx:], edge[:grown.shape[0] - dy, :grown.shape[1] - dx]; q = (a != b) & (a > 0) & (b > 0)
        for i, j, v in zip(np.minimum(a[q], b[q]).tolist(), np.maximum(a[q], b[q]).tolist(), e[q].tolist()): between.setdefault((i, j), []).append(v)
    one, size = np.arange(top), np.bincount(grown.ravel(), minlength=top)
    def root(i):
        while one[i] != i: one[i] = one[one[i]]; i = one[i]
        return i
    for (i, j), v in sorted(between.items(), key=lambda q: np.mean(q[1])):
        a, b = root(i), root(j)
        soil = min(mean[a][1], mean[b][1]) > 128                 # (on ploughed land the wet and the dry are one field)
        if a != b and len(v) > 12 and np.mean(v) < (3.2 if soil else 2) and np.linalg.norm((mean[a] - mean[b]) * [1, 1.5, 1.5]) < (13 if soil else 7) and size[a] + size[b] < MOST: one[b] = a; size[a] += size[b]
    return np.array([root(i) for i in range(top)])[grown], r5


def outline(shape, x0, z0, straight):
    """A region's edge in metres: without the pixels' steps, its corners kept."""
    line = max(cv2.findContours(shape, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)[0], key=len)[:, 0].astype(float)
    n = len(line); wave = np.fft.fft(line[:, 0] + 1j * line[:, 1]) * np.exp(-(np.abs(np.fft.fftfreq(n)) * 5) ** 2 * 6); line = np.fft.ifft(wave)
    g = Polygon(np.stack([x0 + M * (line.real + .5), z0 + M * (line.imag + .5)], 1)).buffer(0).simplify(straight)
    return max(g.geoms, key=lambda a: a.area) if g.geom_type == 'MultiPolygon' else g


def fields_of(labels, rough, picture, least, straight, open_by):
    found = []
    for r in regionprops(labels):
        if r.area < least: continue
        y0, x0 = r.bbox[:2]; shape = np.pad(r.image.astype(np.uint8), 6); k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (open_by, open_by))
        shape = cv2.morphologyEx(cv2.morphologyEx(shape, cv2.MORPH_CLOSE, k), cv2.MORPH_OPEN, k); n, parts, stats, _ = cv2.connectedComponentsWithStats(shape)
        for i in range(1, n):
            if stats[i, cv2.CC_STAT_AREA] < least: continue
            part = (parts == i).astype(np.uint8); g = outline(part, X0 + M * (x0 - 6), Z0 + M * (y0 - 6), straight)
            if g.is_empty or g.geom_type != 'Polygon': continue
            y, x = np.nonzero(cv2.erode(part, np.ones((3, 3), np.uint8))); y, x = y + y0 - 6, x + x0 - 6; ok = (y >= 0) & (x >= 0) & (y < picture.shape[0]) & (x < picture.shape[1])
            if ok.sum() < 60: continue
            found.append(dict(g=g, colour=np.median(picture[y[ok], x[ok]], 0)[::-1], rough=float(np.median(rough[y[ok], x[ok]]))))
    return found


def cover(picture, known, fields, roads, houses, cell=20):
    """Every 20 m: 0 neither, 1 wood (dark and grainy; it was photographed without leaves), 2 field. As runs: what, how many."""
    lab = cv2.cvtColor(picture, cv2.COLOR_BGR2LAB).astype(np.float32); light = lab[..., 0]; grain, mean, red = spread(light, 11), cv2.blur(light, (11, 11)), cv2.blur(lab[..., 1], (11, 11))
    field, taken = np.zeros(light.shape, np.uint8), np.zeros(light.shape, np.uint8); at = lambda ring: [np.round((np.array(ring) - [X0, Z0]) / M - .5).astype(np.int32)]
    for g in fields: cv2.fillPoly(field, at(g.exterior.coords), 1)
    for r in roads: cv2.polylines(taken, at(r['points']), False, 1, 7)
    for b in houses: cv2.circle(taken, (int((b['x'] - X0) / M), int((b['z'] - Z0) / M)), 13, 1, -1)
    wood = (((grain > 6.6) & (mean < 104) & (red > 121.5)) | ((grain > 9) & (mean < 92))).astype(np.float32) * ((field | taken) == 0) * known
    wood = (cv2.GaussianBlur(wood, (0, 0), 5) > .55).astype(np.uint8); oval = lambda n: cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (n, n))
    wood = cv2.morphologyEx(cv2.morphologyEx(wood, cv2.MORPH_OPEN, oval(17)), cv2.MORPH_CLOSE, oval(11)) * ((field | taken) == 0)
    nx, nz = (X1 - X0) // cell, (Z1 - Z0) // cell; share = lambda a: cv2.resize(a.astype(np.float32), (nx, nz), interpolation=cv2.INTER_AREA)
    calm = cv2.medianBlur((share(wood) > .5).astype(np.uint8), 5); inner = np.zeros((nz, nx), np.uint8)       # (far away its edges need not be as exact)
    for g in INNER.geoms if INNER.geom_type == 'MultiPolygon' else [INNER]: cv2.fillPoly(inner, [((np.array(g.exterior.coords) - [X0, Z0]) / cell).astype(np.int32)], 1)
    kind = np.where(share(field) > .4, 2, np.where(inner > 0, share(wood) > .5, calm > 0).astype(int)).ravel(); change = np.flatnonzero(np.diff(kind)) + 1; starts = np.concatenate([[0], change]); lengths = np.diff(np.concatenate([starts, [kind.size]]))
    say('wooded', round(float((kind == 1).mean()), 3), 'of the map; runs', len(starts)); return dict(x=X0, z=Z0, cell=cell, nx=nx, nz=nz, runs=np.stack([kind[starts], lengths], 1).ravel().tolist())


def bank(g, width):
    """A strip as its two long sides, each with as many points: its rows follow them."""
    ring = np.array(g.exterior.coords[:-1]); frame = np.array(g.minimum_rotated_rectangle.exterior.coords); sides = np.diff(frame[:3], axis=0); along = ring @ sides[np.argmax(np.hypot(*sides.T))]
    a, b = sorted((int(np.argmin(along)), int(np.argmax(along)))); halves = LineString(ring[a:b + 1]), LineString(np.concatenate([ring[b:], ring[:a + 1]])[::-1])
    n = max(4, int(round(max(h.length for h in halves) / 22))); pair = [[h.interpolate(i / (n - 1), normalized=True).coords[0] for i in range(n)] for h in halves]
    return pair if Polygon(pair[0] + pair[1][::-1]).is_valid else None


def flat(ring):
    """Half metres, each point as its step from the one before."""
    p = np.round(np.array(ring) * 2).astype(int); return np.concatenate([p[:1], np.diff(p, axis=0)]).ravel().tolist()


def main(folder):
    os.makedirs(folder, exist_ok=True); grown = crops(folder); tree = shapely.STRtree([g for _, g in grown]); say(len(grown), 'mapped crops')
    picture, known = photographs(folder); say('photographs', picture.shape)
    labels, rough = trace(picture, known, 6.2, 8.6, 500); fields = fields_of(labels, rough, picture, 700, 3.2, 7); say(len(fields), 'fields')
    # the narrow strips ploughed along the slopes, which the wide look passes over
    covered = np.zeros(picture.shape[:2], np.uint8)
    for f in fields: cv2.fillPoly(covered, [np.round((np.array(f['g'].exterior.coords) - [X0, Z0]) / M - .5).astype(np.int32)], 1)
    labels, rough = trace(picture, known * (1 - covered), 8.5, 99, 90)
    strips = [f for f in fields_of(labels, rough, picture, 220, 2, 3) if (w := 2 * f['g'].area / f['g'].length) > 8 and f['g'].length / 2 / w > 5 and w < 42 and f['g'].area > 1600 and f['rough'] < 6.5]; say(len(strips), 'strips'); fields += strips
    # clear of roads, houses, the airfield
    lanes = [r for r in json.load(open(os.path.join(SCENERY, 'approach-roads.json')))['roads'] if len(r['points']) > 1]; roads = [LineString(r['points']).buffer(r['width'] / 2 + 2.5) for r in lanes]
    farms = json.load(open(os.path.join(SCENERY, 'approach-buildings.json')))['buildings']
    houses = [shapely.affinity.translate(Polygon(b['outline']), b['x'], b['z']).buffer(7, join_style='mitre') for b in farms if len(b['outline']) > 2 and X0 < b['x'] < X1]
    taken = shapely.union_all([shapely.make_valid(g) for g in roads + houses] + [box(-1880, -440, 1880, 680)]); shapely.prepare(taken)
    out, kinds, drawn, dropped = [], {}, [], []
    for f in sorted(fields, key=lambda f: -f['g'].area):
        g = shapely.make_valid(f['g']).difference(taken)
        for part in getattr(g, 'geoms', [g]):
            if part.geom_type != 'Polygon' or part.area < 1200: continue
            part = Polygon(part.exterior, [h for h in part.interiors if Polygon(h).area > 500]).simplify(1.2); far = not part.within(NEAR); part = part.simplify(2.6) if far else part; width = 2 * part.area / max(part.length, 1)
            if part.geom_type != 'Polygon' or width < 7 or part.length ** 2 / part.area > 260: dropped.append(part); continue
            strip = bank(part, width) if part.length / 2 / width > 7.5 and width < 48 and not part.interiors else None
            r, gr, b = f['colour']; bare = r > gr + 1; round_ = 4 * np.pi * part.area / part.length ** 2
            if strip is None and (part.area < (6000 if bare else 9000) or round_ < .12): continue          # (lawns, verges, corners)
            share = {}
            for i in tree.query(part, 'intersects'): name, a = grown[i]; share[name] = share.get(name, 0) + a.intersection(part).area
            crop = max(share, key=share.get) if share and sum(share.values()) > .3 * part.area else ''
            if not crop and (part.area < 20000 or not part.within(INNER)): continue            # (clearings in the woods; farther out also quarries, ponds, car parks)
            hay = 'Hay' in crop or 'Alfalfa' in crop
            kind = (1 if crop in ('Winter Wheat', 'Oats', 'Barley', 'Triticale', '') or 'Hay' in crop else 0 if crop == 'Soybeans' else 5) if bare else 3 if hay else 4 if crop in ('Grass/Pasture', '') or 'Developed' in crop else 2
            box_ = np.array(part.minimum_rotated_rectangle.exterior.coords); sides = np.diff(box_[:3], axis=0); long = sides[np.argmax(np.hypot(*sides.T))]; angle = np.degrees(np.arctan2(long[1], long[0])) % 180
            entry = dict(k=kind, a=round(angle), c=[int(v) for v in f['colour']])
            if strip: entry['s'] = [flat(side) for side in strip]
            else:
                edge = shapely.geometry.polygon.orient(part); within = part.buffer(-9, join_style='mitre', mitre_limit=2).simplify(1.5)
                entry['p'] = [flat(ring.coords[:-1]) for ring in (edge.exterior, *edge.interiors)]
                if far: entry['f'] = 1
                else: entry['i'] = [[flat(ring.coords[:-1]) for ring in (q.exterior, *q.interiors)] for q in map(shapely.geometry.polygon.orient, getattr(within, 'geoms', [within])) if not q.is_empty and q.area > 60]
            out.append(entry); drawn.append(part); kinds[kind] = kinds.get(kind, 0) + part.area / 1e4
    say('of an odd shape and left out:', [(round(g.area / 1e4), *map(round, g.representative_point().coords[0])) for g in dropped if g.area > 40000], 'hectares, where')
    say(len(out), 'fields written,', sum('s' in f for f in out), 'of them strips; hectares by kind', {k: round(v) for k, v in sorted(kinds.items())})
    woods = cover(picture, known, drawn, lanes, farms)
    note = dict(source='Outlines traced from the USDA NAIP photographs beside this file; crops: USDA NASS Crop Sequence Boundaries', license='Public domain',
                kinds=['tilled', 'straw stubble', 'young grain', 'mown hay', 'pasture', 'maize stubble'], unit='half metres east and south of the airport; each point as its step from the one before', p='outline, holes', i='the same 9 m further in', f='1: seen only from far away, without it', s='the two long sides of a strip', cover=woods)
    with open(os.path.join(SCENERY, 'fields.json'), 'w') as f: f.write(json.dumps(note)[:-1] + ', "fields": [\n' + ',\n'.join(json.dumps(o, separators=(',', ':')) for o in out) + '\n]}\n')
    say(os.path.getsize(os.path.join(SCENERY, 'fields.json')) // 1024, 'KB')


if __name__ == '__main__': main(sys.argv[1])
