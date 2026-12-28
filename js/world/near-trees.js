// The photographed trees are yellower than the ones that stand for whole woods (js/alps/woods.js): side by side they were two countries.
// Most of a leaf's hue is theirs; its light and shade stay the photograph's. `needles`: 1 for a conifer.
// (Until December 2026 the 48 trees nearest the eye were also downloaded models, on computers, 15.6 MB of them: thin beside the
// leafy ones that stand near the eye everywhere now, leafy-trees.js, and the firs without a needle.)
export const TREE_HUE_GLSL=`
  vec3 treeHue(vec3 c,float needles){float l=dot(c,vec3(.2126,.7152,.0722));return mix(c,l*.94*mix(vec3(.80,1.105,.51),vec3(.66,1.12,.84),needles),.74);}`;
export const isConifer=name=>/pine|fir/.test(name);
