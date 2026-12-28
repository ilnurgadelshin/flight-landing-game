#!/usr/bin/env python3
"""Westhaven's town, farms, roads and waters: houses, barns, streets, driveways, paved yards, lawns, creeks and ponds: assets/scenery/country.json (read by
js/world/country.js). The houses between the airport and the approach to runway 27 are those of approach-buildings.json.

Houses: Microsoft Global ML Building Footprints (CDLA-Permissive-2.0), the file named in approach-buildings.json; streets:
U.S. Census Bureau TIGERweb (public domain); the colour of each roof: the USDA's aerial photographs (public domain), as
tools/prepare-fields.py fetches them into its folder. Storeys, roofs, driveways, yards and lawns are interpretations.

    pip install numpy opencv-python-headless shapely
    python3 tools/prepare-country.py /tmp/westhaven        (the folder of prepare-fields.py; what is missing is fetched)
"""
import gzip, json, math, os, sys, urllib.parse, urllib.request
import cv2
import numpy as np
import shapely
import shapely.ops
from shapely.geometry import LineString, MultiPolygon, Point, Polygon, box

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'); SCENERY = os.path.join(ROOT, 'assets', 'scenery')
R, LAT, LON = 6378137, 40.828, -77.615; SCALE = math.cos(math.radians(LAT))
TIGER = 'https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/%s/MapServer'; LAYERS = dict(Transportation=(2, 3, 6, 8), Hydro=(0, 1)); BOUNDS = '-77.765,40.748,-77.418,40.908'
AREA = (-12000, 16000, -8000, 8000)                                # x from, to, z from, to (m from the airport's middle)
OLD = box(-3500, -3800, 9900, 3800)                                 # where approach-buildings.json has the houses
AIRPORT = shapely.union_all([box(-2112, -592, 2112, 832), box(1488, -192, 3412, 192), box(-2800, -160, -1488, 160)])      # (with its approach lights)
NEAR = shapely.union_all([box(-9000, -1500, -3500, 1500), box(-7250, -3000, -3500, 620)])      # flown over low: with sheds, driveways and lawns everywhere, elsewhere only in the towns
HAVE = ('Upper Georges Valley Rd', 'Lower Georges Valley Rd')       # these are in approach-roads.json
KIND = dict(house=0, shed=1, shop=2, hall=3, spire=4, home=5, barn=6, silo=7)       # (home: one that came on wheels)
mercator = lambda lat: R * math.log(math.tan(math.pi / 4 + math.radians(lat) / 2))


def place(lon, lat): return (R * math.radians(lon) - R * math.radians(LON)) * SCALE, (mercator(LAT) - mercator(lat)) * SCALE


def fetched(folder, name, urls):
    file = os.path.join(folder, name)
    if not os.path.exists(file):
        os.makedirs(folder, exist_ok=True)
        with open(file, 'wb') as out: out.write(urls())
    return file


def ask(url):
    with urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'field-outlines/1.0'}), timeout=280) as r: return r.read()


def tiger(service):
    found = []
    for layer in LAYERS[service]:
        at = 0
        while True:
            q = dict(where='1=1', geometry=BOUNDS, geometryType='esriGeometryEnvelope', inSR=4326, outSR=4326, outFields='NAME,MTFCC', f='geojson', resultOffset=at, resultRecordCount=1000, geometryPrecision=6)
            page = json.loads(ask(f'{TIGER % service}/{layer}/query?' + urllib.parse.urlencode(q)))['features']; at += len(page)
            for f in page: f['properties']['layer'] = layer
            found += page
            if len(page) < 1000: break
    return json.dumps(found).encode()


# ---------------------------------------------------------------- houses
def footprints(folder, area):
    source = json.load(open(os.path.join(SCENERY, 'approach-buildings.json')))['source']; x0, x1, z0, z1 = area
    with gzip.open(fetched(folder, 'buildings.gz', lambda: ask(source)), 'rt') as lines:
        for line in lines:
            f = json.loads(line); g = f['geometry']
            if g['type'] != 'Polygon': continue
            x, z = place(*g['coordinates'][0][0][:2])
            if not (x0 < x < x1 and z0 < z < z1) or f['properties'].get('confidence', 1) < .7: continue
            p = shapely.make_valid(Polygon([place(*q[:2]) for q in g['coordinates'][0]]))
            if p.geom_type == 'Polygon' and p.area > 22 and not OLD.contains(p.centroid): yield p, f['properties'].get('height') or -1


def straightened(p):
    """As rectangles: one, or a main part and its wings; None if it is none of these. Each [corner, corner, corner, corner], the first side the long one."""
    frame = p.minimum_rotated_rectangle; c = np.array(frame.exterior.coords)[:4]; u = c[1] - c[0]; long = np.hypot(*u)
    if long < np.hypot(*(c[2] - c[1])): u = c[2] - c[1]
    u = u / np.hypot(*u); v = np.array([-u[1], u[0]]); to = lambda g: shapely.transform(g, lambda a: np.stack([a @ u, a @ v], 1)); back = lambda x, y: (u * x + v * y).tolist()
    whole = to(p); x0, y0, x1, y1 = whole.bounds; parts = []
    if whole.area > .86 * (x1 - x0) * (y1 - y0): parts = [(x0, y0, x1, y1)]
    else:
        # the largest box within it, then what is left
        rest, xs, ys = whole.buffer(.35, join_style='mitre'), *(sorted(set(round(q, 1) for q in a)) for a in np.array(whole.simplify(.8).exterior.coords).T)
        for _ in range(3):
            best = max(((b - a) * (d - e), a, e, b, d) for a in xs for b in xs if b - a > 2.4 for e in ys for d in ys if d - e > 2.4 and (rest.covers(box(a, e, b, d)))) if any(True for a in xs for b in xs if b - a > 2.4 for e in ys for d in ys if d - e > 2.4 and rest.covers(box(a, e, b, d))) else None
            if not best or best[0] < 14: break
            parts.append(best[1:]); rest = rest.difference(box(*best[1:]).buffer(-.2)).buffer(.01)
            if rest.geom_type == 'MultiPolygon': rest = max(rest.geoms, key=lambda q: q.area)
        if not parts or shapely.union_all([box(*q) for q in parts]).area < .8 * whole.area: return None
        a, b, c_, d = parts[0]
        # a wing reaches into the main part, so that its gable meets the other roof
        for i, (e, f, g, h) in enumerate(parts[1:], 1):
            if g - e < h - f or (f >= b and h <= d): parts[i] = (e, min(f, (b + d) / 2) if f > d - .8 else f, g, max(h, (b + d) / 2) if h < b + .8 else h)
            else: parts[i] = (min(e, (a + c_) / 2) if e > c_ - .8 else e, f, max(g, (a + c_) / 2) if g < a + .8 else g, h)
    out = []
    for e, f, g, h in parts:
        ring = [back(e, f), back(g, f), back(g, h), back(e, h)] if g - e >= h - f else [back(g, f), back(g, h), back(e, h), back(e, f)]
        out.append(ring)
    return out


def turned(ring):
    """So that (-dz, dx) of each side points out of the house, as js/alps/city.js has it."""
    s = sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(ring, ring[1:] + ring[:1])); return ring if s < 0 else [ring[1], ring[0], *ring[:1:-1]]


def turned8(ring): return ring if sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(ring, ring[1:] + ring[:1])) < 0 else ring[::-1]


class Photo:
    def __init__(self, folder): self.folder, self.open = os.path.join(folder, 'naip'), {}
    def colour(self, p):
        """The middle colour of a roof, red first."""
        x, z = p.centroid.coords[0]; key = (math.floor(x / 4000) * 4000, math.floor(z / 4000) * 4000)
        if key not in self.open:
            file = os.path.join(self.folder, f'{key[0]}_{key[1]}.jpg'); self.open[key] = cv2.imread(file) if os.path.exists(file) else None
            if self.open[key] is None and -4000 <= key[0] < 4000 and -4000 <= key[1] < 4000:       # (the bundled one has these)
                near = cv2.resize(cv2.imread(os.path.join(SCENERY, 'airport.webp')), (4000, 4000), interpolation=cv2.INTER_AREA); i, j = (key[0] + 4000) // 2, (key[1] + 4000) // 2; self.open[key] = near[j:j + 2000, i:i + 2000]
        image = self.open[key]
        if image is None: return [128, 124, 118]
        inner = p.buffer(-1.2) if p.buffer(-1.2).area > 12 else p; ring = np.array((max(inner.geoms, key=lambda q: q.area) if inner.geom_type == 'MultiPolygon' else inner).exterior.coords); a = np.round((ring - key) / 2 - .5).astype(np.int32); lo = np.maximum(a.min(0), 0); hi = np.minimum(a.max(0) + 1, image.shape[0])
        if (hi <= lo).any(): return [128, 124, 118]
        mask = np.zeros((hi[1] - lo[1], hi[0] - lo[0]), np.uint8); cv2.fillPoly(mask, [a - lo.astype(np.int32)], 1); return [int(v) for v in np.median(image[lo[1]:hi[1], lo[0]:hi[0]][mask > 0], 0)[::-1]]


def raised(p, h, roof, chance, country, town, d, farm=False):
    """A footprint as a building of one kind: that, its parts (kind, ring, eaves, rise, roof), and its rectangles if it is made of any. `h`: its height, if known; `d`: how far a main street is (m)."""
    size, pale, out = p.area, min(roof) > 150, []; frame = np.array(p.minimum_rotated_rectangle.exterior.coords); sides = sorted(np.hypot(*(frame[i + 1] - frame[i])) for i in (0, 1))
    kind = 'shed' if size < 62 else 'home' if sides[0] < 6.4 and sides[1] > 11 and size < 130 else 'house' if size < (330 if d < 60 else 560) and not (pale and size > 260 and not town) else 'shop' if d < 90 or (town and size < 1500) else 'hall'
    if size > 1500: kind = 'hall'
    if country and size >= 62 and kind != 'home': kind = 'house' if size < 270 else 'hall' if size > 1500 or sides[1] > 58 else 'barn'
    if kind == 'shop' and not pale and max(roof) < 120 and size < 700: kind = 'house'
    if farm: kind = 'barn'
    parts = straightened(p) if kind != 'shop' or size < 420 else None
    rise_of = lambda w: dict(shed=.30, home=.10, house=.40, hall=.16, shop=0, barn=.34)[kind] * w
    eaves = dict(shed=2.4, home=2.7, house=5.5 if (d < 45 and chance < .85) or h > 3.75 or chance < .28 else 2.9, hall=(3.4 if country else 5.2) + min(3, size / 900), barn=5.2 + 1.6 * chance, shop=4.4 if chance < .5 else 6.8)[kind]
    if parts:
        for i, ring in enumerate(parts):
            ring = turned(ring); w = math.dist(ring[1], ring[2]); low = eaves if i == 0 else max(2.4, eaves - (0 if chance < .5 else 2.4)); rise = 0 if w > 34 else min(rise_of(w), 6.5 if kind == 'barn' else 5.5)
            out.append((kind, ring, low, rise, roof))
    else:
        ring = turned([list(q) for q in p.simplify(.7).exterior.coords[:-1]])
        if len(ring) <= 24: out.append((kind, ring, eaves, 0 if kind in ('shop', 'hall') else 1.8, roof))
    return kind, out, parts, sides


def houses(folder, area, streets, taken):
    """[kind, x, z, eaves, rise, colour, then length, depth and turn (fifths of a degree) of a rectangle, or the corners from x, z]: lengths in decimetres."""
    photo, out, shapes, rng = Photo(folder), [], [], np.random.default_rng(77); main = shapely.union_all([LineString(r['p']) for r in streets if r['main'] and r['town']] or [Point(1e6, 0)]); centre = shapely.union_all([LineString(r['p']) for r in streets if r['town']] or [Point(1e6, 0)])
    big = []
    for p, h in sorted(footprints(folder, area), key=lambda q: q[0].centroid.x):
        if shapely.intersects(taken, p): continue
        country = centre.distance(p) > 90
        if p.area < 62 and country and not NEAR.contains(p.centroid): continue
        roof, size, chance = photo.colour(p), p.area, rng.random(); d = main.distance(p); town = centre.distance(p) < 60
        kind, found, parts, sides = raised(p, h, roof, chance, country, town, d)
        if not found: continue
        out += found; shapes += [Polygon(q[1]) for q in found] if parts else [p]
        if kind == 'barn' and size > 330 and chance < .62:           # a silo or two at its end
            a, b, c, e = map(np.array, (parts[0] if parts else p.minimum_rotated_rectangle.exterior.coords[:4])); u = (b - a) / math.dist(a, b); r = 2.5 + chance
            for k in range(1 + (chance < .2)):
                m = b + (c - b) * .3 + u * (r + .8 + k * (2 * r + .7)); silo = [(m + r * np.array([math.cos(q * math.pi / 4), math.sin(q * math.pi / 4)])).tolist() for q in range(8)]
                if not any(shapely.intersects(q, Polygon(silo)) for q in shapes[-6:]): out.append(('silo', turned8(silo), 11 + 7 * chance, 1.8, [150, 150, 146] if chance > .22 else [70, 88, 112])); shapes.append(Polygon(silo))
        if kind in ('house', 'shop') and 190 < size < 520 and sides[1] > 1.5 * sides[0] and town: big.append((d + 200 * (chance > .5), len(out) - (len(parts) if parts else 1), p))
    # churches: some of the larger houses by a main street, well apart, have a steeple
    towers = []
    for d, i, p in sorted(big, key=lambda q: q[0]):
        if len(towers) >= 14: break
        if any(p.distance(q) < (260 if len(towers) < 4 else 900) for q in towers): continue
        towers.append(p); kind, ring, eaves, rise, roof = out[i]; w = math.dist(ring[1], ring[2])
        if len(ring) != 4 or w < 6: towers.pop(); continue
        out[i] = ('house', ring, max(eaves, 5.6), max(rise, w * .55), roof); a, b, c, e = map(np.array, ring); end = (a + e) / 2; u = (b - a) / math.dist(a, b); v = (e - a) / math.dist(a, e); s = 2.1; m = end + u * 1.2
        out.append(('spire', turned([(m - u * s - v * s).tolist(), (m + u * s - v * s).tolist(), (m + u * s + v * s).tolist(), (m - u * s + v * s).tolist()]), 12.5, 8.5, [92, 96, 98]))
    return rows_of(out), shapes


def rows_of(out):
    rows = []
    for kind, ring, eaves, rise, roof in out:
        x, z = (sum(q[k] for q in ring) / len(ring) for k in (0, 1)); X, Z = round(x * 10), round(z * 10)
        colour = sum((min(255, v) >> 3) << s for v, s in zip(roof, (10, 5, 0))); row = [KIND[kind], X, Z, round(eaves * 10), round(rise * 10), colour]
        if len(ring) == 4 and abs(math.dist(ring[0], ring[2]) - math.dist(ring[1], ring[3])) < .3: rows.append(row + [round(math.dist(ring[0], ring[1]) * 10), round(math.dist(ring[1], ring[2]) * 10), round(math.degrees(math.atan2(ring[1][1] - ring[0][1], ring[1][0] - ring[0][0])) * 5) % 1800])
        else: rows.append(row + [v for q in ring for v in (round(q[0] * 10) - X, round(q[1] * 10) - Z)])
    return rows


def older(streets):
    """The houses of approach-buildings.json and approach-infill.json, raised as the new ones: [which of them (the second file's after the first's), then as in houses()]."""
    rng, rows = np.random.default_rng(78), []; centre = shapely.union_all([LineString(r['p']) for r in streets if r['town']] or [Point(1e6, 0)]); main = shapely.union_all([LineString(r['p']) for r in streets if r['main'] and r['town']] or [Point(1e6, 0)])
    listed = [b for name in ('approach-buildings', 'approach-infill') for b in json.load(open(os.path.join(SCENERY, name + '.json')))['buildings']]
    for i, b in enumerate(listed):
        p = shapely.make_valid(Polygon([(b['x'] + x, b['z'] + z) for x, z in b['outline']])); chance = rng.random()
        if p.geom_type != 'Polygon': p = max(getattr(p, 'geoms', [p]), key=lambda q: q.area)
        out = raised(p, b['height'], b['roof'], chance, centre.distance(p) > 90, centre.distance(p) < 60, main.distance(p), b.get('use') == 'farm')[1]
        if not out: ring = turned([list(q) for q in p.minimum_rotated_rectangle.exterior.coords[:4]]); out = [('house', ring, 2.9, 2, b['roof'])]
        rows += [[i, *row] for row in rows_of(out)]
    return rows


# ---------------------------------------------------------------- streets
def streets_of(folder, area):
    x0, x1, z0, z1 = area; frame = box(x0, z0, x1, z1); found = []
    for f in json.load(open(fetched(folder, 'roads.json', lambda: tiger('Transportation')))):
        kind = f['properties'].get('MTFCC'); lines = [f['geometry']['coordinates']] if f['geometry']['type'] == 'LineString' else f['geometry']['coordinates']
        if kind not in ('S1100', 'S1200', 'S1400', 'S1730', 'S1740', 'S1750', 'S1780'): continue
        name = f['properties'].get('NAME') or ''
        for line in lines:
            g = LineString([place(*q[:2]) for q in line]).intersection(frame).difference(AIRPORT)
            if name in HAVE and g.intersects(OLD): continue
            if OLD.contains(g) and kind not in ('S1100', 'S1200', 'S1400'): continue
            for part in getattr(g, 'geoms', [g]):
                if part.geom_type == 'LineString' and part.length > 12: found.append(dict(p=list(part.simplify(.6).coords), main=kind in ('S1100', 'S1200'), kind=kind, name=name))
    # short dead ends among the old houses are not always where the photographs have them, and a stub at the airport's fence leads nowhere
    ends = {}
    for r in found:
        for q in (r['p'][0], r['p'][-1]): ends[tuple(np.round(q))] = ends.get(tuple(np.round(q)), 0) + 1
    loose = lambda r: sum(ends[tuple(np.round(q))] < 2 for q in (r['p'][0], r['p'][-1])) > 0; fence = AIRPORT.buffer(3)
    return [r for r in found if not (LineString(r['p']).length < 320 and loose(r) and (OLD.contains(LineString(r['p'])) or fence.intersects(LineString(r['p']))))]


def by_hand():
    """The roads that are drawn by others, [width, line]: those of approach-roads.json and the lanes of the farms with grounds of their own."""
    sites = [json.load(open(os.path.join(SCENERY, 'valley-site.json'))), *json.load(open(os.path.join(SCENERY, 'approach-sites.json')))['sites']]
    return [(6.2, LineString(r['points'])) for r in json.load(open(os.path.join(SCENERY, 'approach-roads.json')))['roads'] if len(r['points']) > 1] + [(r['width'], LineString(r['points'])) for q in sites for r in q['streets'] if len(r['points']) > 1]


def once(streets, laid):
    """Each road once. The Census has some twice and three times, under each of their names, and the ones laid by hand again: what runs along a road already there goes, and what is left of it is led on to that road's middle."""
    order = sorted(streets, key=lambda r: (not r['main'], -LineString(r['p']).length)); lines = [g for _, g in laid] + [LineString(r['p']) for r in order]; tree = shapely.STRtree(lines); kept, left = [], {}
    ahead = lambda g, t: shapely.get_coordinates(shapely.line_interpolate_point(g, np.minimum(t + 2, g.length))) - shapely.get_coordinates(shapely.line_interpolate_point(g, np.maximum(t - 2, 0)))
    for n, r in enumerate(order, len(laid)):
        g = lines[n]; t = np.linspace(0, g.length, max(3, math.ceil(g.length / 3) + 1)); points = shapely.line_interpolate_point(g, t); u = ahead(g, t); u /= np.maximum(np.hypot(*u.T), 1e-6)[:, None]; beside, onto, wide = np.zeros(len(t), bool), np.full(len(t), -1), np.full(len(t), -1)
        for k in sorted(tree.query(g.buffer(16), 'intersects')):
            if k >= n: continue
            for near in ([lines[k]] if k < len(laid) else left.get(k, [])):
                reach = laid[k][0] / 2 + r['w'] / 2 + 1.5 if k < len(laid) else 3.5; at = shapely.line_locate_point(near, points); v = ahead(near, at); v /= np.maximum(np.hypot(*v.T), 1e-6)[:, None]
                off, along = shapely.distance(points, near), np.abs((u * v).sum(1)); hit = (off < reach) & (along > .9) & ~beside; beside |= hit; onto[hit] = k
                if k < len(laid): wide[(off < 15) & (along > .8)] = k
        # (a road laid by hand drifts away from the Census' by some metres: it is the same one till the two part)
        for step in (range(1, len(t)), range(len(t) - 2, -1, -1)):
            for i in step:
                b = i - 1 if step.step > 0 else i + 1
                if not beside[i] and beside[b] and wide[i] >= 0 and wide[i] == onto[b]: beside[i], onto[i] = True, onto[b]
        # (runs of either kind; a crossing is no run, and a stub between two of them no street)
        runs = []
        for i, b in enumerate(beside):
            if runs and runs[-1][0] == b: runs[-1][2] = i
            else: runs.append([bool(b), i, i])
        joined = []
        for q in runs:
            if q[0] and t[q[2]] - t[q[1]] < min(14, g.length * .6): q[0] = False
            if joined and joined[-1][0] == q[0]: joined[-1][2] = q[2]
            else: joined.append(q)
        if not any(q[0] for q in joined): kept.append(r); left[n] = [g]; continue
        for m, (gone, i, j) in enumerate(joined):
            if gone or t[j] - t[i] < 16: continue
            line = [list(q) for q in shapely.ops.substring(g, t[i], t[j]).coords]
            for end, other in ((0, m - 1), (-1, m + 1)):
                if not 0 <= other < len(joined): continue
                k = onto[joined[other][2] if end == 0 else joined[other][1]]; here = Point(line[end]); road = min([lines[k]] if k < len(laid) else left[k], key=here.distance); q = road.interpolate(road.project(here)); line.insert(0 if end == 0 else len(line), [q.x, q.y])
            left.setdefault(n, []).append(LineString(line)); kept.append(dict(r, p=line))
    return kept


# ---------------------------------------------------------------- water
BROAD = {'Penns Crk': 13, 'Sinking Crk': 7.5, 'Elk Crk': 7, 'Pine Crk': 6, 'Spring Crk': 6, 'Little Fishing Crk': 5.5, 'Muddy Crk': 5, 'Laurel Crk': 5, 'Potter Run': 4.5, 'Boal Gap Run': 4.5}        # metres; other named ones 3.6, the rest 2.4


def rounded(points, closed, times=2):
    """Corners cut, twice: water runs in curves."""
    p = np.array(points, float)
    for _ in range(times):
        a, b = (p, np.roll(p, -1, 0)) if closed else (p[:-1], p[1:]); q = np.stack([a * .75 + b * .25, a * .25 + b * .75], 1).reshape(-1, 2); p = q if closed else np.concatenate([p[:1], q, p[-1:]])
    return p


def waters(folder):
    """Creeks as (width, line), ponds and the river as polygons."""
    frame = box(AREA[0], AREA[2], AREA[1], AREA[3]); creeks, ponds = [], []; seen = box(-9000, -3600, 12000, 3600)
    for f in json.load(open(fetched(folder, 'water.json', lambda: tiger('Hydro')))):
        g, name = f['geometry'], f['properties'].get('NAME') or ''
        for part in [g['coordinates']] if g['type'] in ('LineString', 'Polygon') else g['coordinates']:
            if 'Line' in g['type']:
                line = LineString(rounded([place(*q[:2]) for q in part], False)).simplify(.7).intersection(frame).difference(AIRPORT)
                creeks += [(BROAD.get(name, 3.6 if name else 2.4), q) for q in getattr(line, 'geoms', [line]) if q.geom_type == 'LineString' and q.length > 60 and (name or q.intersects(seen))]
            else:
                p = shapely.make_valid(Polygon(rounded([place(*q[:2]) for q in part[0]][:-1], True), [rounded([place(*q[:2]) for q in r][:-1], True) for r in part[1:]])).simplify(.8).intersection(frame).difference(AIRPORT)
                ponds += [q for q in getattr(p, 'geoms', [p]) if q.geom_type == 'Polygon' and q.area > 300]
    wet = shapely.union_all(ponds); creeks = [(w, q) for w, g in creeks for q in getattr(g.difference(wet), 'geoms', [g.difference(wet)]) if q.geom_type == 'LineString' and q.length > 40]
    return creeks, ponds


def rings(g): return [[list(r.coords[:-1]) for r in (q.exterior, *q.interiors)] for q in getattr(g, 'geoms', [g]) if q.geom_type == 'Polygon' and q.area > 60]


def cells(g, size=500):
    """In squares, so that each is small and easily filled."""
    g = shapely.make_valid(g); out = []; x0, z0, x1, z1 = g.bounds
    for i in range(math.floor(x0 / size), math.ceil(x1 / size)):
        for j in range(math.floor(z0 / size), math.ceil(z1 / size)): out += rings(g.intersection(box(i * size, j * size, (i + 1) * size, (j + 1) * size)))
    return out


def flat(ring):
    """Decimetres, each point as its step from the one before."""
    p = np.round(np.array(ring) * 10).astype(int); return np.concatenate([p[:1], np.diff(p, axis=0)]).ravel().tolist()


def bridges(streets, laid, creeks, drives, built):
    """Where a road crosses a creek: the way it runs there, and on either side the stretch over the water where a railing
    can stand, clear of other roads, driveways and houses. Two roads side by side (the photographs' and the Census') share one."""
    ways = sorted([(0 if r['main'] else 2 if r['w'] <= 4 else 1, r['town'], r['w'] / 2, LineString(r['p'])) for r in streets] + [(1, False, w / 2, g) for w, g in laid], key=lambda r: (r[0], -r[2]))
    water, roads, paths, houses = shapely.STRtree([g for _, g in creeks]), shapely.STRtree([r[3] for r in ways]), shapely.STRtree(drives), built.buffer(.4); found = []
    def along(g, p):
        s = g.project(p); a, b = np.array(g.interpolate(max(0, s - 2)).coords[0]), np.array(g.interpolate(min(g.length, s + 2)).coords[0]); return (b - a) / (np.hypot(*(b - a)) or 1)
    for kind, town, half, g in ways:
        for c in water.query(g, 'intersects'):
            cross = g.intersection(creeks[c][1])
            for p in (q for q in getattr(cross, 'geoms', [cross]) if q.geom_type == 'Point'):
                at, u, v = np.array([p.x, p.y]), along(g, p), along(creeks[c][1], p); slant = abs(u[0] * v[1] - u[1] * v[0])
                if slant < .34 or any(np.hypot(*(at - f['at'])) < 11 and abs(u @ f['u']) > .9 for f in found): continue
                wet = shapely.union_all([creeks[k][1].buffer(creeks[k][0] / 2 + 1.4) for k in water.query(p.buffer(50), 'intersects')]); near = [ways[k] for k in roads.query(p.buffer(50), 'intersects')]; m = np.array([-u[1], u[0]]); sides = []
                for side in (-1, 1):
                    out = half + (2.75 if town and kind < 2 else .45)
                    for _, _, other, line in near:
                        q = line.interpolate(line.project(p)); aside = (np.array([q.x, q.y]) - at) @ m * side
                        if abs(along(line, q) @ u) > .97 and abs(aside) < 4.5 and q.distance(p) < 5: out = max(out, aside + other + .45)
                    base = at + m * side * out; line = LineString([base - u * 30, base + u * 30]); over = line.intersection(wet); parts = [q for q in getattr(over, 'geoms', [over]) if q.length > .5]
                    if not parts: sides.append((out, 0, 0)); continue
                    part = min(parts, key=lambda q: q.distance(Point(base))); t = [(np.array(q) - base) @ u for q in (part.coords[0], part.coords[-1])]; t = [min(t) - .8, max(t) + .8]
                    rail = LineString([base + u * t[0], base + u * t[1]]).difference(shapely.union_all([r[3].buffer(r[2] + .3) for r in near] + [drives[k].buffer(.3) for k in paths.query(line, 'intersects')] + [houses.intersection(p.buffer(45))]))
                    rail = max(getattr(rail, 'geoms', [rail]), key=lambda q: q.length); ends = sorted((np.array(q) - base) @ u for q in rail.coords) if rail.length > 2.4 and t[1] - t[0] < 42 else (0, 0); sides.append((out, (ends[0] + ends[1]) / 2, ends[1] - ends[0]))
                if any(s[2] for s in sides): found.append(dict(kind=kind, town=town, at=at, u=u, half=half, sides=sides))
    return [[f['kind'], int(f['town']), round(f['at'][0] * 10), round(f['at'][1] * 10), round(math.atan2(f['u'][1], f['u'][0]) * 900 / math.pi), round(f['half'] * 10), *(round(v * 10) for s in f['sides'] for v in s)] for f in found]


def main(folder):
    old = [Polygon([(b['x'] + x, b['z'] + z) for x, z in b['outline']]) for b in json.load(open(os.path.join(SCENERY, 'approach-buildings.json')))['buildings'] if len(b['outline']) > 2]; taken = shapely.union_all([shapely.make_valid(b).buffer(1) for b in old if not OLD.buffer(-60).contains(b)]); shapely.prepare(taken)
    streets = streets_of(folder, AREA); near = [p for p, _ in footprints(folder, AREA)] + old; tree = shapely.STRtree(near)
    for r in streets:
        g = LineString(r['p']); r['town'] = len(tree.query(g, 'dwithin', 38)) / max(1, g.length / 100) > 2.2
        r['w'] = 10.4 if r['main'] and r['town'] else 7.6 if r['main'] else 3.4 if r['kind'] == 'S1740' and not r['town'] else 4 if r['kind'] in ('S1730', 'S1740', 'S1750', 'S1780') else 6.6 if r['town'] else 5.8
    laid = by_hand(); every = streets; streets = once(streets, laid); print(len(every), 'streets', round(sum(LineString(r['p']).length for r in every) / 1000), 'km, each once:', len(streets), round(sum(LineString(r['p']).length for r in streets) / 1000), 'km')
    rows, shapes = houses(folder, AREA, every, taken); print(len(rows), 'parts of houses', {k: sum(r[0] == v for r in rows) for k, v in KIND.items()})
    asphalt = shapely.union_all([LineString(r['p']).buffer(r['w'] / 2) for r in streets] + [g.buffer(w / 2) for w, g in laid]); 
    # the older houses have the same about them, but for the farms with grounds of their own (approach-sites.json, valley-site.json)
    placed = shapely.MultiPoint([(p['x'], p['z']) for p in json.load(open(os.path.join(SCENERY, 'farm-sources.json')))['placements']]).buffer(38); shapely.prepare(placed); paved = asphalt.buffer(1); shapely.prepare(paved)
    olds = [b for b in map(shapely.make_valid, old) if b.geom_type == 'Polygon' and not placed.intersects(b)]; kinds = [r[0] for r in rows] + [KIND['house'] if b.area < 300 else KIND['barn'] for b in olds]; new = len(shapes); shapes = shapes + olds
    built = shapely.union_all([s.buffer(.4) for s in shapes] + [b.buffer(.4) for b in map(shapely.make_valid, old)]); shapely.prepare(built)
    # a lane from the road to a farm that stands back from it: the largest building first, those near it share it
    valley = [g for _, g in laid]
    ways = [LineString(r['p']) for r in streets] + valley; by_road, by_house, lanes = shapely.STRtree(ways), shapely.STRtree(shapes), []
    for i, s in sorted(enumerate(shapes), key=lambda q: -q[1].area):
        if kinds[i] in (1, 4, 7) or s.area < 90 or (i >= new and placed.distance(s) < 40): continue
        road = ways[by_road.nearest(s)]
        if not 55 < road.distance(s) < 330 or any(g.distance(s) < 55 for g in lanes): continue
        way = LineString([road.interpolate(road.project(s.centroid)), shapely.shortest_line(s, road.interpolate(road.project(s.centroid))).coords[0]])
        if any(k != i and shapes[k].distance(s) > 1 for k in by_house.query(way.buffer(1.5), 'intersects')): continue
        if i >= new and way.intersects(AIRPORT): continue
        lanes.append(way); streets.append(dict(p=list(way.coords), main=False, kind='lane', name='', town=False, w=3.2))
    # a way from the street to each house, beside it
    centre = shapely.union_all([LineString(r['p']) for r in streets if r['town']]); shapely.prepare(centre); fine = [NEAR.contains(s.centroid) or centre.distance(s) < 90 or (i >= new and s.centroid.x > 1500 and abs(s.centroid.y) < 2000) for i, s in enumerate(shapes)]
    drives, lines, tree = [], [LineString(r['p']) for r in streets if r['kind'] != 'S1730'] + valley, shapely.STRtree(shapes); street = shapely.STRtree(lines)
    for i, s in enumerate(shapes):
        if kinds[i] not in (0, 5) or not 50 < s.area < 340 or not fine[i]: continue
        k = street.nearest(s); line = lines[k]; c = s.centroid; at = line.interpolate(line.project(c)); d = s.distance(line)
        if not 5 < d < 60: continue
        u = np.array([c.x - at.x, c.y - at.y]); n = np.hypot(*u); u = u / n; v = np.array([-u[1], u[0]]); half = max(abs((np.array(q) - [c.x, c.y]) @ v) for q in s.exterior.coords) + 2.1
        for side in ((1, -1) if i % 2 else (-1, 1)):
            a = np.array(at.coords[0]) + v * half * side; way = LineString([a, a + u * min(n + 1, d + 9)]).buffer(1.6, cap_style='flat')
            if not way.intersects(built) and not way.intersects(AIRPORT): drives.append(way); break
    yards = shapely.union_all([s.buffer(15, join_style='mitre') for i, s in enumerate(shapes) if kinds[i] in (2, 3) and s.area > 260] + [s.buffer(10, join_style='mitre') for i, s in enumerate(shapes) if kinds[i] == 6]).difference(asphalt.buffer(1)).buffer(-3, join_style='mitre').buffer(3, join_style='mitre')
    lawns = shapely.union_all([s.buffer(36) for i, s in enumerate(shapes) if kinds[i] not in (3, 7) and fine[i]]).buffer(-17).simplify(2.5).difference(AIRPORT)
    creeks, ponds = waters(folder)
    note = dict(source='Microsoft Global ML Building Footprints (the file named in approach-buildings.json); U.S. Census Bureau TIGERweb roads and waters; roof colours from USDA NAIP photographs', license='CDLA-Permissive-2.0 (houses: CDLA-Permissive-2.0.txt); public domain (roads, waters, photographs)', modifications='Straightened into rectangles, storeys, roofs, steeples, driveways, yards and lawns interpreted',
                unit='decimetres east and south of the airport', kinds=list(KIND), houses='kind, x, z, eaves, rise of the roof, its colour (5 bits each), then length, depth and turn of a rectangle (fifths of a degree) or corners from x, z', streets='kind (0 main, 1 street, 2 lane), in town, width; its points, each as its step from the one before', paved='outline, holes', older='which building of approach-buildings.json, then approach-infill.json; then as the houses', bridges='kind of road, in town, x, z, the way it runs (900ths of half a turn), half its width; for its left and its right side how far out a railing stands, its middle along the road, its length (0: none)', creeks='width; its points, each as its step from the one before', ponds='outline, holes', area=[v * 10 for v in AREA])
    data = dict(houses=rows, streets=[[0 if r['main'] else 2 if r['w'] <= 4 else 1, int(r['town']), round(r['w'] * 10), *flat(r['p'])] for r in streets], drives=[flat(d.exterior.coords[:-1]) for d in drives], yards=[[flat(q) for q in p] for p in cells(yards)], lawns=[[flat(q) for q in p] for p in cells(lawns)],
                creeks=[[round(w * 10), *flat(g.coords)] for w, g in creeks], ponds=[[flat(q) for q in p] for g in ponds for p in rings(g)], bridges=bridges(streets, laid, creeks, drives, built), older=older(every))
    file = os.path.join(SCENERY, 'country.json')
    with open(file, 'w') as f: f.write(json.dumps(note)[:-1] + ''.join(f', "{k}": [\n' + ',\n'.join(json.dumps(o, separators=(',', ':')) for o in v) + '\n]' for k, v in data.items()) + '}\n')
    print({k: len(v) for k, v in data.items()}, os.path.getsize(file) // 1024, 'KB', len(gzip.compress(open(file, 'rb').read())) // 1024, 'KB on the way')


if __name__ == '__main__': main(sys.argv[1])
