# The Inn valley's data (the Alps, `js/place.js`)

Python 3 with `numpy pillow pyproj tifffile duckdb shapely scipy`, Node with `sharp ktx2-encoder`. Downloads are kept in
`$ALPS_WORK` (default `./alps-work`, about 1.5 GB); the results go to `assets/alps/`. In this order:

| Script | From | Makes |
| --- | --- | --- |
| `wcs.py`, `wcs2.py` | Land Tirol: laser survey, ground and surface, 5 m and 0.5 m read at 2 m (WCS) | downloads |
| `osm.py` | Overture Maps (OpenStreetMap, Microsoft): buildings, water, streets, land cover | downloads |
| `heights.py` | the survey; AWS terrain tiles down the valley and beyond Tyrol | `heights.bin.gz` |
| `photos.py`, `photos.py strip-1 strip-2`, `photos.py close-1 .. close-7` | basemap.at orthophoto; Sentinel-2 cloudless 2016 beyond Austria | pictures (the strips only for the colours of roofs and trees; close: 0.4 m a pixel under the approach) |
| `cover.py` | water and land cover, tree heights from the survey | water, wood, town |
| `rails.py` (before `buildings.py`) | railways, tram lines, the funicular, ropeways; pylon heights from the survey | `rails.json` |
| `buildings.py` | outlines, heights and roofs from the survey, roof colours from the photograph | `buildings.bin.gz` |
| `roofs.py` (after `buildings.py`, `photos.py close-1 .. close-7`) | the sun of the photographs (`roofs.py sun`) and each roof's own colour under the approach | into `buildings.bin.gz` |
| `lines.py`, `slopes.py`, `forest.py` | streets; the woods on the mountainsides, a tree for each 14 m, and the relief (`slopes.py trees`, `slopes.py relief` for one of them; `relief-75.webp` from `$ALPS_WORK` is `relief.webp`); beside the approach each tree with its crown | `streets.json`, `woods.bin.gz`, `relief.webp`, `gardens.bin.gz` |
| `surfaces.py` | plaster, roof tiles, slate, bitumen, boards, asphalt and grass for the city's materials, from Poly Haven (CC0) | `surfaces.webp`, `surfaces.json` |
| `roads.py` (after `osm.py`, `roofs.py`) | streets, lanes and car parks with their bays beside the approach; the ground of the houses left out under its lights | `roads.json.gz` |
| `river.py` | OpenStreetMap's rivers and streams: the way of the current and the distance to the bank, every 10 m | `river.bin.gz` |
| `landmarks.py` | church towers found in the survey, the bridges, the ski jump's profile and its hill | `landmarks.json` |
| `far.py` (after `heights.py`, `photos.py`) | the valley 18 to 45 km out: OpenStreetMap's houses, streets and woods; heights by kind and size | `far-buildings.bin.gz`, `far-trees.bin.gz`, `far.json` |
| `compress.mjs <name> <quality> [width]` | the pictures | `.ktx2` for phones; `.webp` with sharp (quality 78, `-low`, `-preview`); `close-n 80 4096` with a `-low` of 1024 |

`geo.py` holds the frame: the runway's middle is 440 m east of Innsbruck's, so that a runway of 3,000 m clears the river,
and the valley is turned by 9° so that Innsbruck's runway (081°) lies along x.
