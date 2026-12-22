// Ground photographs a graphics chip reads as they are (KTX2, Basis ETC1S; tools/compress-ground.mjs). On a
// phone they take an eighth of the memory of decoded pictures, so it gets the full ones instead of a
// quarter of their detail, and reading them costs less too. The transcoder comes only where it is used.
import * as THREE from 'three';

const KINDS = ['WEBGL_compressed_texture_etc', 'WEBGL_compressed_texture_s3tc', 'EXT_texture_compression_bptc'];

/** @returns {{parse(buffer: ArrayBuffer): Promise<THREE.Texture>, load(url: string): Promise<THREE.Texture>} | null} null: this device cannot read them */
export function compressedPhotos(world) {
  if (world.photoReader !== undefined) return world.photoReader;
  const { renderer } = world;
  if (!world.lowDetail || !KINDS.some((k) => renderer.extensions.has(k))) return (world.photoReader = null);
  let loader = null;
  const reader = () => (loader ??= import('three/addons/loaders/KTX2Loader.js').then(({ KTX2Loader }) =>
    new KTX2Loader().setTranscoderPath(new URL('../../vendor/addons/libs/basis/', import.meta.url).href).setWorkerLimit(2).detectSupport(renderer)));
  const parse = async (buffer) => {
    const k = await reader(), tex = await new Promise((done, failed) => k.parse(buffer, done, failed));
    tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = world.maxAniso; return tex;
  };
  const load = async (url) => { const r = await fetch(url); if (!r.ok) throw new Error(`HTTP ${r.status}: ${url}`); return parse(await r.arrayBuffer()); };
  return (world.photoReader = { parse, load });
}
