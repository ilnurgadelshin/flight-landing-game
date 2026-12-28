// A continuous photographed region, with nested resolution around the airfield.
// All imagery is bundled: flying never calls a map service or needs an API key.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { TERRAIN } from '../physics/terrain.js';
import { makeGroundTexture } from './textures.js';
import { addWoodland } from './woodland.js';
import { addApproachBuildings } from './approach-buildings.js';
import { addApproachRoads } from './approach-roads.js';
import { GROUND_DETAIL_GLSL, groundDetailUniforms, loadGroundDetail } from './ground-detail.js';
import {addGroundCover} from './ground-cover.js';
import {CORRIDOR_GLSL,corridorUniforms,loadApproachCorridor} from './approach-corridor.js';
import {GROUND_MATERIAL_GLSL,groundMaterialUniforms,loadGroundMaterials} from './ground-materials.js';
import {AIRPORT_GROUND_GLSL,DULL_GLSL,ROUGH_GRASS} from './airport-ground.js';
import {detailPavement,wearTexture} from './pavement.js';
import {addNightLights} from './night-lights.js';
import {addCars} from './cars.js';
import {compressedPhotos} from './compressed-photos.js';
import {addHillWoods,groundWeave,wooded} from './west-hills.js';
import {ROOF} from '../alps/wild.js';
import {addFields} from './fields.js';
import { addCountry } from './country.js';
import { landCorner } from './scenery-ground.js';
import {addLeafyTrees,addWoodShade} from './leafy-trees.js';

const source = (name) => new URL(`../../assets/scenery/${name}.${/^(region|approach|airport|final-approach)(-low|-preview)?$/.test(name)?'webp':'jpg'}`, import.meta.url).href;

export function buildLandscape(world) {
  const low = world.lowDetail || world.quality === 'low';
  world.groundLowDetail=low;
  const fallback = makeGroundTexture(world.maxAniso);
  const uniforms = world.groundUniforms = {
    uRegion: { value: fallback }, uApproach: { value: fallback }, uAirport: { value: fallback }, uFinal: {value:fallback},
    uGrass: { value: fallback }, uGrassPhoto: { value: fallback }, uWeave: { value: 0 }, uWeaveReach: { value: world.quality === 'low' ? 0 : 1 }, uSurfaceDetail:{value:1},
    uGroundSun: { value: new THREE.Vector2(0, 1) }, uReady: { value: 0 }, uWet: { value: 0 }, uAlbedo: { value: 0.82 },
    ...groundDetailUniforms(fallback),
    ...corridorUniforms(fallback),
    ...groundMaterialUniforms(),
  };
  world.groundTex = fallback;
  const material = world.groundMat = new THREE.MeshStandardMaterial({ map: fallback, roughness: 1, polygonOffset: world.plainDepth, polygonOffsetUnits: 4 });   // (under everything laid on it)
  const base = THREE.Material.prototype.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    base.call(material, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute float wooded; varying vec2 vGroundXZ; varying float vGroundY, vWooded;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGroundXZ = position.xz; vGroundY = position.y; vWooded = wooded;')
      .replace('#include <logdepthbuf_vertex>', `#include <logdepthbuf_vertex>
        #ifndef USE_LOGARITHMIC_DEPTH_BUFFER
          vec4 further = projectionMatrix * vec4(mvPosition.xyz * 1.003, 1.0); gl_Position.z = further.z / further.w * gl_Position.w;
        #endif`);
    // The land gives way to all that lies on it: 0.3 % of the distance further off, in depth alone (as much as
    // 25 cm of height at a mile on an approach, a centimetre from a taxiing flight deck). On final a pixel spans
    // over 100 m of ground, and a chip rounds within it: grass showed through the runway, 7 cm above it.
    shader.fragmentShader = shader.fragmentShader.replace('#include <logdepthbuf_fragment>', `#include <logdepthbuf_fragment>
      #ifdef USE_LOGARITHMIC_DEPTH_BUFFER
        gl_FragDepth += 2.7e-4;
      #endif`).replace('#include <common>', `#include <common>
      varying vec2 vGroundXZ; varying float vGroundY, vWooded; uniform vec2 uGroundSun;
      uniform sampler2D uRegion, uApproach, uAirport, uFinal, uGrass;
      uniform float uReady, uWet, uAlbedo, uSurfaceDetail, uWeave, uWeaveReach;
      // (how light the grass is: its root is kept, the finer steps where it is dark)
      ${GROUND_DETAIL_GLSL}
      ${CORRIDOR_GLSL}
      ${GROUND_MATERIAL_GLSL}
      ${AIRPORT_GROUND_GLSL}${ROUGH_GRASS}
      vec2 aerialUV(vec2 center, float span) { return (vGroundXZ-center)*vec2(1.0,-1.0)/span+0.5; }
      float coverage(vec2 uv) { return 1.0-smoothstep(0.43,0.49,max(abs(uv.x-0.5),abs(uv.y-0.5))); }
      // One photograph under the sharper ones already laid: read only where some of it still shows.
      void under(inout vec3 land,inout float open,sampler2D photo,vec2 uv,float mask,vec2 dx,vec2 dy,float span){
        if(open*mask<.004)return;
        land+=textureGrad(photo,uv,dx*vec2(1.,-1.)/span,dy*vec2(1.,-1.)/span).rgb*open*mask;open*=1.-mask;
      }
    `).replace('#include <map_fragment>', `
      vec2 region = aerialUV(vec2(16000.0,0.0),80000.0);
      vec2 approach = aerialUV(vec2(5000.0,0.0),24000.0);
      vec2 airportUV = aerialUV(vec2(0.0),8000.0);
      vec2 finalUV = aerialUV(vec2(6000.0,0.0),8000.0);
      vec2 groundDx=dFdx(vGroundXZ),groundDy=dFdy(vGroundXZ);
      vec3 land=vec3(0.);float open=1.;
      detailTile(land,open,uDetail3,uDetailRect3,vGroundXZ,groundDx,groundDy);
      detailTile(land,open,uDetail2,uDetailRect2,vGroundXZ,groundDx,groundDy);
      detailTile(land,open,uDetail1,uDetailRect1,vGroundXZ,groundDx,groundDy);
      detailTile(land,open,uDetail0,uDetailRect0,vGroundXZ,groundDx,groundDy);
      under(land,open,uAirport,airportUV,coverage(airportUV),groundDx,groundDy,8000.);
      under(land,open,uFinal,finalUV,coverage(finalUV),groundDx,groundDy,8000.);
      under(land,open,uApproach,approach,coverage(approach),groundDx,groundDy,24000.);
      under(land,open,uRegion,region,1.,groundDx,groundDy,80000.);
      land*=vec3(.96,1.05,.92);                 // (photographed in a dry month)
      vec3 surveyedAlbedo=land;
      // Uneven rough grass margins blend the maintained airfield into real fields.
      float margin=sin(vGroundXZ.x*.024)*8.0+sin(vGroundXZ.y*.035)*6.0;
      float airfield = (1.0-smoothstep(1590.0,1840.0,abs(vGroundXZ.x)+margin)) *
                      (1.0-smoothstep(330.0,530.0,abs(vGroundXZ.y-120.0)+margin));
      // Ground detail remains visible on short final; mowing is very subtle at distance.
      float nearGround = 1.0-smoothstep(500.0,2200.0,length(vViewPosition));
      // Keep the photo's field boundaries and colour; reconstruct the missing small
      // surface frequencies from the bundled scan, fading before they can shimmer.
      float green=max(0.0,land.g-(land.r+land.b)*.5);
      float vegetation=smoothstep(.006,.032,green);
      float soil=smoothstep(.008,.05,land.r-land.b)*(1.0-smoothstep(.0,.025,land.g-land.r));
      float surfaceMask=max(vegetation,soil*.65)*(1.0-smoothstep(.22,.40,max(land.r,max(land.g,land.b))));
      float closeSurface=(1.0-smoothstep(90.0,650.0,length(vViewPosition)))*uSurfaceDetail;
      vec3 cover=corridorCover(vGroundXZ);
      vec2 cell=max(abs(groundDx),abs(groundDy));float texel=max(cell.x,cell.y);
      float coverTotal=dot(cover,vec3(1.0)),grain=1.,sward=uWeave*(airfield*uReady<1.?1.-clamp(cover.b,0.,1.):0.)*(1.-smoothstep(6.,26.,texel))*max(uWeaveReach*smoothstep(8000.,7600.,abs(vGroundXZ.y))*smoothstep(14000.,13600.,abs(vGroundXZ.x-2000.)),step(-3900.,vGroundXZ.x)*step(vGroundXZ.x,9900.)*step(abs(vGroundXZ.y),3950.));   // (with the simple graphics only over the fine photographs)
      if(closeSurface>.001&&airfield*uReady<1.&&sward<.95){       // (the turf goes over it on the airfield, the rough grass below on most of the land)
        const mat2 turned=mat2(.8,-.6,.6,.8);
        // (6 m repeat in rows from the air: farther than a hundred metres two larger sizes take over, across each other)
        float weave=smoothstep(70.,190.,length(vViewPosition));float scanned=0.;
        if(weave<.999){
          float fineGrass=grassAt(vGroundXZ/6.0,groundDx/6.,groundDy/6.);
          float rotatedGrass=grassAt(turned*vGroundXZ/10.7+vec2(.37,.61),turned*groundDx/10.7,turned*groundDy/10.7);
          scanned=mix(fineGrass,rotatedGrass,.38);
        }
        if(weave>.001){
          const mat2 across=mat2(.545,-.839,.839,.545);
          scanned=mix(scanned,.5*(grassAt(vGroundXZ/23.,groundDx/23.,groundDy/23.)+grassAt(across*vGroundXZ/37.+.31,across*groundDx/37.,across*groundDy/37.)),weave);
        }
        grain=clamp(scanned*7.5,.45,1.75);
      }
      land*=mix(1.0,grain,surfaceMask*closeSurface*.82);
      // Replace photographed forest crowns with a floor beneath the planted trees.
      // Open fields retain more surveyed crop/soil variation at approach distance;
      // a constant cover colour otherwise erases the detail the tiles provide.
      if(coverTotal>.001){
        float coverReach=1.0-smoothstep(1300.0,3200.0,length(vViewPosition));
        float fieldVariation=.96+.06*sin(vGroundXZ.x*.031+sin(vGroundXZ.y*.013))*.5+.04*cos(vGroundXZ.y*.047);
        // Strong, distant scan grain reads as tiled checks across open fields.
        // Retain the scanned relief near the eye, fading before its repetition resolves.
        float fieldGrain=mix(1.0,clamp(grain,.65,1.35),.35*(1.0-smoothstep(100.0,650.0,length(vViewPosition))));
        float fieldPhoto=mix(.25,.60,smoothstep(80.0,500.0,length(vViewPosition)));
        vec3 meadow=mix(vec3(.105,.145,.056)*fieldVariation,surveyedAlbedo,fieldPhoto)*fieldGrain;
        vec3 stubble=mix(vec3(.195,.153,.084)*fieldVariation,surveyedAlbedo,fieldPhoto)*fieldGrain;
        vec3 floorCover=vec3(.052,.070,.029)*fieldVariation*fieldGrain;
        // Retain the aerial photograph's broad light/shade between distant
        // crowns. A constant forest floor becomes a smooth green sheet where
        // the bounded tree pool (especially low quality) cannot close the canopy.
        float forestVariation=clamp(dot(surveyedAlbedo,vec3(.2126,.7152,.0722))*8.0,.45,1.65);
        floorCover*=mix(1.0,forestVariation,.8*smoothstep(180.0,900.0,length(vViewPosition)));
        vec3 reconstructed=(meadow*cover.r+stubble*cover.g+floorCover*cover.b)/max(.001,coverTotal);
        land=mix(land,reconstructed,coverTotal*coverReach*.86);
      }
      // What the photographs do not hold far out: the ridges are forest from the foot up (taken without leaves
      // they were bare brown hills), and the fields have trees, tracks and patches. Each size of it fades
      // before it is smaller than a pixel. (Noise is the dearest thing here: none of it where its result is nothing,
      // which is below the ridges' feet, on the airfield, whose turf goes over it, and past the reach of a size.)
      float wild=airfield*uReady<1.?clamp(1.-cover.r-cover.g-cover.b*(1.-smoothstep(.4,.7,vWooded)),0.,1.):0.,ridge=0.;
      vec2 roofTilt=vec2(0.);
      if(vWooded>.02&&wild*uReady>.0)ridge=smoothstep(.34,.62,vWooded+.34*(airportPatch(vGroundXZ*.011+5.)-.5))*wild*uReady;
      if(ridge>.01){
        // (the roof of a wood: its crowns, each with the way it faces, js/alps/wild.js; the far ridges have its stands only)
        // (a slope across a valley is seen flat: a pixel is long on it, not wide, and its crowns are still there to see)
        float span=sqrt(length(groundDx)*length(groundDy)),fine=(1.-smoothstep(5.5,15.,span))*uWeave,middle=1.-smoothstep(14.,60.,span);
        vec3 crowns=vec3(.37,.502,.502);
        if(fine>0.)crowns=mix(crowns,textureGrad(uGrass,vGroundXZ/${ROOF}.,groundDx/${ROOF}.,groundDy/${ROOF}.).gba,fine);
        roofTilt=(crowns.gb-.502)*1.9*ridge;
        float stands=airportPatch(vGroundXZ*.0173+2.7),slopes=airportPatch(vGroundXZ*.0042+8.1);
        vec3 forest=mix(vec3(.026,.046,.018),vec3(.052,.064,.021),clamp(stands*.6+slopes*.7-.2,0.,1.));
        // (each crown a little lighter or darker than the next, as the trees that stand on it nearer by: from the picture's own smaller ones, so that it is still in flight)
        float own=.37;if(fine>.01)own=textureLod(uGrass,mat2(.73,-.68,.68,.73)*vGroundXZ/${(ROOF*2.6).toFixed(1)},log2(max(1.,(span+texel)*${(256/(ROOF*2.6)).toFixed(3)}))).g;
        forest*=(.40+1.25*crowns.r)*1.62*(1.+middle*.55*(stands-.5))*(1.+fine*.95*(own-.37));
        land=mix(land,forest,ridge*.92);
      }
      // The rough land between the fields (js/world/fields.js), blurred in the photographs where it is seen flat: they keep
      // their broad light and dark, their tracks and yards; the grass itself, short and tall, green and dry, is the scan's in three sizes.
      float roughland=sward*(1.-ridge);
      if(roughland>.01){
        // (what is paved is a pale smear in the photographs: drives, yards and lanes are drawn, js/world/country.js)
        vec3 calm;float plain=.24;
        if(vGroundXZ.x>-3900.&&vGroundXZ.x<9900.&&abs(vGroundXZ.y)<3900.)calm=vGroundXZ.x<3950.?textureGrad(uAirport,airportUV,vec2(.0036,0.),vec2(0.,.0036)).rgb:textureGrad(uFinal,finalUV,vec2(.0036,0.),vec2(0.,.0036)).rgb;
        else{                               // (farther out the coarser photographs, as they are laid)
          plain=.3;
          float wider=coverage(approach);calm=vec3(0.);
          if(wider>0.)calm+=textureGrad(uApproach,approach,vec2(.0012,0.),vec2(0.,.0012)).rgb*wider;
          if(wider<1.)calm+=textureGrad(uRegion,region,vec2(.0005,0.),vec2(0.,.0005)).rgb*(1.-wider);
        }
        calm*=vec3(.96,1.05,.92);
        float lit=dot(calm,vec3(.3,.59,.11)),here=dot(surveyedAlbedo,vec3(.3,.59,.11));
        float made=smoothstep(.045,.12,here-lit)+smoothstep(.20,.30,lit);          // (roads, roofs, yards, bare soil stay as they are)
        roughland*=1.-clamp(made,0.,1.)*plain;
        if(roughland>.01){
        vec3 grown=roughGrass(vGroundXZ,groundDx,groundDy,texel,lit,0.);
        land=mix(land,grown,roughland*.92);
        }
      }
      // Farther off, where a pixel is longer than a tussock, the photographs alone were left: taken in April, a beige land round a green
      // one. What grows there is as green as here: the mean of that same grass by the picture's own light and dark, without its tufts.
      // (Outside the stretch that has its fields drawn, js/world/fields.js, they are in the picture: there half of its colour stays.)
      float laid=smoothstep(8000.,7600.,abs(vGroundXZ.y))*smoothstep(14000.,13600.,abs(vGroundXZ.x-2000.)),beyond=(1.-ridge)*(airfield*uReady<1.?1.-clamp(cover.b,0.,1.):0.)*mix(.55,1.,laid)*(1.-clamp(sward,0.,1.))*uReady*uWeave;
      if(beyond>.01){
        float lit=dot(land,vec3(.3,.59,.11));
        beyond*=1.-smoothstep(.24,.42,lit)*.6;                                     // (roofs, quarries, snow-white greenhouses)
        land=mix(land,vec3(.125,.129,.051)*(.50+lit*5.6)*(.90+.20*airportPatch(vGroundXZ*.0061+41.)),beyond*.88);
      }
      float distant=smoothstep(700.,2200.,length(vViewPosition))*(1.-ridge)*(1.-roughland)*wild;
      if(distant>.01){
        float fine=1.-smoothstep(5.,18.,texel),middle=1.-smoothstep(20.,80.,texel);
        if(middle>0.)land*=1.+distant*middle*.20*(airportPatch(floor(mat2(.82,.57,-.57,.82)*vGroundXZ/vec2(210.,140.))*7.3)-.5);
        if(fine>0.){
          float clumps=smoothstep(.70,.80,airportPatch(vGroundXZ*.041+17.));
          if(clumps>0.)land=mix(land,vec3(.050,.072,.030),clumps*smoothstep(.35,.62,airportPatch(vGroundXZ*.0052+4.))*distant*fine*.75);
        }
      }
      surfaceMask=max(surfaceMask,coverTotal);
      if(airfield>.001){
        // the scan's tufts without its colour, which has more red than green
        // (three sizes across each other, from the picture's own smaller ones where they are farther off: tufts a hand, a step and a car
        // wide. They are what rushes past in the last seconds before touchdown; one size alone repeated in rows from the air)
        const mat2 skew=mat2(.6,.8,-.8,.6),turn=mat2(.77,-.64,.64,.77);
        float span=sqrt(length(groundDx)*length(groundDy)),hand=span<1.?mix(grassAt(vGroundXZ/9.,groundDx/9.,groundDy/9.)*7.5,1.,smoothstep(.4,1.,span)):1.;
        float stride=span<4.?mix(grassAt(skew*vGroundXZ/31.,skew*groundDx/31.,skew*groundDy/31.)*7.5,1.,smoothstep(2.,4.,span)):1.,wide=span<16.?mix(grassAt(turn*vGroundXZ/127.,turn*groundDx/127.,turn*groundDy/127.)*7.5,1.,smoothstep(8.,16.,span)):1.;
        float broad=airportPatch(vGroundXZ*.0137+3.1)+.6*airportPatch(vGroundXZ*.043+9.7),dry=clamp(.42+.42*(wide-1.)+.28*(stride-1.)+.22*(broad-.8),0.,1.);
        vec3 turf=mix(vec3(.068,.112,.034),vec3(.136,.148,.058),dry)*clamp(.52+.48*hand,.5,1.6)*clamp(.50+.50*stride,.5,1.5)*clamp(.52+.48*wide,.55,1.45)*(.88+.15*broad);
        turf=airportTurf(turf,vGroundXZ,1.-smoothstep(1000.,2200.,length(vViewPosition)));
        land=mix(land,turf,airfield*uReady);
      }
      // Only reviewed land cover and maintained turf receive classified scans.
      // Missing/failed scans retain the original photographic surface intact.
      float groundLayer=cover.b>max(cover.r,cover.g)?2.0:cover.g>cover.r?1.0:0.0;
      float groundWeight=max(airfield*uReady,max(cover.r,max(cover.g,cover.b)));
      if(airfield>.5)groundLayer=0.0;
      float materialReach=(1.0-smoothstep(35.0,260.0,length(vViewPosition)))*groundWeight*uGroundMaterialsReady*uGroundMaterialsInfluence*uSurfaceDetail;
      vec3 groundSurface=vec3(0.,0.,1.);
      vec3 legacySurface=vec3(.5,.5,1.);
      float legacyFar=smoothstep(70.,190.,length(vViewPosition));
      if(closeSurface>.001&&legacyFar<.999)legacySurface=mix(textureGrad(uGroundSurface,vec3(vGroundXZ/6.,3.),groundDx/6.,groundDy/6.).rgb,vec3(.5,.5,.85),legacyFar);else legacySurface.b=.85;
      if(materialReach>.001){
        vec3 scan;
        groundMaterial(vGroundXZ,groundDx,groundDy,groundLayer,scan,groundSurface);
        // Leaf litter should not inherit the green carpet under the old crowns.
        land=mix(land,land*vec3(1.22,.9,.88),step(1.5,groundLayer)*materialReach*.6);
        land*=mix(vec3(1.),scan,materialReach*.85);
      }
      diffuseColor.rgb *= land * uAlbedo * mix(1.0,0.65,uWet);
    `).replace('#include <normal_fragment_maps>',`vec3 groundBaseNormal=normal;
        // Project world X / -Z onto the smooth terrain frame. A zero-length
        // tangent can occur at skirts; it must not poison the whole frame.
        vec3 groundX=(viewMatrix*vec4(1.,0.,0.,0.)).xyz;
        groundX-=groundBaseNormal*dot(groundX,groundBaseNormal);
        groundX*=inversesqrt(max(dot(groundX,groundX),1e-6));
        vec3 groundZ=cross(groundBaseNormal,groundX);
        vec2 legacyNormal=legacySurface.rg*2.-1.;
        normal=normalize(normal+(groundX*legacyNormal.x-groundZ*legacyNormal.y)*.48*max(surfaceMask,airfield)*closeSurface*(1.0-materialReach)*uGroundMaterialsReady);
        normal=normalize(normal+(groundX*groundSurface.x+groundZ*groundSurface.y)*materialReach*.65);
        // (a wood's roof is round crowns: whichever way the slope faces, some of each faces up)
        normal=normalize(mix(normal,(viewMatrix*vec4(0.,1.,0.,0.)).xyz,.5*ridge));
        normal=normalize(normal+groundX*roofTilt.x-groundZ*roofTilt.y);`)
      // (against the sun a wood has no sheen)
      .replace('#include <lights_fragment_end>','#include <lights_fragment_end>\n        reflectedLight.indirectSpecular*=1.-.75*ridge; reflectedLight.directSpecular*=1.-ridge; '+DULL_GLSL)
      .replace('#include <roughnessmap_fragment>',`#include <roughnessmap_fragment>
        roughnessFactor=mix(roughnessFactor,.72+.28*legacySurface.b,
          max(surfaceMask,airfield)*closeSurface*uGroundMaterialsReady);
        roughnessFactor=mix(roughnessFactor,.72+.28*groundSurface.z,materialReach);`);
  };
  // A 62.5 m grid near the airport and 250 m grid farther away follow the SAME
  // height query as the wheels. Patches allow countryside behind the aircraft to be culled.
  const terrain = world.ground = new THREE.Group();
  terrain.name = 'Photographic landscape';
  // Far patches are drawn four at a time, and on the low tier the near ones too: few triangles each, and a draw call costs as much.
  const lots = new Map();
  for (let x = -60000; x < 100000; x += 10000) for (let z = -55000; z < 55000; z += 10000) {
    const nearby=x>=-10000&&x<20000&&z>=-15000&&z<5000;
    const segments=nearby?(low?64:160):(low?16:40);
    const geometry = new THREE.PlaneGeometry(10000, 10000, segments, segments);
    geometry.rotateX(-Math.PI/2); geometry.translate(x+5000,0,z+5000);
    const p = geometry.attributes.position;
    for (let i=0;i<p.count;i++) p.setY(i,landCorner(p.getX(i),p.getZ(i),low,nearby)-0.05);
    // Sample the same normal on both sides of a patch boundary. Deriving it
    // independently from differently sized edge triangles leaves visible seams.
    const normals=geometry.attributes.normal,probe=24,woods=new Float32Array(p.count);
    for(let i=0;i<p.count;i++){
      const px=p.getX(i),pz=p.getZ(i);
      const nx=TERRAIN.heightAt(px-probe,pz)-TERRAIN.heightAt(px+probe,pz);
      const nz=TERRAIN.heightAt(px,pz-probe)-TERRAIN.heightAt(px,pz+probe);
      const length=Math.hypot(nx,2*probe,nz);woods[i]=wooded(px,pz,p.getY(i),Math.hypot(nx,nz)/(2*probe));normals.setXYZ(i,nx/length,2*probe/length,nz/length);
    }
    // Neighbouring patches use different resolutions. Hide their T-junction
    // gaps with buried skirts; no extra ground layer covers the sampled surface.
    const edge=[];
    for(let i=0;i<segments;i++)edge.push(i);
    for(let i=0;i<segments;i++)edge.push(i*(segments+1)+segments);
    for(let i=segments;i>0;i--)edge.push(segments*(segments+1)+i);
    for(let i=segments;i>0;i--)edge.push(i*(segments+1));
    geometry.setAttribute('wooded',new THREE.BufferAttribute(woods,1));
    const skirtP=[],skirtN=[],indices=[];
    for(const i of edge){
      skirtP.push(p.getX(i),p.getY(i),p.getZ(i),p.getX(i),p.getY(i)-200,p.getZ(i));
      for(let j=0;j<2;j++)skirtN.push(normals.getX(i),normals.getY(i),normals.getZ(i));
    }
    for(let i=0;i<edge.length;i++){const a=i*2,b=((i+1)%edge.length)*2;indices.push(a,b,a+1,b,b+1,a+1);}   // facing outwards: seen from the lower side of the gap
    const skirtGeo=new THREE.BufferGeometry();
    skirtGeo.setAttribute('position',new THREE.Float32BufferAttribute(skirtP,3));
    skirtGeo.setAttribute('normal',new THREE.Float32BufferAttribute(skirtN,3));
    skirtGeo.setAttribute('uv',new THREE.Float32BufferAttribute(new Float32Array(edge.length*4),2));
    skirtGeo.setAttribute('wooded',new THREE.BufferAttribute(new Float32Array(edge.length*2),1));
    skirtGeo.setIndex(indices);
    const patch=mergeGeometries([geometry,skirtGeo]);geometry.dispose();skirtGeo.dispose();
    const lot=nearby&&!low?`${x}:${z}`:`${nearby}:${Math.floor(x/20000)}:${Math.floor((z+5000)/20000)}`;
    if(!lots.has(lot))lots.set(lot,[]);lots.get(lot).push(patch);
  }
  for(const patches of lots.values()){
    const geometry=patches.length>1?mergeGeometries(patches):patches[0];if(patches.length>1)patches.forEach(g=>g.dispose());
    const mesh=new THREE.Mesh(geometry,material);mesh.receiveShadow=true;mesh.renderOrder=9;terrain.add(mesh);       // (last: what woods and houses hide of it is not drawn)
  }
  world.scene.add(terrain);
  const loader = new THREE.TextureLoader();
  const load = (name, color = true, repeat = false) => loader.loadAsync(source(name)).then(tex => {
    if (color) tex.colorSpace=THREE.SRGBColorSpace;
    tex.anisotropy=world.maxAniso;
    if(repeat) tex.wrapS=tex.wrapT=THREE.RepeatWrapping;
    if(/^region/.test(name)) tex.wrapS=tex.wrapT=THREE.MirroredRepeatWrapping;   // as its heights go on (js/physics/elevation.js)
    return tex;
  });
  // A phone reads the full photographs compressed; planting looks at small ones it never draws.
  const reader=compressedPhotos(world),names=['region','approach','airport','final-approach'];
  const compressed=async()=>{
    const [images,...plans]=await Promise.all([Promise.all(names.map(n=>reader.load(new URL(`../../assets/scenery/${n}.ktx2`,import.meta.url).href))),
      ...['airport-low','final-approach-low'].map(n=>new THREE.ImageLoader().loadAsync(source(n)))]);
    images[0].wrapS=images[0].wrapT=THREE.MirroredRepeatWrapping;
    use(images);return [images[0],images[1],...plans.map(image=>({image}))];
  };
  const photos=async suffix=>{
    const images=await Promise.all(['region','approach','airport','final-approach'].map(n=>load(n+suffix)));
    use(images);return images;
  };
  const use=images=>{
    const previous=world.landscapeImages;
    [uniforms.uRegion.value,uniforms.uApproach.value,uniforms.uAirport.value,uniforms.uFinal.value]=images;
    uniforms.uReady.value=1;world.landscapeImages=images;
    previous?.forEach(t=>t.dispose());
  };
  // Small regional photographs make the initial view useful. Full-resolution
  // imagery, planting and detailed scenery are not part of the startup barrier.
  world.assetJobs.push(photos('-preview'));
  world.sceneryJobs.push(async()=>{
    const low=world.lowDetail||world.quality==='low';
    // Load footprints before planting: crowns must not grow through the houses.
    const buildings=addApproachBuildings(world);
    const roads=addApproachRoads(world);
    const country=addCountry(world);
    const detail=loadGroundDetail(world,uniforms,fallback);
    const corridor=loadApproachCorridor(world);
    const full=reader?compressed().catch(error=>{console.warn('Compressed ground photographs unavailable:',error);return photos('-low');}):photos(low?'-low':'');
    const ready=full.then(async([region,approach,airport,final])=>{
      await Promise.allSettled([buildings,roads,corridor,country]); // imagery still works if vector data is missing
      await addWoodland(world,airport.image,final.image);
    });
    const grass=load('grass-color',true,true).then(t=>{uniforms.uGrassPhoto.value=t;const weave=groundWeave(t.image);weave.anisotropy=world.maxAniso;uniforms.uGrass.value=weave;uniforms.uWeave.value=1;});
    const jobs=[buildings,roads,country,ready,detail,corridor,grass,loadGroundMaterials(world)];
    // One surface set is shared by all pavement. World-space mapping keeps the size of
    // aggregate constant on a runway, a connector, and the apron.
    jobs.push(Promise.all([load('asphalt-color',true,true),load('asphalt-normal',false,true),load('asphalt-rough',false,true)])
      .then(async([color,normal,rough])=>{
        world.pavementTextures={color,normal,rough,wear:wearTexture(world.maxAniso)};
        world.runwayShoulders.setTextures(world.pavementTextures);
        await roads.catch(()=>{});
        for(const mat of [world.runwayMat,...world.pavementMats,world.approachRoadMaterial].filter(Boolean)) detailPavement(mat,world.pavementTextures,{painted:!!mat.map,wet:uniforms.uWet});
      }));
    jobs.push(Promise.allSettled([buildings,roads,corridor,grass]).then(()=>addGroundCover(world)));
    const hills=Promise.allSettled([buildings,roads,corridor,country]).then(()=>addHillWoods(world));
    jobs.push(hills,addFields(world),hills.then(()=>addWoodShade(world)),Promise.allSettled([hills,ready]).then(()=>addLeafyTrees(world)));
    jobs.push(Promise.allSettled([buildings,roads,country]).then(()=>{addNightLights(world);addCars(world);}));
    const progress=world.sceneryProgress;progress.total+=jobs.length;   // the loading screen's finer steps
    const results=await Promise.allSettled(jobs.map(job=>job.finally(()=>progress.done++)));
    if(world.valleyRoadMaterial&&world.pavementTextures)detailPavement(world.valleyRoadMaterial,world.pavementTextures,{wet:uniforms.uWet});
    world.assetErrors.push(...results.filter(r=>r.status==='rejected').map(r=>String(r.reason)));
  });
}
