import * as THREE from 'three';
import type { GameMap } from '../sim/map';
import { Rng } from '../sim/rng';

const GRASS = [new THREE.Color('#71a04a'), new THREE.Color('#74a34b'), new THREE.Color('#6e9c48')];
const DIRT = new THREE.Color('#9a8456');
const ROCK = new THREE.Color('#8a8578');
const PEAK = new THREE.Color('#b7b2a6');

/** Flat-shaded low-poly terrain: one colour per triangle. */
export function buildTerrain(map: GameMap): THREE.Mesh {
  const s = map.size, W = s + 1;
  const rng = new Rng(1234);
  const pos: number[] = [];
  const col: number[] = [];
  const h = (i: number, j: number) => map.heights[j * W + i];
  const c = new THREE.Color();

  const tri = (ax: number, az: number, bx: number, bz: number, cx: number, cz: number) => {
    const ya = h(ax, az), yb = h(bx, bz), yc = h(cx, cz);
    pos.push(ax, ya, az, bx, yb, bz, cx, yc, cz);
    const slope = Math.max(ya, yb, yc) - Math.min(ya, yb, yc);
    const height = (ya + yb + yc) / 3;
    if (height > 11) c.copy(PEAK);
    else if (slope > 1.6) c.copy(ROCK);
    else if (slope > 0.9) c.copy(DIRT).lerp(ROCK, (slope - 0.9) / 0.7);
    else c.copy(GRASS[rng.int(GRASS.length)]).lerp(DIRT, Math.max(0, slope - 0.5));
    c.offsetHSL(0, 0, rng.range(-0.008, 0.008));
    for (let k = 0; k < 3; k++) col.push(c.r, c.g, c.b);
  };

  for (let j = 0; j < s; j++) {
    for (let i = 0; i < s; i++) {
      // Alternate the diagonal for a less regular look.
      if ((i + j) % 2) {
        tri(i, j, i, j + 1, i + 1, j);
        tri(i + 1, j, i, j + 1, i + 1, j + 1);
      } else {
        tri(i, j, i, j + 1, i + 1, j + 1);
        tri(i, j, i + 1, j + 1, i + 1, j);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.computeVertexNormals();
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  return mesh;
}
