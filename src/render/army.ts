import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { heightAt } from '../sim/map';
import { UNIT_TYPES, type UnitTypeId } from '../sim/units';
import { DT, type Battalion, type World } from '../sim/world';
import { colored } from './props';

export const TEAM_COLORS = ['#2f5fcf', '#b8322a', '#d9a826', '#3f9c4a'];

/** Low-poly soldier models, built facing +x. "fixed" parts keep their colour; "team" parts take the owner's colour. */
function soldierModel(type: UnitTypeId): { fixed: THREE.BufferGeometry; team: THREE.BufferGeometry } {
  if (type === 'orc_warriors') {
    return {
      fixed: mergeGeometries([
        colored(new THREE.CylinderGeometry(0.12, 0.12, 0.6, 5).translate(-0.12, 0.3, 0), '#3b2a1e'), // legs
        colored(new THREE.BoxGeometry(0.42, 0.55, 0.55).translate(0, 0.85, 0), '#5a3b26'), // leather torso
        colored(new THREE.DodecahedronGeometry(0.22, 0).translate(0.04, 1.32, 0), '#6f8f3a'), // head
        colored(new THREE.BoxGeometry(0.08, 0.08, 0.08).translate(0.22, 1.38, 0.1), '#e8e0c0'), // tusk
        colored(new THREE.BoxGeometry(0.08, 0.08, 0.08).translate(0.22, 1.38, -0.1), '#e8e0c0'),
        colored(new THREE.CylinderGeometry(0.04, 0.04, 1.0, 4).rotateZ(0.5).translate(0.3, 1.0, 0.32), '#5b4027'), // axe haft
        colored(new THREE.BoxGeometry(0.08, 0.32, 0.26).translate(0.55, 1.4, 0.32), '#7d7d80'), // axe head
      ])!,
      team: mergeGeometries([
        new THREE.BoxGeometry(0.46, 0.18, 0.62).translate(0, 1.1, 0), // shoulder band
      ].map((g) => g.toNonIndexed()))!,
    };
  }
  return {
    fixed: mergeGeometries([
      colored(new THREE.CylinderGeometry(0.1, 0.1, 0.6, 5).translate(0, 0.3, 0), '#4a4038'), // legs
      colored(new THREE.SphereGeometry(0.17, 6, 4).translate(0, 1.27, 0), '#e0b48a'), // head
      colored(new THREE.ConeGeometry(0.2, 0.22, 6).translate(0, 1.46, 0), '#9aa0a8'), // helmet
      colored(new THREE.CylinderGeometry(0.025, 0.025, 2.4, 4).rotateZ(-1.2).translate(0.25, 1.1, 0.22), '#7a5a35'), // spear
      colored(new THREE.ConeGeometry(0.06, 0.22, 4).rotateZ(-1.2).translate(1.46, 1.57, 0.22), '#c9ccd2'), // spear tip
    ])!,
    team: mergeGeometries([
      new THREE.BoxGeometry(0.34, 0.55, 0.44).translate(0, 0.85, 0), // tabard
      new THREE.BoxGeometry(0.06, 0.5, 0.4).translate(0.2, 0.85, -0.25), // shield
    ].map((g) => g.toNonIndexed()))!,
  };
}

interface TypeMeshes {
  fixed: THREE.InstancedMesh;
  team: THREE.InstancedMesh;
}

const MAX_SOLDIERS = 4000;
const MAX_BATTALIONS = 300;

export class ArmyView {
  readonly group = new THREE.Group();
  private meshes = new Map<UnitTypeId, TypeMeshes>();
  private rings: THREE.InstancedMesh;
  private poles: THREE.InstancedMesh;
  private flags: THREE.InstancedMesh;
  /** Smoothed render yaw per soldier, keyed by battalion id. */
  private yaw = new Map<number, Float32Array>();
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private p = new THREE.Vector3();
  private s = new THREE.Vector3(1, 1, 1);
  private up = new THREE.Vector3(0, 1, 0);
  private c = new THREE.Color();

  constructor() {
    const fixedMat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    const teamMat = new THREE.MeshLambertMaterial({ flatShading: true });
    for (const id of Object.keys(UNIT_TYPES) as UnitTypeId[]) {
      const geo = soldierModel(id);
      const fixed = new THREE.InstancedMesh(geo.fixed, fixedMat, MAX_SOLDIERS);
      const team = new THREE.InstancedMesh(geo.team, teamMat, MAX_SOLDIERS);
      for (const mesh of [fixed, team]) {
        mesh.castShadow = true;
        mesh.frustumCulled = false;
        mesh.count = 0;
        this.group.add(mesh);
      }
      team.setColorAt(0, this.c.set('#ffffff'));
      this.meshes.set(id, { fixed, team });
    }

    const ringMat = new THREE.MeshBasicMaterial({ color: '#b8ff7a', transparent: true, opacity: 0.85, depthWrite: false });
    this.rings = new THREE.InstancedMesh(new THREE.RingGeometry(0.34, 0.46, 12).rotateX(-Math.PI / 2), ringMat, MAX_SOLDIERS);
    this.rings.frustumCulled = false;
    this.rings.renderOrder = 1;
    this.group.add(this.rings);

    const poleGeo = new THREE.CylinderGeometry(0.04, 0.04, 3.2, 4).translate(0, 1.6, 0);
    this.poles = new THREE.InstancedMesh(poleGeo, new THREE.MeshLambertMaterial({ color: '#5b4027' }), MAX_BATTALIONS);
    const flagGeo = new THREE.BufferGeometry();
    flagGeo.setAttribute('position', new THREE.Float32BufferAttribute([0, 3.1, 0, 0, 2.3, 0, -0.9, 2.75, 0.0, 0, 3.1, 0, -0.9, 2.75, 0, 0, 2.3, 0], 3));
    flagGeo.computeVertexNormals();
    this.flags = new THREE.InstancedMesh(flagGeo, new THREE.MeshLambertMaterial({ side: THREE.DoubleSide }), MAX_BATTALIONS);
    this.flags.setColorAt(0, this.c.set('#ffffff'));
    for (const mesh of [this.poles, this.flags]) {
      mesh.castShadow = true;
      mesh.frustumCulled = false;
      mesh.count = 0;
      this.group.add(mesh);
    }
  }

  /** Draw the world, interpolating between the previous and current tick. */
  update(w: World, alpha: number, selected: Set<number>, time: number) {
    const counts = new Map<UnitTypeId, number>();
    let rings = 0, banners = 0;
    for (const b of w.battalions) {
      const u = UNIT_TYPES[b.type];
      const meshes = this.meshes.get(b.type)!;
      let n = counts.get(b.type) ?? 0;
      let yaws = this.yaw.get(b.id);
      if (!yaws) {
        yaws = new Float32Array(b.soldiers.length).fill(b.facing);
        this.yaw.set(b.id, yaws);
      }
      const team = this.c.set(TEAM_COLORS[b.owner % TEAM_COLORS.length]);
      b.soldiers.forEach((s, i) => {
        if (!s.alive) return;
        const x = s.px + (s.x - s.px) * alpha;
        const z = s.pz + (s.z - s.pz) * alpha;
        const vx = s.x - s.px, vz = s.z - s.pz;
        const speed = Math.hypot(vx, vz) / DT;
        const moving = speed > 0.4;
        const want = moving ? Math.atan2(vz, vx) : b.facing;
        const d = Math.atan2(Math.sin(want - yaws[i]), Math.cos(want - yaws[i]));
        yaws[i] += d * 0.2;
        const bob = moving ? Math.abs(Math.sin(time * 9 + i * 1.7)) * 0.12 : 0;
        this.p.set(x, heightAt(w.map, x, z) + bob, z);
        this.q.setFromAxisAngle(this.up, -yaws[i]);
        this.m.compose(this.p, this.q, this.s);
        meshes.fixed.setMatrixAt(n, this.m);
        meshes.team.setMatrixAt(n, this.m);
        meshes.team.setColorAt(n, team);
        n++;
        if (selected.has(b.id)) {
          this.p.set(x, heightAt(w.map, x, z) + 0.06, z);
          this.m.compose(this.p, this.q.identity(), this.s.setScalar(u.radius / 0.4));
          this.s.setScalar(1);
          this.rings.setMatrixAt(rings++, this.m);
        }
      });
      counts.set(b.type, n);

      const bx = b.px + (b.x - b.px) * alpha, bz = b.pz + (b.z - b.pz) * alpha;
      this.p.set(bx, heightAt(w.map, bx, bz), bz);
      this.q.setFromAxisAngle(this.up, -b.facing + Math.sin(time * 2 + b.id) * 0.15);
      this.m.compose(this.p, this.q, this.s);
      this.poles.setMatrixAt(banners, this.m);
      this.flags.setMatrixAt(banners, this.m);
      this.flags.setColorAt(banners, team);
      banners++;
    }
    for (const [id, meshes] of this.meshes) {
      const n = counts.get(id) ?? 0;
      for (const mesh of [meshes.fixed, meshes.team]) {
        mesh.count = n;
        mesh.instanceMatrix.needsUpdate = true;
      }
      if (meshes.team.instanceColor) meshes.team.instanceColor.needsUpdate = true;
    }
    this.rings.count = rings;
    this.rings.instanceMatrix.needsUpdate = true;
    this.poles.count = this.flags.count = banners;
    this.poles.instanceMatrix.needsUpdate = true;
    this.flags.instanceMatrix.needsUpdate = true;
    if (this.flags.instanceColor) this.flags.instanceColor.needsUpdate = true;
  }
}

export type { Battalion };
