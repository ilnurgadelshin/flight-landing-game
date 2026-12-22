// Writes the libraries the game loads (vendor/) from their npm packages, minified: the same code
// without its comments and spacing, the licences kept. Three.js alone is 2.1 MB as it is published.
//   npm install && node tools/minify-vendor.mjs
// The add-ons in vendor/addons/ are small and stay as published.
import fs from 'node:fs';
import { transform } from 'esbuild';

const root = new URL('..', import.meta.url), read = (p) => fs.readFileSync(new URL(p, root), 'utf8');
const files = { 'three.core.js': 'three/build/three.core.js', 'three.module.js': 'three/build/three.module.js', 'cannon-es.js': 'cannon-es/dist/cannon-es.js' };
for (const [out, from] of Object.entries(files)) {
  const pkg = from.split('/')[0], source = read(`node_modules/${from}`), { version, license } = JSON.parse(read(`node_modules/${pkg}/package.json`));
  const { code } = await transform(source, { minify: true, format: 'esm', target: 'es2022', legalComments: 'inline', charset: 'utf8' });
  const notice = (read(`node_modules/${pkg}/LICENSE`).match(/Copyright \(c\).*/i) || [''])[0];
  const text = `/*! ${pkg} ${version} (${license}. ${notice}), minified by tools/minify-vendor.mjs */\n${code}`;
  fs.writeFileSync(new URL(`vendor/${out}`, root), text);
  console.log(`vendor/${out}: ${(source.length / 1024).toFixed(0)} -> ${(text.length / 1024).toFixed(0)} KB`);
}
