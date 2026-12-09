import * as THREE from 'three';
import { heightAt } from '../sim/map';
import { UNIT_TYPES, type UnitTypeId } from '../sim/units';
import { CORPSE_TIME, DT, hpFraction, isDead, isRouting, TICK_RATE, type Battalion, type Projectile, type World } from '../sim/world';
import { arrowGeometry, buildModel } from './models';

export const TEAM_COLORS = ['#2f5fcf', '#b8322a', '#d9a826', '#3f9c4a'];

/** What the viewer can see; enemies out of sight are not drawn. */
export interface Vision {
  battalion: (b: Battalion) => boolean;
  projectile: (p: Projectile) => boolean;
}
const ALL_VISIBLE: Vision = { battalion: () => true, projectile: () => true };

const MAX_SOLDIERS = 4000;
const MAX_BATTALIONS = 300;
const MAX_ARROWS = 3000;
const SINK_TICKS = TICK_RATE * 2; // the fallen sink into the ground at the end

interface TypeMeshes {
  fixed: THREE.InstancedMesh;
  team: THREE.InstancedMesh;
}

function instanced(geo: THREE.BufferGeometry, mat: THREE.Material, max: number, shadow = true): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geo, mat, max);
  mesh.castShadow = shadow;
  mesh.frustumCulled = false;
  mesh.count = 0;
  return mesh;
}

/** Draws soldiers, banners, arrows and health bars, interpolating between ticks. */
export class ArmyView {
  readonly group = new THREE.Group();
  private meshes = new Map<UnitTypeId, TypeMeshes>();
  private rings: THREE.InstancedMesh;
  private poles: THREE.InstancedMesh;
  private flags: THREE.InstancedMesh;
  private arrows: THREE.InstancedMesh;
  private barBack: THREE.InstancedMesh;
  private barHp: THREE.InstancedMesh;
  private barMorale: THREE.InstancedMesh;
  /** Smoothed render yaw per soldier, keyed by battalion id. */
  private yaw = new Map<number, Float32Array>();
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private q2 = new THREE.Quaternion();
  private p = new THREE.Vector3();
  private s = new THREE.Vector3(1, 1, 1);
  private v = new THREE.Vector3();
  private up = new THREE.Vector3(0, 1, 0);
  private xAxis = new THREE.Vector3(1, 0, 0);
  private c = new THREE.Color();

  constructor() {
    const fixedMat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    const teamMat = new THREE.MeshLambertMaterial({ flatShading: true });
    for (const id of Object.keys(UNIT_TYPES) as UnitTypeId[]) {
      const geo = buildModel(id);
      const fixed = instanced(geo.fixed, fixedMat, MAX_SOLDIERS);
      const team = instanced(geo.team, teamMat, MAX_SOLDIERS);
      team.setColorAt(0, this.c.set('#ffffff'));
      this.group.add(fixed, team);
      this.meshes.set(id, { fixed, team });
    }

    const ringMat = new THREE.MeshBasicMaterial({ color: '#ffd66b', transparent: true, opacity: 0.9, depthWrite: false });
    this.rings = instanced(new THREE.RingGeometry(0.34, 0.46, 12).rotateX(-Math.PI / 2), ringMat, MAX_SOLDIERS, false);
    this.rings.renderOrder = 1;

    const poleGeo = new THREE.CylinderGeometry(0.04, 0.04, 3.2, 4).translate(0, 1.6, 0);
    this.poles = instanced(poleGeo, new THREE.MeshLambertMaterial({ color: '#5b4027' }), MAX_BATTALIONS);
    const flagGeo = new THREE.BufferGeometry();
    flagGeo.setAttribute('position', new THREE.Float32BufferAttribute([0, 3.1, 0, 0, 2.3, 0, -0.9, 2.75, 0, 0, 3.1, 0, -0.9, 2.75, 0, 0, 2.3, 0], 3));
    flagGeo.computeVertexNormals();
    this.flags = instanced(flagGeo, new THREE.MeshLambertMaterial({ side: THREE.DoubleSide }), MAX_BATTALIONS);
    this.flags.setColorAt(0, this.c.set('#ffffff'));

    this.arrows = instanced(arrowGeometry(), new THREE.MeshLambertMaterial({ vertexColors: true }), MAX_ARROWS, false);

    // Health bars: unit quads anchored at their left edge, scaled per instance.
    const bar = new THREE.PlaneGeometry(1, 1).translate(0.5, 0, 0);
    const barMat = (color: string, opacity = 1) =>
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthTest: false, depthWrite: false });
    this.barBack = instanced(bar, barMat('#1c1812', 0.75), MAX_BATTALIONS, false);
    this.barHp = instanced(bar, barMat('#ffffff'), MAX_BATTALIONS, false);
    this.barMorale = instanced(bar, barMat('#e8c877'), MAX_BATTALIONS, false);
    this.barHp.setColorAt(0, this.c.set('#ffffff'));
    for (const b of [this.barBack, this.barHp, this.barMorale]) b.renderOrder = 10;
    this.barHp.renderOrder = this.barMorale.renderOrder = 11;

    this.group.add(this.rings, this.poles, this.flags, this.arrows, this.barBack, this.barHp, this.barMorale);
  }

  /** Draw the world, interpolating between the previous and current tick. */
  update(w: World, alpha: number, selected: Set<number>, time: number, camera: THREE.Camera, hovered: number | null = null, vis: Vision = ALL_VISIBLE) {
    const counts = new Map<UnitTypeId, number>();
    let rings = 0, banners = 0, bars = 0;
    const now = w.tick - 1 + alpha; // fractional tick being drawn
    const camRight = this.v.setFromMatrixColumn(camera.matrixWorld, 0).clone();

    for (const b of w.battalions) {
      // Enemies out of sight aren't drawn at all.
      if (!vis.battalion(b)) continue;
      const u = UNIT_TYPES[b.type];
      const meshes = this.meshes.get(b.type)!;
      let n = counts.get(b.type) ?? 0;
      let yaws = this.yaw.get(b.id);
      if (!yaws) {
        yaws = new Float32Array(b.soldiers.length).fill(b.facing);
        this.yaw.set(b.id, yaws);
      }
      const team = new THREE.Color(TEAM_COLORS[b.owner % TEAM_COLORS.length]);
      b.soldiers.forEach((s, i) => {
        if (!s.alive) {
          // The fallen lie on their side, then sink away.
          const age = w.tick - s.deathTick;
          if (age > CORPSE_TIME) return;
          const sink = Math.max(0, age - (CORPSE_TIME - SINK_TICKS)) / SINK_TICKS;
          this.p.set(s.x, heightAt(w.map, s.x, s.z) - 0.05 - sink * 0.8, s.z);
          this.q.setFromAxisAngle(this.up, -yaws[i]);
          this.q2.setFromAxisAngle(this.xAxis, (i % 2 ? 1 : -1) * Math.PI / 2);
          this.q.multiply(this.q2);
          this.p.y += 0.15;
        } else {
          const x = s.px + (s.x - s.px) * alpha;
          const z = s.pz + (s.z - s.pz) * alpha;
          const vx = s.x - s.px, vz = s.z - s.pz;
          const moving = Math.hypot(vx, vz) / DT > 0.4;
          const sinceAttack = now - s.attackTick;
          const fighting = sinceAttack < 30;
          const want = moving && !fighting ? Math.atan2(vz, vx) : fighting ? yaws[i] : b.facing;
          const d = Math.atan2(Math.sin(want - yaws[i]), Math.cos(want - yaws[i]));
          yaws[i] += d * 0.2;
          // Face the nearest foe while fighting.
          if (fighting && s.foe >= 0) {
            const t = w.battalions.find((o) => o.id === s.foeB)?.soldiers[s.foe];
            if (t?.alive) yaws[i] = Math.atan2(t.z - s.z, t.x - s.x);
          }
          const gait = u.class === 'cavalry' ? 14 : 9;
          const bob = moving ? Math.abs(Math.sin(time * gait + i * 1.7)) * (u.class === 'cavalry' ? 0.18 : 0.12) : 0;
          // Lunge forward on each attack.
          const lunge = sinceAttack >= 0 && sinceAttack < 5 ? Math.sin((sinceAttack / 5) * Math.PI) * 0.35 : 0;
          this.p.set(x + Math.cos(yaws[i]) * lunge, heightAt(w.map, x, z) + bob, z + Math.sin(yaws[i]) * lunge);
          this.q.setFromAxisAngle(this.up, -yaws[i]);
          if (s.stun > 0) {
            this.q2.setFromAxisAngle(this.xAxis, 0.6);
            this.q.multiply(this.q2);
          }
          if (selected.has(b.id)) {
            this.m.compose(this.v.set(x, heightAt(w.map, x, z) + 0.06, z), this.q2.identity(), this.s.setScalar(u.radius / 0.4));
            this.s.setScalar(1);
            this.rings.setMatrixAt(rings++, this.m);
          }
        }
        this.m.compose(this.p, this.q, this.s);
        meshes.fixed.setMatrixAt(n, this.m);
        meshes.team.setMatrixAt(n, this.m);
        meshes.team.setColorAt(n, team);
        n++;
      });
      counts.set(b.type, n);
      if (isDead(b)) continue;
      const hero = u.class === 'hero';

      // Banner (not for heroes). A routing battalion's flag turns white.
      const bx = b.px + (b.x - b.px) * alpha, bz = b.pz + (b.z - b.pz) * alpha;
      const by = heightAt(w.map, bx, bz) + (u.class === 'cavalry' ? 0.8 : 0);
      this.p.set(bx, by, bz);
      this.q.setFromAxisAngle(this.up, -b.facing + Math.sin(time * 2 + b.id) * 0.15);
      if (!hero) {
        this.m.compose(this.p, this.q, this.s);
        this.poles.setMatrixAt(banners, this.m);
        this.flags.setMatrixAt(banners, this.m);
        this.flags.setColorAt(banners, isRouting(b) ? this.c.set('#f2efe6') : team);
        banners++;
      }

      // Health and morale bars for selected battalions and the one under the cursor.
      const hp = hpFraction(b);
      const show = selected.has(b.id) || hovered === b.id;
      if (show) {
        const width = 2.6;
        const origin = new THREE.Vector3(bx, by + (hero ? 2.9 : 3.7), bz).addScaledVector(camRight, -width / 2);
        this.q.copy(camera.quaternion);
        this.m.compose(origin, this.q, this.s.set(width, 0.34, 1));
        this.barBack.setMatrixAt(bars, this.m);
        const inner = origin.clone().addScaledVector(camRight, 0.05);
        this.m.compose(inner.clone().add(this.v.set(0, 0.05, 0)), this.q, this.s.set((width - 0.1) * hp, 0.16, 1));
        this.barHp.setMatrixAt(bars, this.m);
        this.barHp.setColorAt(bars, this.c.setHSL(0.33 * hp, 0.75, 0.5));
        this.m.compose(inner.add(this.v.set(0, -0.1, 0)), this.q, this.s.set((width - 0.1) * Math.max(0, b.morale) / 100, 0.07, 1));
        this.barMorale.setMatrixAt(bars, this.m);
        this.s.set(1, 1, 1);
        bars++;
      }
    }

    // Arrows fly in an arc from bow to landing point.
    let arrows = 0;
    for (const a of w.projectiles) {
      if (!vis.projectile(a)) continue;
      if (now < a.tick0) continue; // not loosed yet (spell volleys are staggered)
      const span = a.tick1 - a.tick0;
      const t = Math.min(1, Math.max(0, (now - a.tick0) / span));
      const len = Math.hypot(a.x1 - a.x0, a.z1 - a.z0);
      const peak = len * 0.18;
      const x = a.x0 + (a.x1 - a.x0) * t, z = a.z0 + (a.z1 - a.z0) * t;
      const ground = heightAt(w.map, a.x0, a.z0) * (1 - t) + heightAt(w.map, a.x1, a.z1) * t;
      const y = ground + 1.2 * (1 - t) + 0.2 * t + peak * 4 * t * (1 - t);
      // Point along the direction of flight.
      const dy = peak * 4 * (1 - 2 * t) - 1.0;
      this.v.set(a.x1 - a.x0, dy, a.z1 - a.z0).normalize();
      this.q.setFromUnitVectors(this.xAxis, this.v);
      this.m.compose(this.p.set(x, y, z), this.q, this.s);
      if (arrows < MAX_ARROWS) this.arrows.setMatrixAt(arrows++, this.m);
    }

    for (const [id, meshes] of this.meshes) {
      const n = counts.get(id) ?? 0;
      for (const mesh of [meshes.fixed, meshes.team]) {
        mesh.count = n;
        mesh.instanceMatrix.needsUpdate = true;
      }
      if (meshes.team.instanceColor) meshes.team.instanceColor.needsUpdate = true;
    }
    const finish = (mesh: THREE.InstancedMesh, count: number) => {
      mesh.count = count;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    };
    finish(this.rings, rings);
    finish(this.poles, banners);
    finish(this.flags, banners);
    finish(this.arrows, arrows);
    finish(this.barBack, bars);
    finish(this.barHp, bars);
    finish(this.barMorale, bars);

    // Forget battalions that have been cleared away.
    if (this.yaw.size > w.battalions.length) {
      const live = new Set(w.battalions.map((b) => b.id));
      for (const id of this.yaw.keys()) if (!live.has(id)) this.yaw.delete(id);
    }
  }
}
