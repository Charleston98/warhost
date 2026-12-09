import * as THREE from 'three';
import type { GameMap } from '../sim/map';
import { Rng } from '../sim/rng';

// Muted, slightly weathered colours: this is a world at war, not a picnic.
const GRASS = [new THREE.Color('#6a8a4c'), new THREE.Color('#72924f'), new THREE.Color('#648247')];
const DRY = new THREE.Color('#84914f');
const DARK = new THREE.Color('#566a40');
const DIRT = new THREE.Color('#8b7a56');
const TRAMPLED = new THREE.Color('#8f7d58');
const ROCK = new THREE.Color('#7a766c');
const PEAK = new THREE.Color('#a6a398');

/** Flat-shaded low-poly terrain: one colour per triangle. */
export function buildTerrain(map: GameMap, applyFog?: (m: THREE.Material) => void): THREE.Mesh {
  const s = map.size, W = s + 1;
  const rng = new Rng(1234);
  const pos: number[] = [];
  const col: number[] = [];
  const h = (i: number, j: number) => map.heights[j * W + i];
  const c = new THREE.Color();

  const tri = (ax: number, az: number, bx: number, bz: number, cx_: number, cz_: number) => {
    const ya = h(ax, az), yb = h(bx, bz), yc = h(cx_, cz_);
    pos.push(ax, ya, az, bx, yb, bz, cx_, yc, cz_);
    const slope = Math.max(ya, yb, yc) - Math.min(ya, yb, yc);
    const height = (ya + yb + yc) / 3;
    const cx = (ax + bx + cx_) / 3, cz = (az + bz + cz_) / 3;
    // Large soft patches of dry and lush grass.
    const patch = Math.sin(cx * 0.21 + Math.sin(cz * 0.17) * 2) * Math.cos(cz * 0.19 + Math.sin(cx * 0.13) * 2);
    // Trampled earth around each base and a worn road across the middle.
    let worn = 0;
    for (const sp of map.spawns) worn = Math.max(worn, 1 - Math.hypot(cx - sp.x, cz - sp.z) / 20);
    worn = Math.max(worn, 1 - Math.abs(cz - s / 2) / 3.2);
    worn = Math.max(0, Math.min(1, worn));
    if (height > 11) c.copy(PEAK);
    else if (slope > 1.6) c.copy(ROCK);
    else if (slope > 0.9) c.copy(DIRT).lerp(ROCK, (slope - 0.9) / 0.7);
    else {
      c.copy(GRASS[rng.int(GRASS.length)]);
      if (patch > 0.25) c.lerp(DRY, Math.min(1, (patch - 0.25) * 1.6));
      else if (patch < -0.3) c.lerp(DARK, Math.min(1, (-patch - 0.3) * 1.4));
      c.lerp(DIRT, Math.max(0, slope - 0.5));
      if (worn > 0) c.lerp(TRAMPLED, worn * 0.5);
    }
    c.offsetHSL(0, 0, rng.range(-0.012, 0.012));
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
  applyFog?.(mat);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  return mesh;
}
