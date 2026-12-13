import * as T from './assets/vendor/three/three.module.min.js';

// The small previews share a packed format. 0.01 mm positions, signed
// normalized byte normals, then triangle indices on a two-byte boundary.
export async function packed(name) {
  const base = new URL('./assets/showcase/', import.meta.url);
  const [meta, payload] = await Promise.all(['.json', '.bin.gz'].map(suffix =>
    fetch(new URL(name + suffix + '?v=9', base)).then(response => {
      if (!response.ok) throw new Error('Missing ' + name + suffix);
      return response;
    })));
  const data = await meta.json();
  const bytes = await new Response(payload.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  if (bytes.byteLength !== data.bytes) throw new Error('Incomplete ' + name);
  // The greeting and chess rigs use the same local coordinates.
  const cache = new Map();
  function geometryFor({ vertices: n, offset, indices }) {
    if (cache.has(offset)) return cache.get(offset);
    const geometry = new T.BufferGeometry();
    const xyz = new Int16Array(bytes, offset, n * 3);
    const normals = new Int8Array(bytes, offset + n * 6, n * 3);
    const index = new Uint16Array(bytes, offset + n * 9 + n % 2, indices);
    const positions = new Float32Array(xyz.length);
    for (let i=0; i<xyz.length; i++) positions[i] = xyz[i] * .01;
    geometry.setAttribute('position', new T.BufferAttribute(positions, 3));
    geometry.setAttribute('normal', new T.BufferAttribute(normals, 3, true));
    geometry.setIndex(new T.BufferAttribute(index, 1));
    cache.set(offset, geometry);
    return geometry;
  }
  return { data, geometryFor };
}
