import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { heightAt, type GameMap } from '../sim/map';

function colored(geo: THREE.BufferGeometry, color: string): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const c = new THREE.Color(color);
  const n = g.getAttribute('position').count;
  const arr = new Float32Array(n * 3);
  for (let k = 0; k < n; k++) arr.set([c.r, c.g, c.b], k * 3);
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  g.deleteAttribute('uv');
  return g;
}

/** Instanced low-poly trees and rocks. */
export function buildProps(map: GameMap, applyFog?: (m: THREE.Material) => void): THREE.Group {
  const group = new THREE.Group();
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  applyFog?.(mat);

  const tree = mergeGeometries([
    colored(new THREE.CylinderGeometry(0.12, 0.16, 0.8, 5).translate(0, 0.4, 0), '#6b4a2b'),
    colored(new THREE.ConeGeometry(0.75, 1.5, 6).translate(0, 1.4, 0), '#2f6b35'),
    colored(new THREE.ConeGeometry(0.55, 1.2, 6).translate(0, 2.1, 0), '#3a7a3c'),
  ])!;
  const rock = colored(new THREE.DodecahedronGeometry(0.6, 0).scale(1, 0.7, 1).translate(0, 0.2, 0), '#8d887c');

  const make = (geo: THREE.BufferGeometry, kind: 'tree' | 'rock') => {
    const list = map.obstacles.filter((o) => o.kind === kind);
    const mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, list.length));
    mesh.count = list.length;
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3();
    list.forEach((o, k) => {
      p.set(o.x, heightAt(map, o.x, o.z) - 0.05, o.z);
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), o.rot);
      s.setScalar(o.scale);
      mesh.setMatrixAt(k, m.compose(p, q, s));
    });
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  };
  make(tree, 'tree');
  make(rock, 'rock');
  return group;
}

export { colored };
