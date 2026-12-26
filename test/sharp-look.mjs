// For test/sharp-screen.mjs and test/sharp-screen-computer.mjs: in the page, look(mode, part, stretch) gives the canvas as numbers and
// crisp(picture) how steep its steepest steps are.
export const lookingGlass = () => {
    const s = window.__sim, w = s.world, r = w.renderer;
    // a picture of the whole canvas, as numbers: 0..255 grey, by a quarter of its size, or a part of it as it is
    window.look = (mode, part = null, stretch = 1) => {
      s.view.setMode(mode); for (let i = 0; i < 6; i++) s.view.update(0.05); s.view.draw(); const c = r.domElement, k = document.createElement('canvas'), [x, y, a, b] = part ? [part[0] * c.width, part[1] * c.height, part[2] * c.width, part[3] * c.height].map(Math.round) : [0, 0, c.width, c.height];
      k.width = part ? a * stretch : 320; k.height = part ? b * stretch : 148; const g = k.getContext('2d', { willReadFrequently: true }); g.drawImage(c, x, y, a, b, 0, 0, k.width, k.height); const d = g.getImageData(0, 0, k.width, k.height).data, out = new Float32Array(k.width * k.height); for (let i = 0; i < out.length; i++) out[i] = d[i * 4] * 0.3 + d[i * 4 + 1] * 0.59 + d[i * 4 + 2] * 0.11; return { w: k.width, h: k.height, d: out };
    };
    // how steep the steps are between one pixel and the next, where they are steepest
    window.crisp = ({ w, h, d }) => { const s = []; for (let y = 0; y < h; y++) for (let x = 1; x < w; x++) s.push(Math.abs(d[y * w + x] - d[y * w + x - 1])); s.sort((a, b) => b - a); const n = Math.floor(s.length * 0.02); return s.slice(0, n).reduce((a, b) => a + b, 0) / n; };
};
