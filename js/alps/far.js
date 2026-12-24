// The valley where the long approach begins, 18 to 45 km out (tools/alps/far.py): its towns, its churches, its woods, its lamps
// and the cars on its motorway. The same houses and trees as beside the airport, but seen from a thousand metres up: no small
// parts, no shadows of their own. Heights are likely ones, by a house's kind and size: the laser survey used here ends before.
import { readBuildings } from './city.js';
import { gunzip } from './heights.js';

let lines = null;
/** Its church towers, streets and roads: { towers, streets, ways }. */
export const farLines = () => (lines ??= fetch(new URL('../../assets/alps/far.json', import.meta.url)).then((r) => { if (!r.ok) throw new Error(`far.json: HTTP ${r.status}`); return r.json(); }));

/** After the city, its woods and its landmarks: the same three go on down the valley. */
export async function addFarValley(world) {
  const [houses, woods, { towers }] = await Promise.all([readBuildings('far-buildings.bin.gz'), gunzip('far-trees.bin.gz'), farLines()]), { city, forest, landmarks } = world.alps;
  await city.extend(houses, 'Far houses'); await forest.extend(new Int16Array(woods.buffer, woods.byteOffset, woods.length / 2)); landmarks.extend(towers);
  world.alps.far = { houses: houses.n, trees: woods.length / 8, towers: towers.length };
}
