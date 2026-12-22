// Shared airport pavement dimensions. Renderer, terrain surface classification
// and verge shading must agree; extending a visual slab alone leaves grass friction.
export const TAXIWAY_CONNECTORS=Object.freeze([-1450,-700,0,700,1450]);
export const HANGAR_APRON=Object.freeze({xMin:700,xMax:980,zMin:150,zMax:340});
// The parallel taxiway is A, its connectors A1 (west) to A5 (east, by the 27 threshold).
export const TAXIWAY_NAME='A';
export const TAXIWAY_Z=135;
export const connectorName=i=>`${TAXIWAY_NAME}${i+1}`;
// The edge of the terminal's canopy, in front of the glass: what a stand's nose must stay clear of
// (m south of the runway's centreline). The docking display stands there.
export const TERMINAL_Z=414;
