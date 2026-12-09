import * as THREE from 'three';
import { BUILDING_TYPES, insideFootprint, isComplete, isDestroyed, type Building, type BuildingTypeId } from '../sim/buildings';
import { heightAt } from '../sim/map';
import { TICK_RATE, type World } from '../sim/world';
import { TEAM_COLORS } from './army';

const STONE = '#9a958a';
const DARK_STONE = '#77736b';
const WOOD = '#7a5a35';
const DARK_WOOD = '#4f3a24';
const RUIN_TICKS = TICK_RATE * 6;

type Part = [THREE.BufferGeometry, string | 'team'];

const box = (w: number, h: number, d: number, x = 0, y = 0, z = 0) => new THREE.BoxGeometry(w, h, d).translate(x, y + h / 2, z);
const cyl = (r: number, h: number, x = 0, y = 0, z = 0, seg = 7) => new THREE.CylinderGeometry(r, r, h, seg).translate(x, y + h / 2, z);
const cone = (r: number, h: number, x = 0, y = 0, z = 0, seg = 7) => new THREE.ConeGeometry(r, h, seg).translate(x, y + h / 2, z);
/** A gabled roof running along x. */
const roof = (len: number, width: number, h: number, x = 0, y = 0, z = 0) => {
  const tri = new THREE.Shape([new THREE.Vector2(-width / 2, 0), new THREE.Vector2(width / 2, 0), new THREE.Vector2(0, h)]);
  return new THREE.ExtrudeGeometry(tri, { depth: len, bevelEnabled: false })
    .translate(0, 0, -len / 2)
    .rotateY(Math.PI / 2)
    .translate(x, y, z);
};

/** Low-poly building models. +x is the door side. */
function parts(type: BuildingTypeId): Part[] {
  switch (type) {
    case 'human_fortress': {
      const p: Part[] = [
        [box(8.6, 2.2, 8.6, 0, -1), DARK_STONE], // foundation and walls
        [box(4, 5.5, 4), STONE], // keep
        [box(4.4, 0.5, 4.4, 0, 5.5), DARK_STONE],
        [cone(3.1, 2.6, 0, 6, 0, 4).rotateY(Math.PI / 4), 'team'],
        [box(1.2, 2.2, 2, 4.2, 0), DARK_WOOD], // gate
      ];
      for (const [x, z] of [[3.6, 3.6], [3.6, -3.6], [-3.6, 3.6], [-3.6, -3.6]]) {
        p.push([cyl(1.05, 4.2, x, 0, z), STONE], [cone(1.35, 1.8, x, 4.2, z), 'team']);
      }
      p.push([cyl(0.05, 2.4, 0, 8.4, 0, 4), DARK_WOOD], [box(0.05, 0.8, 1.3, 0, 9.9, 0.65), 'team']);
      return p;
    }
    case 'orc_fortress': {
      const p: Part[] = [
        [box(8.4, 0.6, 8.4, 0, -0.4), '#5d4a36'],
        [cyl(2.8, 3.6), DARK_WOOD], // great hut
        [cone(3.6, 3.4, 0, 3.6), 'team'],
        [cyl(0.15, 2.5, 0, 6.5, 0, 4), '#ddd6c2'],
      ];
      // Palisade of sharpened logs, gap at the gate.
      for (let k = 0; k < 28; k++) {
        const side = Math.floor(k / 7), t = (k % 7) / 6 - 0.5;
        const [x, z] = [[4, t * 8], [-4, t * 8], [t * 8, 4], [t * 8, -4]][side];
        if (side === 0 && Math.abs(t) < 0.2) continue;
        p.push([cyl(0.28, 2.6, x, 0, z, 5), WOOD], [cone(0.28, 0.6, x, 2.6, z, 5), DARK_WOOD]);
      }
      for (const z of [-1.2, 1.2]) p.push([cyl(0.35, 4, 4, 0, z, 5), DARK_WOOD], [box(0.2, 0.9, 0.9, 4.2, 3, z), 'team']);
      return p;
    }
    case 'human_farm': {
      const p: Part[] = [[box(4, 0.15, 4, 0, -0.05), '#a7884c']];
      for (let k = 0; k < 5; k++) p.push([box(2.4, 0.35, 0.3, -0.7, 0.05, -1.6 + k * 0.8), '#d9bd5c']);
      p.push([box(1.4, 1.2, 1.6, 1.2, 0, 1.0), '#d8cdb3'], [roof(1.8, 1.8, 1, 1.2, 1.2, 1.0), 'team']);
      return p;
    }
    case 'orc_slaughterhouse':
      return [
        [box(4, 0.15, 4, 0, -0.05), '#6e5a40'],
        [cyl(1.1, 1.4, 0.6, 0, 0.6, 6), DARK_WOOD],
        [cone(1.5, 1.4, 0.6, 1.4, 0.6, 6), 'team'],
        [box(0.15, 1.8, 0.15, -1.3, 0, -1.3), WOOD],
        [box(0.15, 1.8, 0.15, -1.3, 0, 0.2), WOOD],
        [box(0.15, 0.15, 1.7, -1.3, 1.7, -0.55), WOOD],
        [box(0.3, 0.6, 0.3, -1.3, 1.0, -0.9), '#8b2f2a'],
        [box(0.3, 0.5, 0.3, -1.3, 1.1, -0.2), '#8b2f2a'],
      ];
    case 'human_barracks':
      return [
        [box(6, 0.4, 6, 0, -0.3), DARK_STONE],
        [box(5, 2.6, 3.4), STONE],
        [roof(5.4, 3.9, 2, 0, 2.6), 'team'],
        [box(0.2, 1.6, 1.1, 2.55, 0), DARK_WOOD],
        [cyl(0.05, 3.5, 2.6, 0, 2.4, 4), DARK_WOOD],
        [box(0.05, 0.7, 1.1, 2.6, 2.8, 2.95), 'team'],
      ];
    case 'orc_pit': {
      const p: Part[] = [
        [cyl(2.9, 0.5, 0, -0.3, 0, 9), '#4a3a2a'],
        [cyl(1.6, 2.2, -0.6, 0, 0, 6), DARK_WOOD],
        [cone(2.1, 2, -0.6, 2.2, 0, 6), 'team'],
      ];
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2;
        if (Math.abs(Math.cos(a) - 1) < 0.1) continue;
        p.push([cone(0.2, 1.4, Math.cos(a) * 2.7, 0, Math.sin(a) * 2.7, 4).rotateZ(0), WOOD]);
      }
      return p;
    }
    case 'human_range': {
      const p: Part[] = [
        [box(6, 0.2, 6, 0, -0.1), '#8d9a5a'],
        [box(2.4, 2, 2.4, -1.6, 0, -1.6), STONE],
        [roof(2.8, 2.8, 1.4, -1.6, 2, -1.6), 'team'],
      ];
      for (const z of [-1.6, 0.2, 2]) {
        p.push([cyl(0.08, 1.3, 2.2, 0, z, 4), WOOD], [cyl(0.5, 0.12, 2.2, 1.0, z, 10).rotateZ(0), '#e8e2d0']);
      }
      return p.map(([g, c]) => [g, c] as Part);
    }
    case 'orc_range': {
      const p: Part[] = [[box(6, 0.2, 6, 0, -0.1), '#6e5a40']];
      for (const [x, z] of [[-1.5, -1.5], [-1.5, 1.5], [0.8, -1.8]]) p.push([cone(1.2, 2, x, 0, z, 5), 'team']);
      for (const z of [-0.5, 1.6]) p.push([cyl(0.1, 1.4, 2.3, 0, z, 4), DARK_WOOD], [box(0.15, 0.7, 0.7, 2.3, 1, z), '#c9b48a']);
      return p;
    }
    case 'human_stables': {
      const p: Part[] = [
        [box(7, 0.2, 7, 0, -0.1), '#8a7550'],
        [box(5.6, 2.4, 3.2, 0, 0, -1.4), WOOD],
        [roof(6, 3.7, 1.8, 0, 2.4, -1.4), 'team'],
        [box(0.2, 1.7, 1.3, 2.85, 0, -1.4), DARK_WOOD],
      ];
      for (let k = 0; k < 6; k++) p.push([box(0.12, 0.9, 0.12, -3 + k * 1.2, 0, 3.1), WOOD]);
      p.push([box(6.2, 0.1, 0.1, 0, 0.6, 3.1), WOOD], [box(6.2, 0.1, 0.1, 0, 0.3, 3.1), WOOD]);
      return p;
    }
    case 'dwarf_fortress': {
      // A squat stone hall dug into the hill, with square towers and a great door.
      const p: Part[] = [
        [box(8.6, 1.4, 8.6, 0, -0.6), DARK_STONE],
        [box(6.2, 3.6, 6.2), STONE],
        [box(6.6, 0.6, 6.6, 0, 3.6), DARK_STONE],
        [box(3.8, 1.6, 3.8, 0, 4.2), STONE],
        [roof(4.2, 4.2, 1.6, 0, 5.8), 'team'],
        [box(0.6, 2.6, 2.2, 3.2, 0), '#3a2a1c'], // great door
        [box(0.7, 0.4, 2.8, 3.3, 2.6), '#c9a24a'],
        [cyl(0.4, 2.2, -1.6, 5.8, 1.6, 6), DARK_STONE], // chimney
      ];
      for (const [x, z] of [[3.6, 3.6], [3.6, -3.6], [-3.6, 3.6], [-3.6, -3.6]]) {
        p.push([box(1.8, 4.6, 1.8, x, 0, z), STONE], [box(2.1, 0.5, 2.1, x, 4.6, z), 'team']);
      }
      return p;
    }
    case 'dwarf_mine':
      return [
        [new THREE.DodecahedronGeometry(1.9, 0).scale(1.1, 0.8, 1.1).translate(-0.5, 0.8, 0), '#7b766c'],
        [box(0.8, 1.4, 1.4, 1.2, 0, 0), '#1b1712'], // shaft
        [box(0.2, 1.6, 0.2, 1.6, 0, 0.8), WOOD],
        [box(0.2, 1.6, 0.2, 1.6, 0, -0.8), WOOD],
        [box(0.25, 0.22, 1.9, 1.6, 1.5, 0), WOOD],
        [box(0.6, 0.5, 0.7, 1.7, 0, -1.5), '#5b4a36'], // cart
        [box(0.5, 0.25, 0.6, 1.7, 0.5, -1.5), '#9a958a'],
        [box(0.05, 0.6, 0.8, 0.4, 2.1, 0), 'team'],
      ];
    case 'dwarf_barracks':
      return [
        [box(6, 0.5, 6, 0, -0.35), DARK_STONE],
        [box(5.2, 2.4, 3.8), STONE],
        [box(5.6, 0.5, 4.2, 0, 2.4), 'team'],
        [box(0.25, 1.7, 1.3, 2.65, 0), '#3a2a1c'],
        [box(0.4, 1.2, 0.4, 2.7, 0, 2.3), '#7d7d80'], // anvil
      ];
    case 'dwarf_range': {
      const p: Part[] = [
        [box(6, 0.25, 6, 0, -0.1), '#7a7466'],
        [box(2.6, 2.2, 2.6, -1.4, 0, -1.4), STONE],
        [box(2.9, 0.4, 2.9, -1.4, 2.2, -1.4), 'team'],
      ];
      for (const z of [-0.4, 1.4]) p.push([box(0.3, 1.2, 1, 2.3, 0, z), '#6b5236'], [box(0.32, 0.5, 0.5, 2.3, 0.6, z), '#e8e2d0']);
      return p;
    }
    case 'dwarf_pens': {
      const p: Part[] = [
        [box(7, 0.2, 7, 0, -0.1), '#6e5a40'],
        [box(3.4, 2, 2.8, -1.4, 0, -1.6), STONE],
        [roof(3.8, 3.2, 1.2, -1.4, 2, -1.6), 'team'],
      ];
      for (let k = 0; k < 6; k++) p.push([box(0.2, 1.0, 0.2, -3 + k * 1.2, 0, 3.1), DARK_WOOD]);
      p.push([box(6.2, 0.15, 0.15, 0, 0.7, 3.1), DARK_WOOD]);
      return p;
    }
    case 'elf_fortress': {
      // A great tree with halls in its branches.
      const p: Part[] = [
        [cyl(4.2, 0.4, 0, -0.2, 0, 12), '#7f8f5a'],
        [cyl(1.5, 7, 0, 0, 0, 8), '#7a5a3c'],
        [cone(4.2, 3.6, 0, 6, 0, 8), '#3f7a46'],
        [cone(3.4, 3, 0, 8, 0, 8), '#4b8a52'],
        [cone(2.2, 2.4, 0, 10, 0, 8), '#5a9a5e'],
        [cyl(2.9, 0.3, 0, 3.4, 0, 10), '#d8c9a0'], // platform
        [box(1.2, 2.3, 1.6, 2.1, 0, 0), '#e8dcc0'], // gate
        [cone(1.0, 0.8, 2.1, 2.3, 0, 4), 'team'],
      ];
      for (const [x, z] of [[3.2, 3.2], [3.2, -3.2], [-3.2, 3.2], [-3.2, -3.2]]) {
        p.push([cyl(0.35, 3.8, x, 0, z, 6), '#e8dcc0'], [cone(0.7, 1.4, x, 3.8, z, 6), 'team']);
      }
      return p;
    }
    case 'elf_grove': {
      const p: Part[] = [[cyl(1.9, 0.15, 0, -0.05, 0, 10), '#7f8f5a'], [cyl(0.5, 1.4, 0, 0, 0, 6), '#e8dcc0'], [cone(0.8, 0.8, 0, 1.4, 0, 6), 'team']];
      for (let k = 0; k < 5; k++) {
        const a = (k / 5) * Math.PI * 2 + 0.4;
        p.push([cyl(0.1, 0.7, Math.cos(a) * 1.5, 0, Math.sin(a) * 1.5, 5), '#6b4a2b'], [cone(0.45, 1.1, Math.cos(a) * 1.5, 0.6, Math.sin(a) * 1.5, 6), '#4b8a52']);
      }
      return p;
    }
    case 'elf_barracks':
      return [
        [box(6, 0.3, 6, 0, -0.2), '#cfc5a6'],
        [box(4.8, 2.4, 3), '#e8dcc0'],
        [roof(5.6, 3.8, 2.4, 0, 2.4), 'team'],
        [box(0.2, 1.9, 1.1, 2.45, 0), '#7a5a3c'],
        [cyl(0.15, 2.8, 2.6, 0, 1.6, 6), '#e8dcc0'],
        [cyl(0.15, 2.8, 2.6, 0, -1.6, 6), '#e8dcc0'],
      ];
    case 'elf_range': {
      const p: Part[] = [[box(6, 0.2, 6, 0, -0.1), '#8d9a5a']];
      for (const [x, z] of [[-1.6, -1.6], [-1.6, 1.4]]) p.push([cyl(0.08, 2.2, x, 0, z, 4), '#e8dcc0'], [cone(1.3, 0.8, x, 2.2, z, 6), 'team']);
      for (const z of [-1.8, 0, 1.8]) p.push([cyl(0.06, 1.3, 2.4, 0, z, 4), '#7a5a3c'], [cyl(0.45, 0.1, 2.4, 1.0, z, 10), '#f2efe6']);
      return p;
    }
    case 'elf_run': {
      const p: Part[] = [
        [box(7, 0.2, 7, 0, -0.1), '#7f8f5a'],
        [cyl(0.2, 3, 2.9, 0, 1.4, 6), '#e8dcc0'],
        [cyl(0.2, 3, 2.9, 0, -1.4, 6), '#e8dcc0'],
        [box(0.3, 0.3, 3.2, 2.9, 3, 0), 'team'], // arch
        [box(3, 2, 2.4, -1.6, 0, -1.6), '#e8dcc0'],
        [roof(3.4, 2.8, 1.4, -1.6, 2, -1.6), 'team'],
      ];
      for (let k = 0; k < 5; k++) p.push([cyl(0.08, 0.9, -3 + k * 1.3, 0, 3.1, 4), '#7a5a3c']);
      return p;
    }
    case 'orc_den':
      return [
        [new THREE.DodecahedronGeometry(3.2, 0).scale(1.1, 0.75, 1.1).translate(-0.6, 1.2, 0), '#5f5a52'],
        [new THREE.DodecahedronGeometry(1.8, 0).scale(1, 0.8, 1).translate(1.6, 0.8, -1.8), '#6b665d'],
        [box(1.2, 1.6, 1.8, 2.5, 0, 0), '#1e1a16'], // cave mouth
        [cone(0.25, 1.6, 2.9, 1.5, -1.1, 4), '#ddd6c2'],
        [cone(0.25, 1.6, 2.9, 1.5, 1.1, 4), '#ddd6c2'],
        [box(0.08, 0.8, 1.4, 0.4, 3.0, 0), 'team'],
      ];
  }
}

interface View {
  group: THREE.Group;
  type: BuildingTypeId;
  owner: number;
}

/** Draws buildings, construction, ruins, selection and rally points. */
export class BuildingView {
  readonly group = new THREE.Group();
  private views = new Map<number, View>();
  private materials = new Map<string, THREE.MeshLambertMaterial>();
  private outline: THREE.LineLoop;
  private rallyFlag: THREE.Group;
  private rallyLine: THREE.Line;
  private bar: { back: THREE.Mesh; fill: THREE.Mesh; prog: THREE.Mesh };
  private ghost: THREE.Mesh;

  constructor(private applyFog?: (m: THREE.Material) => void) {
    this.outline = new THREE.LineLoop(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: '#ffd66b', depthTest: false }));
    this.outline.renderOrder = 5;
    this.outline.visible = false;

    this.rallyFlag = new THREE.Group();
    this.rallyFlag.add(new THREE.Mesh(cyl(0.05, 2.2, 0, 0, 0, 4), new THREE.MeshBasicMaterial({ color: '#4f3a24' })));
    this.rallyFlag.add(new THREE.Mesh(box(0.05, 0.6, 0.9, 0, 1.5, 0.45), new THREE.MeshBasicMaterial({ color: '#ffd66b' })));
    this.rallyFlag.visible = false;
    this.rallyLine = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineDashedMaterial({ color: '#ffd66b', dashSize: 0.6, gapSize: 0.4, depthTest: false }));
    this.rallyLine.visible = false;

    const plane = new THREE.PlaneGeometry(1, 1).translate(0.5, 0, 0);
    const mat = (c: string, o = 1) => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: o, depthTest: false, depthWrite: false });
    this.bar = { back: new THREE.Mesh(plane, mat('#1c1812', 0.75)), fill: new THREE.Mesh(plane, mat('#ffffff')), prog: new THREE.Mesh(plane, mat('#e8c877')) };
    for (const m of Object.values(this.bar)) {
      m.renderOrder = 12;
      m.visible = false;
      this.group.add(m);
    }

    this.ghost = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), new THREE.MeshBasicMaterial({ color: '#7dff7a', transparent: true, opacity: 0.35, depthWrite: false }));
    this.ghost.visible = false;
    this.group.add(this.outline, this.rallyFlag, this.rallyLine, this.ghost);
  }

  private material(color: string): THREE.MeshLambertMaterial {
    let m = this.materials.get(color);
    if (!m) {
      this.materials.set(color, (m = new THREE.MeshLambertMaterial({ color, flatShading: true })));
      this.applyFog?.(m);
    }
    return m;
  }

  private build(b: Building, w: World): View {
    const group = new THREE.Group();
    const team = TEAM_COLORS[b.owner % TEAM_COLORS.length];
    for (const [geo, color] of parts(b.type)) {
      const mesh = new THREE.Mesh(geo, this.material(color === 'team' ? team : color));
      mesh.castShadow = mesh.receiveShadow = true;
      group.add(mesh);
    }
    group.position.set(b.x, heightAt(w.map, b.x, b.z), b.z);
    group.rotation.y = -b.door;
    this.group.add(group);
    return { group, type: b.type, owner: b.owner };
  }

  update(w: World, alpha: number, selected: number | null, hovered: number | null, camera: THREE.Camera, known: (b: Building) => boolean = () => true) {
    const live = new Set<number>();
    for (const b of w.buildings) {
      live.add(b.id);
      let v = this.views.get(b.id);
      if (!v) this.views.set(b.id, (v = this.build(b, w)));
      const g = v.group;
      // Enemy buildings you have never seen aren't on your map.
      g.visible = known(b);
      if (isDestroyed(b)) {
        // Collapse into ruins.
        const t = Math.min(1, (w.tick - b.destroyedTick + alpha) / RUIN_TICKS);
        g.scale.set(1, Math.max(0.08, 1 - t * 3), 1);
        g.rotation.z = t * 0.15;
        g.position.y = heightAt(w.map, b.x, b.z) - t * 1.2;
      } else if (!isComplete(b)) {
        // Rise out of the ground as it is built.
        g.scale.set(1, 0.08 + 0.92 * b.progress, 1);
      } else {
        g.scale.set(1, 1, 1);
      }
    }
    for (const [id, v] of this.views) {
      if (live.has(id)) continue;
      this.group.remove(v.group);
      this.views.delete(id);
    }

    // Selection outline, rally point, health bar.
    const sel = w.buildings.find((b) => b.id === selected && !isDestroyed(b));
    this.outline.visible = !!sel;
    this.rallyFlag.visible = this.rallyLine.visible = !!sel?.rally;
    if (sel) {
      const n = BUILDING_TYPES[sel.type].size;
      const pts = [[sel.i0, sel.j0], [sel.i0 + n, sel.j0], [sel.i0 + n, sel.j0 + n], [sel.i0, sel.j0 + n]].map(
        ([x, z]) => new THREE.Vector3(x, heightAt(w.map, x, z) + 0.15, z),
      );
      this.outline.geometry.setFromPoints(pts);
      if (sel.rally) {
        const r = sel.rally;
        this.rallyFlag.position.set(r.x, heightAt(w.map, r.x, r.z), r.z);
        this.rallyLine.geometry.setFromPoints([new THREE.Vector3(sel.x, heightAt(w.map, sel.x, sel.z) + 0.3, sel.z), new THREE.Vector3(r.x, heightAt(w.map, r.x, r.z) + 0.3, r.z)]);
        this.rallyLine.computeLineDistances();
      }
    }
    const barFor =
      w.buildings.find((b) => !isDestroyed(b) && b.id === selected) ?? w.buildings.find((b) => !isDestroyed(b) && b.id === hovered);
    for (const m of Object.values(this.bar)) m.visible = !!barFor;
    if (barFor) {
      const t = BUILDING_TYPES[barFor.type];
      const width = Math.max(3.5, t.size * 0.7);
      const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
      const top = new THREE.Vector3(barFor.x, heightAt(w.map, barFor.x, barFor.z) + t.size * 0.9 + 2, barFor.z).addScaledVector(right, -width / 2);
      const place = (m: THREE.Mesh, origin: THREE.Vector3, sx: number, sy: number) => {
        m.position.copy(origin);
        m.quaternion.copy(camera.quaternion);
        m.scale.set(Math.max(0.001, sx), sy, 1);
      };
      const frac = barFor.hp / t.hp;
      place(this.bar.back, top, width, 0.42);
      const inner = top.clone().addScaledVector(right, 0.06);
      place(this.bar.fill, inner.clone().add(new THREE.Vector3(0, 0.06, 0)), (width - 0.12) * frac, 0.2);
      (this.bar.fill.material as THREE.MeshBasicMaterial).color.setHSL(0.33 * frac, 0.75, 0.5);
      // Second line: construction or training progress.
      const item = barFor.queue[0];
      const prog = !isComplete(barFor) ? barFor.progress : item ? 1 - item.ticksLeft / item.total : 0;
      place(this.bar.prog, inner.add(new THREE.Vector3(0, -0.12, 0)), (width - 0.12) * prog, 0.09);
      this.bar.prog.visible = prog > 0;
    }
  }

  /** Show a placement preview: green if it fits, red if not. */
  showGhost(w: World | null, type: BuildingTypeId | null, x = 0, z = 0, ok = false) {
    this.ghost.visible = !!type && !!w;
    if (!type || !w) return;
    const n = BUILDING_TYPES[type].size;
    const i0 = Math.round(x - n / 2), j0 = Math.round(z - n / 2);
    const cx = i0 + n / 2, cz = j0 + n / 2;
    this.ghost.position.set(cx, heightAt(w.map, cx, cz) - 0.2, cz);
    this.ghost.scale.set(n, Math.max(2, n * 0.5), n);
    (this.ghost.material as THREE.MeshBasicMaterial).color.set(ok ? '#7dff7a' : '#ff5a4a');
  }

  /** The building under a ground point, if any. */
  static at(w: World, x: number, z: number): Building | undefined {
    return w.buildings.find((b) => !isDestroyed(b) && insideFootprint(b, x, z, 0.3));
  }
}
